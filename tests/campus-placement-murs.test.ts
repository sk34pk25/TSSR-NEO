import { describe, expect, it } from 'vitest';
import { buildCampusScene, CAMPUS_ZONES, npcs } from '@tssr/rendering';

/**
 * Placement murs/coins (refonte v4, lot B, retour de Patrik).
 *
 * Les accessoires au sol et les plantes etaient eparpilles au milieu des
 * pieces (corbeille au centre de la salle reseau, plante dans un bureau,
 * corbeille dans une baie du datacenter, plante au bord d une embrasure
 * du couloir...). Regle desormais : chaque accessoire au sol, plante,
 * tour PC, rouleau/cables au sol, lampadaire, table d appoint et
 * imprimante est plaque a un mur ou un coin (centre a 0,35-0,55 m en
 * nominal, 0,65 m max apres la variation aleatoire des plantes), jamais
 * dans une embrasure de porte (2,2 m), jamais sur une destination NPC,
 * et sans chevaucher le collider d un meuble.
 *
 * Faux positifs documentes, exclus du controle de chevauchement :
 * - les colliders de murs/gaines/trumeaux : etre plaque au mur est le but,
 *   et la primitive des plantes (feuillage) sur-approxime l emprise reelle ;
 * - le propre collider de l objet controle (meme centre).
 * Tolerance de 2 cm : les AABB de colliders sur-approximent les objets
 * tournes (cartons, plantes), un contact de quelques millimetres n est
 * pas un enfoncement visible.
 */

const scene = buildCampusScene({ avecPersonnages: false });

const CORRIDOR_HALF = 2.4;
const DOOR_WIDTH = 2.2;
const DISTANCE_MUR_MAX = 0.65;
const TOLERANCE = 0.02;

/** Modeles poses au sol controles (les exemplaires sur meuble sont ignores). */
const ASSETS_SOL = new Set([
  'plante-pot',
  'plante-pot-01',
  'carton-ferme',
  'carton-ouvert',
  'corbeille',
  'plante-petite-a',
  'plante-petite-b',
  'tour-pc',
  'cables-reseau',
  'imprimante',
  'portemanteau',
]);

interface ObjetSol {
  nom: string;
  x: number;
  z: number;
  /** Demi-emprise AABB au sol. */
  hx: number;
  hz: number;
}

const objets: ObjetSol[] = [];

for (const node of scene.nodes) {
  if (node.model && ASSETS_SOL.has(node.model.assetId) && node.instances) {
    const hauteur = node.size?.[1] ?? node.height ?? 0;
    for (let i = 0; i < node.instances.length; i += 16) {
      const m = node.instances;
      const echelle = Math.abs(m[i + 5] ?? 1);
      const baseY = (m[i + 13] ?? 0) - (hauteur / 2) * echelle;
      // Sur une table/un etabli (y > 0,12) : ce n est pas un objet au sol.
      if (baseY > 0.12) continue;
      const x = m[i + 12] ?? 0;
      const z = m[i + 14] ?? 0;
      // Propre collider (meme centre) : son AABB fait foi pour l emprise.
      const propre = scene.colliders.find(
        (c) =>
          Math.abs((c.min[0] + c.max[0]) / 2 - x) < 0.02 &&
          Math.abs((c.min[2] + c.max[2]) / 2 - z) < 0.02 &&
          c.min[1] < 0.12,
      );
      const hxBrut = ((node.size?.[0] ?? (node.radius ?? 0.25) * 2) / 2) * echelle;
      const hzBrut = ((node.size?.[2] ?? (node.radius ?? 0.25) * 2) / 2) * echelle;
      objets.push({
        nom: `${node.id} (${node.model.assetId})`,
        x,
        z,
        hx: propre ? (propre.max[0] - propre.min[0]) / 2 : hxBrut,
        hz: propre ? (propre.max[2] - propre.min[2]) / 2 : hzBrut,
      });
    }
  }
  // Rouleaux de cable : cylindres couches, noeuds conserves tels quels.
  if (node.id.includes('-rouleau-')) {
    objets.push({
      nom: node.id,
      x: node.position[0],
      z: node.position[2],
      hx: node.radius ?? 0.26,
      hz: (node.height ?? 0.42) / 2,
    });
  }
  // Lampadaire et table d appoint : seuls l abat-jour / le plateau gardent
  // leur identifiant apres compaction (le pied est fusionne par materiau).
  if (node.id.endsWith('-lampadaire-abat') || node.id.endsWith('-appoint-plateau')) {
    objets.push({
      nom: node.id,
      x: node.position[0],
      z: node.position[2],
      hx: node.radius ?? 0.25,
      hz: node.radius ?? 0.25,
    });
  }
}

