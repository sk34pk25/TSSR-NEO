import {
  resolveCollisions,
  type CameraMode,
  type CameraState,
  type Collider,
  type Vec3,
} from './scene3d.ts';

/**
 * Controleur de camera du campus.
 *
 * Quatre modes, une seule position de joueur : changer de mode ne teleporte
 * jamais l apprenant, il change seulement le point de vue sur le meme endroit.
 * C est ce qui evite les transitions desorientantes.
 */

export interface ControllerInput {
  forward: number;
  strafe: number;
  /**
   * Rotation demandee. Deux natures cohabitent, et il faut les distinguer :
   * une intention continue au clavier, exprimee entre -1 et 1 et rapportee au
   * temps ecoule, et un deplacement de souris deja exprime en radians.
   */
  turn: number;
  look: number;
  /** Rotation instantanee en radians, appliquee telle quelle. */
  yaw: number;
  pitch: number;
  run: boolean;
  /** Saut demande (Espace / bouton manette), seulement au sol. */
  jump?: boolean;
  /** Accroupi maintenu : hauteur d oeil reduite, deplacement ralenti. */
  crouch?: boolean;
}

export const NEUTRAL_INPUT: ControllerInput = {
  forward: 0,
  strafe: 0,
  turn: 0,
  look: 0,
  yaw: 0,
  pitch: 0,
  run: false,
  jump: false,
  crouch: false,
};

const EYE_HEIGHT = 1.62;
const WALK_SPEED = 3.2;
const RUN_SPEED = 5.4;
const PITCH_LIMIT = Math.PI / 2 - 0.08;
/** Vitesse de rotation au clavier, en radians par seconde. */
const TURN_SPEED = 2.2;
const LOOK_SPEED = 1.5;
/*
 * Temps de mise en vitesse et d arret, en secondes.
 *
 * La vitesse passait de zero au maximum en une seule image, ce qui est
 * exactement l origine de la sensation de camera robotique. Ces constantes
 * restent courtes : il s agit d amortir un demarrage, pas de patiner.
 */
const ACCELERATION = 12;
const FREINAGE = 16;

const FOV: Record<CameraMode, number> = {
  'first-person': 72,
  'third-person': 62,
  // Champ large : on inspecte une piece entiere, pas un objet isole.
  inspection: 66,
  tactical: 55,
};

/** Rapproche une vitesse de sa consigne, plus vite a l arret qu au demarrage. */
function approcher(courante: number, voulue: number, delta: number): number {
  const taux = Math.abs(voulue) > Math.abs(courante) ? ACCELERATION : FREINAGE;
  const ecart = voulue - courante;
  const pas = taux * delta;
  if (Math.abs(ecart) <= pas) return voulue;
  return courante + Math.sign(ecart) * pas;
}

export class CampusCameraController {
  private position: Vec3;
  private yaw = 0;
  private pitch = -0.05;
  /** Vitesse courante, lissee : c est elle qui donne du poids au deplacement. */
  private vitesse: { avant: number; cote: number } = { avant: 0, cote: 0 };
  /** Hauteur au-dessus du sol (saut) et vitesse verticale. */
  private hauteurSaut = 0;
  private vitesseVerticale = 0;
  /** Facteur d accroupissement lisse, 0 debout, 1 accroupi. */
  private accroupissement = 0;
  // Le campus s ouvre a hauteur d homme : un plan ne fait pas un lieu.
  private mode: CameraMode = 'first-person';
  private colliders: readonly Collider[] = [];
  /** Cible d inspection : mise a jour uniquement en mode inspection. */
  private inspectTarget: { position: Vec3; target: Vec3 } | undefined;
  /**
   * Centre et hauteur du plan d ensemble. Le plan etait centre sur le joueur :
   * depuis l ouest, la moitie de l ecran etait de la pelouse et l est du
   * batiment n etait jamais visible (audit 2026-12-13, G6).
   */
  private planCentre: Vec3 = [0, 0, 0];
  private planHauteur = 34;

  constructor(spawn: Vec3, spawnYaw = 0) {
    this.position = spawn;
    this.yaw = spawnYaw;
  }

  setColliders(colliders: readonly Collider[]): void {
    this.colliders = colliders;
  }

  /** Cadrage du plan d ensemble : centre du batiment et hauteur de camera. */
  setPlan(centre: Vec3, hauteur: number): void {
    this.planCentre = centre;
    this.planHauteur = hauteur;
  }

  getMode(): CameraMode {
    return this.mode;
  }

  getPosition(): Vec3 {
    return this.position;
  }

  getYaw(): number {
    return this.yaw;
  }

  /** Change de point de vue sans deplacer le joueur. */
  setMode(mode: CameraMode): void {
    this.mode = mode;
    if (mode !== 'inspection') this.inspectTarget = undefined;
  }

  /** Cadre un element precis ; la camera y va en transition douce. */
  inspect(viewpoint: { position: Vec3; target: Vec3 }): void {
    this.mode = 'inspection';
    this.inspectTarget = viewpoint;
  }

