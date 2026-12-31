// Socle commun de la scène « campus extérieur » de TSSR-NEO (chantier).
// Monde : allée principale le long de -Z, du départ (z = +16) au bâtiment
// principal (z = -400). Unités : mètres. Aucune dépendance externe.
import * as THREE from 'three';

export const MONDE = {
  alleeDebut: 16,
  alleeFin: -400,
  alleeLargeur: 10, // x ∈ [-5, 5]
  trottoir: 3, // bande piétonne de chaque côté, puis pelouse
  lampadairePas: 24,
  lampadaireX: 6.2,
  batimentX: 15, // façade la plus proche de l'allée
  batimentProfondeur: 13,
};

export const erreursConsole = [];
window.addEventListener('error', (e) => erreursConsole.push(String(e.message)));
window.__erreurs = erreursConsole;

export function creerContexte() {
  const canvas = document.getElementById('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  // Temps gris de jour (étapes 1 à 3) : ciel uniforme, brouillard doux.
  scene.background = new THREE.Color(0x9aa3ab);
  scene.fog = new THREE.Fog(0x9aa3ab, 120, 1400);

  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 3000);
  camera.position.set(0, 2, 14);

  const hemi = new THREE.HemisphereLight(0xcdd3d8, 0x565a55, 1.15);
  scene.add(hemi);
  const soleil = new THREE.DirectionalLight(0xd8dce0, 0.85);
  soleil.position.set(60, 120, 40);
  scene.add(soleil);

  const C = {
    renderer, scene, camera, canvas,
    hemi, soleil,
    heure: 0,
    // Registres remplis par les étapes.
    mats: {}, // matières nommées
    groupes: {},
    lampadaires: [], // {x, z} des lampadaires de l'allée
    arbres: [], // {x, z, echelle, pointsGuirlande: Float32Array}
    ampoules: null, // InstancedMesh des ampoules (guirlandes + flocons)
    ampoulesMeta: [], // par instance : {type: 'guirlande'|'flocon'|'etoile', phase}
    enseignes: [], // {mesh, nom} pour les néons de l'étape 4
    vitres: null, // InstancedMesh des vitres (interior mapping étape 4)
    sols: [], // meshes de sol recevant reflets (étape 3) et lumière lampadaires (étape 4)
    navette: null,
    voitures: [],
    joueur: { pos: new THREE.Vector3(0, 0, 12), cap: Math.PI, vitesse: 0, mesh: null, mixer: null },
    touches: new Set(),
    vueDrone: false,
    etalonnage: true,
    fps: { images: 0, debut: performance.now(), valeur: 0 },
    surTick: [], // callbacks(dt, t) des étapes
    hud: document.getElementById('hud'),
  };

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
  addEventListener('keydown', (e) => {
    C.touches.add(e.code);
    if (e.code === 'KeyV') C.vueDrone = !C.vueDrone;
    if (e.code === 'KeyG') C.etalonnage = !C.etalonnage;
  });
  addEventListener('keyup', (e) => C.touches.delete(e.code));

  // Crochet de vérification (captures automatisées) : téléporte le joueur.
  window.__allerA = (z, x = 0) => {
    C.joueur.pos.set(x, 0, z);
  };
  window.__vueDrone = (actif) => {
    C.vueDrone = actif;
  };

  return C;
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

/** Pose une instance : position, rotation Y (et Z optionnelle), échelle uniforme ou par axe. */
export function matriceInstance(liste, x, y, z, ry = 0, echelle = 1, rz = 0, rx = 0) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  if (typeof echelle === 'number') _s.set(echelle, echelle, echelle);
  else _s.set(echelle[0], echelle[1], echelle[2]);
  _p.set(x, y, z);
  _m4.compose(_p, _q, _s);
  liste.push(_m4.clone());
}

/** Crée un InstancedMesh depuis une liste de matrices, avec couleurs optionnelles. */
export function instancier(scene, geometrie, materiau, matrices, couleurs = null, ombres = false) {
  const mesh = new THREE.InstancedMesh(geometrie, materiau, matrices.length);
  for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]);
  if (couleurs) for (let i = 0; i < couleurs.length; i++) mesh.setColorAt(i, couleurs[i]);
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = ombres;
  mesh.receiveShadow = ombres;
  scene.add(mesh);
  return mesh;
}

