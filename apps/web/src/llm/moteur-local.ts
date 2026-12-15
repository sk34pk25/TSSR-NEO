/**
 * Moteur local des personnages : Qwen3-0,6B réglé anti-charabia.
 *
 * Décisions de Patrik : le 2026-12-15, le modèle distant en ligne
 * (Pollinations) et le micro sont retirés ; seul Qwen3 local reste,
 * à rendre le plus performant possible sur le site. Qwen3-0,6B est
 * mesuré ~2x meilleur en français que le Qwen2.5-0,5B retiré
 * (44,9 contre 22,0) ; version navigateur optimisée
 * `onnx-community/Qwen3-0.6B-ONNX-OPT` : q4f16 WebGPU ~355 Mo,
 * q4 WASM ~403 Mo, Apache-2.0, dans un worker isolé annulable,
 * puis en cache navigateur.
 *
 * Performances (2026-12-15) : préchargement dès l'intention d'écrire
 * (focus/saisie dans le champ, jamais à l'ouverture du campus),
 * génération en flux (texte partiel affiché au fil des jetons),
 * échauffement des shaders dans le worker juste après le chargement,
 * réponses bornées à 72 jetons, cache navigateur persistant demandé.
 *
 * Réglages anti-charabia (voir aussi `cadrage.ts`) :
 * - réflexion (« thinking ») désactivée : `/no_think` dans le prompt
 *   système local et blocs `<think>…</think>` retirés à la relecture ;
 * - température basse (0,3), top_p 0,8, pénalité de répétition 1,2 ;
 * - prompt système raccourci avec exemples de bonnes réponses
 *   (`construireMessagesLocaux`), mémoire limitée à 2 échanges.
 */

import type { MessageChat } from './cadrage.ts';
import type { MessageDepuisWorker, MessageVersWorker } from './worker-llm.ts';

/** Annulation volontaire : repli immédiat, sans réessai. */
export class AnnulationLlm extends Error {
  constructor() {
    super('Question annulée');
    this.name = 'AnnulationLlm';
  }
}

/** Bibliothèque épinglée, chargée dans le worker au premier usage. */
export const URL_BIBLIOTHEQUE_LLM = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

export interface TentativeLocale {
  modele: string;
  dtype: 'q4f16' | 'q4';
  device: 'webgpu' | 'wasm';
  libelle: string;
  tailleMo: number;
}

export const TENTATIVES_LOCALES: readonly TentativeLocale[] = [
  {
    modele: 'onnx-community/Qwen3-0.6B-ONNX-OPT',
    dtype: 'q4f16',
    device: 'webgpu',
    libelle: 'Qwen3 0,6B · WebGPU',
    tailleMo: 355,
  },
  {
    modele: 'onnx-community/Qwen3-0.6B-ONNX-OPT',
    dtype: 'q4',
    device: 'wasm',
    libelle: 'Qwen3 0,6B · CPU (WASM)',
    tailleMo: 403,
  },
];

/** Réglages de génération anti-charabia, appliqués dans le worker. */
export const REGLAGES_GENERATION_LOCALE = {
  max_new_tokens: 72,
  do_sample: true,
  temperature: 0.3,
  top_p: 0.8,
  repetition_penalty: 1.2,
} as const;

export type EtatMoteurLocal = 'repos' | 'chargement' | 'pret' | 'generation' | 'repli';

export interface InstantaneLocal {
  etat: EtatMoteurLocal;
  tentative?: TentativeLocale;
  progression?: number;
  dernierEchec?: string;
}

export interface GenerateurLocal {
  (
    messages: readonly MessageChat[],
    onPartiel?: (textePartiel: string) => void,
  ): Promise<string>;
  annuler?: () => void;
}

export type ChargeurLocal = (
  tentative: TentativeLocale,
  onProgression: (progression: number) => void,
  enregistrerAnnulation?: (annuler: () => void) => void,
) => Promise<GenerateurLocal>;

