import {
  alea,
  bloc,
  blocTourne,
  compacter,
  boite,
  fusionner,
  panneauMural,
  table,
  objet,
  varier,
  vide,
  type Piece,
  type Placement,
} from './kit.ts';
import { MATERIALS, teinte, temoin } from './materials.ts';
import { Navigation, type ZoneMarchable } from './navigation.ts';
import { buildNpcNodes } from './npc.ts';
import {
  baie,
  cableDeBrassage,
  panneauDeBrassage,
  priseMurale,
  type ChassisSpec,
} from './network-hardware.ts';
import type { Collider, MaterialSpec, Scene3D, Scene3DNode, Vec3 } from './scene3d.ts';

/**
 * Campus NEO Systems, version 2.
 *
 * La version precedente decrivait neuf salles rigoureusement identiques de huit
 * metres sur huit, distinguees par la seule couleur d un bandeau lumineux, dans
 * une palette entierement froide, et sans un seul objet de mobilier : cent cinq
 * noeuds, tous de gros oeuvre. C etait un blockout, c est-a-dire l etape qui
 * precede normalement la construction du decor.
 *
 * Cette version decrit un batiment tertiaire ordinaire : des pieces de tailles
 * differentes, meublees selon ce qu on y fait, eclairees en blanc chaud, avec
 * des fenetres donnant sur un exterieur reel. La repetition passe par les
 * instances, donc un batiment reellement meuble ne coute pas plus d appels de
 * rendu qu un batiment vide.
 */

export type CampusRoute = 'tickets' | 'supervision' | 'laboratoire' | 'mission' | 'parcours';

/** Ce que la piece est, avant ce qu elle sert : cela decide sols et lumiere. */
export type Ambiance = 'accueil' | 'bureau' | 'technique' | 'atelier' | 'detente' | 'etude';

export interface CampusZone {
  id: string;
  name: string;
  /** Ce que l on vient reellement y faire. */
  purpose: string;
  /** Ecran de la plateforme atteint depuis cette zone. */
  route: CampusRoute;
  center: Vec3;
  size: readonly [number, number];
  /** Cote du couloir ou se trouve la porte. */
  doorSide: 'north' | 'south';
  accent: Vec3;
  ambiance: Ambiance;
}

const ROOM_HEIGHT = 3.2;
const CORRIDOR_HALF = 2.4;
const DOOR_WIDTH = 2.2;
const DOOR_HEIGHT = 2.35;
const THICKNESS = 0.22;

/** Profondeur de la piece selon le cote du couloir ou elle se trouve. */
function centerZ(doorSide: 'north' | 'south', depth: number): number {
  return doorSide === 'south' ? -CORRIDOR_HALF - depth / 2 : CORRIDOR_HALF + depth / 2;
}

export const CAMPUS_ZONES: CampusZone[] = [
  {
    id: 'reception',
    name: 'Accueil',
    purpose: 'Reception des demandes utilisateurs, qualification et priorisation.',
    route: 'tickets',
    center: [-17, 0, centerZ('south', 9)],
    size: [10, 9],
    doorSide: 'south',
    accent: [0.25, 0.7, 0.95],
    ambiance: 'accueil',
  },
  {
    id: 'offices',
    name: 'Bureaux',
    purpose: 'Postes des utilisateurs : c est ici que les incidents sont vecus.',
    route: 'tickets',
    center: [-7, 0, centerZ('south', 9)],
    size: [9, 9],
    doorSide: 'south',
    accent: [0.55, 0.6, 0.9],
    ambiance: 'bureau',
  },
  {
    id: 'command-center',
    name: 'Centre de commandement',
    purpose: 'Supervision des equipements et des services, alertes en cours.',
    route: 'supervision',
    center: [2, 0, centerZ('south', 9)],
    size: [9, 9],
    doorSide: 'south',
    accent: [0.95, 0.7, 0.3],
    ambiance: 'bureau',
  },
  {
    id: 'knowledge',
    name: 'NEO Knowledge',
    purpose: 'Fiches de connaissances, revisions courtes, graphe de competences.',
    route: 'parcours',
    center: [11, 0, centerZ('south', 9)],
    size: [8, 9],
    doorSide: 'south',
    accent: [0.4, 0.85, 0.6],
    ambiance: 'etude',
  },
  {
    id: 'personal-space',
    name: 'Espace personnel',
    purpose: 'Progression, competences suivies, badges et parametres.',
    route: 'parcours',
    center: [19, 0, centerZ('south', 9)],
    size: [7, 9],
    doorSide: 'south',
    accent: [0.7, 0.5, 0.95],
    ambiance: 'detente',
  },
  {
    id: 'network-room',
    name: 'Salle reseau',
    purpose: 'Commutateurs, brassage physique, VLAN et plan d adressage.',
    route: 'laboratoire',
    center: [-17, 0, centerZ('north', 10)],
    size: [9, 10],
    doorSide: 'north',
    accent: [0.25, 0.8, 0.85],
    ambiance: 'technique',
  },
  {
    id: 'datacenter',
    name: 'Datacenter',
    purpose: 'Baies de production : serveurs, alimentation, refroidissement.',
    route: 'laboratoire',
    center: [-6, 0, centerZ('north', 10)],
    size: [11, 10],
    doorSide: 'north',
    accent: [0.3, 0.65, 1],
    ambiance: 'technique',
  },
  {
    id: 'training-lab',
    name: 'NEO Training Lab',
    purpose: 'Missions scenarisees et diagnostic guide.',
    route: 'mission',
    center: [5, 0, centerZ('north', 10)],
    size: [10, 10],
    doorSide: 'north',
    accent: [0.95, 0.45, 0.55],
    ambiance: 'atelier',
  },
  {
    id: 'lab-builder',
    name: 'NEO Lab Builder',
    purpose: 'Laboratoire libre : construire, casser, observer, recommencer.',
    route: 'laboratoire',
    center: [15, 0, centerZ('north', 10)],
    size: [9, 10],
    doorSide: 'north',
    accent: [0.55, 0.85, 0.4],
    ambiance: 'atelier',
  },
];

/**
 * Chaque ambiance a son sol, son mur d accent et sa lumiere.
 *
 * C est ce qui rend une piece reconnaissable avant d avoir lu son etiquette :
 * un local technique n a pas de moquette, une salle de detente n a pas de dalle
 * antistatique, et l eclairage d un atelier n est pas celui d un salon.
 */
const AMBIANCES: Record<
  Ambiance,
  {
    sol: MaterialSpec;
    murAccent: MaterialSpec;
    lumiere: Vec3;
    intensite: number;
    /** Une piece technique reste plus froide : c est vrai, pas decoratif. */
    hauteurLuminaire: number;
  }
> = {
  accueil: {
    sol: MATERIALS.carrelageHall,
    murAccent: MATERIALS.murAccentChaud,
    lumiere: [1, 0.93, 0.82],
    intensite: 11,
    hauteurLuminaire: 2.95,
  },
  bureau: {
    sol: MATERIALS.moquetteBureau,
    murAccent: MATERIALS.murAccentBleu,
    lumiere: [1, 0.96, 0.9],
    intensite: 10,
    hauteurLuminaire: 2.9,
  },
  etude: {
    sol: MATERIALS.parquet,
    murAccent: MATERIALS.murAccentVert,
    lumiere: [1, 0.92, 0.8],
    intensite: 10,
    hauteurLuminaire: 2.85,
  },
  detente: {
    sol: MATERIALS.moquetteChaude,
    murAccent: MATERIALS.murAccentChaud,
    lumiere: [1, 0.9, 0.76],
    intensite: 9,
    hauteurLuminaire: 2.8,
  },
  technique: {
    sol: MATERIALS.dalleAntistatique,
    murAccent: MATERIALS.betonTechnique,
    lumiere: [0.9, 0.95, 1],
    intensite: 11,
    hauteurLuminaire: 3,
  },
  atelier: {
    sol: MATERIALS.solTechnique,
    murAccent: MATERIALS.murAccentVert,
    lumiere: [1, 0.97, 0.92],
    intensite: 11,
    hauteurLuminaire: 2.95,
  },
};

/** Mur plein. */
function mur(id: string, position: Vec3, size: Vec3, material = MATERIALS.murClair): Scene3DNode {
  return boite(id, position, size, material);
}

const ALLEGE = 0.95;
const HAUT_BAIE = 2.45;

/**
 * Mur exterieur reellement perce de baies.
 *
 * La version precedente posait un vitrage a l interieur d un mur plein reste
 * entier : les deux surfaces se disputaient la meme profondeur, ce qui donnait
 * des rayures, et surtout on ne voyait rien dehors. Le mur est desormais
 * construit en morceaux autour des ouvertures, comme un vrai mur.
 */
function murPerce(
  prefixe: string,
  centre: Vec3,
  longueur: number,
  axe: 'x' | 'z',
  ouvertures: readonly { centre: number; largeur: number }[],
  material: MaterialSpec,
): Scene3DNode[] {
  const nodes: Scene3DNode[] = [];
  const le = axe === 'x' ? 0 : 2;

  /** Pose un morceau de mur, exprime en coordonnee le long du mur. */
  const morceau = (
    id: string,
    debut: number,
    fin: number,
    bas: number,
    haut: number,
    mat: MaterialSpec,
    epaisseur = THICKNESS,
  ): void => {
    if (fin - debut < 0.01 || haut - bas < 0.01) return;
    const milieu = (debut + fin) / 2;
    const position: Vec3 =
      le === 0
        ? [centre[0] + milieu, (bas + haut) / 2, centre[2]]
        : [centre[0], (bas + haut) / 2, centre[2] + milieu];
    const size: Vec3 =
      le === 0 ? [fin - debut, haut - bas, epaisseur] : [epaisseur, haut - bas, fin - debut];
    nodes.push(boite(id, position, size, mat));
  };

  const triees = [...ouvertures].sort((a, b) => a.centre - b.centre);
  let curseur = -longueur / 2;
  triees.forEach((ouverture, index) => {
    const gauche = ouverture.centre - ouverture.largeur / 2;
    const droite = ouverture.centre + ouverture.largeur / 2;
    morceau(`${prefixe}-trumeau-${index}`, curseur, gauche, 0, ROOM_HEIGHT, material);
    morceau(`${prefixe}-allege-${index}`, gauche, droite, 0, ALLEGE, material);
    morceau(`${prefixe}-linteau-${index}`, gauche, droite, HAUT_BAIE, ROOM_HEIGHT, material);
    // Le vitrage occupe l ouverture, jamais l epaisseur du mur.
    morceau(
      `${prefixe}-vitrage-${index}`,
      gauche,
      droite,
      ALLEGE,
      HAUT_BAIE,
      MATERIALS.vitrageExterieur,
      0.05,
    );
    morceau(
      `${prefixe}-appui-${index}`,
      gauche - 0.08,
      droite + 0.08,
      ALLEGE - 0.06,
      ALLEGE,
      MATERIALS.menuiserie,
      THICKNESS + 0.1,
    );
    morceau(
      `${prefixe}-traverse-${index}`,
      gauche - 0.08,
      droite + 0.08,
      HAUT_BAIE,
      HAUT_BAIE + 0.06,
      MATERIALS.menuiserie,
      THICKNESS + 0.04,
    );
    // Montants lateraux : l encadrement complet de la baie.
    for (const bord of [gauche, droite]) {
      morceau(
        `${prefixe}-montant-${index}-${bord === gauche ? 'g' : 'd'}`,
        bord - 0.04,
        bord + 0.04,
        ALLEGE,
        HAUT_BAIE,
        MATERIALS.menuiserie,
        THICKNESS + 0.04,
      );
    }
    // Meneau central : deux vantaux, comme une vraie menuiserie.
    morceau(
      `${prefixe}-meneau-${index}`,
      ouverture.centre - 0.03,
      ouverture.centre + 0.03,
      ALLEGE,
      HAUT_BAIE,
      MATERIALS.menuiserie,
      0.09,
    );
    curseur = droite;
  });
  morceau(`${prefixe}-trumeau-fin`, curseur, longueur / 2, 0, ROOM_HEIGHT, material);
  return nodes;
}

/** Luminaire encastre : la source de lumiere chaude et son plafonnier visible. */
function luminaires(prefixe: string, positions: readonly Vec3[]): Scene3DNode[] {
  // Caisson sombre + diffuseur chaud en retrait, affleurant le plafond :
  // avant, une simple barre emissive flottait sous le plafond.
  return positions.flatMap((position, index) => [
    boite(
      `${prefixe}-luminaire-caisson-${index}`,
      [position[0], ROOM_HEIGHT - 0.045, position[2]],
      [1.34, 0.09, 0.34],
      MATERIALS.menuiserie,
    ),
    boite(
      `${prefixe}-luminaire-${index}`,
      [position[0], ROOM_HEIGHT - 0.095, position[2]],
      [1.22, 0.03, 0.24],
      MATERIALS.luminaire,
    ),
  ]);
}

/** Suspension decorative : cable jusqu au plafond, abat-jour, ampoule chaude. */
function suspension(id: string, x: number, z: number, hauteurAbat = 2.15): Scene3DNode[] {
  return [
    {
      id: `${id}-cable`,
      kind: 'cylinder',
      position: [x, (ROOM_HEIGHT + hauteurAbat + 0.16) / 2, z],
      radius: 0.012,
      height: ROOM_HEIGHT - hauteurAbat - 0.16,
      material: MATERIALS.plastiqueSombre,
      static: true,
    },
    {
      id: `${id}-abat`,
      kind: 'cylinder',
      position: [x, hauteurAbat, z],
      radius: 0.155,
      height: 0.18,
      material: MATERIALS.metalPeintSombre,
      static: true,
    },
    {
      id: `${id}-ampoule`,
      kind: 'sphere',
      position: [x, hauteurAbat - 0.13, z],
      radius: 0.055,
      material: MATERIALS.luminaire,
      static: true,
    },
  ];
}

