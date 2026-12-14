import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  MATERIALS,
  NpcRuntime,
  QUALITY_PROFILES,
  buildCampusScene,
  npcs,
  type PresenceNpc,
  type Scene3DNode,
  type Vec3,
} from '@tssr/rendering';
import { ThreeRenderer } from '@tssr/rendering/three';
import {
  VoixPersonnages,
  choisirVoix,
  volumePourDistance,
  type EnonceVoix,
  type SyntheseVoix,
  type VoixDisponible,
} from '../apps/web/src/state/voix-personnages.ts';

/**
 * Refonte v4, lot C : assise encastree corrigee et voix audible.
 *
 * Assise : les sieges pilotables etaient leves de 0,575 m parce que
 * `deplacerModele` ne reappliquait pas l offset vertical du modele ;
 * Thomas avance de 4,5 cm, pivot assis a 100 % sans recul, siege recale
 * avant l assise au retour.
 *
 * Voix : synthese vocale du navigateur, voix francaise femme/homme
 * selon le personnage, hauteur et debit differencies, volume selon la
 * distance, aucun demarrage sans geste, coupures respectees.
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

describe('assise : offset vertical des modeles pilotes', () => {
  interface RendererInterne {
    chargeur: {
      charger: (assetId: string) => Promise<THREE.Group>;
      clips: (assetId: string) => THREE.AnimationClip[];
    };
    clonesRestants: number;
    pilotes: Map<string, { conteneur: THREE.Object3D; offsetY: number }>;
    habiller: (
      node: Scene3DNode,
      primitive: THREE.Object3D,
      generation: number,
    ) => Promise<void>;
  }

  /** Renderer sans WebGL, chargeur remplace par un modele vide. */
  function rendererDeTest(): { renderer: ThreeRenderer; interne: RendererInterne } {
    const renderer = new ThreeRenderer(QUALITY_PROFILES.balanced);
    const interne = renderer as unknown as RendererInterne;
    interne.chargeur = {
      charger: () => Promise.resolve(new THREE.Group()),
      clips: () => [],
    };
    interne.clonesRestants = 10;
    return { renderer, interne };
  }

  it('siege pilotable : le conteneur reste au sol apres deplacement', async () => {
    const { renderer, interne } = rendererDeTest();
    // Siege occupe reel : primitive centree a y 0,575, offset -0,575.
    const siege = buildCampusScene().nodes.find(
      (node) => node.id === 'offices-poste-siege-thomas',
    );
    expect(siege).toBeDefined();
    expect(siege?.model?.pilotable).toBe(true);
    expect(siege?.model?.offsetY).toBeCloseTo(-0.575, 3);
    expect(siege?.position[1]).toBeCloseTo(0.575, 3);

    await interne.habiller(siege as Scene3DNode, new THREE.Object3D(), 0);
    const pilote = interne.pilotes.get('offices-poste-siege-thomas');
    expect(pilote).toBeDefined();
    expect(pilote?.offsetY).toBeCloseTo(-0.575, 3);
    // Pose initiale au sol, pas a 0,575 m.
    expect(pilote?.conteneur.position.y).toBeCloseTo(0, 3);

    // Le runtime deplace le siege a son centre de primitive : le
    // conteneur doit rester au sol, pivot compris.
    renderer.deplacerModele(
      'offices-poste-siege-thomas',
      [-5.53, 0.575, -7.02],
      Math.PI / 2,
    );
    expect(pilote?.conteneur.position.x).toBeCloseTo(-5.53, 3);
    expect(pilote?.conteneur.position.y).toBeCloseTo(0, 3);
    expect(pilote?.conteneur.position.z).toBeCloseTo(-7.02, 3);
    expect(pilote?.conteneur.rotation.y).toBeCloseTo(Math.PI / 2, 6);
  });

  it('personnage anime non pilotable : aucun offset reapplique', async () => {
    const { renderer, interne } = rendererDeTest();
    // Personnage : offset de pose -0,875 deja applique, position runtime
    // au sol. Le reappliquer enfoncerait la personne de 0,875 m.
    const personnage: Scene3DNode = {
      id: 'npc-test',
      kind: 'cylinder',
      position: [-5.53, 0, -6.975],
      radius: 0.28,
      height: 1.75,
      material: MATERIALS.plastiqueSombre,
      model: { assetId: 'personne-c', animation: 'sit', offsetY: -0.875 },
    };
    await interne.habiller(personnage, new THREE.Object3D(), 0);
    const pilote = interne.pilotes.get('npc-test');
    expect(pilote?.offsetY).toBe(0);
    renderer.deplacerModele('npc-test', [-5.53, 0, -6.975], 0, 'sit', 'taper');
    expect(pilote?.conteneur.position.y).toBeCloseTo(0, 3);
  });

  it('Thomas avance de 4,5 cm, chaise inchangee, retour au meme poste', () => {
    const thomas = npcs().find((npc) => npc.id === 'npc-thomas');
    const camille = npcs().find((npc) => npc.id === 'npc-camille');
    expect(thomas?.position[2]).toBeCloseTo(-6.975, 3);
    expect(thomas?.siege?.position).toEqual([-5.53, 0.575, -7.02]);
    expect(camille?.position[2]).toBeCloseTo(-7.02, 3);
    const postes = (thomas?.itineraire ?? []).filter((etape) => etape.nom === 'son poste');
    expect(postes).toHaveLength(2);
    for (const poste of postes) {
      expect(poste.point[2]).toBeCloseTo(-6.975, 3);
      expect(poste.activite).toBe('assis');
    }
  });

  it('pivot assis : ecart d orientation siege-personne nul, aucun recul', () => {
    const vie = new NpcRuntime();
    const camille = presence(vie, 'npc-camille');
    // Joueur sur son cote, puis derriere elle : deux pivots a suivre.
    avancer(vie, 2.5, [camille.position[0] + 2, 0, camille.position[2]]);
    let pivotee = presence(vie, 'npc-camille');
    expect(ecart(pivotee.siege?.orientation ?? 0, pivotee.orientation)).toBeLessThan(0.05);
    expect(pivotee.siege?.position[0]).toBeCloseTo(-10.33, 2);
    expect(pivotee.siege?.position[2]).toBeCloseTo(-7.02, 2);

    avancer(vie, 3, [camille.position[0], 0, camille.position[2] - 2.5]);
    pivotee = presence(vie, 'npc-camille');
    expect(ecart(pivotee.orientation, Math.PI)).toBeLessThan(0.15);
    expect(ecart(pivotee.siege?.orientation ?? 0, pivotee.orientation)).toBeLessThan(0.05);
    expect(pivotee.siege?.position[2]).toBeCloseTo(-7.02, 2);
    expect(pivotee.etat).toBe('sitting');
  });

  it('retour de Thomas : siege recale avant l assise', () => {
    const vie = new NpcRuntime();
    let parti = false;
    let revenu = false;
    for (let temps = 0; temps < 540 && !revenu; temps += 0.1) {
      vie.avancer(0.1);
      const thomas = presence(vie, 'npc-thomas');
      if (!parti && Math.hypot(thomas.position[0] + 5.53, thomas.position[2] + 6.975) > 3) {
        parti = true;
        // Pendant son absence, le siege reste recule et pivote.
        expect(thomas.siege?.position[2]).toBeCloseTo(-7.4, 1);
      } else if (parti && thomas.etat === 'sitting') {
        revenu = true;
        expect(thomas.position[2]).toBeCloseTo(-6.975, 2);
        expect(thomas.siege?.position[2]).toBeCloseTo(-7.02, 2);
        expect(ecart(thomas.siege?.orientation ?? 0, 0)).toBeLessThan(0.05);
      }
    }
    expect(parti).toBe(true);
    expect(revenu).toBe(true);
  });
});

