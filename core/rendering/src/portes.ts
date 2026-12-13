import { CAMPUS_ZONES } from './campus.ts';
import type { Collider, Vec3 } from './scene3d.ts';

/**
 * Portes coulissantes automatiques du campus.
 *
 * Chaque porte s ouvre a l approche du joueur **et** des personnages :
 * le capteur voit tout le monde, comme dans un vrai batiment. La logique
 * est pure et deterministe (positions + duree), l animation des vantaux
 * et la collision sont appliquees par l application.
 *
 * Collision : l embrasure reste bloquee tant que l ouverture est
 * inferieure a 75 % ; au-dela, le passage est libre. On ne traverse donc
 * jamais une vitre fermee, et un joueur en course (5,4 m/s) declenche le
 * capteur a 3 m, assez tot pour ne pas buter.
 */

export interface PiecePorte {
  id: string;
  base: Vec3;
  /** -1 vantail gauche, +1 vantail droit : sens du coulissement. */
  signe: number;
}

export interface PorteCampus {
  zoneId: string;
  centre: Vec3;
  /** Course d un vantail, en metres, a ouverture complete. */
  course: number;
  pieces: readonly PiecePorte[];
  collider: Collider;
}

/** Distance de declenchement du capteur, en metres. */
export const DISTANCE_CAPTEUR_PORTE = 3.0;
/** Ouverture minimale pour franchir sans collision. */
export const OUVERTURE_FRANCHISSABLE = 0.75;

const DOOR_WIDTH = 2.2;
const DOOR_HEIGHT = 2.35;

let cache: readonly PorteCampus[] | undefined;

/** Geometrie des portes, coherente avec `enveloppe()` du campus. */
export function portesCampus(): readonly PorteCampus[] {
  if (cache !== undefined) return cache;
  cache = CAMPUS_ZONES.map((zone) => {
    const cx = zone.center[0];
    const versCouloir = zone.doorSide === 'south' ? 1 : -1;
    const zPorte = zone.center[2] + versCouloir * (zone.size[1] / 2);
    const largeurBattant = DOOR_WIDTH / 2 - 0.04;
    const pieces: PiecePorte[] = [];
    for (const [cote, signe] of [
      ['g', -1],
      ['d', 1],
    ] as const) {
      pieces.push(
        {
          id: `${zone.id}-door-${cote}`,
          base: [cx + signe * (largeurBattant / 2), DOOR_HEIGHT / 2, zPorte],
          signe,
        },
        {
          id: `${zone.id}-battant-${cote}-montant`,
          base: [cx + signe * 0.03, DOOR_HEIGHT / 2, zPorte],
          signe,
        },
        {
          id: `${zone.id}-battant-${cote}-traverse`,
          base: [cx + signe * (largeurBattant / 2), 0.95, zPorte],
          signe,
        },
        {
          id: `${zone.id}-poignee-${cote}`,
          base: [cx + signe * 0.14, 1.05, zPorte + versCouloir * 0.045],
          signe,
        },
      );
    }
    return {
      zoneId: zone.id,
      centre: [cx, DOOR_HEIGHT / 2, zPorte] as Vec3,
      course: largeurBattant - 0.08,
      pieces,
      collider: {
        id: `${zone.id}-porte-col`,
        min: [cx - DOOR_WIDTH / 2, 0, zPorte - 0.09],
        max: [cx + DOOR_WIDTH / 2, DOOR_HEIGHT, zPorte + 0.09],
      },
    };
  });
  return cache;
}

export interface EtatPorte {
  zoneId: string;
  /** 0 fermee, 1 grande ouverte. */
  ouverture: number;
}

export function etatsPortesInitiaux(): Map<string, EtatPorte> {
  return new Map(portesCampus().map((porte) => [porte.zoneId, { zoneId: porte.zoneId, ouverture: 0 }]));
}

function adoucir(valeur: number): number {
  const borne = Math.max(0, Math.min(1, valeur));
  return borne * borne * (3 - 2 * borne);
}

/**
 * Avance toutes les portes d une duree donnee.
 *
 * `acteurs` : positions du joueur et des personnages. Renvoie les
 * deplacements a appliquer aux pieces et l ensemble des portes encore
 * bloquantes, pour la collision.
 */
export function avancerPortes(
  etats: Map<string, EtatPorte>,
  acteurs: readonly Vec3[],
  deltaSecondes: number,
): {
  patches: { id: string; position: Vec3 }[];
  bloquees: readonly PorteCampus[];
} {
  const delta = Math.max(0, Math.min(0.25, deltaSecondes));
  const patches: { id: string; position: Vec3 }[] = [];
  const bloquees: PorteCampus[] = [];
  for (const porte of portesCampus()) {
    const etat = etats.get(porte.zoneId) ?? { zoneId: porte.zoneId, ouverture: 0 };
    etats.set(porte.zoneId, etat);
    const quelquUn = acteurs.some(
      (acteur) =>
        Math.hypot(acteur[0] - porte.centre[0], acteur[2] - porte.centre[2]) <=
        DISTANCE_CAPTEUR_PORTE,
    );
    const cible = quelquUn ? 1 : 0;
    // Ouverture rapide (0,6 s), fermeture plus lente et douce (1,1 s).
    const vitesse = cible > etat.ouverture ? 1.6 : 0.9;
    const avant = etat.ouverture;
    etat.ouverture =
      cible > etat.ouverture
        ? Math.min(cible, etat.ouverture + vitesse * delta)
        : Math.max(cible, etat.ouverture - vitesse * delta);
    if (etat.ouverture !== avant || etat.ouverture > 0) {
      const glissement = adoucir(etat.ouverture) * porte.course;
      for (const piece of porte.pieces) {
        patches.push({
          id: piece.id,
          position: [piece.base[0] + piece.signe * glissement, piece.base[1], piece.base[2]],
        });
      }
    }
    if (etat.ouverture < OUVERTURE_FRANCHISSABLE) bloquees.push(porte);
  }
  return { patches, bloquees };
}
