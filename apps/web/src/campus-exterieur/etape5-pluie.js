// Étape 5 — Pluie et lumière volumétrique.
// - Passe volumétrique en demi-résolution : la profondeur de la scène est
//   rendue dans une DepthTexture, puis un quad plein écran raymarche le
//   rayon en 32 pas (décalage de départ par pixel et par image, phase
//   Henyey-Greenstein g = 0,6) en additionnant lampadaires (modulo),
//   phares de la navette, guirlandes/flocons (halo léger), passerelle,
//   vitrines et lueur du bâtiment principal. Le résultat est composé dans
//   la passe finale de l'étape 6 avec un sur-échantillonnage qui respecte
//   les contours (comparaison de profondeurs).
// - Pluie : 15 000 traits en lignes instanciées par shader autour de la
//   caméra, inclinés par la vitesse du joueur ; une goutte ne se voit que
//   si elle traverse une lumière (lampadaires / phares).
// - Éclaboussures : couronnes instanciées au sol autour du joueur ;
//   embruns derrière les roues de la navette (voile bas, gris, bref).
// - Vapeur : grilles techniques et plaques d'égout, éclairée par
//   l'environnement, qui se couche au passage du joueur ou de la navette.
import * as THREE from 'three';
import { rng } from './scene-commune.js';

