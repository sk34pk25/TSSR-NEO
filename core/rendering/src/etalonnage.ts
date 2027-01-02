/**
 * Etalonnage cinema du campus : calculs purs, sans dependance graphique.
 *
 * Tout ce qui se calcule sur le processeur vit ici pour etre verifie par des
 * tests unitaires : bornage des pixels avant le bloom, noyau gaussien tronque
 * a trois ecarts-types, courbe de reponse AgX, LUT 3D de la note cinema,
 * courbe en S, vignettage, aberration chromatique et grain.
 *
 * La chaine graphique (`post-traitement.ts`) ne fait qu'appliquer ces valeurs
 * dans ses shaders : une seule source de verite, verifiee sans GPU.
 */

export type Rgb = readonly [number, number, number];

/** Borne haute, en lumiere lineaire, de tout pixel avant le bloom. */
export const PLAFOND_AVANT_BLOOM = 60;

/**
 * Exposition appliquee avant la courbe de reponse.
 *
 * Mesuree sur les captures du 2027-01-02 : la ou AgX place les tons moyens
 * (autour de 0,5 pour un gris a 18 %), l ancien rendu direct ACES reste deux
 * a trois fois plus sombre. Au-dela d environ 0,1, toute la scene part au
 * blanc et les luminaires sont brules. 0,09 est retenu apres une seconde
 * capture : les demi-teintes se rapprochent du rendu direct sans le bruler.
 */
export const EXPOSITION_CINEMA = 0.09;

/** Taille de la LUT 3D (grains par axe). */
export const TAILLE_LUT = 17;

/**
 * Force de la courbe en S, de 0 (aucune) a 1 (ecrasante).
 *
 * AgX, concu pour garder les hautes lumieres, est plat par nature : sans une
 * courbe en S franche, les captures sortent delavees. 0,85 est le reglage
 * qui redonne du mordant aux demi-teintes sans boucher les ombres.
 */
export const FORCE_COURBE_S = 0.85;

/** Assombrissement des bords : 0 aucun, 1 bords noirs. */
export const FORCE_VIGNETTAGE = 0.34;

/** Demi-decalage maximal des canaux rouge et bleu aux bords, en pixels. */
export const ABERRATION_PX = 0.5;

/** Amplitude du grain fin, en fraction de blanc. */
export const FORCE_GRAIN = 0.032;

/** Decalage radial de l'aberration chromatique pour un point de l'image. */
export function decalageAberration(
  x: number,
  y: number,
  largeur: number,
  hauteur: number,
  force = ABERRATION_PX,
): [number, number] {
  const dx = x - 0.5;
  const dy = y - 0.5;
  const r2 = dx * dx + dy * dy;
  // Aux coins (r2 ~ 0,5) le decalage vaut environ `force` pixel.
  const k = force * 2 * r2;
  return [(dx * k) / Math.max(1, largeur), (dy * k) / Math.max(1, hauteur)];
}

/** Facteur d'assombrissement du vignettage, de 1 au centre a < 1 aux bords. */
export function vignettage(x: number, y: number, force = FORCE_VIGNETTAGE): number {
  const dx = x - 0.5;
  const dy = y - 0.5;
  const l = Math.sqrt(dx * dx + dy * dy) / 0.7071;
  const bord = Math.min(1, Math.max(0, (l - 0.45) / 0.55));
  return 1 - force * bord * bord * (3 - 2 * bord);
}

/**
 * Bruit de grain fin, deterministe pour une position et un numero d'image
 * donnes : il change a chaque image et reste dans [-1, 1].
 */
export function grain(px: number, py: number, image: number): number {
  const a = Math.sin(px * 12.9898 + py * 78.233 + image * 37.719) * 43758.5453;
  const b = Math.sin(px * 39.3467 + py * 11.135 + image * 17.131) * 24634.6345;
  return (a - Math.floor(a)) * 0.6 + (b - Math.floor(b)) * 0.4 - 0.5;
}

/** Ramene une valeur lineaire dans [0, 60] : NaN, infini et negatif exclus. */
export function assainir(valeur: number): number {
  if (!Number.isFinite(valeur)) {
    // NaN et infinis : on les traite comme une absence de lumiere plutot que
    // de les laisser se propager dans le flou et le bloom.
    return 0;
  }
  if (valeur < 0) return 0;
  if (valeur > PLAFOND_AVANT_BLOOM) return PLAFOND_AVANT_BLOOM;
  return valeur;
}

export function assainirCouleur(c: Rgb): [number, number, number] {
  return [assainir(c[0]), assainir(c[1]), assainir(c[2])];
}

/**
 * Poids d'un noyau gaussien separable tronque a `portee` ecarts-types.
 *
 * Le noyau s'arrete a trois ecarts-types : c'est ce qui donne au halo un
 * degrade complet qui s'eteint tout seul jusqu'a zero, sans bord droit.
 * `taps` impair, centre au milieu.
 */
