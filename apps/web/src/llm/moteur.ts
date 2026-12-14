/**
 * Moteur LLM partagé des personnages.
 *
 * Un seul petit modèle, chargé paresseusement dans un worker du
 * navigateur, sert les six personnages (le cadrage par personnage vit
 * dans `cadrage.ts`). Rien n'est téléchargé avant la première question
 * libre envoyée : la bibliothèque Transformers.js vient d'un CDN
 * épinglé, le modèle de Hugging Face, et les deux sont ensuite servis
 * par le cache du navigateur (Cache API). Aucun serveur, aucun compte.
 *
 * Historique : la première version tentait Qwen2.5-1.5B (~1,22 Go) sur
 * le fil principal. Chez Patrik, le chargement a gelé le site et la
 * bascule vers le 0,5B n'est jamais arrivée : le délai maximal
 * abandonnait l'attente sans annuler le chargement sous-jacent, qui
 * continuait de consommer mémoire et fil principal. Décision de
 * Patrik le 2026-12-14 : le 1,5B est retiré, seul le petit Qwen 0,5B
 * reste, et tout le travail lourd vit dans un worker isolé
 * (`worker-llm.ts`) que le fil principal peut terminer à tout moment
 * (annulation par l'utilisateur, délai dépassé, échec) pour libérer
 * réellement la mémoire avant la tentative suivante ou le repli
 * classique. Le rendu 3D ne gèle plus pendant le chargement.
 *
 * Tentatives, de la meilleure à la plus dégradée :
 * 1. Qwen2.5-0.5B-Instruct q4f16 sur WebGPU (~483 Mo + ~7 Mo de
 *    tokenizer) : quantization la plus légère viable, français correct
 *    pour des répliques courtes cadrées.
 * 2. Le même Qwen 0,5B en q4 sur WASM/CPU (~512 Mo) si WebGPU a
 *    réellement échoué ou n'est pas exposé ; génération plus lente.
 * Ensuite seulement, le dialogue classique, en tout dernier recours
 * après échec réel. Qwen est sous Apache-2.0.
 */

import type { MessageChat } from './cadrage.ts';
import type { MessageDepuisWorker, MessageVersWorker } from './worker-llm.ts';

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

/** Bibliothèque épinglée, chargée dans le worker à la première question. */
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

/**
 * Générateur prêt : messages cadrés → texte brut du modèle.
 * `annuler` termine le worker sous-jacent : chargement ou génération
 * en cours s'arrêtent pour de vrai et la mémoire est libérée.
 */
export interface GenerateurLlm {
  (messages: readonly MessageChat[]): Promise<string>;
  annuler?: () => void;
}

/**
 * Charge une tentative et rend un générateur. Injectable pour les tests :
 * le chargeur par défaut lance le worker isolé.
 */
export type ChargeurModele = (
  tentative: TentativeModele,
  onProgression: (progression: number) => void,
  /** Le chargeur y dépose son annulation dès qu'elle existe (worker). */
  enregistrerAnnulation?: (annuler: () => void) => void,
) => Promise<GenerateurLlm>;

/** Erreur d'annulation volontaire : ne dégrade pas vers une autre tentative. */
export class AnnulationLlm extends Error {
  constructor() {
    super('Chargement du modèle annulé');
    this.name = 'AnnulationLlm';
  }
}

interface TravailWorker {
  resolve: (texte: string) => void;
  reject: (erreur: Error) => void;
}

/**
 * Chargeur réel : un worker par tentative. Toute erreur, annulation ou
 * délai dépassé termine le worker ; rien ne continue en arrière-plan.
 */
export const chargeurWorker: ChargeurModele = (tentative, onProgression, enregistrerAnnulation) =>
  new Promise<GenerateurLlm>((resolveChargement, rejectChargement) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker-llm.ts', import.meta.url), { type: 'module' });
    } catch (erreur) {
      rejectChargement(erreur instanceof Error ? erreur : new Error(String(erreur)));
      return;
    }
    let termine = false;
    let prochainId = 1;
    const travaux = new Map<number, TravailWorker>();
    let chargementRegle = false;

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

    const generateur: GenerateurLlm = (messages) =>
      new Promise<string>((resolve, reject) => {
        if (termine) {
          reject(new Error('Modèle arrêté'));
          return;
        }
        const id = prochainId;
        prochainId += 1;
        travaux.set(id, { resolve, reject });
        const message: MessageVersWorker = { type: 'generer', id, messages };
        worker.postMessage(message);
      });
    generateur.annuler = () => terminer(new AnnulationLlm());
    enregistrerAnnulation?.(() => terminer(new AnnulationLlm()));

    worker.onmessage = (evenement: MessageEvent<MessageDepuisWorker>) => {
      const message = evenement.data;
      switch (message.type) {
        case 'progression':
          onProgression(message.progression);
          break;
        case 'pret':
          if (!chargementRegle) {
            chargementRegle = true;
            resolveChargement(generateur);
          }
          break;
        case 'reponse': {
          const travail = travaux.get(message.id);
          travaux.delete(message.id);
          travail?.resolve(message.texte);
          break;
        }
        case 'echec': {
          const erreur = new Error(message.message);
          if (message.id === undefined) {
            // Échec de chargement : ce worker ne servira plus.
            terminer(erreur);
          } else {
            const travail = travaux.get(message.id);
            travaux.delete(message.id);
            travail?.reject(erreur);
          }
          break;
        }
      }
    };
    worker.onerror = (evenement) => {
      terminer(new Error(evenement.message || 'Erreur du worker du modèle'));
    };

    const message: MessageVersWorker = { type: 'charger', tentative };
    worker.postMessage(message);
  });