/** Chargeur réel : un worker par tentative, terminable à tout moment. */
export const chargeurWorkerLocal: ChargeurLocal = (tentative, onProgression, enregistrer) =>
  new Promise<GenerateurLocal>((resolveChargement, rejectChargement) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker-llm.ts', import.meta.url), { type: 'module' });
    } catch (erreur) {
      rejectChargement(erreur instanceof Error ? erreur : new Error(String(erreur)));
      return;
    }
    let termine = false;
    let prochainId = 1;
    let chargementRegle = false;
    const travaux = new Map<
      number,
      {
        resolve: (t: string) => void;
        reject: (e: Error) => void;
        onPartiel?: (textePartiel: string) => void;
      }
    >();
    const terminer = (erreur: Error): void => {
      if (termine) return;
      termine = true;
      worker.terminate();
      if (!chargementRegle) {
        chargementRegle = true;
        rejectChargement(erreur);
      }
      for (const travail of travaux.values()) travail.reject(erreur);
      travaux.clear();
    };
    const generateur: GenerateurLocal = (messages, onPartiel) =>
      new Promise<string>((resolve, reject) => {
        if (termine) {
          reject(new Error('Modèle local arrêté'));
          return;
        }
        const id = prochainId;
        prochainId += 1;
        travaux.set(id, { resolve, reject, ...(onPartiel ? { onPartiel } : {}) });
        const message: MessageVersWorker = { type: 'generer', id, messages };
        worker.postMessage(message);
      });
    generateur.annuler = () => terminer(new AnnulationLlm());
    enregistrer?.(() => terminer(new AnnulationLlm()));
    worker.onmessage = (evenement: MessageEvent<MessageDepuisWorker>) => {
      const message = evenement.data;
      if (message.type === 'progression') onProgression(message.progression);
      else if (message.type === 'partiel') travaux.get(message.id)?.onPartiel?.(message.texte);
      else if (message.type === 'pret') {
        if (!chargementRegle) {
          chargementRegle = true;
          resolveChargement(generateur);
        }
      } else if (message.type === 'reponse') {
        const travail = travaux.get(message.id);
        travaux.delete(message.id);
        travail?.resolve(message.texte);
      } else {
        const erreur = new Error(message.message);
        if (message.id === undefined) terminer(erreur);
        else {
          const travail = travaux.get(message.id);
          travaux.delete(message.id);
          travail?.reject(erreur);
        }
      }
    };
    worker.onerror = (evenement) =>
      terminer(new Error(evenement.message || 'Erreur du worker du modèle local'));
    const message: MessageVersWorker = { type: 'charger', tentative };
    worker.postMessage(message);
  });

/**
 * Purge mémoire : après ce nombre de générations, le worker est
 * terminé et rechargé depuis le cache à la question suivante.
 * Retour de Patrik le 2026-12-15 : à force d'écrire, ça plantait —
 * le cache KV et la mémoire du runtime ne doivent pas s'accumuler
 * indéfiniment dans le navigateur.
 */
export const GENERATIONS_AVANT_RECYCLAGE = 20;

const TIMEOUT_CHARGEMENT_MS = 300_000;
const TIMEOUT_GENERATION_MS = 120_000;

/**
 * Moteur local partagé : préchargé dès l'intention d'écrire,
 * générations sérialisées, état observable, annulation réelle.
 */
export class MoteurLocalPartage {
  private readonly chargeur: ChargeurLocal;
  private generateur: GenerateurLocal | undefined;
  private indexPret: number | undefined;
  private annulerChargement: (() => void) | undefined;
  private file: Promise<unknown> = Promise.resolve();
  private instantane: InstantaneLocal = { etat: 'repos' };
  private readonly auditeurs = new Set<(i: InstantaneLocal) => void>();

  constructor(chargeur: ChargeurLocal = chargeurWorkerLocal) {
    this.chargeur = chargeur;
  }

  get etat(): InstantaneLocal {
    return this.instantane;
  }

  abonner(auditeur: (i: InstantaneLocal) => void): () => void {
    this.auditeurs.add(auditeur);
    return () => this.auditeurs.delete(auditeur);
  }

  private publier(i: InstantaneLocal): void {
    this.instantane = i;
    for (const a of this.auditeurs) a(i);
  }

  annuler(): void {
    this.annulerChargement?.();
    this.generateur?.annuler?.();
    this.generateur = undefined;
    this.indexPret = undefined;
    if (this.instantane.etat === 'chargement' || this.instantane.etat === 'generation') {
      this.publier({ etat: 'repos' });
    }
  }

  generer(
    messages: readonly MessageChat[],
    onPartiel?: (textePartiel: string) => void,
  ): Promise<string> {
    const tache = this.file.then(() => this.genererEnSerie(messages, onPartiel));
    this.file = tache.catch(() => undefined);
    return tache;
  }

  private prechargement: Promise<boolean> | undefined;
  private generationsDepuisChargement = 0;

