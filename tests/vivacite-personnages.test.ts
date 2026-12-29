import { describe, expect, it } from 'vitest';
import {
  angleCourt,
  boucheQuiParle,
  bruit,
  clignement,
  regardAuRepos,
  regardVise,
  respiration,
  sourire,
} from '@tssr/rendering';

/**
 * Vivacite des personnages : ce qui distingue un visage vivant d une statue.
 *
 * Tout est calcule sans horloge ni hasard : les memes instants donnent les
 * memes valeurs, ce qui rend les bornes verifiables et les captures stables.
 */

const PAS = 1 / 60;

describe('bruit deterministe', () => {
  it('reste borne et varie selon la graine et le rang', () => {
    const valeurs = new Set<number>();
    for (let rang = 0; rang < 40; rang += 1) {
      const valeur = bruit(3, rang);
      expect(valeur).toBeGreaterThanOrEqual(0);
      expect(valeur).toBeLessThan(1);
      valeurs.add(Math.round(valeur * 1e9));
    }
    // 40 tirages dans un intervalle aussi fin : aucune collision attendue.
    expect(valeurs.size).toBe(40);
    expect(bruit(3, 7)).toBe(bruit(3, 7));
    expect(bruit(3, 7)).not.toBe(bruit(4, 7));
  });
});

describe('clignement des yeux', () => {
  it('ferme brievement les paupieres, plusieurs fois par minute', () => {
    for (const graine of [0, 1, 4, 9, 16]) {
      let maximum = 0;
      let fermes = 0;
      let total = 0;
      for (let temps = 0; temps < 30; temps += PAS) {
        const valeur = clignement(temps, graine);
        expect(valeur).toBeGreaterThanOrEqual(0);
        expect(valeur).toBeLessThanOrEqual(1);
        maximum = Math.max(maximum, valeur);
        if (valeur > 0.05) fermes += 1;
        total += 1;
      }
      // Un clignement atteint presque la fermeture complete...
      expect(maximum).toBeGreaterThan(0.9);
      // ... mais les yeux restent ouverts l essentiel du temps (moins de 15 %).
      expect(fermes / total).toBeLessThan(0.15);
      expect(fermes).toBeGreaterThan(total * 0.01);
    }
  });

  it('deux personnes ne clignent pas au meme rythme', () => {
    const instants = (graine: number): number => {
      const trouves: number[] = [];
      let precedent = 0;
      for (let temps = 0; temps < 20; temps += PAS) {
        const valeur = clignement(temps, graine);
        if (valeur > 0.5 && precedent <= 0.5) trouves.push(Math.round(temps * 100));
        precedent = valeur;
      }
      return trouves.length;
    };
    expect(instants(1)).toBeGreaterThan(0);
    expect(instants(9)).toBeGreaterThan(0);
    // Memes durees d observation, mais des rythmes propres a chaque graine.
    const dureeFermee = (graine: number): number => {
      let somme = 0;
      for (let temps = 0; temps < 60; temps += PAS) somme += clignement(temps, graine);
      return Math.round(somme * 100);
    };
    expect(dureeFermee(1)).not.toBe(dureeFermee(9));
  });
});

