import { describe, expect, it } from 'vitest';
import type { MissionScore } from '@tssr/contracts';
import {
  applyMissionResult,
  applyReviewResult,
  createProfile,
  xpForMission,
  BADGE_RULES,
} from '@tssr/progression';
import { KnowledgeLibrary, buildReviewSession, checkAnswer, reviewCapacity } from '@tssr/knowledge';
import { planReviewSession } from '@tssr/progression';
import {
  missionPosteSansReseau,
  trainingLabCompetencies,
  trainingLabKnowledge,
} from '@tssr/module-training-lab';
import { parseHash } from '../apps/web/src/state/hooks.ts';
import {
  PRESET_AZERTY,
  bindingsDe,
  dispositionDe,
  nomDeTouche,
} from '../apps/web/src/state/controls.ts';
import { inputFromKeys } from '@tssr/rendering';
import { scriptPreparation } from '../apps/web/src/postes/vm.ts';
import { posteById, etatReseau } from '../apps/web/src/postes/registry.ts';

/*
 * Regressions de l audit A a Z du 2026-12-13 : chaque test nomme le bug
 * qu il verrouille.
 */

function score(overall: number): MissionScore {
  return {
    missionId: missionPosteSansReseau.id,
    dimensions: {
      technicalAccuracy: overall,
      diagnosis: overall,
      autonomy: 1,
      efficiency: 1,
      impact: 1,
      safety: 1,
      verification: overall,
      documentation: overall,
    },
    overall,
    objectivesCompleted: 6,
    objectivesTotal: 6,
    hintsUsed: 0,
    durationMs: 600000,
    competencyDeltas: missionPosteSansReseau.competencies.map((c) => ({
      competencyId: c,
      delta: 0.4,
    })),
  };
}

describe('B1 farm d XP', () => {
  it('cloturer deux fois la meme tentative ne credite qu une fois', () => {
    const profile = createProfile('p1');
    const first = applyMissionResult(profile, missionPosteSansReseau, score(0.95), 1000, 'tent-1');
    const second = applyMissionResult(
      first.progress,
      missionPosteSansReseau,
      score(0.95),
      2000,
      'tent-1',
    );
    expect(first.xpGained).toBeGreaterThan(0);
    expect(second.alreadyCounted).toBe(true);
    expect(second.xpGained).toBe(0);
    expect(second.progress.xp).toBe(first.progress.xp);
    expect(second.progress.missions[0]?.attempts).toBe(1);
    expect(second.progress.competencies).toEqual(first.progress.competencies);
  });

  it('une nouvelle tentative reste comptabilisee', () => {
    const profile = createProfile('p1');
    const first = applyMissionResult(profile, missionPosteSansReseau, score(0.95), 1000, 'tent-1');
    const second = applyMissionResult(
      first.progress,
      missionPosteSansReseau,
      score(0.95),
      2000,
      'tent-2',
    );
    expect(second.alreadyCounted).toBe(false);
    expect(second.progress.missions[0]?.attempts).toBe(2);
  });

  it('aucun XP sous le seuil de reussite', () => {
    expect(xpForMission(missionPosteSansReseau, score(0), true)).toBe(0);
    expect(xpForMission(missionPosteSansReseau, score(0.49), true)).toBe(0);
    expect(xpForMission(missionPosteSansReseau, score(0.5), true)).toBeGreaterThan(0);
  });
});

describe('B2 badge perseverant atteignable', () => {
  it('cinq interventions menees a leur terme suffisent, repetitions comprises', () => {
    let progress = createProfile('p1');
    for (let i = 0; i < 5; i += 1) {
      progress = applyMissionResult(
        progress,
        missionPosteSansReseau,
        score(0.9),
        1000 + i,
        `tent-${i}`,
      ).progress;
    }
    expect(progress.badges.map((b) => b.id)).toContain('badge-perseverant');
    const regle = BADGE_RULES.find((r) => r.id === 'badge-perseverant');
    expect(regle?.label).toBe('Persévérant');
  });
});

