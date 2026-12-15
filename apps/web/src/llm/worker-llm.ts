/**
 * Worker du moteur local des personnages (Qwen3-0,6B réglé).
 *
 * Tout le travail lourd (téléchargement, compilation WebGPU/WASM,
 * génération) vit ici, hors du fil principal : le rendu 3D et
 * l'interface ne gèlent plus pendant le chargement, et le fil principal
 * peut terminer ce worker à tout moment (annulation, délai dépassé,
 * échec) pour libérer réellement la mémoire avant la tentative
 * suivante ou le repli classique. C'est l'isolation qui manquait :
 * avant, un délai dépassé abandonnait l'attente mais le chargement
 * continuait sur le fil principal et la bascule n'arrivait jamais.
 */

import {
  construirePromptSansReflexion,
  type MessageChat,
  type TokenizerGabarit,
} from './cadrage.ts';
import {
  REGLAGES_GENERATION_LOCALE,
  URL_BIBLIOTHEQUE_LLM,
  type TentativeLocale,
} from './moteur-local.ts';

export type MessageVersWorker =
  | { type: 'charger'; tentative: TentativeLocale }
  | { type: 'generer'; id: number; messages: readonly MessageChat[] };

export type MessageDepuisWorker =
  | { type: 'progression'; progression: number }
  | { type: 'pret' }
  | { type: 'partiel'; id: number; texte: string }
  | { type: 'reponse'; id: number; texte: string }
  | { type: 'echec'; id?: number; message: string };

interface PipelineTexte {
  (
    entree: readonly MessageChat[] | string,
    options: Record<string, unknown>,
  ): Promise<unknown>;
  tokenizer?: TokenizerGabarit;
}

interface FluxTexte {
  new (
    tokenizer: unknown,
    options: {
      skip_prompt: boolean;
      skip_special_tokens: boolean;
      callback_function: (texte: string) => void;
    },
  ): unknown;
}

interface ModuleTransformers {
  pipeline: (
    tache: string,
    modele: string,
    options: Record<string, unknown>,
  ) => Promise<PipelineTexte>;
  TextStreamer?: FluxTexte;
  env?: {
    useBrowserCache?: boolean;
    allowLocalModels?: boolean;
    backends?: { onnx?: { wasm?: { numThreads?: number } } };
  };
}

const contexte = self as unknown as {
  postMessage: (message: MessageDepuisWorker) => void;
  onmessage: ((evenement: MessageEvent<MessageVersWorker>) => void) | null;
  navigator?: {
    gpu?: {
      requestAdapter: () => Promise<{
        features?: { has: (nom: string) => boolean };
        isFallbackAdapter?: boolean;
      } | null>;
    };
    hardwareConcurrency?: number;
  };
};

let pipeline: PipelineTexte | undefined;
let FluxTexte: FluxTexte | undefined;
/** File du worker : l'échauffement passe avant la première vraie question. */
let fileWorker: Promise<unknown> = Promise.resolve();

function extraireTexte(sortie: unknown): string {
  const premier = Array.isArray(sortie) ? sortie[0] : sortie;
  if (typeof premier === 'object' && premier !== null && 'generated_text' in premier) {
    const genere = (premier as { generated_text: unknown }).generated_text;
    if (typeof genere === 'string') return genere;
    if (Array.isArray(genere)) {
      const dernier = genere[genere.length - 1] as { content?: unknown } | undefined;
      if (typeof dernier?.content === 'string') return dernier.content;
    }
  }
  throw new Error('Réponse du modèle illisible');
}

