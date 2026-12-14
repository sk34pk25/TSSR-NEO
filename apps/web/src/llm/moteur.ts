/**
 * Moteur LLM partagé des personnages (lot D).
 *
 * Un seul modèle, chargé paresseusement dans le navigateur, sert les six
 * personnages (le cadrage par personnage vit dans `cadrage.ts`). Rien
 * n'est téléchargé avant la première question libre : la bibliothèque
 * Transformers.js vient d'un CDN épinglé, le modèle de Hugging Face, et
 * les deux sont ensuite servis par le cache du navigateur
 * (Cache API, activée par défaut dans Transformers.js). Aucun serveur,
 * aucun compte, aucune clé.
 *
 * Automatisme demandé : on tente réellement le modèle, dans l'ordre, et
 * on ne bascule sur le dialogue classique qu'après échec réel de toutes
 * les tentatives. Aucun refus préventif sur estimation (pas de test
 * `navigator.gpu`, de mémoire ou d'appareil pour renoncer d'avance) :
 * chaque tentative échoue ou réussit pour de vrai, avec un délai maximal.
 *
 * Ordre validé par Patrik, de la meilleure tentative à la plus dégradée :
 * 1. Qwen2.5-1.5B-Instruct q4f16 sur WebGPU (fichier modèle de
 *    1 221 878 940 octets, soit ~1,22 Go, + ~7 Mo de tokenizer) :
 *    multilingue, français nettement meilleur qu'un 0,5B.
 * 2. Qwen2.5-0.5B-Instruct q4f16 sur WebGPU (~483 Mo) si le 1,5B a
 *    réellement échoué (mémoire GPU, téléchargement, génération).
 * 3. Le même Qwen 0,5B en q4 sur WASM/CPU (~512 Mo) pour les navigateurs
 *    sans WebGPU utilisable ; génération plus lente.
 * Ensuite seulement, le dialogue classique, en tout dernier recours.
 *
 * Les deux Qwen sont sous Apache-2.0. Gemma a été écarté : licence
 * restrictive et, à qualité comparable, pas plus léger. Voir
 * docs/llm-personnages.md pour les tailles et licences vérifiées.
 */

import type { MessageChat } from './cadrage.ts';

export type EtatMoteur = 'repos' | 'chargement' | 'pret' | 'generation' | 'repli';

export interface TentativeModele {
  /** Identifiant Hugging Face du modèle ONNX. */
  modele: string;
  dtype: 'q4f16' | 'q4';
  device: 'webgpu' | 'wasm';
  libelle: string;
  /** Taille approximative du fichier modèle téléchargé, en mégaoctets. */
  tailleMo: number;
  /** Délai maximal de chargement (téléchargement inclus), en ms. */
  timeoutChargementMs: number;
  /** Délai maximal d'une génération, en ms. */
  timeoutGenerationMs: number;
}

export const TENTATIVES_MODELE: readonly TentativeModele[] = [
  {
    modele: 'onnx-community/Qwen2.5-1.5B-Instruct',
    dtype: 'q4f16',
    device: 'webgpu',
    libelle: 'Qwen2.5 1,5B · WebGPU',
    tailleMo: 1222,
    timeoutChargementMs: 600_000,
    timeoutGenerationMs: 90_000,
  },
  {
    modele: 'onnx-community/Qwen2.5-0.5B-Instruct',
    dtype: 'q4f16',
    device: 'webgpu',
    libelle: 'Qwen2.5 0,5B · WebGPU',
    tailleMo: 483,
    timeoutChargementMs: 300_000,
    timeoutGenerationMs: 60_000,
  },
  {
    modele: 'onnx-community/Qwen2.5-0.5B-Instruct',
    dtype: 'q4',
    device: 'wasm',
    libelle: 'Qwen2.5 0,5B · CPU (WASM)',
    tailleMo: 512,
    timeoutChargementMs: 300_000,
    timeoutGenerationMs: 120_000,
  },
];

/** Bibliothèque épinglée, chargée seulement à la première question libre. */
export const URL_BIBLIOTHEQUE_LLM = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

