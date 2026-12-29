import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ENVIRONNEMENT_CHEVEUX,
  ENVIRONNEMENT_PEAU,
  ENVIRONNEMENT_TISSU,
  RELIEF_PEAU,
  RELIEF_TISSU,
  REPETITION_MICRO_PEAU,
  RUGOSITE_PEAU_MAX,
  RUGOSITE_PEAU_MIN,
  RUGOSITE_TISSU_MAX,
  RUGOSITE_TISSU_MIN,
  donneesMicroPeau,
  donneesMicroTissu,
  naturaliserApparencePersonnage,
  partiePersonnage,
  textureMicroPeau,
  textureMicroTissu,
} from '../core/rendering/src/apparence-personnages.ts';

/**
 * Apparence naturelle des personnages : peau et vetements mats, textures.
 *
 * Les cartes de rugosite Rocketbox etaient presque noires, ce qui rendait
 * les surfaces luisantes. Les tests verifient le classement des matieres,
 * le caractere deterministe et borne des micro-textures, et le reglage
 * effectif des materiaux (sans empilement quand un clone repasse dessus).
 */

function statistiques(donnees: Uint8Array): { moyenne: number; min: number; max: number; ecart: number } {
  let somme = 0;
  let min = 1;
  let max = 0;
  const valeurs: number[] = [];
  for (let i = 0; i < donnees.length; i += 4) {
    const v = (donnees[i] ?? 0) / 255;
    somme += v;
    if (v < min) min = v;
    if (v > max) max = v;
    valeurs.push(v);
  }
  const moyenne = somme / valeurs.length;
  const variance = valeurs.reduce((acc, v) => acc + (v - moyenne) ** 2, 0) / valeurs.length;
  return { moyenne, min, max, ecart: Math.sqrt(variance) };
}

describe('classement des matieres des personnages', () => {
  it('reconnait peau, tissu, cheveux et lunettes', () => {
    expect(partiePersonnage('f014_head')).toBe('peau');
    expect(partiePersonnage('m025_body')).toBe('tissu');
    expect(partiePersonnage('f015_glasses')).toBe('verre');
    expect(partiePersonnage('f014_opacity')).toBe('cheveux');
    expect(partiePersonnage('objet-quelconque')).toBe('inconnue');
  });
});

describe('micro-texture de peau', () => {
  it('est deterministe et sans hasard : deux appels donnent les memes octets', () => {
    const a = donneesMicroPeau();
    const b = donneesMicroPeau();
    expect(a.length).toBe(128 * 128 * 4);
    for (let i = 0; i < a.length; i += 1) expect(a[i]).toBe(b[i]);
    expect(a.length).toBeGreaterThan(0);
  });

  it('produit une rugosite mate bornee et une vraie variation de grain', () => {
    const stats = statistiques(donneesMicroPeau());
    expect(stats.moyenne).toBeGreaterThanOrEqual(RUGOSITE_PEAU_MIN + 0.04);
    expect(stats.moyenne).toBeLessThanOrEqual(RUGOSITE_PEAU_MAX - 0.02);
    expect(stats.min).toBeGreaterThanOrEqual(RUGOSITE_PEAU_MIN - 0.005);
    expect(stats.max).toBeLessThanOrEqual(RUGOSITE_PEAU_MAX + 0.005);
    // Un vrai relief : sans variation, la peau resterait lisse comme du plastique.
    expect(stats.ecart).toBeGreaterThan(0.015);
    expect(stats.ecart).toBeLessThan(0.08);
  });

  it('encode la meme valeur en R, G et B (bumpMap et roughnessMap partagees)', () => {
    const d = donneesMicroPeau();
    for (let i = 0; i < d.length; i += 4) {
      expect(d[i]).toBe(d[i + 1]);
      expect(d[i + 1]).toBe(d[i + 2]);
      expect(d[i + 3]).toBe(255);
    }
    expect(d[0]).toBeDefined();
  });

  it('texture tuilable, repeteante et en espace lineaire (pas sRGB)', () => {
    const texture = textureMicroPeau();
    expect(texture).toBeInstanceOf(THREE.DataTexture);
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
    expect(texture.wrapT).toBe(THREE.RepeatWrapping);
    expect(texture.repeat.x).toBeCloseTo(REPETITION_MICRO_PEAU);
    expect(texture.repeat.y).toBeCloseTo(REPETITION_MICRO_PEAU);
    expect(texture.colorSpace).not.toBe(THREE.SRGBColorSpace);
    expect(texture.generateMipmaps).toBe(true);
  });
});

describe('micro-texture de tissu', () => {
  it('est deterministe, mate et plus rugueuse que la peau', () => {
    const a = donneesMicroTissu();
    const b = donneesMicroTissu();
    for (let i = 0; i < a.length; i += 1) expect(a[i]).toBe(b[i]);
    const stats = statistiques(a);
    expect(stats.moyenne).toBeGreaterThanOrEqual(RUGOSITE_TISSU_MIN + 0.04);
    expect(stats.moyenne).toBeLessThanOrEqual(RUGOSITE_TISSU_MAX - 0.02);
    expect(stats.min).toBeGreaterThanOrEqual(RUGOSITE_TISSU_MIN - 0.005);
    expect(stats.max).toBeLessThanOrEqual(RUGOSITE_TISSU_MAX + 0.005);
    expect(stats.ecart).toBeGreaterThan(0.02);
    expect(stats.moyenne).toBeGreaterThan(statistiques(donneesMicroPeau()).moyenne);
  });

  it('texture de tissu repeteante avec une trame plus fine que les pores', () => {
    const texture = textureMicroTissu();
    expect(texture).toBeInstanceOf(THREE.DataTexture);
    expect(texture.repeat.x).toBeGreaterThan(REPETITION_MICRO_PEAU);
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
  });
});

