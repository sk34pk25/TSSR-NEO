import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { assetById, type AssetSpec } from './asset-registry.ts';
import { naturaliserApparencePersonnage } from './apparence-personnages.ts';
import {
  boucheQuiParle,
  clignement,
  regardAuRepos,
  regardVise,
  respiration,
  sourire,
} from './vivacite.ts';
import { degradeProfile, type QualityProfile } from './capabilities.ts';
import { horizonFromBackground, skyGradient } from './sky.ts';
import { ChaineCinema } from './post-traitement.ts';
import {
  easeInOut,
  lerpVec3,
  type CameraState,
  type MaterialSpec,
  type NodePatch,
  type PickHit,
  type RenderStats,
  type Renderer3D,
  type Scene3D,
  segmentBloque,
  type Scene3DNode,
  type Vec3,
} from './scene3d.ts';

/**
 * Couleur declaree en sRGB (les valeurs du registre de materiaux sont des
 * composantes 0..255 divisees par 255) convertie dans l espace de travail.
 * Sans conversion, tout etait delave : les composantes etaient lues comme
 * lineaires, donc affichees bien plus claires que prevu.
 */
function couleur(composantes: Vec3): THREE.Color {
  return new THREE.Color().setRGB(
    composantes[0],
    composantes[1],
    composantes[2],
    THREE.SRGBColorSpace,
  );
}

/**
 * Implementation Three.js de l abstraction de rendu.
 *
 * Choix documente dans docs/adr/0002-choix-du-moteur-3d.md, apres mesure.
 * C est le seul fichier du depot qui importe une bibliotheque graphique.
 */
/**
 * Chargeur de modeles.
 *
 * Trois exigences le gouvernent. Un modele absent ou illisible ne doit jamais
 * empecher la scene de fonctionner : la primitive reste visible a sa place.
 * Un modele demande deux fois n est telecharge qu une fois. Et la taille reelle
 * du fichier n a aucune importance : c est la hauteur declaree dans le registre
 * qui fixe l echelle, parce que deux bibliotheques n emploient pas la meme unite.
 */
class ChargeurDeModeles {
  private readonly loader = new GLTFLoader();

  private readonly cache = new Map<string, Promise<THREE.Object3D | undefined>>();
  private readonly animations = new Map<string, THREE.AnimationClip[]>();
  private readonly racines: THREE.Object3D[] = [];
  private detruit = false;

  constructor(private readonly base: string) {
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  /** Modele pret a l emploi, normalise et centre selon son ancrage. */
  charger(assetId: string): Promise<THREE.Object3D | undefined> {
    const enCours = this.cache.get(assetId);
    if (enCours) return enCours;
    const asset = assetById(assetId);
    if (!asset) return Promise.resolve(undefined);

    const promesse = new Promise<THREE.Object3D | undefined>((resolve) => {
      this.loader.load(
        `${this.base}assets/3d/${asset.fichier}`,
        (gltf) => {
          if (this.detruit) {
            // Arrive apres destruction : on libere au lieu de repeupler une
            // scene morte.
            libererRacine(gltf.scene);
            resolve(undefined);
            return;
          }
          const racine = gltf.scene;
          normaliser(racine, asset);
          this.racines.push(racine);
          if (gltf.animations.length > 0) this.animations.set(assetId, gltf.animations);
          resolve(racine);
        },
        undefined,
        () => {
          /*
           * Un modele qui n arrive pas laisse la primitive en place, mais
           * l echec n est pas mis en cache pour toujours : un hoquet reseau
           * ne doit pas condamner l objet jusqu au rechargement de la page.
           */
          console.warn(`Modele 3D indisponible : ${asset.fichier}`);
          this.cache.delete(assetId);
          resolve(undefined);
        },
      );
    });
    this.cache.set(assetId, promesse);
    return promesse;
  }

  clips(assetId: string): THREE.AnimationClip[] {
    return this.animations.get(assetId) ?? [];
  }

  /** Libere geometries, materiaux et textures des modeles en cache. */
  dispose(): void {
    this.detruit = true;
    for (const racine of this.racines) libererRacine(racine);
    this.racines.length = 0;
    this.cache.clear();
    this.animations.clear();
  }
}

/** Libere geometries, materiaux et textures d un modele importe. */
function libererRacine(racine: THREE.Object3D): void {
  racine.traverse((objet) => {
    const mesh = objet as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const materiaux = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const materiau of materiaux) {
      if (!materiau) continue;
      for (const valeur of Object.values(materiau)) {
        if (valeur instanceof THREE.Texture) valeur.dispose();
      }
      materiau.dispose();
    }
  });
}

/**
 * Ramene un modele a sa taille reelle et pose son origine au bon endroit.
 *
 * Sans cette etape, un meuble issu d une bibliotheque arrive a une echelle
 * arbitraire et avec une origine placee au hasard : au centre, au sommet, ou
 * a un coin. Le resultat serait un decor de tailles incoherentes flottant
 * au-dessus du sol.
 */
function normaliser(racine: THREE.Object3D, asset: AssetSpec): void {
  const boite = new THREE.Box3().setFromObject(racine);
  const taille = new THREE.Vector3();
  boite.getSize(taille);
  const reference = asset.hauteurSource ?? taille.y;
  if (reference > 0.0001) racine.scale.setScalar(asset.hauteur / reference);

  const apres = new THREE.Box3().setFromObject(racine);
  const centre = new THREE.Vector3();
  apres.getCenter(centre);
  racine.position.x -= centre.x;
  racine.position.z -= centre.z;
  if (asset.ancrage === 'sol') racine.position.y -= apres.min.y;
  else if (asset.ancrage === 'plafond') racine.position.y -= apres.max.y;
  else racine.position.y -= centre.y;
}

/**
 * Cube unitaire aux aretes adoucies.
 *
 * Une part importante de l aspect « dessine a la regle » vient des aretes
 * parfaitement vives : dans la realite, aucune arete n est infiniment fine, et
 * c est le mince liseré de lumiere qui les longe qui donne son relief a un
 * objet. Cette geometrie remplace la boite standard partout ou le decor est
 * regroupe, donc sur la quasi-totalite du gros oeuvre et du mobilier.
 *
 * Le chanfrein est volontairement petit : on cherche a casser un reflet, pas a
 * arrondir des meubles.
 */
export function cubeAdouci(chanfrein = 0.02, segments = 2): THREE.BufferGeometry {
  const forme = new THREE.Shape();
  const demi = 0.5 - chanfrein;
  forme.moveTo(-demi, -0.5);
  forme.lineTo(demi, -0.5);
  forme.quadraticCurveTo(0.5, -0.5, 0.5, -demi);
  forme.lineTo(0.5, demi);
  forme.quadraticCurveTo(0.5, 0.5, demi, 0.5);
  forme.lineTo(-demi, 0.5);
  forme.quadraticCurveTo(-0.5, 0.5, -0.5, demi);
  forme.lineTo(-0.5, -demi);
  forme.quadraticCurveTo(-0.5, -0.5, -demi, -0.5);

  const geometrie = new THREE.ExtrudeGeometry(forme, {
    depth: 1 - chanfrein * 2,
    bevelEnabled: true,
    bevelThickness: chanfrein,
    bevelSize: chanfrein,
    bevelSegments: segments,
    curveSegments: segments,
    steps: 1,
  });
  // L extrusion part de zero en profondeur : on recentre sur l origine.
  geometrie.translate(0, 0, -(0.5 - chanfrein));
  /*
   * Le biseau deborde du contour de chanfrein de chaque cote en x/y :
   * sans normalisation la boite reelle faisait 1,05 fois la taille
   * demandee, les surfaces voisines se chevauchaient et scintillaient.
   */
  const debord = 0.5 / (0.5 + chanfrein);
  geometrie.scale(debord, debord, 1);
  geometrie.computeVertexNormals();
  return geometrie;
}

/**
 * Parametres d une boite non unitaire aux aretes adoucies (refonte v4).
 *
 * Les boites posees une a une (plateaux, caissons, ecrans, livres...)
 * gardaient des aretes parfaitement vives, heterogenes avec le gros
 * oeuvre compacte chanfreine : c est l aspect « objets anguleux non
 * textures » signale. Le rayon reste petit (12 mm au plus, 18 % de la
 * plus petite dimension) : on casse le reflet, on n arrondit pas le
 * mobilier. La taille est quantifiee a 5 mm pour que le cache de
 * geometries partage les tailles voisines au lieu d en creer une par
 * noeud. Exclues : les plaques de moins de 25 mm d epaisseur (affiches,
 * dalles d ecran, decalques), ou l arrondi mangerait la piece, les
 * micro-objets de moins de 20 mm, et le rendu logiciel, ou la boite
 * simple reste la regle (le processeur dessine tout).
 */
export interface ParametresBoiteArrondie {
  taille: [number, number, number];
  rayon: number;
  segments: number;
}

export function parametresBoiteArrondie(
  size: Vec3,
  quality: QualityProfile['quality'],
  renduLogiciel: boolean,
): ParametresBoiteArrondie | undefined {
  const dims = [Math.abs(size[0]), Math.abs(size[1]), Math.abs(size[2])];
  const minDim = Math.min(...dims);
  const maxDim = Math.max(...dims);
  if (renduLogiciel || minDim < 0.025 || maxDim < 0.02) return undefined;
  const quantifier = (valeur: number): number =>
    Math.max(0.025, Math.round(valeur / 0.005) * 0.005);
  const taille: [number, number, number] = [
    quantifier(dims[0] as number),
    quantifier(dims[1] as number),
    quantifier(dims[2] as number),
  ];
  return {
    taille,
    rayon: Math.min(0.012, Math.min(...taille) * 0.18),
    segments: quality === 'performance' ? 1 : 2,
  };
}

/**
 * Segments des geometries courbes selon le rayon reel (refonte v4).
 *
 * Avant : 8 segments des que le profil n etait pas « quality », donc un
 * pot de plante de 44 cm de diametre etait un octogone en balanced, le
 * profil par defaut. Le nombre suit maintenant le rayon : les petits
 * pieds restent economes, les grosses pieces cessent d etre facettees.
 * Le profil performance garde ses valeurs basses, le rendu logiciel
 * aussi (il passe par performance).
 */
export function segmentsGeometrieCourbe(
  kind: 'cylinder' | 'sphere' | 'tube',
  rayon: number,
  quality: QualityProfile['quality'],
): { radial: number; hauteur: number } {
  const r = Math.max(0, rayon);
  if (kind === 'tube') {
    // Cables de brassage : le rayon est minuscule, c est le profil qui
    // decide ; 4 cotes lisaient comme un fil de fer carre.
    const radial =
      quality === 'ultra' ? 12 : quality === 'quality' ? 10 : quality === 'balanced' ? 8 : 5;
    return { radial, hauteur: quality === 'performance' ? 8 : 20 };
  }
  const [base, pente, plafond] =
    quality === 'ultra'
      ? [24, 40, 48]
      : quality === 'quality'
        ? [18, 36, 40]
        : quality === 'balanced'
          ? [12, 28, 28]
          : [8, 12, 14];
  const radial = Math.min(plafond, Math.max(base, Math.round(base + r * pente)));
  return { radial, hauteur: Math.max(6, Math.round(radial * 0.66)) };
}

/** Deux etats de camera decrivent-ils le meme cadrage ? */
function memeCadrage(a: CameraState, b: CameraState): boolean {
  const proche = (u: readonly number[], v: readonly number[]): boolean =>
    u.every((valeur, index) => Math.abs(valeur - (v[index] ?? 0)) < 0.001);
  return (
    a.mode === b.mode &&
    Math.abs(a.fov - b.fov) < 0.001 &&
    proche(a.position, b.position) &&
    proche(a.target, b.target)
  );
}

/** Alias de clips : le code parle idle/walk/sit/emote-*, les GLB externes varient. */
const ALIAS_CLIPS: Record<string, string[]> = {
  idle: ['idle', 'Idle', 'IDLE', 'repos'],
  walk: ['walk', 'Walk', 'WALK', 'marche'],
  // 'Sit' est le clip assis tenu des personnages Rocketbox ; 'SitStand'
  // (s asseoir puis se lever) ne doit jamais etre boucle tel quel.
  sit: ['sit', 'Sit', 'assis'],
  talk: ['talk', 'Talk', 'discussion'],
  'emote-yes': ['emote-yes', 'yes', 'wave', 'Wave', 'coucou'],
  'emote-no': ['emote-no', 'no', 'non'],
};

export function trouverClip(
  clips: readonly THREE.AnimationClip[],
  nom: string,
): THREE.AnimationClip | undefined {
  const direct = THREE.AnimationClip.findByName(clips as THREE.AnimationClip[], nom);
  if (direct) return direct;
  for (const alias of ALIAS_CLIPS[nom] ?? []) {
    const clip = THREE.AnimationClip.findByName(clips as THREE.AnimationClip[], alias);
    if (clip) return clip;
  }
  const minuscule = nom.toLowerCase();
  return clips.find((clip) => clip.name.toLowerCase() === minuscule);
}

/**
 * Textures procedurales refaites : motifs plus grands, tuilables sans
 * couture, grain a faible amplitude.
 *
 * L ancienne version dessinait sur un canvas des milliers de points a
 * fort contraste (alpha jusqu a 0,42) poses au hasard : a la repetition,
 * les bords ne se rejoignaient pas et le grain fin scintillait des que
 * la camera bougeait. Ici chaque motif est une fonction periodique de
 * (u, v) — frequences entieres et bruit de valeur a reseau boucle — donc
 * le bord droit prolonge exactement le bord gauche, et le detail est
 * porte par la texture (tissage, veinage, joints) plutot que par de la
 * geometrie supplementaire.
 *
 * La meme fonction produit une hauteur : on en derive une carte de
 * normales et une carte de rugosite legeres, appliquees hors profil
 * performance (ou le Lambert ne garde que la couleur, sans echantillon
 * supplementaire par fragment).
 */
export type TextureProceduraleKind = NonNullable<MaterialSpec['texture']>;

/** Taille reelle couverte par une tuile, en metres, selon le motif. */
const MOTIF_METRES: Record<TextureProceduraleKind, number> = {
  grain: 1.4,
  dalles: 1.0, // quatre dalles de 50 cm
  plafond: 1.2, // quatre dalles acoustiques de 60 cm
  // huit lames de 15 cm : un platelage reel, pas quatre lames geantes
  parquet: 1.2,
  beton: 2.4, // deux banches de 1,2 m
  bois: 1.0,
  tissu: 0.45,
  metal: 0.7,
  pelouse: 2.6,
  bitume: 2.6,
  moquette: 2.0, // quatre dalles de moquette de 50 cm
  perfore: 0.2, // huit trous par tuile : pas de 25 mm, celui des pegboards
  ecran: 0.35,
  feuillage: 0.9,
};

/** Repetition d un motif sur une surface de dimensions reelles donnees. */
export function repetitionTexture(
  kind: TextureProceduraleKind,
  dimensions: readonly [number, number],
): [number, number] {
  const motif = MOTIF_METRES[kind];
  /*
   * Repetition fractionnaire (refonte v4) : l arrondi a l entier
   * etirait ou ecrasait le motif jusqu a 50 % sur les petites surfaces
   * (un plateau de 1,5 m en bois recevait 2 tuiles comprimees, un
   * caisson de 0,42 m une tuile etiree), d ou des objets voisins aux
   * echelles de texture incompatibles. Le plancher a 0,15 evite le
   * motif geant sur les micro-surfaces ; la quantification au
   * vingtieme borne le nombre de clones de texture et de materiaux.
   */
  const repeter = (dimension: number): number => {
    const brut = Math.max(0.15, Math.min(24, Math.abs(dimension) / motif));
    return Math.round(brut * 20) / 20;
  };
  return [repeter(dimensions[0]), repeter(dimensions[1])];
}