export function appliquerPluie(C, _nuit) {
  const { renderer, scene } = C;
  const taille = new THREE.Vector2();
  renderer.getSize(taille);
  const W2 = Math.max(2, Math.floor(taille.x / 2));
  const H2 = Math.max(2, Math.floor(taille.y / 2));

  // ---- Cibles demi-résolution : profondeur + volumétrie ----
  const texProfondeur = new THREE.DepthTexture(W2, H2);
  texProfondeur.type = THREE.UnsignedInt248Type;
  const cibleProf = new THREE.WebGLRenderTarget(W2, H2, {
    depthBuffer: true,
    depthTexture: texProfondeur,
    colorSpace: THREE.NoColorSpace,
  });
  const cibleVol = new THREE.WebGLRenderTarget(W2, H2, { type: THREE.HalfFloatType });

  const sceneQuad = new THREE.Scene();
  const camQuad = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const uniformsVol = {
    tProf: { value: texProfondeur },
    uProjInv: { value: new THREE.Matrix4() },
    uVueInv: { value: new THREE.Matrix4() },
    uTemps: { value: 0 },
    uImage: { value: 0 },
    uNear: { value: 0.1 },
    uFar: { value: 3000 },
    uNavPos: { value: new THREE.Vector3(10, 1, 20) },
    uNavDir: { value: new THREE.Vector3(0, 0, -1) },
    uCamPos: { value: new THREE.Vector3() },
  };
  const matVol = new THREE.ShaderMaterial({
    uniforms: uniformsVol,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D tProf;
      uniform mat4 uProjInv, uVueInv;
      uniform float uTemps, uImage, uNear, uFar;
      uniform vec3 uNavPos, uNavDir, uCamPos;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float bruit3(vec3 p){
        return fract(sin(dot(floor(p), vec3(12.9898, 78.45, 37.719))) * 43758.5453);
      }
      float profLineaire(float d){
        // Même formule que perspectiveDepthToViewZ de three.js.
        return -(uNear * uFar) / ((uFar - uNear) * d - uFar);
      }
      float phaseHG(vec3 dirVue, vec3 dirLampe){
        float c = dot(dirVue, dirLampe);
        float g = 0.6;
        return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.0796;
      }
      vec3 lumiereAuPoint(vec3 p, vec3 dirVue){
        vec3 total = vec3(0.0);
        // Lampadaires par modulo : les deux plus proches rangées.
        float pas = 24.0;
        float k0 = floor((-6.0 - p.z) / pas);
        for (int k = 0; k <= 1; k++){
          float lz = -6.0 - (k0 + float(k)) * pas;
          for (int s = -1; s <= 1; s += 2){
            vec3 lamp = vec3(float(s) * 5.42, 5.5, lz);
            vec3 L = lamp - p;
            float d = length(L);
            vec3 ld = L / max(d, 0.001);
            float cone = smoothstep(0.15, 0.8, ld.y);
            total += vec3(1.0, 0.72, 0.42) * cone * phaseHG(-dirVue, -ld) * 900.0 / (1.0 + d * d * 0.55);
          }
        }
        // Phares de la navette : deux cônes fusionnés en un faisceau doux.
        {
          vec3 L = p - uNavPos;
          float d = length(L);
          float dans = dot(normalize(L + vec3(0.0, 0.4, 0.0)), uNavDir);
          float cone = smoothstep(0.86, 0.985, dans);
          total += vec3(1.0, 0.9, 0.72) * cone * exp(-d * 0.045) * 2.6;
        }
        // Halo léger des guirlandes / flocons au-dessus de l'allée.
        {
          float dz = abs(mod(p.z + 24.0, 48.0) - 24.0);
          float pres = exp(-dz * 0.35) * exp(-abs(p.y - 8.5) * 0.35) * exp(-abs(p.x) * 0.12);
          total += vec3(1.0, 0.8, 0.5) * pres * 0.35;
        }
        // Passerelle (z = -180) et bâtiment principal (z ≈ -400) : lueurs.
        total += vec3(1.0, 0.85, 0.6) * exp(-abs(p.z + 180.0) * 0.10) * exp(-abs(p.x) * 0.08) * step(p.y, 9.0) * 0.30;
        total += vec3(1.0, 0.72, 0.38) * exp(-abs(p.z + 400.0) * 0.05) * exp(-abs(p.x) * 0.05) * 0.4;
        return total;
      }
      void main(){
        float prof = profLineaire(texture2D(tProf, vUv).x);
        vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
        vec4 vue = uProjInv * clip;
        vec3 dirVue = normalize((uVueInv * vec4(vue.xyz / vue.w, 0.0)).xyz);
        float jitter = hash(vUv * vec2(1920.0, 1080.0) + fract(uImage * 0.37) * 7.0);
        vec3 accum = vec3(0.0);
        float pasMax = min(prof, 160.0);
        int PAS = 32;
        float pasLong = pasMax / float(PAS);
        for (int i = 0; i < 32; i++){
          float d = (float(i) + jitter) * pasLong;
          if (d > prof) break;
          vec3 p = uCamPos + dirVue * d;
          if (p.y < 0.0) continue;
          float densite = 0.010 + 0.020 * exp(-p.y * 0.30);
          densite *= 0.75 + 0.5 * bruit3(p * 0.14 + vec3(uTemps * 0.05, 0.0, uTemps * 0.013));
          accum += lumiereAuPoint(p, dirVue) * densite * pasLong;
        }
        gl_FragColor = vec4(accum * 0.16, 1.0);
      }`,
  });
  sceneQuad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matVol));

  // ---- Pluie : 15 000 traits (lignes) autour de la caméra ----
  const NB_GOUTTES = 15000;
  const graines = new Float32Array(NB_GOUTTES * 2 * 4);
  const rand = rng(1234);
  for (let i = 0; i < NB_GOUTTES; i++) {
    const gx = rand(), gy = rand(), gz = rand(), gv = 0.7 + rand() * 0.6;
    for (let v = 0; v < 2; v++) {
      graines.set([gx, gy, gz, gv], (i * 2 + v) * 4);
    }
  }
  const geoPluie = new THREE.BufferGeometry();
  geoPluie.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NB_GOUTTES * 2 * 3), 3));
  geoPluie.setAttribute('aGraine', new THREE.BufferAttribute(graines, 4));
  geoPluie.setAttribute('aBout', new THREE.BufferAttribute(new Float32Array(
    Array.from({ length: NB_GOUTTES * 2 }, (_, i) => i % 2),
  ), 1));
  const uniformsPluie = {
    uTemps: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uVitesse: { value: new THREE.Vector3() },
    uNavPos: uniformsVol.uNavPos,
    uNavDir: uniformsVol.uNavDir,
  };
  const matPluie = new THREE.ShaderMaterial({
    uniforms: uniformsPluie,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aGraine;
      attribute float aBout;
      uniform float uTemps;
      uniform vec3 uCamPos, uVitesse, uNavPos, uNavDir;
      varying vec3 vCoul;
      void main(){
        vec3 boite = vec3(46.0, 30.0, 46.0);
        float chute = mod(aGraine.y * 30.0 - uTemps * 9.5 * aGraine.w, 30.0);
        vec3 base = vec3(aGraine.x * boite.x, 0.0, aGraine.z * boite.z);
        base = uCamPos + mod(base - uCamPos + boite * 0.5, boite) - boite * 0.5;
        base.y = chute;
        vec3 inclinaison = vec3(-uVitesse.x * 0.05, 0.0, -uVitesse.z * 0.05) + vec3(0.03, 0.0, 0.0);
        vec3 pos = base + (aBout - 0.5) * (vec3(0.0, 0.42, 0.0) + inclinaison);
        // Lumière traversée : lampadaires (modulo) + phares.
        float pas = 24.0;
        float lz = -6.0 - floor((-6.0 - base.z) / pas) * pas;
        float dLamp = min(
          length(base - vec3(5.42, 4.2, lz)),
          length(base - vec3(-5.42, 4.2, lz)));
        float glowLamp = 5.5 / (1.0 + dLamp * dLamp * 0.35);
        vec3 L = base - uNavPos;
        float cone = smoothstep(0.85, 0.99, dot(normalize(L), uNavDir)) * exp(-length(L) * 0.05);
        vec3 coul = vec3(1.0, 0.74, 0.45) * glowLamp + vec3(1.0, 0.92, 0.75) * cone * 2.4;
        vCoul = coul * 0.5;
        gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vCoul;
      void main(){ gl_FragColor = vec4(vCoul, 0.55); }`,
  });
  const pluieMesh = new THREE.LineSegments(geoPluie, matPluie);
  pluieMesh.frustumCulled = false;
  scene.add(pluieMesh);

  // ---- Éclaboussures : couronnes au sol ----
  const NB_ECLAB = 260;
  const geoAnneau = new THREE.RingGeometry(0.6, 0.72, 14);
  geoAnneau.rotateX(-Math.PI / 2);
  const matEclab = new THREE.MeshBasicMaterial({
    color: 0x8fa5b5, transparent: true, opacity: 0.2, depthWrite: false,
  });
  const eclab = new THREE.InstancedMesh(geoAnneau, matEclab, NB_ECLAB);
  eclab.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  eclab.frustumCulled = false;
  scene.add(eclab);
  const eclabData = [];
  for (let i = 0; i < NB_ECLAB; i++)
    eclabData.push({ x: 0, z: 0, phase: rand() });
  const dummy = new THREE.Object3D();

  // ---- Embruns derrière les roues de la navette ----
  const embruns = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 0.42),
    new THREE.MeshBasicMaterial({
      color: 0x9aa4ac, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
  embruns.position.set(0, 0.22, 4.6);
  if (C.navette) C.navette.add(embruns);

  // ---- Vapeur : grille technique et plaques d'égout ----
  const vapeurs = [];
  const matVapeurBase = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTemps: { value: 0 }, uAplatir: { value: 1 }, uTeinte: { value: new THREE.Color(1.0, 0.8, 0.55) } },
    vertexShader: `
      varying vec2 vUv;
      uniform float uAplatir;
      void main(){
        vUv = uv;
        vec3 p = position;
        p.y *= uAplatir;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform float uTemps;
      uniform vec3 uTeinte;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float bruit(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main(){
        float n = bruit(vUv * 5.0 + vec2(0.0, -uTemps * 0.55)) * 0.6
                + bruit(vUv * 11.0 + vec2(3.0, -uTemps * 0.9)) * 0.4;
        float forme = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y)
                    * smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x);
        float a = smoothstep(0.45, 0.85, n) * forme * 0.34;
        gl_FragColor = vec4(uTeinte * 0.55, a);
      }`,
  });
  for (const [vx, vz] of [[3.4, -60], [-3.1, -150], [2.8, -232]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.6), matVapeurBase.clone());
    m.position.set(vx, 1.1, vz);
    scene.add(m);
    vapeurs.push({ mesh: m, x: vx, z: vz });
    const grille = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.6, metalness: 0.7 }),
    );
    grille.rotation.x = -Math.PI / 2;
    grille.position.set(vx, 0.02, vz);
    scene.add(grille);
  }

  const posCamPrec = new THREE.Vector3();
  const vitCam = new THREE.Vector3();

  function rendre(dt, t) {
    uniformsVol.uTemps.value = t;
    uniformsVol.uImage.value += 1;
    uniformsVol.uCamPos.value.copy(C.camera.position);
    uniformsVol.uProjInv.value.copy(C.camera.projectionMatrix).invert();
    uniformsVol.uVueInv.value.copy(C.camera.matrixWorld);
    if (C.navette) {
      C.navette.getWorldPosition(uniformsVol.uNavPos.value);
      uniformsVol.uNavPos.value.y = 0.95;
      const sens = C.navette.userData.sens ?? -1;
      uniformsVol.uNavDir.value.set(0, 0, sens < 0 ? -1 : 1);
      embruns.material.opacity = C.navette.userData.phase === 'route' ? 0.16 : 0.0;
    }
    // Profondeur demi-résolution.
    const ciblePrec = renderer.getRenderTarget();
    renderer.setRenderTarget(cibleProf);
    renderer.render(scene, C.camera);
    // Volumétrie demi-résolution.
    renderer.setRenderTarget(cibleVol);
    renderer.render(sceneQuad, camQuad);
    renderer.setRenderTarget(ciblePrec);

    // Pluie.
    uniformsPluie.uTemps.value = t;
    uniformsPluie.uCamPos.value.copy(C.camera.position);
    vitCam.copy(C.camera.position).sub(posCamPrec).divideScalar(Math.max(dt, 0.001));
    posCamPrec.copy(C.camera.position);
    uniformsPluie.uVitesse.value.lerp(vitCam, 0.2);

    // Éclaboussures autour du joueur.
    const jz = C.joueur.pos.z, jx = C.joueur.pos.x;
    for (let i = 0; i < NB_ECLAB; i++) {
      const e = eclabData[i];
      if (e.x === 0 && e.z === 0) {
        e.x = jx + (rand() - 0.5) * 26;
        e.z = jz + (rand() - 0.5) * 30;
      }
      e.phase += dt * 1.6;
      if (e.phase > 1) {
        e.phase = 0;
        e.x = jx + (rand() - 0.5) * 26;
        e.z = jz - rand() * 26 + 4;
      }
      const r = 0.1 + e.phase * 0.5;
      dummy.position.set(e.x, 0.03, e.z);
      dummy.scale.setScalar(r);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      eclab.setMatrixAt(i, dummy.matrix);
    }
    eclab.instanceMatrix.needsUpdate = true;
    matEclab.opacity = 0.2;

    // Vapeur : suit le joueur du regard, se couche à son passage.
    for (const v of vapeurs) {
      v.mesh.lookAt(C.camera.position.x, 1.1, C.camera.position.z);
      const dJoueur = Math.hypot(C.joueur.pos.x - v.x, C.joueur.pos.z - v.z);
      const dNav = C.navette ? Math.hypot(C.navette.position.x - v.x, C.navette.position.z - v.z) : 99;
      const cible = Math.min(dJoueur, dNav) < 3.2 ? 0.25 : 1.0;
      const u = v.mesh.material.uniforms;
      u.uTemps.value = t;
      u.uAplatir.value += (cible - u.uAplatir.value) * Math.min(1, dt * 3);
    }
  }

  C.cibleVol = cibleVol;
  C.cibleProf = cibleProf;
  return { rendre, cibleVol, cibleProf };
}
