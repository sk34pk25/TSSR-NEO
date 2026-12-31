// Étape 2 — Matière PBR (Poly Haven), personnage joueur réel du dépôt,
// étudiants figurants dessinés procéduralement.
//
// Correctif « dossier réel » appliqué : aucun voiture.glb ni passants.glb
// n'existe dans le dépôt. En revanche assets/3d/characters/character-a.glb
// existe (personnage squeletté de 1,74 m, animations Idle/Sit/Talk/Walk/Wave,
// matières f014_body / f014_head / f014_opacity) : c'est lui qui devient le
// personnage joueur, chargé depuis les assets 3D du dépôt (le greffon
// assets-3d les sert en développement et les copie à la construction).
// Les textures Poly Haven sont chargées directement depuis leur site
// (fichiers officiels 2k diff / nor_gl / arm, CORS ouvert) : aucune copie
// locale, pour ne pas dépasser les budgets de publication du projet.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { rng } from './scene-commune.js';

const BASE = 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/';

function chargerPBR(nom, repX, repY, teinte = 0xffffff) {
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const textures = {};
  for (const s of ['diff', 'nor_gl', 'arm']) {
    const t = loader.load(`${BASE}${nom}/${nom}_${s}_2k.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY);
    t.anisotropy = 16;
    textures[s] = t;
  }
  textures.diff.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map: textures.diff,
    normalMap: textures.nor_gl,
    roughnessMap: textures.arm,
    metalnessMap: textures.arm,
    roughness: 1.0,
    metalness: 1.0, // pilotés par la carte arm (G = rugosité, B = métal)
    color: teinte,
  });
  mat.userData.textures = textures;
  return mat;
}

/** Bruit large anti-répétition : varie teinte et rugosité selon la position monde. */
function bruitLarge(mat, instancie = false) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPosMonde;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vec4 wp4 = vec4(transformed, 1.0);
         ${instancie ? '#ifdef USE_INSTANCING\n wp4 = instanceMatrix * wp4;\n #endif' : ''}
         vPosMonde = (modelMatrix * wp4).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPosMonde;
        float bruitVal(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.45,37.719))) * 43758.5453); }
        float bruitLargeF(vec3 p){
          vec3 q = floor(p / 7.0);
          return bruitVal(q) * 0.6 + bruitVal(q * 1.7 + 3.1) * 0.4;
        }`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float bl = bruitLargeF(vPosMonde);
         diffuseColor.rgb *= 0.90 + bl * 0.20;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = clamp(roughnessFactor * (0.85 + bl * 0.35), 0.05, 1.0);`,
      );
  };
  return mat;
}

export function appliquerMatiere(C) {
  const { scene, mats } = C;

  // Sols : répétition en mètres réels (chaque sol reçoit le repeat
  // correspondant à sa taille et à l'échelle réelle de la texture).
  const solsParType = {
    allee: () => chargerPBR('asphalt_02', 2.5, 108),
    voirie: () => chargerPBR('asphalt_02', 1.4, 108),
    parking: () => chargerPBR('asphalt_02', 7.5, 11.5),
    trottoir: () => chargerPBR('asphalt_04', 0.8, 108),
    parvis: () => chargerPBR('square_cobblestone', 17, 17),
    pelouse: null,
  };
  const cache = {};
  for (const solMesh of C.sols) {
    const type = solMesh.userData.typeSol;
    if (type === 'pelouse') {
      solMesh.material = bruitLarge(new THREE.MeshStandardMaterial({ color: 0x66744f, roughness: 1 }));
      continue;
    }
    if (!cache[type]) cache[type] = bruitLarge(solsParType[type]());
    solMesh.material = cache[type];
    solMesh.receiveShadow = true;
  }

  // Façades : pierre de taille (stone_tile_wall) pour les corps, calcaire
  // lisse (beige_wall_002) pour les panneaux instanciés des étages. Les
  // panneaux ont une taille uniforme (2,9 × 3,1 m) : pas d'étirement
  // possible ; le bruit large casse la répétition.
  const pierreRdc = bruitLarge(chargerPBR('stone_tile_wall', 1.45, 1.55, 0xf2e8d5));
  const calcaire = bruitLarge(chargerPBR('beige_wall_002', 1.45, 1.55, 0xf5eedd), true);
  scene.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh && o.material === mats.pierre) o.material = pierreRdc;
    if (o.isInstancedMesh && o.material === mats.pierreClair) o.material = calcaire;
    if (o.isInstancedMesh && o.material === mats.pierre) o.material = calcaire;
  });
  mats.pierre = pierreRdc;
  mats.pierreClair = calcaire;

  // Toits et casquettes : zinc (grey_roof_01) teinté gris-bleu.
  const zinc = bruitLarge(chargerPBR('grey_roof_01', 1, 1, 0x9db4c6), true);
  scene.traverse((o) => {
    if (o.material === mats.zinc) o.material = zinc;
  });
  mats.zinc = zinc;

  // Rideaux de fer rouillés : deux plans sur le Local Vélos (ouest, z ≈ -360).
  const rideau = chargerPBR('rusty_metal_shutter', 2, 1.4);
  for (const dz of [-2.5, 1.5]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.6), rideau);
    p.position.set(-14.8, 1.3, -360 + dz);
    p.rotation.y = Math.PI / 2;
    scene.add(p);
  }

  // Écorce de platane en plaques (canvas : beige et gris-vert).
  const cvE = document.createElement('canvas');
  cvE.width = cvE.height = 256;
  const ge = cvE.getContext('2d');
  ge.fillStyle = '#8a7a63';
  ge.fillRect(0, 0, 256, 256);
  const rE = rng(31);
  for (let i = 0; i < 260; i++) {
    const tons = ['#9b8a6d', '#767a5e', '#6e6250', '#a5937a', '#5f6650'];
    ge.fillStyle = tons[Math.floor(rE() * tons.length)];
    ge.fillRect(rE() * 250, rE() * 250, 12 + rE() * 30, 18 + rE() * 44);
  }
  const texEcorce = new THREE.CanvasTexture(cvE);
  texEcorce.wrapS = texEcorce.wrapT = THREE.RepeatWrapping;
  texEcorce.colorSpace = THREE.SRGBColorSpace;
  const matTronc = new THREE.MeshStandardMaterial({ map: texEcorce, roughness: 0.95 });
  scene.traverse((o) => {
    if (o.isInstancedMesh && o.material === mats.tronc) o.material = matTronc;
  });
  mats.tronc = matTronc;

  // Feuille de platane à cinq lobes, dessinée sur canvas (alphaTest).
  const cvF = document.createElement('canvas');
  cvF.width = cvF.height = 128;
  const gf = cvF.getContext('2d');
  gf.translate(64, 64);
  gf.fillStyle = '#8a5a24';
  gf.beginPath();
  for (let lobe = 0; lobe < 5; lobe++) {
    const a = (lobe / 5) * Math.PI * 2 - Math.PI / 2;
    gf.moveTo(0, 0);
    gf.lineTo(Math.cos(a - 0.32) * 26, Math.sin(a - 0.32) * 26);
    gf.lineTo(Math.cos(a) * 46, Math.sin(a) * 46);
    gf.lineTo(Math.cos(a + 0.32) * 26, Math.sin(a + 0.32) * 26);
  }
  gf.fill();
  gf.strokeStyle = '#5e3d16';
  gf.lineWidth = 3;
  gf.beginPath();
  gf.moveTo(0, 8);
  gf.lineTo(0, 58);
  gf.stroke();
  const texFeuille = new THREE.CanvasTexture(cvF);
  texFeuille.colorSpace = THREE.SRGBColorSpace;
  mats.feuille = new THREE.MeshStandardMaterial({
    map: texFeuille, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9,
  });
  if (C.feuilles) C.feuilles.material = mats.feuille;

  // Bois verni des bancs : teinte sombre, reflets doux.
  const matBois = new THREE.MeshStandardMaterial({ color: 0x5d4128, roughness: 0.38, metalness: 0.05 });
  scene.traverse((o) => {
    if (o.material === mats.bois) o.material = matBois;
  });
  mats.bois = matBois;

  // Environnement PMREM : petite scène de ciel gris, pour que peinture,
  // vitres et zinc aient quelque chose à refléter.
  const pmrem = new THREE.PMREMGenerator(C.renderer);
  const sceneEnv = new THREE.Scene();
  sceneEnv.background = new THREE.Color(0x9aa3ab);
  const solEnv = new THREE.Mesh(
    new THREE.PlaneGeometry(50, 50),
    new THREE.MeshBasicMaterial({ color: 0x6a6e66 }),
  );
  solEnv.rotation.x = -Math.PI / 2;
  solEnv.position.y = -1;
  sceneEnv.add(solEnv);
  C.envRT = pmrem.fromScene(sceneEnv, 0.04);
  scene.environment = C.envRT.texture;

  // Ombres du jour gris : carte resserrée qui suit le joueur.
  C.renderer.shadowMap.enabled = true;
  C.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  C.soleil.castShadow = true;
  C.soleil.shadow.mapSize.set(2048, 2048);
  const sc = C.soleil.shadow.camera;
  sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.far = 320;
  C.soleil.shadow.bias = -0.0004;
  scene.add(C.soleil.target);
  C.surTick.push(() => {
    C.soleil.position.set(C.joueur.pos.x + 60, 120, C.joueur.pos.z + 40);
    C.soleil.target.position.copy(C.joueur.pos);
    C.soleil.target.updateMatrixWorld();
  });
  scene.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh) o.receiveShadow = true;
  });
}

// ---------------- Personnage joueur : le vrai modèle du dépôt ----------------
export function chargerJoueur(C) {
  const loader = new GLTFLoader();
  // Chemins candidats selon le contexte de service : site construit
  // (../assets/3d/...), serveur du dépôt (/assets/3d/...), copie locale.
  const candidats = [
    '../assets/3d/characters/character-a.gltf',
    '/assets/3d/characters/character-a.gltf',
    '../assets/3d/characters/character-a.glb',
    '/assets/3d/characters/character-a.glb',
    './joueur.glb',
  ];
  const essayer = (i) => {
    if (i >= candidats.length) {
      console.error('Échec du chargement du personnage joueur (tous chemins)');
      return;
    }
    loader.load(candidats[i], succes, undefined, () => essayer(i + 1));
  };
  const succes = (gltf) => {
      const modele = gltf.scene;
      // Modèle de 1,74 m, pieds à y = 0, regard vers +Z : compatible avec
      // la convention de cap de la boucle (rotation.y = cap).
      modele.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms)
            for (const k of ['map', 'normalMap', 'roughnessMap'])
              if (m[k]) m[k].anisotropy = 16;
        }
      });
      if (C.joueur.mesh) C.joueur.mesh.removeFromParent();
      modele.position.copy(C.joueur.pos);
      C.scene.add(modele);
      C.joueur.mesh = modele;
      const mixer = new THREE.AnimationMixer(modele);
      const clips = {};
      for (const clip of gltf.animations) clips[clip.name] = mixer.clipAction(clip);
      C.joueur.mixer = mixer;
      let courant = null;
      C.surTick.push(() => {
        const nom = Math.abs(C.joueur.vitesse) > 0.1 ? 'Walk' : 'Idle';
        if (clips[nom] && courant !== nom) {
          if (courant && clips[courant]) clips[courant].fadeOut(0.25);
          clips[nom].reset().fadeIn(0.25).play();
          courant = nom;
        }
        if (clips.Walk) clips.Walk.timeScale = Math.max(0.4, Math.abs(C.joueur.vitesse) / 1.4);
      });
      window.__joueurCharge = true;
  };
  essayer(0);
}