  private async charger(index: number): Promise<GenerateurLocal> {
    const tentative = TENTATIVES_LOCALES[index] as TentativeLocale;
    this.publier({ etat: 'chargement', tentative, progression: 0 });
    let minuteur: ReturnType<typeof setTimeout> | undefined;
    try {
      const generateur = await new Promise<GenerateurLocal>((resolve, reject) => {
        let regle = false;
        let annulerWorker: (() => void) | undefined;
        const finir = (action: () => void): void => {
          if (regle) return;
          regle = true;
          action();
        };
        this.annulerChargement = () => {
          annulerWorker?.();
          finir(() => reject(new AnnulationLlm()));
        };
        minuteur = setTimeout(() => {
          annulerWorker?.();
          finir(() => reject(new Error(`Chargement ${tentative.libelle} : délai dépassé`)));
        }, TIMEOUT_CHARGEMENT_MS);
        this.chargeur(
          tentative,
          (progression) => {
            if (this.instantane.etat === 'chargement') {
              this.publier({ etat: 'chargement', tentative, progression });
            }
          },
          (annuler) => {
            annulerWorker = annuler;
          },
        ).then(
          (charge) => {
            if (regle) charge.annuler?.();
            else finir(() => resolve(charge));
          },
          (erreur: unknown) =>
            finir(() => reject(erreur instanceof Error ? erreur : new Error(String(erreur)))),
        );
      });
      this.generateur = generateur;
      this.indexPret = index;
      this.publier({ etat: 'pret', tentative });
      return generateur;
    } finally {
      if (minuteur) clearTimeout(minuteur);
      this.annulerChargement = undefined;
    }
  }


  /**
   * Précharge le modèle dès l'intention d'écrire (focus/saisie), en
   * arrière-plan dans le worker : la première réponse n'attend plus
   * tout le téléchargement. Dédupliqué, échec silencieux (la question
   * réessaiera puis basculera sur le repli classique).
   */
  precharger(): Promise<boolean> {
    if (this.generateur) return Promise.resolve(true);
    this.prechargement ??= this.file
      .then(async () => {
        await this.assurerCharge();
        return true;
      })
      .catch(() => false)
      .finally(() => {
        this.prechargement = undefined;
      });
    return this.prechargement;
  }

  /** Charge la première tentative qui aboutit (WebGPU puis WASM). */
  private async assurerCharge(): Promise<{ generateur: GenerateurLocal; tentative: TentativeLocale }> {
    if (this.generateur && this.indexPret !== undefined) {
      return {
        generateur: this.generateur,
        tentative: TENTATIVES_LOCALES[this.indexPret] as TentativeLocale,
      };
    }
    let dernierEchec: string | undefined;
    for (let index = 0; index < TENTATIVES_LOCALES.length; index += 1) {
      try {
        const generateur = await this.charger(index);
        return { generateur, tentative: TENTATIVES_LOCALES[index] as TentativeLocale };
      } catch (erreur) {
        if (erreur instanceof AnnulationLlm) {
          this.generateur = undefined;
          this.indexPret = undefined;
          this.publier({ etat: 'repos' });
          throw erreur;
        }
        dernierEchec = erreur instanceof Error ? erreur.message : String(erreur);
        this.generateur?.annuler?.();
        this.generateur = undefined;
        this.indexPret = undefined;
      }
    }
    this.publier({ etat: 'repli', ...(dernierEchec ? { dernierEchec } : {}) });
    throw new Error(`Modèle local indisponible${dernierEchec ? ` (${dernierEchec})` : ''}`);
  }

  private async genererEnSerie(
    messages: readonly MessageChat[],
    onPartiel?: (textePartiel: string) => void,
  ): Promise<string> {
    const { generateur, tentative } = await this.assurerCharge();
    this.publier({ etat: 'generation', tentative });
    try {
      const texte = await new Promise<string>((resolve, reject) => {
        const minuteur = setTimeout(() => {
          generateur.annuler?.();
          reject(new Error(`Génération ${tentative.libelle} : délai dépassé`));
        }, TIMEOUT_GENERATION_MS);
        generateur(messages, onPartiel).then(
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
      this.generationsDepuisChargement += 1;
      if (this.generationsDepuisChargement >= GENERATIONS_AVANT_RECYCLAGE) {
        // Recyclage : purge KV/mémoire, rechargement depuis le cache
        // dès maintenant en arrière-plan pour la question suivante.
        generateur.annuler?.();
        this.generateur = undefined;
        this.indexPret = undefined;
        this.generationsDepuisChargement = 0;
        this.publier({ etat: 'repos' });
        void this.precharger();
      } else {
        this.publier({ etat: 'pret', tentative });
      }
      return texte;
    } catch (erreur) {
      if (erreur instanceof AnnulationLlm) {
        this.generateur = undefined;
        this.indexPret = undefined;
        this.publier({ etat: 'repos' });
        throw erreur;
      }
      // Échec de génération : le worker est arrêté, la prochaine
      // question repartira d'un chargement propre (autre tentative
      // incluse) au lieu de réutiliser un moteur cassé.
      const detail = erreur instanceof Error ? erreur.message : String(erreur);
      generateur.annuler?.();
      this.generateur = undefined;
      this.indexPret = undefined;
      this.publier({ etat: 'repli', dernierEchec: detail });
      throw erreur;
    }
  }
}

export const moteurLocalPartage = new MoteurLocalPartage();
