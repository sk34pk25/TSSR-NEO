/**
 * Worker du repli local des personnages (Qwen3-0,6B réglé).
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

import type { MessageChat } from './cadrage.ts';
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
  | { type: 'reponse'; id: number; texte: string }
  | { type: 'echec'; id?: number; message: string };

interface PipelineTexte {
  (messages: readonly MessageChat[], options: Record<string, unknown>): Promise<unknown>;
}

interface ModuleTransformers {
  pipeline: (
    tache: string,
    modele: string,
    options: Record<string, unknown>,
  ) => Promise<PipelineTexte>;
  env?: { useBrowserCache?: boolean; allowLocalModels?: boolean };
}

const contexte = self as unknown as {
  postMessage: (message: MessageDepuisWorker) => void;
  onmessage: ((evenement: MessageEvent<MessageVersWorker>) => void) | null;
  navigator?: { gpu?: unknown };
};

let pipeline: PipelineTexte | undefined;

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
  // Échec rapide et réel, pas une estimation : sans WebGPU exposé par
  // le navigateur, la tentative WebGPU ne peut pas aboutir, on passe
  // tout de suite au WASM au lieu de télécharger pour rien.
  if (tentative.device === 'webgpu' && !contexte.navigator?.gpu) {
    throw new Error('WebGPU non exposé par ce navigateur');
  }
  const module = (await import(/* @vite-ignore */ URL_BIBLIOTHEQUE_LLM)) as ModuleTransformers;
  if (module.env) {
    // Cache navigateur explicite : le modèle n'est téléchargé qu'une fois.
    module.env.useBrowserCache = true;
    module.env.allowLocalModels = false;
  }
  pipeline = await module.pipeline('text-generation', tentative.modele, {
    device: tentative.device,
    dtype: tentative.dtype,
    progress_callback: (info: { status?: string; progress?: number }) => {
      if (typeof info.progress === 'number') {
        contexte.postMessage({ type: 'progression', progression: Math.round(info.progress) });
      }
    },
  });
}

async function generer(id: number, messages: readonly MessageChat[]): Promise<void> {
  if (!pipeline) throw new Error('Modèle non chargé');
  // Réglages anti-charabia : température basse, réflexion désactivée
  // par /no_think dans le prompt système (voir cadrage.ts).
  const sortie = await pipeline(messages, { ...REGLAGES_GENERATION_LOCALE });
  contexte.postMessage({ type: 'reponse', id, texte: extraireTexte(sortie) });
}

contexte.onmessage = (evenement) => {
  const message = evenement.data;
  const travail =
    message.type === 'charger'
      ? charger(message.tentative).then(() => contexte.postMessage({ type: 'pret' }))
      : generer(message.id, message.messages);
  travail.catch((erreur: unknown) => {
    contexte.postMessage({
      type: 'echec',
      ...(message.type === 'generer' ? { id: message.id } : {}),
      message: erreur instanceof Error ? erreur.message : String(erreur),
    });
  });
};