export interface InstantaneMoteur {
  etat: EtatMoteur;
  /** Tentative en cours ou prête, si connue. */
  tentative?: TentativeModele;
  /** Progression de téléchargement 0–100, si connue. */
  progression?: number;
  /** Dernier échec réel (message court), pour l'indicateur discret. */
  dernierEchec?: string;
}

/** Générateur prêt : messages cadrés → texte brut du modèle. */
export type GenerateurLlm = (messages: readonly MessageChat[]) => Promise<string>;

/**
 * Charge une tentative et rend un générateur. Injectable pour les tests :
 * le chargeur par défaut importe Transformers.js depuis le CDN.
 */
export type ChargeurModele = (
  tentative: TentativeModele,
  onProgression: (progression: number) => void,
) => Promise<GenerateurLlm>;

interface PipelineTexte {
  (messages: readonly MessageChat[], options: Record<string, unknown>): Promise<unknown>;
  dispose?: () => Promise<void> | void;
}

interface ModuleTransformers {
  pipeline: (
    tache: string,
    modele: string,
    options: Record<string, unknown>,
  ) => Promise<PipelineTexte>;
  env?: { useBrowserCache?: boolean; allowLocalModels?: boolean };
}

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

/** Chargeur réel : import dynamique CDN, hors bundle initial et paresseux. */
export const chargeurTransformersJs: ChargeurModele = async (tentative, onProgression) => {
  const module = (await import(/* @vite-ignore */ URL_BIBLIOTHEQUE_LLM)) as ModuleTransformers;
  if (module.env) {
    // Cache navigateur explicite : le modèle n'est téléchargé qu'une fois.
    module.env.useBrowserCache = true;
    module.env.allowLocalModels = false;
  }
  const pipeline = await module.pipeline('text-generation', tentative.modele, {
    device: tentative.device,
    dtype: tentative.dtype,
    progress_callback: (info: { status?: string; progress?: number }) => {
      if (typeof info.progress === 'number') onProgression(Math.round(info.progress));
    },
  });
  return async (messages) => {
    const sortie = await pipeline(messages, {
      max_new_tokens: 90,
      do_sample: true,
      temperature: 0.6,
      top_p: 0.9,
      repetition_penalty: 1.15,
    });
    return extraireTexte(sortie);
  };
};

function avecTimeout<T>(promesse: Promise<T>, ms: number, libelle: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const minuteur = setTimeout(
      () => reject(new Error(`${libelle} : délai dépassé (${Math.round(ms / 1000)} s)`)),
      ms,
    );
    promesse.then(
      (valeur) => {
        clearTimeout(minuteur);
        resolve(valeur);
      },
      (erreur: unknown) => {
        clearTimeout(minuteur);
        reject(erreur instanceof Error ? erreur : new Error(String(erreur)));
      },
    );
  });
}

function messageErreur(erreur: unknown): string {
  const brut = erreur instanceof Error ? erreur.message : String(erreur);
  return brut.replace(/\s+/g, ' ').slice(0, 160);
}

/**
 * Moteur partagé : un modèle en mémoire, des générations sérialisées
 * (deux personnages ne génèrent jamais en même temps sur le même modèle),
 * un état observable pour l'indicateur discret de l'interface.
 */
export class MoteurLlmPartage {
  private readonly chargeur: ChargeurModele;
  private readonly tentatives: readonly TentativeModele[];
  private generateur: GenerateurLlm | undefined;
  private indexPret: number | undefined;
  private chargementEnCours: Promise<boolean> | undefined;
  private file: Promise<unknown> = Promise.resolve();
  private instantane: InstantaneMoteur = { etat: 'repos' };
  private readonly auditeurs = new Set<(instantane: InstantaneMoteur) => void>();

  constructor(
    chargeur: ChargeurModele = chargeurTransformersJs,
    tentatives: readonly TentativeModele[] = TENTATIVES_MODELE,
  ) {
    this.chargeur = chargeur;
    this.tentatives = tentatives;
  }