/** Enveloppe d une piece : sol, plafond, murs perces d une porte et de fenetres. */
function enveloppe(zone: CampusZone): Piece {
  const [cx, , cz] = zone.center;
  const [largeur, profondeur] = zone.size;
  const demiL = largeur / 2;
  const demiP = profondeur / 2;
  const ambiance = AMBIANCES[zone.ambiance];
  const nodes: Scene3DNode[] = [];
  const colliders: Collider[] = [];

  nodes.push({
    id: `${zone.id}-floor`,
    kind: 'box',
    position: [cx, -0.05, cz],
    size: [largeur, 0.1, profondeur],
    material: ambiance.sol,
    static: true,
    interactive: {
      kind: 'zone',
      targetId: zone.id,
      label: zone.name,
      description: zone.purpose,
    },
  });
  nodes.push(
    boite(
      `${zone.id}-ceiling`,
      [cx, ROOM_HEIGHT, cz],
      [largeur, 0.1, profondeur],
      MATERIALS.plafondAcoustique,
    ),
  );

  const zPorte = zone.doorSide === 'south' ? cz + demiP : cz - demiP;
  const zFond = zone.doorSide === 'south' ? cz - demiP : cz + demiP;

  // Mur exterieur : pan d accent reellement perce de deux baies.
  const largeurFenetre = Math.min(2.6, largeur / 3.4);
  nodes.push(
    ...murPerce(
      `${zone.id}-facade`,
      [cx, 0, zFond],
      largeur,
      'x',
      [
        { centre: -largeur / 4, largeur: largeurFenetre },
        { centre: largeur / 4, largeur: largeurFenetre },
      ],
      ambiance.murAccent,
    ),
  );

  for (const [cote, signe] of [
    ['left', -1],
    ['right', 1],
  ] as const) {
    nodes.push(
      mur(
        `${zone.id}-wall-${cote}`,
        [cx + signe * demiL, ROOM_HEIGHT / 2, cz],
        [THICKNESS, ROOM_HEIGHT, profondeur],
      ),
    );
    // Plinthe : le detail qui distingue un mur construit d une boite grise.
    nodes.push(
      boite(
        `${zone.id}-plinthe-${cote}`,
        [cx + signe * (demiL - 0.13), 0.06, cz],
        [0.03, 0.12, profondeur - 0.2],
        MATERIALS.plinthe,
      ),
    );
    colliders.push(
      bloc(
        `${zone.id}-col-${cote}`,
        [cx + signe * demiL, ROOM_HEIGHT / 2, cz],
        [THICKNESS, ROOM_HEIGHT, profondeur],
      ),
    );
  }
  colliders.push(
    bloc(`${zone.id}-col-back`, [cx, ROOM_HEIGHT / 2, zFond], [largeur, ROOM_HEIGHT, THICKNESS]),
  );

  // Facade sur couloir : deux trumeaux vitres encadrant la porte, plus un linteau.
  const largeurTrumeau = (largeur - DOOR_WIDTH) / 2;
  for (const [cote, signe] of [
    ['a', -1],
    ['b', 1],
  ] as const) {
    const centreTrumeau = cx + signe * (DOOR_WIDTH / 2 + largeurTrumeau / 2);
    /*
     * Trumeau perce d une imposte vitree reelle : le mur est construit autour
     * de l ouverture et le vitrage transparent laisse voir la piece. Avant,
     * un cadre plein derriere le verre donnait des dalles grises opaques
     * tout le long du couloir (audit 2026-12-13, G2).
     */
    const versC = zone.doorSide === 'south' ? 1 : -1;
    const largeurImposte = Math.max(0.4, largeurTrumeau - 0.9);
    const basImposte = 1.02;
    const hautImposte = 2.48;
    const xImposteG = centreTrumeau - largeurImposte / 2;
    const xImposteD = centreTrumeau + largeurImposte / 2;
    const xTrumeauG = centreTrumeau - largeurTrumeau / 2;
    const xTrumeauD = centreTrumeau + largeurTrumeau / 2;
    const morceauPier = (
      nom: string,
      x0: number,
      x1: number,
      y0: number,
      y1: number,
      mat: MaterialSpec = MATERIALS.murClair,
      epaisseur = THICKNESS,
    ): void => {
      if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return;
      nodes.push(
        boite(
          `${zone.id}-pier-${cote}-${nom}`,
          [(x0 + x1) / 2, (y0 + y1) / 2, zPorte],
          [x1 - x0, y1 - y0, epaisseur],
          mat,
        ),
      );
    };
    morceauPier('gauche', xTrumeauG, xImposteG, 0, ROOM_HEIGHT);
    morceauPier('droite', xImposteD, xTrumeauD, 0, ROOM_HEIGHT);
    morceauPier('allege', xImposteG, xImposteD, 0, basImposte);
    morceauPier('linteau', xImposteG, xImposteD, hautImposte, ROOM_HEIGHT);
    morceauPier('vitrage', xImposteG, xImposteD, basImposte, hautImposte, MATERIALS.vitrageInterieur, 0.03);
    // Menuiserie : cadre en quatre barres et meneau central, jamais un bloc plein.
    for (const [nom, x] of [['montant-g', xImposteG], ['montant-d', xImposteD]] as const) {
      nodes.push(
        boite(`${zone.id}-imposte-${cote}-${nom}`, [x, (basImposte + hautImposte) / 2, zPorte], [0.06, hautImposte - basImposte, THICKNESS + 0.04], MATERIALS.menuiserie),
      );
    }
    nodes.push(
      boite(`${zone.id}-imposte-${cote}-meneau`, [centreTrumeau, (basImposte + hautImposte) / 2, zPorte], [0.05, hautImposte - basImposte, 0.08], MATERIALS.menuiserie),
      boite(`${zone.id}-imposte-${cote}-traverse-bas`, [centreTrumeau, basImposte, zPorte], [largeurImposte + 0.06, 0.06, THICKNESS + 0.04], MATERIALS.menuiserie),
      boite(`${zone.id}-imposte-${cote}-traverse-haut`, [centreTrumeau, hautImposte, zPorte], [largeurImposte + 0.06, 0.06, THICKNESS + 0.04], MATERIALS.menuiserie),
      // Store interieur enroule en haut de l imposte, cote piece.
      boite(
        `${zone.id}-imposte-${cote}-store`,
        [centreTrumeau, hautImposte - 0.09, zPorte - versC * (THICKNESS / 2 + 0.05)],
        [largeurImposte - 0.06, 0.18, 0.04],
        MATERIALS.stratifieBlanc,
      ),
    );
    colliders.push(
      bloc(
        `${zone.id}-col-pier-${cote}`,
        [centreTrumeau, ROOM_HEIGHT / 2, zPorte],
        [largeurTrumeau, ROOM_HEIGHT, THICKNESS],
      ),
    );
  }
  nodes.push(
    mur(
      `${zone.id}-lintel`,
      [cx, (ROOM_HEIGHT + DOOR_HEIGHT) / 2, zPorte],
      [DOOR_WIDTH, ROOM_HEIGHT - DOOR_HEIGHT, THICKNESS],
    ),
  );

  /*
   * Porte vitree coulissante automatique a deux vantaux : fermee au repos,
   * elle s ouvre a l approche du joueur et des personnages (logique dans
   * portes.ts, animation dans Campus3D). Les pieces mobiles sont
   * static:false et preservees de la compaction pour pouvoir glisser.
   * Chaque vantail garde le point d interaction (cliquer ouvre la zone).
   */
  const versCouloirPorte = zone.doorSide === 'south' ? 1 : -1;
  for (const [cote, signe] of [
    ['g', -1],
    ['d', 1],
  ] as const) {
    const largeurBattant = DOOR_WIDTH / 2 - 0.04;
    const centreBattant: Vec3 = [
      cx + signe * (largeurBattant / 2),
      DOOR_HEIGHT / 2,
      zPorte,
    ];
    nodes.push({
      id: `${zone.id}-door-${cote}`,
      kind: 'box',
      position: centreBattant,
      size: [largeurBattant, DOOR_HEIGHT - 0.04, 0.035],
      material: MATERIALS.vitrageInterieur,
      static: false,
      interactive: {
        kind: 'door',
        targetId: zone.id,
        label: zone.name,
        description: zone.purpose,
      },
    });
    const mobile = (node: Scene3DNode): Scene3DNode => ({ ...node, static: false });
    nodes.push(
      mobile(boite(`${zone.id}-battant-${cote}-montant`, [cx + signe * 0.03, DOOR_HEIGHT / 2, zPorte], [0.06, DOOR_HEIGHT - 0.04, 0.055], MATERIALS.menuiserie)),
      mobile(boite(`${zone.id}-battant-${cote}-traverse`, [centreBattant[0], 0.95, zPorte], [largeurBattant, 0.07, 0.055], MATERIALS.menuiserie)),
      mobile(boite(`${zone.id}-poignee-${cote}`, [cx + signe * 0.14, 1.05, zPorte + versCouloirPorte * 0.045], [0.035, 0.42, 0.035], MATERIALS.metalBrosse)),
    );
  }
  // Rail de coulissement et capteur de presence au-dessus de l embrasure.
  nodes.push(
    boite(`${zone.id}-porte-rail`, [cx, DOOR_HEIGHT + 0.09, zPorte], [DOOR_WIDTH + 1.1, 0.09, 0.14], MATERIALS.menuiserie),
    boite(`${zone.id}-porte-capteur`, [cx, DOOR_HEIGHT + 0.02, zPorte + versCouloirPorte * 0.1], [0.34, 0.06, 0.06], MATERIALS.plastiqueSombre),
    boite(`${zone.id}-porte-temoin`, [cx, DOOR_HEIGHT + 0.02, zPorte + versCouloirPorte * 0.135], [0.05, 0.02, 0.012], temoin([0.3, 0.9, 0.45], 1.6)),
  );
  for (const [cote, signe] of [
    ['g', -1],
    ['d', 1],
  ] as const) {
    nodes.push(
      boite(
        `${zone.id}-jambage-${cote}`,
        [cx + signe * (DOOR_WIDTH / 2 - 0.04), DOOR_HEIGHT / 2, zPorte],
        [0.08, DOOR_HEIGHT, 0.11],
        MATERIALS.menuiserie,
      ),
    );
  }
  nodes.push(
    boite(
      `${zone.id}-traverse-porte`,
      [cx, DOOR_HEIGHT + 0.035, zPorte],
      [DOOR_WIDTH, 0.08, 0.11],
      MATERIALS.menuiserie,
    ),
  );

  // Signaletique au-dessus de la porte, dans la couleur de la zone.
  /*
   * Signaletique de porte : un panneau imprime clair et un filet de couleur.
   * La version precedente etait un bandeau emissif pleine couleur ; a trois
   * metres il saturait le champ de vision et ramenait l ambiance de science
   * fiction qu on cherche a quitter.
   */
  const zSign = zPorte + (zone.doorSide === 'south' ? 0.16 : -0.16);
  nodes.push({
    id: `${zone.id}-sign`,
    kind: 'box',
    position: [cx, DOOR_HEIGHT + 0.3, zSign],
    size: [DOOR_WIDTH * 0.78, 0.3, 0.04],
    // Le nom de la salle est imprime sur le panneau par le moteur (carte de
    // texte) : lisible depuis le couloir, au lieu de deux traits abstraits.
    material: { ...MATERIALS.stratifieBlanc, text: zone.name },
    static: true,
    interactive: {
      kind: 'sign',
      targetId: zone.id,
      label: zone.name,
      description: zone.purpose,
    },
  });
  nodes.push(
    boite(
      `${zone.id}-sign-filet`,
      [cx, DOOR_HEIGHT + 0.16, zSign + (zone.doorSide === 'south' ? 0.01 : -0.01)],
      [DOOR_WIDTH * 0.78, 0.05, 0.04],
      { color: zone.accent, emissive: zone.accent, emissiveIntensity: 0.12, roughness: 0.6 },
    ),
  );

  /*
   * Plinthes et corniches sur les quatre murs, pas seulement les cotes :
   * c est la continuite de ces lignes qui fait lire un batiment construit
   * plutot que des boites posees cote a cote.
   */
  const versCouloir = zone.doorSide === 'south' ? 1 : -1;
  for (const [nom, z, dir] of [
    ['fond', zFond, -versCouloir],
    ['couloir', zPorte, versCouloir],
  ] as const) {
    nodes.push(
      boite(
        `${zone.id}-plinthe-${nom}`,
        [cx, 0.06, z - dir * (THICKNESS / 2 + 0.015)],
        [largeur - 0.1, 0.12, 0.03],
        MATERIALS.plinthe,
      ),
      boite(
        `${zone.id}-corniche-${nom}`,
        [cx, ROOM_HEIGHT - 0.07, z - dir * (THICKNESS / 2 + 0.02)],
        [largeur - 0.1, 0.14, 0.04],
        MATERIALS.stratifieBlanc,
      ),
    );
  }
  for (const [cote, signe] of [
    ['left', -1],
    ['right', 1],
  ] as const) {
    nodes.push(
      boite(
        `${zone.id}-corniche-${cote}`,
        [cx + signe * (demiL - THICKNESS / 2 - 0.02), ROOM_HEIGHT - 0.07, cz],
        [0.04, 0.14, profondeur - 0.1],
        MATERIALS.stratifieBlanc,
      ),
    );
  }

  /*
   * Design de la piece : lambris colore dans la couleur de la zone, tasseaux
   * bois entre les baies, stores, liseré de sol et poutre centrale. C est ce
   * qui distingue une piece d une autre avant meme le mobilier, et ce qui
   * casse les grands murs beiges uniformes.
   */
  // Accent adouci vers un gris chaud : les lambris satures (violet, rose,
  // teal) juraient entre eux depuis le couloir.
  const accentMat: MaterialSpec = {
    color: [
      Math.min(1, zone.accent[0] * 0.26 + 0.48),
      Math.min(1, zone.accent[1] * 0.26 + 0.46),
      Math.min(1, zone.accent[2] * 0.26 + 0.44),
    ],
    roughness: 0.82,
    texture: 'grain',
  };
  for (const [cote, signe] of [
    ['left', -1],
    ['right', 1],
  ] as const) {
    nodes.push(
      boite(
        `${zone.id}-lambris-${cote}`,
        [cx + signe * (demiL - THICKNESS / 2 - 0.02), 0.45, cz],
        [0.04, 0.9, profondeur - 0.3],
        accentMat,
      ),
      boite(
        `${zone.id}-lambris-rail-${cote}`,
        [cx + signe * (demiL - THICKNESS / 2 - 0.03), 0.92, cz],
        [0.06, 0.05, profondeur - 0.3],
        MATERIALS.tasseau,
      ),
    );
  }
  // Tasseaux verticaux sur le trumeau central de la facade, entre les baies.
  const zFacadeInterieur = zFond + versCouloir * (THICKNESS / 2 + 0.025);
  for (let i = 0; i < (zone.id === 'command-center' ? 0 : 9); i += 1) {
    nodes.push(
      boite(
        `${zone.id}-tasseau-${i}`,
        [cx - 0.72 + i * 0.18, 1.32, zFacadeInterieur],
        [0.07, 2.64, 0.05],
        MATERIALS.tasseau,
      ),
    );
  }
  // Stores enroules en haut de chaque baie, cote interieur.
  // Pas de stores au centre de commandement : le mur video est devant les baies.
  for (const signe of zone.id === 'command-center' ? [] : ([-1, 1] as const)) {
    nodes.push(
      // Store enroule en haut de la baie, pas baisse au tiers.
      boite(
        `${zone.id}-store-${signe}`,
        [cx + (signe * largeur) / 4, HAUT_BAIE - 0.1, zFond + versCouloir * (THICKNESS / 2 + 0.07)],
        [largeurFenetre - 0.08, 0.2, 0.05],
        MATERIALS.stratifieBlanc,
      ),
      boite(
        `${zone.id}-store-barre-${signe}`,
        [cx + (signe * largeur) / 4, HAUT_BAIE - 0.21, zFond + versCouloir * (THICKNESS / 2 + 0.07)],
        [largeurFenetre - 0.08, 0.035, 0.05],
        MATERIALS.metalBrosse,
      ),
    );
  }
  /*
   * Poutre centrale seulement dans les pieces de vie, affleurant les murs
   * lateraux : dans les locaux techniques elle traversait le champ et
   * semblait s arreter en l air.
   */
  if (zone.ambiance !== 'technique') {
    nodes.push(
      boite(
        `${zone.id}-poutre`,
        [cx, ROOM_HEIGHT - 0.09, cz],
        [largeur, 0.13, 0.18],
        MATERIALS.boisFonce,
      ),
    );
  }

  // Luminaires repartis selon la surface, pas un plafonnier unique.
  const rangees = Math.max(2, Math.round(profondeur / 3.2));
  const colonnes = Math.max(2, Math.round(largeur / 3.4));
  const positions: Vec3[] = [];
  for (let r = 0; r < rangees; r += 1) {
    for (let c = 0; c < colonnes; c += 1) {
      positions.push([
        cx - demiL + ((c + 0.5) * largeur) / colonnes,
        ROOM_HEIGHT - 0.12,
        cz - demiP + ((r + 0.5) * profondeur) / rangees,
      ]);
    }
  }
  nodes.push(...luminaires(zone.id, positions));
  nodes.push(...secondOeuvre(zone));

  return { nodes, colliders };
}

/**
 * Poste de travail complet, avec de vraies silhouettes.
 *
 * Le kit procedural reste sous chaque objet : il tient lieu de repli, de volume
 * de collision et de version economique. Ce qui change est ce que l on voit.
 */
function postesModelises(
  prefixe: string,
  postes: readonly Placement[],
  rng: () => number,
  options: {
    doubleEcran?: boolean;
    /** Postes occupes par un personnage : aucun jitter, siege pilotable. */
    occupes?: readonly { index: number; id: string }[];
  } = {},
): Piece {
  if (postes.length === 0) return vide();
  const occupes = new Map((options.occupes ?? []).map((occupe) => [occupe.index, occupe.id]));
  // Un bureau reste droit ; ce sont les sieges et les objets poses qui bougent.
  // Bureau metal realiste : 2,0 x 0,95 m, plateau a 0,79 m.
  // Les postes occupes restent a leur position exacte : le siege pilotable
  // et le personnage assis doivent coincider au centimetre.
  const bureaux = varier(postes, rng, { decalage: 0.03, rotation: 0.02 }).map(
    (poste, index) => (occupes.has(index) ? (postes[index] as Placement) : poste),
  );
  /*
   * Siege face au bureau : le modele regarde +Z, le bureau est en -Z local
   * du siege, donc yaw + PI. Sans ce demi-tour les quatorze sieges de poste
   * tournaient le dos a leur ecran (retour Patrik 2026-12-13).
   */
  const sieges = bureaux.map((poste) => {
    const siege = decaler(poste, [-0.02, 0, 0.72]);
    return { ...siege, yaw: (siege.yaw ?? 0) + Math.PI };
  });
  const ecrans = bureaux.map((poste) => decaler(poste, [-0.05, 0.79, -0.24]));
  const claviers = bureaux.map((poste) => decaler(poste, [-0.05, 0.795, 0.1]));
  const souris = bureaux.map((poste) => decaler(poste, [0.3, 0.8, 0.1]));
  const lampes = bureaux
    .filter((_, index) => index % 2 === 0)
    .map((poste) => decaler(poste, [-0.78, 0.79, -0.28]));

  /*
   * Contenu d ecran credible : fond sombre, barre de titre, lignes de texte
   * et un graphique, plutot qu un rectangle bleu uni. Le contenu est recale
   * sur la dalle : il flottait 46 mm devant elle et decrochait en angle.
   * En double ecran, deux ecrans simples angles remplacent l ancien modele
   * double qui regardait -Z, donc dos a l utilisateur.
   */
  const centresEcran: readonly { x: number; angle: number; z: number }[] = options.doubleEcran
    ? [
        { x: -0.32, angle: 0.28, z: -0.245 },
        { x: 0.32, angle: -0.28, z: -0.245 },
      ]
    : [{ x: -0.05, angle: 0, z: -0.225 }];
  const detailsPostes: Scene3DNode[] = [];
  bureaux.forEach((poste, index) => {
    const yaw = poste.yaw ?? 0;
    centresEcran.forEach((centre, ecranIndex) => {
      const dansEcran = (dx: number, y: number, dz: number): Vec3 => {
        const c = Math.cos(centre.angle);
        const sn = Math.sin(centre.angle);
        return decaler(
          { position: poste.position, yaw },
          [centre.x + dx * c + dz * sn, y, centre.z - dx * sn + dz * c],
        ).position;
      };
      const suffixe = options.doubleEcran ? `${index}-${ecranIndex}` : `${index}`;
      detailsPostes.push(
        boite(`${prefixe}-ecran-contenu-${suffixe}`, dansEcran(0, 1.02, 0), [0.47, 0.27, 0.012], {
          color: [0.08, 0.13, 0.2],
          emissive: [0.16, 0.28, 0.42],
          emissiveIntensity: 1.1,
          roughness: 0.3,
        }, [0, yaw + centre.angle, 0]),
        boite(`${prefixe}-ecran-titre-${suffixe}`, dansEcran(0, 1.135, 0.01), [0.47, 0.04, 0.012], {
          color: [0.2, 0.45, 0.65],
          emissive: [0.25, 0.55, 0.8],
          emissiveIntensity: 1.2,
          roughness: 0.3,
        }, [0, yaw + centre.angle, 0]),
      );
      for (let ligne = 0; ligne < 4; ligne += 1) {
        detailsPostes.push(
          boite(
            `${prefixe}-ecran-ligne-${suffixe}-${ligne}`,
            dansEcran(-0.11 + (ligne % 2) * 0.03, 1.06 - ligne * 0.05, 0.01),
            [0.24 - (ligne % 3) * 0.05, 0.018, 0.012],
            { color: [0.75, 0.85, 0.95], emissive: [0.6, 0.75, 0.9], emissiveIntensity: 0.9, roughness: 0.4 },
            [0, yaw + centre.angle, 0],
          ),
        );
      }
      for (let barre = 0; barre < 4; barre += 1) {
        const hauteurBarre = 0.05 + ((index + barre * 2) % 4) * 0.035;
        detailsPostes.push(
          boite(
            `${prefixe}-ecran-graph-${suffixe}-${barre}`,
            dansEcran(0.11 + barre * 0.055, 0.9 + hauteurBarre / 2, 0.01),
            [0.035, hauteurBarre, 0.012],
            barre === 3
              ? { color: [0.95, 0.6, 0.25], emissive: [0.9, 0.5, 0.2], emissiveIntensity: 1.1, roughness: 0.4 }
              : { color: [0.35, 0.8, 0.55], emissive: [0.3, 0.75, 0.5], emissiveIntensity: 1.0, roughness: 0.4 },
            [0, yaw + centre.angle, 0],
          ),
        );
      }
    });
  });
  bureaux.forEach((poste, index) => {
    const yaw = poste.yaw ?? 0;
    const pose = (offset: Vec3): Vec3 => decaler({ position: poste.position, yaw }, offset).position;
    detailsPostes.push(
      boite(`${prefixe}-panneau-acoustique-${index}`, pose([0, 0.95, -0.44]), [1.7, 0.34, 0.04], MATERIALS.lambris, [0, yaw, 0]),
      boite(`${prefixe}-cahier-${index}`, pose([0.55, 0.8, 0.05]), [0.24, 0.02, 0.32], MATERIALS.stratifieBlanc, [0, yaw + 0.18, 0]),
      {
        id: `${prefixe}-tasse-${index}`,
        kind: 'cylinder',
        position: pose([0.78, 0.845, 0.22]),
        radius: 0.04,
        height: 0.09,
        material: index % 2 ? MATERIALS.afficheOrange : MATERIALS.afficheBleue,
        static: true,
      },
    );
  });

  const siegesLibres = sieges.filter((_, index) => !occupes.has(index));
  const piecesSieges: Piece[] = [
    objet(
      `${prefixe}-siege`,
      'siege-bureau',
      varier(siegesLibres, rng, { decalage: 0.04, rotation: 0.14 }),
      { kind: 'box', size: [0.62, 1.15, 0.61] },
      MATERIALS.tissuSiege,
      { sansCollider: true },
    ),
    ...[...occupes.entries()].map(([index, id]) =>
      objet(
        `${prefixe}-siege-${id}`,
        'siege-bureau',
        [sieges[index] as Placement],
        { kind: 'box', size: [0.62, 1.15, 0.61] },
        MATERIALS.tissuSiege,
        { sansCollider: true, pilotable: true },
      ),
    ),
  ];

  const ecransPoses: Placement[] = options.doubleEcran
    ? bureaux.flatMap((poste) =>
        centresEcran.map((centre) => {
          const placement = decaler(poste, [centre.x, 0.79, -0.26]);
          return { ...placement, yaw: (placement.yaw ?? 0) + centre.angle };
        }),
      )
    : ecrans;

  return fusionner(
    { nodes: detailsPostes, colliders: [] },
    objet(
      `${prefixe}-bureau`,
      'bureau',
      bureaux,
      { kind: 'box', size: [2.0, 0.788, 0.95] },
      MATERIALS.metalPeintSombre,
    ),
    ...piecesSieges,
    objet(
      `${prefixe}-ecran`,
      'ecran',
      ecransPoses,
      { kind: 'box', size: [0.55, 0.416, 0.17] },
      MATERIALS.ecranAllume,
    ),
    objet(
      `${prefixe}-clavier`,
      'clavier',
      varier(claviers, rng, { decalage: 0.03, rotation: 0.1 }),
      { kind: 'box', size: [0.45, 0.017, 0.17] },
      MATERIALS.plastiqueSombre,
    ),
    objet(
      `${prefixe}-souris`,
      'souris',
      varier(souris, rng, { decalage: 0.04, rotation: 0.4 }),
      { kind: 'box', size: [0.063, 0.038, 0.11] },
      MATERIALS.plastiqueSombre,
    ),
    objet(
      `${prefixe}-lampe`,
      'lampe-bureau',
      lampes.map((placement) => ({ ...placement, echelle: 0.58 })),
      { kind: 'box', size: [0.2, 0.52, 0.4] },
      MATERIALS.afficheOrange,
    ),
    {
      nodes: [],
      colliders: bureaux.map((poste, index) =>
        blocTourne(
          `${prefixe}-obstacle-${index}`,
          [poste.position[0], 0.4, poste.position[2]],
          [2.05, 0.8, 1.45],
          poste.yaw ?? 0,
        ),
      ),
    },
  );
}

