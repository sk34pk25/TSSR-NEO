/**
 * Repli local des personnages : Qwen3-0,6B réglé anti-charabia.
 *
 * Décision de Patrik le 2026-12-14 : distant gratuit en principal,
 * mais garder un repli local réglé pour supprimer le charabia du
 * Qwen2.5-0,5B. Qwen3-0,6B est mesuré ~2x meilleur en français
 * (44,9 contre 22,0) ; version navigateur optimisée
 * `onnx-community/Qwen3-0.6B-ONNX-OPT` : q4f16 WebGPU ~355 Mo,
 * q4 WASM ~403 Mo, Apache-2.0. Il ne se télécharge qu'au premier
 * repli réel (distant limité ou absent), dans un worker isolé
 * annulable, puis reste en cache navigateur.
 *
 * Réglages anti-charabia (voir aussi `cadrage.ts`) :
 * - réflexion (« thinking ») désactivée : `/no_think` dans le prompt
 *   système local et blocs `<think>…</think>` retirés à la relecture ;
 * - température basse (0,3), top_p 0,8, pénalité de répétition 1,2 ;
 * - prompt système raccourci avec exemples de bonnes réponses
 *   (`construireMessagesLocaux`), mémoire limitée à 2 échanges.
 */

import type { MessageChat } from './cadrage.ts';
import { AnnulationLlm } from './moteur.ts';
import type { MessageDepuisWorker, MessageVersWorker } from './worker-llm.ts';

/** Bibliothèque épinglée, chargée dans le worker au premier repli. */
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
  max_new_tokens: 90,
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
  (messages: readonly MessageChat[]): Promise<string>;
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
      { resolve: (t: string) => void; reject: (e: Error) => void }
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
    const generateur: GenerateurLocal = (messages) =>
      new Promise<string>((resolve, reject) => {
        if (termine) {
          reject(new Error('Modèle local arrêté'));
          return;
        }
        const id = prochainId;
        prochainId += 1;
        travaux.set(id, { resolve, reject });
        const message: MessageVersWorker = { type: 'generer', id, messages };
        worker.postMessage(message);
      });
    generateur.annuler = () => terminer(new AnnulationLlm());
    enregistrer?.(() => terminer(new AnnulationLlm()));
    worker.onmessage = (evenement: MessageEvent<MessageDepuisWorker>) => {
      const message = evenement.data;
      if (message.type === 'progression') onProgression(message.progression);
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

const TIMEOUT_CHARGEMENT_MS = 300_000;
const TIMEOUT_GENERATION_MS = 120_000;

/**
 * Moteur local partagé : chargé seulement au premier repli réel,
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

  generer(messages: readonly MessageChat[]): Promise<string> {
    const tache = this.file.then(() => this.genererEnSerie(messages));
    this.file = tache.catch(() => undefined);
    return tache;
  }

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

  private async genererEnSerie(messages: readonly MessageChat[]): Promise<string> {
    let dernierEchec: string | undefined;
    const depart = this.indexPret ?? 0;
    for (let index = depart; index < TENTATIVES_LOCALES.length; index += 1) {
      const tentative = TENTATIVES_LOCALES[index] as TentativeLocale;
      try {
        const generateur =
          this.generateur && this.indexPret === index ? this.generateur : await this.charger(index);
        this.publier({ etat: 'generation', tentative });
        const texte = await new Promise<string>((resolve, reject) => {
          const minuteur = setTimeout(() => {
            generateur.annuler?.();
            reject(new Error(`Génération ${tentative.libelle} : délai dépassé`));
          }, TIMEOUT_GENERATION_MS);
          generateur(messages).then(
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
        this.publier({ etat: 'pret', tentative });
        return texte;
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
}

export const moteurLocalPartage = new MoteurLocalPartage();
