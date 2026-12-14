import { describe, expect, it } from 'vitest';
import { NpcRuntime, npcs, type PresenceNpc, type Vec3 } from '@tssr/rendering';

/**
 * Vie des personnages : taches, approche du joueur, marche naturelle.
 *
 * Le runtime est deterministe et recoit le temps ecoule : tout se verifie
 * image par image, sans horloge reelle ni aleatoire.
 */

const PAS = 1 / 30;

function presence(vie: NpcRuntime, id: string): PresenceNpc {
  const trouvee = vie.presences().find((entree) => entree.id === id);
  if (!trouvee) throw new Error(`personnage absent : ${id}`);
  return trouvee;
}

function avancer(vie: NpcRuntime, secondes: number, joueur?: Vec3): void {
  for (let temps = 0; temps < secondes; temps += PAS) vie.avancer(PAS, joueur);
}

/** Ecart angulaire absolu, par le plus court chemin. */
function ecart(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

describe('taches des personnages', () => {
  it('chacun fait le metier de son poste des le depart', () => {
    const vie = new NpcRuntime();
    expect(presence(vie, 'npc-lea').tache).toBe('accueillir');
    expect(presence(vie, 'npc-camille').tache).toBe('taper');
    expect(presence(vie, 'npc-camille').animation).toBe('sit');
    expect(presence(vie, 'npc-thomas').tache).toBe('taper');
    expect(presence(vie, 'npc-yanis').tache).toBe('brancher');
    expect(presence(vie, 'npc-nadia').tache).toBe('superviser');
    expect(presence(vie, 'npc-marc').tache).toBe('former');
  });

  it('les cycles alternent geste et repos, sans boucle monotone', () => {
    const vie = new NpcRuntime();
    const animations = new Map<string, Set<string>>();
    const orientationsCamille = new Set<number>();
    for (let temps = 0; temps < 60; temps += PAS) {
      vie.avancer(PAS);
      for (const entree of vie.presences()) {
        if (!animations.has(entree.id)) animations.set(entree.id, new Set());
        animations.get(entree.id)?.add(entree.animation);
      }
      orientationsCamille.add(Math.round(presence(vie, 'npc-camille').orientation * 20));
    }
    // L accueil salue de la main, repond, puis attend : les trois clips.
    expect(animations.get('npc-lea')).toEqual(new Set(['wave', 'idle', 'talk']));
    // Superviser et former parlent par moments, pas en continu.
    expect(animations.get('npc-nadia')).toContain('talk');
    expect(animations.get('npc-nadia')).toContain('idle');
    expect(animations.get('npc-marc')).toContain('talk');
    expect(animations.get('npc-marc')).toContain('idle');
    // Taper reste assis, mais le regard bouge entre l ecran et le cote.
    expect(animations.get('npc-camille')).toEqual(new Set(['sit']));
    expect(orientationsCamille.size).toBeGreaterThan(1);
  });

  it('la ronde du technicien enchaine brancher, superviser et verifier', () => {
    const vie = new NpcRuntime();
    const taches = new Set<string>();
    for (let temps = 0; temps < 300; temps += PAS) {
      vie.avancer(PAS);
      taches.add(presence(vie, 'npc-yanis').tache);
    }
    expect(taches).toContain('brancher');
    expect(taches).toContain('se-deplacer');
    expect(taches).toContain('superviser');
    expect(taches).toContain('verifier-baie');
  });
});

describe('approche du joueur', () => {
  it('un personnage debout se retourne, interpelle une fois, puis reprend', () => {
    const vie = new NpcRuntime();
    const marc = presence(vie, 'npc-marc');
    const joueur: Vec3 = [marc.position[0] + 2.5, 0, marc.position[2]];

    avancer(vie, 2, joueur);
    const face = presence(vie, 'npc-marc');
    expect(face.approche).toBe(true);
    expect(face.tache).toBe('discuter');
    expect(face.animation).toBe('talk');
    expect(face.questionApproche).toBe(
      npcs().find((personne) => personne.id === 'npc-marc')?.questionApproche,
    );
    // Il fait face au joueur, a l est de sa position.
    expect(ecart(face.orientation, Math.PI / 2)).toBeLessThan(0.05);

    // La question s efface d elle-meme, sans que le joueur bouge.
    avancer(vie, 6, joueur);
    expect(presence(vie, 'npc-marc').questionApproche).toBeUndefined();
    expect(presence(vie, 'npc-marc').approche).toBe(true);

    // Le joueur s eloigne : retour a la formation, axe du laboratoire.
    avancer(vie, 2, [marc.position[0] + 12, 0, marc.position[2]]);
    const repris = presence(vie, 'npc-marc');
    expect(repris.approche).toBe(false);
    expect(repris.tache).toBe('former');
    expect(ecart(repris.orientation, Math.PI)).toBeLessThan(0.45);

    // Revenir aussitot ne relance pas la question : delai anti-harcelement.
    avancer(vie, 1, joueur);
    expect(presence(vie, 'npc-marc').approche).toBe(true);
    expect(presence(vie, 'npc-marc').questionApproche).toBeUndefined();

    // Apres le delai, une nouvelle approche interpelle a nouveau.
    avancer(vie, 50, [marc.position[0] + 12, 0, marc.position[2]]);
    avancer(vie, 1, joueur);
    expect(presence(vie, 'npc-marc').questionApproche).toBeDefined();
  });

  it('une personne assise pivote sur sa chaise sans se lever', () => {
    const vie = new NpcRuntime();
    const camille = presence(vie, 'npc-camille');
    // Joueur sur son cote : retournement complet, siege qui pivote avec elle.
    const joueur: Vec3 = [camille.position[0] + 2, 0, camille.position[2]];

    avancer(vie, 2, joueur);
    const pivotee = presence(vie, 'npc-camille');
    expect(pivotee.approche).toBe(true);
    expect(pivotee.etat).toBe('sitting');
    expect(pivotee.animation).toBe('sit');
    expect(pivotee.position).toEqual(camille.position);
    expect(pivotee.questionApproche).toBeDefined();
    // Face au joueur (est), plus de pivot limite a 0,72 rad.
    expect(ecart(pivotee.orientation, Math.PI / 2)).toBeLessThan(0.15);
    expect(pivotee.siege).toBeDefined();
    // Pivot a 100 % : le siege a exactement l orientation de la personne,
    // sans le recul de 6 cm qui desalignait l assise (refonte v4, lot C).
    expect(ecart(pivotee.siege?.orientation ?? 0, pivotee.orientation)).toBeLessThan(0.1);
    expect(ecart(pivotee.siege?.orientation ?? 0, Math.PI / 2)).toBeLessThan(0.15);
    expect(pivotee.siege?.position[2]).toBeCloseTo(-7.02, 2);
    expect(pivotee.siege?.position[0]).toBeCloseTo(-10.33, 2);

    avancer(vie, 4, [camille.position[0] + 12, 0, camille.position[2]]);
    const reprise = presence(vie, 'npc-camille');
    expect(reprise.tache).toBe('taper');
    // Retour face a l ecran, siege revenu exactement a sa place.
    expect(ecart(reprise.orientation, 0)).toBeLessThan(0.2);
    expect(reprise.siege?.position[2]).toBeCloseTo(-7.02, 2);
    expect(ecart(reprise.siege?.orientation ?? 0, 0)).toBeLessThan(0.1);
  });

  it('un marcheur s arrete pour parler, puis repart sur son trajet', () => {
    const vie = new NpcRuntime();
    // Attendre que Yanis soit en pleine ronde, a son rythme.
    let yanis = presence(vie, 'npc-yanis');
    for (let temps = 0; temps < 120 && !(yanis.etat === 'walking' && yanis.vitesse > 0.8); temps += PAS) {
      vie.avancer(PAS);
      yanis = presence(vie, 'npc-yanis');
    }
    expect(yanis.etat).toBe('walking');

    const joueur: Vec3 = [yanis.position[0] + 2.8, 0, yanis.position[2]];
    const depart = yanis.position;
    avancer(vie, 1.5, joueur);
    const arrete = presence(vie, 'npc-yanis');
    expect(arrete.approche).toBe(true);
    expect(arrete.etat).toBe('idle');
    expect(arrete.vitesse).toBe(0);
    expect(arrete.questionApproche).toBeDefined();
    // Glissement d arret seulement : pas de traversee de la piece.
    expect(
      Math.hypot(arrete.position[0] - depart[0], arrete.position[2] - depart[2]),
    ).toBeLessThan(0.7);

    // Joueur parti : la ronde reprend et il s eloigne de son point d arret.
    let aRemarche = false;
    for (let temps = 0; temps < 8; temps += PAS) {
      vie.avancer(PAS, [arrete.position[0] + 25, 0, arrete.position[2]]);
      if (presence(vie, 'npc-yanis').etat === 'walking') aRemarche = true;
    }
    const reparti = presence(vie, 'npc-yanis');
    expect(aRemarche).toBe(true);
    expect(
      Math.hypot(reparti.position[0] - arrete.position[0], reparti.position[2] - arrete.position[2]),
    ).toBeGreaterThan(0.5);
  });

  it('personne ne se retourne pour un joueur loin ou absent', () => {
    const vie = new NpcRuntime();
    const lea = presence(vie, 'npc-lea');
    avancer(vie, 5, [lea.position[0] + 10, 0, lea.position[2]]);
    expect(presence(vie, 'npc-lea').approche).toBe(false);
    expect(presence(vie, 'npc-lea').questionApproche).toBeUndefined();
    expect(presence(vie, 'npc-lea').tache).toBe('accueillir');

    // Hysteresis : entre les deux seuils, l approche tient.
    avancer(vie, 1, [lea.position[0] + 3, 0, lea.position[2]]);
    expect(presence(vie, 'npc-lea').approche).toBe(true);
    avancer(vie, 1, [lea.position[0] + 3.6, 0, lea.position[2]]);
    expect(presence(vie, 'npc-lea').approche).toBe(true);
    avancer(vie, 1, [lea.position[0] + 4.4, 0, lea.position[2]]);
    expect(presence(vie, 'npc-lea').approche).toBe(false);
  });

  it('le dialogue engage efface la question et suspend la tache', () => {
    const vie = new NpcRuntime();
    const nadia = presence(vie, 'npc-nadia');
    const joueur: Vec3 = [nadia.position[0] + 2.2, 0, nadia.position[2]];
    avancer(vie, 1, joueur);
    expect(presence(vie, 'npc-nadia').questionApproche).toBeDefined();

    vie.engager('npc-nadia', true);
    avancer(vie, 2, joueur);
    const enDialogue = presence(vie, 'npc-nadia');
    expect(enDialogue.etat).toBe('interacting');
    expect(enDialogue.questionApproche).toBeUndefined();
    expect(enDialogue.position).toEqual(nadia.position);

    vie.engager('npc-nadia', false);
    avancer(vie, 2, [nadia.position[0] + 12, 0, nadia.position[2]]);
    expect(presence(vie, 'npc-nadia').tache).toBe('superviser');
  });
});

describe('marche naturelle', () => {
  it('acceleration, rythme propre a chacun, deceleration', () => {
    const vie = new NpcRuntime();
    const max = new Map<string, number>();
    const vitessesYanis: number[] = [];
    for (let temps = 0; temps < 180; temps += PAS) {
      vie.avancer(PAS);
      for (const entree of vie.presences()) {
        max.set(entree.id, Math.max(max.get(entree.id) ?? 0, entree.vitesse));
      }
      const yanis = presence(vie, 'npc-yanis');
      if (yanis.etat === 'walking') vitessesYanis.push(yanis.vitesse);
    }
    // Yanis, technicien presse, marche plus vite que Thomas, et aucun ne
    // depasse le rythme declare dans sa fiche.
    expect(max.get('npc-yanis')).toBeGreaterThan(1.15);
    expect(max.get('npc-yanis')).toBeLessThanOrEqual(1.28 + 0.001);
    expect(max.get('npc-thomas')).toBeGreaterThan(0.7);
    expect(max.get('npc-thomas')).toBeLessThanOrEqual(1.02 + 0.001);
    // Le demarrage et l arrivee passent par des vitesses basses : pas de
    // saut de zero a pleine vitesse.
    expect(Math.min(...vitessesYanis.filter((vitesse) => vitesse > 0))).toBeLessThan(0.3);
    expect(vitessesYanis.some((vitesse) => vitesse > 0.3 && vitesse < 0.9)).toBe(true);
  });
});