/** Deplace un emplacement dans son propre repere, orientation comprise. */
function decaler(placement: Placement, offset: Vec3): Placement {
  const yaw = placement.yaw ?? 0;
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  return {
    position: [
      placement.position[0] + offset[0] * c + offset[2] * sn,
      placement.position[1] + offset[1],
      placement.position[2] - offset[0] * sn + offset[2] * c,
    ],
    yaw,
  };
}

/**
 * Petits objets poses sur les surfaces.
 *
 * Ce sont eux qui font qu une piece semble occupee : un carton laisse la, des
 * livres, une corbeille, une tasse. Sans eux, un decor meuble reste un decor.
 */
function accessoires(prefixe: string, rng: () => number, endroits: readonly Vec3[]): Piece {
  if (endroits.length === 0) return vide();
  const choix = [
    { asset: 'carton-ferme', taille: [0.34, 0.32, 0.34] as Vec3, materiau: MATERIALS.boisClair },
    { asset: 'carton-ouvert', taille: [0.34, 0.34, 0.34] as Vec3, materiau: MATERIALS.boisClair },
    { asset: 'livres', taille: [0.24, 0.2, 0.16] as Vec3, materiau: MATERIALS.boisFonce },
    { asset: 'corbeille', taille: [0.3, 0.4, 0.3] as Vec3, materiau: MATERIALS.plastiqueSombre },
    { asset: 'plante-petite-a', taille: [0.3, 0.34, 0.3] as Vec3, materiau: MATERIALS.feuillage },
    { asset: 'plante-petite-b', taille: [0.28, 0.3, 0.28] as Vec3, materiau: MATERIALS.feuillage },
  ];
  /*
   * Le support decide de l objet : au sol, un carton ou une corbeille ; sur
   * une table, des livres ou une petite plante. Le tirage uniforme posait
   * des livres par terre et des corbeilles sur les tables.
   */
  const groupes = new Map<number, Placement[]>();
  for (const endroit of endroits) {
    const candidats = endroit[1] > 0.1 ? [2, 4, 5] : [0, 1, 3, 4];
    const index = candidats[Math.floor(rng() * candidats.length) % candidats.length] as number;
    const liste = groupes.get(index) ?? [];
    liste.push({ position: endroit, yaw: rng() * Math.PI * 2 });
    groupes.set(index, liste);
  }
  const pieces: Piece[] = [];
  for (const [index, placements] of groupes) {
    const modele = choix[index];
    if (!modele) continue;
    pieces.push(
      objet(
        `${prefixe}-accessoire-${index}`,
        modele.asset,
        placements,
        { kind: 'box', size: modele.taille },
        modele.materiau,
      ),
    );
  }
  return fusionner(...pieces);
}

/**
 * Amenagement propre a chaque zone.
 *
 * C est le coeur du probleme corrige ici : neuf volumes identiques et vides ne
 * deviennent neuf lieux distincts que par ce qu on y trouve.
 */
