import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  MATERIALS,
  QUALITY_PROFILES,
  degradeProfile,
  poser,
  resolveProfile,
  type RenderCapabilities,
  type Scene3DNode,
} from '@tssr/rendering';
import {
  CAMERA_FAR_MAX,
  CAMERA_NEAR,
  chargementAutorise,
  collecterSousMaillages,
  convertirEnLambert,
  dimensionsNoeud,
  estDecalque,
  matricesInstanciees,
  nombreExemplairesAutorises,
  planLointain,
  reglerTexture,
  repetitionTexture,
  texturesProcedurales,
  valeurMotif,
  type TextureProceduraleKind,
} from '@tssr/rendering/three';

/**
 * Rendu 2026-12-13 (soir) : instancing statique, anti-scintillement et
 * textures refaites. Chaque regle qui empechait les objets realistes
 * d apparaitre partout a son test.
 */

const capacites = (rendererName: string): RenderCapabilities => ({
  webgpu: false,
  webgl2: true,
  webgl1: true,
  cores: 8,
  deviceMemoryGb: 8,
  maxTextureSize: 8192,
  devicePixelRatio: 2,
  prefersReducedMotion: false,
  touch: false,
  offscreenCanvas: false,
  rendererName,
});

describe('profils : GPU reel contre rendu logiciel', () => {
  it('performance sur GPU : anticrenelage, anisotropie 4, pixelRatio 1,25', () => {
    const profil = resolveProfile('performance', capacites('ANGLE (NVIDIA GeForce RTX)'));
    expect(profil.renduLogiciel).toBe(false);
    expect(profil.antialias).toBe(true);
    expect(profil.anisotropie).toBe(4);
    expect(profil.pixelRatio).toBeCloseTo(1.25);
  });

  it('balanced et au-dela : anisotropie relevee contre le moire', () => {
    const attendu = { balanced: 8, quality: 12, ultra: 16 } as const;
    for (const qualite of ['balanced', 'quality', 'ultra'] as const) {
      expect(QUALITY_PROFILES[qualite].anisotropie).toBe(attendu[qualite]);
      expect(QUALITY_PROFILES[qualite].antialias).toBe(true);
    }
  });

  it('SwiftShader automatique : palier inchange, tout eteint', () => {
    const profil = resolveProfile('auto', capacites('SwiftShader'));
    expect(profil.quality).toBe('performance');
    expect(profil.renduLogiciel).toBe(true);
    expect(profil.antialias).toBe(false);
    expect(profil.anisotropie).toBe(1);
    expect(profil.pixelRatio).toBeLessThanOrEqual(0.4);
    expect(profil.targetFps).toBe(15);
    expect(profil.maxModelesClones).toBeLessThanOrEqual(80);
    expect(profil.drawDistance).toBeCloseTo(0.35);
  });

  it('performance manuelle sur SwiftShader : pas d anticrenelage surprise', () => {
    const profil = resolveProfile('performance', capacites('llvmpipe'));
    expect(profil.renduLogiciel).toBe(true);
    expect(profil.antialias).toBe(false);
    expect(profil.anisotropie).toBe(1);
  });

  it('degrader ne rallume ni anticrenelage ni anisotropie logicielle', () => {
    const equilibre = resolveProfile('balanced', capacites('ANGLE (Apple M1)'));
    const degrade = degradeProfile({ ...equilibre, automatique: true });
    expect(degrade?.quality).toBe('performance');
    expect(degrade?.anisotropie).toBe(4);
    expect(degrade?.pixelRatio).toBeLessThanOrEqual(equilibre.pixelRatio);

    const logiciel = resolveProfile('quality', capacites('SwiftShader'));
    const degradeLogiciel = degradeProfile({ ...logiciel, automatique: true });
    expect(degradeLogiciel?.renduLogiciel).toBe(true);
    expect(degradeLogiciel?.antialias).toBe(false);
    expect(degradeLogiciel?.anisotropie).toBe(1);
  });
});

