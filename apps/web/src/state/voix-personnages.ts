import type { NpcVoix } from '@tssr/rendering';

/**
 * Voix audible des personnages, par la synthese vocale du navigateur.
 *
 * Les interpellations et les dialogues etaient uniquement ecrits : on
 * lisait une bulle, personne ne parlait. Ce module fait parler Lea,
 * Camille, Thomas, Yanis, Nadia et Marc avec `speechSynthesis`, sans
 * aucun fichier audio a telecharger.
 *
 * Regles tenues ici, parce qu elles sont faciles a casser ailleurs :
 *
 * - rien ne parle avant un geste de l utilisateur (`debloquer`, appele
 *   au premier clic ou a la premiere touche) : les navigateurs
 *   l exigent, et une voix qui demarre toute seule surprend ;
 * - voix francaise si le navigateur en propose une, feminine ou
 *   masculine selon le personnage ; sinon on laisse le navigateur
 *   choisir avec `lang = fr-FR` plutot que d imposer une voix d une
 *   autre langue, qui prononcerait le francais de travers ;
 * - hauteur et debit propres a chaque personnage (voir `NpcVoix`),
 *   volume qui baisse avec la distance au joueur ;
 * - les reglages existants gouvernent : son coupe dans les reglages,
 *   volumes general et voix, mouvement reduit (pas d interpellation
 *   vocale spontanee, seuls les dialogues ouverts explicitement
 *   parlent), plus un bouton visible pour couper les voix sur place ;
 * - une seule parole a la fois : une nouvelle replique, la fermeture
 *   du dialogue ou le bouton couper annulent la precedente.
 *
 * La synthese et la fabrique d enonces sont injectables : la logique
 * (choix de voix, hauteur, debit, volume, coupures) se verifie en test
 * sans navigateur ni haut-parleur.
 */

/** Une voix proposee par le navigateur, reduite a ce qu on en lit. */
export interface VoixDisponible {
  name: string;
  lang: string;
  default?: boolean;
}