function amenagement(zone: CampusZone): Piece {
  const [cx, , cz] = zone.center;
  const [largeur, profondeur] = zone.size;
  const versCouloir = zone.doorSide === 'south' ? 1 : -1;
  const fond = cz - versCouloir * (profondeur / 2 - 1.4);
  const gauche = cx - largeur / 2;
  const droite = cx + largeur / 2;
  // Graine derivee du nom de la zone : chaque piece est irreguliere a sa facon,
  // et toujours de la meme facon d une execution a l autre.
  const rng = alea(
    [...zone.id].reduce((total, lettre) => total + lettre.charCodeAt(0), zone.id.length * 7),
  );

  /** Plante en pot modelisee, avec une echelle variable. */
  const plantes = (positions: readonly Vec3[], haute = false): Piece =>
    objet(
      `${zone.id}-${haute ? 'plante-haute' : 'plante'}`,
      haute ? 'plante-pot-01' : 'plante-pot',
      varier(
        positions.map((position) => ({ position })),
        rng,
        { decalage: 0.07, rotation: Math.PI, echelle: haute ? 0.08 : 0.14 },
      ),
      { kind: 'cylinder', radius: haute ? 0.42 : 0.35, height: haute ? 1.336 : 0.84 },
      MATERIALS.feuillage,
    );

  switch (zone.id) {
    case 'reception':
      return fusionner(
        // Banque d accueil realiste, Lea derriere (cote facade), visiteurs
        // devant : avant, elle etait cote visiteurs, dos aux fenetres.
        objet(
          `${zone.id}-banque`,
          'comptoir-accueil',
          [{ position: [cx - 1.4, 0, fond + versCouloir * 0.28], yaw: 0 }],
          { kind: 'box', size: [1.9, 0.904, 0.64] },
          MATERIALS.boisFonce,
        ),
        objet(
          `${zone.id}-classeur`,
          'classeur',
          [{ position: [gauche + 0.55, 0, fond + versCouloir * 0.35], yaw: Math.PI / 2 }],
          { kind: 'box', size: [0.64, 1.3, 0.55] },
          MATERIALS.metalPeintSombre,
        ),
        objet(
          `${zone.id}-canape`,
          'canape',
          varier([{ position: [droite - 0.78, 0, cz + versCouloir * 0.6], yaw: -Math.PI / 2 }], rng, {
            decalage: 0.08,
            rotation: 0.05,
          }),
          { kind: 'box', size: [2.06, 0.871, 0.98] },
          MATERIALS.tissuCanape,
        ),
        objet(
          `${zone.id}-table-basse`,
          'table-basse',
          varier([{ position: [droite - 1.95, 0, cz + versCouloir * 0.6] }], rng, {
            decalage: 0.1,
            rotation: 0.25,
          }),
          { kind: 'box', size: [1.3, 0.491, 1.3] },
          MATERIALS.boisClair,
        ),
        objet(
          `${zone.id}-fauteuil`,
          'fauteuil',
          varier(
            [
              { position: [droite - 3.25, 0, cz + versCouloir * 1.6], yaw: -Math.PI / 2.4 },
              { position: [droite - 3.25, 0, cz - versCouloir * 0.5], yaw: -Math.PI / 1.8 },
            ],
            rng,
            { decalage: 0.15, rotation: 0.35 },
          ),
          { kind: 'box', size: [1.01, 1.169, 1.19] },
          MATERIALS.tissuSiege,
        ),
        objet(
          `${zone.id}-portemanteau`,
          'portemanteau',
          [{ position: [gauche + 0.45, 0, cz + versCouloir * 2.6], yaw: 0.4 }],
          { kind: 'cylinder', radius: 0.28, height: 1.75 },
          MATERIALS.metalBrosse,
        ),
        // Refonte v4 (lot B) : plantes et accessoire au sol plaques aux
        // murs/coins (0,35-0,55 m), circulations degagees.
        plantes([
          [gauche + 0.55, 0, cz - versCouloir * 1.2],
          [droite - 0.55, 0, fond + versCouloir * 0.55],
        ], true),
        accessoires(zone.id, rng, [
          [droite - 1.95, 0.43, cz + versCouloir * 0.6],
          [gauche + 0.4, 0, cz + versCouloir * 1.1],
        ]),
        panneauMural(
          `${zone.id}-signaletique`,
          [gauche + 0.2, 1.85, cz],
          [0.04, 1.1, 2.4],
          0,
          MATERIALS.stratifieBlanc,
        ),
      );

    case 'offices': {
      const postes: Placement[] = [];
      for (let rangee = 0; rangee < 2; rangee += 1) {
        for (let poste = 0; poste < 3; poste += 1) {
          postes.push({
            position: [
              // Trois postes a gauche de l allee, trois a droite : on entre
              // entre les deux ilots au lieu de buter sur un bureau.
              // Bureaux de 2 m : trois postes par rangee, allee d entree degagee.
              cx + (poste === 0 ? -3.35 : poste === 1 ? 1.45 : 3.48),
              0,
              fond + versCouloir * (0.6 + rangee * 3.1),
            ],
            yaw: rangee === 0 ? 0 : Math.PI,
          });
        }
      }
      return fusionner(
        postesModelises(`${zone.id}-poste`, postes, rng, {
          occupes: [
            { index: 3, id: 'camille' },
            { index: 4, id: 'thomas' },
          ],
        }),
        objet(
          `${zone.id}-classeur`,
          'classeur',
          [{ position: [droite - 0.45, 0, fond + versCouloir * 0.5], yaw: -Math.PI / 2 }],
          { kind: 'box', size: [0.64, 1.3, 0.55] },
          MATERIALS.metalPeintSombre,
        ),
        objet(
          `${zone.id}-etagere`,
          'etagere-large',
          [{ position: [gauche + 0.34, 0, cz + versCouloir * 2.2], yaw: Math.PI / 2 }],
          { kind: 'box', size: [1.1, 2.14, 0.5] },
          MATERIALS.boisFonce,
        ),
        // Lot B : la plante du fond etait dans un bureau ; coin sud-ouest.
        plantes([
          [gauche + 0.55, 0, cz - versCouloir * 3.95],
          [droite - 0.55, 0, cz + versCouloir * 2.4],
        ]),
        accessoires(zone.id, rng, [
          [gauche + 0.4, 0, cz - versCouloir * 1.4],
          [droite - 0.4, 0, cz - versCouloir * 3.95],
          [gauche + 0.4, 0, cz + versCouloir * 3.4],
        ]),
      );
    }

    case 'command-center': {
      /*
       * Les postes s ecartent de l axe de la porte : la rangee barrait
       * l embrasure, et l entree de la piece n etait pas franchissable.
       */
      const postes: Placement[] = [-3.4, -1.35, 1.35, 3.4].map((dx) => ({
        position: [cx + dx, 0, cz + versCouloir * 1.6],
        yaw: zone.doorSide === 'south' ? 0 : Math.PI,
      }));
      /*
       * Mur video : trois ecrans plats realistes avec contenu de supervision
       * (courbes, jauges, alertes), pas des rectangles blancs vides.
       */
      const ecrans: Piece = { nodes: [], colliders: [] };
      for (let index = 0; index < 3; index += 1) {
        const xEcran = cx - 2.3 + index * 2.3;
        const zEcran = fond - versCouloir * 1.18;
        const tv = objet(
          `${zone.id}-mur-ecran-${index}`,
          'televiseur',
          [{ position: [xEcran, 1.42, zEcran], yaw: versCouloir > 0 ? 0 : Math.PI }],
          { kind: 'box', size: [1.4, 0.824, 0.14] },
          MATERIALS.ecranEteint,
          { sansCollider: true },
        );
        ecrans.nodes.push(...tv.nodes);
        const zFace = zEcran + versCouloir * 0.09;
        ecrans.nodes.push(
          boite(`${zone.id}-mur-contenu-${index}`, [xEcran, 1.83, zFace], [1.28, 0.72, 0.015], {
            color: [0.06, 0.1, 0.16],
            emissive: [0.1, 0.2, 0.34],
            emissiveIntensity: 1.15,
            roughness: 0.3,
          }),
          boite(`${zone.id}-mur-titre-${index}`, [xEcran, 2.13, zFace + versCouloir * 0.01], [1.28, 0.09, 0.015], {
            color: [0.15, 0.4, 0.6],
            emissive: [0.2, 0.5, 0.78],
            emissiveIntensity: 1.25,
            roughness: 0.3,
          }),
        );
        for (let barre = 0; barre < 7; barre += 1) {
          const hauteurBarre = 0.12 + ((index * 3 + barre * 2) % 5) * 0.09;
          ecrans.nodes.push(
            boite(
              `${zone.id}-mur-barre-${index}-${barre}`,
              [xEcran - 0.48 + barre * 0.16, 1.55 + hauteurBarre / 2, zFace + versCouloir * 0.01],
              [0.1, hauteurBarre, 0.015],
              index === 2 && barre === 5
                ? { color: [0.95, 0.35, 0.3], emissive: [0.9, 0.3, 0.25], emissiveIntensity: 1.3, roughness: 0.4 }
                : { color: [0.3, 0.8, 0.55], emissive: [0.25, 0.72, 0.48], emissiveIntensity: 1.1, roughness: 0.4 },
            ),
          );
        }
        for (let ligne = 0; ligne < 3; ligne += 1) {
          ecrans.nodes.push(
            boite(
              `${zone.id}-mur-ligne-${index}-${ligne}`,
              [xEcran + 0.18, 1.98 - ligne * 0.09, zFace + versCouloir * 0.01],
              [0.62 - ligne * 0.12, 0.03, 0.015],
              { color: [0.8, 0.88, 0.95], emissive: [0.65, 0.78, 0.9], emissiveIntensity: 0.9, roughness: 0.4 },
            ),
          );
        }
      }
      return fusionner(
        ecrans,
        postesModelises(`${zone.id}-poste`, postes, rng, { doubleEcran: true }),
        objet(
          `${zone.id}-classeur`,
          'classeur',
          [{ position: [gauche + 0.45, 0, cz + versCouloir * 3.2], yaw: Math.PI / 2 }],
          { kind: 'box', size: [0.64, 1.3, 0.55] },
          MATERIALS.metalPeintSombre,
        ),
        plantes([[droite - 0.55, 0, cz + versCouloir * 3.3]]),
        accessoires(zone.id, rng, [[gauche + 0.4, 0, cz + versCouloir * 4.05]]),
      );
    }

    case 'knowledge': {
      const rayons: Placement[] = [];
      for (let index = 0; index < 4; index += 1) {
        rayons.push({
          position: [gauche + 0.36, 0, fond + versCouloir * (0.75 + index * 1.62)],
          yaw: Math.PI / 2,
        });
        rayons.push({
          position: [droite - 0.36, 0, fond + versCouloir * (0.75 + index * 1.62)],
          yaw: -Math.PI / 2,
        });
      }
      /*
       * Rayonnages remplis : rangees de livres colores sur les tablettes.
       * Des etageres vides des deux cotes faisaient piece abandonnee.
       */
      const livres: Scene3DNode[] = [];
      const couleursLivres = [
        MATERIALS.afficheBleue,
        MATERIALS.afficheOrange,
        MATERIALS.afficheVerte,
        MATERIALS.afficheRouge,
        MATERIALS.boisFonce,
        MATERIALS.stratifieBlanc,
      ];
      rayons.forEach((rayon, r) => {
        const sens = rayon.position[0] < cx ? 1 : -1;
        for (let niveau = 0; niveau < 4; niveau += 1) {
          const y = 0.32 + niveau * 0.48;
          for (let livre = 0; livre < 7; livre += 1) {
            if ((r * 7 + niveau * 3 + livre) % 9 === 4) continue;
            livres.push(
              boite(
                `${zone.id}-livre-${r}-${niveau}-${livre}`,
                [
                  rayon.position[0] + sens * 0.08,
                  y,
                  rayon.position[2] - 0.42 + livre * 0.14,
                ],
                [0.2, 0.3 + ((livre + niveau) % 3) * 0.04, 0.09],
                couleursLivres[(r + niveau + livre) % couleursLivres.length] as MaterialSpec,
              ),
            );
          }
        }
      });
      return fusionner(
        { nodes: livres, colliders: [] },
        objet(
          `${zone.id}-rayon`,
          'etagere-large',
          rayons,
          { kind: 'box', size: [1.1, 2.14, 0.5] },
          MATERIALS.metalPeintSombre,
        ),
        objet(
          `${zone.id}-lecture`,
          'table-labo',
          [
            { position: [cx - 2.05, 0, cz + versCouloir * 0.4], yaw: Math.PI / 2 },
            { position: [cx - 0.85, 0, cz + versCouloir * 0.4], yaw: Math.PI / 2 },
          ],
          { kind: 'box', size: [1.91, 0.896, 0.953] },
          MATERIALS.boisFonce,
        ),
        objet(
          `${zone.id}-chaise`,
          'chaise',
          varier(
            [
              {
                position: [cx - 2.05, 0, cz + versCouloir * 1.35],
                yaw: zone.doorSide === 'south' ? Math.PI : 0,
              },
              {
                position: [cx - 0.85, 0, cz + versCouloir * 1.35],
                yaw: zone.doorSide === 'south' ? Math.PI : 0,
              },
              {
                position: [cx - 0.85, 0, cz - versCouloir * 0.65],
                yaw: zone.doorSide === 'south' ? 0 : Math.PI,
              },
            ],
            rng,
            { decalage: 0.05, rotation: 0.15 },
          ),
          { kind: 'box', size: [0.434, 0.973, 0.576] },
          MATERIALS.tissuSiege,
          { sansCollider: true },
        ),
        objet(
          `${zone.id}-lampe-lecture`,
          'lampe-bureau',
          [{ position: [cx - 2.3, 0.899, cz + versCouloir * 0.15], yaw: 0.6, echelle: 0.58 }],
          { kind: 'box', size: [0.2, 0.52, 0.4] },
          MATERIALS.afficheOrange,
        ),
        accessoires(zone.id, rng, [
          [cx - 1.7, 0.899, cz + versCouloir * 0.55],
          [cx - 0.55, 0.899, cz + versCouloir * 0.3],
        ]),
        plantes([[droite - 0.55, 0, cz + versCouloir * 3.95]]),
      );
    }

    case 'personal-space':
      return fusionner(
        objet(
          `${zone.id}-canape`,
          'canape',
          [
            {
              position: [cx, 0, fond + versCouloir * 1.7],
              yaw: zone.doorSide === 'south' ? Math.PI : 0,
            },
          ],
          { kind: 'box', size: [2.06, 0.871, 0.98] },
          MATERIALS.tissuCanape,
        ),
        objet(
          `${zone.id}-table-basse`,
          'table-basse',
          varier([{ position: [cx, 0, fond + versCouloir * 0.55] }], rng, {
            decalage: 0.12,
            rotation: 0.3,
          }),
          { kind: 'box', size: [1.3, 0.491, 1.3] },
          MATERIALS.boisClair,
        ),
        objet(
          `${zone.id}-etagere`,
          'etagere-large',
          [{ position: [gauche + 0.34, 0, cz], yaw: Math.PI / 2 }],
          { kind: 'box', size: [1.1, 2.14, 0.5] },
          MATERIALS.boisFonce,
        ),
        objet(
          `${zone.id}-cafe`,
          'machine-cafe',
          [{ position: [gauche + 0.45, 0.9, cz + versCouloir * 2.35], yaw: Math.PI / 2 }],
          { kind: 'box', size: [0.3, 0.34, 0.3] },
          MATERIALS.plastiqueSombre,
        ),
        plantes([
          [droite - 0.55, 0, fond + versCouloir * 0.55],
          [droite - 0.55, 0, cz + versCouloir * 2],
        ], true),
        accessoires(zone.id, rng, [[cx + 0.3, 0.4, fond + versCouloir * 0.55]]),
        objet(
          `${zone.id}-cadre`,
          'cadre-aquarelle',
          [{ position: [droite - 0.07, 1.35, cz - versCouloir * 0.6], yaw: -Math.PI / 2 }],
          { kind: 'box', size: [0.752, 0.5, 0.033] },
          MATERIALS.boisFonce,
          { sansCollider: true },
        ),
      );

    case 'network-room': {
      const commutateur: ChassisSpec = {
        unites: 1,
        ports: 24,
        // Un port en defaut : c est ce qu on vient chercher ici.
        etats: Array.from({ length: 24 }, (_, index) =>
          index === 1 ? 'defaut' : index < 14 ? 'actif' : 'inactif',
        ),
      };
      const routeur: ChassisSpec = { unites: 1, ports: 8, etats: Array(8).fill('actif') };
      const serveur: ChassisSpec = {
        unites: 2,
        ports: 2,
        ventilation: true,
        etats: ['actif', 'inactif'],
      };
      const onduleur: ChassisSpec = { unites: 2, ports: 0, materiau: MATERIALS.metalPeintSombre };

      const baieGauche = baie({
        id: `${zone.id}-baie-a`,
        position: [gauche + 1.1, 0, fond - versCouloir * 0.55],
        yaw: zone.doorSide === 'south' ? 0 : Math.PI,
        chassis: [onduleur, serveur, routeur, commutateur, commutateur],
        porteOuverte: true,
      });
      const baieDroite = baie({
        id: `${zone.id}-baie-b`,
        position: [gauche + 2.0, 0, fond - versCouloir * 0.55],
        yaw: zone.doorSide === 'south' ? 0 : Math.PI,
        chassis: [{ unites: 1, ports: 24, etats: Array(24).fill('inactif') }, serveur],
      });

      // Quelques liaisons visibles entre le brassage et le commutateur.
      const cables: Piece[] = [];
      const couleurs: Vec3[] = [
        [0.3, 0.7, 1],
        [0.35, 0.85, 0.45],
        [1, 0.8, 0.3],
        [0.95, 0.45, 0.55],
      ];
      const depart = baieGauche.ports.filter((port) => port.chassis === 3).slice(0, 4);
      depart.forEach((port, index) => {
        cables.push(
          cableDeBrassage(
            `${zone.id}-cable-${index}`,
            port.position,
            [gauche + 0.2, 1.6 - index * 0.035, fond - versCouloir * (0.55 + (index - 1.5) * 0.11)],
            couleurs[index] as Vec3,
          ),
        );
      });

      return fusionner(
        baieGauche,
        baieDroite,
        ...cables,
        panneauDeBrassage(
          `${zone.id}-brassage`,
          [gauche + 0.14, 1.58, fond - versCouloir * 0.55],
          0,
          24,
        ),
        priseMurale(
          `${zone.id}-prise`,
          [droite - 0.13, 0.35, cz + versCouloir * 2.2],
          Math.PI,
        ),
        table(`${zone.id}-etabli`, [cx + 1.9, 0, cz + versCouloir * 0.6], [2.2, 0.9, 0.8]),
        objet(
          `${zone.id}-baie-serveur`,
          'baie-serveur',
          [{ position: [droite - 0.85, 0, fond - versCouloir * 0.5], yaw: versCouloir > 0 ? 0 : Math.PI }],
          { kind: 'box', size: [1.31, 2.0, 0.67] },
          MATERIALS.baieMetal,
        ),
        objet(
          `${zone.id}-rangement-acier`,
          'etagere-acier-noir',
          [{ position: [droite - 0.42, 0, cz + versCouloir * 2.6], yaw: -Math.PI / 2 }],
          { kind: 'box', size: [0.593, 2.142, 0.502] },
          MATERIALS.metalPeintSombre,
        ),
        objet(
          `${zone.id}-routeur`,
          'routeur',
          [{ position: [cx + 2.55, 0.93, cz + versCouloir * 0.45], yaw: 0.4 }],
          { kind: 'box', size: [0.25, 0.174, 0.09] },
          MATERIALS.plastiqueSombre,
        ),
        objet(
          `${zone.id}-cables-etabli`,
          'cables-reseau',
          [{ position: [cx + 1.35, 0.93, cz + versCouloir * 0.75], yaw: 0.8 }],
          { kind: 'box', size: [0.6, 0.108, 0.4] },
          MATERIALS.plastiqueSombre,
        ),
        objet(
          `${zone.id}-tour`,
          'tour-pc',
          [{ position: [droite - 0.35, 0, cz + versCouloir * 1.55], yaw: -0.3 }],
          { kind: 'box', size: [0.16, 0.335, 0.34] },
          MATERIALS.plastiqueSombre,
        ),
        objet(
          `${zone.id}-chaise-etabli`,
          'chaise',
          varier(
            [{ position: [cx + 1.9, 0, cz + versCouloir * 1.75], yaw: versCouloir > 0 ? Math.PI : 0 }],
            rng,
            { decalage: 0.05, rotation: 0.12 },
          ),
          { kind: 'box', size: [0.434, 0.973, 0.576] },
          MATERIALS.tissuSiege,
          { sansCollider: true },
        ),
        objet(
          `${zone.id}-portable`,
          'portable',
          [{ position: [cx + 1.85, 0.93, cz + versCouloir * 0.6], yaw: 0.3 }],
          { kind: 'box', size: [0.36, 0.2, 0.38] },
          MATERIALS.plastiqueSombre,
        ),
        // Au sol et degages de l etabli : un carton semblait en levitation
        // sous le plateau (audit visuel).
        // Lot B : corbeille au milieu -> mur ouest ; carton -> coin est.
        accessoires(zone.id, rng, [
          [gauche + 0.35, 0, fond + versCouloir * 0.45],
          [droite - 0.4, 0, cz + versCouloir * 3.55],
        ]),
      );
    }

    case 'datacenter': {
      const serveur1U: ChassisSpec = {
        unites: 1,
        ports: 2,
        ventilation: true,
        etats: ['actif', 'actif'],
      };
      const serveur2U: ChassisSpec = {
        unites: 2,
        ports: 2,
        ventilation: true,
        etats: ['actif', 'inactif'],
      };
      const stockage: ChassisSpec = {
        unites: 3,
        ports: 4,
        ventilation: true,
        etats: Array(4).fill('actif'),
      };
      const pdu: ChassisSpec = { unites: 1, ports: 0, materiau: MATERIALS.metalPeintSombre };

      /*
       * Deux rangees de part et d autre d une allee centrale.
       *
       * Les baies etaient alignees sur toute la largeur, dont une exactement
       * dans l axe de la porte : on entrait dans la piece et l on butait dedans.
       * Une salle machine se parcourt par une allee, c est aussi sa realite.
       */
      const colonnes = [-3.5, -2.35, 2.35, 3.5];
      const baies: Piece[] = [];
      for (let allee = 0; allee < 2; allee += 1) {
        for (let index = 0; index < 4; index += 1) {
          // Chaque baie est remplie differemment : une salle machine n est
          // jamais uniforme, et une baie a moitie vide est un fait courant.
          const garnissage: ChassisSpec[] = [pdu, serveur1U, serveur1U, serveur2U];
          if ((index + allee) % 2 === 0) garnissage.push(stockage);
          if ((index + allee) % 3 === 0) garnissage.push(serveur1U);
          baies.push(
            baie({
              id: `${zone.id}-baie-${allee}-${index}`,
              position: [cx + (colonnes[index] ?? 0), 0, fond + versCouloir * (-0.55 + allee * 3.45)],
              yaw:
                allee === 0
                  ? zone.doorSide === 'south'
                    ? 0
                    : Math.PI
                  : zone.doorSide === 'south'
                    ? Math.PI
                    : 0,
              chassis: garnissage,
              porteOuverte: (index + allee) % 4 === 1,
            }),
          );
        }
      }

      return fusionner(
        ...baies,
        // Baies serveur realistes en bout de rangee, face a l allee centrale.
        objet(
          `${zone.id}-baie-serveur-a`,
          'baie-serveur',
          [{ position: [cx - 4.55, 0, fond + versCouloir * 1.15], yaw: Math.PI / 2 }],
          { kind: 'box', size: [1.31, 2.0, 0.67] },
          MATERIALS.baieMetal,
        ),
        objet(
          `${zone.id}-baie-serveur-b`,
          'baie-serveur',
          [{ position: [cx + 4.55, 0, fond + versCouloir * 1.15], yaw: -Math.PI / 2 }],
          { kind: 'box', size: [1.31, 2.0, 0.67] },
          MATERIALS.baieMetal,
        ),
        objet(
          `${zone.id}-cables`,
          'cables-reseau',
          [{ position: [droite - 0.45, 0.02, cz + versCouloir * 2.9], yaw: 1.2 }],
          { kind: 'box', size: [0.6, 0.108, 0.4] },
          MATERIALS.plastiqueSombre,
        ),
        objet(
          `${zone.id}-armoire`,
          'armoire-tiroirs',
          [{ position: [gauche + 0.42, 0, cz + versCouloir * 3.4], yaw: Math.PI / 2 }],
          { kind: 'box', size: [1.14, 1.881, 0.49] },
          MATERIALS.boisFonce,
        ),
        panneauMural(
          `${zone.id}-tableau`,
          [droite - 0.2, 1.7, cz],
          [0.05, 1, 1.6],
          0,
          MATERIALS.metalBrosse,
        ),
        // Lot B : corbeille dans une baie -> mur ouest, allee degagee.
        accessoires(zone.id, rng, [
          [droite - 0.4, 0, cz + versCouloir * 4.05],
          [gauche + 0.35, 0, cz + versCouloir * 2.35],
        ]),
      );
    }

    case 'training-lab': {
      const postes: Placement[] = [
        { position: [gauche + 2, 0, fond + versCouloir * 2.2], yaw: Math.PI / 2 },
        { position: [gauche + 2, 0, fond + versCouloir * 4.4], yaw: Math.PI / 2 },
        { position: [droite - 2, 0, fond + versCouloir * 2.2], yaw: -Math.PI / 2 },
        { position: [droite - 2, 0, fond + versCouloir * 4.4], yaw: -Math.PI / 2 },
      ];
      return fusionner(
        postesModelises(`${zone.id}-poste`, postes, rng),
        objet(
          `${zone.id}-tableau`,
          'tableau-blanc',
          [
            { position: [gauche + 0.16, 1.0, cz - versCouloir * 1.5], yaw: Math.PI / 2 },
            { position: [gauche + 0.16, 1.0, cz + versCouloir * 0.45], yaw: Math.PI / 2 },
          ],
          { kind: 'box', size: [1.8, 0.87, 0.03] },
          MATERIALS.stratifieBlanc,
          { sansCollider: true },
        ),
        objet(
          `${zone.id}-tour`,
          'tour-pc',
          [{ position: [cx - 1.1, 0, cz - versCouloir * 4.55], yaw: 0.2 }],
          { kind: 'box', size: [0.16, 0.335, 0.34] },
          MATERIALS.plastiqueSombre,
        ),
        baie({
          id: `${zone.id}-baie`,
          position: [cx + 0.2, 0, fond - versCouloir * 0.55],
          yaw: zone.doorSide === 'south' ? 0 : Math.PI,
          chassis: [
            { unites: 1, ports: 24, etats: Array(24).fill('inactif') },
            { unites: 1, ports: 8, etats: Array(8).fill('actif') },
            { unites: 2, ports: 2, ventilation: true, etats: ['actif', 'inactif'] },
          ],
          porteOuverte: true,
        }),
        objet(
          `${zone.id}-bureau-formateur`,
          'bureau',
          [
            {
              position: [cx - 2.4, 0, fond + versCouloir * 0.9],
              yaw: zone.doorSide === 'south' ? Math.PI : 0,
            },
          ],
          { kind: 'box', size: [2.0, 0.788, 0.95] },
          MATERIALS.boisClair,
        ),
        plantes([[gauche + 0.55, 0, cz + versCouloir * 3.95]]),
        accessoires(zone.id, rng, [
          [cx - 2.4, 0.745, fond + versCouloir * 0.9],
          [droite - 0.4, 0, cz + versCouloir * 3.4],
        ]),
      );
    }

    case 'lab-builder':
      return fusionner(
        table(`${zone.id}-etabli-a`, [cx - 2.6, 0, cz], [2.6, 0.9, 1.1]),
        table(`${zone.id}-etabli-b`, [cx + 2.6, 0, cz + versCouloir * 1.4], [2.2, 0.9, 0.9]),
        objet(
          `${zone.id}-stock`,
          'etagere-large',
          varier(
            [
              { position: [gauche + 0.34, 0, fond + versCouloir * 1.4], yaw: Math.PI / 2 },
              { position: [gauche + 0.34, 0, fond + versCouloir * 3.6], yaw: Math.PI / 2 },
            ],
            rng,
            { decalage: 0.05, rotation: 0.03 },
          ),
          { kind: 'box', size: [1.1, 2.14, 0.5] },
          MATERIALS.boisFonce,
        ),
        baie({
          id: `${zone.id}-baie`,
          position: [cx + 0.2, 0, fond - versCouloir * 0.55],
          yaw: zone.doorSide === 'south' ? 0 : Math.PI,
          chassis: [
            { unites: 1, ports: 24, etats: Array(24).fill('inactif') },
            { unites: 2, ports: 2, ventilation: true, etats: ['inactif', 'inactif'] },
          ],
          porteOuverte: true,
        }),
        objet(
          `${zone.id}-chaise-etabli`,
          'chaise',
          varier(
            [
              { position: [cx - 2.6, 0, cz + versCouloir * 1.3], yaw: versCouloir > 0 ? Math.PI : 0 },
              { position: [cx + 2.6, 0, cz + versCouloir * 2.5], yaw: versCouloir > 0 ? Math.PI : 0 },
            ],
            rng,
            { decalage: 0.05, rotation: 0.12 },
          ),
          { kind: 'box', size: [0.434, 0.973, 0.576] },
          MATERIALS.tissuSiege,
          { sansCollider: true },
        ),
        plantes([[droite - 0.55, 0, cz + versCouloir * 3.95]]),
        objet(
          `${zone.id}-tours`,
          'tour-pc',
          [
            { position: [cx - 3.3, 0.93, cz - 0.15], yaw: 0.5 },
            { position: [cx + 2.0, 0.93, cz + versCouloir * 1.55], yaw: -0.4 },
          ],
          { kind: 'box', size: [0.16, 0.335, 0.34] },
          MATERIALS.plastiqueSombre,
        ),
        objet(
          `${zone.id}-routeur`,
          'routeur',
          [{ position: [cx - 1.9, 0.93, cz + 0.2], yaw: 0.9 }],
          { kind: 'box', size: [0.25, 0.174, 0.09] },
          MATERIALS.plastiqueSombre,
        ),
        objet(
          `${zone.id}-cables`,
          'cables-reseau',
          [{ position: [cx + 3.1, 0.93, cz + versCouloir * 1.2], yaw: 2.1 }],
          { kind: 'box', size: [0.6, 0.108, 0.4] },
          MATERIALS.plastiqueSombre,
        ),
        objet(
          `${zone.id}-portable-etabli`,
          'portable',
          [{ position: [cx - 2.5, 0.93, cz + 0.25], yaw: -0.5 }],
          { kind: 'box', size: [0.36, 0.2, 0.38] },
          MATERIALS.plastiqueSombre,
        ),
        objet(
          `${zone.id}-tableau`,
          'tableau-blanc',
          [{ position: [droite - 0.16, 1.0, cz - versCouloir * 1.5], yaw: -Math.PI / 2 }],
          { kind: 'box', size: [1.8, 0.87, 0.03] },
          MATERIALS.stratifieBlanc,
          { sansCollider: true },
        ),
        objet(
          `${zone.id}-armoire`,
          'armoire-tiroirs',
          [{ position: [droite - 0.42, 0, fond + versCouloir * 1.2], yaw: -Math.PI / 2 }],
          { kind: 'box', size: [1.14, 1.881, 0.49] },
          MATERIALS.boisFonce,
        ),
        accessoires(zone.id, rng, [
          [cx - 3.2, 0.93, cz],
          [cx + 2.2, 0.93, cz + versCouloir * 1.4],
          // Lot B : corbeille/carton au milieu -> murs ouest et est.
          [gauche + 0.35, 0, cz + versCouloir * 3.75],
          [droite - 0.35, 0, fond + versCouloir * 3.2],
        ]),
      );

    default:
      return vide();
  }
}