describe('chargement et budget : plus de rationnement du decor statique', () => {
  it('sur GPU, la distance priorise sans interdire', () => {
    const profil = resolveProfile('performance', capacites('ANGLE (NVIDIA)'));
    expect(chargementAutorise(profil, 5)).toBe(true);
    expect(chargementAutorise(profil, 60)).toBe(true);
  });

  it('en logiciel, le rayon de garde reste applique', () => {
    const profil = resolveProfile('auto', capacites('SwiftShader'));
    expect(chargementAutorise(profil, 5)).toBe(true);
    expect(chargementAutorise(profil, 60)).toBe(false);
    // Les personnages (distance -1) passent toujours en premier.
    expect(chargementAutorise(profil, -1)).toBe(true);
  });

  it('le budget de clones ne rationne que les animes', () => {
    expect(nombreExemplairesAutorises(false, 217, 0)).toBe(217);
    expect(nombreExemplairesAutorises(false, 40, 80)).toBe(40);
    expect(nombreExemplairesAutorises(true, 6, 80)).toBe(6);
    expect(nombreExemplairesAutorises(true, 100, 80)).toBe(80);
    expect(nombreExemplairesAutorises(true, 6, 0)).toBe(0);
  });

  it('plans de coupe resserres', () => {
    expect(CAMERA_NEAR).toBeCloseTo(0.12);
    expect(planLointain(0.5)).toBe(105);
    expect(planLointain(0.75)).toBe(CAMERA_FAR_MAX);
    expect(planLointain(1)).toBe(CAMERA_FAR_MAX);
    expect(CAMERA_FAR_MAX / CAMERA_NEAR).toBeLessThan(1000);
  });
});

describe('instancing statique : matrices equivalentes aux clones', () => {
  const placements = [
    { position: [1, 0, 2] as const, yaw: 0.4 },
    { position: [-3, 0, 5] as const, yaw: -1.2, echelle: 1.14 },
    { position: [0, 0.75, -2] as const, yaw: Math.PI, echelle: 0.86 },
  ];
  const node: Scene3DNode = {
    id: 'test-objet',
    kind: 'box',
    position: [0, 0, 0],
    size: [0.6, 0.8, 0.6],
    material: { color: [1, 1, 1] },
    instances: poser(placements, [0, 0.4, 0]),
    model: { assetId: 'test', offsetY: -0.4, echelle: 1.1, yaw: 0.5 },
  };

  function modeleTest(): { racine: THREE.Group; maillage: THREE.Mesh } {
    const racine = new THREE.Group();
    racine.position.set(0.1, 0, -0.2);
    racine.rotation.y = 0.3;
    racine.scale.setScalar(2);
    const sousGroupe = new THREE.Group();
    sousGroupe.position.set(0.05, 0.2, 0);
    sousGroupe.rotation.z = 0.15;
    const maillage = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.4, 0.3),
      new THREE.MeshStandardMaterial(),
    );
    maillage.position.set(-0.1, 0.1, 0.05);
    maillage.rotation.x = 0.2;
    sousGroupe.add(maillage);
    racine.add(sousGroupe);
    return { racine, maillage };
  }

  it('placement x racine x sous-maillage = hierarchie clonee', () => {
    const { racine } = modeleTest();
    const sousMaillages = collecterSousMaillages(racine);
    expect(sousMaillages).toHaveLength(1);
    const matrices = matricesInstanciees(
      node,
      node.model as NonNullable<Scene3DNode['model']>,
      0.2,
      racine,
      sousMaillages?.[0]?.matriceLocale as THREE.Matrix4,
    );
    expect(matrices).toHaveLength(placements.length);

    placements.forEach((_, index) => {
      // Reference : l ancien chemin clone, rejoue a la main.
      const { racine: copie } = modeleTest();
      copie.scale.multiplyScalar(1.1);
      copie.rotation.y += 0.5 + 0.2;
      const conteneur = new THREE.Group();
      conteneur.add(copie);
      const matriceInstance = new THREE.Matrix4().fromArray(
        node.instances as Float32Array,
        index * 16,
      );
      conteneur.applyMatrix4(matriceInstance);
      conteneur.position.y += -0.4 * Math.abs(matriceInstance.elements[5] ?? 1);
      conteneur.updateMatrixWorld(true);
      let reference: THREE.Matrix4 | undefined;
      conteneur.traverse((objet) => {
        if ((objet as THREE.Mesh).isMesh) reference = objet.matrixWorld;
      });
      const obtenue = matrices[index] as THREE.Matrix4;
      obtenue.elements.forEach((valeur, i) => {
        expect(valeur).toBeCloseTo(reference?.elements[i] ?? Number.NaN, 5);
      });
    });
  });

  it('un maillage squelette n est pas instanciable, un masque est ignore', () => {
    const racine = new THREE.Group();
    const visible = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    const masque = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    masque.visible = false;
    racine.add(visible, masque);
    expect(collecterSousMaillages(racine)).toHaveLength(1);

    const squelette = new THREE.Group();
    squelette.add(
      new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()),
    );
    expect(collecterSousMaillages(squelette)).toBeUndefined();
  });

  it('conversion Lambert : alphaTest et vertexColors conserves', () => {
    const carte = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const source = new THREE.MeshStandardMaterial({
      map: carte,
      alphaTest: 0.5,
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
    });
    const cache = new WeakMap<THREE.Material, THREE.MeshLambertMaterial>();
    const converti = convertirEnLambert(source, cache) as THREE.MeshLambertMaterial;
    expect(converti).toBeInstanceOf(THREE.MeshLambertMaterial);
    expect(converti.alphaTest).toBeCloseTo(0.5);
    expect(converti.vertexColors).toBe(true);
    expect(converti.map).toBe(carte);
    expect(converti.transparent).toBe(true);
    expect(convertirEnLambert(source, cache)).toBe(converti);
  });
});