/** Bruit de valeur periodique : le reseau boucle, donc la tuile aussi. */
function bruitPeriodique(u: number, v: number, cellules: number, graine: number): number {
  const hachage = (x: number, y: number): number => {
    let h = (x * 374761393 + y * 668265263 + graine * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const x = u * cellules;
  const y = v * cellules;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const adoucir = (t: number): number => t * t * (3 - 2 * t);
  const sx = adoucir(fx);
  const sy = adoucir(fy);
  const boucle = (n: number): number => ((n % cellules) + cellules) % cellules;
  const a = hachage(boucle(x0), boucle(y0));
  const b = hachage(boucle(x0 + 1), boucle(y0));
  const c = hachage(boucle(x0), boucle(y0 + 1));
  const d = hachage(boucle(x0 + 1), boucle(y0 + 1));
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Bruit fractal periodique, trois octaves de frequences entieres. */
function fbm(u: number, v: number, cellules: number, graine: number): number {
  return (
    bruitPeriodique(u, v, cellules, graine) * 0.55 +
    bruitPeriodique(u, v, cellules * 2, graine + 7) * 0.3 +
    bruitPeriodique(u, v, cellules * 4, graine + 13) * 0.15
  );
}

const borner = (valeur: number, bas = 0, haut = 1): number =>
  Math.max(bas, Math.min(haut, valeur));

/**
 * Distance a la ligne de joint la plus proche, sur une grille reguliere.
 * `largeur` est la demi-largeur du joint dans l unite de la tuile : sans
 * elle, un joint de 1,2 cm convenait aux dalles de 1 m mais faisait 2,4 cm
 * sur la moquette de 2 m et 3 cm sur les lames de parquet.
 */
function joint(coord: number, divisions: number, largeur = 0.012): number {
  const f = (coord * divisions) % 1;
  const distance = Math.min(f, 1 - f) / divisions;
  // Joint de quelques millimetres a l echelle de la tuile, bord adouci.
  return borner(1 - distance / largeur);
}

/**
 * Luminance et hauteur d un motif en (u, v), periodiques de periode 1.
 * Luminance proche de 1 : la texture multiplie la couleur du materiau,
 * elle ne doit ni l assombrir ni crier.
 */
export function valeurMotif(
  kind: TextureProceduraleKind,
  u: number,
  v: number,
): { luminance: number; hauteur: number } {
  const uu = u - Math.floor(u);
  const vv = v - Math.floor(v);
  switch (kind) {
    case 'dalles':
    case 'plafond': {
      /*
       * Refonte matiere (2026-12-29) : les joints et l ecart entre dalles
       * etaient noyes sous un bruit de +-3 %. De loin, un sol carrele
       * se lisait donc comme un aplat beige. Le joint passe a -42 % de
       * luminance et chaque dalle recoit sa propre nuance : la trame se
       * lit des le seuil de la piece, sans devenir un damier.
       */
      const divisions = 2;
      const tuile = (Math.floor(uu * divisions) + Math.floor(vv * divisions)) % 2;
      const lignes = Math.max(joint(uu, divisions, 0.007), joint(vv, divisions, 0.007));
      const moucheture = bruitPeriodique(uu, vv, 24, 9) - 0.5;
      let luminance =
        0.9 +
        (tuile === 0 ? 0.05 : -0.035) +
        (fbm(uu, vv, 6, 3) - 0.5) * 0.14 +
        moucheture * 0.06;
      let hauteur = 0.78 + fbm(uu, vv, 8, 5) * 0.22;
      if (kind === 'plafond') {
        // Perforations acoustiques regulieres, bouclees sur la tuile.
        const px = (uu * 12) % 1 - 0.5;
        const py = (vv * 12) % 1 - 0.5;
        const trou = borner(1 - Math.hypot(px, py) / 0.22);
        luminance -= trou * 0.14;
        hauteur -= trou * 0.3;
      }
      luminance -= lignes * 0.42;
      hauteur -= lignes * 0.9;
      return { luminance: borner(luminance, 0.4, 1), hauteur: borner(hauteur) };
    }
    case 'parquet':
    case 'bois': {
      /*
       * Lames de parquet et de bois : veinage plus franc (x1,6), teinte
       * propre a chaque lame et joints sombres. Le parquet compte huit
       * lames par tuile de 1,2 m, soit 15 cm de large : la largeur d une
       * lame de chene, pas d une traverse.
       */
      const lames = kind === 'parquet' ? 8 : 1;
      const lame = Math.floor(vv * lames);
      const decalage = kind === 'parquet' ? (lame * 0.37 + (lame % 2) * 0.5) % 1 : 0;
      const bout = kind === 'parquet' ? joint(uu + decalage, 1, 0.003) : 0;
      const separateur = kind === 'parquet' ? joint(vv, lames, 0.003) : 0;
      // Veines le long de u : frequence entiere en v, deformation periodique.
      const deformation = fbm(uu, vv, 3, 11) * 1.7;
      const veine =
        Math.sin(2 * Math.PI * (vv * (kind === 'parquet' ? 24 : 12) + deformation + lame * 0.61)) *
          0.58 +
        Math.sin(2 * Math.PI * (vv * 44 + deformation * 2.3)) * 0.26;
      // Chaque lame a sa propre teinte, stable et periodique (huit lames).
      const teinteLame = kind === 'parquet' ? Math.round((bruitPeriodique(lame / lames, 0.5, lames, 23) - 0.5) * 100) / 100 : 0;
      let luminance =
        0.9 + veine * 0.135 + (fbm(uu, vv, 4, 17) - 0.5) * 0.1 + teinteLame * 0.09;
      if (kind === 'parquet') luminance += lame % 2 === 0 ? 0.018 : -0.018;
      luminance -= Math.max(bout, separateur) * 0.45;
      const hauteur = borner(0.74 + veine * 0.16 - Math.max(bout, separateur) * 0.85);
      return { luminance: borner(luminance, 0.4, 1), hauteur };
    }
    case 'moquette': {
      /*
       * Dalles de moquette : la fibre seule ne se lit qu a 1 m. A trois
       * metres on ne voyait qu un tapis uniforme. La trame des dalles de
       * 50 cm (quatre par tuile de 2 m) et le sens de pose alterné (trame
       * plus sombre une dalle sur deux) donnent l echelle, comme dans un
       * vrai open space.
       */
      const divisions = 4;
      const tuile = (Math.floor(uu * divisions) + Math.floor(vv * divisions)) % 2;
      const lignes = Math.max(joint(uu, divisions, 0.0035), joint(vv, divisions, 0.0035));
      const fibre = bruitPeriodique(uu, vv, 96, 53) - 0.5;
      const boucle = fbm(uu, vv, 8, 59) - 0.5;
      return {
        luminance: borner(
          0.93 + fibre * 0.24 + boucle * 0.15 + (tuile === 0 ? 0.022 : -0.022) - lignes * 0.18,
          0.45,
          1,
        ),
        hauteur: borner(0.62 + fibre * 0.4 + boucle * 0.24 - lignes * 0.32),
      };
    }
    case 'tissu': {
      // Tissage toile : fils alternes, frequence entiere donc tuilable.
      const chaine = Math.sin(2 * Math.PI * uu * 26);
      const trame = Math.sin(2 * Math.PI * vv * 26);
      const tissage = chaine * trame;
      const luminance =
        0.92 + tissage * 0.075 + (fbm(uu, vv, 5, 23) - 0.5) * 0.07;
      return {
        luminance: borner(luminance, 0.6, 1),
        hauteur: borner(0.55 + tissage * 0.45),
      };
    }
    case 'metal': {
      // Brossage horizontal : lignes fines selon v, bouclees.
      const lignes = bruitPeriodique(0.5, vv, 96, 29) - 0.5;
      const reflets = fbm(uu, vv, 3, 31) - 0.5;
      return {
        luminance: borner(0.94 + lignes * 0.13 + reflets * 0.06, 0.62, 1),
        hauteur: borner(0.6 + lignes * 0.55),
      };
    }
    case 'pelouse': {
      const touffes = fbm(uu, vv, 7, 37);
      const brins = bruitPeriodique(uu, vv, 72, 41) - 0.5;
      return {
        luminance: borner(0.86 + (touffes - 0.5) * 0.4 + brins * 0.2, 0.4, 1),
        hauteur: borner(touffes * 0.8 + brins * 0.3),
      };
    }
    case 'bitume': {
      const fond = fbm(uu, vv, 6, 43);
      const granulat = bruitPeriodique(uu, vv, 56, 47);
      const eclat = granulat > 0.82 ? (granulat - 0.82) * 1.1 : 0;
      return {
        luminance: borner(0.88 + (fond - 0.5) * 0.24 + eclat, 0.42, 1),
        hauteur: borner(fond * 0.7 + granulat * 0.3),
      };
    }
    case 'perfore': {
      // Tole perforee des baies, climatisations et panneaux d outils :
      // trous en quinconce, huit par tuile. Le decalage d une demi-maille
      // une ligne sur deux reste periodique (huit lignes par tuile).
      const lignes = 8;
      const rangee = Math.floor(vv * lignes);
      const px = (uu * lignes + (rangee % 2) * 0.5) % 1 - 0.5;
      const py = (vv * lignes) % 1 - 0.5;
      const trou = borner(1 - Math.hypot(px, py) / 0.3);
      const brossage = bruitPeriodique(0.5, vv, 64, 61) - 0.5;
      return {
        luminance: borner(0.96 + brossage * 0.04 - trou * trou * 0.62, 0.25, 1),
        hauteur: borner(0.85 - trou * trou * 0.85),
      };
    }
    case 'ecran': {
      /*
       * Contenu d ecran : bandeau haut, colonne laterale, lignes de
       * texte de largeurs variees et un bloc graphique. La luminance
       * module aussi l emission (emissiveMap), donc les lignes
       * brillent et le fond reste sombre, comme un vrai moniteur.
       * Tout est fonction de frequences entieres ou de seuils sur
       * (u, v) : la tuile boucle sans couture.
       */
      const fond = 0.42 + fbm(uu, vv, 3, 67) * 0.1;
      let luminance = fond;
      let hauteur = 0.5;
      if (vv > 0.88) luminance = 0.78; // bandeau de titre
      else if (uu < 0.18) luminance = 0.58; // colonne de navigation
      else {
        const ligne = Math.floor(vv * 14);
        const dansLigne = (vv * 14) % 1;
        // Largeur pseudo-aleatoire mais stable par ligne.
        const largeur = 0.35 + bruitPeriodique(ligne / 14, 0.5, 14, 71) * 0.55;
        if (dansLigne > 0.35 && dansLigne < 0.75 && uu > 0.24 && uu < 0.24 + largeur * 0.68) {
          luminance = 0.95;
        }
        // Bloc graphique en bas a droite.
        if (uu > 0.62 && vv < 0.3) {
          const barre = Math.floor(uu * 12);
          const niveau = 0.08 + bruitPeriodique(barre / 12, 0.25, 12, 73) * 0.18;
          if (vv < niveau) luminance = 0.88;
        }
      }
      hauteur = 0.5 + (luminance - fond) * 0.2;
      return { luminance: borner(luminance, 0.2, 1), hauteur: borner(hauteur) };
    }
    case 'feuillage': {
      /*
       * Haies et plantes : masses de feuilles, pas la pelouse rase
       * reutilisee avant, qui donnait des blocs verts lisses. Deux
       * echelles de bruit periodique : les touffes et les feuilles.
       */
      const touffes = fbm(uu, vv, 5, 79);
      const feuilles = bruitPeriodique(uu, vv, 36, 83);
      const eclat = feuilles > 0.78 ? (feuilles - 0.78) * 0.7 : 0;
      return {
        luminance: borner(
          0.72 + (touffes - 0.5) * 0.42 + (feuilles - 0.5) * 0.3 + eclat,
          0.35,
          1,
        ),
        hauteur: borner(touffes * 0.65 + feuilles * 0.45),
      };
    }
    case 'beton': {
      /*
       * Beton coule des locaux techniques : deux banches par tuile de
       * 2,4 m (1,2 m de haut), lignes de reprise sombres, trous de
       * banche en quinconce et grain mineral. C est ce qui distingue un
       * mur beton d un mur peint, sans photographie.
       */
      const mineral = fbm(uu, vv, 10, 91);
      const nuances = fbm(uu, vv, 3, 97) - 0.5;
      const rangee = Math.floor(vv * 2);
      const reprise = joint(vv, 2, 0.006);
      const hx = (uu * 4 + (rangee % 2) * 0.5) % 1 - 0.5;
      const hy = (vv * 2) % 1 - 0.5;
      const trou = borner(1 - Math.hypot(hx, hy * 2) / 0.2);
      return {
        luminance: borner(
          0.9 + nuances * 0.18 + (mineral - 0.5) * 0.14 - reprise * 0.3 - trou * trou * 0.38,
          0.42,
          1,
        ),
        hauteur: borner(0.72 + (mineral - 0.5) * 0.3 - reprise * 0.6 - trou * trou * 0.4),
      };
    }
    default: {
      // Grain de peinture / plastique : ondulation large et grain fin.
      // Amplitude relevee (2026-12-29) : a +-4 % l enduit restait un
      // aplat, meme de pres. Le plancher est garde a 0,82 pour ne pas
      // creer de points sombres sur les grands murs clairs.
      const ondulation = fbm(uu, vv, 4, 53);
      const fin = bruitPeriodique(uu, vv, 48, 59) - 0.5;
      return {
        luminance: borner(0.94 + (ondulation - 0.5) * 0.13 + fin * 0.06, 0.82, 1),
        hauteur: borner(ondulation),
      };
    }
  }
}

/** Teinte legere par motif, multipliee a la couleur du materiau. */
const TEINTE_MOTIF: Record<TextureProceduraleKind, readonly [number, number, number]> = {
  grain: [1, 1, 1],
  beton: [1, 1, 1.01],
  dalles: [1, 1, 1.01],
  plafond: [1, 1, 1],
  parquet: [1.02, 0.99, 0.93],
  bois: [1.02, 0.99, 0.93],
  tissu: [1, 1, 1.01],
  metal: [0.99, 1, 1.02],
  pelouse: [0.95, 1.03, 0.94],
  bitume: [0.99, 1, 1.02],
  moquette: [1, 1, 1.01],
  perfore: [0.99, 1, 1.01],
  ecran: [0.92, 0.98, 1],
  feuillage: [0.94, 1.03, 0.92],
};

/** Force du relief derive, selon le motif. */
const RELIEF_MOTIF: Record<TextureProceduraleKind, number> = {
  grain: 0.35,
  beton: 1.3,
  dalles: 1.6,
  plafond: 1.4,
  parquet: 1.1,
  bois: 0.7,
  tissu: 0.9,
  metal: 0.3,
  pelouse: 1.1,
  bitume: 1.0,
  moquette: 0.8,
  perfore: 1.8,
  ecran: 0.25,
  feuillage: 1.6,
};

export interface TexturesProcedurales {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

function textureDonnees(donnees: Uint8Array<ArrayBuffer>, taille: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(donnees, taille, taille);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  // Trilineaire : sans mipmaps filtres, les motifs lointains scintillent.
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  return texture;
}

/**
 * Genere les trois cartes d un motif en une passe. Aucun canvas : les
 * pixels sont calcules, donc identiques partout et testables sans DOM.
 */
export function texturesProcedurales(
  kind: TextureProceduraleKind,
  taille = 256,
): TexturesProcedurales {
  const couleur = new Uint8Array(taille * taille * 4);
  const normales = new Uint8Array(taille * taille * 4);
  const rugosite = new Uint8Array(taille * taille * 4);
  const hauteurs = new Float32Array(taille * taille);
  const teinte = TEINTE_MOTIF[kind];
  for (let y = 0; y < taille; y += 1) {
    for (let x = 0; x < taille; x += 1) {
      const { luminance, hauteur } = valeurMotif(kind, x / taille, y / taille);
      const index = y * taille + x;
      hauteurs[index] = hauteur;
      const o = index * 4;
      couleur[o] = Math.round(borner(luminance * teinte[0]) * 255);
      couleur[o + 1] = Math.round(borner(luminance * teinte[1]) * 255);
      couleur[o + 2] = Math.round(borner(luminance * teinte[2]) * 255);
      couleur[o + 3] = 255;
      // Rugosite : les creux (joints, tissage) sont plus mats que les plats.
      const rugueux = Math.round(borner(0.97 - hauteur * 0.13) * 255);
      rugosite[o] = rugueux;
      rugosite[o + 1] = rugueux;
      rugosite[o + 2] = rugueux;
      rugosite[o + 3] = 255;
    }
  }
  const force = RELIEF_MOTIF[kind];
  for (let y = 0; y < taille; y += 1) {
    for (let x = 0; x < taille; x += 1) {
      const gauche = hauteurs[y * taille + ((x - 1 + taille) % taille)] ?? 0;
      const droite = hauteurs[y * taille + ((x + 1) % taille)] ?? 0;
      const bas = hauteurs[((y - 1 + taille) % taille) * taille + x] ?? 0;
      const haut = hauteurs[((y + 1) % taille) * taille + x] ?? 0;
      const nx = -(droite - gauche) * force;
      const ny = -(haut - bas) * force;
      const norme = Math.hypot(nx, ny, 1);
      const o = (y * taille + x) * 4;
      normales[o] = Math.round((nx / norme) * 127.5 + 127.5);
      normales[o + 1] = Math.round((ny / norme) * 127.5 + 127.5);
      normales[o + 2] = Math.round((1 / norme) * 127.5 + 127.5);
      normales[o + 3] = 255;
    }
  }
  const map = textureDonnees(couleur, taille);
  map.colorSpace = THREE.SRGBColorSpace;
  return {
    map,
    normalMap: textureDonnees(normales, taille),
    roughnessMap: textureDonnees(rugosite, taille),
  };
}

/**
 * Dimensions reelles (u, v) d un noeud, pour repeter le motif a la bonne
 * echelle. Les groupes compactes portent leur taille dans les matrices :
 * on prend la mediane echantillonnee, compromis entre les longs murs et
 * les petits elements qui partagent le meme materiau.
 */
export function dimensionsNoeud(node: Scene3DNode): [number, number] {
  const depuisTaille = (taille: Vec3): [number, number] => [
    Math.abs(taille[0]),
    node.kind === 'plane' ? Math.abs(taille[2]) : Math.max(Math.abs(taille[2]), Math.abs(taille[1]) * 0.75),
  ];
  if (node.instances && node.size?.[0] === 1 && node.size[1] === 1 && node.size[2] === 1) {
    const total = node.instances.length / 16;
    const pas = Math.max(1, Math.floor(total / 129));
    const us: number[] = [];
    const vs: number[] = [];
    for (let i = 0; i < total; i += pas) {
      const m = node.instances;
      const sx = Math.hypot(m[i * 16] ?? 0, m[i * 16 + 2] ?? 0);
      const sy = Math.abs(m[i * 16 + 5] ?? 0);
      const sz = Math.hypot(m[i * 16 + 8] ?? 0, m[i * 16 + 10] ?? 0);
      us.push(sx);
      vs.push(Math.max(sz, sy * 0.75));
    }
    const mediane = (valeurs: number[]): number => {
      const triees = [...valeurs].sort((a, b) => a - b);
      return triees[Math.floor(triees.length / 2)] ?? 1;
    };
    return [mediane(us), mediane(vs)];
  }
  if (node.size) return depuisTaille(node.size);
  if (node.radius !== undefined) {
    return [node.radius * 2, node.height ?? node.radius * 2];
  }
  return [1, 1];
}

/**
 * Un element fin pose contre une surface (affiche, tapis, cheminement,
 * ecran) : son plan est quasi confondu avec celui du support, d ou le
 * scintillement en mouvement. Il recoit un polygonOffset vers la camera.
 */
export function estDecalque(node: Scene3DNode): boolean {
  let dims: number[];
  if (node.instances && node.size?.[0] === 1 && node.size[1] === 1 && node.size[2] === 1) {
    const total = node.instances.length / 16;
    const pas = Math.max(1, Math.floor(total / 129));
    const mins: number[] = [];
    const maxs: number[] = [];
    for (let i = 0; i < total; i += pas) {
      const m = node.instances;
      const echelles = [
        Math.hypot(m[i * 16] ?? 0, m[i * 16 + 2] ?? 0),
        Math.abs(m[i * 16 + 5] ?? 0),
        Math.hypot(m[i * 16 + 8] ?? 0, m[i * 16 + 10] ?? 0),
      ];
      mins.push(Math.min(...echelles));
      maxs.push(Math.max(...echelles));
    }
    const mediane = (valeurs: number[]): number => {
      const triees = [...valeurs].sort((a, b) => a - b);
      return triees[Math.floor(triees.length / 2)] ?? 0;
    };
    dims = [mediane(mins), mediane(maxs)];
    return (dims[0] ?? 1) <= 0.045 && (dims[1] ?? 0) >= 0.25;
  }
  if (!node.size) return false;
  dims = node.size.map((valeur) => Math.abs(valeur));
  return Math.min(...dims) <= 0.045 && Math.max(...dims) >= 0.25;
}

/**
 * Regle une texture (importee ou procedurale) contre le scintillement :
 * anisotropie du profil et filtrage trilineaire. Ne reteleverse que si
 * le reglage change reellement, les textures etant partagees.
 */
export function reglerTexture(
  texture: THREE.Texture,
  anisotropie: number,
  dejaReglees?: WeakMap<THREE.Texture, number>,
): void {
  if (dejaReglees?.get(texture) === anisotropie) return;
  texture.anisotropy = anisotropie;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  dejaReglees?.set(texture, anisotropie);
}

/** Applique le reglage anti-scintillement a toutes les textures d un materiau. */
export function reglerTexturesMateriau(
  materiau: THREE.Material,
  anisotropie: number,
  dejaReglees?: WeakMap<THREE.Texture, number>,
): void {
  for (const valeur of Object.values(materiau)) {
    if (valeur instanceof THREE.Texture) reglerTexture(valeur, anisotropie, dejaReglees);
  }
}

/**
 * Conversion performance d un materiau importe en Lambert.
 *
 * Conserve ce qui fait la silhouette et la lisibilite : couleur, carte,
 * emission, transparence, et surtout alphaTest et vertexColors — sans
 * eux, le feuillage en cartes alpha devenait des rectangles pleins et
 * les modeles a couleurs de sommets perdaient leurs teintes.
 */
export function convertirEnLambert(
  materiau: THREE.Material,
  cache?: WeakMap<THREE.Material, THREE.MeshLambertMaterial>,
): THREE.Material {
  if (!(materiau instanceof THREE.MeshStandardMaterial)) return materiau;
  const existant = cache?.get(materiau);
  if (existant) return existant;
  const lambert = new THREE.MeshLambertMaterial({
    color: materiau.color,
    map: materiau.map,
    emissive: materiau.emissive,
    emissiveMap: materiau.emissiveMap,
    emissiveIntensity: materiau.emissiveIntensity,
    transparent: materiau.transparent,
    opacity: materiau.opacity,
    alphaMap: materiau.alphaMap,
    alphaTest: materiau.alphaTest,
    vertexColors: materiau.vertexColors,
    side: materiau.side,
    flatShading: materiau.flatShading,
    polygonOffset: materiau.polygonOffset,
    polygonOffsetFactor: materiau.polygonOffsetFactor,
    polygonOffsetUnits: materiau.polygonOffsetUnits,
    depthWrite: materiau.depthWrite,
    depthTest: materiau.depthTest,
  });
  lambert.name = materiau.name;
  cache?.set(materiau, lambert);
  return lambert;
}

/**
 * Harmonise un materiau importe avec le decor procedural (refonte v4).
 *
 * Les modeles recuperes arrivaient avec envMapIntensity a 1 (contre
 * 0,38 pour tout le procedural), des rugosites parfois proches de zero
 * et des couleurs saturees d origine : poses cote a cote, ils ne
 * semblaient pas appartenir au meme batiment. On ramene donc
 * l environnement a 0,38, on plancher la rugosite a 0,35 et on
 * desature la couleur d environ 12 % vers un neutre chaud de meme
 * luminance. L emission n est pas touchee (temoins, ecrans importes).
 * Idempotent : les materiaux importes sont partages entre clones et
 * reprepares a chaque scene, la desaturation ne doit pas composer.
 */
export function harmoniserMateriauImporte(materiau: THREE.Material): void {
  if (materiau.userData.harmoniseV4 === true) return;
  materiau.userData.harmoniseV4 = true;
  const standard = materiau as THREE.MeshStandardMaterial;
  if (standard.isMeshStandardMaterial) {
    standard.envMapIntensity = 0.38;
    standard.roughness = Math.max(0.35, standard.roughness);
  }
  const colore = materiau as THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  if (colore.color instanceof THREE.Color) {
    const { r, g, b } = colore.color;
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Neutre legerement chaud : le batiment est eclaire en blanc chaud.
    const neutre: [number, number, number] = [
      Math.min(1, luminance * 1.04),
      luminance * 0.99,
      luminance * 0.92,
    ];
    colore.color.setRGB(
      r + (neutre[0] - r) * 0.12,
      g + (neutre[1] - g) * 0.12,
      b + (neutre[2] - b) * 0.12,
    );
  }
}

/** Un sous-maillage d un modele statique, pret a instancier. */
export interface SousMaillage {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  /** Transformation du sous-maillage dans le repere de la racine du modele. */
  matriceLocale: THREE.Matrix4;
}

/**
 * Collecte les sous-maillages d un modele statique.
 *
 * Renvoie undefined si le modele ne peut pas etre instancie tel quel
 * (squelette, morph targets) : l appelant retombe alors sur les clones.
 * Les maillages masques sont ignores, comme dans le rendu clone.
 */
export function collecterSousMaillages(
  modele: THREE.Object3D,
): SousMaillage[] | undefined {
  modele.updateMatrixWorld(true);
  const inverseRacine = new THREE.Matrix4().copy(modele.matrixWorld).invert();
  const resultat: SousMaillage[] = [];
  let instanciable = true;
  const visiter = (objet: THREE.Object3D, visible: boolean): void => {
    if (!instanciable) return;
    const visibleIci = visible && objet.visible;
    const mesh = objet as THREE.Mesh;
    if (mesh.isMesh && visibleIci) {
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
        instanciable = false;
        return;
      }
      if (mesh.geometry?.getAttribute('position') === undefined) return;
      if (mesh.geometry.morphAttributes.position !== undefined) {
        instanciable = false;
        return;
      }
      resultat.push({
        geometry: mesh.geometry,
        material: mesh.material,
        matriceLocale: new THREE.Matrix4().multiplyMatrices(inverseRacine, mesh.matrixWorld),
      });
    }
    for (const enfant of objet.children) visiter(enfant, visibleIci);
  };
  visiter(modele, true);
  return instanciable && resultat.length > 0 ? resultat : undefined;
}

/**
 * Matrice d un emplacement, equivalente au conteneur de l ancien chemin
 * clone : matrice d instance (ou position/rotation du noeud), plus la
 * correction verticale mise a l echelle de l instance.
 */
export function matricePlacement(
  node: Scene3DNode,
  index: number,
  offsetY: number | undefined,
): THREE.Matrix4 {
  let matrice: THREE.Matrix4;
  let echelleY = 1;
  if (node.instances) {
    matrice = new THREE.Matrix4().fromArray(node.instances, index * 16);
    echelleY = Math.abs(matrice.elements[5] ?? 1);
  } else {
    matrice = new THREE.Matrix4().compose(
      new THREE.Vector3(...node.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(node.rotation ?? [0, 0, 0]))),
      new THREE.Vector3(1, 1, 1),
    );
  }
  if (offsetY !== undefined) {
    matrice.premultiply(new THREE.Matrix4().makeTranslation(0, offsetY * echelleY, 0));
  }
  return matrice;
}

/**
 * Matrice de la racine du modele apres ajustements du noeud (echelle
 * propre et yaw), exactement comme le clone la recevait.
 */
export function matriceRacineModele(
  modele: THREE.Object3D,
  ref: NonNullable<Scene3DNode['model']>,
  yawAsset: number,
): THREE.Matrix4 {
  const racine = new THREE.Object3D();
  racine.position.copy(modele.position);
  racine.rotation.copy(modele.rotation);
  racine.scale.copy(modele.scale);
  if (ref.echelle !== undefined) racine.scale.multiplyScalar(ref.echelle);
  if (ref.yaw !== undefined || yawAsset !== 0) racine.rotation.y += (ref.yaw ?? 0) + yawAsset;
  racine.updateMatrix();
  return racine.matrix.clone();
}

/**
 * Matrices d instances d un sous-maillage pour tous les emplacements :
 * placement x racine ajustee x transformation locale du sous-maillage.
 * C est le produit exact de la hierarchie clonee, sans la hierarchie.
 */
export function matricesInstanciees(
  node: Scene3DNode,
  ref: NonNullable<Scene3DNode['model']>,
  yawAsset: number,
  modele: THREE.Object3D,
  matriceLocale: THREE.Matrix4,
): THREE.Matrix4[] {
  const racine = matriceRacineModele(modele, ref, yawAsset);
  const total = node.instances ? node.instances.length / 16 : 1;
  const matrices: THREE.Matrix4[] = [];
  for (let i = 0; i < total; i += 1) {
    matrices.push(
      matricePlacement(node, i, ref.offsetY)
        .multiply(racine)
        .multiply(matriceLocale),
    );
  }
  return matrices;
}

/**
 * Ombre de contact en degrade radial : un disque a bord franc se lisait
 * comme un objet de plus et scintillait sur le sol ; le degrade fond
 * l ombre dans le revetement.
 */
function textureBlob(): THREE.DataTexture {
  const taille = 128;
  const donnees = new Uint8Array(taille * taille * 4);
  for (let y = 0; y < taille; y += 1) {
    for (let x = 0; x < taille; x += 1) {
      const dx = (x / (taille - 1)) * 2 - 1;
      const dy = (y / (taille - 1)) * 2 - 1;
      const rayon = Math.min(1, Math.hypot(dx, dy));
      const alpha = Math.round((1 - rayon) ** 2 * 0.34 * 255);
      const o = (y * taille + x) * 4;
      donnees[o + 3] = alpha;
    }
  }
  const texture = new THREE.DataTexture(donnees, taille, taille);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Plan proche de la camera : releve contre le scintillement de profondeur. */
export const CAMERA_NEAR = 0.12;
/** Plan lointain maximal, au-dela du batiment et de ses abords. */
export const CAMERA_FAR_MAX = 110;

/** Plan lointain d un profil, plafonne. */
export function planLointain(drawDistance: number): number {
  return Math.min(CAMERA_FAR_MAX, 45 + 120 * drawDistance);
}

/** Rayon de garde du chargement, palier logiciel uniquement. */
export function rayonChargementProfil(profile: QualityProfile): number {
  return 8 + 28 * profile.drawDistance;
}

/**
 * Un modele a cette distance peut-il partir en chargement ?
 * Sur un vrai GPU, oui toujours : la distance priorise la file sans
 * interdire. En rendu logiciel, le rayon reste un garde-fou mesure.
 */
export function chargementAutorise(profile: QualityProfile, distance: number): boolean {
  return !profile.renduLogiciel || distance <= rayonChargementProfil(profile);
}

/**
 * Nombre d exemplaires a poser pour un noeud : tous pour un modele
 * statique instancie (le budget ne le rationne plus), plafonne par le
 * budget de clones pour un modele anime.
 */
export function nombreExemplairesAutorises(
  anime: boolean,
  total: number,
  clonesRestants: number,
): number {
  return anime ? Math.min(total, clonesRestants) : total;
}

/**
 * Etat d un modele pilote apres coup : personnage anime, siege occupe,
 * element mobile. Les champs de vie (regard, visage) ne servent qu aux
 * personnages ; les autres pilotables les laissent a leurs valeurs neutres.
 */
interface PiloteModele {
  conteneur: THREE.Object3D;
  mixeur: THREE.AnimationMixer | undefined;
  clips: THREE.AnimationClip[];
  actionCourante: THREE.AnimationAction | undefined;
  animation: string | undefined;
  tache: string | undefined;
  os: Map<string, THREE.Object3D>;
  phase: number;
  /** Regard lisse, en radians, ajoute a la nuque et a la tete apres les clips. */
  regard: { yaw: number; pitch: number };
  /** Maillages du visage a cibles morphologiques : paupieres, machoire, sourire. */
  visage: THREE.Mesh[];
  /**
   * Decalage vertical a reappliquer a chaque deplacement, uniquement
   * pour les modeles `pilotable` (sieges occupes) : leur position
   * runtime est le centre de la primitive (y = 0,575 pour un siege de
   * 1,15 m), et l offset de -0,575 ramene le modele au sol. Sans lui,
   * `deplacerModele` levait le siege de 0,575 m des la premiere image
   * et la personne assise se retrouvait encastree dedans (refonte v4,
   * lot C). Les personnages animes non pilotables gardent 0 : leur
   * position runtime est deja au sol et l offset de pose a deja ete
   * applique, le reappliquer les enfoncerait.
   */
  offsetY: number;
}

export class ThreeRenderer implements Renderer3D {
  private renderer: THREE.WebGLRenderer | undefined;
  private canvas: HTMLCanvasElement | undefined;
  private scene = new THREE.Scene();
  /*
   * Plans de coupe resserres contre le scintillement de profondeur :
   * near releve a 0,12 m (le rayon de collision du joueur est de 0,35 m,
   * aucun mur legitime ne s approche donc a moins de 0,12 m de l oeil)
   * et far plafonne a 110 m, au-dela du batiment et de ses abords.
   * Le rapport far/near passe de 4000 a moins de 1000 : les surfaces
   * quasi confondues cessent de se disputer le tampon de profondeur.
   */
  private camera = new THREE.PerspectiveCamera(60, 16 / 9, CAMERA_NEAR, CAMERA_FAR_MAX);
  private objects = new Map<string, THREE.Object3D>();
  private materials = new Map<string, THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>();
  /** Materiaux importes convertis en Lambert (profil performance). */
  private materiauxLambert = new WeakMap<THREE.Material, THREE.MeshLambertMaterial>();
  private profile: QualityProfile;
  private frame: number | undefined;
  private enPause = false;
  private derniereLargeur = 0;
  private derniereHauteur = 0;
  private raycaster = new THREE.Raycaster();
  private description: Scene3D | undefined;
  private frameTimes: number[] = [];
  private highlighted = new Set<string>();
  private readonly chargeur: ChargeurDeModeles;
  /** Mixeurs d animation actifs, avances a chaque image. */
  private readonly mixeurs: THREE.AnimationMixer[] = [];
  /** Modeles pilotables apres coup : personnages, portes, elements mobiles. */
  private readonly pilotes = new Map<string, PiloteModele>();
  private readonly horloge = new THREE.Clock();
  /** Cubes unitaires adoucis par nombre de segments (1 performance, 2 sinon). */
  private readonly cubesAdoucis = new Map<number, THREE.BufferGeometry>();
  private cubeSimpleCache: THREE.BufferGeometry | undefined;
  /** Boites arrondies non unitaires, partagees par taille quantifiee. */
  private readonly boitesArrondies = new Map<string, RoundedBoxGeometry>();
  private readonly textures = new Map<string, THREE.Texture>();
  /** Cartes de base par motif et taille ; les repetitions en sont des clones. */
  private readonly texturesBase = new Map<string, TexturesProcedurales>();
  /** Textures deja reglees (anisotropie) : evite les reteleversements. */
  private readonly texturesReglees = new WeakMap<THREE.Texture, number>();
  /** Noeuds dont le modele couvre tous les emplacements : primitive masquee. */
  private readonly modelesHabilles = new Set<string>();
  private environnement: THREE.Texture | undefined;
  /** Fond en degrade, possede par le moteur et libere avec lui. */
  private ciel: THREE.DataTexture | undefined;
  /** Facteur d echelle par modele, mesure une fois sur une pose de reference. */
  private readonly echelles = new Map<string, number>();
  /** Numero de scene : une reponse tardive ne doit pas polluer la suivante. */
  private generation = 0;
  /** Clones de modeles animes restants dans le budget du profil. */
  private clonesRestants = 0;
  private clonesUtilises = 0;
  /** Modeles en attente de chargement (distance ou concurrence). */
  private modelesEnAttente: { node: Scene3DNode; primitive: THREE.Object3D }[] = [];
  private chargementsEnCours = 0;
  private dernierTriModeles = 0;
  private dernierCullingLumieres = 0;
  /** Ombre de contact partagee : une geometrie et un materiau pour tous. */
  private blobGeometrie: THREE.CircleGeometry | undefined;
  private blobMateriau: THREE.MeshBasicMaterial | undefined;
  private blobTexture: THREE.DataTexture | undefined;
  /** Couts de rendu mesures (pas l intervalle entre images). */
  private coutsRendu: number[] = [];
  private derniereDegradation = 0;
  private ombreARefaire = true;
  /** Chaine de post-traitement cinema ; absente si le GPU ou le profil ne la permettent pas. */
  private chaine: ChaineCinema | undefined;
  /** Etat de la touche G : etalonnage coupe ou actif. */
  private etalonnageActif = true;
  /**
   * Mise au point du rendu : le parametre d adresse `?cinema=force` installe la
   * chaine meme en rendu logiciel ou en profil performance, pour que les
   * captures automatisees exercent les vrais shaders. Sans lui, rien ne change.
   */
  private readonly cinemaForce =
    typeof location !== 'undefined' && new URLSearchParams(location.search).get('cinema') === 'force';

  private transition:
    { from: CameraState; to: CameraState; startedAt: number; durationMs: number } | undefined;
  private target: CameraState = {
    mode: 'third-person',
    position: [0, 2, 8],
    target: [0, 1, 0],
    fov: 60,
  };

  constructor(profile: QualityProfile, base = '/') {
    this.profile = profile;
    this.chargeur = new ChargeurDeModeles(base);
  }

  async mount(canvas: HTMLCanvasElement): Promise<void> {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // L anticrenelage suit la machine, pas le nom du profil : actif en
      // performance sur un vrai GPU, eteint en rendu logiciel.
      antialias: this.profile.antialias,
      powerPreference: 'high-performance',
      // Aucun effet de la scene n utilise le tampon stencil : ne pas
      // l allouer economise memoire GPU et bande passante, sans
      // aucun changement visuel (verifie : aucun usage stencil).
      stencil: false,
    });
    this.renderer.setPixelRatio(this.profile.pixelRatio);
    /*
     * Eclairage verifie : rendu filmique ACES, exposition 1,12 et
     * environnement neutre a 0,5 (ci-dessous) donnent des murs clairs
     * sans bruler les luminaires ni delaver les accents. Sans conversion
     * explicite, les couleurs ecrasees faisaient un batiment evacue.
     */
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.appliquerOmbres();
    this.appliquerDistance();
    // Environnement neutre genere localement : les materiaux standard
    // recoivent enfin des reflets coherents, sans HDR a telecharger.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environnement = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    /*
     * Pas d eclairage d environnement en profil performance : l IBL est
     * evalue a chaque fragment et, en rendu logiciel, il divisait a lui
     * seul la cadence par plus de deux (mesure 2026-12-13 : 0,8 -> 1,8
     * image/s sans lui). Hemisphere et directionnelle portent la scene.
     */
    this.scene.environment =
      this.profile.quality === 'performance' ? null : this.environnement;
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();
    this.resize();
    this.activerChaine();
  }

  /** La chaine est-elle permise par le profil, ou forcee pour la mise au point ? */
  private chainePermise(): boolean {
    if (this.cinemaForce) return true;
    return this.profile.quality !== 'performance' && !this.profile.renduLogiciel;
  }

  /**
   * Installe la chaine de post-traitement cinema. En profil performance ou en
   * rendu logiciel, le rendu direct reste la regle : la chaine ajoute
   * plusieurs passes plein ecran.
   */
  private activerChaine(): void {
    if (this.chaine || !this.renderer || !this.canvas) return;
    if (!this.chainePermise()) return;
    const taille = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(taille);
    try {
      this.chaine = new ChaineCinema(
        this.renderer,
        Math.max(2, Math.round(taille.x)),
        Math.max(2, Math.round(taille.y)),
        this.profile.antialias,
      );
      this.renderer.toneMapping = THREE.NoToneMapping;
    } catch (erreur) {
      console.warn('Chaine cinema indisponible :', erreur);
      this.chaine = undefined;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    }
  }

  /**
   * Dessine une image a travers la chaine cinema. Renvoie faux si la chaine
   * est absente, coupee par la touche G ou vient d echouer : le moteur rend
   * alors directement la scene, comme avant.
   */
  private peindreImage(): boolean {
    const renderer = this.renderer;
    const chaine = this.chaine;
    if (!renderer || !chaine || !this.etalonnageActif) return false;
    try {
      chaine.rendre(this.scene, this.camera, performance.now() / 1000);
      return true;
    } catch (erreur) {
      console.warn('Etalonnage cinema desactive :', erreur);
      this.chaine = undefined;
      chaine.liberer();
      renderer.setRenderTarget(null);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      return false;
    }
  }

  /** Touche G : coupe et remet l etalonnage, pour comparer avec l image d avant. */
  setEtalonnage(actif: boolean): void {
    this.etalonnageActif = actif;
    if (!this.renderer || !this.chaine) return;
    this.renderer.setRenderTarget(null);
    this.renderer.toneMapping = actif ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  }

  /** Ombres selon le profil : reelles si demandees, blob sinon (voir habiller). */
  private appliquerOmbres(): void {
    if (!this.renderer) return;
    this.renderer.shadowMap.enabled = this.profile.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Scene quasi statique : la carte d ombres n est refaite que quand un
    // personnage bouge ou que la scene change, pas a chaque image.
    this.renderer.shadowMap.autoUpdate = false;
    this.ombreARefaire = true;
  }

  /** Plan lointain selon la distance de rendu, plafonne a 110 m. */
  private appliquerDistance(): void {
    this.camera.near = CAMERA_NEAR;
    this.camera.far = planLointain(this.profile.drawDistance);
    this.camera.updateProjectionMatrix();
  }

  private materialFor(
    spec: MaterialSpec,
    node?: Scene3DNode,
  ): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
    /*
     * Repetition du motif selon la taille reelle de la surface : une
     * dalle de moquette fait 50 cm sur un sol de 10 m comme sur un tapis,
     * au lieu d etre etiree a la taille de l objet.
     */
    const [repX, repY] = spec.texture
      ? repetitionTexture(spec.texture, node ? dimensionsNoeud(node) : [2, 2])
      : [1, 1];
    const decalque = node !== undefined && estDecalque(node);
    const key =
      JSON.stringify(spec) +
      (spec.texture ? `:${repX}x${repY}` : '') +
      (decalque ? ':decalque' : '');
    const existing = this.materials.get(key);
    if (existing) return existing;
    const transparent = (spec.opacity ?? 1) < 1;
    /*
     * Decalques et vitrages : polygonOffset vers la camera, sinon leur
     * plan quasi confondu avec le support scintille en mouvement.
     */
    const offset = decalque ? -2 : transparent ? -1 : 0;
    const commun = {
      color: couleur(spec.color),
      transparent,
      opacity: spec.opacity ?? 1,
      // Un vitrage qui ecrit dans le tampon de profondeur masque ce qui est
      // derriere lui selon l ordre de dessin : les transparents n ecrivent pas.
      depthWrite: !transparent,
      polygonOffset: offset !== 0,
      polygonOffsetFactor: offset,
      polygonOffsetUnits: offset,
    };
    /*
     * En performance, Lambert remplace le materiau standard : pas de BRDF
     * metallique ni d IBL a evaluer par fragment, ce qui comptait double
     * en rendu logiciel. Couleur, emission et texture sont conservees.
     */
    const material =
      this.profile.quality === 'performance'
        ? new THREE.MeshLambertMaterial(commun)
        : new THREE.MeshStandardMaterial({
            ...commun,
            metalness: spec.metallic ?? 0.2,
            roughness: spec.roughness ?? 0.7,
          });
    if (spec.emissive) {
      material.emissive = couleur(spec.emissive);
      material.emissiveIntensity = spec.emissiveIntensity ?? 1;
    } else if (spec.emissiveIntensity !== undefined && spec.emissiveIntensity > 0) {
      // Intensite sans couleur emise : on emet la couleur du materiau,
      // sinon la mise en evidence etait sans effet.
      material.emissive = couleur(spec.color);
      material.emissiveIntensity = spec.emissiveIntensity;
    }
    if (material instanceof THREE.MeshStandardMaterial) material.envMapIntensity = 0.38;
    if (spec.texture) {
      const tailleTexture = Math.max(128, Math.round(256 * this.profile.textureScale));
      const cleBase = `${spec.texture}:${tailleTexture}`;
      let base = this.texturesBase.get(cleBase);
      if (!base) {
        base = texturesProcedurales(spec.texture, tailleTexture);
        this.texturesBase.set(cleBase, base);
      }
      /*
       * Une repetition = un clone de texture partageant les pixels de
       * base : le motif n est genere qu une fois par taille, quel que
       * soit le nombre de surfaces qui le portent a des echelles variees.
       */
      const cloneRepetee = (source: THREE.DataTexture, suffixe: string): THREE.Texture => {
        const cle = `${cleBase}:${suffixe}:${repX}x${repY}`;
        let texture = this.textures.get(cle);
        if (!texture) {
          texture = source.clone();
          texture.repeat.set(repX, repY);
          texture.needsUpdate = true;
          this.textures.set(cle, texture);
        }
        reglerTexture(texture, this.profile.anisotropie, this.texturesReglees);
        return texture;
      };
      material.map = cloneRepetee(base.map, 'couleur');
      if (spec.texture === 'ecran' && spec.emissive) {
        // Le contenu d ecran module l emission, pas seulement le
        // diffus : sans emissiveMap, la dalle restait un aplat lumineux.
        material.emissiveMap = material.map;
      }
      if (material instanceof THREE.MeshStandardMaterial) {
        // Relief et rugosite derives du motif : le detail sans geometrie.
        // Hors performance seulement, pour ne pas ajouter d echantillons
        // par fragment la ou chaque fragment compte.
        material.normalMap = cloneRepetee(base.normalMap, 'normale');
        // Relief dose par motif : le grain fin ne doit pas vibrer, les
        // dalles gardent leur joint lisible.
        const reliefParMotif: Record<string, number> = {
          grain: 0.4, beton: 0.55, dalles: 0.68, plafond: 0.5, parquet: 0.68,
          bois: 0.5, tissu: 0.45, moquette: 0.46, metal: 0.26,
          pelouse: 0.55, bitume: 0.5, perfore: 0.55, ecran: 0.08,
          feuillage: 0.65,
        };
        const relief = reliefParMotif[spec.texture] ?? 0.4;
        material.normalScale.set(relief, relief);
        /*
         * Pas de roughnessMap : elle multipliait la rugosite par un
         * facteur toujours inferieur a 1, tout brillait plus que demande.
         * Compensation directe sur la rugosite.
         */
        material.roughness = Math.min(1, (spec.roughness ?? 0.7) * 0.92);
      }
    }
    if (spec.text) {
      // Enseigne imprimee : la carte de texte remplace la surface unie.
      const carte = this.etiquette(spec.text);
      if (carte) material.map = carte;
    }
    this.materials.set(key, material);
    return material;
  }

  /**
   * Carte de texte d une enseigne : le nom de la salle, lisible depuis le
   * couloir. Dessinee sur un canvas du navigateur, donc avec la vraie
   * typographie systeme ; sans DOM (tests, rendu hors navigateur), la
   * surface reste unie et rien ne casse.
   */
  private etiquette(text: string): THREE.Texture | undefined {
    const cle = `etiquette:${text}`;
    const existante = this.textures.get(cle);
    if (existante) return existante;
    if (typeof document === 'undefined') return undefined;
    const largeur = 512;
    const hauteur = 96;
    const canvas = document.createElement('canvas');
    canvas.width = largeur;
    canvas.height = hauteur;
    const contexte = canvas.getContext('2d');
    if (!contexte) return undefined;
    // Fond papier casse et encre bleu nuit : un panneau imprime, pas un
    // ecran lumineux. Le contraste reste fort a dix metres.
    contexte.fillStyle = '#efece4';
    contexte.fillRect(0, 0, largeur, hauteur);
    contexte.fillStyle = '#1d2a38';
    contexte.textAlign = 'center';
    contexte.textBaseline = 'middle';
    let taille = 58;
    const police = (px: number): string => `700 ${px}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    contexte.font = police(taille);
    // Un nom long (Centre de commandement) rapetisse au lieu d etre coupe.
    while (taille > 26 && contexte.measureText(text).width > largeur - 44) {
      taille -= 2;
      contexte.font = police(taille);
    }
    contexte.fillText(text, largeur / 2, hauteur / 2 + 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    reglerTexture(texture, this.profile.anisotropie, this.texturesReglees);
    this.textures.set(cle, texture);
    return texture;
  }

  /**
   * Rayon reel d un cylindre ou d une sphere : les noeuds compactes
   * portent une geometrie unitaire (rayon 1) et leur echelle reelle
   * dans les matrices, les parties instanciees du kit portent le vrai
   * rayon. Sans cette distinction, un pot compacte recevait les
   * segments d une sphere d un metre.
   */
  private rayonEffectif(node: Scene3DNode): number {
    const rayon = node.radius ?? 0.1;
    if (!node.instances || rayon !== 1 || node.size?.[0] !== 1) return rayon;
    const total = node.instances.length / 16;
    const pas = Math.max(1, Math.floor(total / 65));
    const echelles: number[] = [];
    for (let i = 0; i < total; i += pas) {
      echelles.push(Math.hypot(node.instances[i * 16] ?? 0, node.instances[i * 16 + 2] ?? 0));
    }
    echelles.sort((a, b) => a - b);
    return echelles[Math.floor(echelles.length / 2)] ?? rayon;
  }

  private geometryFor(node: Scene3DNode): THREE.BufferGeometry {
    const quality = this.profile.quality;
    switch (node.kind) {
      case 'plane': {
        const [w = 1, , d = 1] = node.size ?? [1, 1, 1];
        const geometry = new THREE.PlaneGeometry(w, d);
        geometry.rotateX(-Math.PI / 2);
        return geometry;
      }
      case 'cylinder': {
        const segments = segmentsGeometrieCourbe('cylinder', this.rayonEffectif(node), quality);
        return new THREE.CylinderGeometry(
          node.radius ?? 0.1,
          node.radius ?? 0.1,
          node.height ?? 1,
          segments.radial,
        );
      }
      case 'sphere': {
        const segments = segmentsGeometrieCourbe('sphere', this.rayonEffectif(node), quality);
        return new THREE.SphereGeometry(node.radius ?? 0.1, segments.radial, segments.hauteur);
      }
      case 'tube': {
        const points = (node.path ?? []).map((point) => new THREE.Vector3(point[0], point[1], point[2]));
        if (points.length < 2) return new THREE.BufferGeometry();
        const curve = new THREE.CatmullRomCurve3(points);
        const segments = segmentsGeometrieCourbe('tube', node.radius ?? 0.006, quality);
        return new THREE.TubeGeometry(
          curve,
          segments.hauteur,
          node.radius ?? 0.006,
          segments.radial,
          false,
        );
      }
      default: {
        const [w = 1, h = 1, d = 1] = node.size ?? [1, 1, 1];
        /*
         * Les boites unitaires sont celles que la passe de compaction produit :
         * elles portent tout le gros oeuvre et le mobilier, et leur echelle
         * reelle vit dans la matrice d instance. Une seule geometrie adoucie
         * suffit donc a chanfreiner l ensemble du batiment.
         *
         * Refonte v4 : chanfrein reduit de 0,025 a 0,01. L echelle non
         * uniforme deformait le chanfrein proportionnellement a chaque
         * dimension : un mur de 9 m recevait un arrondi de 22 cm dans sa
         * longueur contre 5 mm dans son epaisseur, d ou des surfaces
         * « gonflees » aux extremites. Decouper les instances par taille
         * reelle a ete mesure sur le campus (221 buckets contre 90
         * noeuds unitaires, soit ~130 appels de rendu en plus) : trop
         * cher pour le gain, le rayon reduit est le compromis retenu.
         * En performance sur vrai GPU, le cube adouci a 1 segment
         * remplace la boite simple ; celle-ci ne subsiste qu en rendu
         * logiciel, ou le chanfrein coutait pres d un million de
         * triangles par image (mesure 2026-12-13, SwiftShader).
         */
        if (w === 1 && h === 1 && d === 1 && node.instances) {
          if (this.profile.renduLogiciel) {
            this.cubeSimpleCache ??= new THREE.BoxGeometry(1, 1, 1);
            return this.cubeSimpleCache;
          }
          const segments = quality === 'performance' ? 1 : 2;
          let cube = this.cubesAdoucis.get(segments);
          if (!cube) {
            cube = cubeAdouci(0.01, segments);
            this.cubesAdoucis.set(segments, cube);
          }
          return cube;
        }
        /*
         * Boites non unitaires : aretes adoucies a taille reelle, donc
         * sans deformation, partagees par taille quantifiee. Les
         * plaques fines et micro-objets gardent la boite simple
         * (voir parametresBoiteArrondie).
         */
        const parametres = parametresBoiteArrondie(
          [w, h, d],
          quality,
          this.profile.renduLogiciel,
        );
        if (!parametres) return new THREE.BoxGeometry(w, h, d);
        const cle = `${parametres.taille.join('x')}:${parametres.segments}`;
        let boite = this.boitesArrondies.get(cle);
        if (!boite) {
          boite = new RoundedBoxGeometry(
            parametres.taille[0],
            parametres.taille[1],
            parametres.taille[2],
            parametres.segments,
            parametres.rayon,
          );
          this.boitesArrondies.set(cle, boite);
        }
        return boite;
      }
    }
  }

  setScene(description: Scene3D): void {
    this.description = description;
    this.generation += 1;
    this.libererScene();
    this.objects.clear();
    this.pilotes.clear();
    this.highlighted.clear();
    this.modelesEnAttente = [];
    this.modelesHabilles.clear();
    this.clonesRestants = this.profile.maxModelesClones;
    this.clonesUtilises = 0;
    this.ombreARefaire = true;
    /*
     * Fond en degrade plutot qu en aplat : la couleur declaree devient le
     * zenith, le brouillard (ou a defaut un fond eclairci) donne l horizon.
     * Le contrat de scene ne change pas : aucune donnee n est dupliquee.
     */
    this.ciel?.dispose();
    this.ciel = new THREE.DataTexture(
      skyGradient(
        description.background,
        description.fog ? description.fog.color : horizonFromBackground(description.background),
      ),
      2,
      64,
      THREE.RGBAFormat,
    );
    this.ciel.colorSpace = THREE.SRGBColorSpace;
    this.ciel.magFilter = THREE.LinearFilter;
    this.ciel.minFilter = THREE.LinearFilter;
    this.ciel.generateMipmaps = false;
    this.ciel.needsUpdate = true;
    this.scene.background = this.ciel;
    if (description.fog) {
      /*
       * Brouillard dans tous les profils, plafonne au plan lointain :
       * sans lui, les abords apparaissaient d un coup a la coupure du
       * far en profil performance. Il ne touche pas l interieur (debut
       * au-dela de 45 m) et coute une interpolation par fragment.
       */
      const portee = 0.45 + 0.55 * this.profile.drawDistance;
      this.scene.fog = new THREE.Fog(
        couleur(description.fog.color),
        description.fog.near * portee,
        Math.min(105, description.fog.far * portee),
      );
    } else {
      this.scene.fog = null;
    }

    for (const light of description.lights) {
      const color = couleur(light.color);
      if (light.kind === 'hemisphere') {
        const sol = light.groundColor
          ? couleur(light.groundColor)
          : new THREE.Color(0.05, 0.06, 0.08);
        this.scene.add(new THREE.HemisphereLight(color, sol, light.intensity));
      } else if (light.kind === 'directional') {
        const directional = new THREE.DirectionalLight(color, light.intensity);
        if (light.position) directional.position.set(...light.position);
        directional.castShadow = this.profile.shadows;
        const cote =
          this.profile.quality === 'ultra'
            ? 4096
            : this.profile.quality === 'performance'
              ? 1024
              : 2048;
        directional.shadow.mapSize.set(cote, cote);
        /*
         * Frustum d ombre resserre sur le batiment (44 x 24 m) et ses
         * abords immediats : plus le cadre est petit, plus chaque texel
         * de la carte est fin sur le mobilier. normalBias reduit a
         * 0,02 m : a 0,03 les ombres decollaient des pieds de meubles.
         */
        const cam = directional.shadow.camera;
        cam.left = -26;
        cam.right = 26;
        cam.top = 20;
        cam.bottom = -20;
        cam.near = 1;
        cam.far = 90;
        directional.shadow.bias = -0.0002;
        directional.shadow.normalBias = 0.02;
        this.scene.add(directional);
        this.scene.add(directional.target);
      } else {
        /*
         * Lumieres ponctuelles : presentes dans tous les profils pour
         * pouvoir changer de qualite sans reconstruire la scene.
         */
        const point = new THREE.PointLight(color, light.intensity, light.range ?? 10);
        if (light.position) point.position.set(...light.position);
        point.userData.ponctuelle = true;
        point.userData.intensiteBase = light.intensity;
        // Onze lumieres ponctuelles coutent chaque fragment : en performance
        // elles sont eteintes, l hemisphere et l exposition portent la scene
        // (le noir des premieres captures venait de la texture, pas d elles).
        point.visible = this.profile.quality !== 'performance';
        point.intensity = light.intensity;
        this.scene.add(point);
      }
    }

    /*
     * Fusion des groupes instancies de meme geometrie et meme materiau.
     *
     * La scene du campus comptait 334 maillages instancies pour 76
     * materiaux : les fixations de baies, livres et details etaient poses
     * piece par piece, chacun son appel de rendu. En rendu logiciel, le
     * cout par appel dominait tout le reste (354 appels, 85 000 triangles,
     * 0,8 image/s mesuree). Fusionnes, les memes instances tiennent en
     * une centaine d appels, sans rien tronquer ni deplacer.
     *
     * Exclus : les noeuds interactifs (clic et patches materiau par
     * element), les modeles importes (remplacement de la primitive) et
     * les couleurs d instance (temoins materiel, patches par instance).
     * Chaque identifiant d origine reste enregistre sur l objet fusionne :
     * les patches de visibilite (plafonds et plan) continuent de marcher,
     * le groupe de fusion separant deja planMasque du reste.
     */
    const performance = this.profile.quality === 'performance';
    const fusions = new Map<string, Scene3DNode[]>();
    const seuls: Scene3DNode[] = [];
    for (const node of description.nodes) {
      /*
       * En performance, les boites simples statiques rejoignent aussi la
       * fusion (leur taille passe dans la matrice) et la cle ignore
       * couleur, rugosite et metal : la couleur voyage en couleur
       * d instance, le materiau fusionne est neutre. A la resolution de
       * ce profil, ces nuances sont invisibles ; les appels de rendu,
       * eux, divisaient la cadence.
       */
      const boiteSimple =
        performance &&
        node.instances === undefined &&
        node.kind === 'box' &&
        node.static === true &&
        node.size !== undefined;
      const fusionnable =
        (node.instances !== undefined || boiteSimple) &&
        node.model === undefined &&
        node.interactive === undefined &&
        node.instanceColors === undefined;
      if (!fusionnable) {
        seuls.push(node);
        continue;
      }
      const plan = node.planMasque || node.id.endsWith('-ceiling');
      const cle = performance
        ? [
            node.kind,
            plan ? 'plan' : 'sol',
            node.visible === false ? 'masque' : 'visible',
            node.instances ? JSON.stringify(node.size ?? null) : 'unitaire',
            node.radius ?? '',
            node.height ?? '',
            node.material.texture ?? '',
            node.material.opacity ?? 1,
            JSON.stringify(node.material.emissive ?? null),
            node.material.emissiveIntensity ?? '',
          ].join('|')
        : [
            node.kind,
            plan ? 'plan' : 'sol',
            node.visible === false ? 'masque' : 'visible',
            JSON.stringify(node.size ?? null),
            node.radius ?? '',
            node.height ?? '',
            JSON.stringify(node.material),
          ].join('|');
      const groupe = fusions.get(cle) ?? [];
      groupe.push(node);
      fusions.set(cle, groupe);
    }
    let indexFusion = 0;
    for (const groupe of fusions.values()) {
      const premier = groupe[0];
      if (!premier) continue;
      if (groupe.length === 1 && premier.instances) {
        seuls.push(premier);
        continue;
      }
      const compte = (node: Scene3DNode): number =>
        node.instances ? node.instances.length / 16 : 1;
      const totalInstances = groupe.reduce((somme, node) => somme + compte(node), 0);
      const matrices = new Float32Array(totalInstances * 16);
      const couleurs = performance ? new Float32Array(totalInstances * 4) : undefined;
      let offset = 0;
      for (const node of groupe) {
        if (node.instances) {
          matrices.set(node.instances, offset * 16);
        } else {
          const matrice = new THREE.Matrix4().compose(
            new THREE.Vector3(...node.position),
            new THREE.Quaternion().setFromEuler(
              new THREE.Euler(...(node.rotation ?? [0, 0, 0])),
            ),
            new THREE.Vector3(...(node.size ?? [1, 1, 1])),
          );
          matrice.toArray(matrices, offset * 16);
        }
        if (couleurs) {
          const [r = 1, g = 1, b = 1] = node.material.color;
          for (let i = 0; i < compte(node); i += 1) {
            couleurs.set([r, g, b, 1], (offset + i) * 4);
          }
        }
        offset += compte(node);
      }
      const fusionne: Scene3DNode = {
        ...premier,
        id: `fusion-${indexFusion}`,
        size: premier.instances ? (premier.size ?? [1, 1, 1]) : [1, 1, 1],
        instances: matrices,
        ...(couleurs
          ? {
              instanceColors: couleurs,
              material: {
                ...premier.material,
                color: [1, 1, 1] as Vec3,
                roughness: 0.85,
                metallic: 0.05,
              },
            }
          : {}),
      };
      indexFusion += 1;
      const object = this.createObject(fusionne);
      if (!object) continue;
      for (const node of groupe) this.objects.set(node.id, object);
      this.scene.add(object);
    }
    for (const node of seuls) {
      const object = this.createObject(node);
      if (!object) continue;
      this.objects.set(node.id, object);
      this.scene.add(object);
      // La silhouette arrive apres coup et remplace la primitive si elle arrive.
      if (node.model) this.modelesEnAttente.push({ node, primitive: object });
    }
    this.traiterModelesEnAttente();
  }

  /**
   * Libere la scene precedente sans toucher au cache de modeles GLB :
   * geometries et materiaux proceduraux sont recrees a chaque scene, les
   * modeles importes sont partages et restent en cache.
   *
   * Audit 2026-12-13 : les buffers d instances, les cartes d ombres, les
   * materiaux clones par les patches et les mixeurs n etaient jamais
   * liberes ; chaque reconstruction fuyait de la memoire GPU.
   */
  private libererScene(): void {
    for (const mixeur of this.mixeurs) {
      mixeur.stopAllAction();
      mixeur.uncacheRoot(mixeur.getRoot());
    }
    this.mixeurs.length = 0;
    const geometries = new Set<THREE.BufferGeometry>();
    const materiauxClones = new Set<THREE.Material>();
    // Geometries partagees en cache : elles survivent a la scene.
    const partagees = new Set<THREE.BufferGeometry>([
      ...this.cubesAdoucis.values(),
      ...this.boitesArrondies.values(),
      ...(this.cubeSimpleCache ? [this.cubeSimpleCache] : []),
    ]);
    this.scene.traverse((objet) => {
      const lumiere = objet as THREE.DirectionalLight;
      if (lumiere.isDirectionalLight && lumiere.shadow) {
        lumiere.shadow.map?.dispose();
        lumiere.shadow.dispose();
      }
      if (objet.userData.modeleImporte) {
        /*
         * Geometries et materiaux importes sont partages avec le cache de
         * modeles : on ne les libere pas. En revanche les tampons
         * d instances des sous-maillages statiques et les geometries
         * decoupees par groupe de materiau appartiennent a la scene.
         */
        if (objet instanceof THREE.InstancedMesh) objet.dispose();
        if (objet.userData.geometriePropre) {
          (objet as THREE.Mesh).geometry?.dispose();
        }
        return;
      }
      const mesh = objet as THREE.Mesh;
      if (mesh.geometry && !partagees.has(mesh.geometry)) geometries.add(mesh.geometry);
      if (mesh.userData.ownMaterial && mesh.material instanceof THREE.Material) {
        materiauxClones.add(mesh.material);
      }
      if (objet instanceof THREE.InstancedMesh) objet.dispose();
    });
    for (const geometrie of geometries) geometrie.dispose();
    for (const materiau of materiauxClones) materiau.dispose();
    for (const materiau of this.materials.values()) materiau.dispose();
    this.materials.clear();
    this.scene.clear();
    this.scene.environment =
      this.profile.quality === 'performance' ? null : (this.environnement ?? null);
  }

  /**
   * File de chargement des silhouettes, par distance a la camera.
   *
   * La distance priorise, elle n interdit plus : sur un vrai GPU tout le
   * decor finit charge en arriere-plan (quatre a la fois, personnages
   * d abord), au lieu de laisser des cylindres et cubes de repli partout
   * ou la camera n etait pas passee a moins de 22-29 m. Les modeles
   * statiques etant instancies, leur cout de dessin ne justifie plus le
   * rationnement.
   *
   * Palier logiciel conserve, mesure a l appui (2026-12-13, machine de
   * developpement en SwiftShader, 1440x900) : 2 images/s, 261 appels et
   * 211k triangles apres 75 s de chargement partiel, contre 401 appels
   * et 289k triangles pour l ancien chemin clone a la meme cadence.
   * Le chargement complet (651k triangles) n y tiendrait pas : le rayon
   * reste un garde-fou et la concurrence tombe a deux.
   */
  private traiterModelesEnAttente(): void {
    if (this.modelesEnAttente.length === 0) return;
    const distance = (node: Scene3DNode): number => {
      if (node.model?.animation !== undefined) return -1;
      let min = Number.POSITIVE_INFINITY;
      if (node.instances) {
        for (let i = 0; i < node.instances.length; i += 16) {
          const dx = (node.instances[i + 12] ?? 0) - this.camera.position.x;
          const dz = (node.instances[i + 14] ?? 0) - this.camera.position.z;
          min = Math.min(min, Math.hypot(dx, dz));
        }
      } else {
        min = Math.hypot(
          node.position[0] - this.camera.position.x,
          node.position[2] - this.camera.position.z,
        );
      }
      return min;
    };
    const distances = new Map(this.modelesEnAttente.map((entree) => [entree, distance(entree.node)]));
    this.modelesEnAttente.sort(
      (a, b) => (distances.get(a) ?? 0) - (distances.get(b) ?? 0),
    );
    const generation = this.generation;
    const concurrence = this.profile.renduLogiciel ? 3 : 8;
    while (this.chargementsEnCours < concurrence && this.modelesEnAttente.length > 0) {
      const prochain = this.modelesEnAttente[0];
      if (!prochain) break;
      if (!chargementAutorise(this.profile, distances.get(prochain) ?? 0)) break;
      this.modelesEnAttente.shift();
      this.chargementsEnCours += 1;
      void this.habiller(prochain.node, prochain.primitive, generation).finally(() => {
        this.chargementsEnCours -= 1;
        if (generation === this.generation) this.traiterModelesEnAttente();
      });
    }
  }

  /**
   * Prepare un materiau importe pour le profil courant : textures
   * reglees contre le scintillement, et conversion Lambert en
   * performance (alphaTest et vertexColors conserves).
   *
   * Pour un personnage, la carte de rugosite d'origine (presque noire)
   * est remplacee par un fini mat et texture avant harmonisation : sans
   * cela visages et vetements brillaient comme vernis.
   */
  private preparerMateriauImporte(materiau: THREE.Material, personnage = false): THREE.Material {
    // Harmonisation avant conversion : la couleur desaturee voyage
    // ainsi dans le Lambert du profil performance.
    harmoniserMateriauImporte(materiau);
    if (personnage) naturaliserApparencePersonnage(materiau);
    // Apres naturalisation : les micro-textures creees recoivent aussi
    // leur reglage d'anisotropie.
    reglerTexturesMateriau(materiau, this.profile.anisotropie, this.texturesReglees);
    const prepare =
      this.profile.quality === 'performance'
        ? convertirEnLambert(materiau, this.materiauxLambert)
        : materiau;
    if (prepare !== materiau) {
      reglerTexturesMateriau(prepare, this.profile.anisotropie, this.texturesReglees);
    }
    return prepare;
  }

  /** Ombre de contact partagee, en degrade radial, decalee en profondeur. */
  private blobPartage(): { geometrie: THREE.CircleGeometry; materiau: THREE.MeshBasicMaterial } {
    this.blobGeometrie ??= new THREE.CircleGeometry(0.34, 24);
    this.blobTexture ??= textureBlob();
    this.blobMateriau ??= new THREE.MeshBasicMaterial({
      color: 0x000000,
      map: this.blobTexture,
      transparent: true,
      depthWrite: false,
      // Pose sur le sol : sans decalage, le disque scintille avec lui.
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    return { geometrie: this.blobGeometrie, materiau: this.blobMateriau };
  }

  /**
   * Ombres de contact instanciees : un seul appel pour tous les
   * emplacements au sol du noeud, aux memes positions que les blobs
   * de l ancien chemin clone.
   */
  private ajouterBlobInstancie(
    groupe: THREE.Group,
    node: Scene3DNode,
    ref: NonNullable<Scene3DNode['model']>,
  ): void {
    const total = node.instances ? node.instances.length / 16 : 1;
    const matrices: THREE.Matrix4[] = [];
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    for (let i = 0; i < total; i += 1) {
      const placement = matricePlacement(node, i, ref.offsetY);
      const position = new THREE.Vector3().setFromMatrixPosition(placement);
      // Uniquement au sol : un disque sous un ecran de bureau ou une tele
      // murale se lisait comme un objet flottant de plus.
      if (position.y > 0.06) continue;
      const e = placement.elements;
      const echelleX = Math.hypot(e[0] ?? 1, e[1] ?? 0, e[2] ?? 0) || 1;
      const echelleY = Math.abs(e[5] ?? 1) || 1;
      const echelleZ = Math.hypot(e[8] ?? 0, e[9] ?? 0, e[10] ?? 1) || 1;
      matrices.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(position.x, position.y + 0.02 * echelleY, position.z),
          rotation,
          new THREE.Vector3(echelleX, echelleZ, 1),
        ),
      );
    }
    if (matrices.length === 0) return;
    const { geometrie, materiau } = this.blobPartage();
    const blob = new THREE.InstancedMesh(geometrie, materiau, matrices.length);
    matrices.forEach((matrice, rang) => blob.setMatrixAt(rang, matrice));
    blob.instanceMatrix.needsUpdate = true;
    blob.computeBoundingSphere();
    blob.visible = true;
    blob.renderOrder = 3;
    blob.userData.blob = true;
    blob.userData.modeleImporte = true;
    groupe.add(blob);
  }

  /**
   * Habille un noeud statique par instancing : un InstancedMesh par
   * sous-maillage (et par groupe de materiau), couvrant tous les
   * emplacements. C est ce qui remplace les centaines de clones — et
   * leurs milliers d appels de dessin — par quelques dizaines d appels,
   * sans rationner aucun objet du decor.
   *
   * Renvoie false si un sous-maillage multi-materiau n a pas de groupes
   * exploitables : l appelant retombe alors sur les clones.
   */
  private habillerInstancie(
    node: Scene3DNode,
    primitive: THREE.Object3D,
    modele: THREE.Object3D,
    sousMaillages: SousMaillage[],
  ): boolean {
    const ref = node.model;
    if (!ref) return false;
    for (const sous of sousMaillages) {
      if (Array.isArray(sous.material) && sous.geometry.groups.length === 0) return false;
    }
    const total = node.instances ? node.instances.length / 16 : 1;
    const yawAsset = assetById(ref.assetId)?.yaw ?? 0;
    const groupe = new THREE.Group();
    groupe.name = node.id;
    groupe.userData.node = node;
    groupe.userData.modeleImporte = true;
    let rang = 0;
    for (const sous of sousMaillages) {
      const matrices = matricesInstanciees(node, ref, yawAsset, modele, sous.matriceLocale);
      const parties: { geometry: THREE.BufferGeometry; material: THREE.Material; propre: boolean }[] =
        [];
      if (Array.isArray(sous.material)) {
        for (const groupeMateriau of sous.geometry.groups) {
          if (groupeMateriau.count === 0) continue;
          const materiau = sous.material[groupeMateriau.materialIndex ?? 0];
          if (!materiau) continue;
          const geometrie = sous.geometry.clone();
          geometrie.groups = [{ ...groupeMateriau }];
          parties.push({ geometry: geometrie, material: materiau, propre: true });
        }
      } else {
        parties.push({ geometry: sous.geometry, material: sous.material, propre: false });
      }
      for (const partie of parties) {
        const mesh = new THREE.InstancedMesh(
          partie.geometry,
          this.preparerMateriauImporte(partie.material),
          total,
        );
        matrices.forEach((matrice, i) => mesh.setMatrixAt(i, matrice));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.name = `${node.id}__sous-${rang}`;
        rang += 1;
        mesh.castShadow = this.profile.shadows;
        mesh.receiveShadow = this.profile.shadows;
        mesh.userData.modeleImporte = true;
        if (partie.propre) mesh.userData.geometriePropre = true;
        groupe.add(mesh);
      }
    }
    if (rang === 0) return false;
    this.ajouterBlobInstancie(groupe, node, ref);
    groupe.visible = primitive.visible;
    primitive.visible = false;
    this.modelesHabilles.add(node.id);
    this.scene.add(groupe);
    this.objects.set(`${node.id}__modele`, groupe);
    this.ombreARefaire = true;
    return true;
  }

  /**
   * Remplace la primitive d un noeud par sa silhouette reelle.
   *
   * La primitive reste dans la scene jusqu a l arrivee du modele, puis lui cede
   * la place : a aucun moment il n y a de trou. Les modeles statiques sont
   * instancies sans budget ; seuls les animes consomment le plafond de
   * clones, et si le fichier n arrive pas la primitive reste en place.
   */
  private async habiller(
    node: Scene3DNode,
    primitive: THREE.Object3D,
    generation: number,
  ): Promise<void> {
    const ref = node.model;
    if (!ref) return;
    const modele = await this.chargeur.charger(ref.assetId);
    // La scene a pu changer pendant le telechargement.
    if (!modele || generation !== this.generation) return;

    const total = node.instances ? node.instances.length / 16 : 1;
    const anime = ref.animation !== undefined || ref.pilotable === true;
    if (!anime) {
      const sousMaillages = collecterSousMaillages(modele);
      if (sousMaillages && this.habillerInstancie(node, primitive, modele, sousMaillages)) {
        return;
      }
      // Modele statique non instanciable (squelette sans animation,
      // morph targets) : clones, mais toujours sans rationnement.
    }
    const plafond = nombreExemplairesAutorises(anime, total, this.clonesRestants);
    if (plafond <= 0) return;
    if (anime) {
      this.clonesRestants -= plafond;
      this.clonesUtilises += plafond;
    }

    const groupe = new THREE.Group();
    groupe.name = node.id;
    groupe.userData.node = node;

    const poser = (matrice: THREE.Matrix4 | undefined): void => {
      const copie = SkeletonUtils.clone(modele);
      if (ref.echelle !== undefined) copie.scale.multiplyScalar(ref.echelle);
      const yawAsset = assetById(ref.assetId)?.yaw ?? 0;
      if (ref.yaw !== undefined || yawAsset !== 0) copie.rotation.y += (ref.yaw ?? 0) + yawAsset;
      const conteneur = new THREE.Group();
      conteneur.add(copie);
      if (matrice) {
        conteneur.applyMatrix4(matrice);
      } else {
        conteneur.position.set(...node.position);
        if (node.rotation) conteneur.rotation.set(...node.rotation);
      }
      /*
       * L offset vertical suit l echelle de l instance : sans cela, un objet
       * agrandi de 14 % flottait de 7 cm et un objet reduit s enfoncait.
       */
      if (ref.offsetY !== undefined) {
        const echelleY = matrice ? Math.abs(matrice.elements[5] ?? 1) : 1;
        conteneur.position.y += ref.offsetY * echelleY;
      }
      groupe.add(conteneur);
    };

    let indicesRestants: number[] = [];
    if (node.instances) {
      /*
       * Chemin clone, reserve aux modeles animes (squelette par
       * exemplaire) et aux rares statiques non instanciables : les
       * emplacements les plus proches de la camera d abord, dans le
       * budget de clones du profil pour les animes.
       */
      const ordre = Array.from({ length: total }, (_, i) => i).sort((a, b) => {
        const dist = (i: number): number =>
          Math.hypot(
            ((node.instances as Float32Array)[i * 16 + 12] ?? 0) - this.camera.position.x,
            ((node.instances as Float32Array)[i * 16 + 14] ?? 0) - this.camera.position.z,
          );
        return dist(a) - dist(b);
      });
      const matrice = new THREE.Matrix4();
      for (const i of ordre.slice(0, plafond)) {
        matrice.fromArray(node.instances, i * 16);
        poser(matrice.clone());
      }
      indicesRestants = ordre.slice(plafond);
    } else {
      poser(undefined);
    }

    const clips = this.chargeur.clips(ref.assetId);
    const voulu = ref.animation;
    let mixeurPilote: THREE.AnimationMixer | undefined;
    if (voulu !== undefined && clips.length > 0) {
      /*
       * Correction d echelle, mesuree sur une pose de reference.
       *
       * Un modele anime ne fait pas la taille de sa pose de repos : les pistes
       * reecrivent les transformations des membres. Mais la mesure ne peut pas
       * se faire sur l animation demandee non plus : une personne assise est
       * plus courte qu une personne debout, et la ramener a la hauteur
       * declaree la faisait grandir jusqu a depasser son bureau. On mesure donc
       * toujours debout, une seule fois par modele, et l on garde le facteur.
       * L echelle propre de la premiere instance est retiree de la mesure,
       * sinon elle etait comptee deux fois.
       */
      const asset = assetById(ref.assetId);
      const reference = trouverClip(clips, 'idle') ?? clips[0];
      let correction = this.echelles.get(ref.assetId);

      if (correction === undefined && asset && reference) {
        const temoin = groupe.children[0];
        if (temoin) {
          const mesureur = new THREE.AnimationMixer(temoin);
          mesureur.clipAction(reference).play();
          mesureur.update(0);
          const boite = new THREE.Box3().setFromObject(temoin);
          const taille = new THREE.Vector3();
          boite.getSize(taille);
          const echelleInstance = Math.abs(temoin.scale.y) || 1;
          correction =
            taille.y > 0.01 ? asset.hauteur / (taille.y / echelleInstance) : 1;
          this.echelles.set(ref.assetId, correction);
          mesureur.stopAllAction();
          mesureur.uncacheRoot(temoin);
        }
      }

      if (correction !== undefined && Math.abs(correction - 1) > 0.02) {
        for (const enfant of groupe.children) {
          enfant.scale.multiplyScalar(correction);
          if (ref.offsetY !== undefined) enfant.position.y -= ref.offsetY * (correction - 1);
        }
      }

      for (const enfant of groupe.children) {
        const clip = trouverClip(clips, voulu) ?? clips[0];
        if (!clip) continue;
        const mixeur = new THREE.AnimationMixer(enfant);
        const action = mixeur.clipAction(clip);
        /*
         * Deux personnes qui commencent leur repos sur la meme image et au
         * meme tempo se lisent comme des clones. Le decalage de depart et
         * l ecart de tempo, tires de l identifiant du personnage, cassent
         * cette synchronisation sans jamais depasser 6 % de vitesse.
         */
        const graine = [...node.id].reduce((acc, c) => acc + c.charCodeAt(0), 0);
        action.time = clip.duration * ((graine % 17) / 17);
        action.timeScale = 0.94 + (graine % 9) * 0.015;
        action.play();
        mixeur.update(0);
        this.mixeurs.push(mixeur);
        mixeurPilote = mixeur;
      }
    }

    groupe.userData.modeleImporte = true;
    const estPersonnage = assetById(ref.assetId)?.category === 'characters';
    groupe.traverse((objet) => {
      objet.userData.modeleImporte = true;
      const mesh = objet as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map((materiau) => this.preparerMateriauImporte(materiau, estPersonnage))
          : this.preparerMateriauImporte(mesh.material, estPersonnage);
        mesh.castShadow = this.profile.shadows;
        mesh.receiveShadow = this.profile.shadows;
        // Un personnage anime depasse sa boite de repos (bras leve, jambes
        // assises) : sans cela il disparait en bord d ecran alors qu une
        // partie du corps devrait encore etre visible.
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.frustumCulled = false;
      }
    });
    /*
     * Ombre de contact bon marche, geometrie et materiau partages : un
     * disque en degrade sous chaque modele pose au sol. Visible
     * seulement sans ombres reelles ; creee dans tous les profils pour
     * pouvoir basculer de qualite sans reconstruire la scene.
     */
    const blobPartage = this.blobPartage();
    for (const enfant of groupe.children) {
      if (enfant.position.y > 0.06) continue;
      const blob = new THREE.Mesh(blobPartage.geometrie, blobPartage.materiau);
      blob.rotation.x = -Math.PI / 2;
      blob.position.y = 0.02;
      blob.visible = true;
      blob.renderOrder = 3;
      blob.userData.blob = true;
      blob.userData.modeleImporte = true;
      enfant.add(blob);
    }
    const visibleVoulue = primitive.visible;
    groupe.visible = visibleVoulue;
    if (indicesRestants.length === 0) {
      primitive.visible = false;
      this.modelesHabilles.add(node.id);
    } else if (primitive instanceof THREE.InstancedMesh && node.instances) {
      // Les emplacements non clones gardent leur primitive : rien ne disparait.
      const matrice = new THREE.Matrix4();
      indicesRestants.forEach((indice, rang) => {
        matrice.fromArray(node.instances as Float32Array, indice * 16);
        primitive.setMatrixAt(rang, matrice);
      });
      primitive.count = indicesRestants.length;
      primitive.instanceMatrix.needsUpdate = true;
      primitive.visible = visibleVoulue;
    }
    this.scene.add(groupe);
    this.objects.set(`${node.id}__modele`, groupe);
    this.ombreARefaire = true;

    /*
     * Un modele unique peut etre pilote ensuite : c est ainsi qu un personnage
     * marche. Le mixeur associe est celui cree pour ce noeud, jamais « le
     * dernier mixeur cree » (qui pouvait etre celui d un autre personnage).
     */
    const conteneur = groupe.children[0];
    if (conteneur && groupe.children.length === 1) {
      const clipCourant =
        ref.animation === undefined ? undefined : (trouverClip(clips, ref.animation) ?? clips[0]);
      /*
       * Releves une seule fois : les os du squelette pour les gestes, et les
       * maillages porteurs de cibles morphologiques pour le visage. Un siege
       * ou un objet mobile n a ni l un ni l autre, et reste ignore ensuite.
       */
      const os = new Map<string, THREE.Object3D>();
      const visage: THREE.Mesh[] = [];
      conteneur.traverse((objet) => {
        if (objet.name.startsWith('Bip01')) os.set(objet.name, objet);
        const maillage = objet as THREE.Mesh;
        if (maillage.isMesh && maillage.morphTargetDictionary) visage.push(maillage);
      });
      this.pilotes.set(node.id, {
        conteneur,
        mixeur: mixeurPilote,
        clips,
        // Sans l action courante, le premier changement d animation se ferait
        // sans fondu, ce qui se voit immediatement.
        actionCourante:
          mixeurPilote && clipCourant ? mixeurPilote.clipAction(clipCourant) : undefined,
        animation: ref.animation,
        tache: undefined,
        os,
        phase: [...node.id].reduce((acc, c) => acc + c.charCodeAt(0), 0) % 17,
        regard: { yaw: 0, pitch: 0 },
        visage,
        // Seuls les pilotables (sieges) reappliquent l offset au
        // deplacement ; voir le commentaire du champ dans `PiloteModele`.
        offsetY: ref.pilotable === true ? (ref.offsetY ?? 0) : 0,
      });
    }
  }

  private createObject(node: Scene3DNode): THREE.Object3D | undefined {
    const material = this.materialFor(node.material, node);
    const geometry = this.geometryFor(node);

    if (node.instances) {
      /*
       * Toutes les instances sont dessinees, toujours. Le plafond precedent
       * tronquait la scene dans l ordre des noeuds : en profil logiciel, les
       * murs compactes tombaient a un exemplaire (audit 2026-12-13, G1).
       * L economie se fait sur les clones de modeles, pas sur le batiment.
       */
      const count = node.instances.length / 16;
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < count; i += 1) {
        matrix.fromArray(node.instances, i * 16);
        mesh.setMatrixAt(i, matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (node.instanceColors) {
        const color = new THREE.Color();
        for (let i = 0; i < count; i += 1) {
          const offset = i * 4;
          color.setRGB(
            node.instanceColors[offset] ?? 1,
            node.instanceColors[offset + 1] ?? 1,
            node.instanceColors[offset + 2] ?? 1,
            THREE.SRGBColorSpace,
          );
          mesh.setColorAt(i, color);
        }
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      mesh.name = node.id;
      mesh.userData.node = node;
      mesh.visible = node.visible !== false;
      mesh.renderOrder = (node.material.opacity ?? 1) < 1 ? 10 : estDecalque(node) ? 2 : 0;
      // Le gros oeuvre instancie recoit les ombres ; il ne les projette pas,
      // sinon le soleil exterieur plongerait tout l interieur dans le noir.
      mesh.receiveShadow = this.profile.shadows;
      mesh.castShadow = false;
      if (node.static === true) mesh.matrixAutoUpdate = false;
      return mesh;
    }

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...node.position);
    if (node.rotation) mesh.rotation.set(...node.rotation);
    mesh.name = node.id;
    mesh.userData.node = node;
    mesh.visible = node.visible !== false;
    mesh.renderOrder = (node.material.opacity ?? 1) < 1 ? 10 : estDecalque(node) ? 2 : 0;
    mesh.receiveShadow = this.profile.shadows;
    const transparent = (node.material.opacity ?? 1) < 1;
    const plafondOuSol = node.id.endsWith('-ceiling') || node.id.endsWith('-floor');
    mesh.castShadow = this.profile.shadows && !transparent && !plafondOuSol;
    if (node.static === true) {
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
    }
    return mesh;
  }

  applyPatches(patches: readonly NodePatch[]): void {
    for (const patch of patches) {
      const object = this.objects.get(patch.id);
      if (!object) continue;
      if (patch.visible !== undefined) {
        /*
         * La visibilite vise l objet reel : une fois le modele pose, la
         * primitive est masquee pour de bon et c est le groupe importe
         * qui suit le patch (vue plan, zones escamotees).
         */
        const modele = this.objects.get(`${patch.id}__modele`);
        if (modele) modele.visible = patch.visible;
        object.visible = this.modelesHabilles.has(patch.id) ? false : patch.visible;
      }
      if (patch.position) object.position.set(...patch.position);

      const mesh = object as THREE.Mesh & { instanceColor?: THREE.InstancedBufferAttribute };
      if (patch.instanceColors && object instanceof THREE.InstancedMesh) {
        const color = new THREE.Color();
        const count = object.count;
        for (let i = 0; i < count; i += 1) {
          const offset = i * 4;
          color.setRGB(
            patch.instanceColors[offset] ?? 1,
            patch.instanceColors[offset + 1] ?? 1,
            patch.instanceColors[offset + 2] ?? 1,
            THREE.SRGBColorSpace,
          );
          object.setColorAt(i, color);
        }
        if (object.instanceColor) object.instanceColor.needsUpdate = true;
      }

      if (
        patch.material &&
        (mesh.material instanceof THREE.MeshStandardMaterial ||
          mesh.material instanceof THREE.MeshLambertMaterial)
      ) {
        // Le materiau est clone a la premiere modification, pour ne pas
        // repeindre tous les objets qui le partagent.
        if (!mesh.userData.ownMaterial) {
          mesh.material = mesh.material.clone();
          mesh.userData.ownMaterial = true;
        }
        const target = mesh.material as THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
        if (patch.material.color) target.color.copy(couleur(patch.material.color));
        if (patch.material.emissive) target.emissive.copy(couleur(patch.material.emissive));
        if (patch.material.emissiveIntensity !== undefined) {
          target.emissiveIntensity = patch.material.emissiveIntensity;
        }
        if (patch.material.opacity !== undefined) {
          target.opacity = patch.material.opacity;
          target.transparent = patch.material.opacity < 1;
        }
      }

      if (patch.highlighted !== undefined) {
        this.setHighlight(object, patch.id, patch.highlighted);
      }
    }
  }

  /** Mise en evidence contextuelle : une emission legere, sans changer la geometrie. */
  private setHighlight(object: THREE.Object3D, id: string, on: boolean): void {
    const mesh = object as THREE.Mesh;
    if (
      !(mesh.material instanceof THREE.MeshStandardMaterial) &&
      !(mesh.material instanceof THREE.MeshLambertMaterial)
    ) {
      return;
    }
    if (on === this.highlighted.has(id)) return;
    if (!mesh.userData.ownMaterial) {
      mesh.material = mesh.material.clone();
      mesh.userData.ownMaterial = true;
    }
    const material = mesh.material as THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
    if (on) {
      mesh.userData.previousEmissive = material.emissive.clone();
      material.emissive.setRGB(0.12, 0.45, 0.6);
      material.emissiveIntensity = 1;
      this.highlighted.add(id);
    } else {
      const previous = mesh.userData.previousEmissive as THREE.Color | undefined;
      material.emissive.copy(previous ?? new THREE.Color(0, 0, 0));
      this.highlighted.delete(id);
    }
  }

  setCamera(state: CameraState): void {
    const duration = state.transitionMs ?? 0;
    /*
     * La camera est reglee a chaque image. Relancer la transition a chaque
     * appel la faisait repartir sans cesse de la position courante pour une
     * duree pleine : elle approchait sa cible sans jamais l atteindre, et un
     * cadrage de piece demandait plusieurs secondes au lieu de sept dixiemes.
     * Une transition ne demarre donc que si la destination a reellement change.
     */
    if (duration > 0 && this.transition && memeCadrage(this.transition.to, state)) {
      this.target = state;
      return;
    }
    if (duration > 0) {
      this.transition = {
        from: {
          ...this.target,
          position: [this.camera.position.x, this.camera.position.y, this.camera.position.z],
        },
        to: state,
        startedAt: performance.now(),
        durationMs: duration,
      };
    } else {
      this.transition = undefined;
      this.camera.position.set(...state.position);
      this.camera.lookAt(...state.target);
      this.camera.fov = state.fov;
      this.camera.updateProjectionMatrix();
    }
    this.target = state;
  }

  /**
   * Changement de qualite en place, sans reconstruire la scene.
   *
   * Avant, chaque changement re-clonait tout le mobilier, relancait les
   * animations et replacait les personnages. Seuls le pixelRatio, les
   * ombres, les lumieres ponctuelles, la distance, l anisotropie et le
   * budget de clones animes changent ici. L antialiasing reste celui du
   * montage (fige par WebGL) : le pixelRatio compense.
   */
  setQuality(profile: QualityProfile): void {
    const ancien = this.profile;
    this.profile = profile;
    this.renderer?.setPixelRatio(profile.pixelRatio);
    this.appliquerOmbres();
    this.appliquerDistance();
    this.clonesRestants = Math.max(0, profile.maxModelesClones - this.clonesUtilises);
    this.scene.traverse((objet) => {
      if (objet.userData.ponctuelle) {
        objet.visible = profile.quality !== 'performance';
      }
      if (objet.userData.blob) {
        // Toujours visibles, alpha reduit avec les ombres reelles :
        // elles ancrent les meubles au sol sans salir la scene.
        objet.visible = true;
        const materiau = (objet as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (materiau) materiau.opacity = profile.shadows ? 0.45 : 1;
      }
      const lumiere = objet as THREE.DirectionalLight;
      if (lumiere.isDirectionalLight) {
        lumiere.castShadow = profile.shadows;
        if (!profile.shadows) {
          lumiere.shadow.map?.dispose();
          lumiere.shadow.map = null;
        }
      }
      const mesh = objet as THREE.Mesh;
      if (mesh.isMesh && objet.userData.modeleImporte && !objet.userData.blob) {
        mesh.castShadow = profile.shadows;
        mesh.receiveShadow = profile.shadows;
      }
      if (mesh.isMesh && !objet.userData.blob) {
        const materiaux = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const materiau of materiaux) {
          if (materiau) {
            reglerTexturesMateriau(materiau, profile.anisotropie, this.texturesReglees);
          }
        }
      }
    });
    const environnementChange =
      (ancien.quality === 'performance') !== (profile.quality === 'performance');
    if (environnementChange) {
      this.scene.environment =
        profile.quality === 'performance' ? null : (this.environnement ?? null);
    }
    if ((ancien.shadows !== profile.shadows || environnementChange) && this.renderer) {
      // Basculer les ombres exige de recompiler les materiaux.
      this.scene.traverse((objet) => {
        const mesh = objet as THREE.Mesh;
        const materiaux = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const materiau of materiaux) {
          if (materiau) materiau.needsUpdate = true;
        }
      });
    }
    const permise = this.chainePermise();
    if (this.chaine && !permise) {
      this.chaine.liberer();
      this.chaine = undefined;
      if (this.renderer) this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    } else if (!this.chaine && permise) {
      this.activerChaine();
    }
    this.traiterModelesEnAttente();
    this.resize();
  }

  resize(): void {
    const canvas = this.canvas;
    const renderer = this.renderer;
    if (!canvas || !renderer) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(2, Math.round(rect.width));
    const height = Math.max(2, Math.round(rect.height));
    // setSize realloue le tampon de dessin : pendant un
    // redimensionnement de fenetre, les evenements pleuvent souvent
    // a taille inchangee (barres de defilement, zoom) ; ne rien
    // refaire dans ce cas.
    if (width === this.derniereLargeur && height === this.derniereHauteur) return;
    this.derniereLargeur = width;
    this.derniereHauteur = height;
    renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.chaine) {
      const taille = new THREE.Vector2();
      renderer.getDrawingBufferSize(taille);
      this.chaine.redimensionner(Math.max(2, Math.round(taille.x)), Math.max(2, Math.round(taille.y)));
    }
  }

  setPause(pause: boolean): void {
    this.enPause = pause;
    if (!pause) this.horloge.getDelta();
  }

  start(): void {
    if (this.frame !== undefined || typeof requestAnimationFrame === 'undefined') return;
    let last = performance.now();
    const loop = (now: number): void => {
      if (this.enPause) {
        // Un poste Linux ouvert emule un processeur : dessiner le campus
        // derriere lui affame le demarrage, surtout en rendu logiciel.
        last = now;
        this.frame = requestAnimationFrame(loop);
        return;
      }
      const delta = now - last;
      // Cadence plafonnee au profil : dessiner plus vite que la cible ne
      // sert a rien et affame le fil principal sur les machines faibles.
      if (delta < 1000 / this.profile.targetFps - 1) {
        this.frame = requestAnimationFrame(loop);
        return;
      }
      last = now;
      if (delta > 0 && delta < 2000) {
        this.frameTimes.push(delta);
        if (this.frameTimes.length > 90) this.frameTimes.shift();
      }
      this.advanceTransition(now);
      // Les personnages animes avancent au rythme reel, borne apres un onglet
      // masque pour eviter un saut d animation.
      const ecoule = Math.min(0.1, this.horloge.getDelta());
      for (const mixeur of this.mixeurs) mixeur.update(ecoule);
      this.appliquerGestes(now / 1000, ecoule);
      // Modeles en attente : on re-teste la distance quand la camera bouge.
      /*
       * Culling des lumieres ponctuelles hors de portee : chacune coute
       * un calcul par fragment. Re-evalue deux fois par seconde.
       */
      if (now - this.dernierCullingLumieres > 500) {
        this.dernierCullingLumieres = now;
        for (const objet of this.scene.children) {
          if (objet.userData.ponctuelle) {
            const lumiere = objet as THREE.PointLight;
            const portee = lumiere.distance > 0 ? lumiere.distance : 12;
            lumiere.visible =
              this.profile.quality !== 'performance' &&
              lumiere.position.distanceTo(this.camera.position) < portee + 7;
          }
        }
      }
      if (this.modelesEnAttente.length > 0 && now - this.dernierTriModeles > 500) {
        this.dernierTriModeles = now;
        this.traiterModelesEnAttente();
      }
      if (this.renderer && this.ombreARefaire && this.profile.shadows) {
        this.renderer.shadowMap.needsUpdate = true;
        this.ombreARefaire = false;
      }
      const debutRendu = performance.now();
      if (!this.peindreImage()) this.renderer?.render(this.scene, this.camera);
      const cout = performance.now() - debutRendu;
      this.coutsRendu.push(cout);
      if (this.coutsRendu.length > 60) this.coutsRendu.shift();
      this.degraderSiLent(now);
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  /**
   * Degradation dynamique, uniquement en reglage automatique : si le cout de
   * rendu moyen depasse durablement le budget d image, on descend d un cran
   * (jamais de remontee automatique, pour eviter les oscillations). Un
   * reglage manuel de qualite n est jamais contredit.
   */
  private degraderSiLent(now: number): void {
    if (!this.profile.automatique || this.coutsRendu.length < 45) return;
    if (now - this.derniereDegradation < 6000) return;
    const moyenne =
      this.coutsRendu.reduce((total, valeur) => total + valeur, 0) / this.coutsRendu.length;
    if (moyenne < 1000 / this.profile.targetFps) return;
    const suivant = degradeProfile(this.profile);
    if (!suivant) return;
    this.derniereDegradation = now;
    this.coutsRendu = [];
    console.warn(`Qualite 3D degradee automatiquement : ${suivant.quality}`);
    this.setQuality(suivant);
  }

  private advanceTransition(now: number): void {
    const transition = this.transition;
    if (!transition) return;
    const progress = easeInOut((now - transition.startedAt) / transition.durationMs);
    const position = lerpVec3(transition.from.position, transition.to.position, progress);
    const target = lerpVec3(transition.from.target, transition.to.target, progress);
    this.camera.position.set(...position);
    this.camera.lookAt(...target);
    this.camera.fov = transition.from.fov + (transition.to.fov - transition.from.fov) * progress;
    this.camera.updateProjectionMatrix();
    if (progress >= 1) this.transition = undefined;
  }

  stop(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }

  pick(clientX: number, clientY: number): PickHit | undefined {
    const canvas = this.canvas;
    if (!canvas) return undefined;
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    /*
     * Seuls les noeuds interactifs sont raycastes : raycaster tout le scene
     * testait chaque instance du gros oeuvre a chaque mouvement de souris.
     * L occlusion est ensuite verifiee analytiquement sur les volumes de
     * collision : on ne clique plus une porte a travers un mur.
     */
    const cibles = [...this.objects.values()].filter(
      (objet) => (objet.userData.node as Scene3DNode | undefined)?.interactive !== undefined,
    );
    const hits = this.raycaster.intersectObjects(cibles, false);
    const colliders = this.description?.colliders ?? [];
    for (const hit of hits) {
      const node = hit.object.userData.node as Scene3DNode | undefined;
      if (!node || node.interactive === undefined) continue;
      const point: Vec3 = [hit.point.x, hit.point.y, hit.point.z];
      const origine: Vec3 = [
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
      ];
      if (segmentBloque(origine, point, colliders, 0.35)) continue;
      return {
        nodeId: node.id,
        interactive: node.interactive,
        point,
        distance: hit.distance,
      };
    }
    return undefined;
  }

  project(position: Vec3): { x: number; y: number; visible: boolean } {
    const canvas = this.canvas;
    if (!canvas) return { x: 0, y: 0, visible: false };
    const rect = canvas.getBoundingClientRect();
    const vector = new THREE.Vector3(...position).project(this.camera);
    return {
      x: (vector.x * 0.5 + 0.5) * rect.width,
      y: (-vector.y * 0.5 + 0.5) * rect.height,
      visible: vector.z > -1 && vector.z < 1,
    };
  }

  /**
   * Dimensions reelles d un objet de la scene, apres chargement.
   * Sert aux verifications d echelle : une mesure vaut mieux qu une hypothese.
   */
  mesurer(nodeId: string): { largeur: number; hauteur: number; profondeur: number } | undefined {
    const objet = this.objects.get(`${nodeId}__modele`) ?? this.objects.get(nodeId);
    if (!objet) return undefined;
    const boite = new THREE.Box3().setFromObject(objet);
    const taille = new THREE.Vector3();
    boite.getSize(taille);
    return {
      largeur: Number(taille.x.toFixed(3)),
      hauteur: Number(taille.y.toFixed(3)),
      profondeur: Number(taille.z.toFixed(3)),
    };
  }

  /**
   * Deplace un modele pilote et ajuste son animation.
   *
   * Le changement d animation se fait en fondu : un passage instantane de la
   * marche a l arret se voit immediatement comme un defaut. La duree reste
   * courte, de l ordre d un quart de seconde.
   */
  deplacerModele(
    nodeId: string,
    position: Vec3,
    orientation: number,
    animation?: string,
    tache?: string,
  ): void {
    const pilote = this.pilotes.get(nodeId);
    if (!pilote) return;
    const avant = pilote.conteneur.position;
    if (Math.hypot(position[0] - avant.x, position[2] - avant.z) > 0.01) {
      this.ombreARefaire = true;
    }
    // L offset vertical du pilotable (siege) suit le deplacement : la
    // position recue est le centre de la primitive, le conteneur doit
    // rester pose au sol (y = 0,575 - 0,575 = 0 pour un siege occupe).
    pilote.conteneur.position.set(
      position[0],
      position[1] + pilote.offsetY,
      position[2],
    );
    pilote.conteneur.rotation.y = orientation;
    pilote.conteneur.updateMatrix();
    if (tache !== undefined) pilote.tache = tache;

    if (animation === undefined || animation === pilote.animation) return;
    const mixeur = pilote.mixeur;
    if (!mixeur || pilote.clips.length === 0) return;
    const clip = trouverClip(pilote.clips, animation);
    if (!clip) return;
    const suivante = mixeur.clipAction(clip);
    suivante.reset().play();
    if (pilote.actionCourante) {
      pilote.actionCourante.crossFadeTo(suivante, 0.28, false);
    }
    pilote.actionCourante = suivante;
    pilote.animation = animation;
  }

  /**
   * Gestes de tache et vie du personnage, par-dessus les clips.
   *
   * Aucun clip taper/brancher n existe dans les modeles Rocketbox : on anime
   * donc les os des bras, des mains et de la tete en surcouche, apres la
   * mise a jour des mixeurs (qui reecrivent les transformations absolues a
   * chaque image). La vivacite (regard, paupieres, bouche, souffle) suit la
   * meme regle et s applique a tous les personnages, meme immobiles : un
   * personnage en train de marcher cligne et respire aussi.
   */
  private appliquerGestes(temps: number, ecoule: number): void {
    for (const pilote of this.pilotes.values()) {
      // Un siege ou un objet mobile n a pas de squelette Bip01 : rien a faire.
      if (pilote.os.size === 0) continue;
      const os = (nom: string) => pilote.os.get(`Bip01 ${nom}`);
      const t = temps + pilote.phase;
      const tete = os('Head');
      if (pilote.tache !== undefined && pilote.tache !== 'se-deplacer') {
        const avantBrasG = os('L Forearm');
        const avantBrasD = os('R Forearm');
        const mainG = os('L Hand');
        const mainD = os('R Hand');
        const brasD = os('R UpperArm');
        switch (pilote.tache) {
          case 'taper':
            // Frappe clavier : avant-bras alternes, mains actives, tete penchee.
            if (avantBrasG) avantBrasG.rotation.x += Math.sin(t * 9.1) * 0.09;
            if (avantBrasD) avantBrasD.rotation.x += Math.sin(t * 9.1 + Math.PI) * 0.09;
            if (mainG) mainG.rotation.x += Math.sin(t * 13.7) * 0.12;
            if (mainD) mainD.rotation.x += Math.sin(t * 13.7 + 1.3) * 0.12;
            if (tete) tete.rotation.x += 0.16 + Math.sin(t * 0.9) * 0.03;
            break;
          case 'brancher':
            // Bras droit leve vers la baie, gestes courts de branchement.
            if (brasD) brasD.rotation.z += -0.55 + Math.sin(t * 1.7) * 0.12;
            if (avantBrasD) avantBrasD.rotation.x += Math.sin(t * 3.4) * 0.18;
            if (mainD) mainD.rotation.x += Math.sin(t * 5.1) * 0.15;
            if (tete) tete.rotation.x += 0.08 + Math.sin(t * 0.7) * 0.04;
            break;
          case 'verifier-baie':
            // Balayage du regard le long des equipements, main qui suit.
            if (tete) tete.rotation.y += Math.sin(t * 0.55) * 0.38;
            if (brasD) brasD.rotation.z += -0.3 + Math.sin(t * 0.55) * 0.18;
            if (avantBrasD) avantBrasD.rotation.x += Math.sin(t * 2.2) * 0.1;
            break;
          case 'former':
          case 'superviser':
          case 'accueillir':
          case 'discuter':
            if (tete) {
              tete.rotation.x += Math.sin(t * 1.9) * 0.05;
              tete.rotation.y += Math.sin(t * 0.8) * 0.1;
            }
            if (avantBrasG) avantBrasG.rotation.x += Math.sin(t * 2.6) * 0.07;
            if (avantBrasD) avantBrasD.rotation.x += Math.sin(t * 2.6 + 0.9) * 0.07;
            break;
          default:
            // Pause : respiration et regard qui vit.
            if (tete) {
              tete.rotation.x += Math.sin(t * 1.1) * 0.03;
              tete.rotation.y += Math.sin(t * 0.45) * 0.16;
            }
        }
      }
      this.appliquerVivacite(pilote, t, ecoule, tete);
    }
  }

  /**
   * Couche de vivacite commune a tous les personnages.
   *
   * Le regard se pose sur le visiteur quand la personne lui parle, sinon il
   * derive doucement. Les paupieres se ferment a leur propre rythme, la
   * machoire suit la parole, la poitrine respire, un leger sourire ne quitte
   * jamais tout a fait le visage. Rien ici ne depend du hasard global : la
   * graine du personnage fixe le rythme, donc une capture est reproductible.
   */
  private appliquerVivacite(
    pilote: PiloteModele,
    t: number,
    ecoule: number,
    tete: THREE.Object3D | undefined,
  ): void {
    const graine = pilote.phase;
    const os = (nom: string) => pilote.os.get(`Bip01 ${nom}`);

    // Regard : derive au repos, vise le joueur pendant la conversation.
    const repos = regardAuRepos(t, graine);
    let viseYaw = repos.yaw;
    let visePitch = repos.pitch;
    if (pilote.tache === 'discuter' && tete) {
      const position = tete.getWorldPosition(new THREE.Vector3());
      const vise = regardVise(
        [position.x, position.y, position.z],
        pilote.conteneur.rotation.y,
        [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      );
      viseYaw = vise.yaw;
      visePitch = vise.pitch;
    }
    const reactivite = pilote.tache === 'discuter' ? 5 : 1.4;
    const lissage = ecoule > 0 ? 1 - Math.exp(-ecoule * reactivite) : 0;
    pilote.regard.yaw += (viseYaw - pilote.regard.yaw) * lissage;
    pilote.regard.pitch += (visePitch - pilote.regard.pitch) * lissage;
    // La nuque prend un quart du mouvement : la tete tourne sans se detacher.
    const cou = os('Neck');
    if (cou) {
      cou.rotation.y += pilote.regard.yaw * 0.25;
      cou.rotation.x += pilote.regard.pitch * 0.25;
    }
    if (tete) {
      tete.rotation.y += pilote.regard.yaw * 0.8;
      tete.rotation.x += pilote.regard.pitch * 0.8;
    }

    // Souffle : la poitrine se souleve lentement, jamais en cadence avec un voisin.
    const souffle = respiration(t, graine);
    const ventre = os('Spine1');
    const poitrine = os('Spine2');
    if (ventre) ventre.rotation.x += souffle.poitrine * 0.6;
    if (poitrine) poitrine.rotation.x += souffle.poitrine;

    if (pilote.visage.length === 0) return;
    const ferme = clignement(t, graine);
    const bouche = pilote.animation === 'talk' ? boucheQuiParle(t, graine) : undefined;
    const accueil = pilote.tache === 'discuter' || pilote.tache === 'accueillir';
    const chaleur = Math.min(0.46, sourire(t, graine) + (accueil ? 0.12 : 0));
    for (const maillage of pilote.visage) {
      const dictionnaire = maillage.morphTargetDictionary;
      const influences = maillage.morphTargetInfluences;
      if (!dictionnaire || !influences) continue;
      const poser = (nom: string, valeur: number): void => {
        const rang = dictionnaire[nom];
        if (rang !== undefined) influences[rang] = valeur;
      };
      poser('AK_09_EyeBlinkLeft', ferme);
      poser('AK_10_EyeBlinkRight', ferme);
      poser('AK_44_MouthSmileLeft', chaleur);
      poser('AK_45_MouthSmileRight', chaleur);
      poser('AK_07_CheekSquintLeft', chaleur * 0.4);
      poser('AK_08_CheekSquintRight', chaleur * 0.4);
      poser('AK_25_JawOpen', bouche ? bouche.ouverture : 0);
      poser('AA_VI_10_aa', bouche ? bouche.aa : 0);
      poser('AA_VI_11_E', bouche ? bouche.e : 0);
      poser('AA_VI_12_I', bouche ? bouche.i : 0);
      poser('AA_VI_13_O', bouche ? bouche.o : 0);
      poser('AA_VI_14_U', bouche ? bouche.u : 0);
    }
  }

  stats(): RenderStats {
    const info = this.renderer?.info;
    const average =
      this.frameTimes.length === 0
        ? 0
        : this.frameTimes.reduce((sum, value) => sum + value, 0) / this.frameTimes.length;
    // frameMs mesure le cout de rendu, pas l intervalle plafonne entre images.
    const coutMoyen =
      this.coutsRendu.length === 0
        ? 0
        : this.coutsRendu.reduce((sum, value) => sum + value, 0) / this.coutsRendu.length;
    return {
      fps: average === 0 ? 0 : Math.round(1000 / average),
      frameMs: Math.round(coutMoyen * 100) / 100,
      drawCalls: info?.render.calls ?? 0,
      triangles: info?.render.triangles ?? 0,
    };
  }

  dispose(): void {
    this.stop();
    this.generation += 1;
    this.modelesEnAttente = [];
    this.libererScene();
    this.blobGeometrie?.dispose();
    this.blobMateriau?.dispose();
    this.blobTexture?.dispose();
    this.blobGeometrie = undefined;
    this.blobMateriau = undefined;
    this.blobTexture = undefined;
    for (const cube of this.cubesAdoucis.values()) cube.dispose();
    this.cubesAdoucis.clear();
    for (const boite of this.boitesArrondies.values()) boite.dispose();
    this.boitesArrondies.clear();
    this.cubeSimpleCache?.dispose();
    this.cubeSimpleCache = undefined;
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
    for (const base of this.texturesBase.values()) {
      base.map.dispose();
      base.normalMap.dispose();
      base.roughnessMap.dispose();
    }
    this.texturesBase.clear();
    this.modelesHabilles.clear();
    this.ciel?.dispose();
    this.ciel = undefined;
    this.environnement?.dispose();
    this.environnement = undefined;
    this.chargeur.dispose();
    this.objects.clear();
    this.pilotes.clear();
    this.highlighted.clear();
    this.chaine?.liberer();
    this.chaine = undefined;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = undefined;
    this.canvas = undefined;
  }
}

/** Chargement paresseux : Three.js n entre jamais dans le paquet initial. */
export async function createThreeRenderer(profile: QualityProfile): Promise<Renderer3D> {
  return new ThreeRenderer(profile);
}