function messageErreur(erreur: unknown): string {
  const brut = erreur instanceof Error ? erreur.message : String(erreur);
  return brut.replace(/\s+/g, ' ').slice(0, 160);
}

/**
 * Moteur partagé : un modèle en mémoire dans son worker, des
 * générations sérialisées, un état observable pour l'interface, et une
 * annulation réelle à tout moment.
 */
export class MoteurLlmPartage {
  private readonly chargeur: ChargeurModele;
  private readonly tentatives: readonly TentativeModele[];
  private generateur: GenerateurLlm | undefined;
  private indexPret: number | undefined;
  private chargementEnCours: Promise<boolean> | undefined;
  /** Générateur de la tentative en cours de chargement (annulable). */
  private annulerChargement: (() => void) | undefined;
  private file: Promise<unknown> = Promise.resolve();
  private instantane: InstantaneMoteur = { etat: 'repos' };
  private readonly auditeurs = new Set<(instantane: InstantaneMoteur) => void>();

  constructor(
    chargeur: ChargeurModele = chargeurWorker,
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
   * Annule le chargement ou la génération en cours : le worker est
   * terminé, la mémoire libérée, l'état revient au repos. La question
   * en cours reçoit alors la réponse classique, sans autre tentative.
   */
  annuler(): void {
    this.annulerChargement?.();
    this.generateur?.annuler?.();
    this.generateur = undefined;
    this.indexPret = undefined;
    if (this.instantane.etat === 'chargement' || this.instantane.etat === 'generation') {
      this.publier({ etat: 'repos' });
    }
  }

  /**
   * Précharge le modèle (première question libre) sans bloquer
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
    // Le chargeur dépose son annulation dès la création du worker :
    // annulation et délai dépassé terminent le worker, mémoire libérée.
    let minuteur: ReturnType<typeof setTimeout> | undefined;
    try {
      const generateur = await new Promise<GenerateurLlm>((resolve, reject) => {
        let regle = false;
        const finir = (action: () => void): void => {
          if (regle) return;
          regle = true;
          action();
        };
        let annulerWorker: (() => void) | undefined;
        this.annulerChargement = () => {
          annulerWorker?.();
          finir(() => reject(new AnnulationLlm()));
        };
        minuteur = setTimeout(() => {
          // Délai dépassé : worker terminé pour de vrai, pas seulement
          // attente abandonnée comme dans la première version.
          annulerWorker?.();
          finir(() =>
            reject(
              new Error(
                `Chargement ${tentative.libelle} : délai dépassé (${Math.round(tentative.timeoutChargementMs / 1000)} s)`,
              ),
            ),
          );
        }, tentative.timeoutChargementMs);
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
            if (regle) {
              // Chargement abandonné entre-temps : worker terminé.
              charge.annuler?.();
              return;
            }
            finir(() => resolve(charge));
          },
          (erreur: unknown) =>
            finir(() => reject(erreur instanceof Error ? erreur : new Error(String(erreur)))),
        );
      }).catch((erreur: unknown) => {
        throw erreur;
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

  private async chargerPremiereTentativePossible(): Promise<boolean> {
    let dernierEchec: string | undefined;
    for (let index = 0; index < this.tentatives.length; index += 1) {
      try {
        await this.chargerTentative(index);
        return true;
      } catch (erreur) {
        if (erreur instanceof AnnulationLlm) {
          this.publier({ etat: 'repos' });
          return false;
        }
        dernierEchec = messageErreur(erreur);
        this.generateur?.annuler?.();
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
   * l'ordre avant de renoncer. Lève une erreur seulement quand toutes
   * ont échoué (ou annulation) : c'est le signal du repli classique.
   */
  generer(messages: readonly MessageChat[]): Promise<string> {
    const tache = this.file.then(() => this.genererEnSerie(messages));
    this.file = tache.catch(() => undefined);
    return tache;
  }

  private async genererEnSerie(messages: readonly MessageChat[]): Promise<string> {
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
        const texte = await new Promise<string>((resolve, reject) => {
          const minuteur = setTimeout(() => {
            // Délai dépassé : on termine le worker, la mémoire est
            // libérée avant la tentative suivante.
            generateur.annuler?.();
            reject(
              new Error(
                `Génération ${tentative.libelle} : délai dépassé (${Math.round(tentative.timeoutGenerationMs / 1000)} s)`,
              ),
            );
          }, tentative.timeoutGenerationMs);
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
        dernierEchec = messageErreur(erreur);
        // Tentative réellement échouée : worker terminé, on dégrade.
        this.generateur?.annuler?.();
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