export function noyauGaussien(sigma: number, portee = 3, taps?: number): number[] {
  const ecart = Math.max(1e-3, sigma);
  const rayon = Math.max(1, Math.ceil(portee * ecart));
  const n = taps ?? 2 * rayon + 1;
  const milieu = (n - 1) / 2;
  const demi = n > 1 ? (2 * rayon) / (n - 1) : 1;
  const poids: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const x = (i - milieu) * demi;
    const w = Math.exp(-0.5 * (x / ecart) * (x / ecart));
    poids.push(w);
    total += w;
  }
  return poids.map((w) => w / total);
}

/** Nombre de taps de chaque flou de bloom : 13 = 6 de chaque cote du centre. */
export const TAPS_FLOU = 13;

/**
 * Poids du flou de bloom pour un niveau : gaussienne echantillonnee jusqu'a
 * trois ecarts-types, douze pas lateraux (six de chaque cote).
 */
export function poidsFlou(taps = TAPS_FLOU, portee = 3): number[] {
  // Douze pas de 0,5 sigma : le treizieme tap tombe exactement a trois sigma.
  return noyauGaussien(2, portee, taps);
}

/** Poids des cinq niveaux de bloom, du plus fin au plus large. */
export function poidsBloom(niveaux = 5): number[] {
  const bruts: number[] = [];
  for (let i = 0; i < niveaux; i += 1) bruts.push(Math.pow(0.62, i));
  const total = bruts.reduce((a, b) => a + b, 0);
  return bruts.map((v) => v / total);
}

/** Matrice d'entree AgX (d'apres Troy Sobotka, reprise par three.js). */
const AGX_ENTREE: readonly Rgb[] = [
  [0.842479062253094, 0.0784335999999992, 0.0792237451477643],
  [0.0423282422610123, 0.878468636469772, 0.0791661274605434],
  [0.0423756549057051, 0.0784336, 0.879142973793104],
];

/** Matrice de sortie AgX. */
const AGX_SORTIE: readonly Rgb[] = [
  [1.1271005818144368, -0.11060664309660323, -0.016493938717834573],
  [-0.1413297634984383, 1.157823702216272, -0.016493938717834257],
  [-0.14132976349843826, -0.11060664309660294, 1.2519364065950405],
];

const EV_MIN = -12.47393;
const EV_MAX = 4.026069;

function appliquer(matrice: readonly Rgb[], c: Rgb): [number, number, number] {
  const ligne0 = matrice[0] ?? [0, 0, 0];
  const ligne1 = matrice[1] ?? [0, 0, 0];
  const ligne2 = matrice[2] ?? [0, 0, 0];
  return [
    (ligne0[0] ?? 0) * c[0] + (ligne0[1] ?? 0) * c[1] + (ligne0[2] ?? 0) * c[2],
    (ligne1[0] ?? 0) * c[0] + (ligne1[1] ?? 0) * c[1] + (ligne1[2] ?? 0) * c[2],
    (ligne2[0] ?? 0) * c[0] + (ligne2[1] ?? 0) * c[1] + (ligne2[2] ?? 0) * c[2],
  ];
}

/** Polynome de contraste AgX (approximation de la courbe sigmoide). */
function contrasteAgx(x: number): number {
  const x2 = x * x;
  const x4 = x2 * x2;
  return (
    15.5 * x4 * x2 -
    40.14 * x4 * x +
    31.96 * x4 -
    6.868 * x2 * x +
    0.4298 * x2 +
    0.1191 * x -
    0.00232
  );
}

/**
 * Courbe de reponse AgX : ramene les hautes lumieres sans les bruler et
 * conserve la teinte des sources colorees. Entree : lumiere lineaire
 * (exposition deja appliquee). Sortie : 0..1, proche lineaire.
 */
export function agx(couleur: Rgb, exposition = 1): [number, number, number] {
  const echelle = exposition / 0.6;
  const c: Rgb = [
    Math.max(0, couleur[0]) * echelle,
    Math.max(0, couleur[1]) * echelle,
    Math.max(0, couleur[2]) * echelle,
  ];
  const entree = appliquer(AGX_ENTREE, c);
  const encode: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i += 1) {
    const v = Math.log2(Math.max(1e-8, entree[i] ?? 0));
    const borne = Math.min(EV_MAX, Math.max(EV_MIN, v));
    encode[i] = contrasteAgx((borne - EV_MIN) / (EV_MAX - EV_MIN));
  }
  const sortie = appliquer(AGX_SORTIE, encode);
  return [
    Math.min(1, Math.max(0, sortie[0])),
    Math.min(1, Math.max(0, sortie[1])),
    Math.min(1, Math.max(0, sortie[2])),
  ];
}

