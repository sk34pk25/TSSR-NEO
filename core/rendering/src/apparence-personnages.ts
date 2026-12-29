import * as THREE from 'three';

/**
 * Apparence naturelle des personnages Rocketbox.
 *
 * Les modeles importes arrivent avec un materiau standard et des cartes
 * metal/rugosite (glTF, canaux B/G) dont le canal de rugosite est presque
 * noir : 0,05 en moyenne sur les visages. La rugosite finale etant le produit
 * du facteur du materiau par cette carte, les visages et les vetements
 * devenaient des surfaces luisantes, comme vernies, sous la lumiere et
 * l'environnement de la scene.
 *
 * On remplace donc cette carte defaillante par un reglage natif :
 * - peau : rugosite elevee (0,72 a 0,90) avec un leger relief de pores
 *   genere proceduralement, rejoue a petite echelle, qui casse l'aspect lisse
 *   de plastique sans toucher a la photo de la peau ni aux sourcils ;
 * - vetements : rugosite mate de tissu (0,78 a 0,94) avec une trame tres
 *   discrete, pour retrouver un grain de textile au lieu d'un cuir verni ;
 * - cheveux : carte retiree, rugosite adoucie et environnement baisse.
 * Les lunettes gardent leur reflet, c'est leur matiere.
 *
 * Tout est deterministe (aucun tirage aleatoire) et idempotent : les clones
 * d'un personnage partagent le meme materiau, il ne faut pas empiler les
 * reglages a chaque apparition.
 */

/** Rugosites effectives de la micro-carte de peau (canal G, 0 a 255). */
export const RUGOSITE_PEAU_MIN = 0.72;
export const RUGOSITE_PEAU_MAX = 0.9;
/** Rugosites effectives de la micro-carte de tissu. */
export const RUGOSITE_TISSU_MIN = 0.78;
export const RUGOSITE_TISSU_MAX = 0.94;
/** Environnement sollicite : un decor interieur eclaire, pas un studio photo. */
export const ENVIRONNEMENT_PEAU = 0.16;
export const ENVIRONNEMENT_TISSU = 0.2;
export const ENVIRONNEMENT_CHEVEUX = 0.22;
/** Specularite des materiaux physiques (KHR_materials_specular : 0,7 d origine). */
export const SPECULARITE_PEAU = 0.28;
export const SPECULARITE_TISSU = 0.3;
/** Force du relief de pores et de trame (unites de bumpMap Three.js). */
export const RELIEF_PEAU = 0.012;
export const RELIEF_TISSU = 0.005;
/** Nombre de repetitions de la micro-texture sur l'atlas du personnage. */
export const REPETITION_MICRO_PEAU = 6;
export const REPETITION_MICRO_TISSU = 10;

export type PartiePersonnage = 'peau' | 'tissu' | 'cheveux' | 'verre' | 'inconnue';

/** Classe un materiau Rocketbox d'apres son nom (f014_head, m025_body, ...). */
export function partiePersonnage(nom: string): PartiePersonnage {
  const n = nom.toLowerCase();
  if (n.includes('glass') || n.includes('lunette') || n.includes('verre')) return 'verre';
  if (n.endsWith('_head') || n.includes('_head_') || n.includes('skin')) return 'peau';
  if (n.endsWith('_body') || n.includes('_body_')) return 'tissu';
  if (n.includes('opacity') || n.includes('hair') || n.includes('lash')) return 'cheveux';
  return 'inconnue';
}

