import type { QualityProfile } from './capabilities.ts';

/**
 * Description de scene tridimensionnelle, independante de toute bibliotheque graphique.
 *
 * Le code metier et les modules ne manipulent que ces structures : changer de moteur
 * revient a ecrire une autre implementation de `Renderer3D`, sans toucher au reste.
 */

export type Vec3 = readonly [number, number, number];

export interface MaterialSpec {
  /** Couleur de base en composantes lineaires 0..1. */
  color: Vec3;
  metallic?: number;
  roughness?: number;
  /** Couleur emise ; sert notamment aux temoins lumineux. */
  emissive?: Vec3;
  emissiveIntensity?: number;
  opacity?: number;
  /**
   * Motif procedural genere par le moteur : casse les aplats et porte le
   * detail (tissage, veinage, brossage) sans geometrie supplementaire.
   * Le motif est tuilable sans couture et repete selon la taille reelle.
   */
  /**
   * Texte imprime sur la surface (enseigne, plaque de salle). Dessine par
   * le moteur dans la couleur du materiau ; sans DOM, la surface reste unie.
   */
  text?: string;
  texture?:
    | 'grain'
    | 'beton'
    | 'dalles'
    | 'parquet'
    | 'moquette'
    | 'bois'
    | 'tissu'
    | 'metal'
    | 'pelouse'
    | 'bitume'
    | 'plafond'
    | 'perfore'
    | 'ecran'
    | 'feuillage';
}

export type GeometryKind = 'box' | 'plane' | 'cylinder' | 'tube' | 'sphere';

export interface InteractiveSpec {
  /** Nature de l element, pour que l interface sache quoi proposer. */
  kind: 'zone' | 'asset' | 'port' | 'cable' | 'door' | 'sign' | 'workstation' | 'rack' | 'npc';
  /** Identifiant de l objet metier correspondant (zone, equipement, port...). */
  targetId: string;
  label: string;
  /** Description lue par les technologies d assistance. */
  description?: string;
  /**
   * Verbe propose quand le joueur s en approche : « Utiliser », « Ouvrir ».
   * Sans lui, l invite ne saurait pas quoi annoncer.
   */
  verbe?: string;
}

/**
 * Modele importe attache a un noeud.
 *
 * Le noeud conserve sa geometrie primitive : elle sert de repli si le fichier
 * n arrive pas, de version simplifiee a distance, et de volume de collision.
 * Une silhouette credible ne doit jamais etre une condition de fonctionnement.
 */
export interface ModelRef {
  /** Identifiant dans le registre d assets. */
  assetId: string;
  /** Rotation propre du modele, en plus de celle du noeud. */
  yaw?: number;
  /** Ajustement d echelle autour de la hauteur declaree par le registre. */
  echelle?: number;
  /** Nom d animation a jouer, pour les modeles animes. */
  animation?: string;
  /** Modele deplacable a l execution (siege occupe, battant de porte). */
  pilotable?: boolean;
  /**
   * Correction verticale a appliquer au modele.
   *
   * Une primitive est centree sur elle-meme, alors qu un modele importe est
   * ancre a sa base : sans cette correction, le modele flotte de la moitie de
   * la hauteur de la primitive qu il remplace.
   */
  offsetY?: number;
}

export interface Scene3DNode {
  id: string;
  kind: GeometryKind;
  /** Silhouette reelle, chargee a la demande. La primitive reste le repli. */
  model?: ModelRef;
  position: Vec3;
  rotation?: Vec3;
  size?: Vec3;
  radius?: number;
  height?: number;
  /** Points du tube, pour les cables de brassage. */
  path?: Vec3[];
  material: MaterialSpec;
  /** Transformations d instances, seize flottants par instance. */
  instances?: Float32Array;
  /** Couleurs d instances, quatre flottants par instance. */
  instanceColors?: Float32Array;
  interactive?: InteractiveSpec;
  visible?: boolean;
  /** Distance au-dela de laquelle une version simplifiee est utilisee. */
  lodDistance?: number;
  /** Un noeud statique n est jamais recalcule entre deux images. */
  static?: boolean;
  /** Masque en vue plan : plafonds, luminaires, poutres, chemins de cables. */
  planMasque?: boolean;
}

