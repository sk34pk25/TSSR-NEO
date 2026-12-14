import type { MaterialSpec, Vec3 } from './scene3d.ts';

/**
 * Bibliotheque de materiaux du campus.
 *
 * L ancienne palette comptait six entrees, toutes anthracite bleutees : la
 * surface la plus claire du batiment plafonnait a 0,15 de luminance et les six
 * materiaux avaient un canal bleu superieur au canal rouge. Il n existait donc
 * ni contraste possible, ni un seul ton chaud, ce qui donnait a l ensemble
 * l aspect d un batiment evacue la nuit.
 *
 * Les valeurs ci-dessous decrivent un batiment tertiaire ordinaire : des murs
 * clairs, du bois, de la moquette, du textile, du metal peint. Les tons froids
 * subsistent la ou ils sont vrais, c est-a-dire dans les locaux techniques.
 */

/** Cree un materiau a partir d une couleur en pourcentage 0..255, plus lisible. */
function rgb(r: number, g: number, b: number, extra: Partial<MaterialSpec> = {}): MaterialSpec {
  return {
    color: [r / 255, g / 255, b / 255] as Vec3,
    metallic: 0,
    roughness: 0.85,
    ...extra,
  };
}

export const MATERIALS = {
  // ------------------------------------------------------------- gros oeuvre
  /** Peinture mate claire, la surface dominante d un batiment de bureaux. */
  murClair: rgb(238, 232, 222, { roughness: 0.94, texture: 'grain' }),
  /** Rappel de couleur sur un pan de mur, pour distinguer une piece d une autre. */
  murAccentChaud: rgb(198, 152, 112, { roughness: 0.9, texture: 'grain' }),
  murAccentVert: rgb(106, 144, 118, { roughness: 0.9, texture: 'grain' }),
  murAccentBleu: rgb(96, 130, 158, { roughness: 0.9, texture: 'grain' }),
  /** Beton lisse des locaux techniques, franchement plus froid et plus sombre. */
  betonTechnique: rgb(116, 126, 138, { roughness: 0.95, texture: 'grain' }),
  plafondAcoustique: rgb(244, 242, 238, {
    roughness: 0.98,
    texture: 'plafond',
    // Rebond lumineux simule : sans lui le plafond reste noir entre les
    // luminaires, quelle que soit l ambiance de la piece.
    emissive: [0.62, 0.6, 0.56],
    emissiveIntensity: 0.08,
  }),
  plinthe: rgb(52, 54, 60, { roughness: 0.7, texture: 'metal' }),

  // ------------------------------------------------------------------- sols
  moquetteBureau: rgb(92, 104, 124, { roughness: 0.99, texture: 'moquette' }),
  moquetteChaude: rgb(148, 118, 96, { roughness: 0.99, texture: 'moquette' }),
  parquet: rgb(178, 128, 78, { roughness: 0.62, texture: 'parquet' }),
  carrelageHall: rgb(222, 216, 204, { metallic: 0.04, roughness: 0.35, texture: 'dalles' }),
  solTechnique: rgb(96, 108, 120, { metallic: 0.08, roughness: 0.55, texture: 'dalles' }),
  dalleAntistatique: rgb(66, 78, 96, { metallic: 0.1, roughness: 0.45, texture: 'dalles' }),

  // -------------------------------------------------------------- mobilier
  boisClair: rgb(196, 148, 96, { roughness: 0.55, texture: 'bois' }),
  boisFonce: rgb(108, 72, 46, { roughness: 0.6, texture: 'bois' }),
  stratifieBlanc: rgb(226, 224, 220, { roughness: 0.4, texture: 'grain' }),
  metalPeintSombre: rgb(58, 60, 64, { metallic: 0.55, roughness: 0.42, texture: 'metal' }),
  metalBrosse: rgb(158, 162, 168, { metallic: 0.8, roughness: 0.32, texture: 'metal' }),
  tissuSiege: rgb(44, 92, 140, { roughness: 0.96, texture: 'tissu' }),
  tissuCanape: rgb(172, 108, 88, { roughness: 0.96, texture: 'tissu' }),
  plastiqueSombre: rgb(38, 40, 44, { roughness: 0.5, texture: 'grain' }),
  plastiqueClair: rgb(214, 212, 208, { roughness: 0.55, texture: 'grain' }),

  // ------------------------------------------------------- materiel actif
  chassisReseau: rgb(44, 48, 54, { metallic: 0.6, roughness: 0.38, texture: 'perfore' }),
  baieMetal: rgb(34, 36, 40, { metallic: 0.7, roughness: 0.38, texture: 'perfore' }),
  panneauBrassage: rgb(198, 200, 202, { metallic: 0.3, roughness: 0.4, texture: 'metal' }),
  /** Carrosserie de climatisation : plastique clair perfore, pas un bloc lisse. */
  climPerforee: rgb(214, 212, 208, { roughness: 0.55, texture: 'perfore' }),
  /** Panneau porte-outils perfore (pegboard) de l atelier. */
  panneauOutils: rgb(148, 118, 90, { roughness: 0.8, texture: 'perfore' }),

  // ------------------------------------------------------------- vitrages
  /*
   * Verre interieur : franchement desature. Une teinte trop marquee ressortait
   * comme un panneau lumineux cyan et redonnait a l ensemble l aspect science
   * fiction qu on cherche precisement a quitter.
   */
  vitrageInterieur: rgb(222, 226, 228, {
    metallic: 0.02,
    roughness: 0.05,
    opacity: 0.11,
  }),
  vitrageExterieur: rgb(174, 202, 216, {
    metallic: 0.02,
    roughness: 0.05,
    opacity: 0.24,
  }),
  menuiserie: rgb(70, 72, 76, { metallic: 0.4, roughness: 0.45, texture: 'metal' }),

  // ------------------------------------------------------------- vegetal
  feuillage: rgb(76, 128, 84, { roughness: 0.92, texture: 'feuillage' }),
  potTerreCuite: rgb(168, 104, 76, { roughness: 0.9, texture: 'grain' }),
  terreau: rgb(58, 46, 38, { roughness: 1, texture: 'grain' }),

  // ------------------------------------------- emissif : ecrans et temoins
  /** Luminaire tertiaire : blanc chaud, jamais cyan. */
  luminaire: {
    color: [1, 0.96, 0.9],
    emissive: [1, 0.94, 0.84],
    emissiveIntensity: 2.2,
    roughness: 0.9,
  } as MaterialSpec,
  ecranAllume: {
    color: [0.1, 0.12, 0.15],
    emissive: [0.34, 0.46, 0.6],
    emissiveIntensity: 1.5,
    roughness: 0.25,
    // Contenu d ecran procedural : sans motif, la dalle emettait un aplat
    // bleu uniforme, immediatement lu comme un panneau lumineux.
    texture: 'ecran',
  } as MaterialSpec,
  ecranEteint: rgb(24, 26, 30, { metallic: 0.2, roughness: 0.2, texture: 'metal' }),

  tapisBleu: rgb(96, 116, 138, { roughness: 0.99, texture: 'moquette' }),
  tapisTerracotta: rgb(160, 120, 98, { roughness: 0.99, texture: 'moquette' }),
  tapisVert: rgb(104, 138, 112, { roughness: 0.99, texture: 'moquette' }),
  afficheBleue: rgb(84, 116, 149, { roughness: 0.7, texture: 'grain' }),
  afficheOrange: rgb(198, 144, 104, { roughness: 0.7, texture: 'grain' }),
  afficheVerte: rgb(102, 144, 115, { roughness: 0.7, texture: 'grain' }),
  afficheRouge: rgb(169, 100, 94, { roughness: 0.7, texture: 'grain' }),
  rougeSecurite: rgb(190, 44, 38, { metallic: 0.3, roughness: 0.4, texture: 'metal' }),
  marquageJaune: rgb(205, 176, 95, { roughness: 0.8, texture: 'grain' }),
  pave: rgb(196, 188, 172, { roughness: 0.9, texture: 'dalles' }),
  terre: rgb(92, 70, 52, { roughness: 1, texture: 'grain' }),
  tronc: rgb(96, 72, 52, { roughness: 0.95, texture: 'grain' }),
  feuillageClair: rgb(110, 162, 98, { roughness: 0.92, texture: 'feuillage' }),
  feuillageFonce: rgb(48, 104, 64, { roughness: 0.92, texture: 'feuillage' }),
  fleurRouge: rgb(174, 93, 93, { roughness: 0.85, texture: 'grain' }),
  fleurJaune: rgb(214, 188, 113, { roughness: 0.85, texture: 'grain' }),
  fleurBlanche: rgb(236, 233, 224, { roughness: 0.85, texture: 'grain' }),

  // ------------------------------------------- design : accents et signaletique
  /** Lambris colore bas de mur, decline par zone via teinte(). */
  lambris: rgb(122, 134, 142, { roughness: 0.82, texture: 'grain' }),
  /** Tasseaux bois des cloisons decoratives. */
  tasseau: rgb(168, 116, 70, { roughness: 0.58, texture: 'bois' }),
  /** Bandeau de sol / cheminement colore. */
  cheminement: rgb(110, 140, 144, { roughness: 0.85, texture: 'grain' }),
  nuage: rgb(250, 252, 255, { roughness: 1 }),
  soleil: {
    color: [1, 0.92, 0.66],
    emissive: [1, 0.88, 0.55],
    emissiveIntensity: 2.4,
    roughness: 1,
  } as MaterialSpec,
  toitVoisin: rgb(150, 92, 74, { roughness: 0.9, texture: 'grain' }),
  facadeVoisinA: rgb(226, 196, 168, { roughness: 0.92, texture: 'grain' }),
  facadeVoisinB: rgb(178, 200, 220, { roughness: 0.92, texture: 'grain' }),

  // ---------------------------------------------------------- exterieur
  cielJour: rgb(138, 188, 224, { roughness: 1 }),
  pelouse: rgb(96, 148, 88, { roughness: 1, texture: 'pelouse' }),
  bitume: rgb(66, 70, 80, { roughness: 0.95, texture: 'bitume' }),
} as const satisfies Record<string, MaterialSpec>;

export type MaterialName = keyof typeof MATERIALS;

/** Variante d un materiau, pour eviter que deux objets voisins soient identiques. */
export function teinte(base: MaterialSpec, facteur: number): MaterialSpec {
  return {
    ...base,
    color: [
      Math.min(1, base.color[0] * facteur),
      Math.min(1, base.color[1] * facteur),
      Math.min(1, base.color[2] * facteur),
    ] as Vec3,
  };
}

/** Temoin lumineux d equipement : la couleur porte l etat, pas la decoration. */
export function temoin(couleur: Vec3, intensite = 1.9): MaterialSpec {
  return {
    color: couleur,
    emissive: couleur,
    emissiveIntensity: intensite,
    roughness: 0.4,
    metallic: 0,
  };
}
