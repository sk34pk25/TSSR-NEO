import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  MATERIALS,
  QUALITY_PROFILES,
  type MaterialSpec,
  type QualityProfile,
  type Scene3DNode,
} from '@tssr/rendering';
import {
  harmoniserMateriauImporte,
  parametresBoiteArrondie,
  repetitionTexture,
  segmentsGeometrieCourbe,
  ThreeRenderer,
  valeurMotif,
  type TextureProceduraleKind,
} from '@tssr/rendering/three';

/**
 * Refonte v4, lot A : homogenisation des objets anguleux non textures.
 * Boites arrondies a taille reelle, cube unitaire moins deforme,
 * segments courbes selon le rayon des balanced, repetition de texture
 * fractionnaire, motifs perfore/ecran/feuillage, grain renforce et
 * materiaux importes harmonises avec le decor procedural.
 */

interface RendererInterne {
  geometryFor(node: Scene3DNode): THREE.BufferGeometry;
  materialFor(
    spec: MaterialSpec,
    node?: Scene3DNode,
  ): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
}

const interne = (profile: QualityProfile): RendererInterne =>
  new ThreeRenderer(profile) as unknown as RendererInterne;

const boite = (size: [number, number, number], instances?: Float32Array): Scene3DNode => ({
  id: 'boite-test',
  kind: 'box',
  position: [0, 0, 0],
  size,
  material: MATERIALS.boisClair,
  ...(instances ? { instances } : {}),
});

const matriceUnitaire = (sx: number, sy: number, sz: number): Float32Array => {
  const m = new Float32Array(16);
  m[0] = sx;
  m[5] = sy;
  m[10] = sz;
  m[15] = 1;
  return m;
};

describe('boites non unitaires arrondies', () => {
  it('rayon plafonne a 12 mm et a 18 % de la plus petite dimension', () => {
    expect(parametresBoiteArrondie([1.5, 0.4, 0.72], 'balanced', false)?.rayon).toBeCloseTo(0.012);
    expect(parametresBoiteArrondie([0.56, 0.34, 0.04], 'balanced', false)?.rayon).toBeCloseTo(
      0.04 * 0.18,
    );
  });

  it('segments : 2 des balanced, 1 en performance', () => {
    expect(parametresBoiteArrondie([1, 0.5, 0.5], 'balanced', false)?.segments).toBe(2);
    expect(parametresBoiteArrondie([1, 0.5, 0.5], 'quality', false)?.segments).toBe(2);
    expect(parametresBoiteArrondie([1, 0.5, 0.5], 'performance', false)?.segments).toBe(1);
  });

  it('exclut plaques fines, micro-objets et rendu logiciel', () => {
    // Affiche / dalle d ecran de 20 mm : l arrondi mangerait la piece.
    expect(parametresBoiteArrondie([0.8, 1.1, 0.02], 'balanced', false)).toBeUndefined();
    expect(parametresBoiteArrondie([0.024, 0.5, 0.5], 'balanced', false)).toBeUndefined();
    expect(parametresBoiteArrondie([0.015, 0.015, 0.015], 'balanced', false)).toBeUndefined();
    expect(parametresBoiteArrondie([1.5, 0.4, 0.72], 'performance', true)).toBeUndefined();
  });

  it('taille quantifiee a 5 mm pour partager le cache', () => {
    const a = parametresBoiteArrondie([1.502, 0.401, 0.719], 'balanced', false);
    const b = parametresBoiteArrondie([1.498, 0.399, 0.721], 'balanced', false);
    expect(a?.taille).toEqual(b?.taille);
  });

  it('geometryFor : RoundedBox partagee, taille reelle respectee', () => {
    const renderer = interne(QUALITY_PROFILES.balanced);
    const geo = renderer.geometryFor(boite([1.5, 0.4, 0.72]));
    expect(geo).toBeInstanceOf(RoundedBoxGeometry);
    geo.computeBoundingBox();
    expect(geo.boundingBox?.max.x).toBeCloseTo(0.75, 2);
    expect(geo.boundingBox?.max.y).toBeCloseTo(0.2, 2);
    // Meme taille quantifiee : meme geometrie, pas une par noeud.
    expect(renderer.geometryFor(boite([1.502, 0.401, 0.719]))).toBe(geo);
    // Plaque fine : boite simple conservee.
    const plaque = renderer.geometryFor(boite([0.8, 1.1, 0.02]));
    expect(plaque).toBeInstanceOf(THREE.BoxGeometry);
    expect(plaque).not.toBeInstanceOf(RoundedBoxGeometry);
  });

  it('rendu logiciel : boite simple partout, cube unitaire compris', () => {
    const logiciel: QualityProfile = {
      ...QUALITY_PROFILES.performance,
      renduLogiciel: true,
    };
    const renderer = interne(logiciel);
    const geo = renderer.geometryFor(boite([1.5, 0.4, 0.72]));
    expect(geo).not.toBeInstanceOf(RoundedBoxGeometry);
    const unitaire = renderer.geometryFor(boite([1, 1, 1], matriceUnitaire(9, 3.2, 0.22)));
    expect(unitaire.attributes.position?.count).toBe(24);
  });

  it('performance sur GPU : cube unitaire adouci, plus la boite simple', () => {
    const renderer = interne(QUALITY_PROFILES.performance);
    const unitaire = renderer.geometryFor(boite([1, 1, 1], matriceUnitaire(9, 3.2, 0.22)));
    expect(unitaire.attributes.position?.count).toBeGreaterThan(24);
    unitaire.computeBoundingBox();
    // Normalise : jamais plus grand que la taille demandee.
    expect(unitaire.boundingBox?.max.x).toBeLessThanOrEqual(0.501);
  });
});

