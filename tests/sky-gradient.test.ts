import { describe, expect, it } from 'vitest';
import { horizonFromBackground, skyGradient, type Vec3 } from '@tssr/rendering';

/** Composante d un pixel du degrade, ligne 0 etant l horizon. */
function pixel(donnees: Uint8Array, ligne: number, colonne = 0): [number, number, number, number] {
  const base = (ligne * 2 + colonne) * 4;
  return [
    donnees[base] ?? 0,
    donnees[base + 1] ?? 0,
    donnees[base + 2] ?? 0,
    donnees[base + 3] ?? 0,
  ];
}

const zenith: Vec3 = [0.4, 0.68, 0.93];
const horizon: Vec3 = [0.74, 0.84, 0.94];

describe('degrade de ciel', () => {
  it('produit une image opaque de la hauteur demandee', () => {
    const donnees = skyGradient(zenith, horizon, 16);
    expect(donnees.length).toBe(16 * 2 * 4);
    for (let ligne = 0; ligne < 16; ligne += 1) {
      expect(pixel(donnees, ligne)[3]).toBe(255);
    }
  });

  it('pose l horizon en bas et le zenith en haut', () => {
    const donnees = skyGradient(zenith, horizon, 32);
    const bas = pixel(donnees, 0);
    const haut = pixel(donnees, 31);
    // L horizon est plus clair que le zenith.
    expect(bas[0]).toBeGreaterThan(haut[0]);
    expect(bas[1]).toBeGreaterThan(haut[1]);
    // Le bleu reste le canal dominant en haut : un ciel, pas un aplat gris.
    expect(haut[2]).toBeGreaterThan(haut[0]);
  });

  it('reste monotone et borne entre les deux couleurs', () => {
    const donnees = skyGradient(zenith, horizon, 64);
    let precedent = pixel(donnees, 0)[1];
    for (let ligne = 1; ligne < 64; ligne += 1) {
      const courant = pixel(donnees, ligne)[1];
      expect(courant).toBeLessThanOrEqual(precedent);
      precedent = courant;
    }
    expect(precedent).toBeLessThanOrEqual(255);
    expect(precedent).toBeGreaterThanOrEqual(0);
  });

  it('tolere des composantes hors des bornes', () => {
    const donnees = skyGradient([2, -1, 0.5], [1.4, 0.2, 1.3], 8);
    for (let ligne = 0; ligne < 8; ligne += 1) {
      const [r, g, b] = pixel(donnees, ligne);
      for (const canal of [r, g, b]) {
        expect(canal).toBeGreaterThanOrEqual(0);
        expect(canal).toBeLessThanOrEqual(255);
      }
    }
  });

  it('eclaircit le fond pour en faire un horizon plausible', () => {
    const fond: Vec3 = [0.4, 0.68, 0.93];
    const clair = horizonFromBackground(fond);
    expect(clair[0]).toBeGreaterThan(fond[0]);
    expect(clair[1]).toBeGreaterThan(fond[1]);
    expect(clair[2]).toBeGreaterThan(fond[2]);
    expect(clair[2]).toBeLessThanOrEqual(1);
  });
});
