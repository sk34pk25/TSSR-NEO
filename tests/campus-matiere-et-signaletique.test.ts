import { describe, expect, it } from 'vitest';
import { CAMPUS_ZONES, MATERIALS, buildCampusScene, secondOeuvre } from '@tssr/rendering';
import { valeurMotif, type TextureProceduraleKind } from '@tssr/rendering/three';

/**
 * Refonte matiere (2026-12-29) : contraste des motifs, beton des locaux
 * techniques, enseignes imprimees et second oeuvre des pieces.
 *
 * Ces verifications portent sur ce qui se voit : ecart de luminance d un
 * motif, presence des details, texte des panneaux. Elles ne remplacent pas
 * un regard, elles empechent le retour silencieux des surfaces lisses.
 */

function ecart(motif: TextureProceduraleKind): { min: number; max: number; ecart: number } {
  let minimum = 1;
  let maximum = 0;
  for (let y = 0; y < 64; y += 1) {
    for (let x = 0; x < 64; x += 1) {
      const { luminance } = valeurMotif(motif, x / 64, y / 64);
      minimum = Math.min(minimum, luminance);
      maximum = Math.max(maximum, luminance);
    }
  }
  return { min: minimum, max: maximum, ecart: maximum - minimum };
}

describe('matiere des surfaces', () => {
  it('les sols et murs lisent leur matiere de loin, plus un aplat', () => {
    // Avant : +-4 % d ecart, invisible au-dela d un metre. Le joint de
    // dalle et la trame de moquette doivent depasser le bruit du grain.
    expect(ecart('dalles').ecart).toBeGreaterThan(0.4);
    expect(ecart('parquet').ecart).toBeGreaterThan(0.35);
    expect(ecart('moquette').ecart).toBeGreaterThan(0.25);
    expect(ecart('beton').ecart).toBeGreaterThan(0.35);
    expect(ecart('grain').ecart).toBeGreaterThan(0.07);
    // Le grain reste clair : pas de points sombres sur les murs peints.
    expect(ecart('grain').min).toBeGreaterThan(0.8);
  });

  it('le beton coule est tuilable sans couture', () => {
    for (const t of [0, 0.13, 0.37, 0.71, 0.99]) {
      expect(valeurMotif('beton', 0, t).luminance).toBeCloseTo(
        valeurMotif('beton', 1, t).luminance,
        6,
      );
      expect(valeurMotif('beton', t, 0).luminance).toBeCloseTo(
        valeurMotif('beton', t, 1).luminance,
        6,
      );
    }
  });

  it('les parois techniques sont en beton, pas en peinture lisse', () => {
    expect(MATERIALS.betonTechnique.texture).toBe('beton');
    // Le motif n est pas un aplat gris : il a des lignes de reprise.
    expect(ecart('beton').min).toBeLessThan(0.75);
  });
});

describe('enseignes imprimees', () => {
  const scene = buildCampusScene({});
  const panneaux = scene.nodes.filter((node) => node.interactive?.kind === 'sign');

  it('chaque porte porte le nom ecrit de sa salle', () => {
    expect(panneaux).toHaveLength(CAMPUS_ZONES.length);
    for (const zone of CAMPUS_ZONES) {
      const panneau = panneaux.find((node) => node.interactive?.targetId === zone.id);
      expect(panneau?.material.text, zone.id).toBe(zone.name);
    }
  });

  it('ne garde plus les barres abstraites qui imitaient du texte', () => {
    expect(scene.nodes.some((node) => node.id.includes('-sign-texte-'))).toBe(false);
  });
});

describe('second oeuvre des pieces', () => {
  it('chaque piece recoit ventilation, detecteur, interrupteur et prises', () => {
    for (const zone of CAMPUS_ZONES) {
      const details = secondOeuvre(zone);
      const ids = details.map((node) => node.id);
      expect(ids, zone.id).toContain(`${zone.id}-ventilation-0`);
      expect(ids, zone.id).toContain(`${zone.id}-ventilation-1`);
      expect(ids, zone.id).toContain(`${zone.id}-detecteur-fumee`);
      expect(ids, zone.id).toContain(`${zone.id}-interrupteur`);
      expect(ids, zone.id).toContain(`${zone.id}-prise-0`);
    }
  });

  it('les details restent dans le volume de la piece et au-dessus du sol', () => {
    for (const zone of CAMPUS_ZONES) {
      const [cx, , cz] = zone.center;
      for (const node of secondOeuvre(zone)) {
        expect(Math.abs(node.position[0] - cx), node.id).toBeLessThanOrEqual(zone.size[0] / 2);
        expect(Math.abs(node.position[2] - cz), node.id).toBeLessThanOrEqual(zone.size[1] / 2);
        expect(node.position[1], node.id).toBeGreaterThan(0.05);
      }
    }
  });

  it('les grilles de soufflage sont regroupees avec les climatisations existantes', () => {
    const scene = buildCampusScene({});
    const grilles = scene.nodes
      .filter((node) => JSON.stringify(node.material) === JSON.stringify(MATERIALS.climPerforee))
      .reduce((somme, node) => somme + (node.instances?.length ?? 0) / 16, 0);
    // Deux grilles par piece, plus les unites de refroidissement du datacenter.
    expect(grilles).toBeGreaterThanOrEqual(CAMPUS_ZONES.length * 2);
    // Toujours sous le plafond de noeuds du campus.
    expect(scene.nodes.length).toBeLessThan(520);
  });
});
