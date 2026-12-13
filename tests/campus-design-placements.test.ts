import { describe, expect, it } from 'vitest';
import { buildCampusScene, CAMPUS_ZONES, MATERIALS } from '@tssr/rendering';
import type { MaterialSpec } from '@tssr/rendering';

/**
 * Design et placements (2026-12-12, retour de Patrik).
 *
 * Deux plaintes : les aperçus manquaient de couleur, et des objets
 * flottaient dans l'air (écrans contre les murs, café/radio/enceinte sans
 * meuble, extincteurs décollés du sol, chemins de câbles sans suspension).
 * La compaction fusionne les boîtes par matériau : on vérifie donc les
 * instances réelles de la scène, pas les identifiants de construction.
 */
const scene = buildCampusScene({ avecPersonnages: false });

interface Instance {
  kind: string;
  material: MaterialSpec;
  position: [number, number, number];
  taille: [number, number, number];
}

const instances: Instance[] = [];
for (const node of scene.nodes) {
  // Les modeles portent leur taille dans le noeud, pas dans la matrice.
  if (!node.instances || node.model) continue;
  // Quincaillerie de baie : taille dans le noeud, matrice a l echelle 1.
  if (node.size && Math.max(...node.size) < 0.1) continue;
  for (let i = 0; i < node.instances.length; i += 16) {
    const m = node.instances;
    instances.push({
      kind: node.kind,
      material: node.material,
      position: [m[i + 12] ?? 0, m[i + 13] ?? 0, m[i + 14] ?? 0],
      // Échelle portée par la matrice (rotation verticale uniquement).
      taille: [
        Math.hypot(m[i] ?? 0, m[i + 2] ?? 0),
        Math.abs(m[i + 5] ?? 0),
        Math.hypot(m[i + 8] ?? 0, m[i + 10] ?? 0),
      ],
    });
  }
}

const memeMateriau = (a: MaterialSpec, b: MaterialSpec): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

describe('design du campus', () => {
  it('les couleurs par zone sont présentes (lambris, tasseaux, cheminement)', () => {
    const materiaux = new Set(scene.nodes.map((node) => JSON.stringify(node.material)));
    for (const mat of [MATERIALS.tasseau, MATERIALS.cheminement, MATERIALS.lambris, MATERIALS.nuage]) {
      expect(materiaux.has(JSON.stringify(mat))).toBe(true);
    }
    // Neuf zones, neuf accents : au moins neuf matériaux teintés distincts
    // en plus de la bibliothèque de base.
    expect(materiaux.size).toBeGreaterThan(55);
    expect(CAMPUS_ZONES).toHaveLength(9);
  });

  it('le ciel est bleu et habité', () => {
    expect(scene.background[2]).toBeGreaterThan(0.85);
    const nuages = instances.filter(
      (instance) => instance.kind === 'sphere' && memeMateriau(instance.material, MATERIALS.nuage),
    );
    expect(nuages.length).toBeGreaterThanOrEqual(12);
  });

  it('les luminaires ont un caisson sombre en plus du diffuseur', () => {
    const diffuseurs = instances.filter((instance) =>
      memeMateriau(instance.material, MATERIALS.luminaire),
    );
    expect(diffuseurs.length).toBeGreaterThan(40);
    // Affleurants : le haut du diffuseur touche le plafond des pièces.
    const auPlafond = diffuseurs.filter(
      (instance) => Math.abs(instance.position[1] + instance.taille[1] / 2 - 3.11) < 0.03,
    );
    expect(auPlafond.length).toBeGreaterThan(30);
  });
});

describe('placements sans flottement', () => {
  it('les écrans muraux du centre de commandement sont plaqués à la façade', () => {
    const zone = CAMPUS_ZONES.find((z) => z.id === 'command-center') as (typeof CAMPUS_ZONES)[number];
    const murFond = zone.center[2] - zone.size[1] / 2;
    // Ecrans plats realistes du mur video : noeuds modeles, primitive a
    // l emplacement reel (centre a 1,83 m, plaque a la facade).
    const ecrans = scene.nodes
      .filter((node) => node.id.includes('mur-ecran') && node.instances)
      .map((node) => ({
        position: [
          node.instances?.[12] ?? 0,
          node.instances?.[13] ?? 0,
          node.instances?.[14] ?? 0,
        ] as const,
      }))
      .filter((instance) => instance.position[1] > 1.7);
    expect(ecrans.length).toBeGreaterThanOrEqual(3);
    for (const ecran of ecrans) {
      // À moins de 25 cm du mur (avant : 1,9 m dans la pièce).
      expect(Math.abs(ecran.position[2] - murFond)).toBeLessThan(0.25);
    }
  });

  it('les extincteurs touchent le sol', () => {
    // Extincteurs realistes : chaque placement part du sol (y = 0).
    const extincteurs = scene.nodes.filter(
      (node) => node.model?.assetId === 'extincteur' && node.instances,
    );
    expect(extincteurs.length).toBeGreaterThan(3);
    for (const extincteur of extincteurs) {
      const matrices = extincteur.instances as Float32Array;
      for (let i = 0; i < matrices.length; i += 16) {
        // Centre de la primitive a mi-hauteur : la base touche le sol.
        expect(Math.abs((matrices[i + 13] ?? 0) - 0.658 / 2)).toBeLessThan(0.01);
      }
    }
  });

  it('les chemins de câbles sont suspendus au plafond par des tiges', () => {
    const tiges = instances.filter(
      (instance) =>
        instance.kind === 'cylinder' &&
        memeMateriau(instance.material, MATERIALS.metalBrosse) &&
        instance.taille[0] < 0.03 &&
        instance.position[1] > 2.4,
    );
    expect(tiges.length).toBeGreaterThan(20);
    for (const tige of tiges) {
      const haut = tige.position[1] + tige.taille[1] / 2;
      expect(Math.abs(haut - 3.2)).toBeLessThan(0.02);
    }
  });

  it("l'écran interactif ne duplique plus l'écran du poste", () => {
    const interactifs = scene.nodes.filter((node) => node.interactive?.kind === 'workstation');
    expect(interactifs.length).toBeGreaterThan(0);
    for (const node of interactifs) {
      expect(node.model).toBeUndefined();
      expect(node.material.opacity).toBe(0);
    }
  });

  it('aucune boîte de mobilier ne flotte entre 6 et 38 cm du sol', () => {
    const flottantes = instances.filter((instance) => {
      if (instance.kind !== 'box') return false;
      const bas = instance.position[1] - instance.taille[1] / 2;
      // 0,38 : en dessous, ce ne sont ni assises ni plateaux sur meuble.
      return bas > 0.06 && bas < 0.38 && instance.taille[0] > 0.25 && instance.taille[2] > 0.25;
    });
    expect(flottantes).toEqual([]);
  });

  it('les rouleaux de câble reposent au sol', () => {
    const rouleaux = scene.nodes.filter((node) => node.id.includes('-rouleau-'));
    expect(rouleaux.length).toBeGreaterThanOrEqual(2);
    for (const rouleau of rouleaux) {
      expect(Math.abs(rouleau.position[1] - 0.26)).toBeLessThan(0.01);
    }
  });
});
