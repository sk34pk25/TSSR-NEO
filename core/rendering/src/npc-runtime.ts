import { campusNavigation } from './campus.ts';
import { animationPour, npcs, type NpcSpec, type NpcTache } from './npc.ts';
import type { Vec3 } from './scene3d.ts';

/**
 * Vie des personnages.
 *
 * Un personnage ne saute plus d un point a un autre : il suit un chemin
 * calcule sur l espace marchable, a vitesse humaine, en tournant
 * progressivement vers la ou il va. Quand il arrive, il s arrete le temps
 * annonce par sa destination, puis repart.
 *
 * Sur place, il fait sa tache : l accueil salue et repond, les postes
 * tapent, le technicien branche puis verifie, la responsable supervise, le
 * formateur explique. Chaque tache est un cycle de phases (animation,
 * duree, leger ecart d orientation vers l ecran, la baie ou la salle) aux
 * durees variees de facon deterministe, pour que personne ne boucle en
 * metronome ni en choeur avec son voisin.
 *
 * Quand le joueur s approche, la personne se retourne vers lui, s arrete
 * si elle marchait, et l interpelle une fois ; quand il s eloigne, elle
 * reprend sa tache ou son trajet la ou elle l avait laisse.
 *
 * Toute la logique est deterministe et sans dependance au temps reel : elle
 * recoit une duree ecoulee, ce qui la rend verifiable image par image.
 */

export type EtatNpc = 'idle' | 'walking' | 'sitting' | 'interacting';

/** Vitesse de marche par defaut, en metres par seconde. Une promenade, pas une course. */
const VITESSE = 1.15;
/** Acceleration au depart et deceleration a l arrivee, en m/s2. */
const ACCELERATION = 1.7;
const DECELERATION = 2.4;
/** Vitesse de rotation maximale, en radians par seconde. */
const ROTATION = 2.6;
/**
 * Distance a laquelle un point de passage est considere atteint.
 *
 * Elle doit rester petite : le chemin lisse garantit que chaque segment est
 * degage, mais seulement d un point a l autre. Une tolerance large laissait le
 * marcheur couper les virages, quitter ce trace garanti, et venir buter dans un
 * bureau au premier changement de direction.
 */
const TOLERANCE = 0.06;
/** Distance a laquelle on se retourne vers le joueur qui approche. */
export const DISTANCE_APPROCHE = 3.2;
/**
 * Distance a laquelle on le laisse repartir a sa tache.
 *
 * Plus grande que la distance d approche : sans cet ecart, un joueur qui
 * oscille autour du seuil faisait pivoter la personne a chaque image.
 */
const DISTANCE_REPRISE = 3.9;
/** Duree d affichage de la question d approche, en secondes. */
const DUREE_QUESTION = 6;
/** Delai minimal entre deux interpellations de la meme personne. */
const DELAI_QUESTION = 45;
/*
 * Une personne assise se retourne entierement vers le joueur : le pivot
 * limite a 0,72 rad laissait Camille et Thomas de trois quarts dos quand
 * on arrivait derriere eux (retour Patrik). Le siege pivote avec elle.
 */

export interface PresenceNpc {
  id: string;
  nom: string;
  position: Vec3;
  orientation: number;
  etat: EtatNpc;
  /**
   * Ce que la personne fait maintenant. C est le point de branchement des
   * gestes fins cote rendu (mains sur le clavier pour `taper`, bras vers
   * la baie pour `brancher`...) : le runtime dit l intention, le rendu
   * decide du geste.
   */
  tache: NpcTache;
  /** Nom de l animation a jouer, deduit de la tache et de son cycle. */
  animation: string;
  /** Vitesse instantanee en m/s : cadence de pas et fondus cote rendu. */
  vitesse: number;
  /** Le joueur est assez pres pour que la personne se soit retournee. */
  approche: boolean;
  /**
   * Question lancee a l approche, seulement pendant sa fenetre
   * d affichage et une fois par approche. Undefined le reste du temps.
   */
  questionApproche: string | undefined;
  /** Siege occupe a deplacer avec la personne, si elle en a un. */
  siege: { id: string; position: Vec3; orientation: number } | undefined;
  /** Destination courante, pour l affichage en mode developpeur. */
  destination: string | undefined;
}

