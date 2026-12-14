import { describe, expect, it } from 'vitest';
import {
  buildCampusScene,
  CampusCameraController,
  NEUTRAL_INPUT,
  degradeProfile,
  interactionLaPlusProche,
  npcs,
  QUALITY_PROFILES,
  resolveCollisions,
  resolveProfile,
  segmentBloque,
  zoneById,
} from '@tssr/rendering';
import type { Collider, Scene3DNode } from '@tssr/rendering';

/**
 * Regressions de l'audit 3D du 2026-12-13 : chaque bug majeur corrige a son
 * test, pour qu'il ne revienne pas en silence.
 */
const scene = buildCampusScene({ avecPersonnages: false });

describe('audit 3D 2026-12-13', () => {
  it('G4 : aucun lambris ni main courante ne traverse une porte du couloir', () => {
    const segments = scene.nodes.flatMap((node) => {
      if (!node.id.startsWith('compact')) return [];
      if (!node.instances) return [];
      const boites: { x: number; y: number; z: number; sx: number }[] = [];
      for (let i = 0; i < node.instances.length; i += 16) {
        const m = node.instances;
        boites.push({
          x: m[i + 12] ?? 0,
          y: m[i + 13] ?? 0,
          z: m[i + 14] ?? 0,
          sx: Math.hypot(m[i] ?? 0, m[i + 2] ?? 0),
        });
      }
      return boites;
    });
    // Les segments du couloir vivent a z = +/-2,28 (lambris) : aucun ne doit
    // couvrir l'axe d'une porte (largeur 2,2 m centree sur la zone).
    for (const zoneId of ['reception', 'offices', 'command-center', 'knowledge', 'personal-space']) {
      const zone = zoneById(zoneId);
      if (!zone) continue;
      const traversants = segments.filter(
        (b) =>
          b.y < 1.1 &&
          b.z < 0 && Math.abs(Math.abs(b.z) - 2.28) < 0.1 &&
          b.x - b.sx / 2 < zone.center[0] - 0.6 &&
          b.x + b.sx / 2 > zone.center[0] + 0.6,
      );
      expect(traversants, zoneId).toHaveLength(0);
    }
  });

  it('G5 : Camille et Thomas sont assis sur leur siege, pas dans le bureau', () => {
    const offices = zoneById('offices');
    expect(offices).toBeDefined();
    // Siege a 0,72 m derriere le centre du bureau (z bureau = -6,3).
    // Thomas est avance de 4,5 cm (z -6,975, chaise inchangee) pour ne
    // plus etre encastre dans son dossier (refonte v4, lot C).
    const attendu: Record<string, number> = {
      'npc-camille': -7.02,
      'npc-thomas': -6.975,
    };
    for (const [id, z] of Object.entries(attendu)) {
      const npc = npcs().find((n) => n.id === id);
      expect(npc, id).toBeDefined();
      expect(npc?.position[2], id).toBeCloseTo(z, 3);
      expect(npc?.siege?.position[2], id).toBeCloseTo(-7.02, 2);
    }
  });

  it('collisions corps entier : un bureau bloque aussi a hauteur des jambes', () => {
    const bureau: Collider = {
      id: 'bureau',
      min: [-1, 0, -0.5],
      max: [1, 0.8, 0.5],
    };
    // Oeil a 1,65 m, corps qui avance vers le bureau : bloque avant de le traverser.
    const resultat = resolveCollisions([0, 1.65, 2], [0, 1.65, 0], [bureau], 0.32);
    expect(resultat[2]).toBeGreaterThan(0.5);
  });

  it('chaque objet pose au sol porte un collider', () => {
    const modelesSol = scene.nodes.filter(
      (node) => node.model && node.instances && Math.abs((node.instances[13] ?? 0)) > 0,
    );
    expect(modelesSol.length).toBeGreaterThan(40);
    // Au moins un collider par zone pour le mobilier modelise.
    for (const prefixe of ['reception', 'offices', 'knowledge', 'network-room', 'datacenter']) {
      const colliders = scene.colliders.filter((c) => c.id.startsWith(prefixe));
      expect(colliders.length, prefixe).toBeGreaterThan(2);
    }
  });

  it('segmentBloque : un mur entre l oeil et la cible bloque, un sol non', () => {
    const mur: Collider = { id: 'mur', min: [-2, 0, -0.1], max: [2, 3.2, 0.1] };
    expect(segmentBloque([0, 1.65, 3], [0, 1.65, -3], [mur])).toBe(true);
    expect(segmentBloque([0, 1.65, 3], [0, 1.65, 1], [mur])).toBe(false);
    const sol: Collider = { id: 'sol', min: [-2, -0.3, -2], max: [2, 0, 2] };
    expect(segmentBloque([0, 1.65, 3], [0, 1, -3], [sol])).toBe(false);
  });

  it('interaction : pas de proposition a travers un mur, position courante suivie', () => {
    const cible: Scene3DNode = {
      id: 'npc-test',
      kind: 'box',
      position: [0, 1, -3],
      size: [0.5, 1.8, 0.5],
      material: { color: [1, 1, 1], roughness: 1, metallic: 0 },
      interactive: { kind: 'npc', targetId: 'test', label: 'Parler' },
    };
    const mur: Collider = { id: 'mur', min: [-2, 0, -2.1], max: [2, 3.2, -1.9] };
    expect(
      interactionLaPlusProche([cible], [0, 1.65, 0], [0, 0, -1], 2.6, { colliders: [mur] }),
    ).toBeUndefined();
    expect(interactionLaPlusProche([cible], [0, 1.65, 0], [0, 0, -1])?.id).toBe('npc-test');
    // Le personnage s'est deplace : c'est sa position courante qui compte.
    const positions = new Map<string, readonly [number, number, number]>([
      ['npc-test', [0, 0, -1.5]],
    ]);
    expect(
      interactionLaPlusProche([cible], [0, 1.65, 0], [0, 0, -1], 2.6, {
        positionsCourantes: positions,
      })?.id,
    ).toBe('npc-test');
  });

  it('interaction : un personnage derriere son ecran ne masque pas le poste', () => {
    // Geometrie reelle des Bureaux : Thomas assis (-5,53 ; -7,02) derriere
    // l ecran interactif de son poste (-5,5 ; -6,1), joueur dans l allee
    // d entree (x = -7) regardant vers le fond. Le score rapportait la
    // distance a l atteinte de chacun (3,9 m pour un personnage, 2,6 m
    // pour un poste) : Thomas gagnait tout le long de l allee et l invite
    // « Utiliser » n apparaissait jamais en avancant droit, d ou les
    // timeouts e2e « travailler sur place » des runs CI n°62 et 63.
    const poste: Scene3DNode = {
      id: 'poste-test',
      kind: 'box',
      position: [-5.5, 0.95, -6.1],
      size: [0.6, 0.44, 0.05],
      material: { color: [1, 1, 1], roughness: 1, metallic: 0 },
      interactive: { kind: 'workstation', targetId: 'offices', label: 'Poste', verbe: 'Utiliser' },
    };
    const thomas: Scene3DNode = {
      id: 'npc-thomas-test',
      kind: 'cylinder',
      position: [-5.53, 0, -7.02],
      radius: 0.28,
      height: 1.75,
      material: { color: [1, 1, 1], roughness: 1, metallic: 0 },
      interactive: { kind: 'npc', targetId: 'npc-thomas', label: 'Thomas', verbe: 'Parler a' },
    };
    for (const z of [-4.1, -4.6]) {
      expect(
        interactionLaPlusProche([poste, thomas], [-7, 1.62, z], [0, 0, -1], 2.6)?.id,
        `allee z=${z}`,
      ).toBe('poste-test');
    }
    // Depuis le seuil, le poste est hors de portee mais Thomas reste
    // abordable de loin : l atteinte longue des personnages est conservee.
    expect(
      interactionLaPlusProche([poste, thomas], [-7, 1.62, -3.6], [0, 0, -1], 2.6)?.id,
    ).toBe('npc-thomas-test');
  });

  it('interaction : le point d approche du poste de Camille propose son ecran', () => {
    // Point d approche pilote en boucle fermee par les e2e (run CI n°70 :
    // la recherche par balayage ratait la fenetre d invite selon le
    // timing). Geometrie reelle : ecran de Camille (-10,3 ; -6,1),
    // Camille assise (-10,33 ; -7,02), Thomas (-5,53 ; -7,02) hors de
    // portee. Depuis (-8,85 ; -5,65) en regardant l ecran, « Utiliser »
    // doit gagner, meme si Camille etait la cible deja proposee.
    const noeud = (
      id: string,
      position: [number, number, number],
      kind: string,
      targetId: string,
    ): Scene3DNode => ({
      id,
      kind: 'box',
      position,
      size: [0.6, 0.44, 0.05],
      material: { color: [1, 1, 1], roughness: 1, metallic: 0 },
      interactive: { kind: kind as 'workstation' | 'npc', targetId, label: id, verbe: 'Utiliser' },
    });
    const nodes = [
      noeud('ecran-camille', [-10.3, 0.95, -6.1], 'workstation', 'pc-camille'),
      noeud('npc-camille-test', [-10.33, 0, -7.02], 'npc', 'npc-camille'),
      noeud('npc-thomas-test', [-5.53, 0, -7.02], 'npc', 'npc-thomas'),
    ];
    const oeil: [number, number, number] = [-8.85, 1.62, -5.65];
    const regard: [number, number, number] = [-10.3 - oeil[0], 0, -6.1 - oeil[2]];
    expect(interactionLaPlusProche(nodes, oeil, regard, 2.6)?.id).toBe('ecran-camille');
    expect(
      interactionLaPlusProche(nodes, oeil, regard, 2.6, {
        cibleActuelle: { targetId: 'npc-camille', kind: 'npc' },
      })?.id,
    ).toBe('ecran-camille');
  });

  it('interaction : la cible deja proposee ne bascule pas pendant le freinage', () => {
    // Lea derriere son comptoir et son poste juste devant elle : en
    // avancant, les scores se croisent. Sans hysteresis, l invite passait
    // de « Parler a » a « Utiliser » pendant le freinage, avant l appui.
    const poste: Scene3DNode = {
      id: 'poste-lea-test', kind: 'box', position: [0, 0.95, -2],
      size: [0.6, 0.44, 0.05],
      material: { color: [1, 1, 1], roughness: 1, metallic: 0 },
      interactive: { kind: 'workstation', targetId: 'reception', label: 'Poste', verbe: 'Utiliser' },
    };
    const lea: Scene3DNode = {
      id: 'npc-lea-test', kind: 'cylinder', position: [0, 0, -2.5],
      radius: 0.28, height: 1.75,
      material: { color: [1, 1, 1], roughness: 1, metallic: 0 },
      interactive: { kind: 'npc', targetId: 'npc-lea', label: 'Lea', verbe: 'Parler a' },
    };
    const oeil: [number, number, number] = [0, 1.62, 0];
    // Sans cible actuelle, le poste plus proche gagne.
    expect(interactionLaPlusProche([poste, lea], oeil, [0, 0, -1], 2.6)?.id).toBe('poste-lea-test');
    // Lea deja proposee : elle le reste tant que l ecart est faible.
    expect(
      interactionLaPlusProche([poste, lea], oeil, [0, 0, -1], 2.6, {
        cibleActuelle: { targetId: 'npc-lea', kind: 'npc' },
      })?.id,
    ).toBe('npc-lea-test');
  });

  it('profils : plus de plafond d instances, degradation auto seulement', () => {
    for (const profil of Object.values(QUALITY_PROFILES)) {
      expect(profil).not.toHaveProperty('maxInstances');
      expect(profil.maxModelesClones).toBeGreaterThan(0);
    }
    const auto = resolveProfile('auto', {
      webgpu: false,
      webgl2: true,
      webgl1: true,
      cores: 4,
      deviceMemoryGb: 4,
      maxTextureSize: 4096,
      devicePixelRatio: 1,
      prefersReducedMotion: false,
      touch: false,
      offscreenCanvas: false,
      rendererName: 'SwiftShader',
    });
    expect(auto.automatique).toBe(true);
    // Rendu logiciel : allegement franc, sinon le campus sature le fil
    // principal et les e2e expirent (run CI n°62, 2026-12-13).
    expect(auto.quality).toBe('performance');
    expect(auto.pixelRatio).toBeLessThanOrEqual(0.4);
    expect(auto.maxModelesClones).toBeLessThanOrEqual(80);
    const equilibre = { ...QUALITY_PROFILES.balanced, automatique: true };
    const degrade = degradeProfile(equilibre);
    expect(degrade?.automatique).toBe(true);
    expect(degrade?.pixelRatio).toBeLessThanOrEqual(equilibre.pixelRatio);
  });

  it('camera : teleportation reinitialise le pitch, plan centre sur le batiment', () => {
    const camera = new CampusCameraController([0, 1.65, 0]);
    camera.update({ ...NEUTRAL_INPUT, pitch: 0.8 }, 16);
    const avant = camera.snapshot();
    camera.teleport([5, 1.65, 5], 0);
    const apres = camera.snapshot();
    expect(Math.abs(apres.pitch)).toBeLessThan(Math.abs(avant.pitch));
    camera.setPlan([0.25, 0, 0.5], 36);
    camera.setMode('tactical');
    const plan = camera.update(NEUTRAL_INPUT, 16);
    expect(plan.position[0]).toBeCloseTo(0.25, 1);
    expect(plan.position[1]).toBeGreaterThan(30);
  });

  it('camera : a basse cadence, le deplacement suit le temps reel', () => {
    // A 10 images/s, un plafond de delta a 64 ms faisait avancer a 64 %
    // de la vitesse reelle ; les recherches d objet des e2e n aboutissaient
    // plus. Dix images de 100 ms doivent couvrir environ une seconde.
    const camera = new CampusCameraController([0, 1.65, 0], 0);
    for (let i = 0; i < 10; i += 1) {
      camera.update({ ...NEUTRAL_INPUT, forward: 1 }, 100);
    }
    const [x, , z] = camera.getPosition();
    expect(Math.hypot(x, z)).toBeGreaterThan(2.4);
  });

  it('highlight : la signaletique mise en avant emet vraiment', () => {
    const avecHighlight = buildCampusScene({
      avecPersonnages: false,
      highlightZoneIds: ['training-lab'],
    });
    const sign = avecHighlight.nodes.find((node) => node.id === 'training-lab-sign');
    expect(sign?.material.emissive).toBeDefined();
    expect(sign?.material.emissiveIntensity ?? 0).toBeGreaterThan(0.3);
  });
});