/** RNG déterministe (le campus doit être identique à chaque chargement). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Texture canvas : enseigne avec un vrai nom écrit dessus. */
export function textureEnseigne(texte, fond = '#20242a', avant = '#e8e4da', w = 512, h = 128) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = fond; g.fillRect(0, 0, w, h);
  g.strokeStyle = avant; g.lineWidth = 4; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = avant;
  g.font = `600 ${Math.min(64, (w - 40) * 1.6 / Math.max(texte.length, 4))}px system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(texte.toUpperCase(), w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Boucle principale : déplacements, caméra, callbacks des étapes, HUD, fps. */
export function demarrerBoucle(C, rendre) {
  const horloge = new THREE.Clock();
  let capCam = Math.PI;
  function boucle() {
    requestAnimationFrame(boucle);
    const dt = Math.min(horloge.getDelta(), 0.05);
    const t = horloge.elapsedTime;
    C.heure = t;

    // --- Déplacements du joueur (flèches / ZQSD), collisions simples : rester sur le campus.
    const j = C.joueur;
    const avant = (C.touches.has('ArrowUp') || C.touches.has('KeyW')) ? 1 : 0;
    const arriere = (C.touches.has('ArrowDown') || C.touches.has('KeyS')) ? 1 : 0;
    const gauche = (C.touches.has('ArrowLeft') || C.touches.has('KeyA')) ? 1 : 0;
    const droite = (C.touches.has('ArrowRight') || C.touches.has('KeyD')) ? 1 : 0;
    if (gauche) j.cap += dt * 1.9;
    if (droite) j.cap -= dt * 1.9;
    const v = (avant - arriere) * (C.touches.has('ShiftLeft') ? 9 : 4.2);
    j.vitesse = v;
    // Direction de marche : (sin(cap), cos(cap)) ; cap = π → vers -Z (le bâtiment principal).
    j.pos.x += Math.sin(j.cap) * v * dt;
    j.pos.z += Math.cos(j.cap) * v * dt;
    j.pos.x = THREE.MathUtils.clamp(j.pos.x, -13, 13);
    j.pos.z = THREE.MathUtils.clamp(j.pos.z, MONDE.alleeFin + 6, 16);
    if (j.mesh) {
      j.mesh.position.copy(j.pos);
      j.mesh.rotation.y = j.cap;
    }
    if (j.mixer) j.mixer.update(dt);

    for (const f of C.surTick) f(dt, t);

    // --- Caméra : poursuite à hauteur d'homme, ou drone (touche V).
    if (C.vueDrone) {
      C.camera.position.set(j.pos.x, 60, j.pos.z + 24);
      C.camera.lookAt(j.pos.x, 0, j.pos.z - 30);
    } else {
      const distCam = C.cameraDistance ?? 4.2;
      const hCam = (C.cameraHauteur ?? 2.05) + (C.respiration ? Math.sin(t * 0.45) * 0.035 : 0);
      const derriere = new THREE.Vector3(
        j.pos.x - Math.sin(j.cap) * distCam,
        hCam,
        j.pos.z - Math.cos(j.cap) * distCam,
      );
      capCam += (j.cap - capCam) * Math.min(1, dt * 4);
      C.camera.position.lerp(derriere, Math.min(1, dt * (C.cameraSuivi ?? 6)));
      const cible = new THREE.Vector3(
        j.pos.x + Math.sin(j.cap) * 8,
        C.cameraCibleY ?? 1.55,
        j.pos.z + Math.cos(j.cap) * 8,
      );
      if (C.lisserCible) {
        if (!C._cibleLissee) C._cibleLissee = cible.clone();
        C._cibleLissee.lerp(cible, Math.min(1, dt * 3.2));
        C.camera.lookAt(C._cibleLissee);
      } else {
        C.camera.lookAt(cible);
      }
    }

    rendre(dt, t);

    C.fps.images++;
    const maintenant = performance.now();
    if (maintenant - C.fps.debut >= 1000) {
      C.fps.valeur = Math.round((C.fps.images * 1000) / (maintenant - C.fps.debut));
      C.fps.images = 0; C.fps.debut = maintenant;
      if (C.hud) {
        C.hud.textContent =
          `TSSR-NEO campus extérieur — ${C.fps.valeur} img/s\n` +
          `z joueur : ${j.pos.z.toFixed(0)} m — erreurs : ${erreursConsole.length}`;
      }
      window.__fps = C.fps.valeur;
      window.__joueurZ = j.pos.z;
    }
  }
  boucle();
}