  teleport(position: Vec3, yaw = this.yaw): void {
    this.position = position;
    this.yaw = yaw;
    // On arrive le regard a l horizontale : garder le pitch precedent faisait
    // arriver en regardant le sol dans la zone suivante.
    this.pitch = -0.05;
    this.vitesse = { avant: 0, cote: 0 };
  }

  /** Applique une image d entree et renvoie l etat de camera correspondant. */
  update(input: ControllerInput, deltaMs: number): CameraState {
    /*
     * Temps reel, en sous-pas : plafonner le delta a 100 ms faisait avancer
     * une machine a 2 images/s (rendu logiciel d integration) a un cinquieme
     * de la vitesse reelle, pendant que les personnages, eux, avancaient en
     * temps reel. Les appuis courts ne menaient nulle part et l invite
     * d interaction n apparaissait jamais (run CI n°67). On decoupe donc le
     * temps ecoule (plafonne a 160 ms : au-dela, un appui court depasserait
     * sa cible a chaque image) en sous-pas de
     * 50 ms au plus : collision balayee a chaque sous-pas, aucun mur
     * traverse, et meme distance parcourue quelle que soit la cadence.
     * La rotation souris, deja en radians, ne s applique qu une fois.
     */
    const total = Math.min(160, Math.max(0, deltaMs));
    const sousPas = Math.max(1, Math.ceil(total / 50));
    for (let i = 0; i < sousPas; i += 1) {
      this.pas(
        i === 0 ? input : { ...input, yaw: 0, pitch: 0 },
        total / sousPas / 1000,
      );
    }
    return this.toCameraState();
  }

  private pas(input: ControllerInput, delta: number): void {
    const libre = this.mode !== 'inspection' && this.mode !== 'tactical';

    if (libre) {
      /*
       * La souris fournit deja des radians ; le clavier fournit une intention,
       * qu il faut rapporter au temps ecoule. Sans cela la vitesse de rotation
       * dependait de la cadence d affichage de la machine.
       */
      this.yaw += input.yaw + input.turn * TURN_SPEED * delta;
      this.pitch = Math.max(
        -PITCH_LIMIT,
        Math.min(PITCH_LIMIT, this.pitch + input.pitch + input.look * LOOK_SPEED * delta),
      );
    }

    // Mise en vitesse progressive, puis freinage : le deplacement a du poids.
    // Saut et accroupi : gravite simple, oeil qui descend en douceur.
    if (libre && input.jump && this.hauteurSaut <= 0) this.vitesseVerticale = 3.4;
    if (this.vitesseVerticale !== 0 || this.hauteurSaut > 0) {
      this.hauteurSaut += this.vitesseVerticale * delta;
      this.vitesseVerticale -= 9.8 * delta;
      if (this.hauteurSaut <= 0) {
        this.hauteurSaut = 0;
        this.vitesseVerticale = 0;
      }
    }
    const cibleAccroupi = libre && input.crouch && this.hauteurSaut === 0 ? 1 : 0;
    this.accroupissement +=
      Math.sign(cibleAccroupi - this.accroupissement) *
      Math.min(Math.abs(cibleAccroupi - this.accroupissement), delta * 6);
    const plafond =
      (input.run ? RUN_SPEED : WALK_SPEED) * (1 - this.accroupissement * 0.45);
    const vouluAvant = libre ? input.forward * plafond : 0;
    const vouluCote = libre ? input.strafe * plafond : 0;
    this.vitesse = {
      avant: approcher(this.vitesse.avant, vouluAvant, delta),
      cote: approcher(this.vitesse.cote, vouluCote, delta),
    };

    const bouge = Math.abs(this.vitesse.avant) > 0.01 || Math.abs(this.vitesse.cote) > 0.01;
    if (bouge) {
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      const wanted: Vec3 = [
        this.position[0] + (this.vitesse.avant * sin + this.vitesse.cote * cos) * delta,
        this.position[1],
        this.position[2] + (this.vitesse.avant * cos - this.vitesse.cote * sin) * delta,
      ];
      this.position = resolveCollisions(this.position, wanted, this.colliders);
    }

    if (libre) {
      this.position = [
        this.position[0],
        EYE_HEIGHT - this.accroupissement * 0.55 + this.hauteurSaut,
        this.position[2],
      ];
    }

    /*
     * Se deplacer volontairement quitte le cadrage d inspection et rend la
     * main a hauteur d homme. La version precedente basculait en troisieme
     * personne : le point de vue changeait sans qu on l ait demande.
     */
    if ((input.forward !== 0 || input.strafe !== 0) && this.mode === 'inspection') {
      this.mode = 'first-person';
      this.inspectTarget = undefined;
    }

  }

  /** Position et orientation courantes, pour les restituer plus tard. */
  snapshot(): { position: Vec3; yaw: number; pitch: number; mode: CameraMode } {
    return { position: this.position, yaw: this.yaw, pitch: this.pitch, mode: this.mode };
  }