export interface LightSpec {
  kind: 'hemisphere' | 'directional' | 'point';
  color: Vec3;
  /**
   * Couleur renvoyee par le sol, pour une lumiere hemispherique.
   *
   * C est elle qui eclaire toutes les faces tournees vers le bas. Sa valeur
   * etait figee a un gris quasi noir, ce qui rendait chaque plafond noir quelle
   * que soit la couleur qu on lui donnait.
   */
  groundColor?: Vec3;
  intensity: number;
  position?: Vec3;
  direction?: Vec3;
  range?: number;
}

/** Volume de collision : le joueur ne traverse pas les murs ni les baies. */
export interface Collider {
  id: string;
  min: Vec3;
  max: Vec3;
}

export interface Scene3D {
  id: string;
  background: Vec3;
  fog?: { color: Vec3; near: number; far: number };
  nodes: Scene3DNode[];
  lights: LightSpec[];
  colliders: Collider[];
  /** Ancres de l habillage pedagogique, projetees en DOM par l interface. */
  anchors: { id: string; label: string; position: Vec3; targetId?: string }[];
}


/**
 * Element manipulable le plus pertinent depuis un point de vue.
 *
 * Un objet ne devient proposable que si le joueur en est proche et qu il le
 * regarde : sans le second critere, l invite changerait sans arret de cible
 * dans une piece meublee.
 */
/** Position reelle d un noeud, qu il soit pose directement ou instancie. */
function positionEffective(node: Scene3DNode): Vec3 {
  const matrices = node.instances;
  if (!matrices || matrices.length < 16) return node.position;
  return [matrices[12] ?? 0, matrices[13] ?? 0, matrices[14] ?? 0];
}

export function interactionLaPlusProche(
  nodes: readonly Scene3DNode[],
  oeil: Vec3,
  regard: Vec3,
  portee = 2.6,
  options: {
    /** Positions courantes des elements mobiles (personnages en deplacement). */
    positionsCourantes?: ReadonlyMap<string, Vec3>;
    /** Volumes de collision : on ne propose rien a travers un mur. */
    colliders?: readonly Collider[];
    /**
     * Cible deja proposee a l image precedente : elle garde un bonus, pour
     * que l invite ne bascule pas entre deux cibles voisines pendant le
     * freinage du joueur (Parler a Lea devenait Utiliser son poste avant
     * meme qu on ait pu appuyer sur la touche, e2e presence humaine).
     */
    cibleActuelle?: { targetId: string; kind: string } | undefined;
  } = {},
): Scene3DNode | undefined {
  const norme = Math.hypot(regard[0], regard[2]) || 1;
  const dirX = regard[0] / norme;
  const dirZ = regard[2] / norme;

  let meilleur: { node: Scene3DNode; score: number } | undefined;
  for (const node of nodes) {
    const interaction = node.interactive;
    if (!interaction) continue;
    if (
      interaction.kind !== 'workstation' &&
      interaction.kind !== 'rack' &&
      interaction.kind !== 'npc'
    ) {
      continue;
    }
    if (node.visible === false) continue;

    /*
     * Un noeud instancie porte sa position dans sa matrice, pas dans son champ
     * `position`, qui vaut alors l origine du monde. Lire le mauvais champ
     * rendait les personnages impossibles a aborder : ils etaient tous
     * consideres comme situes au point zero.
     */
    /*
     * Un personnage qui marche n est plus a sa position de depart : sans la
     * position courante, on pouvait lui parler la ou il n est plus, et pas la
     * ou il se tient (audit 2026-12-13).
     */
    const emplacement = options.positionsCourantes?.get(node.id) ?? positionEffective(node);
    const dx = emplacement[0] - oeil[0];
    const dz = emplacement[2] - oeil[2];
    /*
     * On aborde quelqu un de plus loin qu on ne saisit une souris : imposer la
     * meme distance obligerait a se coller aux gens pour leur parler.
     */
    const atteinte = interaction.kind === 'npc' ? portee * 1.5 : portee;
    const distance = Math.hypot(dx, dz);
    if (distance > atteinte || distance < 0.05) continue;

    // Produit scalaire : 1 signifie droit devant, 0 sur le cote.
    const alignement = (dx / distance) * dirX + (dz / distance) * dirZ;
    if (alignement < 0.55) continue;

    /*
     * Pas d interaction a travers un mur, une cloison ou une baie fermee.
     * Pour un personnage, on teste la tete et la taille : l invite
     * « Parler a » apparaissait derriere une cloison acoustique, dont le
     * rail depasse a peine la hauteur d epaules assis. Les meubles bas
     * (bureau, comptoir, hauteur <= 1,12 m) ne bloquent pas la taille :
     * on parle legitimement a Lea par-dessus son comptoir.
     */
    if (options.colliders) {
      const bloque =
        interaction.kind === 'npc'
          ? segmentBloque(oeil, [emplacement[0], 1.45, emplacement[2]], options.colliders) ||
            segmentBloque(
              oeil,
              [emplacement[0], 0.65, emplacement[2]],
              options.colliders.filter((collider) => collider.max[1] > 1.12),
            )
          : segmentBloque(oeil, [emplacement[0], oeil[1], emplacement[2]], options.colliders);
      if (bloque) continue;
    }

    /*
     * La distance est rapportee a la portee commune, pas a l atteinte de
     * chacun : diviser par l atteinte donnait aux personnages (3,9 m) un
     * bonus systematique sur les postes (2,6 m). Thomas assis derriere son
     * ecran masquait ainsi son propre poste tout le long de l allee des
     * Bureaux : l invite proposait « Parler a » la ou l on regardait
     * l ecran, et « Utiliser » n apparaissait que dans une fenetre etroite
     * de position et d angle (e2e « travailler sur place » en timeout,
     * runs CI n°62 et 63). L atteinte longue des personnages reste une
     * condition d eligibilite, pas une priorite.
     */
    const dejaProposee =
      options.cibleActuelle?.targetId === interaction.targetId &&
      options.cibleActuelle?.kind === interaction.kind;
        /*
     * A proximite immediate, la personne prime sur son poste : l invite
     * console preemptait « Parler a Nadia » alors qu on etait devant elle.
     * Le bonus ne s applique qu a moins de 1,8 m, pour ne pas masquer le
     * poste de Thomas ou Camille depuis l allee (e2e travailler sur place).
     */
    const bonusPersonne = interaction.kind === 'npc' && distance < 1.8 ? 0.15 : 0;
    const score = alignement - distance / portee + (dejaProposee ? 0.2 : 0) + bonusPersonne;
    if (!meilleur || score > meilleur.score) meilleur = { node, score };
  }
  return meilleur?.node;
}