/** Un enonce a prononcer, reduit a ce qu on en regle. */
export interface EnonceVoix {
  text: string;
  lang: string;
  voice: VoixDisponible | null;
  pitch: number;
  rate: number;
  volume: number;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

/** La synthese vocale, reduite a ce qu on en utilise. */
export interface SyntheseVoix {
  speak(enonce: EnonceVoix): void;
  cancel(): void;
  getVoices(): VoixDisponible[];
}

/** Reglages existants qui gouvernent les voix des personnages. */
export interface ReglagesVoix {
  /** Preference « Son actif » des reglages. */
  audioActive: boolean;
  /** Volume de base : volume general x volume voix, entre 0 et 1. */
  volumeBase: number;
  /** Mouvement reduit : pas d interpellation vocale spontanee. */
  reduireMouvement: boolean;
}

export interface RepliqueVoix {
  /** Personnage qui parle, pour savoir quelle parole est en cours. */
  npcId: string;
  voix: NpcVoix;
  texte: string;
  /** Distance joueur-personnage en metres, pour le volume. */
  distance: number;
  /**
   * Interpellation lancee par le personnage quand le joueur approche,
   * par opposition a un dialogue ouvert explicitement par le joueur.
   */
  spontanee?: boolean;
}

/*
 * Prenoms et mentions des voix francaises courantes (Microsoft, Apple,
 * Google). La synthese ne dit pas le genre d une voix : le nom est le
 * seul indice, on le lit donc, accents retires.
 */
const NOMS_FEMININS = [
  'hortense', 'julie', 'amelie', 'audrey', 'virginie', 'celine', 'marie',
  'denise', 'eloise', 'brigitte', 'sylvie', 'chantal', 'alice', 'claire',
  'emma', 'manon', 'sarah', 'google francais', 'female', 'femme', 'feminine',
];
const NOMS_MASCULINS = [
  'paul', 'henri', 'guillaume', 'thomas', 'daniel', 'nicolas', 'pierre',
  'jacques', 'michel', 'antoine', 'louis', 'hugo', 'male', 'homme',
  'masculine',
];

function sansAccents(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function genreDeLaVoix(voix: VoixDisponible): 'femme' | 'homme' | undefined {
  const nom = sansAccents(voix.name);
  if (NOMS_FEMININS.some((indice) => nom.includes(indice))) return 'femme';
  if (NOMS_MASCULINS.some((indice) => nom.includes(indice))) return 'homme';
  return undefined;
}

/**
 * Choisit la voix d un personnage parmi celles du navigateur.
 *
 * Francaises uniquement : a defaut, `undefined`, et l enonce portera
 * `lang = fr-FR` pour laisser le navigateur trancher. Parmi les
 * francaises, le genre demande gagne, puis le francais de France, puis
 * la voix par defaut. Si aucun nom ne dit le genre et qu il y a
 * plusieurs voix francaises, femme et homme prennent deux voix
 * differentes : la hauteur et le debit font le reste.
 */
export function choisirVoix(
  disponibles: readonly VoixDisponible[],
  genre: 'femme' | 'homme',
): VoixDisponible | undefined {
  const francaises = disponibles.filter((voix) =>
    sansAccents(voix.lang).startsWith('fr'),
  );
  if (francaises.length === 0) return undefined;

  const score = (voix: VoixDisponible): number => {
    let points = 0;
    const genreVoix = genreDeLaVoix(voix);
    if (genreVoix === genre) points += 10;
    else if (genreVoix !== undefined) points -= 10;
    if (sansAccents(voix.lang) === 'fr-fr') points += 2;
    if (voix.default === true) points += 1;
    return points;
  };
  const classees = [...francaises].sort(
    (a, b) => score(b) - score(a) || a.name.localeCompare(b.name),
  );
  const meilleure = classees[0] as VoixDisponible;
  if (genreDeLaVoix(meilleure) === undefined && classees.length > 1) {
    // Genre illisible partout : deux voix distinctes valent mieux
    // qu une seule voix pour tout le monde.
    return genre === 'femme' ? meilleure : (classees[1] as VoixDisponible);
  }
  return meilleure;
}

/**
 * Volume selon la distance : plein a portee de conversation (1,2 m et
 * moins), puis decroissance douce. Une interpellation lancee a 3 m
 * s entend sans crier ; un dialogue a 2 m reste clair. Le volume de
 * base (reglages general x voix) multiplie le tout, jamais depasse.
 */
export function volumePourDistance(distance: number, volumeBase = 1): number {
  const base = Math.min(1, Math.max(0, volumeBase));
  if (!Number.isFinite(distance) || distance <= 1.2) return base;
  const attenuation = 1 / (1 + 0.45 * (distance - 1.2));
  return Math.min(1, Math.max(0, base * attenuation));
}

/** Texte pret a prononcer : espaces normalises, apostrophes droites. */
export function texteParlable(texte: string): string {
  return texte.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

/** Synthese du navigateur, si elle existe sur cet appareil. */
function syntheseDuNavigateur(): SyntheseVoix | undefined {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return undefined;
  }
  return window.speechSynthesis as unknown as SyntheseVoix;
}

function enonceDuNavigateur(texte: string): EnonceVoix {
  return new SpeechSynthesisUtterance(texte) as unknown as EnonceVoix;
}

export interface DependancesVoix {
  synthese?: SyntheseVoix | undefined;
  creerEnonce?: (texte: string) => EnonceVoix;
  /** Une parole commence ou finit : la musique doit s effacer. */
  onParole?: (parole: boolean) => void;
}

/**
 * Le haut-parleur des personnages du campus.
 *
 * Une instance par campus monte. Elle ne parle qu apres `debloquer`
 * (premier geste), respecte `configurer` (reglages) et `couper`
 * (bouton visible), et n entretient qu une replique a la fois.
 */
export class VoixPersonnages {
  private readonly synthese: SyntheseVoix | undefined;
  private readonly creerEnonce: (texte: string) => EnonceVoix;
  private readonly onParole: (parole: boolean) => void;
  private reglages: ReglagesVoix = {
    audioActive: true,
    volumeBase: 1,
    reduireMouvement: false,
  };
  private debloque = false;
  private coupe = false;
  /** Replique en cours, et numero pour ignorer les fins perimees. */
  private enCoursInterne: { npcId: string; spontanee: boolean } | undefined;
  private generation = 0;

  constructor(dependances: DependancesVoix = {}) {
    this.synthese =
      'synthese' in dependances ? dependances.synthese : syntheseDuNavigateur();
    this.creerEnonce = dependances.creerEnonce ?? enonceDuNavigateur;
    this.onParole = dependances.onParole ?? (() => undefined);
  }

  /** La synthese vocale existe-t-elle sur cet appareil ? */
  get disponible(): boolean {
    return this.synthese !== undefined;
  }

  /** Le premier geste a-t-il eu lieu ? */
  get estDebloque(): boolean {
    return this.debloque;
  }

  /** Les voix sont-elles coupees par le bouton du campus ? */
  get estCoupe(): boolean {
    return this.coupe;
  }

  /** Qui parle en ce moment, si quelqu un parle. */
  get enCours(): { npcId: string; spontanee: boolean } | undefined {
    return this.enCoursInterne;
  }

  /** Applique les reglages existants ; couper le son fait taire. */
  configurer(reglages: ReglagesVoix): void {
    this.reglages = reglages;
    if (!reglages.audioActive || reglages.volumeBase <= 0) this.taire();
  }

  /**
   * Premier geste de l utilisateur (clic ou touche) : a partir de la,
   * les personnages peuvent parler. Avant, `parler` refuse tout.
   */
  debloquer(): void {
    this.debloque = true;
  }

  /** Bouton couper le son : coupe immediatement, ou reactive. */
  couper(coupe: boolean): void {
    this.coupe = coupe;
    if (coupe) this.taire();
  }

  /**
   * Fait parler un personnage. Rend vrai si la replique part vraiment :
   * faux avant le premier geste, voix coupees, son desactive dans les
   * reglages, interpellation spontanee en mouvement reduit, texte vide
   * ou synthese absente. Une replique en cours est annulee d abord :
   * changement de dialogue ou de personnage, on ne superpose pas.
   */
  parler(replique: RepliqueVoix): boolean {
    const texte = texteParlable(replique.texte);
    if (
      this.synthese === undefined ||
      !this.debloque ||
      this.coupe ||
      !this.reglages.audioActive ||
      this.reglages.volumeBase <= 0 ||
      texte === '' ||
      (replique.spontanee === true && this.reglages.reduireMouvement)
    ) {
      return false;
    }

    this.taire();
    const generation = ++this.generation;
    const enonce = this.creerEnonce(texte);
    enonce.lang = 'fr-FR';
    // Relues a chaque replique : les voix arrivent parfois apres le
    // premier geste, de facon asynchrone selon le navigateur.
    enonce.voice =
      choisirVoix(this.synthese.getVoices(), replique.voix.genre) ?? null;
    enonce.pitch = replique.voix.hauteur;
    enonce.rate = replique.voix.debit;
    enonce.volume = volumePourDistance(replique.distance, this.reglages.volumeBase);
    const fin = (): void => {
      if (generation !== this.generation) return;
      this.enCoursInterne = undefined;
      this.onParole(false);
    };
    enonce.onend = fin;
    enonce.onerror = fin;
    this.enCoursInterne = {
      npcId: replique.npcId,
      spontanee: replique.spontanee === true,
    };
    this.onParole(true);
    this.synthese.speak(enonce);
    return true;
  }

  /** Fait taire la replique en cours, s il y en a une. */
  taire(): void {
    if (this.enCoursInterne === undefined) return;
    this.generation += 1;
    this.enCoursInterne = undefined;
    this.synthese?.cancel();
    this.onParole(false);
  }
}
