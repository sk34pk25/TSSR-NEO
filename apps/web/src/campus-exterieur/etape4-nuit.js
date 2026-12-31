// Étape 4 — Nuit complète : bloom HDR, illuminations allumées, fenêtres en
// interior mapping, vitrines des lieux de vie, néons, lampadaires calculés
// dans les shaders par modulo (aucun PointLight pour eux), bâtiment
// principal doré, passerelle et navette éclairées, guirlandes des arbres.
// Les « photos » des planches appartements.jpg / vitrines n'existent pas
// dans le dépôt : les intérieurs sont dessinés procéduralement sur canvas
// (murs, sol, plafond, silhouettes), ce qui garde la technique demandée
// (interior mapping parallaxe) sans fichier inventé.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { rng } from './scene-commune.js';

function atlasInterieurs(noms, dessiner) {
  const cv = document.createElement('canvas');
  cv.width = 1536;
  cv.height = 1024;
  const g = cv.getContext('2d');
  noms.forEach((nom, i) => {
    const cx = (i % 3) * 512, cy = Math.floor(i / 3) * 512;
    dessiner(g, cx, cy, nom, i);
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function piece(g, x, y, teinteMur, teinteSol, accent) {
  g.fillStyle = '#2a2320'; g.fillRect(x, y, 512, 70); // plafond
  g.fillStyle = teinteSol; g.fillRect(x, y + 400, 512, 112); // sol
  g.fillStyle = teinteMur; g.fillRect(x + 128, y + 70, 256, 330); // fond
  g.fillStyle = accent;
  g.fillRect(x, y + 70, 128, 330); g.fillRect(x + 384, y + 70, 128, 330); // côtés
  g.fillStyle = 'rgba(255, 214, 150, 0.85)';
  g.fillRect(x + 216, y + 96, 80, 54); // tableau / écran lumineux au fond
}

export function appliquerNuit(C, _reflets) {
  const { scene, renderer } = C;

  // ---- Ciel de nuit, ambiance presque éteinte ----
  scene.background = new THREE.Color(0x0a1220);
  scene.fog = new THREE.Fog(0x0a1220, 70, 850);
  C.hemi.color.set(0x33415e);
  C.hemi.groundColor.set(0x0c0e12);
  C.hemi.intensity = 0.22;
  C.soleil.color.set(0x8fb4ff);
  C.soleil.intensity = 0.12;
  if (scene.environmentIntensity !== undefined) scene.environmentIntensity = 0.18;

  // ---- Composer HDR + bloom (seuil 1 : seules les vraies lumières) ----
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, C.camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.75, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  C.composer = composer;
  C.bloomPass = bloom;

  // ---- Ampoules : émissif HDR teinté par type + scintillement lent ----
  {
    const nb = C.ampoulesMeta.length;
    const phases = new Float32Array(nb);
    const coul = new THREE.Color();
    for (let i = 0; i < nb; i++) {
      const m = C.ampoulesMeta[i];
      phases[i] = m.phase;
      if (m.type === 'flocon') coul.setRGB(2.0, 2.6, 3.6);
      else if (m.type === 'etoile') coul.setRGB(4.2, 2.9, 1.25);
      else coul.setRGB(3.1, 2.0, 1.05);
      C.ampoules.setColorAt(i, coul);
    }
    C.ampoules.instanceColor.needsUpdate = true;
    C.ampoules.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTemps = C.uniformsTempsPartage || (C.uniformsTempsPartage = { value: 0 });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aPhase; varying float vPhase;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPhase = aPhase;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vPhase; uniform float uTemps;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= 0.9 + 0.1 * sin(uTemps * 0.6 + vPhase * 13.7);`);
    };
    C.ampoules.material = mat;
  }

  // ---- Têtes de lampadaires allumées ----
  {
    const geoTete = new THREE.BoxGeometry(0.3, 0.42, 0.3);
    const matTete = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.2, 1.1) });
    const mesh = new THREE.InstancedMesh(geoTete, matTete, C.lampadaires.length);
    const d = new THREE.Object3D();
    C.lampadaires.forEach((l, i) => {
      d.position.set(l.x, 5.5, l.z);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);
  }

  // ---- Lumière des lampadaires par modulo, injectée dans sols et façades ----
  const injecterLampadaires = (mat, cle) => {
    const precedent = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader) => {
      if (precedent) precedent(shader);
      // vPosMonde : déjà déclaré par l'étape 2 sur les sols, absent des
      // façades — on n'ajoute que ce qui manque (déclaration + calcul).
      if (!shader.vertexShader.includes('varying vec3 vPosMonde')) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vPosMonde;')
          .replace('#include <project_vertex>', `#include <project_vertex>
            {
              vec4 wp4 = vec4(transformed, 1.0);
              #ifdef USE_INSTANCING
                wp4 = instanceMatrix * wp4;
              #endif
              vPosMonde = (modelMatrix * wp4).xyz;
            }`);
      }
      if (!shader.fragmentShader.includes('varying vec3 vPosMonde')) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vPosMonde;',
        );
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          vec3 lumiereLampadaires(vec3 wp, vec3 nrm){
            vec3 total = vec3(0.0);
            float pas = 24.0;
            float k0 = floor((-6.0 - wp.z) / pas);
            for (int k = -1; k <= 1; k++){
              float lz = -6.0 - (k0 + float(k)) * pas;
              for (int s = -1; s <= 1; s += 2){
                vec3 lamp = vec3(float(s) * 5.42, 5.5, lz);
                vec3 L = lamp - wp;
                float d = length(L);
                vec3 ld = L / max(d, 0.001);
                float cone = smoothstep(0.25, 0.75, ld.y);
                float face = clamp(dot(nrm, ld), 0.0, 1.0);
                total += vec3(1.0, 0.72, 0.42) * (cone * face * 26.0 / (1.0 + d * d * 0.16));
              }
            }
            return total;
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * lumiereLampadaires(vPosMonde, normal) * 0.55;`);
    };
    mat.customProgramCacheKey = () => cle;
    mat.needsUpdate = true;
  };
  const matsVues = new Set();
  for (const s of C.sols) {
    if (s.material && !matsVues.has(s.material)) {
      matsVues.add(s.material);
      injecterLampadaires(s.material, 'nuit-sol-' + s.userData.typeSol);
    }
  }
  scene.traverse((o) => {
    if ((o.isMesh || o.isInstancedMesh) && o.material && o.material.userData &&
        o.material.userData.textures && !matsVues.has(o.material) && !C.sols.includes(o)) {
      matsVues.add(o.material);
      injecterLampadaires(o.material, 'nuit-facade-' + o.id);
    }
  });

  // ---- Fenêtres : interior mapping ----
  const atlasPieces = atlasInterieurs(
    ['cours', 'atelier', 'bureau', 'mediatheque', 'labo', 'reunion'],
    (g, x, y, nom, i) => {
      const murs = ['#6b5844', '#54626e', '#6e5a6e', '#4c6152', '#5d5648', '#63503e'];
      piece(g, x, y, murs[i], '#3d332a', '#57493a');
      g.fillStyle = 'rgba(20, 16, 12, 0.9)';
      for (let b = 0; b < 4; b++) g.fillRect(x + 90 + b * 86, y + 330, 62, 70);
      if (i % 2 === 0) {
        g.beginPath(); g.arc(x + 300, y + 300, 17, 0, 7); g.fill();
        g.fillRect(x + 284, y + 314, 32, 86);
      }
      g.fillStyle = 'rgba(255,226,170,0.28)';
      g.fillRect(x, y, 512, 512);
    },
  );
  if (C.vitres) {
    const rand = rng(99);
    const coul = new THREE.Color();
    const choix = new Float32Array(C.vitres.count);
    for (let i = 0; i < C.vitres.count; i++) {
      const allumee = rand() < 0.66;
      const teintes = [[1, 0.82, 0.58], [1, 0.72, 0.42], [0.62, 0.74, 1]];
      const t = teintes[Math.floor(rand() * teintes.length)];
      if (allumee) coul.setRGB(t[0], t[1], t[2]);
      else coul.setRGB(0.04, 0.05, 0.07);
      C.vitres.setColorAt(i, coul);
      choix[i] = Math.floor(rand() * 6) + (allumee ? 10 : 0);
    }
    C.vitres.instanceColor.needsUpdate = true;
    C.vitres.geometry.setAttribute('aChoix', new THREE.InstancedBufferAttribute(choix, 1));
    const matVitre = new THREE.MeshStandardMaterial({ color: 0x11151a, roughness: 0.12, metalness: 0.4 });
    matVitre.onBeforeCompile = (sh) => {
      sh.uniforms.tPieces = { value: atlasPieces };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aChoix; varying float vChoix; varying vec2 vUvV;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvChoix = aChoix; vUvV = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying float vChoix; varying vec2 vUvV;
          uniform sampler2D tPieces;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            float allumee = step(9.5, vChoix);
            float cell = mod(vChoix, 10.0);
            vec3 V = normalize(vViewPosition);
            vec3 tang = normalize(V - normal * dot(V, normal));
            vec2 parallaxe = tang.xy;
            vec2 uvPiece = vUvV * 0.92 + 0.04 + parallaxe * vec2(0.16, 0.10);
            vec2 uvAtlas = (vec2(mod(cell, 3.0), floor(cell / 3.0)) + uvPiece) / vec2(3.0, 2.0);
            vec3 pieceCol = texture2D(tPieces, uvAtlas).rgb;
            totalEmissiveRadiance += pieceCol * diffuseColor.rgb * allumee * 2.6;
          }`);
    };
    matVitre.customProgramCacheKey = () => 'vitre-interior';
    C.vitres.material = matVitre;
  }

  // ---- Vitrines des lieux de vie ----
  const FONCTIONS = ['Cafétéria', 'Médiathèque', 'Accueil', 'Foyer Étudiants', 'Atelier Réseaux', 'Atelier Systèmes',
    'Infirmerie', 'Local Vélos', 'Salles de Cours', 'Administration', 'Gymnase', 'Amphithéâtre'];
  const faireAtlas = (noms, murs) => atlasInterieurs(noms, (g, x, y, nom, i) => {
    piece(g, x, y, murs[i], '#382e24', '#4a3b2c');
    g.fillStyle = 'rgba(255, 220, 160, 0.95)';
    g.font = '700 44px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(nom.toUpperCase(), x + 256, y + 250);
  });
  const atlasVitrines = faireAtlas(FONCTIONS.slice(0, 6), ['#71563a', '#4c5a68', '#63543f', '#59486a', '#476055', '#6a4a3a']);
  const atlasVitrines2 = faireAtlas(FONCTIONS.slice(6), ['#5c6650', '#685040', '#4e5c6e', '#715f45', '#54624f', '#624a56']);
  for (const e of C.enseignes) {
    const idx = FONCTIONS.indexOf(e.nom);
    if (idx < 0) continue;
    const atlas = idx < 6 ? atlasVitrines : atlasVitrines2;
    const cell = idx % 6;
    const cote = Math.sign(e.mesh.position.x) || 1;
    const vitrine = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 2.7),
      new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.15, metalness: 0.3 }),
    );
    vitrine.position.set(e.mesh.position.x - cote * 0.06, 1.42, e.mesh.position.z);
    vitrine.rotation.y = e.mesh.rotation.y;
    const mat = vitrine.material;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.tVit = { value: atlas };
      sh.uniforms.uCell = { value: cell };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vUvVit;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUvVit = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vUvVit; uniform sampler2D tVit; uniform float uCell;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec3 V = normalize(vViewPosition);
            vec2 uvP = vUvVit + vec2(V.x * 0.05, V.y * 0.03);
            vec2 uvA = (vec2(mod(uCell, 3.0), floor(uCell / 3.0)) + uvP) / vec2(3.0, 2.0);
            totalEmissiveRadiance += texture2D(tVit, uvA).rgb * 2.2;
          }`);
    };
    mat.customProgramCacheKey = () => 'vitrine-' + e.nom;
    scene.add(vitrine);
    const nappe = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 3.4),
      new THREE.MeshBasicMaterial({
        color: 0xffc98a, transparent: true, opacity: 0.13,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    nappe.rotation.x = -Math.PI / 2;
    nappe.position.set(e.mesh.position.x - cote * 2.2, 0.03, e.mesh.position.z);
    scene.add(nappe);
  }

  // ---- Néons ----
  {
    const couleursNeon = [0xff4a3d, 0xffb03a, 0xfff2d8, 0xff7ac0, 0x51ff8a, 0x4ab8ff];
    const rand = rng(7);
    for (const e of C.enseignes) {
      const tex = e.mesh.material.map;
      const coul = couleursNeon[Math.floor(rand() * couleursNeon.length)];
      const m = new THREE.MeshBasicMaterial({ map: tex });
      m.color.setHex(coul).multiplyScalar(1.9);
      e.mesh.material = m;
      if (['Accueil', 'Cafétéria', 'Médiathèque', 'Amphithéâtre', 'Infirmerie'].includes(e.nom)) {
        const cote = Math.sign(e.mesh.position.x) || -1;
        const drapeau = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.62), m.clone());
        drapeau.material.side = THREE.DoubleSide;
        drapeau.position.set(e.mesh.position.x - cote * 1.1, 3.4, e.mesh.position.z + 4.2);
        scene.add(drapeau);
      }
    }
    const inf = C.enseignes.find((e) => e.nom === 'Infirmerie');
    if (inf) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      const g = cv.getContext('2d');
      g.fillStyle = '#031007'; g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#2bff70';
      g.fillRect(52, 18, 24, 92); g.fillRect(18, 52, 92, 24);
      const tex = new THREE.CanvasTexture(cv);
      const croix = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 0.9),
        new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
      );
      croix.material.color.setScalar(2.4);
      const cote = Math.sign(inf.mesh.position.x) || -1;
      croix.position.set(inf.mesh.position.x - cote * 1.15, 2.6, inf.mesh.position.z);
      croix.rotation.y = inf.mesh.rotation.y;
      scene.add(croix);
      C.surTick.push((dt, t) => {
        croix.material.color.setScalar(Math.sin(t * 2.4) > -0.2 ? 2.4 : 0.25);
      });
    }
  }

  // ---- Bâtiment principal doré, horloge, projecteur ----
  if (C.atrium) {
    C.atrium.material = new THREE.MeshStandardMaterial({
      color: 0x2a1e08, emissive: 0xffb84d, emissiveIntensity: 0.5, roughness: 0.2, metalness: 0.2,
    });
  }
  if (C.horloge) {
    const m = C.horloge.material;
    m.emissive = new THREE.Color(0xffe9bb);
    m.emissiveMap = m.map;
    m.emissiveIntensity = 0.85;
  }
  const spotPrincipal = new THREE.SpotLight(0xffc27a, 320, 90, 0.62, 0.7, 1.6);
  spotPrincipal.position.set(0, 1.2, -374);
  spotPrincipal.target.position.set(0, 12, -402);
  scene.add(spotPrincipal, spotPrincipal.target);

  // ---- Passerelle éclairée + silhouettes ----
  if (C.passerelleVitrage) {
    C.passerelleVitrage.material = new THREE.MeshStandardMaterial({
      color: 0x201408, emissive: 0xffd9a0, emissiveIntensity: 0.9, roughness: 0.25,
    });
  }
  const silhouettes = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.17, 0.8, 3, 8),
      new THREE.MeshBasicMaterial({ color: 0x0a0c10 }),
    );
    s.position.set(-14 + i * 11, 6.6, -180);
    silhouettes.add(s);
  }
  scene.add(silhouettes);
  C.surTick.push((dt, t) => {
    silhouettes.children.forEach((s, i) => {
      s.position.x = -16 + ((t * (0.7 + i * 0.23) + i * 13) % 32);
    });
  });

  // ---- Navette allumée ----
  if (C.navetteVitres) {
    C.navetteVitres.material = new THREE.MeshStandardMaterial({
      color: 0x1c1508, emissive: 0xffd9a0, emissiveIntensity: 1.0, roughness: 0.2,
    });
  }
  if (C.navette) {
    const bandeau = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.14, 0.05),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.25, 0.2) }),
    );
    bandeau.position.set(0, 1.15, 4.03);
    C.navette.add(bandeau);
    const phareGeo = new THREE.CircleGeometry(0.13, 12);
    const phareMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 3.2, 2.6) });
    for (const px of [-0.8, 0.8]) {
      const p = new THREE.Mesh(phareGeo, phareMat);
      p.position.set(px, 0.95, -4.01);
      p.rotation.y = Math.PI;
      C.navette.add(p);
      const spot = new THREE.SpotLight(0xffe6bb, 260, 46, 0.42, 0.65, 1.4);
      spot.position.set(px, 0.95, -4);
      spot.target.position.set(px * 1.4, 0.2, -30);
      C.navette.add(spot, spot.target);
    }
    C.surTick.push(() => {
      const freinage = C.navette.userData.phase === 'demi-tour';
      bandeau.material.color.setRGB(freinage ? 5.2 : 3.2, 0.25, 0.2);
    });
  }

  // ---- Terrasse : globes sur les tables ----
  {
    const globeGeo = new THREE.SphereGeometry(0.09, 10, 8);
    const globeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.9, 1.15) });
    const tables = C.tablesTerrasse || [];
    const globes = new THREE.InstancedMesh(globeGeo, globeMat, tables.length);
    const d = new THREE.Object3D();
    tables.forEach(([x, z], i) => {
      d.position.set(x, 1.05, z);
      d.updateMatrix();
      globes.setMatrixAt(i, d.matrix);
    });
    globes.instanceMatrix.needsUpdate = true;
    scene.add(globes);
  }

  // ---- Guirlandes des arbres allumées (points préparés à l'étape 1) ----
  {
    let total = 0;
    for (const a of C.arbres) total += a.pointsGuirlande.length / 3;
    const pos = new Float32Array(total * 3);
    let k = 0;
    for (const a of C.arbres) {
      pos.set(a.pointsGuirlande, k * 3);
      k += a.pointsGuirlande.length / 3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.075, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false,
    });
    mat.color.setRGB(2.3, 1.65, 0.8);
    scene.add(new THREE.Points(geo, mat));
  }

  // ---- CubeCamera au-dessus du joueur (reflets qui glissent) ----
  const cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(0.5, 900, cubeRT);
  scene.add(cubeCam);
  let imageCube = 0;
  C.surTick.push(() => {
    imageCube++;
    if (imageCube % 6 !== 0) return;
    cubeCam.position.set(C.joueur.pos.x, 3.2, C.joueur.pos.z);
    cubeCam.update(renderer, scene);
    scene.environment = cubeRT.texture;
  });

  C.surTick.push((dt, t) => {
    if (C.uniformsTempsPartage) C.uniformsTempsPartage.value = t;
  });

  return { rendre() {}, bloom, composer };
}
