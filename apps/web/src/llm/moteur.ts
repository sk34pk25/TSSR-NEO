/**
 * Moteur de dialogue des personnages : service distant gratuit.
 *
 * Décision de Patrik le 2026-12-14 au soir : le petit modèle local
 * (Qwen 0,5B, ~483 Mo) sortait du charabia chez lui ; il est retiré.
 * L'intelligence vient de Pollinations Classic, gratuit, sans compte
 * ni clé (donc rien à voler dans le code public du site) :
 * POST https://text.pollinations.ai/ avec les messages cadrés,
 * réponse en texte brut. Limites anonymes par adresse IP du joueur :
 * une requête à la fois, au moins 45 s entre requêtes, au plus
 * 100 réponses par jour (remise à zéro 00:00 UTC) ; au-delà, le
 * service répond 402/429 avec un en-tête Retry-After.
 *
 * Gestion honnête des limites, sans jamais planter le jeu :
 * - l'attente de 45 s entre questions est affichée en compte à
 *   rebours (état `attente`) et annulable ;
 * - un compteur local (localStorage, par jour UTC) suit les
 *   réponses du jour et bloque proprement à 100 ;
 * - 402/429, échec réseau, délai dépassé ou annulation lèvent une
 *   erreur : le service bascule alors sur la bibliothèque locale du
 *   cours puis le dialogue classique (voir `service.ts`).
 * Le service est « best effort », sans garantie : le jeu doit
 * toujours fonctionner sans lui, et c'est le cas.
 */

import type { MessageChat } from './cadrage.ts';

export type EtatMoteur = 'repos' | 'attente' | 'generation' | 'limite' | 'repli';

export const URL_POLLINATIONS = 'https://text.pollinations.ai/';
/** Délai minimal entre deux requêtes anonymes, en ms. */
export const INTERVALLE_MIN_MS = 45_000;
/** Réponses gratuites par jour et par joueur (par IP). */
export const LIMITE_JOUR = 100;
/** Délai maximal d'une réponse distante, en ms. */
export const TIMEOUT_GENERATION_MS = 60_000;

export interface InstantaneMoteur {
  etat: EtatMoteur;
  /** Secondes restantes avant la prochaine question (état attente). */
  attenteSecondes?: number;
  /** Réponses distantes restantes aujourd'hui, si connues. */
  restantesJour?: number;
  /** Dernier échec réel (message court), pour l'indicateur discret. */
  dernierEchec?: string;
}

/** Annulation volontaire : bascule directe sur le repli, sans réessai. */
export class AnnulationLlm extends Error {
  constructor() {
    super('Question annulée');
    this.name = 'AnnulationLlm';
  }
}

/** Limite du service gratuit atteinte (45 s ou quota du jour). */
export class LimiteLlm extends Error {
  readonly retryApresSecondes: number;
  constructor(message: string, retryApresSecondes: number) {
    super(message);
    this.name = 'LimiteLlm';
    this.retryApresSecondes = retryApresSecondes;
  }
}

/** Forme minimale de fetch, injectable pour les tests (jamais d'appel réel en CI). */
export type FetchLlm = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get: (nom: string) => string | null };
  text: () => Promise<string>;
}>;

export interface StockageCompteur {
  getItem: (cle: string) => string | null;
  setItem: (cle: string, valeur: string) => void;
}

export interface OptionsMoteur {
  fetchLlm?: FetchLlm;
  stockage?: StockageCompteur;
  /** Horloge injectable (tests). */
  maintenant?: () => number;
  intervalleMinMs?: number;
  limiteJour?: number;
  timeoutMs?: number;
}

const CLE_COMPTEUR = 'tssr-neo:pollinations-compteur';

function stockageNavigateur(): StockageCompteur | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

function messageErreur(erreur: unknown): string {
  const brut = erreur instanceof Error ? erreur.message : String(erreur);
  return brut.replace(/\s+/g, ' ').slice(0, 160);
}

/**
 * Moteur partagé : une requête distante à la fois pour les six
 * personnages, état observable pour l'interface, annulation réelle.
 */
export class MoteurLlmPartage {
  private readonly fetchLlm: FetchLlm;
  private readonly stockage: StockageCompteur | undefined;
  private readonly maintenant: () => number;
  private readonly intervalleMinMs: number;
  private readonly limiteJour: number;
  private readonly timeoutMs: number;
  private derniereRequete = 0;
  private controleur: AbortController | undefined;
  private annulationDemandee = false;
  private annulerAttente: (() => void) | undefined;
  private file: Promise<unknown> = Promise.resolve();
  private instantane: InstantaneMoteur = { etat: 'repos' };
  private readonly auditeurs = new Set<(instantane: InstantaneMoteur) => void>();