describe('segments courbes selon le rayon', () => {
  it('balanced depasse les 8 segments historiques des les pieces reelles', () => {
    expect(segmentsGeometrieCourbe('cylinder', 0.22, 'balanced').radial).toBeGreaterThan(8);
    expect(segmentsGeometrieCourbe('sphere', 0.34, 'balanced').radial).toBeGreaterThan(12);
    expect(segmentsGeometrieCourbe('tube', 0.006, 'balanced').radial).toBe(8);
  });

  it('croissant avec le rayon et avec le profil, borne', () => {
    const petit = segmentsGeometrieCourbe('cylinder', 0.03, 'balanced').radial;
    const grand = segmentsGeometrieCourbe('cylinder', 0.6, 'balanced').radial;
    expect(grand).toBeGreaterThan(petit);
    expect(segmentsGeometrieCourbe('cylinder', 5, 'balanced').radial).toBeLessThanOrEqual(28);
    expect(segmentsGeometrieCourbe('cylinder', 0.22, 'quality').radial).toBeGreaterThan(
      segmentsGeometrieCourbe('cylinder', 0.22, 'balanced').radial,
    );
    expect(segmentsGeometrieCourbe('cylinder', 0.22, 'performance').radial).toBeLessThan(
      segmentsGeometrieCourbe('cylinder', 0.22, 'balanced').radial,
    );
  });
});

describe('repetition de texture fractionnaire', () => {
  it('suit la taille reelle sans arrondi a l entier', () => {
    expect(repetitionTexture('grain', [0.7, 2.1])).toEqual([0.5, 1.5]);
    expect(repetitionTexture('bois', [1.5, 0.42])).toEqual([1.5, 0.4]);
    expect(repetitionTexture('dalles', [10, 6])).toEqual([10, 6]);
  });

  it('plancher 0,15 sur les micro-surfaces, plafond 24', () => {
    expect(repetitionTexture('grain', [0.05, 0.05])).toEqual([0.15, 0.15]);
    expect(repetitionTexture('grain', [100, 100])).toEqual([24, 24]);
  });
});

describe('nouveaux motifs proceduraux', () => {
  const motifs: TextureProceduraleKind[] = ['perfore', 'ecran', 'feuillage'];

  it('tuilables sans couture', () => {
    for (const motif of motifs) {
      for (const t of [0, 0.13, 0.37, 0.71, 0.99]) {
        expect(valeurMotif(motif, 0, t).luminance, `${motif} u`).toBeCloseTo(
          valeurMotif(motif, 1, t).luminance,
          6,
        );
        expect(valeurMotif(motif, t, 0).luminance, `${motif} v`).toBeCloseTo(
          valeurMotif(motif, t, 1).luminance,
          6,
        );
      }
    }
  });

  it('perfore : trous sombres et creux, plats clairs', () => {
    let minimum = 1;
    let maximum = 0;
    let hauteurMin = 1;
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 128; x += 1) {
        const v = valeurMotif('perfore', x / 128, y / 128);
        minimum = Math.min(minimum, v.luminance);
        maximum = Math.max(maximum, v.luminance);
        hauteurMin = Math.min(hauteurMin, v.hauteur);
      }
    }
    expect(minimum).toBeLessThan(0.45);
    expect(maximum).toBeGreaterThan(0.9);
    expect(hauteurMin).toBeLessThan(0.2);
  });

  it('ecran : fond sombre, lignes et bandeau lumineux', () => {
    let minimum = 1;
    let maximum = 0;
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 128; x += 1) {
        const v = valeurMotif('ecran', x / 128, y / 128);
        minimum = Math.min(minimum, v.luminance);
        maximum = Math.max(maximum, v.luminance);
      }
    }
    expect(minimum).toBeLessThan(0.55);
    expect(maximum).toBeGreaterThan(0.9);
  });

  it('feuillage : masses contrastees, pas un aplat', () => {
    let minimum = 1;
    let maximum = 0;
    for (let y = 0; y < 96; y += 1) {
      for (let x = 0; x < 96; x += 1) {
        const v = valeurMotif('feuillage', x / 96, y / 96);
        minimum = Math.min(minimum, v.luminance);
        maximum = Math.max(maximum, v.luminance);
      }
    }
    expect(maximum - minimum).toBeGreaterThan(0.35);
  });

  it('grain renforce : amplitude visible sans points noirs', () => {
    let minimum = 1;
    let maximum = 0;
    for (let y = 0; y < 96; y += 1) {
      for (let x = 0; x < 96; x += 1) {
        const v = valeurMotif('grain', x / 96, y / 96).luminance;
        minimum = Math.min(minimum, v);
        maximum = Math.max(maximum, v);
      }
    }
    expect(maximum - minimum).toBeGreaterThan(0.07);
    expect(minimum).toBeGreaterThan(0.8);
  });
});

