import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASSETS, assetById, licences } from '@tssr/rendering';

/**
 * Validation de la chaine d assets.
 *
 * Un modele declare mais absent produirait un decor troue en production sans
 * qu aucun test existant ne s en apercoive : la primitive de repli prendrait
 * silencieusement le relais. Ces verifications ferment ce trou, et interdisent
 * qu un asset entre dans le depot sans licence tracable.
 */

const RACINE = resolve(import.meta.dirname, '../assets/3d');

/**
 * Plafonds de poids, en kilo-octets, par nature d objet.
 *
 * Les personnages sont des modeles Rocketbox detailles (squelette complet,
 * cinq clips, 31 morphs faciaux, textures 512 px) : environ 0,9 a 1,2 Mo
 * apres optimisation, contre 111 Ko pour les anciens personnages cubiques.
 * Ils ne sont telecharges qu a l ouverture du campus, jamais dans le
 * chargement initial ni dans le precache du service worker.
 */
const PLAFOND_KO: Record<string, number> = {
  // Objets realistes PBR (Poly Haven) : textures 512 px, quelques centaines
  // de Ko piece. Charges par distance, jamais tous d un coup.
  // .gltf texte : le base64 embarque ajoute environ un tiers au binaire.
  furniture: 480,
  props: 400,
  characters: 1550,
  hardware: 400,
  environment: 480,
};

describe('registre des modeles 3D', () => {
  it('declare au moins de quoi meubler et peupler un batiment', () => {
    expect(ASSETS.length).toBeGreaterThanOrEqual(25);
    const categories = new Set(ASSETS.map((asset) => asset.category));
    expect(categories.has('furniture')).toBe(true);
    expect(categories.has('characters')).toBe(true);
  });

  it('n a aucun identifiant en double', () => {
    const ids = ASSETS.map((asset) => asset.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('retrouve chaque modele par son identifiant', () => {
    for (const asset of ASSETS) {
      expect(assetById(asset.id), asset.id).toBeDefined();
    }
    expect(assetById('inexistant')).toBeUndefined();
  });
});

describe('fichiers de modeles', () => {
  for (const asset of ASSETS) {
    it(`${asset.id} est present, lisible et de taille raisonnable`, () => {
      const chemin = resolve(RACINE, asset.fichier);
      expect(existsSync(chemin), `fichier manquant : ${asset.fichier}`).toBe(true);
      const octets = statSync(chemin).size;
      expect(octets, `${asset.fichier} est vide`).toBeGreaterThan(512);
      const plafond = (PLAFOND_KO[asset.category] ?? 200) * 1024;
      expect(octets, `${asset.fichier} depasse le plafond de sa categorie`).toBeLessThan(plafond);
    });
  }

  it('reste dans une enveloppe totale compatible avec un chargement a la demande', () => {
    const total = ASSETS.reduce(
      (somme, asset) => somme + statSync(resolve(RACINE, asset.fichier)).size,
      0,
    );
    // Ces fichiers ne sont jamais dans le chargement initial, mais ils doivent
    // rester telechargeables sur une connexion ordinaire. L enveloppe couvre
    // les six personnages Rocketbox (environ 5,9 Mo) et les objets realistes
    // (environ 4,6 Mo), charges par distance zone par zone. Enveloppe relevee
    // de 14 000 a 14 500 Kio apres les ajouts valides plante haute et tableau,
    // mesures a 14 039 Kio ; ces fichiers restent hors chargement initial.
    expect(Math.round(total / 1024)).toBeLessThan(14500);
  });
});

describe('licences', () => {
  it('chaque modele porte une licence, un auteur et une source verifiable', () => {
    for (const asset of ASSETS) {
      expect(asset.licence.id, asset.id).toMatch(/\S/);
      expect(asset.licence.auteur, asset.id).toMatch(/\S/);
      expect(asset.licence.source, asset.id).toMatch(/^https?:\/\//);
    }
  });

  it('n admet que des licences explicitement compatibles', () => {
    const admises = new Set(['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'MIT', 'Apache-2.0']);
    for (const asset of ASSETS) {
      expect(admises.has(asset.licence.id), `${asset.id} : ${asset.licence.id}`).toBe(true);
    }
  });

  it('regroupe les licences pour la page d attribution', () => {
    const groupes = licences();
    expect(groupes.length).toBeGreaterThan(0);
    expect(groupes.reduce((total, groupe) => total + groupe.assets.length, 0)).toBe(ASSETS.length);
  });
});

describe('echelle declaree', () => {
  it('donne a chaque objet une hauteur plausible pour ce qu il est', () => {
    for (const asset of ASSETS) {
      expect(asset.hauteur, asset.id).toBeGreaterThan(0.005);
      expect(asset.hauteur, asset.id).toBeLessThan(6);
    }
    // Une personne doit passer sous une porte de deux metres trente-cinq.
    for (const personne of ASSETS.filter((a) => a.category === 'characters')) {
      expect(personne.hauteur, personne.id).toBeGreaterThan(1.5);
      expect(personne.hauteur, personne.id).toBeLessThan(2.1);
    }
  });
});

/**
 * Les personnages doivent reellement bouger.
 *
 * Un export fautif a deja produit des clips a une seule cle squelette :
 * poses figees, seuls les morphs faciaux bougeaient, et aucun test ne s en
 * apercevait. On verifie donc le contenu des GLB, pas seulement leur poids :
 * les cinq clips attendus, des canaux a plusieurs cles, un clip assis tenu
 * (pas la sequence s asseoir/se lever, que le jeu bouclerait), et le credit
 * de licence dans le fichier.
 */
describe('personnages Rocketbox', () => {
  interface GlbJson {
    asset?: { copyright?: string };
    accessors: { count: number; max?: number[] }[];
    animations?: {
      name: string;
      channels: unknown[];
      samplers: { input: number }[];
    }[];
  }

  function lireGlb(fichier: string): GlbJson {
    // Personnages livres en .gltf texte (base64 embarque) : le JSON se lit
    // directement, memes clips et accessors que le binaire d origine.
    return JSON.parse(readFileSync(resolve(RACINE, fichier), 'utf8')) as GlbJson;
  }

  for (const personne of ASSETS.filter((a) => a.category === 'characters')) {
    it(`${personne.id} porte les cinq clips animes et le credit Microsoft`, () => {
      const glb = lireGlb(personne.fichier);
      expect(glb.asset?.copyright ?? '').toContain('Microsoft Rocketbox');
      const clips = new Map((glb.animations ?? []).map((a) => [a.name, a]));
      for (const nom of ['Idle', 'Walk', 'Sit', 'Wave', 'Talk']) {
        const clip = clips.get(nom);
        expect(clip, `${personne.id} : clip ${nom} manquant`).toBeDefined();
        const canauxAnimes = (clip?.samplers ?? []).filter(
          (s) => (glb.accessors[s.input]?.count ?? 0) > 1,
        ).length;
        expect(canauxAnimes, `${personne.id} ${nom} : pose figee ?`).toBeGreaterThan(50);
      }
      // Assis tenu : moins d une seconde et demie, jamais s asseoir/se lever en boucle.
      expect(clips.has('SitStand')).toBe(false);
      const sit = clips.get('Sit');
      const dureeSit = Math.max(
        ...(sit?.samplers ?? []).map((s) => glb.accessors[s.input]?.max?.[0] ?? 0),
      );
      expect(dureeSit).toBeGreaterThan(0.5);
      expect(dureeSit).toBeLessThan(1.5);
    });
  }
});