  /** Restaure un etat precedemment releve, sans transition. */
  restore(etat: { position: Vec3; yaw: number; pitch: number; mode: CameraMode }): void {
    this.position = etat.position;
    this.yaw = etat.yaw;
    this.pitch = etat.pitch;
    this.mode = etat.mode === 'inspection' ? 'first-person' : etat.mode;
    this.inspectTarget = undefined;
    this.vitesse = { avant: 0, cote: 0 };
  }

  private toCameraState(): CameraState {
    const [x, , z] = this.position;
    const eye = EYE_HEIGHT - this.accroupissement * 0.55 + this.hauteurSaut;

    if (this.mode === 'inspection' && this.inspectTarget) {
      return {
        mode: 'inspection',
        position: this.inspectTarget.position,
        target: this.inspectTarget.target,
        fov: FOV.inspection,
        transitionMs: 700,
      };
    }

    if (this.mode === 'tactical') {
      // Vue tactique : plan zenithal legerement incline, centre sur le
      // batiment entier, pas sur le joueur.
      const [cx, , cz] = this.planCentre;
      return {
        mode: 'tactical',
        position: [cx, this.planHauteur, cz + this.planHauteur * 0.34],
        target: [cx, 0, cz],
        fov: FOV.tactical,
        transitionMs: 600,
      };
    }

    const lookAt: Vec3 = [
      x + Math.sin(this.yaw) * Math.cos(this.pitch),
      eye + Math.sin(this.pitch),
      z + Math.cos(this.yaw) * Math.cos(this.pitch),
    ];

    if (this.mode === 'first-person') {
      return {
        mode: 'first-person',
        position: [x, eye, z],
        target: lookAt,
        fov: FOV['first-person'],
      };
    }

    // Troisieme personne : recul derriere le joueur, sans traverser les murs.
    const distance = 4.2;
    const wanted: Vec3 = [
      x - Math.sin(this.yaw) * distance,
      eye + 1.1,
      z - Math.cos(this.yaw) * distance,
    ];
    const safe = resolveCollisions([x, eye + 1.1, z], wanted, this.colliders, 0.5);
    return {
      mode: 'third-person',
      position: safe,
      target: [x, eye - 0.1, z],
      fov: FOV['third-person'],
    };
  }

  /** Etat courant sans consommer d entree, utile au premier rendu. */
  current(): CameraState {
    return this.toCameraState();
  }
}

/** Traduction des touches en intentions, avec disposition AZERTY et QWERTY. */
/**
 * Intention de deplacement lue au clavier.
 *
 * Les lettres deplacent, les fleches font tourner la tete. Auparavant les
 * fleches faisaient un pas de cote et **aucune touche ne permettait de
 * tourner** : sans souris, il etait impossible de regarder autour de soi, donc
 * impossible de visiter le campus au clavier seul.
 */
/** Correspondance entre une intention et le code de touche qui la declenche. */
export interface CommandesClavier {
  avancer: string;
  reculer: string;
  gauche: string;
  droite: string;
  tournerGauche: string;
  tournerDroite: string;
  regarderHaut: string;
  regarderBas: string;
  courir: string;
  sauter?: string;
  accroupi?: string;
}

/** Disposition francaise par defaut : Z Q S D, et les fleches pour le regard. */
export const COMMANDES_PAR_DEFAUT: CommandesClavier = {
  /* Positions physiques des touches Z et Q d un clavier AZERTY. */
  avancer: 'KeyW',
  reculer: 'KeyS',
  gauche: 'KeyA',
  droite: 'KeyD',
  tournerGauche: 'ArrowLeft',
  tournerDroite: 'ArrowRight',
  regarderHaut: 'ArrowUp',
  regarderBas: 'ArrowDown',
  courir: 'ShiftLeft',
  sauter: 'Space',
  accroupi: 'KeyC',
};

export function inputFromKeys(
  pressed: ReadonlySet<string>,
  commandes: CommandesClavier = COMMANDES_PAR_DEFAUT,
): ControllerInput {
  const has = (...keys: string[]): boolean => keys.some((key) => pressed.has(key));
  return {
    /*
     * La touche configuree, et elle seule : accepter en dur les positions
     * des deux dispositions rendait le remappage inoperant (les anciennes
     * touches continuaient de marcher).
     */
    forward: (has(commandes.avancer) ? 1 : 0) - (has(commandes.reculer) ? 1 : 0),
    strafe: (has(commandes.droite) ? 1 : 0) - (has(commandes.gauche) ? 1 : 0),
    turn: (has(commandes.tournerDroite) ? 1 : 0) - (has(commandes.tournerGauche) ? 1 : 0),
    look: (has(commandes.regarderHaut) ? 1 : 0) - (has(commandes.regarderBas) ? 1 : 0),
    yaw: 0,
    pitch: 0,
    run: has(commandes.courir) || (commandes.courir.startsWith('Shift') && has('ShiftRight')),
    jump: commandes.sauter !== undefined && has(commandes.sauter),
    crouch: commandes.accroupi !== undefined && has(commandes.accroupi),
  };
}