/** Une phase du cycle d une tache : un clip, une duree, un regard. */
interface Phase {
  animation: string;
  /** Duree de base en secondes, variee de facon deterministe a chaque tour. */
  duree: number;
  /** Ecart d orientation par rapport a l axe de la tache (ecran, baie, salle). */
  regard?: number;
}

/*
 * Les cycles par tache. Les clips disponibles sont Idle, Sit, Talk, Walk et
 * Wave : on compose avec, en alternant geste et repos pour qu une tache se
 * lise comme un travail et pas comme une boucle d emote. `taper` reste
 * assis : le geste des mains sur le clavier se branchera cote rendu sur la
 * tache exposee, le cycle ne fait varier que le regard entre l ecran et le
 * cote.
 */
const CYCLES: Record<NpcTache, readonly Phase[]> = {
  accueillir: [
    { animation: 'wave', duree: 2.4 },
    { animation: 'idle', duree: 6 },
    { animation: 'talk', duree: 4.5, regard: 0.35 },
    { animation: 'idle', duree: 8, regard: -0.3 },
  ],
  taper: [
    { animation: 'sit', duree: 9 },
    { animation: 'sit', duree: 5, regard: 0.14 },
    { animation: 'sit', duree: 11 },
    { animation: 'sit', duree: 4, regard: -0.12 },
  ],
  brancher: [
    { animation: 'idle', duree: 6 },
    { animation: 'idle', duree: 4, regard: 0.28 },
    { animation: 'talk', duree: 2.6, regard: -0.2 },
    { animation: 'idle', duree: 5 },
  ],
  'verifier-baie': [
    { animation: 'idle', duree: 5, regard: 0.3 },
    { animation: 'talk', duree: 3.5 },
    { animation: 'idle', duree: 6, regard: -0.3 },
    { animation: 'idle', duree: 4 },
  ],
  superviser: [
    { animation: 'idle', duree: 6 },
    { animation: 'talk', duree: 4, regard: 0.32 },
    { animation: 'idle', duree: 5, regard: -0.32 },
    { animation: 'idle', duree: 7 },
  ],
  former: [
    { animation: 'talk', duree: 6 },
    { animation: 'idle', duree: 3.5, regard: 0.4 },
    { animation: 'talk', duree: 5, regard: -0.35 },
    { animation: 'idle', duree: 5 },
  ],
  discuter: [
    { animation: 'talk', duree: 4 },
    { animation: 'idle', duree: 3 },
  ],
  pause: [
    { animation: 'idle', duree: 7 },
    { animation: 'talk', duree: 3, regard: 0.3 },
    { animation: 'idle', duree: 6, regard: -0.25 },
  ],
  'se-deplacer': [{ animation: 'walk', duree: 1 }],
};

interface Interne {
  spec: NpcSpec;
  position: Vec3;
  orientation: number;
  orientationVoulue: number;
  etat: EtatNpc;
  /** Index de l etape courante dans l itineraire. */
  etape: number;
  chemin: Vec3[];
  indexChemin: number;
  attente: number;
  /** Dernier endroit sur connu, pour rattraper une navigation qui echoue. */
  dernierPointSur: Vec3;
  /** Conversation en cours : le personnage ne repart pas, meme sans itineraire. */
  engage: boolean;
  /** Echecs consecutifs de deplacement, avant de renoncer a la destination. */
  blocages: number;
  /** Tache sur place (hors marche, approche et micro-pause). */
  tache: NpcTache;
  /** Axe de la tache : face au poste, a la baie, a l ecran, a la salle. */
  orientationTache: number;
  /** Phase courante du cycle de la tache, et temps restant dedans. */
  phase: number;
  phaseRestante: number;
  /** Tours de cycle ecoules : graine des durees variees. */
  tours: number;
  /** Animation a jouer maintenant. */
  animation: string;
  /** Vitesse instantanee, en m/s. */
  vitesse: number;
  /** Le joueur est dans le rayon d approche. */
  approche: boolean;
  /** Temps d affichage restant de la question d approche. */
  questionRestante: number;
  /** Temps restant avant de pouvoir interpeller a nouveau. */
  delaiQuestion: number;
  /** Micro-arret en cours de ronde, en secondes restantes. */
  microPause: number;
  /** Distance parcourue depuis le dernier micro-arret. */
  depuisPause: number;
  /** Graine deterministe propre a la personne (durees, micro-arrets). */
  graine: number;
  /**
   * Posture reelle maintenant. Distincte de l activite du poste : Thomas
   * est assis a son bureau mais debout a l espace detente, et c est la
   * posture du moment qui decide si l on pivote sur sa chaise ou si l on
   * se retourne entierement vers le joueur.
   */
  postureAssise: boolean;
  /** Recul courant du siege, en metres derriere sa position de repos. */
  siegeRecul: number;
  siegeOrientation: number;
}