/**
 * Points d interaction poses sur le mobilier.
 *
 * Le mobilier est instancie, donc un objet parmi dix ne peut pas etre designe
 * individuellement. Les seuls objets manipulables recoivent donc un noeud
 * dedie, qui epouse une piece du meuble : l ecran d un poste, la porte d une
 * baie. Il est visible, il fait partie du meuble, et il est designable.
 */
function pointsDInteraction(zone: CampusZone): Scene3DNode[] {
  const nodes: Scene3DNode[] = [];
  const [cx, , cz] = zone.center;
  const [largeur, profondeur] = zone.size;
  const versCouloir = zone.doorSide === 'south' ? 1 : -1;
  const fond = cz - versCouloir * (profondeur / 2 - 1.4);
  const gauche = cx - largeur / 2;

  /*
   * Chaque ecran manipulable designe un poste precis du registre des postes
   * Linux (apps/web/src/postes/registry.ts) : cliquer l ecran de Camille
   * ouvre le compte de Camille, pas un terminal generique. Le rendu ne
   * connait que l identifiant, l application fait le lien.
   */
  const poste = (
    id: string,
    position: Vec3,
    yaw: number,
    libelle: string,
    posteId: string,
    reglage: { decalage?: Vec3 } = {},
  ): void => {
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const decalage: Vec3 = reglage.decalage ?? [-0.05, 0.95, -0.2];
    nodes.push({
      id,
      kind: 'box',
      position: [
        position[0] + decalage[0] * c + decalage[2] * sn,
        decalage[1],
        position[2] - decalage[0] * sn + decalage[2] * c,
      ],
      rotation: [0, yaw, 0],
      size: [0.6, 0.44, 0.05],
      // Invisible : l ecran visible est celui du poste modelise, au meme
      // endroit. Un second modele par-dessus donnait un ecran double.
      material: { ...MATERIALS.ecranAllume, opacity: 0 },
      static: true,
      interactive: {
        kind: 'workstation',
        targetId: posteId,
        label: libelle,
        description:
          'Ouvre le bureau de ce poste : vrai mini Linux, compte de la personne, reseau du campus.',
        verbe: 'Utiliser',
      },
    });
  };

  const baie = (id: string, position: Vec3, libelle: string): void => {
    nodes.push({
      id,
      kind: 'box',
      /*
       * La face avant regarde le couloir, c est-a-dire le cote par lequel on
       * arrive. Le point d interaction etait pose sur l arriere de la baie
       * pour les pieces situees au nord, donc inatteignable.
       */
      position: [position[0], 1.05, position[2] + versCouloir * 0.52],
      size: [0.64, 1.96, 0.04],
      material: MATERIALS.vitrageInterieur,
      static: true,
      interactive: {
        kind: 'rack',
        targetId: zone.id,
        label: libelle,
        description: 'Montre les equipements montes, leurs ports et leurs temoins reels.',
        verbe: 'Ouvrir',
      },
    });
  };

  switch (zone.id) {
    case 'reception':
      // Le comptoir arrondi offre deux cuvettes basses a 0,63 m de part et
      // d autre d un montant central : le poste de Lea tient dans celle de
      // gauche, la seule assez large pour l ecran et le clavier reunis.
      poste(
        `${zone.id}-poste-interactif`,
        [cx - 1.4, 0, fond + versCouloir * 0.28],
        0,
        'Poste de Lea Moreau (accueil)',
        'pc-lea',
        { decalage: [-0.34, 0.797, -0.055] },
      );
      break;
    case 'offices':
      poste(
        `${zone.id}-poste-interactif`,
        [cx - 3.35, 0, fond + versCouloir * 3.7],
        Math.PI,
        'Poste de Camille Renard',
        'pc-camille',
      );
      poste(
        `${zone.id}-poste-interactif-b`,
        [cx + 1.45, 0, fond + versCouloir * 3.7],
        Math.PI,
        'Poste de Thomas Baillet',
        'pc-thomas',
      );
      break;
    case 'command-center':
      poste(
        `${zone.id}-poste-interactif`,
        [cx + 1.35, 0, cz + versCouloir * 1.6],
        zone.doorSide === 'south' ? 0 : Math.PI,
        'Console de Nadia Fournier (supervision)',
        'pc-nadia',
      );
      break;
    case 'knowledge':
      poste(
        `${zone.id}-poste-interactif`,
        [cx - 1.4, 0, cz + versCouloir * 0.4],
        Math.PI / 2,
        'Poste de consultation NEO Knowledge',
        'pc-knowledge',
      );
      break;
    case 'personal-space':
      poste(
        `${zone.id}-poste-interactif`,
        [cx, 0, fond + versCouloir * 0.55],
        0,
        'Votre poste de technicien',
        'pc-personnel',
      );
      break;
    case 'training-lab':
      poste(
        `${zone.id}-poste-interactif`,
        [gauche + 2, 0, fond + versCouloir * 4.4],
        Math.PI / 2,
        'Poste de Marc Villard (formateur)',
        'pc-marc',
      );
      poste(
        `${zone.id}-poste-interactif-b`,
        [cx + largeur / 2 - 2, 0, fond + versCouloir * 4.4],
        -Math.PI / 2,
        'Poste de formation LAB-01',
        'lab-formation-01',
      );
      baie(
        `${zone.id}-baie-interactive`,
        [cx + 0.2, 0, fond - versCouloir * 0.55],
        'Baie du laboratoire',
      );
      break;
    case 'network-room':
      // Portable de Yanis sur l etabli, et console de la baie de brassage.
      poste(
        `${zone.id}-poste-interactif`,
        [cx + 1.85, 0, cz + versCouloir * 0.6],
        0.3,
        'Portable de Yanis Delorme',
        'portable-yanis',
      );
      poste(
        `${zone.id}-console-interactive`,
        [gauche + 3.1, 0, fond - versCouloir * 0.55],
        versCouloir > 0 ? 0 : Math.PI,
        'Console reseau (baie de brassage)',
        'console-reseau',
      );
      baie(
        `${zone.id}-baie-interactive`,
        [gauche + 2.0, 0, fond - versCouloir * 0.55],
        'Baie de brassage',
      );
      break;
    case 'datacenter':
      poste(
        `${zone.id}-poste-interactif`,
        [cx - 1.2, 0, fond - versCouloir * 0.55],
        versCouloir > 0 ? 0 : Math.PI,
        'Console du serveur srv-neo',
        'srv-neo',
      );
      baie(
        `${zone.id}-baie-interactive`,
        [cx - 2.35, 0, fond - versCouloir * 0.55],
        'Baie de production',
      );
      break;
    case 'lab-builder':
      poste(
        `${zone.id}-poste-interactif`,
        [cx - 2.5, 0, cz + 0.25],
        -0.5,
        'Poste du laboratoire libre LAB-02',
        'lab-libre-01',
      );
      baie(
        `${zone.id}-baie-interactive`,
        [cx + 0.2, 0, fond - versCouloir * 0.55],
        'Baie du laboratoire libre',
      );
      break;
    default:
      break;
  }
  return nodes;
}


/**
 * Details qui font un lieu habite, par zone.
 *
 * Le mobilier modelise donne les silhouettes ; ce sont les tapis, affiches,
 * cloisons, chemins de cables et petits equipements qui evitent l effet
 * « boites posees dans une boite ». Tout est procedural et compacte par
 * materiau : aucun appel de rendu supplementaire notable.
 */
/**
 * Second oeuvre : les details qui font qu une piece a ete construite.
 *
 * Une piece n a jamais que des murs nus et des luminaires : on y trouve des
 * grilles de soufflage en plafond, un detecteur de fumee, un interrupteur a
 * cote de la porte et des prises murales. Ces piecettes sont volontairement
 * dans des materiaux deja presents (treillis perfore, stratifie blanc) pour
 * etre regroupees avec l existant : aucun appel de rendu supplementaire.
 */
export function secondOeuvre(zone: CampusZone): Scene3DNode[] {
  const [cx, , cz] = zone.center;
  const [largeur, profondeur] = zone.size;
  const demiL = largeur / 2;
  const demiP = profondeur / 2;
  const versCouloir = zone.doorSide === 'south' ? 1 : -1;
  const zPorte = cz + versCouloir * demiP;
  const nodes: Scene3DNode[] = [];

  // Grilles de soufflage : deux par piece, en quinconce loin des luminaires.
  const grilles: [number, number][] = [
    [cx - demiL * 0.55, cz - versCouloir * demiP * 0.4],
    [cx + demiL * 0.55, cz + versCouloir * demiP * 0.1],
  ];
  for (const [i, [x, z]] of grilles.entries()) {
    nodes.push(
      boite(
        `${zone.id}-ventilation-${i}`,
        [x, ROOM_HEIGHT - 0.075, z],
        [0.72, 0.05, 0.42],
        MATERIALS.climPerforee,
      ),
    );
  }

  // Detecteur de fumee : un cylindre blanc sobre au plafond, dans l axe.
  nodes.push({
    id: `${zone.id}-detecteur-fumee`,
    kind: 'cylinder',
    position: [cx, ROOM_HEIGHT - 0.07, cz + versCouloir * demiP * 0.28],
    radius: 0.055,
    height: 0.04,
    material: MATERIALS.stratifieBlanc,
    static: true,
  });

  // Interrupteur : sur le retour de mur a droite de la porte, a main droite
  // en entrant. Le bandeau [1.10, 1.55] entre porte et imposte est plein.
  const xInterrupteur = cx + 1.34;
  const zSurface = zPorte - versCouloir * (THICKNESS / 2 + 0.012);
  nodes.push(
    boite(`${zone.id}-interrupteur`, [xInterrupteur, 1.24, zSurface], [0.09, 0.12, 0.024], MATERIALS.stratifieBlanc),
    boite(
      `${zone.id}-interrupteur-bascule`,
      [xInterrupteur, 1.24, zSurface - versCouloir * 0.014],
      [0.038, 0.06, 0.012],
      MATERIALS.plastiqueClair,
    ),
  );

  // Prises murales : une sur chaque mur lateral, a hauteur de plinthe haute.
  for (const [i, signe] of ([-1, 1] as const).entries()) {
    nodes.push(
      boite(
        `${zone.id}-prise-${i}`,
        [cx + signe * (demiL - THICKNESS / 2 - 0.012), 0.32, cz + (i === 0 ? -demiP * 0.35 : demiP * 0.2)],
        [0.024, 0.085, 0.085],
        MATERIALS.stratifieBlanc,
      ),
    );
  }
  return nodes;
}