interface Espace {
  nom: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const espaces: Espace[] = CAMPUS_ZONES.map((zone) => ({
  nom: zone.id,
  minX: zone.center[0] - zone.size[0] / 2,
  maxX: zone.center[0] + zone.size[0] / 2,
  minZ: zone.center[2] - zone.size[1] / 2,
  maxZ: zone.center[2] + zone.size[1] / 2,
}));
espaces.push({
  nom: 'couloir',
  minX: Math.min(...espaces.map((e) => e.minX)),
  maxX: Math.max(...espaces.map((e) => e.maxX)),
  minZ: -CORRIDOR_HALF,
  maxZ: CORRIDOR_HALF,
});

const espaceDe = (objet: ObjetSol): Espace | undefined =>
  espaces.find(
    (e) => objet.x >= e.minX && objet.x <= e.maxX && objet.z >= e.minZ && objet.z <= e.maxZ,
  );

const distanceMur = (objet: ObjetSol, espace: Espace): number =>
  Math.min(
    objet.x - espace.minX,
    espace.maxX - objet.x,
    objet.z - espace.minZ,
    espace.maxZ - objet.z,
  );

const COLLIDER_MUR = /-col-(left|right|back|pier)|batiment-gaine|corridor-col-/;

describe('placement murs/coins des objets au sol (lot B)', () => {
  it('recense les 35 objets au sol audites', () => {
    // 31 modeles au sol + 2 rouleaux + lampadaire + table d appoint.
    // Si un objet disparait ou est ajoute, ce compte force a le placer
    // selon la regle (et a mettre ce test a jour en connaissance de cause).
    expect(objets).toHaveLength(35);
    expect(objets.filter((o) => o.nom.includes('-rouleau-'))).toHaveLength(2);
    expect(objets.filter((o) => o.nom.includes('-lampadaire-'))).toHaveLength(1);
    expect(objets.filter((o) => o.nom.includes('-appoint-'))).toHaveLength(1);
  });

  it('chaque objet est plaque a un mur ou un coin (<= 0,65 m)', () => {
    const fautes: string[] = [];
    for (const objet of objets) {
      const espace = espaceDe(objet);
      if (!espace) {
        fautes.push(
          `${objet.nom} @ (${objet.x.toFixed(2)}, ${objet.z.toFixed(2)}) hors piece/couloir`,
        );
        continue;
      }
      const distance = distanceMur(objet, espace);
      if (distance > DISTANCE_MUR_MAX) {
        fautes.push(
          `${objet.nom} @ (${objet.x.toFixed(2)}, ${objet.z.toFixed(2)}) dans ${espace.nom} : ` +
            `${distance.toFixed(2)} m du mur le plus proche`,
        );
      }
    }
    expect(fautes).toEqual([]);
  });

  it('aucun objet dans une embrasure de porte (2,2 m)', () => {
    const fautes: string[] = [];
    for (const objet of objets) {
      for (const zone of CAMPUS_ZONES) {
        const versCouloir = zone.doorSide === 'south' ? 1 : -1;
        const zPorte = zone.center[2] + versCouloir * (zone.size[1] / 2);
        // +0,5 m de marge laterale : coller au bord de l embrasure (la
        // plante du couloir avant le lot B) bouche deja le passage.
        const dansAxe = Math.abs(objet.x - zone.center[0]) <= DOOR_WIDTH / 2 + 0.5;
        // Bande de 1 m de part et d autre du mur de porte : le passage.
        const dansBande = Math.abs(objet.z - zPorte) <= 1;
        if (dansAxe && dansBande) {
          fautes.push(
            `${objet.nom} @ (${objet.x.toFixed(2)}, ${objet.z.toFixed(2)}) dans l embrasure de ${zone.id}`,
          );
        }
      }
    }
    expect(fautes).toEqual([]);
  });

  it('aucun chevauchement avec le collider d un meuble', () => {
    const fautes: string[] = [];
    for (const objet of objets) {
      for (const collider of scene.colliders) {
        if (COLLIDER_MUR.test(collider.id)) continue;
        if (collider.min[1] > 0.5) continue;
        // Propre collider de l objet (meme centre) : pas un chevauchement.
        if (
          Math.abs((collider.min[0] + collider.max[0]) / 2 - objet.x) < 0.02 &&
          Math.abs((collider.min[2] + collider.max[2]) / 2 - objet.z) < 0.02
        ) {
          continue;
        }
        const chevaucheX =
          Math.min(objet.x + objet.hx, collider.max[0]) -
          Math.max(objet.x - objet.hx, collider.min[0]);
        const chevaucheZ =
          Math.min(objet.z + objet.hz, collider.max[2]) -
          Math.max(objet.z - objet.hz, collider.min[2]);
        if (chevaucheX > TOLERANCE && chevaucheZ > TOLERANCE) {
          fautes.push(
            `${objet.nom} @ (${objet.x.toFixed(2)}, ${objet.z.toFixed(2)}) chevauche ${collider.id} ` +
              `de ${chevaucheX.toFixed(2)} x ${chevaucheZ.toFixed(2)} m`,
          );
        }
      }
    }
    expect(fautes).toEqual([]);
  });

  it('aucun objet sur une destination NPC', () => {
    const destinations = npcs().flatMap((npc) => [
      npc.position,
      ...(npc.itineraire?.map((etape) => etape.point) ?? []),
    ]);
    const fautes: string[] = [];
    for (const objet of objets) {
      for (const point of destinations) {
        const distance = Math.hypot(objet.x - point[0], objet.z - point[2]);
        if (distance < 0.6) {
          fautes.push(
            `${objet.nom} @ (${objet.x.toFixed(2)}, ${objet.z.toFixed(2)}) a ` +
              `${distance.toFixed(2)} m d une destination NPC (${point[0].toFixed(2)}, ${point[2].toFixed(2)})`,
          );
        }
      }
    }
    expect(fautes).toEqual([]);
  });
});