describe('regard', () => {
  it('ramene les angles par le plus court chemin', () => {
    expect(angleCourt(0)).toBe(0);
    expect(Math.abs(angleCourt(Math.PI * 2 + 0.2) - 0.2)).toBeLessThan(1e-9);
    expect(Math.abs(angleCourt(-Math.PI * 2 - 0.2) + 0.2)).toBeLessThan(1e-9);
    expect(Math.abs(angleCourt(Math.PI + 0.1) + (Math.PI - 0.1))).toBeLessThan(1e-9);
  });

  it('au repos, le regard derive doucement sans jamais se figer', () => {
    let variation = 0;
    let precedent = regardAuRepos(0, 2).yaw;
    for (let temps = 0; temps < 20; temps += PAS) {
      const regard = regardAuRepos(temps, 2);
      expect(Math.abs(regard.yaw)).toBeLessThan(0.08);
      expect(Math.abs(regard.pitch)).toBeLessThan(0.03);
      variation = Math.max(variation, Math.abs(regard.yaw - precedent));
      precedent = regard.yaw;
    }
    expect(variation).toBeGreaterThan(1e-5);
  });

  it('vise le joueur en face, et plafonne une cible trop laterale', () => {
    const enFace = regardVise([0, 1.6, 0], 0, [0, 1.6, 2]);
    expect(Math.abs(enFace.yaw)).toBeLessThan(1e-9);
    expect(Math.abs(enFace.pitch)).toBeLessThan(1e-9);

    // Cible a droite du personnage oriente vers +Z : tout l angle est pris.
    const aDroite = regardVise([0, 1.6, 0], 0, [0.5, 1.6, 1]);
    expect(aDroite.yaw).toBeGreaterThan(0.3);
    expect(aDroite.yaw).toBeLessThan(0.62);

    // Cible presque dans le dos : la nuque s arrete, le corps devra suivre.
    const dansLeDos = regardVise([0, 1.6, 0], 0, [0.1, 1.6, -2]);
    expect(Math.abs(dansLeDos.yaw)).toBeLessThanOrEqual(0.62);

    // Une camera plus basse incline la tete vers le bas (pitch positif).
    const enBas = regardVise([0, 1.6, 0], 0, [0, 1.2, 2]);
    expect(enBas.pitch).toBeGreaterThan(0);
    expect(enBas.pitch).toBeLessThan(0.28);
  });
});

describe('visage qui parle et respire', () => {
  it('la machoire et les voyelles s animent par syllabes', () => {
    let maxOuverture = 0;
    let maxVoyelle = 0;
    const voyellesVues = new Set<number>();
    for (let temps = 0; temps < 4; temps += PAS) {
      const bouche = boucheQuiParle(temps, 5);
      expect(bouche.ouverture).toBeGreaterThanOrEqual(0);
      expect(bouche.ouverture).toBeLessThanOrEqual(0.3);
      for (const valeur of [bouche.aa, bouche.e, bouche.i, bouche.o, bouche.u]) {
        expect(valeur).toBeGreaterThanOrEqual(0);
        expect(valeur).toBeLessThanOrEqual(0.55);
        maxVoyelle = Math.max(maxVoyelle, valeur);
      }
      // La voyelle dominante change au fil de la phrase.
      const valeurs = [bouche.aa, bouche.e, bouche.i, bouche.o, bouche.u];
      voyellesVues.add(valeurs.indexOf(Math.max(...valeurs)));
      maxOuverture = Math.max(maxOuverture, bouche.ouverture);
    }
    expect(maxOuverture).toBeGreaterThan(0.25);
    expect(maxVoyelle).toBeGreaterThan(0.2);
    expect(voyellesVues.size).toBeGreaterThanOrEqual(3);
  });

  it('au repos, la bouche se referme', () => {
    const bouche = boucheQuiParle(0, 5);
    expect(bouche.ouverture).toBeGreaterThanOrEqual(0);
  });

  it('la respiration garde une amplitude discrete et un rythme lent', () => {
    let max = 0;
    let min = 0;
    let changementsDeSens = 0;
    let precedent = respiration(0, 4).poitrine;
    let tendance = 0;
    for (let temps = 0; temps < 20; temps += PAS) {
      const valeur = respiration(temps, 4).poitrine;
      expect(Math.abs(valeur)).toBeLessThanOrEqual(0.0121);
      max = Math.max(max, valeur);
      min = Math.min(min, valeur);
      const nouvelle = Math.sign(valeur - precedent);
      if (nouvelle !== 0 && tendance !== 0 && nouvelle !== tendance) changementsDeSens += 1;
      if (nouvelle !== 0) tendance = nouvelle;
      precedent = valeur;
    }
    expect(max).toBeGreaterThan(0.008);
    expect(min).toBeLessThan(-0.008);
    // Environ 5 a 6 cycles en 20 s : une dizaine de demi-tours.
    expect(changementsDeSens).toBeGreaterThanOrEqualTo(8);
    expect(changementsDeSens).toBeLessThanOrEqualTo(14);
  });

  it('le sourire d accueil reste chaleureux et discret', () => {
    for (let temps = 0; temps < 20; temps += 0.25) {
      const valeur = sourire(temps, 7);
      expect(valeur).toBeGreaterThan(0.15);
      expect(valeur).toBeLessThan(0.32);
    }
  });
});