export type CameraMode = 'first-person' | 'third-person' | 'inspection' | 'tactical';

export interface CameraState {
  mode: CameraMode;
  position: Vec3;
  target: Vec3;
  fov: number;
  /** Duree de transition souhaitee, en millisecondes. */
  transitionMs?: number;
}

export interface PickHit {
  nodeId: string;
  interactive?: InteractiveSpec;
  /** Point d impact dans la scene, utile pour poser un reticule. */
  point: Vec3;
  distance: number;
}

export interface RenderStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
}

/** Modification legere appliquee entre deux images, sans reconstruire la scene. */
export interface NodePatch {
  id: string;
  visible?: boolean;
  material?: Partial<MaterialSpec>;
  position?: Vec3;
  instanceColors?: Float32Array;
  /** Mise en evidence contextuelle : contour et surbrillance. */
  highlighted?: boolean;
}

export interface Renderer3D {
  mount(canvas: HTMLCanvasElement): Promise<void>;
  setScene(scene: Scene3D): void;
  applyPatches(patches: readonly NodePatch[]): void;
  setCamera(state: CameraState): void;
  setQuality(profile: QualityProfile): void;
  resize(): void;
  start(): void;
  stop(): void;
  /** Suspend le dessin (un poste Linux ouvert a besoin du processeur). */
  setPause?(pause: boolean): void;
  /** Coupe ou remet l etalonnage cinema (touche G). */
  setEtalonnage?(actif: boolean): void;
  pick(clientX: number, clientY: number): PickHit | undefined;
  /** Projette un point de la scene en coordonnees d ecran, pour l habillage DOM. */
  project(position: Vec3): { x: number; y: number; visible: boolean };
  stats(): RenderStats;
  /** Dimensions reelles d un objet, apres chargement des modeles. */
  mesurer?(nodeId: string): { largeur: number; hauteur: number; profondeur: number } | undefined;
  /** Deplace un modele pilotable et ajuste son animation en fondu. */
  deplacerModele?(
    nodeId: string,
    position: Vec3,
    orientation: number,
    animation?: string,
    tache?: string,
  ): void;
  dispose(): void;
}

