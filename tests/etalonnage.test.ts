import { describe, expect, it } from 'vitest';
import {
  ABERRATION_PX,
  EXPOSITION_CINEMA,
  FORCE_COURBE_S,
  FORCE_GRAIN,
  PLAFOND_AVANT_BLOOM,
  TAILLE_LUT,
  TAPS_FLOU,
  agx,
  assainir,
  assainirCouleur,
  construireLUT3D,
  courbeS,
  decalageAberration,
  noyauGaussien,
  noteCinema,
  poidsBloom,
  poidsFlou,
  teinteCinema,
  vignettage,
} from '@tssr/rendering/etalonnage';

const proche = (a: number, b: number, marge = 1e-6): void => {
  expect(Math.abs(a - b)).toBeLessThan(marge);
};

describe('assainissement des pixels avant le bloom', () => {
  it('ramene NaN, infinis et negatifs a une valeur finie et positive', () => {
    expect(assainir(Number.NaN)).toBe(0);
    expect(assainir(Number.POSITIVE_INFINITY)).toBe(0);
    expect(assainir(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(assainir(-4)).toBe(0);
    expect(assainir(1e9)).toBe(PLAFOND_AVANT_BLOOM);
    expect(assainir(2.5)).toBe(2.5);
  });

  it('borne chaque canal d une couleur sans jamais produire de valeur non finie', () => {
    const c = assainirCouleur([Number.NaN, Number.POSITIVE_INFINITY, -1]);
    expect(c).toEqual([0, 0, 0]);
    for (const v of assainirCouleur([500, 0.2, 3])) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(PLAFOND_AVANT_BLOOM);
    }
  });
});

describe('noyau gaussien tronque a trois ecarts-types', () => {
  it('est symetrique, centre et somme a un', () => {
    for (const sigma of [0.5, 1, 2, 4, 8, 16]) {
      const poids = noyauGaussien(sigma);
      expect(poids.length % 2).toBe(1);
      const somme = poids.reduce((a, b) => a + b, 0);
      proche(somme, 1, 1e-9);
      for (let i = 0; i < poids.length; i += 1) {
        proche(poids[i]!, poids[poids.length - 1 - i]!, 1e-12);
      }
    }
  });

  it('s arrete a trois ecarts-types : le bord du noyau est deja retombe', () => {
    const poids = noyauGaussien(2);
    // 13 taps : le dernier est a 3 sigma, soit exp(-4,5) avant normalisation.
    expect(poids.length).toBe(13);
    expect(poids[0]!).toBeLessThan(0.006);
    expect(poids[6]!).toBeGreaterThan(poids[5]!);
    expect(poids[12]!).toBeLessThan(poids[11]!);
  });

  it('donne au flou de bloom des poids qui s eteignent jusqu a zero', () => {
    const poids = poidsFlou();
    expect(poids.length).toBe(TAPS_FLOU);
    proche(poids.reduce((a, b) => a + b, 0), 1, 1e-9);
    expect(poids[0]!).toBeLessThan(0.006);
    expect(poids[0]!).toBeGreaterThan(0);
    for (let i = 1; i <= 6; i += 1) expect(poids[i]!).toBeGreaterThan(poids[i - 1]!);
  });

  it('le noyau du flou couvre exactement trois ecarts-types', () => {
    // Le shader espace ses taps de 0,5 sigma : le treizieme tombe a 6 pas,
    // soit trois sigma. Le rapport poids du bord / poids central vaut
    // exp(-4,5) avant normalisation, independamment de l echelle.
    const poids = poidsFlou();
    proche(poids[0]! / poids[6]!, Math.exp(-4.5), 1e-9);
  });
});

describe('poids des cinq niveaux de bloom', () => {
  it('decroissent et somment a un', () => {
    const poids = poidsBloom();
    expect(poids.length).toBe(5);
    proche(poids.reduce((a, b) => a + b, 0), 1, 1e-9);
    for (let i = 1; i < poids.length; i += 1) expect(poids[i]!).toBeLessThan(poids[i - 1]!);
  });
});

describe('courbe de reponse AgX', () => {
  it('laisse le noir au noir et n aplatit pas les hautes lumieres', () => {
    expect(agx([0, 0, 0])).toEqual([0, 0, 0]);
    const fort = agx([50, 50, 50]);
    for (const v of fort) {
      expect(v).toBeGreaterThan(0.7);
      expect(v).toBeLessThanOrEqual(1);
    }
    const plusFort = agx([100, 100, 100]);
    expect(plusFort[1]!).toBeGreaterThanOrEqual(fort[1]!);
  });

  it('est monotone sur les gris', () => {
    let precedent = -1;
    for (const v of [0.001, 0.01, 0.05, 0.18, 0.5, 1, 4, 16]) {
      const l = agx([v, v, v])[1]!;
      expect(l).toBeGreaterThanOrEqual(precedent);
      precedent = l;
    }
  });

  it('garde la teinte des sources colorees : un neon rose reste rose', () => {
    const neon = agx([5, 0.5, 2]);
    expect(neon[0]).toBeGreaterThan(neon[2]!);
    expect(neon[2]).toBeGreaterThan(neon[1]!);
  });
});

describe('note cinema (LUT 3D)', () => {
  it('construit un atlas complet', () => {
    const lut = construireLUT3D();
    expect(lut.length).toBe(TAILLE_LUT * TAILLE_LUT * TAILLE_LUT * 4);
    for (let i = 3; i < lut.length; i += 4) expect(lut[i]).toBe(255);
  });

  it('tire les ombres vers le bleu petrole', () => {
    const [r, g, b] = teinteCinema(0.05, 0.05, 0.05);
    expect(b).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(r);
  });

  it('tire les lumieres vers l ambre', () => {
    const [r, , b] = teinteCinema(0.9, 0.9, 0.9);
    expect(r).toBeGreaterThan(b + 0.03);
  });

  it('garde un gris moyen presque neutre', () => {
    const [r, g, b] = teinteCinema(0.5, 0.5, 0.5);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.03);
  });

  it('donne un rouge profond, jamais rose', () => {
    const [r, g, b] = teinteCinema(0.8, 0.05, 0.05);
    expect(r).toBeGreaterThan(0.8);
    expect(b).toBeLessThan(r * 0.15);
    expect(b).toBeLessThan(g * 3);
  });

  it('renforce la saturation des neons plus que celle de la pierre', () => {
    const pierre = teinteCinema(0.52, 0.5, 0.46);
    const chromaAvant = 0.52 - 0.46;
    const chromaApres = Math.max(...pierre) - Math.min(...pierre);
    expect(chromaApres).toBeLessThan(chromaAvant * 1.1);
    const neon = teinteCinema(0.9, 0.1, 0.1);
    expect(Math.max(...neon) - Math.min(...neon)).toBeGreaterThan(0.8);
  });

  it('ouvre les noirs sans les boucher', () => {
    const [r, g, b] = noteCinema(0, 0, 0);
    for (const v of [r, g, b]) {
      expect(v).toBeGreaterThan(0.005);
      expect(v).toBeLessThan(0.05);
    }
    expect(b).toBeGreaterThan(r);
  });
});