describe('B4 revision honnete et persistee', () => {
  const library = new KnowledgeLibrary()
    .addEntries(trainingLabKnowledge)
    .addCompetencies(trainingLabCompetencies)
    .addMissions([missionPosteSansReseau]);

  it('aucune question sans notion travaillee', () => {
    expect(buildReviewSession(library, [], { minutes: 10 })).toEqual([]);
    expect(
      buildReviewSession(
        library,
        [{ competencyId: 'net-dhcp', mastery: 0, confidence: 0, observations: 0 }],
        { minutes: 10 },
      ),
    ).toEqual([]);
  });

  it('questions uniquement sur les notions travaillees, plan = session', () => {
    const masteries = [
      { competencyId: 'net-dhcp', mastery: 0.3, confidence: 0.4, observations: 2, dueAt: 0 },
    ];
    const challenges = buildReviewSession(library, masteries, { minutes: 10, now: 100000 });
    expect(challenges.length).toBeGreaterThan(0);
    expect(challenges.length).toBeLessThanOrEqual(reviewCapacity(10));
    expect(challenges.every((c) => c.competencyId === 'net-dhcp')).toBe(true);
    const profile = createProfile('p1');
    profile.competencies = masteries;
    expect(planReviewSession(profile, 10, 100000).length).toBeLessThanOrEqual(
      reviewCapacity(10),
    );
  });

  it('le premier mot seul ne valide plus une commande', () => {
    const challenges = buildReviewSession(
      library,
      trainingLabCompetencies.map((c) => ({
        competencyId: c.id,
        mastery: 0.3,
        confidence: 0.4,
        observations: 1,
        dueAt: 0,
      })),
      { minutes: 15, now: 100000 },
    );
    const commande = challenges.find((c) => c.kind === 'command' && c.answers[0]?.includes(' '));
    expect(commande).toBeDefined();
    if (!commande) return;
    const premierMot = (commande.answers[0] as string).split(' ')[0] as string;
    expect(checkAnswer(commande, premierMot)).toBe(false);
    expect(checkAnswer(commande, commande.answers[0] as string)).toBe(true);
  });

  it('les concepts sont en choix multiple, pas en recopie verbatim', () => {
    const challenges = buildReviewSession(
      library,
      trainingLabCompetencies.map((c) => ({
        competencyId: c.id,
        mastery: 0.3,
        confidence: 0.4,
        observations: 1,
        dueAt: 0,
      })),
      { minutes: 15, now: 100000 },
    );
    const concept = challenges.find((c) => c.kind === 'concept');
    expect(concept?.choices?.length).toBeGreaterThanOrEqual(3);
    expect(concept?.choices).toContain(concept?.answers[0]);
  });

  it('une reponse enregistree bouge maitrise et echeance', () => {
    const profile = createProfile('p1');
    profile.competencies = [
      { competencyId: 'net-dhcp', mastery: 0.3, confidence: 0.4, observations: 2, dueAt: 0 },
    ];
    const bon = applyReviewResult(profile, 'net-dhcp', true, 100000);
    expect(bon.after).toBeGreaterThan(bon.before);
    expect(bon.dueAt ?? 0).toBeGreaterThan(100000);
    expect(bon.progress.competencies[0]?.observations).toBe(3);
    const mauvais = applyReviewResult(profile, 'net-dhcp', false, 100000);
    expect(mauvais.after).toBeLessThan(mauvais.before);
  });
});

describe('B3 alias connaissances conserve la fiche', () => {
  it('#/connaissances/kb-vlan arrive sur le parcours avec le parametre', () => {
    expect(parseHash('#/connaissances/kb-vlan')).toEqual({ name: 'parcours', param: 'kb-vlan' });
    expect(parseHash('#/parcours')).toEqual({ name: 'parcours', param: undefined });
  });
});