/** Encodage lineaire vers sRGB (0..1). */
export function versSrgb(valeur: number): number {
  const v = Math.min(1, Math.max(0, valeur));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

/** Courbe en S franche : contraste en douceur autour du point moyen. */
export function courbeS(valeur: number, force = FORCE_COURBE_S): number {
  const x = Math.min(1, Math.max(0, valeur));
  const s = x * x * (3 - 2 * x);
  return x + (s - x) * force;
}

/** Luminance Rec.709 de valeurs d'affichage. */
export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Note cinema appliquee a une couleur d'affichage (0..1) : c'est la LUT 3D
 * que la chaine graphique echantillonne.
 *
 * - ombres tirees vers le bleu petrole, tons moyens et lumieres vers l'ambre ;
 * - noirs profonds mais jamais bouches (petite remission qui garde du detail) ;
 * - saturation retenue sur la pierre et le sol, pleine sur les neons, l'ambre
 *   des lampes et le rouge des feux ;
 * - le rouge reste profond, jamais rose : le bleu est contenu dans les rouges.
 */
export function teinteCinema(r: number, g: number, b: number): [number, number, number] {
  const l = Math.max(0, Math.min(1, luminance(r, g, b)));
  const ombre = Math.pow(1 - l, 3);
  const lumiere = l * l;

  // 1. Balance : ombres bleu petrole, lumieres ambre.
  let rr = r - 0.03 * ombre + 0.052 * lumiere;
  let gg = g + 0.012 * ombre + 0.024 * lumiere;
  let bb = b + 0.05 * ombre - 0.05 * lumiere;
  rr = Math.max(0, rr);
  gg = Math.max(0, gg);
  bb = Math.max(0, bb);

  // 2. Saturation selon la nature de la couleur.
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const chroma = max - min;
  let s: number;
  if (chroma <= 0.18) {
    s = 0.86; // pierre, sol, murs : retenue
  } else if (chroma >= 0.45) {
    s = 1.2; // neons, ambre des lampes, rouge des feux : pleine
  } else {
    const t = (chroma - 0.18) / (0.45 - 0.18);
    s = 0.86 + t * (1.2 - 0.86);
  }
  rr = l + (rr - l) * s;
  gg = l + (gg - l) * s;
  bb = l + (bb - l) * s;

  // 3. Le rouge ne vire pas au rose : dans un rouge dominant, le bleu est
  // contenu sous un tiers du rouge.
  if (rr > gg && rr > bb) {
    const plafondBleu = gg * 0.9 + rr * 0.28;
    if (bb > plafondBleu) bb = plafondBleu;
  }

  // 4. Noirs profonds mais ouverts : legere remission, jamais 0 absolu.
  // 0,04 et non 0,012 : la courbe en S ensuite ecrase les valeurs tres
  // basses ; il faut cette reserve pour que le noir pur reste au-dessus
  // de 0,005 a l affichage (test « ouvre les noirs sans les boucher »).
  const remission = 0.04;
  rr = remission + rr * (1 - remission);
  gg = remission + gg * (1 - remission);
  bb = remission + bb * (1 - remission);

  return [
    Math.min(1, Math.max(0, rr)),
    Math.min(1, Math.max(0, gg)),
    Math.min(1, Math.max(0, bb)),
  ];
}

/** Note complete d'affichage : LUT puis courbe en S. */
export function noteCinema(r: number, g: number, b: number): [number, number, number] {
  const t = teinteCinema(r, g, b);
  return [courbeS(t[0]), courbeS(t[1]), courbeS(t[2])];
}

/**
 * Construit la LUT 3D de la note cinema, rangee en atlas 2D :
 * largeur = TAILLE * TAILLE (rouge puis tranche de bleu), hauteur = vert.
 * Filtrage au plus proche : la chaine interpole elle-meme les huit coins.
 */
export function construireLUT3D(taille = TAILLE_LUT): Uint8Array<ArrayBuffer> {
  const n = taille;
  const donnees = new Uint8Array(new ArrayBuffer(n * n * n * 4));
  for (let b = 0; b < n; b += 1) {
    for (let g = 0; g < n; g += 1) {
      for (let r = 0; r < n; r += 1) {
        // La LUT ne porte que la teinte : la courbe en S est appliquee une
        // seule fois par la chaine, apres lecture de la LUT.
        const c = teinteCinema(r / (n - 1), g / (n - 1), b / (n - 1));
        const x = r + b * n;
        const y = g;
        const base = (y * (n * n) + x) * 4;
        donnees[base] = Math.round(c[0] * 255);
        donnees[base + 1] = Math.round(c[1] * 255);
        donnees[base + 2] = Math.round(c[2] * 255);
        donnees[base + 3] = 255;
      }
    }
  }
  return donnees;
}
