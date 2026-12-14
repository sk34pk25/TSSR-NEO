import { describe, expect, it } from 'vitest';
import {
  CAMPUS_ZONES,
  CampusCameraController,
  NpcRuntime,
  avancerPortes,
  buildCampusScene,
  dedoublonner,
  etatsPortesInitiaux,
  inputFromKeys,
  npcs,
  portesCampus,
  type PresenceNpc,
  type Scene3DNode,
  type Vec3,
} from '@tssr/rendering';
import { cubeAdouci } from '../core/rendering/src/three-renderer.ts';
import {
  PRESET_AZERTY,
  bindingsDe,
  conflit,
  nomDeTouche,
  toucheAcceptable,
} from '../apps/web/src/state/controls.ts';
import {
  familleManette,
  libellesManette,
  lireManette,
  zoneMorte,
  type ManetteBrute,
} from '../apps/web/src/state/manette.ts';

/**
 * Refonte 3D v3 (retours Patrik 2026-12-13) : ecrans et chaises a
 * l endroit, retournement fiable de tous les personnages, sieges qui
 * suivent l assise, portes automatiques, circulations degagees,
 * scintillements traques, commandes AZERTY et manettes Xbox/PlayStation.
 */

function ecart(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

function presence(vie: NpcRuntime, id: string): PresenceNpc {
  const trouvee = vie.presences().find((entree) => entree.id === id);
  if (!trouvee) throw new Error(`personnage absent : ${id}`);
  return trouvee;
}

describe('portes automatiques', () => {
  it('fermees et bloquantes au repos, ouvertes a l approche du joueur', () => {
    const etats = etatsPortesInitiaux();
    const repos = avancerPortes(etats, [[-20, 1.65, 0]], 0.1);
    expect(repos.bloquees.length).toBe(portesCampus().length);

    const porte = portesCampus().find((entree) => entree.zoneId === 'offices');
    if (!porte) throw new Error('porte bureaux absente');
    let bloquees = repos.bloquees;
    let patches: { id: string; position: Vec3 }[] = [];
    for (let i = 0; i < 20; i += 1) {
      const resultat = avancerPortes(
        etats,
        [[porte.centre[0], 1.65, porte.centre[2] + 1.5]],
        1 / 30,
      );
      bloquees = resultat.bloquees;
      patches = resultat.patches;
    }
    expect(bloquees.some((entree) => entree.zoneId === 'offices')).toBe(false);
    const vantail = patches.find((patch) => patch.id === 'offices-door-g');
    expect(vantail).toBeDefined();
    // Le vantail gauche a coulisse vers la gauche d au moins 0,8 m.
    expect((vantail?.position[0] ?? 0)).toBeLessThan(porte.centre[0] - 1.2);
  });

  it('un personnage declenche aussi le capteur, puis la porte se referme', () => {
    const etats = etatsPortesInitiaux();
    const porte = portesCampus().find((entree) => entree.zoneId === 'reception');
    if (!porte) throw new Error('porte accueil absente');
    for (let i = 0; i < 25; i += 1) {
      avancerPortes(etats, [[porte.centre[0], 0, porte.centre[2] - 1]], 1 / 30);
    }
    expect(etats.get('reception')?.ouverture).toBe(1);
    let bloquees: readonly { zoneId: string }[] = [];
    for (let i = 0; i < 60; i += 1) {
      bloquees = avancerPortes(etats, [[-20, 0, 0]], 1 / 30).bloquees;
    }
    expect(etats.get('reception')?.ouverture).toBe(0);
    expect(bloquees.some((entree) => entree.zoneId === 'reception')).toBe(true);
  });
});

describe('retournement fiable de tous les personnages', () => {
  it('chacun fait face au joueur arrive derriere lui', () => {
    for (const spec of npcs()) {
      const vie = new NpcRuntime();
      const depart = presence(vie, spec.id);
      // Joueur a 2 m dans le dos du personnage.
      const joueur: Vec3 = [
        depart.position[0] - Math.sin(spec.orientation) * 2,
        1.65,
        depart.position[2] - Math.cos(spec.orientation) * 2,
      ];
      for (let temps = 0; temps < 3; temps += 1 / 30) vie.avancer(1 / 30, joueur);
      const apres = presence(vie, spec.id);
      const versJoueur = Math.atan2(
        joueur[0] - apres.position[0],
        joueur[2] - apres.position[2],
      );
      expect(apres.approche, spec.nom).toBe(true);
      expect(ecart(apres.orientation, versJoueur), spec.nom).toBeLessThan(0.2);
    }
  });

  it('Thomas se leve : siege recule et pivote, puis retour exact', () => {
    const vie = new NpcRuntime();
    let parti = false;
    for (let temps = 0; temps < 240 && !parti; temps += 0.1) {
      vie.avancer(0.1);
      const thomas = presence(vie, 'npc-thomas');
      if (Math.hypot(thomas.position[0] + 5.53, thomas.position[2] + 6.975) > 3) {
        parti = true;
        expect(thomas.siege?.position[2]).toBeCloseTo(-7.4, 1);
        expect(ecart(thomas.siege?.orientation ?? 0, 0.5)).toBeLessThan(0.15);
      }
    }
    expect(parti).toBe(true);
    let revenu = false;
    for (let temps = 0; temps < 300 && !revenu; temps += 0.1) {
      vie.avancer(0.1);
      const thomas = presence(vie, 'npc-thomas');
      if (thomas.etat === 'sitting') {
        /*
         * Premiere image assis apres le retour : le siege est deja
         * recale sur sa position de repos, avant l assise, pas en train
         * de glisser sous Thomas (refonte v4, lot C). Son poste avance
         * est a z -6,975, la chaise reste a z -7,02.
         */
        revenu = true;
        expect(Math.hypot(thomas.position[0] + 5.53, thomas.position[2] + 6.975)).toBeLessThan(0.05);
        expect(Math.abs((thomas.siege?.position[2] ?? 0) + 7.02)).toBeLessThan(0.02);
        expect(ecart(thomas.siege?.orientation ?? 0, 0)).toBeLessThan(0.1);
      }
    }
    expect(revenu).toBe(true);
  });
});

describe('sieges, ecrans et circulations', () => {
  const scene = buildCampusScene();
  const noeud = (id: string): Scene3DNode => {
    const trouve = scene.nodes.find((entree) => entree.id === id);
    if (!trouve) throw new Error(`noeud absent : ${id}`);
    return trouve;
  };

  it('sieges occupes pilotables, exacts, face au bureau', () => {
    for (const [id, x] of [
      ['offices-poste-siege-camille', -10.33],
      ['offices-poste-siege-thomas', -5.53],
    ] as const) {
      const siege = noeud(id);
      expect(siege.model?.pilotable).toBe(true);
      expect(siege.position[0]).toBeCloseTo(x, 2);
      expect(siege.position[2]).toBeCloseTo(-7.02, 2);
      expect(ecart(siege.rotation?.[1] ?? 0, 0)).toBeLessThan(0.01);
    }
  });

  it('commandement : deux ecrans simples angles par poste, plus de double dos au public', () => {
    const ecrans = noeud('command-center-poste-ecran');
    expect(ecrans.model?.assetId).toBe('ecran');
    expect((ecrans.instances?.length ?? 0) / 16).toBe(8);
    expect(scene.nodes.some((entree) => entree.model?.assetId === 'double-ecran')).toBe(false);
    expect(scene.nodes.some((entree) => entree.model?.assetId === 'tabouret')).toBe(false);
  });

  it('canape accueil tourne vers la piece', () => {
    const canape = noeud('reception-canape');
    const m = canape.instances;
    if (!m) throw new Error('canape sans instances');
    const yaw = Math.atan2(m[8] ?? 0, m[10] ?? 1);
    expect(ecart(yaw, -Math.PI / 2)).toBeLessThan(0.1);
  });

  it('axes de portes degages de tout mobilier', () => {
    for (const zone of CAMPUS_ZONES) {
      const versCouloir = zone.doorSide === 'south' ? 1 : -1;
      const zPorte = zone.center[2] + versCouloir * (zone.size[1] / 2);
      for (let pas = -1.8; pas <= 1.8; pas += 0.2) {
        const x = zone.center[0];
        const z = zPorte + versCouloir * pas;
        for (const collider of scene.colliders) {
          if (collider.max[1] < 0.5 || collider.min[1] > 1.7) continue;
          const dedans =
            x > collider.min[0] + 0.3 &&
            x < collider.max[0] - 0.3 &&
            z > collider.min[2] + 0.05 &&
            z < collider.max[2] - 0.05;
          expect(dedans, `${zone.id} bloque par ${collider.id} en (${x}, ${z})`).toBe(false);
        }
      }
    }
  });

  it('cube adouci normalise et doublons exacts retires', () => {
    const geometrie = cubeAdouci(0.025);
    geometrie.computeBoundingBox();
    const boite = geometrie.boundingBox;
    if (!boite) throw new Error('bbox absente');
    expect(boite.max.x).toBeLessThanOrEqual(0.501);
    expect(boite.max.y).toBeLessThanOrEqual(0.501);
    expect(boite.min.x).toBeGreaterThanOrEqual(-0.501);

    const mur: Scene3DNode = {
      id: 'mur-a',
      kind: 'box',
      position: [-2.5, 1.6, -6.9],
      size: [0.22, 3.2, 9],
      material: { color: [1, 1, 1] },
      static: true,
    };
    expect(dedoublonner([mur, { ...mur, id: 'mur-b' }])).toHaveLength(1);
  });
});

describe('commandes AZERTY', () => {
  it('preset sans conflit, libelles graves corrects', () => {
    const codes = Object.values(PRESET_AZERTY);
    expect(new Set(codes).size).toBe(codes.length);
    expect(nomDeTouche(PRESET_AZERTY.avancer, 'azerty')).toBe('Z');
    expect(nomDeTouche(PRESET_AZERTY.gauche, 'azerty')).toBe('Q');
    expect(nomDeTouche(PRESET_AZERTY.carte, 'azerty')).toBe('M');
    expect(nomDeTouche(PRESET_AZERTY.carte, 'qwerty')).toBe(';');
    expect(nomDeTouche(PRESET_AZERTY.sauter, 'azerty')).toBe('Espace');
    expect(nomDeTouche(PRESET_AZERTY.commandes, 'azerty')).toBe('H');
    expect(nomDeTouche('Digit2', 'azerty')).toBe('é');
    expect(nomDeTouche('Semicolon', 'azerty')).toBe('M');
    expect(conflit(PRESET_AZERTY, 'KeyE', 'carte')).toBe('interagir');
    expect(toucheAcceptable('F1')).toBe(false);
    expect(toucheAcceptable('Tab')).toBe(false);
  });

  it('migration F1 vers H et ancien ZQSD corrige', () => {
    const preferences = { keybindings: { commandes: 'F1', avancer: 'KeyZ', gauche: 'KeyQ' } };
    const bindings = bindingsDe(preferences as never);
    expect(bindings.commandes).toBe('KeyH');
    expect(bindings.avancer).toBe('KeyW');
    expect(bindings.gauche).toBe('KeyA');
    expect(bindings.sauter).toBe('Space');
    expect(bindings.carte).toBe('Semicolon');
  });

  it('saut et accroupi dans le controleur camera', () => {
    const controleur = new CampusCameraController([0, 1.62, 0], 0);
    const depart = controleur.snapshot().position[1];
    let sommet = depart;
    for (let i = 0; i < 90; i += 1) {
      const camera = controleur.update(
        { forward: 0, strafe: 0, turn: 0, look: 0, yaw: 0, pitch: 0, run: false, jump: i === 0 },
        16,
      );
      sommet = Math.max(sommet, camera.position[1]);
    }
    expect(sommet).toBeGreaterThan(depart + 0.3);
    expect(controleur.snapshot().position[1]).toBeCloseTo(depart, 2);

    for (let i = 0; i < 60; i += 1) {
      controleur.update(
        { forward: 0, strafe: 0, turn: 0, look: 0, yaw: 0, pitch: 0, run: false, crouch: true },
        16,
      );
    }
    expect(controleur.snapshot().position[1]).toBeLessThan(depart - 0.4);

    const input = inputFromKeys(new Set(['Space', 'KeyC', 'KeyW']), PRESET_AZERTY);
    expect(input.jump).toBe(true);
    expect(input.crouch).toBe(true);
    expect(input.forward).toBe(1);
  });
});

describe('manettes Xbox et PlayStation', () => {
  const manette = (id: string, axes: number[], boutons: number[]): ManetteBrute => ({
    id,
    connected: true,
    mapping: 'standard',
    axes,
    buttons: Array.from({ length: 17 }, (_, index) => ({
      pressed: boutons.includes(index),
      value: boutons.includes(index) ? 1 : 0,
    })),
  });

  it('familles et invites adaptees', () => {
    expect(familleManette('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
    expect(familleManette('DualSense Wireless Controller')).toBe('playstation');
    expect(familleManette('054c-0ce6-Wireless Controller')).toBe('playstation');
    expect(libellesManette('xbox').interagir).toBe('A');
    expect(libellesManette('playstation').interagir).toBe('✕');
    expect(libellesManette('playstation').retour).toBe('○');
  });

  it('zone morte, sticks, boutons et gachettes', () => {
    expect(zoneMorte(0.05, -0.05)).toEqual([0, 0]);
    const lecture = lireManette(
      manette('Xbox Controller', [0, -1, 1, 0], [0, 7, 4]),
    );
    expect(lecture.input.forward).toBeCloseTo(1, 5);
    expect(lecture.input.turn).toBeCloseTo(-1, 5);
    expect(lecture.input.run).toBe(true);
    expect(lecture.input.jump).toBe(true);
    expect(lecture.interagir).toBe(true);

    const ps = lireManette(manette('DualShock 4', [0, 0, 0, 0], [1, 3, 2, 6]));
    expect(ps.famille).toBe('playstation');
    expect(ps.retour).toBe(true);
    expect(ps.carte).toBe(true);
    expect(ps.aide).toBe(true);
    expect(ps.input.crouch).toBe(true);
    expect(ps.libelles.carte).toBe('△');
  });
});