describe('voix des personnages : profils', () => {
  it('femme ou homme selon le personnage, hauteur et debit differencies', () => {
    const attendu: Record<string, 'femme' | 'homme'> = {
      'npc-lea': 'femme',
      'npc-camille': 'femme',
      'npc-nadia': 'femme',
      'npc-thomas': 'homme',
      'npc-yanis': 'homme',
      'npc-marc': 'homme',
    };
    const couples = new Set<string>();
    for (const npc of npcs()) {
      expect(npc.voix.genre, npc.nom).toBe(attendu[npc.id]);
      expect(npc.voix.hauteur, npc.nom).toBeGreaterThanOrEqual(0.8);
      expect(npc.voix.hauteur, npc.nom).toBeLessThanOrEqual(1.25);
      expect(npc.voix.debit, npc.nom).toBeGreaterThanOrEqual(0.85);
      expect(npc.voix.debit, npc.nom).toBeLessThanOrEqual(1.15);
      couples.add(`${npc.voix.hauteur}/${npc.voix.debit}`);
    }
    // Six personnes, six couples hauteur/debit distincts.
    expect(couples.size).toBe(6);
  });
});

describe('voix des personnages : choix de la voix du navigateur', () => {
  const voix = (name: string, lang: string, defaut = false): VoixDisponible => ({
    name,
    lang,
    default: defaut,
  });

  it('voix francaise feminine ou masculine selon le personnage', () => {
    const disponibles = [
      voix('Microsoft Henri - French (France)', 'fr-FR'),
      voix('Microsoft Denise - French (France)', 'fr-FR'),
      voix('Google US English', 'en-US', true),
    ];
    expect(choisirVoix(disponibles, 'femme')?.name).toContain('Denise');
    expect(choisirVoix(disponibles, 'homme')?.name).toContain('Henri');
  });

  it('accents et variantes regionales reconnus, fr-FR prefere', () => {
    const disponibles = [
      voix('Amélie', 'fr-CA'),
      voix('Microsoft Hortense - French (France)', 'fr-FR'),
      voix('Thomas', 'fr-FR'),
    ];
    expect(choisirVoix(disponibles, 'femme')?.name).toContain('Hortense');
    expect(choisirVoix(disponibles, 'homme')?.name).toBe('Thomas');
  });

  it('une seule voix francaise : elle sert a tout le monde', () => {
    const disponibles = [voix('Google français', 'fr-FR'), voix('Alex', 'en-US')];
    expect(choisirVoix(disponibles, 'femme')?.name).toBe('Google français');
    expect(choisirVoix(disponibles, 'homme')?.name).toBe('Google français');
  });

  it('aucune voix francaise : aucune imposee, lang fr-FR tranchera', () => {
    const disponibles = [voix('Samantha', 'en-US', true), voix('Daniel', 'en-GB')];
    expect(choisirVoix(disponibles, 'femme')).toBeUndefined();
    expect(choisirVoix(disponibles, 'homme')).toBeUndefined();
    expect(choisirVoix([], 'femme')).toBeUndefined();
  });

  it('genre illisible : deux voix francaises distinctes', () => {
    const disponibles = [voix('Voix A', 'fr-FR'), voix('Voix B', 'fr-FR')];
    const femme = choisirVoix(disponibles, 'femme');
    const homme = choisirVoix(disponibles, 'homme');
    expect(femme).toBeDefined();
    expect(homme).toBeDefined();
    expect(femme?.name).not.toBe(homme?.name);
  });
});