describe('reassignations et desaturation des materiaux', () => {
  it('baies, clim et panneau outils en perfore ; ecran et haies dedies', () => {
    expect(MATERIALS.baieMetal.texture).toBe('perfore');
    expect(MATERIALS.chassisReseau.texture).toBe('perfore');
    expect(MATERIALS.climPerforee.texture).toBe('perfore');
    expect(MATERIALS.panneauOutils.texture).toBe('perfore');
    expect(MATERIALS.ecranAllume.texture).toBe('ecran');
    expect(MATERIALS.feuillage.texture).toBe('feuillage');
    expect(MATERIALS.feuillageClair.texture).toBe('feuillage');
    expect(MATERIALS.feuillageFonce.texture).toBe('feuillage');
    // La pelouse rase garde son motif propre.
    expect(MATERIALS.pelouse.texture).toBe('pelouse');
  });

  it('affiches, livres, cables et fleurs desatures', () => {
    const ecart = (m: MaterialSpec): number => Math.max(...m.color) - Math.min(...m.color);
    // Anciennes valeurs : afficheBleue 164-74, afficheOrange 214-84,
    // fleurRouge 196-84, marquageJaune 216-64 (sur 255).
    expect(ecart(MATERIALS.afficheBleue)).toBeLessThan(80 / 255);
    expect(ecart(MATERIALS.afficheOrange)).toBeLessThan(115 / 255);
    expect(ecart(MATERIALS.afficheVerte)).toBeLessThan(50 / 255);
    expect(ecart(MATERIALS.afficheRouge)).toBeLessThan(85 / 255);
    expect(ecart(MATERIALS.fleurRouge)).toBeLessThan(95 / 255);
    expect(ecart(MATERIALS.marquageJaune)).toBeLessThan(135 / 255);
    // Les fleurs portent enfin un motif au lieu d un aplat.
    expect(MATERIALS.fleurRouge.texture).toBe('grain');
    expect(MATERIALS.fleurJaune.texture).toBe('grain');
  });

  it('ecranAllume : le motif module aussi l emission', () => {
    const renderer = interne(QUALITY_PROFILES.balanced);
    const materiau = renderer.materialFor(MATERIALS.ecranAllume, boite([0.56, 0.34, 0.02]));
    expect(materiau.map).not.toBeNull();
    expect(materiau.emissiveMap).not.toBeNull();
  });

  it('grain : relief normalScale a 0,4', () => {
    const renderer = interne(QUALITY_PROFILES.balanced);
    const materiau = renderer.materialFor(MATERIALS.murClair, boite([4, 3, 0.2]));
    expect(materiau).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((materiau as THREE.MeshStandardMaterial).normalScale.x).toBeCloseTo(0.4);
  });
});

describe('harmonisation des materiaux importes', () => {
  it('environnement 0,38, rugosite plancher 0,35, desaturation chaude', () => {
    const materiau = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.9, 0.1, 0.05),
      roughness: 0.08,
    });
    materiau.envMapIntensity = 1;
    harmoniserMateriauImporte(materiau);
    expect(materiau.envMapIntensity).toBeCloseTo(0.38);
    expect(materiau.roughness).toBeCloseTo(0.35);
    // Moins sature qu a l origine, et le bleu remonte vers le neutre.
    expect(materiau.color.r - materiau.color.b).toBeLessThan(0.85);
    expect(materiau.color.b).toBeGreaterThan(0.05);
    // Idempotent : les materiaux partages sont reprepares a chaque scene.
    const apres = materiau.color.clone();
    harmoniserMateriauImporte(materiau);
    expect(materiau.color.equals(apres)).toBe(true);
  });

  it('rugosite deja haute et emission conservees', () => {
    const materiau = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.5, 0.5, 0.5),
      roughness: 0.9,
      emissive: new THREE.Color(1, 0, 0),
    });
    harmoniserMateriauImporte(materiau);
    expect(materiau.roughness).toBeCloseTo(0.9);
    expect(materiau.emissive.r).toBe(1);
  });
});