function detailsZone(zone: CampusZone): Piece {
  const [cx, , cz] = zone.center;
  const [largeur, profondeur] = zone.size;
  const versCouloir = zone.doorSide === 'south' ? 1 : -1;
  const fond = cz - versCouloir * (profondeur / 2 - 0.14);
  const gauche = cx - largeur / 2;
  const droite = cx + largeur / 2;
  const nodes: Scene3DNode[] = [];
  const colliders: Collider[] = [];
  const tapis = (id: string, x: number, z: number, w: number, d: number, mat: MaterialSpec) => {
    // Bordure fine et champ uni texture : les cinq rayures blanches lisaient
    // comme un passage pieton (audit 2026-12-13, G7).
    nodes.push(boite(`${zone.id}-tapis-bord-${id}`, [x, 0.008, z], [w + 0.12, 0.016, d + 0.12], teinte(mat, 0.72)));
    nodes.push(boite(`${zone.id}-tapis-${id}`, [x, 0.014, z], [w, 0.028, d], mat));
    nodes.push(boite(`${zone.id}-tapis-lisere-${id}`, [x, 0.032, z], [w - 0.5, 0.012, d - 0.5], teinte(mat, 1.12)));
  };
  const affiche = (id: string, x: number, y: number, z: number, w: number, h: number, mat: MaterialSpec, surMurX = false) => {
    const sens = surMurX ? (x < cx ? 1 : -1) : versCouloir;
    const decalage = 0.035;
    // Cadre derriere, surface devant : avant, la surface plus epaisse que le
    // cadre depassait des deux cotes.
    nodes.push(boite(`${zone.id}-affiche-cadre-${id}`, [x, y, z], surMurX ? [0.035, h + 0.08, w + 0.08] : [w + 0.08, h + 0.08, 0.035], MATERIALS.menuiserie));
    // Fond blanc, texte en couleur : l affiche coloree pleine page
    // saturait la piece et le texte blanc dessus vibrait.
    const encre = mat === MATERIALS.stratifieBlanc ? MATERIALS.afficheBleue : mat;
    nodes.push(boite(
      `${zone.id}-affiche-${id}`,
      surMurX ? [x + sens * 0.012, y, z] : [x, y, z + sens * 0.012],
      surMurX ? [0.03, h, w] : [w, h, 0.03],
      MATERIALS.stratifieBlanc,
    ));
    // Contenu imprime : titre, lignes de texte et pastille graphique.
    const face = (dx: number, dy: number, largeur: number, hauteur: number, materiau: MaterialSpec, nom: string) => {
      nodes.push(
        boite(
          `${zone.id}-affiche-${nom}-${id}`,
          surMurX
            ? [x + sens * decalage, y + dy, z + dx]
            : [x + dx, y + dy, z + sens * decalage],
          surMurX ? [0.015, hauteur, largeur] : [largeur, hauteur, 0.015],
          materiau,
        ),
      );
    };
    face(-w * 0.08, h * 0.34, w * 0.68, h * 0.13, encre, 'titre');
    for (let ligne = 0; ligne < 4; ligne += 1) {
      face(
        -w * 0.12 + (ligne % 2) * w * 0.05,
        h * 0.14 - ligne * h * 0.13,
        w * (0.6 - (ligne % 3) * 0.12),
        h * 0.045,
        encre,
        `texte-${ligne}`,
      );
    }
    face(w * 0.3, -h * 0.32, w * 0.22, h * 0.2, encre, 'pastille');
  };
  const piecesDetails: Piece[] = [];
  const extincteur = (x: number, z: number) => {
    piecesDetails.push(
      objet(
        `${zone.id}-extincteur`,
        'extincteur',
        [{ position: [x, 0, z], yaw: versCouloir > 0 ? Math.PI : 0 }],
        { kind: 'cylinder', radius: 0.14, height: 0.658 },
        MATERIALS.rougeSecurite,
      ),
    );
    nodes.push(
      boite(
        `${zone.id}-affiche-securite`,
        [x, 1.45, cz + versCouloir * (profondeur / 2 - 0.125)],
        [0.52, 0.72, 0.04],
        MATERIALS.afficheRouge,
      ),
      boite(
        `${zone.id}-affiche-securite-texte`,
        [x, 1.32, cz + versCouloir * (profondeur / 2 - 0.155)],
        [0.36, 0.24, 0.02],
        MATERIALS.stratifieBlanc,
      ),
    );
  };
  const horloge = (x: number, z: number, sens = versCouloir) => {
    // Horloge murale realiste, sur le mur du fond (pas sur les impostes).
    piecesDetails.push(
      objet(
        `${zone.id}-horloge`,
        'horloge',
        [{ position: [x, 2.35, z], yaw: sens > 0 ? 0 : Math.PI }],
        { kind: 'box', size: [0.32, 0.32, 0.05] },
        MATERIALS.stratifieBlanc,
        { sansCollider: true },
      ),
    );
  };
  const cheminCables = (y: number, z: number, w: number) => {
    nodes.push(boite(`${zone.id}-chemin-cables`, [cx, y, z], [w, 0.06, 0.4], MATERIALS.metalBrosse));
    for (let i = 0; i < 9; i += 1) {
      nodes.push(boite(`${zone.id}-chemin-barreau-${i}`, [cx - w / 2 + 0.3 + i * (w - 0.6) / 8, y + 0.05, z], [0.05, 0.05, 0.42], MATERIALS.menuiserie));
    }
    nodes.push(boite(`${zone.id}-cable-bleu`, [cx, y + 0.07, z - 0.09], [w - 0.2, 0.045, 0.045], MATERIALS.afficheBleue));
    nodes.push(boite(`${zone.id}-cable-jaune`, [cx, y + 0.07, z + 0.09], [w - 0.2, 0.045, 0.045], MATERIALS.marquageJaune));
    nodes.push(boite(`${zone.id}-cable-rouge`, [cx, y + 0.07, z], [w - 0.2, 0.04, 0.04], MATERIALS.afficheRouge));
    // Tiges de suspension jusqu au plafond : le chemin ne flotte plus.
    for (let i = 0; i < 5; i += 1) {
      const x = cx - w / 2 + 0.4 + i * ((w - 0.8) / 4);
      for (const dz of [-0.16, 0.16]) {
        nodes.push({
          id: `${zone.id}-chemin-tige-${i}-${dz}`,
          kind: 'cylinder',
          position: [x, (y + ROOM_HEIGHT) / 2, z + dz],
          radius: 0.014,
          height: ROOM_HEIGHT - y,
          material: MATERIALS.metalBrosse,
          static: true,
        });
      }
    }
  };
  const rayuresSol = (z: number, w: number) => {
    for (let i = 0; i < 10; i += 1) {
      nodes.push(boite(`${zone.id}-rayure-${i}`, [cx - w / 2 + 0.35 + i * (w - 0.7) / 9, 0.015, z], [0.26, 0.025, 0.11], i % 2 ? MATERIALS.marquageJaune : MATERIALS.plastiqueSombre, [0, 0.6, 0]));
    }
  };
  /** Meuble bas credenza : support credible pour cafe, radio, tele. */
  const credenza = (id: string, x: number, z: number, w: number, d: number, h = 0.9) => {
    nodes.push(
      boite(`${zone.id}-credenza-${id}`, [x, h / 2, z], [w, h, d], MATERIALS.boisFonce),
      boite(`${zone.id}-credenza-plateau-${id}`, [x, h + 0.02, z], [w + 0.06, 0.04, d + 0.06], MATERIALS.boisClair),
    );
    colliders.push(bloc(`${zone.id}-col-credenza-${id}`, [x, h / 2, z], [w + 0.1, h, d + 0.1]));
    return h + 0.04;
  };

  switch (zone.id) {
    case 'reception': {
      tapis('attente', droite - 2.0, cz + versCouloir * 0.6, 3.6, 2.6, MATERIALS.tapisTerracotta);
      tapis('entree', cx, cz + versCouloir * 3.1, 2.6, 1.8, MATERIALS.tapisBleu);
      affiche('logo', cx, 1.95, fond + versCouloir * 0.045, 1.7, 0.85, MATERIALS.afficheBleue);
      horloge(cx + largeur / 2 - 0.65, fond + versCouloir * 0.135, versCouloir);
      affiche('infos', gauche + 0.0454, 1.8, cz - versCouloir * 2.2, 1.5, 1.05, MATERIALS.afficheOrange, true);
      extincteur(droite - 0.45, cz + versCouloir * (profondeur / 2 - 0.45));
      nodes.push(
        ...suspension(`${zone.id}-suspension-a`, cx - 2.2, fond + versCouloir * 0.35, 2.3),
        ...suspension(`${zone.id}-suspension-b`, cx - 1.4, fond + versCouloir * 0.35, 2.3),
        ...suspension(`${zone.id}-suspension-c`, cx - 0.6, fond + versCouloir * 0.35, 2.3),
        boite(`${zone.id}-tele-support`, [droite - 0.13, 1.72, cz - versCouloir * 1.6], [0.08, 0.5, 0.5], MATERIALS.menuiserie),
      );
      return fusionner({ nodes, colliders }, ...piecesDetails,
        // Ecran et clavier (echelle 0,8) dans la cuvette basse gauche a
        // 0,629 m du comptoir arrondi : ecran cote fond, clavier devant Lea,
        // tous deux entierement hors du rebord sureleve a 0,904 m.
        objet(`${zone.id}-ecran-comptoir`, 'ecran', [{ position: [cx - 1.74, 0.631, fond + versCouloir * 0.225], yaw: Math.PI, echelle: 0.8 }], { kind: 'box', size: [0.55, 0.416, 0.17] }, MATERIALS.ecranAllume),
        objet(`${zone.id}-clavier-comptoir`, 'clavier', [{ position: [cx - 1.74, 0.636, fond + versCouloir * 0.366], yaw: Math.PI, echelle: 0.8 }], { kind: 'box', size: [0.45, 0.017, 0.17] }, MATERIALS.plastiqueSombre),
        objet(`${zone.id}-tele`, 'televiseur', [{ position: [droite - 0.2, 1.42, cz - versCouloir * 1.6], yaw: -Math.PI / 2 }], { kind: 'box', size: [1.4, 0.824, 0.14] }, MATERIALS.ecranAllume, { sansCollider: true }),
      );
    }
    case 'offices': {
      tapis('ilot', cx + 0.4, cz - versCouloir * 0.4, 7.6, 5.2, MATERIALS.tapisBleu);
      // Cloisons acoustiques entre ilots, hauteur d epaule assis.
      for (const [i, x] of [cx - 2.3, cx + 2.38].entries()) {
        nodes.push(boite(`${zone.id}-cloison-${i}`, [x, 0.66, cz - versCouloir * 0.95], [0.07, 0.78, 4.2], MATERIALS.lambris));
        nodes.push(boite(`${zone.id}-cloison-rail-${i}`, [x, 1.07, cz - versCouloir * 0.95], [0.1, 0.05, 4.2], MATERIALS.metalBrosse));
        // Volume de collision : sans lui, on traversait la cloison et
        // l invite de dialogue apparaissait a travers (audit visuel).
        colliders.push(bloc(`${zone.id}-col-cloison-${i}`, [x, 0.575, cz - versCouloir * 0.95], [0.1, 1.15, 4.2]));
      }
      affiche('planning', gauche + 0.0454, 1.9, cz - versCouloir * 1.8, 1.6, 1.0, MATERIALS.stratifieBlanc, true);
      affiche('affiche', cx, 1.85, fond + versCouloir * 0.045, 1.05, 1.35, MATERIALS.afficheVerte);
      horloge(cx + largeur / 2 - 0.65, fond + versCouloir * 0.135, versCouloir);
      // Copieur realiste au sol, pres de la porte, papier sur le capot.
      piecesDetails.push(
        objet(
          `${zone.id}-imprimante`,
          'imprimante',
          [{ position: [droite - 0.55, 0, cz + versCouloir * 3.45], yaw: Math.PI }],
          { kind: 'box', size: [0.99, 1.1, 0.8] },
          MATERIALS.plastiqueClair,
        ),
      );
      nodes.push(boite(`${zone.id}-imprimante-papier`, [droite - 0.55, 1.13, cz + versCouloir * 3.38], [0.42, 0.03, 0.3], MATERIALS.stratifieBlanc));
      extincteur(gauche + 0.45, cz + versCouloir * (profondeur / 2 - 0.45));
      return fusionner({ nodes, colliders }, ...piecesDetails);
    }
    case 'command-center': {
      tapis('supervision', cx, cz + versCouloir * 0.9, 7.4, 4.4, MATERIALS.tapisBleu);
      affiche('astreinte', gauche + 0.0454, 1.85, cz + versCouloir * 2.4, 1.5, 1.05, MATERIALS.afficheOrange, true);
      horloge(cx + largeur / 2 - 0.65, fond + versCouloir * 0.135, versCouloir);
      cheminCables(2.78, fond + versCouloir * 1.7, largeur - 1.6);
      nodes.push(
        ...suspension(`${zone.id}-suspension-a`, cx - 2.6, cz + versCouloir * 1.6, 2.25),
        ...suspension(`${zone.id}-suspension-b`, cx + 2.6, cz + versCouloir * 1.6, 2.25),
        boite(`${zone.id}-mur-video-fond`, [cx, 1.95, fond - versCouloir * 0.03], [largeur - 1.2, 1.5, 0.04], MATERIALS.plastiqueSombre),
      );
      return fusionner({ nodes, colliders }, ...piecesDetails);
    }
    case 'knowledge': {
      tapis('lecture', cx - 0.6, cz, 4.6, 3.8, MATERIALS.tapisVert);
      affiche('lecture-affiche', cx, 1.9, fond + versCouloir * 0.045, 1.5, 1.0, MATERIALS.afficheVerte);
      horloge(cx + largeur / 2 - 0.65, fond + versCouloir * 0.135, versCouloir);
      // Lampadaire de lecture.
      nodes.push({ id: `${zone.id}-lampadaire-base`, kind: 'cylinder', position: [gauche + 0.45, 0.02, cz + versCouloir * 3.55], radius: 0.16, height: 0.04, material: MATERIALS.metalPeintSombre, static: true });
      nodes.push({ id: `${zone.id}-lampadaire-pied`, kind: 'cylinder', position: [gauche + 0.45, 0.8, cz + versCouloir * 3.55], radius: 0.035, height: 1.6, material: MATERIALS.metalBrosse, static: true });
      nodes.push(...suspension(`${zone.id}-suspension`, cx - 1.5, cz + versCouloir * 0.4, 2.1));
      nodes.push({ id: `${zone.id}-lampadaire-abat`, kind: 'cylinder', position: [gauche + 0.45, 1.68, cz + versCouloir * 3.55], radius: 0.24, height: 0.3, material: MATERIALS.luminaire, static: true });
      // La bibliotheque realiste est integree aux rayonnages de l amenagement.
      return fusionner({ nodes, colliders }, ...piecesDetails);
    }
    case 'personal-space': {
      tapis('detente', cx, fond + versCouloir * 2.4, 3.8, 3.2, MATERIALS.tapisTerracotta);
      affiche('detente-affiche', gauche + 0.0454, 1.85, cz - versCouloir * 1.6, 1.1, 1.35, MATERIALS.afficheOrange, true);
      // Supports credibles : credenza cafe/radio contre le mur gauche,
      // meuble TV sous l ecran mural, table d appoint sous l enceinte.
      // Avant, cafe, radio et enceinte flottaient dans l air.
      credenza('cafe', gauche + 0.42, cz + versCouloir * 2.2, 0.55, 1.7, 0.86);
      credenza('tv', cx, fond + versCouloir * 0.34, 2.0, 0.42, 0.5);
      nodes.push(
        boite(`${zone.id}-tele-support`, [cx, 0.95, fond + versCouloir * 0.12], [0.5, 0.5, 0.08], MATERIALS.menuiserie),
        { id: `${zone.id}-appoint-plateau`, kind: 'cylinder', position: [droite - 0.45, 0.53, cz + versCouloir * 1.2], radius: 0.26, height: 0.04, material: MATERIALS.boisClair, static: true },
        { id: `${zone.id}-appoint-pied`, kind: 'cylinder', position: [droite - 0.45, 0.26, cz + versCouloir * 1.2], radius: 0.035, height: 0.52, material: MATERIALS.metalPeintSombre, static: true },
        { id: `${zone.id}-appoint-base`, kind: 'cylinder', position: [droite - 0.45, 0.02, cz + versCouloir * 1.2], radius: 0.17, height: 0.04, material: MATERIALS.metalPeintSombre, static: true },
        ...suspension(`${zone.id}-suspension`, cx, fond + versCouloir * 1.85, 2.05),
      );
      return fusionner({ nodes, colliders }, ...piecesDetails,
        objet(`${zone.id}-tele`, 'televiseur', [{ position: [cx, 0.54, fond + versCouloir * 0.22] }], { kind: 'box', size: [1.4, 0.824, 0.14] }, MATERIALS.ecranAllume, { sansCollider: true }),
        objet(`${zone.id}-enceinte`, 'enceinte', [{ position: [droite - 0.45, 0.55, cz + versCouloir * 1.2] }], { kind: 'box', size: [0.2, 0.26, 0.2] }, MATERIALS.plastiqueSombre),
        objet(`${zone.id}-radio`, 'radio', [{ position: [gauche + 0.45, 0.9, cz + versCouloir * 1.65], yaw: Math.PI / 2 }], { kind: 'box', size: [0.3, 0.18, 0.16] }, MATERIALS.boisClair),
      );
    }
    case 'network-room': {
      cheminCables(2.72, fond + versCouloir * 1.7, largeur - 1.8);
      rayuresSol(cz + versCouloir * 0.4, 5.4);
      affiche('schema', cx, 1.9, fond + versCouloir * 0.045, 1.35, 1.05, MATERIALS.afficheBleue);
      // Rouleaux de cable au sol (l armoire realiste est dans l amenagement).
      for (const [i, mat] of [MATERIALS.afficheBleue, MATERIALS.marquageJaune].entries()) {
        nodes.push({ id: `${zone.id}-rouleau-${i}`, kind: 'cylinder', position: [gauche + 0.4, 0.26, cz + versCouloir * (3.55 - i * 0.55)], radius: 0.26, height: 0.42, material: mat, rotation: [Math.PI / 2, 0, 0], static: true });
      }
      extincteur(droite - 0.45, cz + versCouloir * (profondeur / 2 - 0.45));
      return fusionner({ nodes, colliders }, ...piecesDetails);
    }
    case 'datacenter': {
      cheminCables(2.66, fond + versCouloir * 1.7, largeur - 1.4);
      cheminCables(2.66, fond + versCouloir * 4.16, largeur - 1.4);
      rayuresSol(fond + versCouloir * 2.4, 6.4);
      // Unites de refroidissement murales avec grilles.
      for (const [i, x] of [cx - 3.4, cx + 3.4].entries()) {
        nodes.push(boite(`${zone.id}-clim-${i}`, [x, 2.25, fond + versCouloir * 0.18], [1.9, 0.62, 0.42], MATERIALS.climPerforee));
        for (let g = 0; g < 5; g += 1) nodes.push(boite(`${zone.id}-clim-grille-${i}-${g}`, [x, 2.05 + g * 0.1, fond + versCouloir * 0.41], [1.7, 0.045, 0.03], MATERIALS.menuiserie));
      }
      affiche('consignes', gauche + 0.0454, 1.8, cz + versCouloir * 2.6, 1.4, 1.0, MATERIALS.afficheRouge, true);
      extincteur(droite - 0.45, cz + versCouloir * (profondeur / 2 - 0.45));
      return fusionner({ nodes, colliders }, ...piecesDetails);
    }
    case 'training-lab': {
      tapis('formation', cx - 0.6, cz + versCouloir * 0.6, 5.6, 4.6, MATERIALS.tapisVert);
      affiche('objectifs', cx, 1.9, fond + versCouloir * 0.045, 1.35, 1.0, MATERIALS.afficheVerte);
      horloge(cx + largeur / 2 - 0.65, fond + versCouloir * 0.135, versCouloir);
      cheminCables(2.74, fond + versCouloir * 1.7, 4.6);
      return fusionner({ nodes, colliders }, ...piecesDetails);
    }
    case 'lab-builder': {
      rayuresSol(cz + versCouloir * 2.9, 5.6);
      affiche('atelier', cx, 1.9, fond + versCouloir * 0.045, 1.35, 1.0, MATERIALS.afficheOrange);
      nodes.push(boite(`${zone.id}-panneau-outils`, [droite - 0.15, 1.6, cz], [0.06, 1.3, 2.6], MATERIALS.panneauOutils));
      for (let i = 0; i < 6; i += 1) nodes.push(boite(`${zone.id}-outil-${i}`, [droite - 0.21, 1.25 + (i % 2) * 0.55, cz - 1 + Math.floor(i / 2) * 0.95], [0.05, 0.42, 0.12], i % 2 ? MATERIALS.rougeSecurite : MATERIALS.metalBrosse));
      extincteur(gauche + 0.45, cz + versCouloir * (profondeur / 2 - 0.45));
      return fusionner({ nodes, colliders }, ...piecesDetails);
    }
    default:
      return fusionner({ nodes, colliders }, ...piecesDetails);
  }
}

/**
 * Coque du batiment : ce qui relie les pieces entre elles.
 *
 * Diagnostic du 2026-12-12 : les pieces etaient posees cote a cote avec des
 * vides de 0,5 a 1 m entre elles le long du couloir (trous ouverts sur le
 * vide), des facades exterieures en escalier (profondeurs differentes par
 * piece) et aucun toit. Le batiment se lisait comme des boites, pas comme
 * un batiment. Cette fonction bouche les vides par des volumes pleins
 * affleurants (gaines techniques), pose une dalle de sol continue, un toit
 * avec acrotere, et des poteaux d angle. Les profondeurs sont desormais
 * uniformes par aile (9 m au sud, 10 m au nord) : les facades sont alignees.
 */