describe('courbe en S', () => {
  it('fixe les noirs et les blancs et creuse les demi-teintes', () => {
    proche(courbeS(0), 0, 1e-12);
    proche(courbeS(1), 1, 1e-12);
    expect(courbeS(0.25)).toBeLessThan(0.25);
    expect(courbeS(0.75)).toBeGreaterThan(0.75);
    expect(FORCE_COURBE_S).toBeGreaterThan(0.3);
  });

  it('reste monotone', () => {
    let precedent = -1;
    for (let i = 0; i <= 100; i += 1) {
      const v = courbeS(i / 100);
      expect(v).toBeGreaterThanOrEqual(precedent - 1e-12);
      precedent = v;
    }
  });
});

describe('vignettage, aberration chromatique et grain', () => {
  it('n assombrit pas le centre et assombrit les coins', () => {
    expect(vignettage(0.5, 0.5)).toBe(1);
    expect(vignettage(0, 0)).toBeLessThan(0.75);
    expect(vignettage(0, 0)).toBeGreaterThan(0.5);
    expect(vignettage(0.52, 0.5)).toBe(1);
  });

  it('decalle les canaux d au plus un demi-pixel aux bords', () => {
    expect(decalageAberration(0.5, 0.5, 1080, 1920)).toEqual([0, 0]);
    for (const [x, y] of [
      [0, 0],
      [1, 1],
      [0, 1],
      [1, 0],
    ] as const) {
      const [dx, dy] = decalageAberration(x, y, 1080, 1920);
      const pixels = Math.hypot(dx * 1080, dy * 1920);
      expect(pixels).toBeGreaterThan(0.2);
      expect(pixels).toBeLessThanOrEqual(ABERRATION_PX + 1e-9);
    }
  });

  it('a une amplitude de grain fine et non nulle', () => {
    expect(FORCE_GRAIN).toBeGreaterThan(0.01);
    expect(FORCE_GRAIN).toBeLessThan(0.06);
  });

  it('expose une valeur mesuree pour retrouver la brillance d avant', () => {
    // Les captures du 2027-01-02 ont montre qu au-dela (1,3 essaye d abord)
    // toute la scene partait au blanc : AgX place deja les tons moyens haut.
    expect(EXPOSITION_CINEMA).toBeGreaterThan(0.03);
    expect(EXPOSITION_CINEMA).toBeLessThan(0.2);
  });
});
