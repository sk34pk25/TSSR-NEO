import { describe, expect, it } from 'vitest';
import { buildCampusScene, MATERIALS } from '@tssr/rendering';

/**
 * Objets et terrain detailles (2026-12-12).
 *
 * Patrik a juge les captures « piquent les yeux, objets en blocs » : le
 * mobilier instancie retombait sur ses primitives en profil performance.
 * Ces tests empechent le retour silencieux de ce defaut et verifient que
 * le terrain construit (arbres, massifs) existe bien dans la scene.
 */
const scene = buildCampusScene({ avecPersonnages: false });

describe('objets et terrain du campus', () => {
  it('le mobilier modelise est present dans toutes les zones', () => {
    const modeles = scene.nodes.filter((node) => node.model !== undefined);
    expect(modeles.length).toBeGreaterThan(25);
    const assets = new Set(modeles.map((node) => node.model?.assetId));
    for (const attendu of ['bureau', 'siege-bureau', 'canape', 'plante-pot', 'ecran']) {
      expect(assets.has(attendu)).toBe(true);
    }
  });

  it('arbres et massifs existent, compactes en instances', () => {
    // Spheres et cylindres statiques sont regroupes par materiau : on compte
    // les instances, pas les noeuds.
    const instances = scene.nodes.reduce(
      (total, node) => total + (node.instances ? node.instances.length / 16 : 0),
      0,
    );
    expect(instances).toBeGreaterThan(700);
    const materiaux = new Set(scene.nodes.map((node) => JSON.stringify(node.material)));
    for (const mat of [MATERIALS.feuillageFonce, MATERIALS.fleurRouge]) {
      expect(materiaux.has(JSON.stringify(mat))).toBe(true);
    }
    // Arbres : pins realistes modelises, douze placements.
    const pins = scene.nodes.find((node) => node.model?.assetId === 'arbre-pin');
    expect(pins?.instances?.length).toBe(12 * 16);
  });

  it('les tapis et affiches colorent les pieces', () => {
    const materiaux = new Set(scene.nodes.map((node) => JSON.stringify(node.material)));
    for (const mat of [MATERIALS.tapisBleu, MATERIALS.tapisTerracotta, MATERIALS.afficheBleue]) {
      expect(materiaux.has(JSON.stringify(mat))).toBe(true);
    }
  });
});