describe('clavier AZERTY/QWERTY en codes physiques', () => {
  it('ZQSD AZERTY = positions KeyW/KeyA/KeyS/KeyD, nommees Z/Q/S/D', () => {
    expect(PRESET_AZERTY.avancer).toBe('KeyW');
    expect(PRESET_AZERTY.gauche).toBe('KeyA');
    expect(nomDeTouche('KeyW', 'azerty')).toBe('Z');
    expect(nomDeTouche('KeyA', 'azerty')).toBe('Q');
    expect(nomDeTouche('KeyW', 'qwerty')).toBe('W');
    expect(nomDeTouche('ArrowLeft', 'azerty')).toBe('Flèche gauche');
    expect(nomDeTouche('ShiftLeft', 'azerty')).toBe('Maj gauche');
    expect(nomDeTouche('KeyE', 'azerty')).toBe('E');
  });

  it('le remappage est respecte : les anciennes positions ne marchent plus', () => {
    const remappe = { ...PRESET_AZERTY, avancer: 'KeyI', gauche: 'KeyJ' };
    expect(inputFromKeys(new Set(['KeyW']), remappe).forward).toBe(0);
    expect(inputFromKeys(new Set(['KeyI']), remappe).forward).toBe(1);
    expect(inputFromKeys(new Set(['KeyA']), remappe).strafe).toBe(0);
    expect(inputFromKeys(new Set(['KeyJ']), remappe).strafe).toBe(-1);
  });

  it('migration de l ancien preset errone et disposition stockee', () => {
    const profile = createProfile('p1');
    profile.preferences.keybindings = { avancer: 'KeyZ', gauche: 'KeyQ' };
    const bindings = bindingsDe(profile.preferences);
    expect(bindings.avancer).toBe('KeyW');
    expect(bindings.gauche).toBe('KeyA');
    expect(dispositionDe(profile.preferences)).toBe('azerty');
    profile.preferences.keybindings = { __disposition: 'qwerty' };
    expect(dispositionDe(profile.preferences)).toBe('qwerty');
  });
});

describe('postes Linux : assistant DHCP cible', () => {
  it('le script de preparation installe le wrapper et l assistant root', () => {
    const camille = posteById('pc-camille');
    expect(camille).toBeDefined();
    if (!camille) return;
    const script = scriptPreparation(camille, etatReseau(camille, undefined));
    expect(script).toContain('/usr/local/bin/udhcpc');
    expect(script).toContain('/usr/local/lib/neo-dhcpd.sh');
    expect(script).toContain('U=/sbin/udhcpc');
    expect(script).toContain('"$U" -i eth0');
    // Demande deposee de facon atomique (course CI run 78 : jeton lu vide).
    expect(script).toContain('mv "/tmp/neo-dhcp/demande.$jeton.tmp" /tmp/neo-dhcp/demande');
    expect(script).not.toContain('echo "$jeton" > /tmp/neo-dhcp/demande');
    expect(script).toContain('if [ -n "$jeton" ]; then');
    // Aucun setuid general sur BusyBox.
    expect(script).not.toContain('chmod u+s');
    expect(script).not.toContain('4755');
  });
});

/* Audit visuel 3D du 2026-12-13 (captures) : positions et invites. */
import {
  buildCampusScene,
  interactionLaPlusProche,
  npcs,
  segmentBloque,
  zoneById,
  zoneEntryPoint,
} from '@tssr/rendering';
import type { Collider, Scene3DNode } from '@tssr/rendering';

