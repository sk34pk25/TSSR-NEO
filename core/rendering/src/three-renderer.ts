import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { assetById, type AssetSpec } from './asset-registry.ts';
import { degradeProfile, type QualityProfile } from './capabilities.ts';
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
function cubeAdouci(chanfrein = 0.02, segments = 2): THREE.BufferGeometry {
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
  geometrie.computeVertexNormals();
  return geometrie;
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
 * Texture procedurale en niveaux de gris, multipliee par la couleur du
 * materiau. Zero octet telecharge, et les grandes surfaces cessent d etre
 * des aplats : dalles de moquette, lames de parquet, grain de pelouse.
 */
function textureProcedurale(
  kind: NonNullable<MaterialSpec['texture']>,
  taille = 256,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = taille;
  canvas.height = taille;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Les motifs ci-dessous sont dessines dans un repere 256 px.
    ctx.scale(taille / 256, taille / 256);
    ctx.fillStyle = '#ececec';
    ctx.fillRect(0, 0, 256, 256);
    // Bruit deterministe : meme rendu a chaque chargement.
    let graine = 1234567;
    const alea = (): number => {
      graine = (graine * 1103515245 + 12345) % 2147483648;
      return graine / 2147483648;
    };
    const grain = (nombre: number, alpha: number, longueur = 2): void => {
      for (let i = 0; i < nombre; i += 1) {
        const v = 150 + Math.floor(alea() * 105);
        ctx.fillStyle = `rgba(${v},${v},${v},${alpha})`;
        ctx.fillRect(alea() * 256, alea() * 256, longueur, longueur);
      }
    };
    if (kind === 'dalles' || kind === 'plafond') {
      if (kind === 'dalles') {
        // Damier discret : deux tons alternes, lisible de loin sans crier.
        ctx.fillStyle = 'rgba(120,120,120,0.10)';
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillRect(128, 128, 128, 128);
      }
      grain(1400, 0.12);
      ctx.strokeStyle = 'rgba(60,60,60,0.5)';
      ctx.lineWidth = 3;
      ctx.strokeRect(0, 0, 256, 256);
      ctx.beginPath();
      ctx.moveTo(128, 0);
      ctx.lineTo(128, 256);
      ctx.moveTo(0, 128);
      ctx.lineTo(256, 128);
      ctx.stroke();
      if (kind === 'plafond') {
        ctx.fillStyle = 'rgba(90,90,90,0.5)';
        for (let y = 16; y < 256; y += 24)
          for (let x = 16; x < 256; x += 24) ctx.fillRect(x, y, 3, 3);
      }
    } else if (kind === 'parquet') {
      for (let lame = 0; lame < 4; lame += 1) {
        const y = lame * 64;
        ctx.fillStyle = `rgba(${185 + lame * 12},${185 + lame * 12},${185 + lame * 12},0.55)`;
        ctx.fillRect(0, y, 256, 64);
        ctx.strokeStyle = 'rgba(80,80,80,0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(256, y);
        ctx.moveTo(((lame * 97) % 256) + 40, y);
        ctx.lineTo(((lame * 97) % 256) + 40, y + 64);
        ctx.stroke();
        for (let i = 0; i < 26; i += 1) {
          ctx.strokeStyle = `rgba(120,120,120,${0.12 + alea() * 0.15})`;
          ctx.beginPath();
          const yy = y + 6 + alea() * 52;
          ctx.moveTo(0, yy);
          ctx.bezierCurveTo(80, yy + alea() * 4 - 2, 170, yy + alea() * 4 - 2, 256, yy);
          ctx.stroke();
        }
      }
    } else if (kind === 'pelouse') {
      grain(11000, 0.42, 2);
      for (let i = 0; i < 500; i += 1) {
        ctx.fillStyle = `rgba(${90 + alea() * 70},${90 + alea() * 70},${90 + alea() * 70},0.25)`;
        ctx.beginPath();
        ctx.arc(alea() * 256, alea() * 256, 4 + alea() * 14, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'bitume') {
      grain(8000, 0.36, 2);
    } else {
      grain(3000, 0.14);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export class ThreeRenderer implements Renderer3D {
  private renderer: THREE.WebGLRenderer | undefined;
  private canvas: HTMLCanvasElement | undefined;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 200);
  private objects = new Map<string, THREE.Object3D>();
  private materials = new Map<string, THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>();
  /** Materiaux importes convertis en Lambert (profil performance). */
  private materiauxLambert = new WeakMap<THREE.Material, THREE.MeshLambertMaterial>();
  private profile: QualityProfile;
  private frame: number | undefined;
  private enPause = false;
  private raycaster = new THREE.Raycaster();
  private description: Scene3D | undefined;
  private frameTimes: number[] = [];
  private highlighted = new Set<string>();
  private readonly chargeur: ChargeurDeModeles;
  /** Mixeurs d animation actifs, avances a chaque image. */
  private readonly mixeurs: THREE.AnimationMixer[] = [];
  /** Modeles pilotables apres coup : personnages, portes, elements mobiles. */
  private readonly pilotes = new Map<
    string,
    {
      conteneur: THREE.Object3D;
      mixeur: THREE.AnimationMixer | undefined;
      clips: THREE.AnimationClip[];
      actionCourante: THREE.AnimationAction | undefined;
      animation: string | undefined;
    }
  >();
  private readonly horloge = new THREE.Clock();
  private cubeAdouciCache: THREE.BufferGeometry | undefined;
  private cubeSimpleCache: THREE.BufferGeometry | undefined;
  private readonly textures = new Map<string, THREE.CanvasTexture>();
  private environnement: THREE.Texture | undefined;
  /** Facteur d echelle par modele, mesure une fois sur une pose de reference. */
  private readonly echelles = new Map<string, number>();
  /** Numero de scene : une reponse tardive ne doit pas polluer la suivante. */
  private generation = 0;
  /** Clones de modeles restants dans le budget global du profil. */
  private clonesRestants = 0;
  private clonesUtilises = 0;
  /** Modeles en attente de chargement (distance ou concurrence). */
  private modelesEnAttente: { node: Scene3DNode; primitive: THREE.Object3D }[] = [];
  private chargementsEnCours = 0;
  private dernierTriModeles = 0;
  /** Ombre de contact partagee : une geometrie et un materiau pour tous. */
  private blobGeometrie: THREE.CircleGeometry | undefined;
  private blobMateriau: THREE.MeshBasicMaterial | undefined;
  /** Couts de rendu mesures (pas l intervalle entre images). */
  private coutsRendu: number[] = [];
  private derniereDegradation = 0;
  private ombreARefaire = true;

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
      antialias: this.profile.quality !== 'performance',
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.profile.pixelRatio);
    // Rendu filmique et espace colorimetrique explicites : sans eux les
    // couleurs delavees ecrasent le contraste entre murs, sols et mobilier.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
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

  /** Plan lointain selon la distance de rendu du profil. */
  private appliquerDistance(): void {
    this.camera.far = 45 + 120 * this.profile.drawDistance;
    this.camera.updateProjectionMatrix();
  }

  /** Rayon de chargement des silhouettes detaillees, en metres. */
  private rayonChargement(): number {
    return 8 + 28 * this.profile.drawDistance;
  }

  private materialFor(
    spec: MaterialSpec,
    node?: Scene3DNode,
  ): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
    /*
     * Repetition de texture proportionnelle a la taille reelle pour les
     * grandes surfaces posees directement (sols, terrain). Pour les groupes
     * compactes (geometrie unitaire, echelle dans les matrices), une
     * repetition faible evite le grain etire sur les longs murs.
     */
    let repX = 2;
    let repZ = 2;
    if (node?.size && !node.instances) {
      repX = node.size[0] > 1.5 ? Math.max(1, Math.round(node.size[0] / 2)) : 2;
      repZ = (node.size[2] ?? 0) > 1.5 ? Math.max(1, Math.round((node.size[2] ?? 2) / 2)) : 2;
    }
    const key = JSON.stringify(spec) + (spec.texture ? `:${repX}x${repZ}` : '');
    const existing = this.materials.get(key);
    if (existing) return existing;
    const transparent = (spec.opacity ?? 1) < 1;
    /*
     * En performance, Lambert remplace le materiau standard : pas de BRDF
     * metallique ni d IBL a evaluer par fragment, ce qui comptait double
     * en rendu logiciel. Couleur, emission et texture sont conservees.
     */
    const material =
      this.profile.quality === 'performance'
        ? new THREE.MeshLambertMaterial({
            color: couleur(spec.color),
            transparent,
            opacity: spec.opacity ?? 1,
            depthWrite: !transparent,
          })
        : new THREE.MeshStandardMaterial({
            color: couleur(spec.color),
            metalness: spec.metallic ?? 0.2,
            roughness: spec.roughness ?? 0.7,
            transparent,
            opacity: spec.opacity ?? 1,
            // Un vitrage qui ecrit dans le tampon de profondeur masque ce qui est
            // derriere lui selon l ordre de dessin : les transparents n ecrivent pas.
            depthWrite: !transparent,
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
    if (spec.texture && typeof document !== 'undefined') {
      const tailleTexture = Math.max(64, Math.round(256 * this.profile.textureScale));
      const cleTexture = `${spec.texture}:${repX}x${repZ}:${tailleTexture}`;
      let texture = this.textures.get(cleTexture);
      if (!texture) {
        texture = textureProcedurale(spec.texture, tailleTexture);
        texture.repeat.set(repX, repZ);
        texture.anisotropy = this.profile.quality === 'performance' ? 1 : 4;
        this.textures.set(cleTexture, texture);
      }
      material.map = texture;
    }
    this.materials.set(key, material);
    return material;
  }

  private geometryFor(node: Scene3DNode): THREE.BufferGeometry {
    const detailed = this.profile.quality === 'quality' || this.profile.quality === 'ultra';
    switch (node.kind) {
      case 'plane': {
        const [w = 1, , d = 1] = node.size ?? [1, 1, 1];
        const geometry = new THREE.PlaneGeometry(w, d);
        geometry.rotateX(-Math.PI / 2);
        return geometry;
      }
      case 'cylinder':
        return new THREE.CylinderGeometry(
          node.radius ?? 0.1,
          node.radius ?? 0.1,
          node.height ?? 1,
          detailed ? 16 : 8,
        );
      case 'sphere':
        return new THREE.SphereGeometry(node.radius ?? 0.1, detailed ? 16 : 8, detailed ? 12 : 6);
      case 'tube': {
        const points = (node.path ?? []).map((p) => new THREE.Vector3(p[0], p[1], p[2]));
        if (points.length < 2) return new THREE.BufferGeometry();
        const curve = new THREE.CatmullRomCurve3(points);
        return new THREE.TubeGeometry(
          curve,
          detailed ? 12 : 6,
          node.radius ?? 0.006,
          detailed ? 6 : 4,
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
         */
        if (w === 1 && h === 1 && d === 1 && node.instances) {
          /*
           * En profil performance, la boite simple remplace le cube
           * chanfreine : 12 triangles contre 140, multiplies par les quelque
           * 6 700 instances du campus, le chanfrein coutait pres d un million
           * de triangles par image et ecrasait les machines sans pilote
           * graphique (0,5 image/s mesuree en rendu logiciel, e2e en timeout).
           * A la resolution de ce profil, le chanfrein est invisible.
           */
          if (this.profile.quality === 'performance') {
            this.cubeSimpleCache ??= new THREE.BoxGeometry(1, 1, 1);
            return this.cubeSimpleCache;
          }
          this.cubeAdouciCache ??= cubeAdouci(0.025);
          return this.cubeAdouciCache;
        }
        return new THREE.BoxGeometry(w, h, d);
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
    this.clonesRestants = this.profile.maxModelesClones;
    this.clonesUtilises = 0;
    this.ombreARefaire = true;
    this.scene.background = couleur(description.background);
    if (description.fog && this.profile.quality !== 'performance') {
      const portee = 0.45 + 0.55 * this.profile.drawDistance;
      this.scene.fog = new THREE.Fog(
        couleur(description.fog.color),
        description.fog.near * portee,
        description.fog.far * portee,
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
        // Cadre resserre sur le batiment (44 x 24 m) : 96 x 84 m donnaient
        // des ombres molles et des fuites sous les meubles.
        const cam = directional.shadow.camera;
        cam.left = -30;
        cam.right = 30;
        cam.top = 24;
        cam.bottom = -24;
        cam.near = 1;
        cam.far = 110;
        directional.shadow.bias = -0.0004;
        directional.shadow.normalBias = 0.03;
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
    this.scene.traverse((objet) => {
      const lumiere = objet as THREE.DirectionalLight;
      if (lumiere.isDirectionalLight && lumiere.shadow) {
        lumiere.shadow.map?.dispose();
        lumiere.shadow.dispose();
      }
      if (objet.userData.modeleImporte) return;
      const mesh = objet as THREE.Mesh;
      if (mesh.geometry && mesh.geometry !== this.cubeAdouciCache && mesh.geometry !== this.cubeSimpleCache) geometries.add(mesh.geometry);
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
   * Avant, tous les modeles partaient en meme temps, sans limite ni priorite,
   * et le profil performance payait le meme reseau que l ultra. Desormais :
   * quatre chargements a la fois, les personnages et le mobilier proche
   * d abord, le reste quand on s en approche (rayon du profil). La primitive
   * reste visible en attendant : aucun trou.
   */
  private traiterModelesEnAttente(): void {
    if (this.modelesEnAttente.length === 0) return;
    const rayon = this.rayonChargement();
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
    this.modelesEnAttente.sort((a, b) => distance(a.node) - distance(b.node));
    const generation = this.generation;
    while (this.chargementsEnCours < 4 && this.modelesEnAttente.length > 0) {
      const prochain = this.modelesEnAttente[0];
      if (!prochain) break;
      if (distance(prochain.node) > rayon) break;
      this.modelesEnAttente.shift();
      this.chargementsEnCours += 1;
      void this.habiller(prochain.node, prochain.primitive, generation).finally(() => {
        this.chargementsEnCours -= 1;
        if (generation === this.generation) this.traiterModelesEnAttente();
      });
    }
  }

  /**
   * Remplace la primitive d un noeud par sa silhouette reelle.
   *
   * La primitive reste dans la scene jusqu a l arrivee du modele, puis lui cede
   * la place : a aucun moment il n y a de trou. Si le budget global de clones
   * est epuise, ou si le fichier n arrive pas, elle reste simplement en place
   * (audit 2026-12-13 : les instances au-dela du plafond disparaissaient).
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
    const plafond = Math.min(total, this.clonesRestants);
    if (plafond <= 0) return;
    this.clonesRestants -= plafond;
    this.clonesUtilises += plafond;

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
       * Une silhouette detaillee ne peut pas etre instanciee comme une boite :
       * elle porte plusieurs maillages. On la clone donc par emplacement, les
       * plus proches de la camera d abord, dans le budget global du profil.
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
        action.play();
        mixeur.update(0);
        this.mixeurs.push(mixeur);
        mixeurPilote = mixeur;
      }
    }

    groupe.userData.modeleImporte = true;
    groupe.traverse((objet) => {
      objet.userData.modeleImporte = true;
      const mesh = objet as THREE.Mesh;
      if (mesh.isMesh && this.profile.quality === 'performance') {
        // Meme allegement que le procedural : les materiaux PBR importes
        // (textures normales/rugosite comprises) deviennent Lambert,
        // couleur et texture de base conservees.
        const convertir = (materiau: THREE.Material): THREE.Material => {
          if (!(materiau instanceof THREE.MeshStandardMaterial)) return materiau;
          let lambert = this.materiauxLambert.get(materiau);
          if (!lambert) {
            lambert = new THREE.MeshLambertMaterial({
              color: materiau.color,
              map: materiau.map,
              emissive: materiau.emissive,
              emissiveMap: materiau.emissiveMap,
              emissiveIntensity: materiau.emissiveIntensity,
              transparent: materiau.transparent,
              opacity: materiau.opacity,
              alphaMap: materiau.alphaMap,
              side: materiau.side,
            });
            this.materiauxLambert.set(materiau, lambert);
          }
          return lambert;
        };
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map(convertir)
          : convertir(mesh.material);
      }
      if (mesh.isMesh) {
        mesh.castShadow = this.profile.shadows;
        mesh.receiveShadow = this.profile.shadows;
        // Un personnage anime depasse sa boite de repos (bras leve, jambes
        // assises) : sans cela il disparait en bord d ecran alors qu une
        // partie du corps devrait encore etre visible.
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.frustumCulled = false;
      }
    });
    /*
     * Ombre de contact bon marche, geometrie et materiau partages : un disque
     * sombre sous chaque modele pose au sol. Visible seulement sans ombres
     * reelles ; creee dans tous les profils pour pouvoir basculer de qualite
     * sans reconstruire la scene.
     */
    this.blobGeometrie ??= new THREE.CircleGeometry(0.34, 20);
    this.blobMateriau ??= new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    for (const enfant of groupe.children) {
      // Uniquement au sol : un disque sous un ecran de bureau ou une tele
      // murale se lisait comme un objet flottant de plus.
      if (enfant.position.y > 0.06) continue;
      const blob = new THREE.Mesh(this.blobGeometrie, this.blobMateriau);
      blob.rotation.x = -Math.PI / 2;
      blob.position.y = 0.02;
      blob.visible = !this.profile.shadows;
      blob.userData.blob = true;
      blob.userData.modeleImporte = true;
      enfant.add(blob);
    }
    if (indicesRestants.length === 0) {
      primitive.visible = false;
    } else if (primitive instanceof THREE.InstancedMesh && node.instances) {
      // Les emplacements non clones gardent leur primitive : rien ne disparait.
      const matrice = new THREE.Matrix4();
      indicesRestants.forEach((indice, rang) => {
        matrice.fromArray(node.instances as Float32Array, indice * 16);
        primitive.setMatrixAt(rang, matrice);
      });
      primitive.count = indicesRestants.length;
      primitive.instanceMatrix.needsUpdate = true;
      primitive.visible = node.visible !== false;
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
      this.pilotes.set(node.id, {
        conteneur,
        mixeur: mixeurPilote,
        clips,
        // Sans l action courante, le premier changement d animation se ferait
        // sans fondu, ce qui se voit immediatement.
        actionCourante:
          mixeurPilote && clipCourant ? mixeurPilote.clipAction(clipCourant) : undefined,
        animation: ref.animation,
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
      if (patch.visible !== undefined) object.visible = patch.visible;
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
   * ombres, les lumieres ponctuelles, la distance et le budget de clones
   * changent ici. L antialiasing reste celui du montage (fige par WebGL) :
   * le pixelRatio compense.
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
      if (objet.userData.blob) objet.visible = !profile.shadows;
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
    renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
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
      // Modeles en attente : on re-teste la distance quand la camera bouge.
      if (this.modelesEnAttente.length > 0 && now - this.dernierTriModeles > 500) {
        this.dernierTriModeles = now;
        this.traiterModelesEnAttente();
      }
      if (this.renderer && this.ombreARefaire && this.profile.shadows) {
        this.renderer.shadowMap.needsUpdate = true;
        this.ombreARefaire = false;
      }
      const debutRendu = performance.now();
      this.renderer?.render(this.scene, this.camera);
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
  deplacerModele(nodeId: string, position: Vec3, orientation: number, animation?: string): void {
    const pilote = this.pilotes.get(nodeId);
    if (!pilote) return;
    const avant = pilote.conteneur.position;
    if (Math.hypot(position[0] - avant.x, position[2] - avant.z) > 0.01) {
      this.ombreARefaire = true;
    }
    pilote.conteneur.position.set(position[0], position[1], position[2]);
    pilote.conteneur.rotation.y = orientation;
    pilote.conteneur.updateMatrix();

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
    this.blobGeometrie = undefined;
    this.blobMateriau = undefined;
    this.cubeAdouciCache?.dispose();
    this.cubeAdouciCache = undefined;
    this.cubeSimpleCache?.dispose();
    this.cubeSimpleCache = undefined;
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
    this.environnement?.dispose();
    this.environnement = undefined;
    this.chargeur.dispose();
    this.objects.clear();
    this.pilotes.clear();
    this.highlighted.clear();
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