  get etat(): InstantaneMoteur {
    return this.instantane;
  }

  abonner(auditeur: (instantane: InstantaneMoteur) => void): () => void {
    this.auditeurs.add(auditeur);
    return () => this.auditeurs.delete(auditeur);
  }

  private publier(instantane: InstantaneMoteur): void {
    this.instantane = instantane;
    for (const auditeur of this.auditeurs) auditeur(instantane);
  }

  /**
   * Précharge le modèle (première intention libre) sans bloquer
   * l'interface. Rend vrai si une tentative a réellement abouti.
   */
  precharger(): Promise<boolean> {
    if (this.generateur) return Promise.resolve(true);
    this.chargementEnCours ??= this.chargerPremiereTentativePossible().finally(() => {
      this.chargementEnCours = undefined;
    });
    return this.chargementEnCours;
  }

  private async chargerTentative(index: number): Promise<GenerateurLlm> {
    const tentative = this.tentatives[index] as TentativeModele;
    this.publier({ etat: 'chargement', tentative, progression: 0 });
    const generateur = await avecTimeout(
      this.chargeur(tentative, (progression) => {
        if (this.instantane.etat === 'chargement') {
          this.publier({ etat: 'chargement', tentative, progression });
        }
      }),
      tentative.timeoutChargementMs,
      `Chargement ${tentative.libelle}`,
    );
    this.generateur = generateur;
    this.indexPret = index;
    this.publier({ etat: 'pret', tentative });
    return generateur;
  }

  private async chargerPremiereTentativePossible(): Promise<boolean> {
    let dernierEchec: string | undefined;
    for (let index = 0; index < this.tentatives.length; index += 1) {
      try {
        await this.chargerTentative(index);
        return true;
      } catch (erreur) {
        dernierEchec = messageErreur(erreur);
        this.generateur = undefined;
        this.indexPret = undefined;
      }
    }
    this.publier({
      etat: 'repli',
      ...(dernierEchec ? { dernierEchec } : {}),
    });
    return false;
  }

  /**
   * Génère une réponse, en essayant réellement chaque tentative dans
   * l'ordre (chargement puis génération) avant de renoncer. Lève une
   * erreur seulement quand toutes ont échoué : c'est le signal du repli
   * classique, en tout dernier recours.
   */
  generer(messages: readonly MessageChat[]): Promise<string> {
    const tache = this.file.then(() => this.genererEnSerie(messages));
    // La file survit à un échec : la génération suivante repart proprement.
    this.file = tache.catch(() => undefined);
    return tache;
  }

  private async genererEnSerie(messages: readonly MessageChat[]): Promise<string> {
    // Attendre un préchargement déjà lancé plutôt que de le doubler.
    if (this.chargementEnCours) await this.chargementEnCours.catch(() => false);
    let dernierEchec: string | undefined;
    const depart = this.indexPret ?? 0;
    for (let index = depart; index < this.tentatives.length; index += 1) {
      const tentative = this.tentatives[index] as TentativeModele;
      try {
        const generateur =
          this.generateur && this.indexPret === index
            ? this.generateur
            : await this.chargerTentative(index);
        this.publier({ etat: 'generation', tentative });
        const texte = await avecTimeout(
          generateur(messages),
          tentative.timeoutGenerationMs,
          `Génération ${tentative.libelle}`,
        );
        this.publier({ etat: 'pret', tentative });
        return texte;
      } catch (erreur) {
        dernierEchec = messageErreur(erreur);
        // Cette tentative a réellement échoué : on dégrade vers la
        // suivante (autre moteur d'exécution ou modèle plus petit).
        this.generateur = undefined;
        this.indexPret = undefined;
      }
    }
    this.publier({
      etat: 'repli',
      ...(dernierEchec ? { dernierEchec } : {}),
    });
    throw new Error(
      `Modèle local indisponible après ${this.tentatives.length} tentatives` +
        (dernierEchec ? ` (${dernierEchec})` : ''),
    );
  }
}

/** Instance unique partagée par les six personnages. */
export const moteurPartage = new MoteurLlmPartage();