/**
 * Deplace un point en respectant les volumes de collision.
 *
 * Le test est **balaye** et non ponctuel : on compare la position de depart et
 * celle d arrivee sur chaque axe. Un simple test du point d arrivee laisserait
 * traverser un mur fin des que le pas est plus grand que son epaisseur, ce qui
 * arrive des qu on court ou que la cadence chute.
 *
 * Le traitement axe par axe produit naturellement le glissement le long des murs.
 */
/**
 * Le segment a-b traverse-t-il un volume de collision ?
 *
 * Sert aux etiquettes de zones et aux interactions : sans ce test, les noms
 * des pieces s affichaient a travers les murs et on pouvait saisir un poste
 * depuis la piece voisine. Un volume qui contient le point vise (le bureau
 * du poste qu on veut utiliser) ne bloque pas : on exclut les volumes dont
 * l interieur contient l arrivee, elargie de 12 cm.
 */
export function segmentBloque(
  a: Vec3,
  b: Vec3,
  colliders: readonly Collider[],
  margeArrivee = 0.12,
): boolean {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  for (const collider of colliders) {
    if (
      b[0] > collider.min[0] - margeArrivee &&
      b[0] < collider.max[0] + margeArrivee &&
      b[2] > collider.min[2] - margeArrivee &&
      b[2] < collider.max[2] + margeArrivee &&
      collider.max[1] > 0.4
    ) {
      continue;
    }
    // Intersection segment / boite (slab), parametree de 0 a 1.
    let tMin = 0;
    let tMax = 1;
    let touche = true;
    for (let axe = 0; axe < 3; axe += 1) {
      const origine = a[axe] as number;
      const direction = d[axe] as number;
      const bas = collider.min[axe] as number;
      const haut = collider.max[axe] as number;
      if (Math.abs(direction) < 1e-9) {
        if (origine < bas || origine > haut) {
          touche = false;
          break;
        }
      } else {
        let t1 = (bas - origine) / direction;
        let t2 = (haut - origine) / direction;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) {
          touche = false;
          break;
        }
      }
    }
    // Un contact tout au debut (on est colle au mur) ne bloque pas la vue.
    if (touche && tMax > 0.04 && tMin < 0.98) return true;
  }
  return false;
}

function sweepAxis(
  current: Vec3,
  next: number,
  axis: 0 | 2,
  colliders: readonly Collider[],
  radius: number,
): number {
  const start = current[axis];
  if (next === start) return next;
  const other = axis === 0 ? 2 : 0;
  let result = next;

  for (const collider of colliders) {
    /*
     * Le corps entier compte, pas seulement l oeil : le test se faisait a
     * 1,65 m, donc bureaux, comptoirs et tables (tous sous 1,2 m) etaient
     * traversables. On teste le segment vertical du corps, de 10 cm a la
     * hauteur de l oeil : un obstacle qui recoupe ce segment bloque, un
     * linteau au-dessus de la tete ou un tapis au sol ne bloque pas.
     */
    const basCorps = Math.min(0.1, current[1]);
    if (collider.max[1] < basCorps + 0.05 || collider.min[1] > current[1] + 0.1) continue;
    const minOther = collider.min[other] - radius;
    const maxOther = collider.max[other] + radius;
    if (current[other] <= minOther || current[other] >= maxOther) continue;

    const minAxis = collider.min[axis] - radius;
    const maxAxis = collider.max[axis] + radius;
    // Deja a l interieur : on ne bloque pas, sinon on resterait coince.
    if (start > minAxis && start < maxAxis) continue;

    if (next > start && start <= minAxis && result > minAxis) result = minAxis;
    if (next < start && start >= maxAxis && result < maxAxis) result = maxAxis;
  }
  return result;
}

export function resolveCollisions(
  from: Vec3,
  to: Vec3,
  colliders: readonly Collider[],
  radius = 0.35,
): Vec3 {
  if (colliders.length === 0) return to;
  const x = sweepAxis(from, to[0], 0, colliders, radius);
  const afterX: Vec3 = [x, to[1], from[2]];
  const z = sweepAxis(afterX, to[2], 2, colliders, radius);
  return Number.isFinite(x) && Number.isFinite(z) ? [x, to[1], z] : from;
}

/** Interpolation douce utilisee pour les transitions de camera. */
export function easeInOut(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5 ? 2 * clamped * clamped : 1 - (-2 * clamped + 2) ** 2 / 2;
}

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