describe('textures procedurales refaites', () => {
  const motifs: TextureProceduraleKind[] = [
    'grain',
    'dalles',
    'plafond',
    'parquet',
    'bois',
    'tissu',
    'metal',
    'pelouse',
    'bitume',
    'perfore',
    'ecran',
    'feuillage',
  ];

  it('chaque motif est tuilable sans couture', () => {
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

  it('grain a faible amplitude : plus de points sombres qui scintillent', () => {
    let minimum = 1;
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        minimum = Math.min(minimum, valeurMotif('grain', x / 64, y / 64).luminance);
      }
    }
    expect(minimum).toBeGreaterThan(0.8);
  });

  it('cartes couleur, normales et rugosite generees et filtrees', () => {
    const cartes = texturesProcedurales('dalles', 64);
    expect(cartes.map.colorSpace).toBe(THREE.SRGBColorSpace);
    for (const carte of [cartes.map, cartes.normalMap, cartes.roughnessMap]) {
      expect(carte.minFilter).toBe(THREE.LinearMipmapLinearFilter);
      expect(carte.wrapS).toBe(THREE.RepeatWrapping);
      expect(carte.wrapT).toBe(THREE.RepeatWrapping);
      expect(carte.image.data).toHaveLength(64 * 64 * 4);
    }
    // Normales majoritairement vers l exterieur (canal bleu haut).
    const donnees = cartes.normalMap.image.data as Uint8Array;
    let sommeBleus = 0;
    let compteBleus = 0;
    for (let i = 2; i < donnees.length; i += 4) {
      sommeBleus += donnees[i] ?? 0;
      compteBleus += 1;
    }
    const moyenne = sommeBleus / compteBleus;
    expect(moyenne).toBeGreaterThan(180);
  });

  it('repetition selon la taille reelle', () => {
    expect(repetitionTexture('dalles', [10, 6])).toEqual([10, 6]);
    expect(repetitionTexture('tissu', [0.45, 0.45])).toEqual([1, 1]);
    expect(repetitionTexture('bois', [2, 1])).toEqual([2, 1]);
    expect(repetitionTexture('grain', [100, 100])).toEqual([24, 24]);
  });

  it('reglage anti-scintillement sans reteleversement inutile', () => {
    const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const reglees = new WeakMap<THREE.Texture, number>();
    reglerTexture(texture, 8, reglees);
    expect(texture.anisotropy).toBe(8);
    expect(texture.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    const version = texture.version;
    reglerTexture(texture, 8, reglees);
    expect(texture.version).toBe(version);
    reglerTexture(texture, 4, reglees);
    expect(texture.anisotropy).toBe(4);
    expect(texture.version).toBeGreaterThan(version);
  });

  it('dimensions et decalques deduits des noeuds', () => {
    const affiche: Scene3DNode = {
      id: 'affiche',
      kind: 'box',
      position: [0, 1.5, 0],
      size: [0.8, 1.1, 0.02],
      material: MATERIALS.afficheBleue,
    };
    const mur: Scene3DNode = {
      id: 'mur',
      kind: 'box',
      position: [0, 1.5, 0],
      size: [10, 3, 0.15],
      material: MATERIALS.murClair,
    };
    expect(estDecalque(affiche)).toBe(true);
    expect(estDecalque(mur)).toBe(false);
    expect(dimensionsNoeud(mur)[0]).toBeCloseTo(10);
  });

  it('motifs appliques largement aux materiaux du campus', () => {
    expect(MATERIALS.tissuSiege.texture).toBe('tissu');
    expect(MATERIALS.tissuCanape.texture).toBe('tissu');
    expect(MATERIALS.metalBrosse.texture).toBe('metal');
    expect(MATERIALS.baieMetal.texture).toBe('perfore');
    expect(MATERIALS.boisClair.texture).toBe('bois');
    expect(MATERIALS.murClair.texture).toBe('grain');
    expect(MATERIALS.murAccentBleu.texture).toBe('grain');
    expect(MATERIALS.parquet.texture).toBe('parquet');
    // Vitrages et emissifs restent sans motif.
    expect(MATERIALS.vitrageInterieur.texture).toBeUndefined();
    expect(MATERIALS.luminaire.texture).toBeUndefined();
    const avecMotif = Object.values(MATERIALS).filter((m) => m.texture !== undefined);
    expect(avecMotif.length).toBeGreaterThan(40);
  });
});