describe('voix des personnages : volume selon la distance', () => {
  it('plein a portee de conversation, decroissant ensuite, borne', () => {
    expect(volumePourDistance(0)).toBe(1);
    expect(volumePourDistance(1.2)).toBe(1);
    expect(volumePourDistance(2)).toBeLessThan(1);
    expect(volumePourDistance(2)).toBeGreaterThan(volumePourDistance(3.2));
    expect(volumePourDistance(3.2)).toBeGreaterThan(volumePourDistance(8));
    expect(volumePourDistance(8)).toBeGreaterThan(0);
    expect(volumePourDistance(100)).toBeGreaterThanOrEqual(0);
  });

  it('le volume de base des reglages multiplie et borne', () => {
    expect(volumePourDistance(1, 0.56)).toBeCloseTo(0.56, 6);
    expect(volumePourDistance(3.2, 0.56)).toBeCloseTo(
      0.56 * volumePourDistance(3.2),
      6,
    );
    expect(volumePourDistance(1, 0)).toBe(0);
    expect(volumePourDistance(1, 2)).toBe(1);
  });
});

describe('voix des personnages : haut-parleur', () => {
  class SyntheseFactice implements SyntheseVoix {
    enonces: EnonceVoix[] = [];
    annulations = 0;
    constructor(private readonly disponibles: VoixDisponible[] = []) {}
    speak(enonce: EnonceVoix): void {
      this.enonces.push(enonce);
    }
    cancel(): void {
      this.annulations += 1;
    }
    getVoices(): VoixDisponible[] {
      return this.disponibles;
    }
  }

  const creerEnonce = (text: string): EnonceVoix => ({
    text,
    lang: '',
    voice: null,
    pitch: 1,
    rate: 1,
    volume: 1,
    onend: null,
    onerror: null,
  });

  const camille = () => {
    const npc = npcs().find((entree) => entree.id === 'npc-camille');
    if (!npc) throw new Error('Camille absente');
    return npc;
  };

  function hautParleur(disponibles: VoixDisponible[] = []) {
    const synthese = new SyntheseFactice(disponibles);
    const paroles: boolean[] = [];
    const voix = new VoixPersonnages({
      synthese,
      creerEnonce,
      onParole: (parole) => paroles.push(parole),
    });
    return { synthese, voix, paroles };
  }

  it('aucun demarrage sans interaction utilisateur', () => {
    const { synthese, voix } = hautParleur();
    const npc = camille();
    expect(
      voix.parler({ npcId: npc.id, voix: npc.voix, texte: 'Bonjour', distance: 2 }),
    ).toBe(false);
    expect(synthese.enonces).toHaveLength(0);

    voix.debloquer();
    expect(
      voix.parler({ npcId: npc.id, voix: npc.voix, texte: 'Bonjour', distance: 2 }),
    ).toBe(true);
    expect(synthese.enonces).toHaveLength(1);
  });

  it('enonce regle : langue, voix, hauteur, debit, volume', () => {
    const { synthese, voix, paroles } = hautParleur([
      { name: 'Microsoft Denise - French (France)', lang: 'fr-FR' },
      { name: 'Microsoft Henri - French (France)', lang: 'fr-FR' },
    ]);
    voix.configurer({ audioActive: true, volumeBase: 0.56, reduireMouvement: false });
    voix.debloquer();
    const npc = camille();
    voix.parler({
      npcId: npc.id,
      voix: npc.voix,
      texte: npc.questionApproche,
      distance: 3,
      spontanee: true,
    });
    const enonce = synthese.enonces[0] as EnonceVoix;
    expect(enonce.text).toBe(npc.questionApproche);
    expect(enonce.lang).toBe('fr-FR');
    expect(enonce.voice?.name).toContain('Denise');
    expect(enonce.pitch).toBe(npc.voix.hauteur);
    expect(enonce.rate).toBe(npc.voix.debit);
    expect(enonce.volume).toBeCloseTo(volumePourDistance(3, 0.56), 6);
    expect(voix.enCours).toEqual({ npcId: npc.id, spontanee: true });
    expect(paroles).toEqual([true]);

    enonce.onend?.();
    expect(voix.enCours).toBeUndefined();
    expect(paroles).toEqual([true, false]);
  });

  it('bouton couper : annule aussitot et bloque, reactiver rouvre', () => {
    const { synthese, voix } = hautParleur();
    voix.debloquer();
    const npc = camille();
    const replique = { npcId: npc.id, voix: npc.voix, texte: 'Bonjour', distance: 2 };
    expect(voix.parler(replique)).toBe(true);
    voix.couper(true);
    expect(synthese.annulations).toBe(1);
    expect(voix.enCours).toBeUndefined();
    expect(voix.parler(replique)).toBe(false);
    expect(synthese.enonces).toHaveLength(1);

    voix.couper(false);
    expect(voix.parler(replique)).toBe(true);
    expect(synthese.enonces).toHaveLength(2);
  });

  it('reglages : son coupe ou volume nul bloque et fait taire', () => {
    const { synthese, voix } = hautParleur();
    voix.debloquer();
    const npc = camille();
    const replique = { npcId: npc.id, voix: npc.voix, texte: 'Bonjour', distance: 2 };
    voix.configurer({ audioActive: false, volumeBase: 0.56, reduireMouvement: false });
    expect(voix.parler(replique)).toBe(false);

    voix.configurer({ audioActive: true, volumeBase: 0.56, reduireMouvement: false });
    expect(voix.parler(replique)).toBe(true);
    voix.configurer({ audioActive: true, volumeBase: 0, reduireMouvement: false });
    expect(synthese.annulations).toBe(1);
    expect(voix.parler(replique)).toBe(false);
  });

  it('mouvement reduit : pas d interpellation spontanee, dialogue parle', () => {
    const { voix } = hautParleur();
    voix.configurer({ audioActive: true, volumeBase: 1, reduireMouvement: true });
    voix.debloquer();
    const npc = camille();
    expect(
      voix.parler({
        npcId: npc.id,
        voix: npc.voix,
        texte: npc.questionApproche,
        distance: 2,
        spontanee: true,
      }),
    ).toBe(false);
    expect(
      voix.parler({
        npcId: npc.id,
        voix: npc.voix,
        texte: npc.dialogue.ouverture,
        distance: 2,
      }),
    ).toBe(true);
  });

  it('changement de replique ou fermeture : la precedente est annulee', () => {
    const { synthese, voix, paroles } = hautParleur();
    voix.debloquer();
    const npc = camille();
    voix.parler({ npcId: npc.id, voix: npc.voix, texte: 'Ouverture', distance: 2 });
    const premier = synthese.enonces[0] as EnonceVoix;
    voix.parler({ npcId: npc.id, voix: npc.voix, texte: 'Reponse', distance: 2 });
    expect(synthese.annulations).toBe(1);
    expect(synthese.enonces).toHaveLength(2);
    // La fin perimee du premier enonce ne doit pas couper la parole.
    premier.onend?.();
    expect(voix.enCours?.npcId).toBe(npc.id);

    voix.taire();
    expect(synthese.annulations).toBe(2);
    expect(voix.enCours).toBeUndefined();
    expect(paroles[paroles.length - 1]).toBe(false);
    // Taire sans parole en cours ne fait rien.
    voix.taire();
    expect(synthese.annulations).toBe(2);
  });

  it('synthese absente ou texte vide : refus propre, sans erreur', () => {
    const voix = new VoixPersonnages({ synthese: undefined, creerEnonce });
    expect(voix.disponible).toBe(false);
    voix.debloquer();
    const npc = camille();
    expect(
      voix.parler({ npcId: npc.id, voix: npc.voix, texte: 'Bonjour', distance: 2 }),
    ).toBe(false);

    const { voix: avecSynthese } = hautParleur();
    avecSynthese.debloquer();
    expect(
      avecSynthese.parler({ npcId: npc.id, voix: npc.voix, texte: '   ', distance: 2 }),
    ).toBe(false);
  });
});