/** Entier 0..1 stable, sans Math.random : meme graine, meme valeur partout. */
function aleatoireEntier(x: number, y: number, graine: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(graine, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0xffffffff;
}

/** Bruit de valeurs lisse et periodique sur [0,1) : la texture se raccorde. */
function bruitPeriodique(u: number, v: number, periode: number, graine: number): number {
  const x = u * periode;
  const y = v * periode;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const lx = fx * fx * (3 - 2 * fx);
  const ly = fy * fy * (3 - 2 * fy);
  const i0 = ((x0 % periode) + periode) % periode;
  const i1 = (i0 + 1) % periode;
  const j0 = ((y0 % periode) + periode) % periode;
  const j1 = (j0 + 1) % periode;
  const a = aleatoireEntier(i0, j0, graine);
  const b = aleatoireEntier(i1, j0, graine);
  const c = aleatoireEntier(i0, j1, graine);
  const d = aleatoireEntier(i1, j1, graine);
  const haut = a + (b - a) * lx;
  const bas = c + (d - c) * lx;
  return haut + (bas - haut) * ly;
}

function textureMicro(
  donnees: Uint8Array<ArrayBuffer>,
  taille: number,
  repetition: number,
): THREE.DataTexture {
  const texture = new THREE.DataTexture(donnees, taille, taille, THREE.RGBAFormat);
  texture.name = 'micro-surface-personnage';
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repetition, repetition);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Micro-carte de peau : trois echelles de bruit (pores fins, grain, legeres
 * irregularites) combinees en une rugosite douce. Les canaux R, G et B sont
 * egaux pour servir a la fois de roughnessMap (canal G) et de bumpMap (canal R).
 */
export function donneesMicroPeau(taille = 128, graine = 17): Uint8Array<ArrayBuffer> {
  const donnees = new Uint8Array(new ArrayBuffer(taille * taille * 4));
  for (let y = 0; y < taille; y += 1) {
    for (let x = 0; x < taille; x += 1) {
      const u = (x + 0.5) / taille;
      const v = (y + 0.5) / taille;
      const pores = bruitPeriodique(u, v, 32, graine + 11);
      const grain = bruitPeriodique(u, v, 16, graine + 29);
      const taches = bruitPeriodique(u, v, 8, graine + 47);
      const n = pores * 0.5 + grain * 0.3 + taches * 0.2;
      const rugosite = RUGOSITE_PEAU_MIN + (RUGOSITE_PEAU_MAX - RUGOSITE_PEAU_MIN) * n;
      const octet = Math.max(0, Math.min(255, Math.round(rugosite * 255)));
      const i = (y * taille + x) * 4;
      donnees[i] = octet;
      donnees[i + 1] = octet;
      donnees[i + 2] = octet;
      donnees[i + 3] = 255;
    }
  }
  return donnees;
}

/**
 * Micro-carte de tissu : trame croisee (fils horizontaux et verticaux) usee
 * par un bruit irregulier, comme un textile vu de pres. Meme encodage que la peau.
 */
export function donneesMicroTissu(taille = 128, graine = 73): Uint8Array<ArrayBuffer> {
  const donnees = new Uint8Array(new ArrayBuffer(taille * taille * 4));
  for (let y = 0; y < taille; y += 1) {
    for (let x = 0; x < taille; x += 1) {
      const u = (x + 0.5) / taille;
      const v = (y + 0.5) / taille;
      const filH = 0.5 + 0.5 * Math.sin(2 * Math.PI * u * 32);
      const filV = 0.5 + 0.5 * Math.sin(2 * Math.PI * v * 32);
      const trame = (filH + filV) * 0.5;
      const irregulier = bruitPeriodique(u, v, 16, graine + 5);
      const n = trame * 0.6 + irregulier * 0.4;
      const rugosite = RUGOSITE_TISSU_MIN + (RUGOSITE_TISSU_MAX - RUGOSITE_TISSU_MIN) * n;
      const octet = Math.max(0, Math.min(255, Math.round(rugosite * 255)));
      const i = (y * taille + x) * 4;
      donnees[i] = octet;
      donnees[i + 1] = octet;
      donnees[i + 2] = octet;
      donnees[i + 3] = 255;
    }
  }
  return donnees;
}

export function textureMicroPeau(taille = 128, graine = 17): THREE.DataTexture {
  return textureMicro(donneesMicroPeau(taille, graine), taille, REPETITION_MICRO_PEAU);
}

export function textureMicroTissu(taille = 128, graine = 73): THREE.DataTexture {
  return textureMicro(donneesMicroTissu(taille, graine), taille, REPETITION_MICRO_TISSU);
}

function reglerSpecularite(materiau: THREE.MeshStandardMaterial, valeur: number): void {
  const physique = materiau as THREE.MeshPhysicalMaterial;
  if (physique.isMeshPhysicalMaterial) {
    physique.specularIntensity = valeur;
    physique.clearcoat = 0;
    physique.sheen = 0;
  }
}

/**
 * Rend la peau, les vetements et les cheveux d'un personnage mats et textures.
 * Sans effet sur les lunettes et sur les materiaux deja convertis (Lambert).
 */
export function naturaliserApparencePersonnage(materiau: THREE.Material): void {
  const standard = materiau as THREE.MeshStandardMaterial;
  if (!standard.isMeshStandardMaterial) return;
  const partie = partiePersonnage(standard.name ?? '');
  if (partie === 'verre' || partie === 'inconnue') return;
  if (standard.userData.apparenceNaturelle === true) return;
  standard.userData.apparenceNaturelle = true;
  standard.metalness = 0;
  standard.metalnessMap = null;

  if (partie === 'peau') {
    const micro = textureMicroPeau();
    standard.roughnessMap = micro;
    standard.bumpMap = micro;
    standard.bumpScale = RELIEF_PEAU;
    standard.roughness = 1;
    standard.envMapIntensity = ENVIRONNEMENT_PEAU;
    reglerSpecularite(standard, SPECULARITE_PEAU);
    return;
  }
  if (partie === 'tissu') {
    const micro = textureMicroTissu();
    standard.roughnessMap = micro;
    standard.bumpMap = micro;
    standard.bumpScale = RELIEF_TISSU;
    standard.roughness = 1;
    standard.envMapIntensity = ENVIRONNEMENT_TISSU;
    reglerSpecularite(standard, SPECULARITE_TISSU);
    return;
  }
  // Cheveux et cils : pas de micro-relief, un simple fini doux.
  standard.roughnessMap = null;
  standard.roughness = 0.72;
  standard.envMapIntensity = ENVIRONNEMENT_CHEVEUX;
  reglerSpecularite(standard, SPECULARITE_TISSU);
}