  constructor(options: OptionsMoteur = {}) {
    this.fetchLlm = options.fetchLlm ?? ((url, init) => fetch(url, init) as ReturnType<FetchLlm>);
    this.stockage = options.stockage ?? stockageNavigateur();
    this.maintenant = options.maintenant ?? (() => Date.now());
    this.intervalleMinMs = options.intervalleMinMs ?? INTERVALLE_MIN_MS;
    this.limiteJour = options.limiteJour ?? LIMITE_JOUR;
    this.timeoutMs = options.timeoutMs ?? TIMEOUT_GENERATION_MS;
    this.instantane = { etat: 'repos', restantesJour: this.restantesAujourdhui() };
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

  /** Annule l'attente ou la requête en cours ; repli immédiat côté service. */
  annuler(): void {
    this.annulationDemandee = true;
    this.annulerAttente?.();
    this.controleur?.abort();
    if (this.instantane.etat === 'attente' || this.instantane.etat === 'generation') {
      this.publier({ etat: 'repos', restantesJour: this.restantesAujourdhui() });
    }
  }

  /** Rien à précharger : aucun téléchargement, le service est distant. */
  precharger(): Promise<boolean> {
    return Promise.resolve(true);
  }

  private jourUtc(): string {
    return new Date(this.maintenant()).toISOString().slice(0, 10);
  }

  private compteurJour(): number {
    try {
      const brut = this.stockage?.getItem(CLE_COMPTEUR);
      if (!brut) return 0;
      const lu = JSON.parse(brut) as { jour?: string; nombre?: number };
      return lu.jour === this.jourUtc() && typeof lu.nombre === 'number' ? lu.nombre : 0;
    } catch {
      return 0;
    }
  }

  restantesAujourdhui(): number {
    return Math.max(0, this.limiteJour - this.compteurJour());
  }

  private compterReponse(): void {
    try {
      this.stockage?.setItem(
        CLE_COMPTEUR,
        JSON.stringify({ jour: this.jourUtc(), nombre: this.compteurJour() + 1 }),
      );
    } catch {
      // Quota de stockage plein : le service distant reste l'arbitre (402).
    }
  }

  /** Attente du créneau gratuit, compte à rebours publié, annulable. */
  private async attendreCreneau(): Promise<void> {
    const reste = this.derniereRequete + this.intervalleMinMs - this.maintenant();
    if (reste <= 0) return;
    await new Promise<void>((resolve, reject) => {
      const minuteurRef: { minuteur?: ReturnType<typeof setTimeout>; tic?: ReturnType<typeof setInterval> } = {};
      const finir = (action: () => void): void => {
        if (minuteurRef.minuteur) clearTimeout(minuteurRef.minuteur);
        if (minuteurRef.tic) clearInterval(minuteurRef.tic);
        this.annulerAttente = undefined;
        action();
      };
      this.annulerAttente = () => finir(() => reject(new AnnulationLlm()));
      const publierReste = (): void => {
        const secondes = Math.max(
          0,
          Math.ceil((this.derniereRequete + this.intervalleMinMs - this.maintenant()) / 1000),
        );
        this.publier({
          etat: 'attente',
          attenteSecondes: secondes,
          restantesJour: this.restantesAujourdhui(),
        });
      };
      publierReste();
      minuteurRef.tic = setInterval(publierReste, 1000);
      minuteurRef.minuteur = setTimeout(() => finir(resolve), reste);
    });
  }

  /** Génère une réponse distante ; lève une erreur si limite/échec/annulation. */
  generer(messages: readonly MessageChat[]): Promise<string> {
    const tache = this.file.then(() => this.genererEnSerie(messages));
    this.file = tache.catch(() => undefined);
    return tache;
  }

  private async genererEnSerie(messages: readonly MessageChat[]): Promise<string> {
    this.annulationDemandee = false;
    if (this.restantesAujourdhui() <= 0) {
      this.publier({ etat: 'limite', restantesJour: 0 });
      throw new LimiteLlm('Limite gratuite du jour atteinte (100 réponses)', 0);
    }
    try {
      await this.attendreCreneau();
    } catch (erreur) {
      if (erreur instanceof AnnulationLlm) {
        this.publier({ etat: 'repos', restantesJour: this.restantesAujourdhui() });
      }
      throw erreur;
    }
    this.publier({ etat: 'generation', restantesJour: this.restantesAujourdhui() });
    this.derniereRequete = this.maintenant();
    const controleur = new AbortController();
    this.controleur = controleur;
    const minuteur = setTimeout(() => controleur.abort(), this.timeoutMs);
    try {
      const reponse = await this.fetchLlm(URL_POLLINATIONS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages, private: true }),
        signal: controleur.signal,
      });
      const texte = await reponse.text();
      if (reponse.status === 402 || reponse.status === 429) {
        const retry = Number(reponse.headers.get('Retry-After') ?? '');
        const secondes = Number.isFinite(retry) && retry > 0 ? retry : 45;
        this.derniereRequete = this.maintenant() + secondes * 1000 - this.intervalleMinMs;
        this.publier({
          etat: 'limite',
          attenteSecondes: secondes,
          restantesJour: this.restantesAujourdhui(),
        });
        throw new LimiteLlm(
          `Service gratuit momentanément limité, réessayez dans ${secondes} s`,
          secondes,
        );
      }
      if (!reponse.ok) throw new Error(`Service distant : HTTP ${reponse.status}`);
      const propre = texte.trim();
      if (propre.length < 2) throw new Error('Réponse distante vide');
      this.compterReponse();
      this.publier({ etat: 'repos', restantesJour: this.restantesAujourdhui() });
      return propre;
    } catch (erreur) {
      if (erreur instanceof LimiteLlm) throw erreur;
      if (this.annulationDemandee) {
        this.publier({ etat: 'repos', restantesJour: this.restantesAujourdhui() });
        throw new AnnulationLlm();
      }
      const detail = controleur.signal.aborted
        ? `Service distant : délai dépassé (${Math.round(this.timeoutMs / 1000)} s)`
        : messageErreur(erreur);
      this.publier({
        etat: 'repli',
        dernierEchec: detail,
        restantesJour: this.restantesAujourdhui(),
      });
      throw new Error(detail);
    } finally {
      clearTimeout(minuteur);
      if (this.controleur === controleur) this.controleur = undefined;
    }
  }
}

/** Instance unique partagée par les six personnages. */
export const moteurPartage = new MoteurLlmPartage();