async function charger(tentative: TentativeLocale): Promise<void> {
  // Sonde réelle avant tout téléchargement (compatibilité tous
  // navigateurs, 2026-12-15) : WebGPU est présent dans Chrome/Edge,
  // Safari 26+ et Firefox Windows/Mac Apple Silicon, mais absent ou
  // sans adaptateur ailleurs (Firefox Linux/Android, Safari < 26).
  // q4f16 exige en plus l'extension shader-f16. Sans adaptateur
  // matériel avec shader-f16, on passe tout de suite au WASM au
  // lieu de télécharger 355 Mo pour échouer ensuite.
  if (tentative.device === 'webgpu') {
    const gpu = contexte.navigator?.gpu;
    if (!gpu) throw new Error('WebGPU non exposé par ce navigateur');
    const adaptateur = await gpu.requestAdapter().catch(() => null);
    if (!adaptateur || adaptateur.isFallbackAdapter) {
      throw new Error('WebGPU sans adaptateur matériel');
    }
    if (tentative.dtype === 'q4f16' && !adaptateur.features?.has('shader-f16')) {
      throw new Error('WebGPU sans shader-f16 (q4f16 impossible)');
    }
  }
  const module = (await import(/* @vite-ignore */ URL_BIBLIOTHEQUE_LLM)) as ModuleTransformers;
  FluxTexte = module.TextStreamer;
  if (module.env) {
    // Cache navigateur explicite : le modèle n'est téléchargé qu'une fois.
    module.env.useBrowserCache = true;
    module.env.allowLocalModels = false;
    // Repli CPU : utiliser plusieurs fils WASM quand le navigateur
    // l'expose (plafonné pour laisser le campus respirer).
    try {
      const wasm = module.env.backends?.onnx?.wasm;
      const coeurs = contexte.navigator?.hardwareConcurrency ?? 1;
      if (wasm && tentative.device === 'wasm') wasm.numThreads = Math.max(1, Math.min(4, coeurs));
    } catch {
      // Réglage optionnel : son échec ne doit jamais bloquer le modèle.
    }
  }
  pipeline = await module.pipeline('text-generation', tentative.modele, {
    device: tentative.device,
    dtype: tentative.dtype,
    // Runtime d'inférence navigateur : optimisation complète du
    // graphe ONNX à la compilation, fils intra-op bornés en WASM.
    session_options: {
      graphOptimizationLevel: 'all',
      ...(tentative.device === 'wasm'
        ? {
            intraOpNumThreads: Math.max(
              1,
              Math.min(4, contexte.navigator?.hardwareConcurrency ?? 1),
            ),
          }
        : {}),
    },
    progress_callback: (info: { status?: string; progress?: number }) => {
      if (typeof info.progress === 'number') {
        contexte.postMessage({ type: 'progression', progression: Math.round(info.progress) });
      }
    },
  });
  // Échauffement : une génération d'un jeton compile les shaders
  // WebGPU (ou les noyaux WASM) tout de suite, en arrière-plan, pour
  // que la première vraie réponse parte sans ce coût. Les questions
  // arrivées entre-temps attendent dans la file du worker.
  fileWorker = fileWorker.then(async () => {
    try {
      await pipeline?.([{ role: 'user', content: 'Bonjour /no_think' }], {
        max_new_tokens: 1,
        do_sample: false,
      });
    } catch {
      // Échauffement raté : la vraie question jugera, sans plantage.
    }
  });
}

async function generer(id: number, messages: readonly MessageChat[]): Promise<void> {
  if (!pipeline) throw new Error('Modèle non chargé');
  // Génération en flux : le texte partiel est affiché au fil des
  // jetons, la réponse paraît immédiate au lieu d'attendre la fin.
  let partiel = '';
  const streamer =
    FluxTexte && pipeline.tokenizer
      ? new FluxTexte(pipeline.tokenizer, {
          skip_prompt: true,
          skip_special_tokens: true,
          callback_function: (texte: string) => {
            partiel += texte;
            contexte.postMessage({ type: 'partiel', id, texte: partiel });
          },
        })
      : undefined;
  // Réflexion coupée par construction : gabarit appliqué avec
  // enable_thinking=false (bloc think vide prérempli dans le
  // prompt), donc aucun jeton de réflexion généré ; /no_think en
  // fin de question en ceinture et bretelles (voir cadrage.ts).
  const prompt = construirePromptSansReflexion(pipeline.tokenizer, messages);
  const sortie = await pipeline(prompt ?? messages, {
    ...REGLAGES_GENERATION_LOCALE,
    ...(streamer ? { streamer } : {}),
  });
  contexte.postMessage({ type: 'reponse', id, texte: extraireTexte(sortie) });
}

contexte.onmessage = (evenement) => {
  const message = evenement.data;
  const travail =
    message.type === 'charger'
      ? charger(message.tentative).then(() => contexte.postMessage({ type: 'pret' }))
      : fileWorker.then(() => generer(message.id, message.messages));
  travail.catch((erreur: unknown) => {
    contexte.postMessage({
      type: 'echec',
      ...(message.type === 'generer' ? { id: message.id } : {}),
      message: erreur instanceof Error ? erreur.message : String(erreur),
    });
  });
};