describe('audit visuel 3D : personnages visibles et invites honnetes', () => {
  const scene = buildCampusScene();
  const npc = (id: string) => npcs().find((n) => n.id === id) as NonNullable<ReturnType<typeof npcs>[number]>;

  it('Nadia et Marc sont visibles depuis l entree de leur piece', () => {
    for (const [id, zoneId] of [
      ['npc-nadia', 'command-center'],
      ['npc-marc', 'training-lab'],
    ] as const) {
      const zone = zoneById(zoneId) as NonNullable<ReturnType<typeof zoneById>>;
      const entree = zoneEntryPoint(zone).position;
      const cible = npc(id).position;
      // Ligne de vue degagee a hauteur de tete, et distance raisonnable.
      expect(segmentBloque(entree, [cible[0], 1.45, cible[2]], scene.colliders), id).toBe(false);
      expect(Math.hypot(cible[0] - entree[0], cible[2] - entree[2]), id).toBeLessThan(8);
    }
  });

  it('Thomas en pause detente n est plus nez-a-nez avec l entree', () => {
    const zone = zoneById('personal-space') as NonNullable<ReturnType<typeof zoneById>>;
    const entree = zoneEntryPoint(zone).position;
    const etape = npc('npc-thomas').itineraire?.find((e) => e.nom === 'espace detente');
    expect(etape).toBeDefined();
    const p = etape?.point as readonly number[];
    expect(Math.hypot((p[0] ?? 0) - entree[0], (p[2] ?? 0) - entree[2])).toBeGreaterThan(2);
  });

  it('pas d invite Parler a travers une cloison acoustique', () => {
    const thomas: Scene3DNode = {
      id: 'npc-thomas-test', kind: 'cylinder', position: [0, 0, -3], radius: 0.28, height: 1.75,
      material: { color: [1, 1, 1], roughness: 1, metallic: 0 },
      interactive: { kind: 'npc', targetId: 'npc-thomas', label: 'Thomas', verbe: 'Parler à' },
    };
    const cloison: Collider = { id: 'cloison', min: [-2, 0, -1.55], max: [2, 1.15, -1.45] };
    expect(
      interactionLaPlusProche([thomas], [0, 1.65, 0], [0, 0, -1], 2.6, { colliders: [cloison] }),
    ).toBeUndefined();
    // Par-dessus un comptoir bas, on parle toujours a la personne.
    const comptoir: Collider = { id: 'comptoir', min: [-2, 0, -1.55], max: [2, 1.06, -1.45] };
    expect(
      interactionLaPlusProche([thomas], [0, 1.65, 0], [0, 0, -1], 2.6, { colliders: [comptoir] })?.id,
    ).toBe('npc-thomas-test');
  });

  it('a proximite immediate, la personne prime sur son poste', () => {
    const noeud = (id: string, z: number, kind: 'npc' | 'workstation'): Scene3DNode => ({
      id, kind: 'box', position: [0, 0.95, z], size: [0.6, 0.44, 0.05],
      material: { color: [1, 1, 1], roughness: 1, metallic: 0 },
      interactive: { kind, targetId: id, label: id, verbe: 'Utiliser' },
    });
    // Console a 1,5 m, Nadia a 1,7 m dans le meme axe : on lui parle.
    expect(
      interactionLaPlusProche([noeud('console', -1.5, 'workstation'), noeud('nadia', -1.7, 'npc')], [0, 1.65, 0], [0, 0, -1], 2.6)?.id,
    ).toBe('nadia');
  });

  it('objets reancres : horloge hors fenetre, TV posee, tableau plaque, baies entre fenetres', () => {
    const positions = (id: string): [number, number, number][] => {
      const node = scene.nodes.find((n) => n.id === id);
      if (!node?.instances) return node ? [[...node.position] as [number, number, number]] : [];
      const out: [number, number, number][] = [];
      for (let i = 0; i < node.instances.length; i += 16) {
        out.push([node.instances[i + 12] ?? 0, node.instances[i + 13] ?? 0, node.instances[i + 14] ?? 0]);
      }
      return out;
    };
    // Horloge accueil : centre zone -17, fenetre droite -14,5 (largeur 2,6) :
    // elle doit etre sur le segment plein, x > -13,2.
    const horloge = positions('reception-horloge')[0];
    expect(horloge?.[0]).toBeGreaterThan(-13.2);
    // TV detente : bas de l ecran sur le plateau du meuble (0,54 m).
    const tele = positions('personal-space-tele')[0];
    expect((tele?.[1] ?? 0) - 0.824 / 2).toBeCloseTo(0.54, 1);
    // Tableau lab-builder : contre le mur droit (x = 19,5), plus devant la fenetre.
    const tableau = positions('lab-builder-tableau')[0];
    expect(tableau?.[0]).toBeGreaterThan(19);
    // Baies training/lab-builder : trumeau central, pas devant une fenetre.
    expect(Math.abs((positions('training-lab-baie-interactive')[0]?.[0] ?? 0) - 5)).toBeLessThan(1);
    expect(Math.abs((positions('lab-builder-baie-interactive')[0]?.[0] ?? 0) - 15)).toBeLessThan(1);
  });
});
