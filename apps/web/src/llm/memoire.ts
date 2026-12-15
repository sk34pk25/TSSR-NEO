/**
 * Mémoire locale de chaque personnage (lot D).
 *
 * Chaque personnage se souvient de ses propres échanges avec le joueur,
 * et de rien d'autre : une clé `localStorage` par personnage, bornée en
 * nombre d'échanges et en taille totale pour ne jamais gonfler le stockage
 * du navigateur. Aucune donnée ne quitte la machine ; effacer la mémoire
 * d'un personnage est une opération locale explicite.
 *
 * Le stockage est injectable pour les tests (et pour un futur passage à
 * IndexedDB sans changer les appelants).
 */

export interface EchangeMemoire {
  question: string;
  reponse: string;
  /** D'où vient la réponse ('llm' = ancien service distant, échanges déjà stockés). */
  source: 'llm' | 'local' | 'bibliotheque' | 'classique';
  /** Horodatage epoch ms, pour l'affichage et le tri. */
  ts: number;
}

export interface StockageMemoire {
  getItem(cle: string): string | null;
  setItem(cle: string, valeur: string): void;
  removeItem(cle: string): void;
}

/** Bornes dures : au-delà, les plus anciens échanges sont oubliés. */
export const MAX_ECHANGES_PAR_PERSONNAGE = 8;
export const MAX_CARACTERES_MEMOIRE = 6000;
const MAX_CARACTERES_QUESTION = 500;
const MAX_CARACTERES_REPONSE = 600;

export function cleMemoire(personnageId: string): string {
  return `tssr-neo.llm.memoire.v1.${personnageId}`;
}

function stockageParDefaut(): StockageMemoire | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    // Accès refusé (navigation privée stricte, politique du navigateur) :
    // la mémoire devient volatile, le dialogue continue sans elle.
    return undefined;
  }
}

function estEchange(valeur: unknown): valeur is EchangeMemoire {
  if (typeof valeur !== 'object' || valeur === null) return false;
  const e = valeur as Record<string, unknown>;
  return (
    typeof e.question === 'string' &&
    typeof e.reponse === 'string' &&
    (e.source === 'llm' || e.source === 'local' || e.source === 'bibliotheque' || e.source === 'classique') &&
    typeof e.ts === 'number'
  );
}

/** Ramène une liste d'échanges dans les bornes (plus récents conservés). */
export function bornerEchanges(echanges: readonly EchangeMemoire[]): EchangeMemoire[] {
  const bornes = echanges.slice(-MAX_ECHANGES_PAR_PERSONNAGE).map((e) => ({
    question: e.question.slice(0, MAX_CARACTERES_QUESTION),
    reponse: e.reponse.slice(0, MAX_CARACTERES_REPONSE),
    source: e.source,
    ts: e.ts,
  }));
  while (bornes.length > 1 && JSON.stringify(bornes).length > MAX_CARACTERES_MEMOIRE) {
    bornes.shift();
  }
  return bornes;
}

export class MemoirePersonnage {
  readonly personnageId: string;
  private readonly stockage: StockageMemoire | undefined;
  /** Copie volatile si le stockage persistant est indisponible. */
  private volatile: EchangeMemoire[] = [];

  constructor(personnageId: string, stockage?: StockageMemoire) {
    this.personnageId = personnageId;
    this.stockage = stockage ?? stockageParDefaut();
  }

  lire(): EchangeMemoire[] {
    if (!this.stockage) return [...this.volatile];
    try {
      const brut = this.stockage.getItem(cleMemoire(this.personnageId));
      if (!brut) return [];
      const parsed: unknown = JSON.parse(brut);
      if (!Array.isArray(parsed)) return [];
      return bornerEchanges(parsed.filter(estEchange));
    } catch {
      // Mémoire corrompue ou illisible : on repart de zéro plutôt que
      // de bloquer le dialogue.
      return [];
    }
  }

  ajouter(echange: EchangeMemoire): EchangeMemoire[] {
    const suite = bornerEchanges([...this.lire(), echange]);
    this.volatile = suite;
    if (this.stockage) {
      try {
        this.stockage.setItem(cleMemoire(this.personnageId), JSON.stringify(suite));
      } catch {
        // Quota plein ou écriture refusée : la copie volatile garde la
        // conversation pour la session, sans faire échouer la réponse.
      }
    }
    return suite;
  }

  effacer(): void {
    this.volatile = [];
    try {
      this.stockage?.removeItem(cleMemoire(this.personnageId));
    } catch {
      // Rien à faire : l'oubli volatile est déjà effectif.
    }
  }
}