function distancePlane(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[2] - a[2]);
}

/** Ecart signe entre deux angles, par le plus court chemin. */
function ecartAngle(courant: number, voulu: number): number {
  let ecart = ((voulu - courant + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (ecart < -Math.PI) ecart += Math.PI * 2;
  return ecart;
}

/**
 * Rapproche un angle d un autre par le plus court chemin, en ralentissant
 * a l arrivee : un demi-tour a vitesse constante puis un arret sec se lit
 * comme un robot ; l approche douce se lit comme quelqu un qui se retourne.
 */
function tournerVers(courant: number, voulu: number, delta: number): number {
  const ecart = ecartAngle(courant, voulu);
  const douceur = Math.min(1, Math.max(0.3, Math.abs(ecart) * 1.6));
  const pas = ROTATION * douceur * delta;
  if (Math.abs(ecart) <= pas) return voulu;
  return courant + Math.sign(ecart) * pas;
}

/** Graine stable derivee de l identifiant : meme personne, memes variations. */
function graineDe(id: string): number {
  let graine = 0;
  for (let index = 0; index < id.length; index += 1) {
    graine = (graine * 31 + id.charCodeAt(index)) % 9973;
  }
  return graine;
}

/**
 * Duree reelle d une phase : la base, modulee entre 75 % et 130 % selon la
 * personne et le tour de cycle. Deterministe, donc verifiable, mais jamais
 * deux fois le meme rythme.
 */
function dureePhase(gens: Interne, phase: Phase): number {
  const variation = ((gens.graine + gens.tours * 37 + gens.phase * 11) % 56) / 100;
  return phase.duree * (0.75 + variation);
}

/** Repart au debut du cycle d une tache, axe compris. */
function commencerTache(gens: Interne, tache: NpcTache, orientation: number): void {
  gens.tache = tache;
  gens.orientationTache = orientation;
  gens.phase = 0;
  gens.tours += 1;
  const phase = CYCLES[tache][0] as Phase;
  gens.phaseRestante = dureePhase(gens, phase);
  gens.animation = phase.animation;
  gens.orientationVoulue = orientation + (phase.regard ?? 0);
}

export class NpcRuntime {
  private readonly gens: Interne[];

  constructor(liste: readonly NpcSpec[] = npcs()) {
    const navigation = campusNavigation();
    this.gens = liste.map((spec, rang) => {
      // Une personne assise occupe une chaise, qui est un obstacle : la
      // ramener sur le sol marchable la sortirait de son bureau.
      const sur =
        spec.activite === 'assis'
          ? spec.position
          : (navigation.pointSur(spec.position) ?? spec.position);
      const premiere = spec.itineraire?.[0];
      const gens: Interne = {
        spec,
        position: sur,
        orientation: spec.orientation,
        orientationVoulue: spec.orientation,
        etat: spec.activite === 'assis' ? 'sitting' : 'idle',
        etape: 0,
        chemin: [],
        indexChemin: 0,
        /*
         * La premiere etape de l itineraire est le lieu ou la personne se
         * tient au depart : sa pause s applique donc des le montage, avec un
         * decalage qui evite que tout le monde parte ensemble. Sans elle,
         * Thomas quittait son poste apres cinq secondes alors que son
         * itineraire l y gardait assis quarante secondes, et il traversait
         * l allee d entree des Bureaux en sens inverse du visiteur, masquant
         * l invite de son poste (runs CI n°67 a 69).
         */
        attente: (premiere?.pause ?? 0) + 2 + rang * 1.7,
        dernierPointSur: sur,
        blocages: 0,
        engage: false,
        tache: premiere?.tache ?? spec.tache,
        orientationTache: premiere?.orientation ?? spec.orientation,
        phase: 0,
        phaseRestante: 0,
        tours: 0,
        animation: 'idle',
        vitesse: 0,
        approche: false,
        questionRestante: 0,
        delaiQuestion: 0,
        microPause: 0,
        depuisPause: 0,
        graine: graineDe(spec.id),
        postureAssise: spec.activite === 'assis',
        siegeRecul: 0,
        siegeOrientation: spec.siege?.orientation ?? 0,
      };
      commencerTache(gens, gens.tache, gens.orientationTache);
      /*
       * On entre dans le cycle en cours de route, a un endroit different
       * pour chacun : au montage, personne ne doit saluer, parler ou
       * regarder de cote en choeur.
       */
      const cycle = CYCLES[gens.tache];
      gens.phase = rang % cycle.length;
      const phase = cycle[gens.phase] as Phase;
      gens.animation = phase.animation;
      gens.phaseRestante = dureePhase(gens, phase) * (0.4 + (rang % 5) * 0.15);
      gens.orientationVoulue = gens.orientationTache + (phase.regard ?? 0);
      gens.orientation = gens.orientationVoulue;
      return gens;
    });
  }

  /**
   * Avance la vie du campus d une duree donnee, en secondes.
   *
   * `joueur` est la position courante du joueur quand elle a un sens
   * (vue sur place) ; sans elle, personne ne se retourne ni n interpelle.
   */
  avancer(secondes: number, joueur?: Vec3): void {
    const navigation = campusNavigation();
    const delta = Math.min(0.25, Math.max(0, secondes));

    for (const gens of this.gens) {
      const etapes = gens.spec.itineraire ?? [];
      gens.delaiQuestion = Math.max(0, gens.delaiQuestion - delta);
      gens.questionRestante = Math.max(0, gens.questionRestante - delta);
      this.surveillerApproche(gens, joueur);
      gens.orientation = tournerVers(gens.orientation, gens.orientationVoulue, delta);
      this.avancerSiege(gens, delta);

      // En conversation, on reste : avant, `engager` etait ecrase a chaque
      // image pour les personnages sans itineraire, et un assis se relevait.
      if (gens.engage) {
        gens.etat = 'interacting';
        gens.vitesse = 0;
        gens.animation = gens.postureAssise ? 'sit' : 'talk';
        continue;
      }

      // Le joueur est la : on lui fait face et on l ecoute, tache en suspens.
      if (gens.approche) {
        this.resterFaceAuJoueur(gens, delta);
        continue;
      }

      // Un personnage sans itineraire reste a son poste, a sa tache.
      if (etapes.length < 2) {
        gens.etat = gens.spec.activite === 'assis' ? 'sitting' : 'idle';
        this.avancerCycle(gens, delta);
        continue;
      }

      if (gens.attente > 0) {
        gens.attente -= delta;
        this.avancerCycle(gens, delta);
        continue;
      }

      // Micro-arret en cours de ronde : on regarde autour, puis on repart.
      if (gens.microPause > 0) {
        gens.microPause -= delta;
        gens.vitesse = 0;
        gens.etat = 'idle';
        gens.animation = 'idle';
        if (gens.microPause <= 0) gens.depuisPause = 0;
        continue;
      }

      if (gens.chemin.length === 0) {
        const suivante = etapes[(gens.etape + 1) % etapes.length];
        if (!suivante) continue;
        const trace = navigation.chemin(gens.position, suivante.point);
        if (!trace || trace.length === 0) {
          /*
           * Navigation impossible : plutot que d avancer en ligne droite a
           * travers le decor, on revient au dernier endroit sur et on attend.
           * C est la regle qui empeche un personnage de finir dans un mur.
           */
          gens.position = gens.dernierPointSur;
          gens.attente = 4;
          gens.vitesse = 0;
          continue;
        }
        /*
         * Arrivee sur la destination exacte, pas sur le centre de cellule le
         * plus proche : le dernier point du trace est remplace par la cible
         * quand elle est marchable, ou quand c est un siege (assis).
         */
        if (suivante.activite === 'assis' || navigation.estMarchable(suivante.point)) {
          trace[trace.length - 1] = suivante.point;
        }
        gens.chemin = trace;
        gens.indexChemin = 0;
        gens.postureAssise = false;
        gens.etat = 'walking';
        gens.animation = 'walk';
        gens.etape = (gens.etape + 1) % etapes.length;
        continue;
      }

      this.marcher(gens, delta);
    }
  }

  /** Etat courant de chaque personne, pour l affichage. */
  presences(): PresenceNpc[] {
    return this.gens.map((gens) => ({
      id: gens.spec.id,
      nom: gens.spec.nom,
      position: gens.position,
      orientation: gens.orientation,
      etat: gens.etat,
      tache:
        gens.engage || gens.approche
          ? 'discuter'
          : gens.microPause > 0
            ? 'pause'
            : gens.chemin.length > 0
              ? 'se-deplacer'
              : gens.tache,
      animation: gens.animation,
      vitesse: gens.vitesse,
      approche: gens.approche,
      questionApproche:
        gens.approche && gens.questionRestante > 0
          ? gens.spec.questionApproche
          : undefined,
      destination: gens.spec.itineraire?.[gens.etape]?.nom,
      siege: this.siegeDe(gens),
    }));
  }

  /** Marque une personne comme occupee par une conversation. */
  engager(id: string, engage: boolean): void {
    const gens = this.gens.find((entree) => entree.spec.id === id);
    if (!gens) return;
    gens.engage = engage;
    if (engage) {
      gens.etat = 'interacting';
      gens.chemin = [];
      gens.vitesse = 0;
      // La question d approche a fait son office : le dialogue prend le relais.
      gens.questionRestante = 0;
      // On ne s en va pas au milieu d une phrase.
      gens.attente = Math.max(gens.attente, 6);
    } else if (gens.etat === 'interacting') {
      // On reprend la posture du moment : un assis reste assis.
      gens.etat = gens.postureAssise ? 'sitting' : 'idle';
      commencerTache(gens, gens.tache, gens.orientationTache);
    }
  }

  /**
   * Detecte l arrivee et le depart du joueur, et prepare le retournement.
   *
   * L interpellation n a lieu qu a l entree dans le rayon, et seulement si
   * le delai depuis la precedente est ecoule : traverser dix fois la piece
   * ne doit pas valoir dix salutations.
   */
  private surveillerApproche(gens: Interne, joueur: Vec3 | undefined): void {
    if (joueur === undefined) {
      if (gens.approche) this.reprendre(gens);
      gens.approche = false;
      gens.questionRestante = 0;
      return;
    }
    const distance = distancePlane(gens.position, joueur);
    if (!gens.approche && distance <= DISTANCE_APPROCHE) {
      gens.approche = true;
      if (gens.delaiQuestion <= 0 && !gens.engage) {
        gens.questionRestante = DUREE_QUESTION;
        gens.delaiQuestion = DELAI_QUESTION;
      }
    } else if (gens.approche && distance > DISTANCE_REPRISE) {
      gens.approche = false;
      gens.questionRestante = 0;
      this.reprendre(gens);
    }
    if (gens.approche || gens.engage) {
      const versJoueur = Math.atan2(
        joueur[0] - gens.position[0],
        joueur[2] - gens.position[2],
      );
      gens.orientationVoulue = versJoueur;
    }
  }

  /**
   * Siege qui suit la personne.
   *
   * Assise, elle pivote avec sa chaise : orientation du siege a 100 % de
   * la sienne et aucun recul. Le pivot a 85 % avec recul de 6 cm
   * desalignait l assise du dossier, et la personne paraissait encastree
   * de travers dans sa chaise (refonte v4, lot C). Quand elle se leve,
   * recul de 38 cm et pivot, siege laisse recule pendant son absence.
   *
   * Au retour, le siege est recale sur sa position de repos pendant
   * l approche finale (dernier metre et demi), avant l assise : il ne
   * doit plus glisser sous la personne une fois assise.
   */
  private avancerSiege(gens: Interne, delta: number): void {
    const siege = gens.spec.siege;
    if (siege === undefined) return;
    const ecart = ecartAngle(siege.orientation, gens.orientation);
    const destination = gens.spec.itineraire?.[gens.etape];
    const pointFinal = gens.chemin[gens.chemin.length - 1];
    const retourAuSiege =
      !gens.postureAssise &&
      destination?.activite === 'assis' &&
      pointFinal !== undefined &&
      distancePlane(gens.position, pointFinal) < 1.5;
    const cibleRecul = gens.postureAssise || retourAuSiege ? 0 : 0.38;
    const cibleOrientation = gens.postureAssise
      ? siege.orientation + ecart
      : retourAuSiege
        ? siege.orientation
        : siege.orientation + 0.5;
    const pas = 0.9 * delta;
    gens.siegeRecul += Math.max(-pas, Math.min(pas, cibleRecul - gens.siegeRecul));
    gens.siegeOrientation = tournerVers(gens.siegeOrientation, cibleOrientation, delta);
  }

  private siegeDe(
    gens: Interne,
  ): { id: string; position: Vec3; orientation: number } | undefined {
    const siege = gens.spec.siege;
    if (siege === undefined) return undefined;
    const avantX = Math.sin(siege.orientation);
    const avantZ = Math.cos(siege.orientation);
    return {
      id: siege.id,
      position: [
        siege.position[0] - avantX * gens.siegeRecul,
        siege.position[1],
        siege.position[2] - avantZ * gens.siegeRecul,
      ],
      orientation: gens.siegeOrientation,
    };
  }

  /** La personne est-elle assise maintenant (pas seulement a son poste) ? */
  private assis(gens: Interne): boolean {
    return gens.postureAssise;
  }

  /**
   * Face au joueur : on s arrete en douceur si l on marchait, on parle, et
   * l accueil salue de la main le temps de sa question. Une personne assise
   * pivote sur sa chaise sans se lever.
   */
  private resterFaceAuJoueur(gens: Interne, delta: number): void {
    if (this.assis(gens)) {
      gens.etat = 'sitting';
      gens.animation = 'sit';
      gens.vitesse = 0;
      return;
    }
    gens.etat = 'idle';
    gens.animation =
      gens.tache === 'accueillir' && gens.questionRestante > DUREE_QUESTION - 2.2
        ? 'wave'
        : 'talk';
    // Glissement d arret : quelques dizaines de centimetres en decelerant,
    // plutot qu un gel net en pleine foulee.
    if (gens.chemin.length > 0 && gens.vitesse > 0.05) {
      const cible = gens.chemin[gens.indexChemin];
      if (cible) {
        const reste = distancePlane(gens.position, cible);
        const avance = Math.min(gens.vitesse * delta, reste);
        if (reste > 0) {
          gens.position = [
            gens.position[0] + ((cible[0] - gens.position[0]) / reste) * avance,
            gens.position[1],
            gens.position[2] + ((cible[2] - gens.position[2]) / reste) * avance,
          ];
        }
      }
      gens.vitesse = Math.max(0, gens.vitesse - DECELERATION * delta);
    } else {
      gens.vitesse = 0;
    }
  }

  /** Le joueur s est eloigne : retour a l axe de la tache ou au trajet. */
  private reprendre(gens: Interne): void {
    if (gens.chemin.length > 0) {
      const cible = gens.chemin[gens.indexChemin];
      if (cible) {
        gens.orientationVoulue = Math.atan2(
          cible[0] - gens.position[0],
          cible[2] - gens.position[2],
        );
      }
      gens.etat = 'walking';
      gens.animation = 'walk';
    } else {
      const phase = CYCLES[gens.tache][gens.phase] as Phase;
      gens.orientationVoulue = gens.orientationTache + (phase.regard ?? 0);
      gens.animation = phase.animation;
      gens.etat = this.assis(gens) ? 'sitting' : 'idle';
    }
  }

  /** Fait tourner le cycle de la tache en cours. */
  private avancerCycle(gens: Interne, delta: number): void {
    gens.vitesse = 0;
    gens.phaseRestante -= delta;
    if (gens.phaseRestante > 0) return;
    const cycle = CYCLES[gens.tache];
    gens.phase += 1;
    if (gens.phase >= cycle.length) {
      gens.phase = 0;
      gens.tours += 1;
    }
    const phase = cycle[gens.phase] as Phase;
    gens.phaseRestante = dureePhase(gens, phase);
    gens.animation = phase.animation;
    gens.orientationVoulue = gens.orientationTache + (phase.regard ?? 0);
  }

  /** Un pas de marche le long du chemin, avec elan, freinage et micro-arrets. */
  private marcher(gens: Interne, delta: number): void {
    const navigation = campusNavigation();
    const cible = gens.chemin[gens.indexChemin];
    if (!cible) {
      gens.chemin = [];
      return;
    }

    const reste = distancePlane(gens.position, cible);
    if (reste <= TOLERANCE) {
      // On se recale exactement sur le point : sans cela, l ecart residuel
      // s accumule d un segment a l autre et finit par sortir du couloir sur.
      gens.position = [cible[0], gens.position[1], cible[2]];
      gens.indexChemin += 1;
      if (gens.indexChemin >= gens.chemin.length) {
        const arrivee = gens.spec.itineraire?.[gens.etape];
        gens.chemin = [];
        gens.attente = arrivee?.pause ?? 6;
        if (arrivee?.activite === 'assis' && gens.spec.siege !== undefined) {
          /*
           * Siege recale exactement avant l assise : l approche finale
           * l a deja ramene (voir avancerSiege), ce recalage garantit
           * qu il ne reste ni recul ni pivot residuel sous la personne
           * au moment ou elle s assoit.
           */
          gens.siegeRecul = 0;
          gens.siegeOrientation = gens.spec.siege.orientation;
        }
        gens.postureAssise = arrivee?.activite === 'assis';
        gens.etat = gens.postureAssise ? 'sitting' : 'idle';
        gens.vitesse = 0;
        gens.depuisPause = 0;
        commencerTache(
          gens,
          arrivee?.tache ?? gens.spec.tache,
          arrivee?.orientation ?? gens.orientationVoulue,
        );
        gens.dernierPointSur = gens.position;
      }
      return;
    }

    /*
     * Vitesse visee : le rythme propre de la personne, borne par le freinage
     * qu il reste a faire avant la destination et par le prochain virage.
     * On ne demarre plus a pleine vitesse et on ne s arrete plus net.
     */
    const vitesseMax = gens.spec.vitesseMarche ?? VITESSE;
    let resteTotal = reste;
    for (let index = gens.indexChemin + 1; index < gens.chemin.length; index += 1) {
      const a = gens.chemin[index - 1] as Vec3;
      const b = gens.chemin[index] as Vec3;
      resteTotal += distancePlane(a, b);
    }
    let visee = Math.min(vitesseMax, Math.sqrt(2 * DECELERATION * resteTotal));
    const suivante = gens.chemin[gens.indexChemin + 1];
    if (suivante && reste < 0.9) {
      const cap = Math.atan2(cible[0] - gens.position[0], cible[2] - gens.position[2]);
      const capSuivant = Math.atan2(suivante[0] - cible[0], suivante[2] - cible[2]);
      if (Math.abs(ecartAngle(cap, capSuivant)) > 0.9) {
        visee = Math.min(visee, 0.55);
      }
    }
    // Un minimum pour ne jamais ramper sans atteindre le point.
    visee = Math.max(visee, 0.22);
    gens.vitesse =
      gens.vitesse < visee
        ? Math.min(visee, gens.vitesse + ACCELERATION * delta)
        : Math.max(visee, gens.vitesse - DECELERATION * delta);

    const avance = Math.min(gens.vitesse * delta, reste);
    const nouvelle: Vec3 = [
      gens.position[0] + ((cible[0] - gens.position[0]) / reste) * avance,
      gens.position[1],
      gens.position[2] + ((cible[2] - gens.position[2]) / reste) * avance,
    ];

    /*
     * Verification a chaque pas : aucun deplacement ne quitte le marchable.
     *
     * En cas de refus, on ne renvoie pas la personne en arriere : la ramener
     * a son dernier point sur produisait un recul visible, et elle repartait
     * aussitot pour rebuter au meme endroit. On recalcule simplement un
     * chemin depuis la ou elle se trouve, qui est un endroit valide.
     */
    /*
     * On accepte aussi un pas dont le point de depart n est pas praticable :
     * c est le cas de quelqu un qui se leve de sa chaise. Le refuser aurait
     * oblige a le replacer d un bond sur le sol, ce qui se voit.
     */
    /*
     * Approche finale d un siege : le poste est dans le volume de
     * collision du bureau, le dernier metre n est donc pas « marchable ».
     * Le refuser empechait Thomas de jamais se rasseoir : il restait
     * debout a cote de son bureau puis repartait (constate en v3).
     */
    const destination = gens.spec.itineraire?.[gens.etape];
    const pointFinal = gens.chemin[gens.chemin.length - 1];
    const approcheSiege =
      destination?.activite === 'assis' &&
      pointFinal !== undefined &&
      distancePlane(gens.position, pointFinal) < 1.3;
    if (
      navigation.estMarchable(nouvelle) ||
      !navigation.estMarchable(gens.position) ||
      approcheSiege
    ) {
      gens.position = nouvelle;
      if (navigation.estMarchable(nouvelle)) gens.dernierPointSur = nouvelle;
      gens.blocages = 0;
      gens.depuisPause += avance;
    } else {
      gens.chemin = [];
      gens.vitesse = 0;
      gens.blocages += 1;
      if (gens.blocages >= 3) {
        // Trois echecs de suite : la destination est hors d atteinte, on
        // repose la personne a son dernier endroit sur et on passe a la suite.
        gens.position = gens.dernierPointSur;
        gens.blocages = 0;
        gens.attente = 3;
        gens.etat = 'idle';
        gens.animation = 'idle';
      }
      return;
    }

    gens.orientationVoulue = Math.atan2(
      cible[0] - gens.position[0],
      cible[2] - gens.position[2],
    );
    gens.etat = 'walking';
    gens.animation = 'walk';

    /*
     * Micro-arret : sur un long trajet, on s arrete une seconde ou deux,
     * le temps de regarder autour, plutot que de filer d une traite comme
     * un automate. Jamais pres de l arrivee, jamais deux fois au meme
     * endroit d un tour a l autre.
     */
    const seuilPause = 13 + (gens.graine % 7);
    if (gens.depuisPause > seuilPause && resteTotal > 5) {
      gens.microPause = 1.2 + (gens.graine % 5) * 0.25;
      gens.orientationVoulue += gens.graine % 2 === 0 ? 0.55 : -0.55;
    }
  }
}

/** Animation correspondant a l etat courant, hors cycle de tache. */
export function animationDeLEtat(etat: EtatNpc, spec: NpcSpec): string {
  if (etat === 'walking') return 'walk';
  if (etat === 'sitting') return 'sit';
  if (etat === 'interacting') {
    // On discute assis quand on est assis : passer au clip de discussion
    // debout relevait la personne de sa chaise au milieu de la phrase.
    return spec.activite === 'assis' ? 'sit' : 'talk';
  }
  return animationPour(spec.activite === 'ronde' ? 'debout' : spec.activite);
}