function batiment(minX: number, maxX: number): Piece {
  const nodes: Scene3DNode[] = [];
  const colliders: Collider[] = [];
  const zSud = -CORRIDOR_HALF - 9;
  const zNord = CORRIDOR_HALF + 10;
  const centreX = (minX + maxX) / 2;
  const largeurBat = maxX - minX;
  const profondeurBat = zNord - zSud;
  const centreZ = (zSud + zNord) / 2;

  // Dalle de sol continue sous tout le batiment.
  nodes.push(
    boite(
      'batiment-dalle',
      [centreX, -0.16, centreZ],
      [largeurBat + 0.6, 0.22, profondeurBat + 0.6],
      MATERIALS.betonTechnique,
    ),
  );
  // Toit : dalle + acrotere peripherique. Le suffixe -ceiling le fait
  // escamoter par la vue plan, comme les plafonds des pieces.
  nodes.push(
    boite(
      'batiment-toit-ceiling',
      [centreX, ROOM_HEIGHT + 0.14, centreZ],
      [largeurBat + 0.5, 0.18, profondeurBat + 0.5],
      MATERIALS.betonTechnique,
    ),
  );
  for (const [nom, pos, taille] of [
    ['sud', [centreX, ROOM_HEIGHT + 0.42, zSud - 0.12], [largeurBat + 0.5, 0.5, 0.24]],
    ['nord', [centreX, ROOM_HEIGHT + 0.42, zNord + 0.12], [largeurBat + 0.5, 0.5, 0.24]],
    ['ouest', [minX - 0.12, ROOM_HEIGHT + 0.42, centreZ], [0.24, 0.5, profondeurBat + 0.5]],
    ['est', [maxX + 0.12, ROOM_HEIGHT + 0.42, centreZ], [0.24, 0.5, profondeurBat + 0.5]],
  ] as const) {
    nodes.push(boite(`batiment-acrotere-${nom}-ceiling`, [...pos], [...taille], MATERIALS.murClair));
  }
  // Poteaux d angle : les coins du batiment sont fermes et lisibles.
  for (const [nom, x, z] of [
    ['so', minX, zSud],
    ['se', maxX, zSud],
    ['no', minX, zNord],
    ['ne', maxX, zNord],
  ] as const) {
    nodes.push(
      boite(`batiment-poteau-${nom}`, [x, ROOM_HEIGHT / 2, z], [0.34, ROOM_HEIGHT, 0.34], MATERIALS.menuiserie),
    );
  }

  /*
   * Remplissage des vides entre pieces, par aile : un volume plein de la
   * facade couloir a la facade exterieure, affleurant des deux cotes.
   * Vu du couloir, c est un mur continu avec une porte de gaine technique ;
   * vu de l exterieur, la facade n a plus de creux.
   */
  for (const cote of ['south', 'north'] as const) {
    const zones = CAMPUS_ZONES.filter((zone) => zone.doorSide === cote).sort(
      (a, b) => a.center[0] - b.center[0],
    );
    const profondeur = cote === 'south' ? 9 : 10;
    const zCouloir = cote === 'south' ? -CORRIDOR_HALF : CORRIDOR_HALF;
    const zFacade = cote === 'south' ? zSud : zNord;
    const versCouloir = cote === 'south' ? 1 : -1;
    const bords: [number, number][] = [];
    let curseur = minX;
    for (const zone of zones) {
      const gauche = zone.center[0] - zone.size[0] / 2;
      if (gauche - curseur > 0.02) bords.push([curseur, gauche]);
      curseur = Math.max(curseur, zone.center[0] + zone.size[0] / 2);
    }
    if (maxX - curseur > 0.02) bords.push([curseur, maxX]);
    bords.forEach(([debut, fin], index) => {
      const cx = (debut + fin) / 2;
      const largeurVide = fin - debut;
      nodes.push(
        boite(
          `batiment-gaine-${cote}-${index}`,
          // Reculee de 2 cm : sa face etait confondue avec celle des
          // trumeaux voisins et scintillait dans le couloir.
          [cx, ROOM_HEIGHT / 2, (zCouloir + zFacade) / 2 - versCouloir * 0.01],
          [largeurVide, ROOM_HEIGHT, profondeur - 0.02],
          MATERIALS.murClair,
        ),
        // Porte de gaine technique sur la face couloir, quand la largeur le permet.
        boite(
          `batiment-gaine-porte-${cote}-${index}`,
          [cx, 1.05, zCouloir + versCouloir * 0.03],
          [Math.min(0.9, largeurVide * 0.8), 2.1, 0.05],
          MATERIALS.menuiserie,
        ),
        boite(
          `batiment-gaine-plinthe-${cote}-${index}`,
          [cx, 0.06, zCouloir + versCouloir * 0.015],
          [largeurVide, 0.12, 0.03],
          MATERIALS.plinthe,
        ),
      );
      colliders.push(
        bloc(
          `batiment-gaine-col-${cote}-${index}`,
          [cx, ROOM_HEIGHT / 2, (zCouloir + zFacade) / 2],
          [largeurVide, ROOM_HEIGHT, profondeur],
        ),
      );
    });
  }
  return { nodes, colliders };
}

/** Couloir de distribution, avec son sol, son plafond et son mobilier d attente. */
function couloir(minX: number, maxX: number): Piece {
  const largeur = maxX - minX;
  const centre = (minX + maxX) / 2;
  const nodes: Scene3DNode[] = [
    boite(
      'corridor-floor',
      [centre, -0.05, 0],
      [largeur, 0.1, CORRIDOR_HALF * 2],
      MATERIALS.moquetteChaude,
    ),
    boite(
      'corridor-ceiling',
      [centre, ROOM_HEIGHT, 0],
      [largeur, 0.1, CORRIDOR_HALF * 2],
      MATERIALS.plafondAcoustique,
    ),
  ];
  const colliders: Collider[] = [];

  // Pignons : au lieu d un mur noir, une baie vitree qui donne sur l exterieur.
  for (const [nom, x] of [
    ['ouest', minX],
    ['est', maxX],
  ] as const) {
    nodes.push(
      ...murPerce(
        `corridor-pignon-${nom}`,
        [x, 0, 0],
        CORRIDOR_HALF * 2,
        'z',
        [{ centre: 0, largeur: CORRIDOR_HALF * 1.55 }],
        MATERIALS.murClair,
      ),
    );
    colliders.push(
      bloc(
        `corridor-col-${nom}`,
        [x, ROOM_HEIGHT / 2, 0],
        [THICKNESS, ROOM_HEIGHT, CORRIDOR_HALF * 2],
      ),
    );
  }

  // Bandeau lumineux continu, blanc chaud, plus deux rangees de spots.
  const spots: Vec3[] = [];
  for (let x = minX + 2.5; x < maxX; x += 3.2) {
    spots.push([x, ROOM_HEIGHT - 0.12, -1.1]);
    spots.push([x, ROOM_HEIGHT - 0.12, 1.1]);
  }
  nodes.push(...luminaires('corridor', spots));

  const rng = alea(20260910);
  /*
   * Mobilier du couloir hors circulation : plantes dans les angles et sur les
   * trumeaux pleins, fontaine et extincteur realistes. Le canape et la table
   * d appoint qui bouchaient le passage pres du spawn ont disparu (l attente
   * se fait a l accueil).
   */
  const mobilier = fusionner(
    // Valide le 30 decembre 2026 : les deux extremites passent a la plante
    // haute, les deux pots intermediaires restent Potted Plant 02.
    objet(
      'corridor-plante-haute',
      'plante-pot-01',
      varier(
        [
          { position: [minX + 0.85, 0, -CORRIDOR_HALF + 0.55] },
          { position: [maxX - 0.85, 0, CORRIDOR_HALF - 0.55] },
        ],
        rng,
        { decalage: 0.05, rotation: Math.PI, echelle: 0.08 },
      ),
      { kind: 'cylinder', radius: 0.42, height: 1.336 },
      MATERIALS.feuillage,
    ),
    objet(
      'corridor-plante',
      'plante-pot',
      varier(
        [
          // Lot B : bord de l embrasure des bureaux -> trumeau plein.
          { position: [-12, 0, -CORRIDOR_HALF + 0.55] },
          { position: [8.6, 0, CORRIDOR_HALF - 0.55] },
        ],
        rng,
        { decalage: 0.05, rotation: Math.PI, echelle: 0.12 },
      ),
      { kind: 'cylinder', radius: 0.35, height: 0.84 },
      MATERIALS.feuillage,
    ),
    objet(
      'corridor-fontaine',
      'fontaine-eau',
      [{ position: [minX + 2.15, 0, CORRIDOR_HALF - 0.45], yaw: Math.PI }],
      { kind: 'box', size: [0.23, 1.0, 0.27] },
      MATERIALS.plastiqueClair,
    ),
    objet(
      'corridor-extincteur',
      'extincteur',
      [{ position: [maxX - 1.0, 0, -CORRIDOR_HALF + 0.45], yaw: 0 }],
      { kind: 'cylinder', radius: 0.14, height: 0.658 },
      MATERIALS.rougeSecurite,
    ),
    objet(
      'corridor-cadre-a',
      'cadre-aquarelle',
      [{ position: [-12.25, 1.35, -CORRIDOR_HALF + 0.07], yaw: 0 }],
      { kind: 'box', size: [0.752, 0.5, 0.033] },
      MATERIALS.boisFonce,
      { sansCollider: true },
    ),
    objet(
      'corridor-cadre-b',
      'cadre-aquarelle',
      [{ position: [10.25, 1.35, CORRIDOR_HALF - 0.07], yaw: Math.PI }],
      { kind: 'box', size: [0.752, 0.5, 0.033] },
      MATERIALS.boisFonce,
      { sansCollider: true },
    ),
    objet(
      'corridor-horloge',
      'horloge',
      [{ position: [0.25, 2.45, -CORRIDOR_HALF + 0.07], yaw: 0 }],
      { kind: 'box', size: [0.32, 0.32, 0.05] },
      MATERIALS.stratifieBlanc,
      { sansCollider: true },
    ),
  );

  /*
   * Chemin central attenue, main courante, lambris et bandeau **segmentes**
   * entre les portes : les boites continues traversaient portes, mobilier
   * et personnages (audit 2026-12-13, G4).
   */
  const decor: Scene3DNode[] = [
    boite('corridor-chemin', [centre, 0.012, 0], [largeur - 2.4, 0.024, 1.05], MATERIALS.cheminement),
    boite('corridor-chemin-lisere-a', [centre, 0.014, -0.58], [largeur - 2.4, 0.026, 0.05], MATERIALS.marquageJaune),
    boite('corridor-chemin-lisere-b', [centre, 0.014, 0.58], [largeur - 2.4, 0.026, 0.05], MATERIALS.marquageJaune),
  ];
  for (const cote of [-1, 1] as const) {
    const portes = CAMPUS_ZONES.filter(
      (zone) => (zone.doorSide === 'south' ? -1 : 1) === cote,
    )
      .map((zone) => zone.center[0])
      .sort((a, b) => a - b);
    const segments: [number, number][] = [];
    let curseur = minX + 0.4;
    for (const porte of portes) {
      segments.push([curseur, porte - DOOR_WIDTH / 2 - 0.15]);
      curseur = porte + DOOR_WIDTH / 2 + 0.15;
    }
    segments.push([curseur, maxX - 0.4]);
    segments.forEach(([debut, fin], index) => {
      if (fin - debut < 0.5) return;
      const milieu = (debut + fin) / 2;
      const longueur = fin - debut;
      decor.push(
        boite(`corridor-main-courante-${cote}-${index}`, [milieu, 0.92, cote * (CORRIDOR_HALF - 0.16)], [longueur, 0.06, 0.06], MATERIALS.boisClair),
        boite(`corridor-lambris-${cote}-${index}`, [milieu, 0.4, cote * (CORRIDOR_HALF - 0.13)], [longueur, 0.8, 0.03], MATERIALS.lambris),
        boite(`corridor-bandeau-${cote}-${index}`, [milieu, 2.86, cote * (CORRIDOR_HALF - 0.13)], [longueur, 0.14, 0.04], MATERIALS.cheminement),
      );
      // Supports de main courante.
      for (let x = debut + 0.6; x < fin - 0.3; x += 1.8) {
        decor.push(
          boite(`corridor-main-support-${cote}-${index}-${Math.round(x * 10)}`, [x, 0.92, cote * (CORRIDOR_HALF - 0.1)], [0.04, 0.04, 0.14], MATERIALS.metalBrosse),
        );
      }
    });
  }
  /*
   * Signaletique suspendue au plafond par deux tiges, double face, avec
   * lignes de texte et fleche imprimees.
   */
  const affiches = [MATERIALS.afficheBleue, MATERIALS.afficheOrange, MATERIALS.afficheVerte, MATERIALS.afficheRouge];
  for (let i = 0; i < 6; i += 1) {
    const x = minX + 5 + i * ((largeur - 10) / 5);
    decor.push(
      boite(`corridor-signal-cadre-${i}`, [x, 2.52, 0], [1.5, 0.44, 0.06], MATERIALS.menuiserie),
      boite(`corridor-signal-${i}`, [x, 2.52, 0], [1.4, 0.36, 0.07], affiches[i % 4] as MaterialSpec),
      boite(`corridor-signal-texte-${i}`, [x - 0.18, 2.58, 0], [0.8, 0.07, 0.08], MATERIALS.stratifieBlanc),
      boite(`corridor-signal-texte-b-${i}`, [x - 0.3, 2.44, 0], [0.56, 0.05, 0.08], MATERIALS.stratifieBlanc),
      boite(`corridor-signal-fleche-${i}`, [x + 0.48, 2.52, 0], [0.3, 0.09, 0.08], MATERIALS.stratifieBlanc),
    );
    for (const dx of [-0.6, 0.6]) {
      decor.push({
        id: `corridor-signal-tige-${i}-${dx}`,
        kind: 'cylinder',
        position: [x + dx, (2.74 + ROOM_HEIGHT) / 2, 0],
        radius: 0.014,
        height: ROOM_HEIGHT - 2.74,
        material: MATERIALS.metalBrosse,
        static: true,
      });
    }
  }

  return {
    nodes: [...nodes, ...mobilier.nodes, ...decor],
    colliders: [...colliders, ...mobilier.colliders],
  };
}

/**
 * Monde exterieur.
 *
 * Sans lui, le regard tombe dans le noir des qu il franchit une ouverture et le
 * batiment se lit comme une maquette flottante. Un sol, une pelouse et une ligne
 * d horizon suffisent a ancrer les fenetres dans quelque chose.
 */
