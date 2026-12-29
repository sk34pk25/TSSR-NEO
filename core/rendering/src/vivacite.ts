/**
 * Vivacite des personnages : clignements, regard, parole, respiration.
 *
 * Les clips Rocketbox donnent la posture et le geste, mais joues en boucle
 * et sans phase ils rendent tous les visages identiques : un personnage qui
 * ne cligne jamais des yeux ou qui fixe le vide droit devant lui se lit
 * comme une statue, meme bien anime. Ce module ne touche pas au moteur : il
 * calcule, pour un instant et une graine, les petits ecarts qui rendent un
 * visage vivant. Tout est deterministe (aucun Math.random) pour que chaque
 * personnage ait son propre rythme et qu une capture reste reproductible.
 */

/** Angle ramene dans [-PI, PI] par le plus court chemin. */
export function angleCourt(angle: number): number {
  const deuxPi = Math.PI * 2;
  return ((((angle + Math.PI) % deuxPi) + deuxPi) % deuxPi) - Math.PI;
}

/** Nombre pseudo-aleatoire dans [0, 1[, stable pour un couple (graine, rang). */
export function bruit(graine: number, rang: number): number {
  let x = (Math.imul(graine + 1, 374761393) + Math.imul(rang + 1, 668265263)) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Duree d une fermeture de paupieres, en secondes. */
const DUREE_CLIGNEMENT = 0.16;

/**
 * Fermeture des paupieres a l instant donne, de 0 (yeux ouverts) a 1 (ferme).
 *
 * Un clignement dure environ 160 ms et revient toutes les 3 a 5 secondes,
 * avec un double clignement de temps en temps. La periode et le retard
 * dependent de la graine : deux colocataires ne clignent jamais ensemble.
 */
export function clignement(temps: number, graine: number): number {
  const periode = 2.9 + bruit(graine, 1) * 2.4;
  const rang = Math.floor(temps / periode);
  let fermeture = 0;
  for (let k = rang - 1; k <= rang; k += 1) {
    const debut = k * periode + (bruit(graine, k + 2) - 0.5) * 1.6;
    const suite = bruit(graine, k * 3 + 7) > 0.78;
    const passages: readonly (readonly [number, number])[] = suite
      ? [
          [0, 1],
          [0.27, 0.8],
        ]
      : [[0, 1]];
    for (const [decalage, part] of passages) {
      const ecoule = temps - (debut + decalage);
      if (ecoule > 0 && ecoule < DUREE_CLIGNEMENT) {
        fermeture = Math.max(fermeture, Math.sin((ecoule / DUREE_CLIGNEMENT) * Math.PI) * part);
      }
    }
  }
  return fermeture;
}

/** Orientation du regard en radians : lacet (yaw) et tangage (pitch). */
export interface Regard {
  readonly yaw: number;
  readonly pitch: number;
}

function borner(valeur: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, valeur));
}

/**
 * Regard au repos : une derive lente et irreguliere, jamais un point fixe.
 *
 * L amplitude reste volontairement faible (quelques degres) : le corps et la
 * tete tournent deja par les clips et par l orientation de la tache, ce
 * residu ne fait que retirer l impression de masque fige.
 */
export function regardAuRepos(temps: number, graine: number): Regard {
  const p1 = bruit(graine, 11) * Math.PI * 2;
  const p2 = bruit(graine, 12) * Math.PI * 2;
  const p3 = bruit(graine, 13) * Math.PI * 2;
  return {
    yaw: Math.sin(temps * 0.31 + p1) * 0.045 + Math.sin(temps * 0.83 + p2) * 0.02,
    pitch: Math.sin(temps * 0.27 + p3) * 0.015,
  };
}

/**
 * Regard dirige vers une cible (le joueur en face), exprime relativement a
 * l orientation du personnage. Les angles sont plafonnes : une nuque ne se
 * tord pas de 90 degres, au-dela c est le corps qui doit se retourner.
 */
export function regardVise(
  tete: readonly [number, number, number],
  orientation: number,
  cible: readonly [number, number, number],
): Regard {
  const dx = cible[0] - tete[0];
  const dz = cible[2] - tete[2];
  const dy = cible[1] - tete[1];
  const horizontal = Math.hypot(dx, dz);
  return {
    yaw: borner(angleCourt(Math.atan2(dx, dz) - orientation), -0.62, 0.62),
    // rotation.x positive incline la tete vers le bas.
    pitch: borner(-Math.atan2(dy, Math.max(horizontal, 0.05)), -0.28, 0.28),
  };
}

/** Bouche en train de parler : ouverture de machoire et visemes de voyelles. */
export interface Bouche {
  readonly ouverture: number;
  readonly aa: number;
  readonly e: number;
  readonly i: number;
  readonly o: number;
  readonly u: number;
}

/**
 * Mouvement de la bouche pendant une phase de parole.
 *
 * Une enveloppe de syllabes rapide module l ouverture de machoire ; les
 * voyelles se relaient plus lentement, comme des sons successifs. Les valeurs
 * restent modestes pour ne jamais transformer le visage en grimace.
 */
export function boucheQuiParle(temps: number, graine: number): Bouche {
  const phase = bruit(graine, 3) * Math.PI * 2;
  const enveloppe = Math.pow(Math.max(0, Math.sin(temps * 11.4 + phase)), 0.6);
  const te = temps * 1.55 + phase;
  const poids = [
    Math.max(0, Math.sin(te)) ** 2,
    Math.max(0, Math.sin(te + 1.9)) ** 2,
    Math.max(0, Math.sin(te + 3.4)) ** 2,
    Math.max(0, Math.sin(te + 4.7)) ** 2,
    Math.max(0, Math.sin(te + 5.6)) ** 2,
  ];
  const somme = poids.reduce((total, valeur) => total + valeur, 0);
  const part = (rang: number): number =>
    somme > 0 ? ((poids[rang] ?? 0) / somme) * enveloppe * 0.55 : 0;
  return {
    ouverture: enveloppe * 0.3,
    aa: part(0),
    e: part(1),
    i: part(2),
    o: part(3),
    u: part(4),
  };
}

/** Souffle : legere ouverture de poitrine et elevation des epaules. */
export interface Souffle {
  readonly poitrine: number;
}

/**
 * Respiration au repos, 3 a 4 secondes par cycle. L amplitude est une
 * fraction de radian : visible quand on regarde la personne bouger, jamais
 * comme un ballonnement.
 */
export function respiration(temps: number, graine: number): Souffle {
  const periode = 3.4 + bruit(graine, 32) * 0.9;
  const phase = bruit(graine, 31) * Math.PI * 2;
  return { poitrine: Math.sin((temps / periode) * Math.PI * 2 + phase) * 0.012 };
}

/** Intensite d un sourire d accueil, 0..1, qui ne s efface jamais tout a fait. */
export function sourire(temps: number, graine: number): number {
  const phase = bruit(graine, 21) * Math.PI * 2;
  return 0.24 + Math.sin(temps * 0.21 + phase) * 0.06;
}