describe('application aux materiaux des personnages', () => {
  const carteNoire = (): THREE.Texture => new THREE.Texture();

  it('peau : remplace la carte noire par rugosite mate + relief de pores', () => {
    const materiau = new THREE.MeshStandardMaterial({ name: 'f014_head', roughness: 1 });
    materiau.metalness = 0.4;
    materiau.envMapIntensity = 1;
    materiau.roughnessMap = carteNoire();
    materiau.metalnessMap = carteNoire();
    naturaliserApparencePersonnage(materiau);
    expect(materiau.roughness).toBeCloseTo(1);
    expect(materiau.roughnessMap).toBeInstanceOf(THREE.DataTexture);
    expect(materiau.metalness).toBe(0);
    expect(materiau.metalnessMap).toBeNull();
    expect(materiau.envMapIntensity).toBeCloseTo(ENVIRONNEMENT_PEAU);
    expect(materiau.bumpMap).toBe(materiau.roughnessMap);
    expect(materiau.bumpScale).toBeCloseTo(RELIEF_PEAU);
    // La carte n'est plus l'ancienne, presque noire.
    expect(statsMateriau(materiau.roughnessMap as THREE.DataTexture).moyenne).toBeGreaterThan(0.75);
  });

  it('vetements : carte retiree, rugosite de tissu et trame discrete', () => {
    const materiau = new THREE.MeshStandardMaterial({ name: 'm025_body', roughness: 0.2 });
    materiau.envMapIntensity = 1;
    materiau.roughnessMap = carteNoire();
    naturaliserApparencePersonnage(materiau);
    expect(materiau.roughness).toBeCloseTo(1);
    expect(materiau.roughnessMap).toBeInstanceOf(THREE.DataTexture);
    expect(materiau.bumpMap).toBe(materiau.roughnessMap);
    expect(materiau.bumpScale).toBeCloseTo(RELIEF_TISSU);
    expect(materiau.envMapIntensity).toBeCloseTo(ENVIRONNEMENT_TISSU);
    expect(materiau.metalness).toBe(0);
    expect(statsMateriau(materiau.roughnessMap as THREE.DataTexture).moyenne).toBeGreaterThan(
      statsMateriau(textureMicroPeau()).moyenne,
    );
  });

  it('lunettes : reflet conserve, aucun reglage impose', () => {
    const materiau = new THREE.MeshStandardMaterial({ name: 'f015_glasses', roughness: 0.05 });
    materiau.envMapIntensity = 1;
    naturaliserApparencePersonnage(materiau);
    expect(materiau.roughness).toBeCloseTo(0.05);
    expect(materiau.envMapIntensity).toBeCloseTo(1);
    expect(materiau.roughnessMap).toBeNull();
  });

  it('cheveux : fini doux sans micro-relief', () => {
    const materiau = new THREE.MeshStandardMaterial({ name: 'f014_opacity', roughness: 0.3 });
    materiau.envMapIntensity = 1;
    naturaliserApparencePersonnage(materiau);
    expect(materiau.roughness).toBeCloseTo(0.72);
    expect(materiau.envMapIntensity).toBeCloseTo(ENVIRONNEMENT_CHEVEUX);
    expect(materiau.bumpMap).toBeNull();
  });

  it('physique : baisse la specularite et coupe le vernis', () => {
    const materiau = new THREE.MeshPhysicalMaterial({ name: 'f014_head' });
    materiau.specularIntensity = 0.7;
    materiau.clearcoat = 0.8;
    materiau.sheen = 0.4;
    naturaliserApparencePersonnage(materiau);
    expect(materiau.specularIntensity).toBeLessThan(0.4);
    expect(materiau.clearcoat).toBe(0);
    expect(materiau.sheen).toBe(0);
  });

  it('idempotent : un clone qui repasse ne recree pas de texture', () => {
    const materiau = new THREE.MeshStandardMaterial({ name: 'f014_head' });
    naturaliserApparencePersonnage(materiau);
    const carte = materiau.roughnessMap;
    naturaliserApparencePersonnage(materiau);
    expect(materiau.roughnessMap).toBe(carte);
  });

  it('Lambert (profil performance) et materiaux inconnus restent intacts', () => {
    const lambert = new THREE.MeshLambertMaterial({ name: 'f014_head' });
    naturaliserApparencePersonnage(lambert);
    expect((lambert as unknown as { roughnessMap?: THREE.Texture }).roughnessMap).toBeUndefined();
    const autre = new THREE.MeshStandardMaterial({ name: 'chaise', roughness: 0.1 });
    naturaliserApparencePersonnage(autre);
    expect(autre.roughness).toBeCloseTo(0.1);
  });
});

function statsMateriau(texture: THREE.DataTexture): { moyenne: number; min: number; max: number; ecart: number } {
  return statistiques(texture.image.data as Uint8Array);
}