function exterieur(minX: number, maxX: number, profondeurMax: number): Piece {
  const centre = (minX + maxX) / 2;
  const etendue = (maxX - minX) * 3.4;
  const nodes: Scene3DNode[] = [
    boite('exterieur-sol', [centre, -0.22, 0], [etendue, 0.4, etendue], MATERIALS.pelouse),
    boite(
      'exterieur-parvis',
      [centre, -0.18, -profondeurMax - 13],
      [etendue * 0.4, 0.4, 16],
      MATERIALS.bitume,
    ),
  ];

  /*
   * Amenagement du terrain : allee dallée, haies, lampadaires, marquages.
   * Sans ces reperes, l exterieur restait une pelouse et un rectangle de
   * bitume ; ce sont eux qui donnent l echelle quand on regarde par une baie.
   */
  const zParvis = -profondeurMax - 13;
  nodes.push(
    boite(
      'exterieur-allee',
      [centre, -0.03, -profondeurMax - 3.2],
      [5.2, 0.14, 7.5],
      MATERIALS.carrelageHall,
    ),
    boite(
      'exterieur-bordure-g',
      [centre - 2.75, 0.02, -profondeurMax - 3.2],
      [0.3, 0.28, 7.5],
      MATERIALS.betonTechnique,
    ),
    boite(
      'exterieur-bordure-d',
      [centre + 2.75, 0.02, -profondeurMax - 3.2],
      [0.3, 0.28, 7.5],
      MATERIALS.betonTechnique,
    ),
  );
  for (const [index, dx] of [-16, -9.5, 9.5, 16].entries()) {
    nodes.push(
      boite(
        `exterieur-haie-${index}`,
        [centre + dx, 0.32, -profondeurMax - 4.6],
        [5.6, 0.85, 0.9],
        MATERIALS.feuillage,
      ),
      boite(
        `exterieur-haie-sud-${index}`,
        [centre + dx, 0.32, profondeurMax + 4.6],
        [5.6, 0.85, 0.9],
        teinte(MATERIALS.feuillage, 0.88),
      ),
    );
  }
  const piecesExterieur: Piece[] = [
    objet(
      'exterieur-lampadaire',
      'lampadaire',
      [-19, -6.5, 6.5, 19].map((dx) => ({
        position: [centre + dx, 0, zParvis + 6.4] as Vec3,
        yaw: Math.PI,
      })),
      { kind: 'cylinder', radius: 0.18, height: 3.871 },
      MATERIALS.menuiserie,
      { sansCollider: true },
    ),
    objet(
      'exterieur-banc',
      'banc-exterieur',
      [-4.4, 4.4].map((dx) => ({
        position: [centre + dx, 0, -profondeurMax - 3.2] as Vec3,
        yaw: dx < 0 ? Math.PI / 2 : -Math.PI / 2,
      })),
      { kind: 'box', size: [1.17, 0.889, 0.5] },
      MATERIALS.boisFonce,
      { sansCollider: true },
    ),
    objet(
      'exterieur-arceau-velo',
      'arceau-velo',
      [{ position: [centre - 11.5, 0, zParvis + 5.2], yaw: 0 }],
      { kind: 'box', size: [1.6, 0.833, 2.2] },
      MATERIALS.metalBrosse,
      { sansCollider: true },
    ),
    objet(
      'exterieur-velo',
      'velo',
      [
        { position: [centre - 11.9, 0, zParvis + 5.0], yaw: 0.12 },
        { position: [centre - 11.0, 0, zParvis + 5.45], yaw: -0.08 },
      ],
      { kind: 'box', size: [1.75, 1.023, 0.6] },
      MATERIALS.plastiqueSombre,
      { sansCollider: true },
    ),
  ];
  // Marquages du parvis : places et passage, en peinture claire legerement surelevee.
  for (let i = 0; i < 9; i += 1) {
    nodes.push(
      boite(
        `exterieur-place-${i}`,
        [centre - 20 + i * 5, -0.005, zParvis - 2.5],
        [0.14, 0.03, 5.2],
        MATERIALS.stratifieBlanc,
      ),
    );
  }
  for (let i = 0; i < 5; i += 1) {
    nodes.push(
      boite(
        `exterieur-passage-${i}`,
        [centre - 1.8 + i * 0.9, -0.005, zParvis + 3.4],
        [0.5, 0.03, 2.6],
        MATERIALS.stratifieBlanc,
      ),
    );
  }
  /*
   * Batiments voisins : des volumes simples, mais assez loin pour donner une
   * echelle sans obstruer les baies. Trop proches, ils remplissaient chaque
   * fenetre d une masse grise et annulaient l ouverture.
   */
  const voisins: { position: Vec3; size: Vec3; facteur: number }[] = [
    { position: [minX - 46, 7, -profondeurMax - 42], size: [18, 14, 14], facteur: 0.78 },
    { position: [maxX + 44, 5.5, profondeurMax + 38], size: [16, 11, 16], facteur: 0.72 },
    { position: [centre - 10, 9, -profondeurMax - 78], size: [30, 18, 14], facteur: 0.68 },
    { position: [centre + 22, 6, profondeurMax + 66], size: [22, 12, 16], facteur: 0.74 },
  ];
  for (const [index, voisin] of voisins.entries()) {
    nodes.push(
      boite(
        `exterieur-voisin-${index}`,
        voisin.position,
        voisin.size,
        index % 2 ? MATERIALS.facadeVoisinB : MATERIALS.facadeVoisinA,
      ),
      boite(
        `exterieur-voisin-toit-${index}`,
        [voisin.position[0], voisin.position[1] + voisin.size[1] / 2 + 0.35, voisin.position[2]],
        [voisin.size[0] + 0.8, 0.7, voisin.size[2] + 0.8],
        MATERIALS.toitVoisin,
      ),
    );
  }

  // Quelques arbres : sans eux la pelouse reste une nappe verte uniforme.
  // Trottoir peripherique et chemin nord : le batiment pose sur un sol construit.
  const zSudBat = -CORRIDOR_HALF - 9;
  const zNordBat = CORRIDOR_HALF + 10;
  nodes.push(
    boite('exterieur-trottoir-sud', [centre, -0.045, zSudBat - 1.1], [maxX - minX + 4.4, 0.16, 2.2], MATERIALS.pave),
    boite('exterieur-trottoir-nord', [centre, -0.045, zNordBat + 1.1], [maxX - minX + 4.4, 0.16, 2.2], MATERIALS.pave),
    boite('exterieur-trottoir-ouest', [minX - 1.1, -0.045, (zSudBat + zNordBat) / 2], [2.2, 0.16, zNordBat - zSudBat], MATERIALS.pave),
    boite('exterieur-trottoir-est', [maxX + 1.1, -0.045, (zSudBat + zNordBat) / 2], [2.2, 0.16, zNordBat - zSudBat], MATERIALS.pave),
    boite('exterieur-chemin-nord', [centre, -0.035, zNordBat + 5.6], [4.4, 0.14, 7], MATERIALS.pave),
  );
  // Massifs fleuris le long des facades : terre, bordure, fleurs en touffes.
  const fleurs = [MATERIALS.fleurRouge, MATERIALS.fleurJaune, MATERIALS.fleurBlanche, MATERIALS.feuillageClair];
  let fleurIndex = 0;
  for (const [cote, z] of [['sud', zSudBat - 2.75], ['nord', zNordBat + 2.75]] as const) {
    for (let i = 0; i < 7; i += 1) {
      const x = minX + 3 + i * ((maxX - minX - 6) / 6);
      nodes.push(boite(`exterieur-massif-${cote}-${i}`, [x, 0.02, z], [4.6, 0.24, 1.05], MATERIALS.terre));
      for (let f = 0; f < 9; f += 1) {
        nodes.push({
          id: `exterieur-fleur-${fleurIndex++}`,
          kind: 'sphere',
          position: [x - 1.9 + f * 0.48, 0.3 + (f % 3) * 0.05, z + ((f % 2) - 0.5) * 0.5],
          radius: 0.17,
          material: fleurs[(i + f) % 4] as MaterialSpec,
          static: true,
        });
      }
    }
  }
  // Bornes lumineuses le long de l allee et totem d entree.
  for (const [i, dz] of [-1.5, -4.5, -7.5].entries()) {
    for (const dx of [-3.1, 3.1]) {
      nodes.push(
        boite(`exterieur-borne-${i}-${dx}`, [centre + dx, 0.42, zSudBat + dz], [0.16, 0.85, 0.16], MATERIALS.menuiserie),
        boite(`exterieur-borne-lumiere-${i}-${dx}`, [centre + dx, 0.8, zSudBat + dz], [0.18, 0.12, 0.18], MATERIALS.luminaire),
      );
    }
  }
  nodes.push(
    boite('exterieur-totem', [centre + 4.6, 1.5, zSudBat - 6.2], [0.85, 3.0, 0.22], MATERIALS.menuiserie),
    boite('exterieur-totem-panneau', [centre + 4.6, 2.15, zSudBat - 6.34], [0.68, 1.25, 0.05], MATERIALS.afficheBleue),
    boite('exterieur-totem-texte', [centre + 4.6, 1.95, zSudBat - 6.37], [0.5, 0.55, 0.04], MATERIALS.stratifieBlanc),
    // Auvent d entree sur l allee, cote sud.
    boite('exterieur-auvent', [centre, 3.05, zSudBat - 1.5], [6.4, 0.14, 3.2], MATERIALS.menuiserie),
    boite('exterieur-auvent-poteau-g', [centre - 2.9, 1.5, zSudBat - 2.9], [0.14, 3.0, 0.14], MATERIALS.metalBrosse),
    boite('exterieur-auvent-poteau-d', [centre + 2.9, 1.5, zSudBat - 2.9], [0.14, 3.0, 0.14], MATERIALS.metalBrosse),
  );
  // Fenetres des batiments voisins : une grille claire, pas des masses grises.
  voisins.forEach((voisin, index) => {
    const [vx, vy, vz] = voisin.position;
    const [vw, vh, vd] = voisin.size;
    const versCentreZ = vz < 0 ? 1 : -1;
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 6; c += 1) {
        nodes.push(boite(
          `exterieur-voisin-fenetre-${index}-${r}-${c}`,
          [vx - vw / 2 + 1.6 + c * ((vw - 3.2) / 5), vy - vh / 2 + 2 + r * ((vh - 3.6) / 3), vz + versCentreZ * (vd / 2 + 0.03)],
          [1.25, 1.5, 0.06],
          (r + c + index) % 3 === 0 ? MATERIALS.luminaire : MATERIALS.vitrageExterieur,
        ));
      }
    }
  });

  // Ciel habite : nuages en masses aplaties et soleil, visibles par les baies.
  const nuages: [number, number, number, number][] = [
    [centre - 34, 26, -profondeurMax - 70, 7],
    [centre + 18, 30, -profondeurMax - 85, 9],
    [centre - 8, 24, profondeurMax + 75, 8],
    [centre + 42, 28, profondeurMax + 60, 6],
    [minX - 55, 22, 0, 6],
    [maxX + 58, 25, -10, 7],
  ];
  nuages.forEach(([x, y, z, r], i) => {
    for (const [dx, dy, rr] of [[0, 0, r], [-r * 0.7, -0.6, r * 0.65], [r * 0.7, -0.4, r * 0.7]] as const) {
      nodes.push({
        id: `exterieur-nuage-${i}-${dx}`,
        kind: 'sphere',
        position: [x + dx, y + dy, z],
        radius: rr,
        material: MATERIALS.nuage,
        static: true,
      });
    }
  });
  nodes.push({
    id: 'exterieur-soleil',
    kind: 'sphere',
    position: [centre - 55, 34, -profondeurMax - 95],
    radius: 4.5,
    material: MATERIALS.soleil,
    static: true,
  });
  // Bardage colore en pied de facade et bandeau sous acrotere, cote exterieur.
  for (const [nom, z, dir] of [['sud', zSudBat, -1], ['nord', zNordBat, 1]] as const) {
    nodes.push(
      boite(`exterieur-bardage-${nom}`, [centre, 0.5, z + dir * 0.14], [maxX - minX + 0.3, 1.0, 0.06], MATERIALS.lambris),
      boite(`exterieur-bandeau-${nom}`, [centre, 2.92, z + dir * 0.14], [maxX - minX + 0.3, 0.22, 0.06], MATERIALS.cheminement),
    );
  }

  // Pins realistes recuperes, a la place des troncs a galettes vertes.
  const positionsArbres: Vec3[] = [
    [minX - 6, 0, -profondeurMax - 6],
    [maxX + 6, 0, -profondeurMax - 8],
    [minX - 8, 0, profondeurMax + 7],
    [maxX + 9, 0, profondeurMax + 5],
    [centre - 12, 0, -profondeurMax - 12],
    [centre + 14, 0, -profondeurMax - 10],
    [minX - 14, 0, 2],
    [maxX + 15, 0, -3],
    [centre - 20, 0, profondeurMax + 11],
    [centre + 21, 0, profondeurMax + 9],
    [centre - 24, 0, -profondeurMax - 5],
    [centre + 25, 0, profondeurMax + 4],
  ];
  piecesExterieur.push(
    objet(
      'exterieur-arbre',
      'arbre-pin',
      positionsArbres.map((position, index) => ({
        position,
        yaw: index * 0.9,
        echelle: 0.85 + (index % 4) * 0.12,
      })),
      { kind: 'cylinder', radius: 1.1, height: 5 },
      MATERIALS.feuillageFonce,
      { sansCollider: true },
    ),
  );
  for (const [index, [x, , z]] of positionsArbres.entries()) {
    nodes.push(
      boite(`exterieur-arbre-pied-${index}`, [x, 0.05, z], [1.3, 0.1, 1.3], MATERIALS.terre),
    );
  }

  return fusionner({ nodes, colliders: [] }, ...piecesExterieur);
}

/**
 * Espace marchable du campus, calcule une fois.
 *
 * Il est construit a partir des memes volumes de collision que ceux que
 * rencontre le joueur : personne ne peut donc marcher la ou le joueur se
 * cognerait. C est cette verite partagee qui manquait, et son absence laissait
 * des personnages enfonces dans les cloisons.
 */
let navigationCache: Navigation | undefined;

export function campusNavigation(): Navigation {
  if (navigationCache) return navigationCache;
  const scene = buildCampusScene({ avecPersonnages: false });
  const minX = Math.min(...CAMPUS_ZONES.map((zone) => zone.center[0] - zone.size[0] / 2));
  const maxX = Math.max(...CAMPUS_ZONES.map((zone) => zone.center[0] + zone.size[0] / 2));

  const zones: ZoneMarchable[] = CAMPUS_ZONES.map((zone) => ({
    min: [zone.center[0] - zone.size[0] / 2, zone.center[2] - zone.size[1] / 2],
    max: [zone.center[0] + zone.size[0] / 2, zone.center[2] + zone.size[1] / 2],
  }));
  // Le couloir relie les pieces : sans lui, aucun trajet inter-zones n existe.
  zones.push({ min: [minX, -CORRIDOR_HALF], max: [maxX, CORRIDOR_HALF] });
  // Les embrasures, sinon une porte n est jamais franchissable.
  for (const zone of CAMPUS_ZONES) {
    const versCouloir = zone.doorSide === 'south' ? 1 : -1;
    const zPorte = zone.center[2] + versCouloir * (zone.size[1] / 2);
    zones.push({
      min: [zone.center[0] - DOOR_WIDTH / 2 + 0.2, Math.min(zPorte, zPorte - versCouloir * 0.6)],
      max: [zone.center[0] + DOOR_WIDTH / 2 - 0.2, Math.max(zPorte, zPorte - versCouloir * 0.6)],
    });
  }

  navigationCache = new Navigation({ colliders: scene.colliders, zones });
  return navigationCache;
}

export interface CampusOptions {
  highlightZoneIds?: readonly string[];
  /** Permet de decrire le batiment seul, pour les verifications de decor. */
  avecPersonnages?: boolean;
}

/** Retire les doublons geometriques exacts (mur partage x=-2,5 entre
 * Bureaux et Commandement) : deux surfaces confondues scintillent. */
export function dedoublonner(nodes: readonly Scene3DNode[]): Scene3DNode[] {
  const vus = new Set<string>();
  return nodes.filter((node) => {
    if (node.interactive !== undefined || node.model !== undefined || node.instances !== undefined) {
      return true;
    }
    const cle = [
      node.kind,
      node.position.join(','),
      (node.size ?? []).join(','),
      (node.rotation ?? []).join(','),
      node.radius ?? '',
      node.height ?? '',
      JSON.stringify(node.material),
    ].join('|');
    if (vus.has(cle)) return false;
    vus.add(cle);
    return true;
  });
}

export function buildCampusScene(options: CampusOptions = {}): Scene3D {
  const nodes: Scene3DNode[] = [];
  const colliders: Collider[] = [];
  const anchors: Scene3D['anchors'] = [];

  const minX = Math.min(...CAMPUS_ZONES.map((zone) => zone.center[0] - zone.size[0] / 2));
  const maxX = Math.max(...CAMPUS_ZONES.map((zone) => zone.center[0] + zone.size[0] / 2));
  const profondeurMax = Math.max(
    ...CAMPUS_ZONES.map((zone) => Math.abs(zone.center[2]) + zone.size[1] / 2),
  );

  const mondeExterieur = exterieur(minX, maxX, profondeurMax);
  nodes.push(...mondeExterieur.nodes);
  colliders.push(...mondeExterieur.colliders);

  const coqueBatiment = batiment(minX, maxX);
  nodes.push(...coqueBatiment.nodes);
  colliders.push(...coqueBatiment.colliders);

  const distribution = couloir(minX, maxX);
  nodes.push(...distribution.nodes);
  colliders.push(...distribution.colliders);

  for (const zone of CAMPUS_ZONES) {
    const coque = enveloppe(zone);
    const meubles = fusionner(amenagement(zone), detailsZone(zone));
    nodes.push(...coque.nodes, ...meubles.nodes, ...pointsDInteraction(zone));
    colliders.push(...coque.colliders, ...meubles.colliders);

    anchors.push({
      id: `anchor-${zone.id}`,
      label: zone.name,
      position: [
        zone.center[0],
        DOOR_HEIGHT + 0.32,
        zone.center[2] +
          (zone.doorSide === 'south' ? zone.size[1] / 2 + 0.2 : -zone.size[1] / 2 - 0.2),
      ],
      targetId: zone.id,
    });
  }

  // Les gens arrivent apres le decor : ils ne doivent jamais etre fusionnes.
  if (options.avecPersonnages !== false) {
    const monde = buildNpcNodes();
    nodes.push(...monde.nodes);
    colliders.push(...monde.colliders);
  }

  const highlight = new Set(options.highlightZoneIds ?? []);
  for (const node of nodes) {
    if (node.interactive?.kind === 'sign' && highlight.has(node.interactive.targetId)) {
      const zone = zoneById(node.interactive.targetId);
      node.material = {
        ...node.material,
        emissive: zone?.accent ?? [0.3, 0.6, 0.9],
        emissiveIntensity: 0.85,
      };
    }
    /*
     * Vue plan : plafonds, luminaires, suspensions, poutres et chemins de
     * cables sont escamotes, sinon des lignes flottent au-dessus des pieces.
     */
    if (
      node.id.endsWith('-ceiling') ||
      node.id.includes('-luminaire') ||
      node.id.includes('-suspension') ||
      node.id.includes('-poutre') ||
      node.id.includes('-chemin-') ||
      node.id.includes('-cable-') ||
      node.id.startsWith('corridor-signal')
    ) {
      node.planMasque = true;
    }
  }

  /*
   * Les plafonds sont escamotes par la vue d ensemble : ils doivent rester
   * designables un par un, donc ils echappent au regroupement.
   */
  const compacts = compacter(dedoublonner(nodes), {
    preserver: (node) =>
      (node.id.endsWith('-ceiling') && !node.id.includes('acrotere')) ||
      node.model !== undefined ||
      node.id.includes('-battant-') ||
      node.id.includes('-poignee-'),
  });

  return {
    id: 'campus-neo-systems',
    // Ciel de jour : ce qu on voit par les fenetres et au bout du couloir.
    background: [0.4, 0.68, 0.93],
    fog: { color: [0.74, 0.84, 0.94], near: 70, far: 260 },
    nodes: compacts,
    lights: [
      /*
       * Lumiere du jour dominante, plus un appoint interieur chaud.
       *
       * Les quatre lumieres precedentes etaient toutes froides, dont deux
       * ponctuelles en cyan pur : aucune source chaude n existait dans la scene.
       */
      {
        kind: 'hemisphere',
        color: [0.82, 0.88, 0.98],
        // Rebond du sol vers les plafonds : sans lui, tout ce qui regarde vers
        // le bas reste noir, y compris un plafond peint en blanc.
        groundColor: [0.85, 0.82, 0.76],
        intensity: 1.55,
      },
      {
        kind: 'directional',
        color: [1, 0.94, 0.82],
        intensity: 1.6,
        position: [-26, 22, -18],
      },
      {
        kind: 'point',
        color: [1, 0.9, 0.78],
        intensity: 17,
        position: [minX + 9, 2.7, 0],
        range: 24,
      },
      {
        kind: 'point',
        color: [1, 0.9, 0.78],
        intensity: 17,
        position: [maxX - 9, 2.7, 0],
        range: 24,
      },
      ...CAMPUS_ZONES.map((zone) => {
        const ambiance = AMBIANCES[zone.ambiance];
        return {
          kind: 'point' as const,
          color: ambiance.lumiere,
          intensity: ambiance.intensite,
          position: [zone.center[0], ambiance.hauteurLuminaire, zone.center[2]] as Vec3,
          range: Math.max(zone.size[0], zone.size[1]) * 1.4,
        };
      }),
    ],
    colliders,
    anchors,
  };
}

/** Point d apparition : ouest du couloir, regard vers l est, pour voir l enfilade. */
export const CAMPUS_SPAWN: Vec3 = [-20, 1.65, 0];

/** Orientation initiale : le couloir se deploie selon l axe des abscisses. */
export const CAMPUS_SPAWN_YAW = Math.PI / 2;

export function zoneById(id: string): CampusZone | undefined {
  return CAMPUS_ZONES.find((zone) => zone.id === id);
}

/**
 * Zone occupee par un point donne, ou `undefined` dans le couloir.
 *
 * Sert a savoir ou se trouve reellement le visiteur, pour adapter ce qu il
 * entend. Le calcul est purement geometrique : le rendu n a pas a le connaitre.
 */
export function zoneAt(position: Vec3): CampusZone | undefined {
  return CAMPUS_ZONES.find(
    (zone) =>
      Math.abs(position[0] - zone.center[0]) <= zone.size[0] / 2 &&
      Math.abs(position[2] - zone.center[2]) <= zone.size[1] / 2,
  );
}

/**
 * Point d entree dans une piece : juste au-dela du seuil, tourne vers le fond.
 *
 * Franchir une porte faisait quitter la 3D pour un ecran classique. On peut
 * desormais aussi entrer pour de bon, et se retrouver dans la piece, face a ce
 * qu elle contient.
 */
export function zoneEntryPoint(zone: CampusZone): { position: Vec3; yaw: number } {
  const versCouloir = zone.doorSide === 'south' ? 1 : -1;
  const zPorte = zone.center[2] + versCouloir * (zone.size[1] / 2);
  const position: Vec3 = [zone.center[0], 1.65, zPorte - versCouloir * 1.2];

  /*
   * On arrive face au coeur de la piece, legerement vers le fond : viser le
   * premier point d interaction collait le regard sur un panneau acoustique
   * ou un poste lateral, et la piece entiere echappait au premier coup d oeil.
   */
  const cible: Vec3 = [zone.center[0], 1.65, zone.center[2] - versCouloir * 1.6];
  const dx = cible[0] - position[0];
  const dz = cible[2] - position[2];
  return { position, yaw: Math.atan2(dx, dz) };
}

/**
 * Position d observation d une zone.
 *
 * Le point de vue se tient dans l embrasure et regarde vers le fond de la
 * piece. Se placer dans le couloir ne montrait rien : la largeur de circulation
 * est inferieure au recul necessaire, et la camera finissait dans le mur d en
 * face.
 */
export function zoneViewpoint(zone: CampusZone): { position: Vec3; target: Vec3 } {
  const versCouloir = zone.doorSide === 'south' ? 1 : -1;
  const zPorte = zone.center[2] + versCouloir * (zone.size[1] / 2);
  return {
    position: [zone.center[0], 1.72, zPorte - versCouloir * 0.2],
    target: [zone.center[0], 1.2, zone.center[2] - versCouloir * (zone.size[1] / 2 - 1)],
  };
}
