// Étape 6 — Ombres de contact et portées, suppression des éclairs,
// halos ronds, étalonnage cinéma.
// - Ombres de contact : disques d'ombre instanciés sous la navette, les
//   voitures, le joueur, les étudiants, les arbres et les lampadaires
//   (presque noirs au contact, doux en 15 cm, ils éteignent les reflets
//   puisqu'ils sont dessinés au-dessus du sol).
// - Ombres portées des lampadaires : dans le shader du sol, chaque lampe
//   voit sa contribution multipliée par un test rayon/capsule (joueur et
//   navette), pénombre qui s'élargit avec la distance.
// - Aucun éclair : passe de composition qui borne chaque pixel (ni NaN,
//   ni infini, ni négatif, 60 au plus) avant l'étalonnage ; le bloom
//   d'UnrealBloomPass est gaussien multi-niveaux (halos ronds, dégradé
//   complet par construction du mip chain).
// - Étalonnage : AgX (tone mapping du OutputPass), LUT 3D calculée dans le
//   code (ombres bleu pétrole, lumières ambre, courbe en S, saturation
//   retenue sur la pierre, pleine sur les néons), halo chaud léger,
//   traînées anamorphiques discrètes, flou de mouvement aux bords,
//   vignettage, aberration chromatique d'un demi-pixel, grain par image.
//   La touche G coupe et remet cette passe (le composite volumétrique,
//   lui, reste).
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export function appliquerEtalonnage(C, _options = {}) {
  const { scene, renderer } = C;

  // ---------- Ombres de contact ----------
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const degrade = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  degrade.addColorStop(0, 'rgba(0,0,0,0.88)');
  degrade.addColorStop(0.75, 'rgba(0,0,0,0.55)');
  degrade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = degrade;
  g.fillRect(0, 0, 128, 128);
  const texBlob = new THREE.CanvasTexture(cv);
  const matBlob = new THREE.MeshBasicMaterial({
    map: texBlob, transparent: true, depthWrite: false,
  });
  const geoBlob = new THREE.PlaneGeometry(1, 1);
  geoBlob.rotateX(-Math.PI / 2);

  const dummy = new THREE.Object3D();
  function blobInstancie(liste) {
    const m = new THREE.InstancedMesh(geoBlob, matBlob, liste.length);
    liste.forEach(([x, z, sx, sz, ry = 0], i) => {
      dummy.position.set(x, 0.021, z);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(sx, 1, sz);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.renderOrder = 3;
    m.frustumCulled = false;
    scene.add(m);
    return m;
  }
  const statiques = [];
  for (const a of C.arbres) if (!a.sapin) statiques.push([a.x, a.z, 2.6, 2.6]);
  for (const l of C.lampadaires) statiques.push([l.x + (l.cote > 0 ? 0.78 : -0.78), l.z, 0.8, 0.8]);
  for (const [x, z] of C.tablesTerrasse || []) statiques.push([x, z, 1.6, 1.6]);
  if (C.voituresParking) {
    const m4 = new THREE.Matrix4();
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (let i = 0; i < C.voituresParking.count; i++) {
      C.voituresParking.getMatrixAt(i, m4);
      m4.decompose(p, q, s);
      statiques.push([p.x, p.z, 2.6, 5.4, Math.atan2(q.x, q.w) * 2]);
    }
  }
  blobInstancie(statiques);

  // Étudiants : ombres dynamiques.
  const NB_ETU = 400;
  const ombresEtu = new THREE.InstancedMesh(geoBlob, matBlob, NB_ETU);
  ombresEtu.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ombresEtu.renderOrder = 3;
  ombresEtu.frustumCulled = false;
  scene.add(ombresEtu);
  // Joueur et navette : ombres dédiées qui suivent.
  const ombreJoueur = new THREE.Mesh(geoBlob, matBlob);
  ombreJoueur.scale.set(1.1, 1, 1.1);
  ombreJoueur.renderOrder = 3;
  scene.add(ombreJoueur);
  const ombreNavette = new THREE.Mesh(geoBlob, matBlob);
  ombreNavette.scale.set(3.6, 1, 10.2);
  ombreNavette.renderOrder = 3;
  scene.add(ombreNavette);

  C.surTick.push(() => {
    ombreJoueur.position.set(C.joueur.pos.x, 0.021, C.joueur.pos.z);
    if (C.navette) {
      ombreNavette.position.set(C.navette.position.x, 0.022, C.navette.position.z);
      ombreNavette.rotation.y = C.navette.rotation.y;
    }
    if (C.etudiantsPositions) {
      for (let i = 0; i < NB_ETU; i++) {
        dummy.position.set(C.etudiantsPositions[i * 3], 0.02, C.etudiantsPositions[i * 3 + 2]);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.95, 1, 0.95);
        dummy.updateMatrix();
        ombresEtu.setMatrixAt(i, dummy.matrix);
      }
      ombresEtu.instanceMatrix.needsUpdate = true;
    }
  });

  // ---------- Ombres portées des lampadaires (rayon / capsule) ----------
  const uniformsOmbre = {
    uJoueurPos: { value: new THREE.Vector3() },
    uNavPos: { value: new THREE.Vector3(10, 0, 20) },
  };
  C.surTick.push(() => {
    uniformsOmbre.uJoueurPos.value.copy(C.joueur.pos);
    if (C.navette) uniformsOmbre.uNavPos.value.copy(C.navette.position);
  });
  const matsVues = new Set();
  for (const s of C.sols) {
    const mat = s.material;
    if (!mat || matsVues.has(mat)) continue;
    matsVues.add(mat);
    const precedent = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader) => {
      if (precedent) precedent(shader);
      shader.uniforms.uJoueurPos = uniformsOmbre.uJoueurPos;
      shader.uniforms.uNavPos = uniformsOmbre.uNavPos;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uJoueurPos;
          uniform vec3 uNavPos;
          float ombreCapsule(vec3 point, vec3 lampe, vec3 base, float rayon, float hauteur){
            // Distance minimale entre le segment point→lampe et l'axe vertical de la capsule.
            vec3 axe = vec3(0.0, hauteur, 0.0);
            vec3 seg = lampe - point;
            vec3 w0 = point - base;
            float a = dot(seg, seg), b = dot(seg, axe), c = hauteur * hauteur;
            float d = dot(seg, w0), e = dot(axe, w0);
            float denom = a * c - b * b;
            float s1 = denom > 0.0001 ? clamp((b * e - c * d) / denom, 0.0, 1.0) : 0.0;
            float s2 = clamp((b * s1 + e) / c, 0.0, 1.0);
            s1 = clamp((b * s2 - d) / a, 0.0, 1.0);
            vec3 ecart = (point + seg * s1) - (base + axe * s2);
            float dist = length(ecart);
            float penombre = 0.12 + s1 * 0.55; // s'élargit en s'éloignant de l'occulteur
            return smoothstep(rayon, rayon + penombre, dist);
          }
          float ombrePourLampe(vec3 point, vec3 lampe){
            float o1 = ombreCapsule(point, lampe, uJoueurPos, 0.30, 1.75);
            float o2 = ombreCapsule(point, lampe, uNavPos - vec3(0.0, 0.0, 0.0), 1.45, 2.7);
            return min(o1, mix(1.0, o2, 0.85));
          }`)
        .replace(
          'total += vec3(1.0, 0.72, 0.42) * (cone * face * 26.0 / (1.0 + d * d * 0.16));',
          'total += vec3(1.0, 0.72, 0.42) * (cone * face * 26.0 / (1.0 + d * d * 0.16)) * ombrePourLampe(wp, lamp);',
        );
    };
    mat.customProgramCacheKey = () => 'sol-final-' + s.userData.typeSol;
    mat.needsUpdate = true;
  }

  // ---------- AgX + passes finales ----------
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.12;

  if (!C.composer) {
    return {
      rendre() {
        renderer.render(scene, C.camera);
      },
    };
  }
  const composer = C.composer;

  // LUT 3D calculée dans le code.
  const TAILLE_LUT = 32;
  const donnees = new Uint8Array(TAILLE_LUT * TAILLE_LUT * TAILLE_LUT * 4);
  const courbeS = (x) => x + 0.28 * x * (1 - x) * (x - 0.5) * 2;
  let idx = 0;
  for (let b = 0; b < TAILLE_LUT; b++)
    for (let gI = 0; gI < TAILLE_LUT; gI++)
      for (let r = 0; r < TAILLE_LUT; r++) {
        let c = [r / (TAILLE_LUT - 1), gI / (TAILLE_LUT - 1), b / (TAILLE_LUT - 1)];
        const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        // Ombres vers le bleu pétrole, lumières vers l'ambre.
        c[0] += -0.012 * (1 - lum) + 0.020 * lum * lum;
        c[1] += 0.016 * (1 - lum) + 0.006 * lum * lum;
        c[2] += 0.030 * (1 - lum) - 0.014 * lum * lum;
        c = c.map(courbeS);
        const lum2 = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        const satActuelle = Math.max(...c) - Math.min(...c);
        const sat = 0.90 + Math.min(0.30, satActuelle * 0.9); // retenue sur le mat, pleine sur le vif
        c = c.map((v) => lum2 + (v - lum2) * sat);
        for (let k = 0; k < 3; k++) donnees[idx++] = Math.round(THREE.MathUtils.clamp(c[k], 0, 1) * 255);
        donnees[idx++] = 255;
      }
  const lut = new THREE.Data3DTexture(donnees, TAILLE_LUT, TAILLE_LUT, TAILLE_LUT);
  lut.format = THREE.RGBAFormat;
  lut.minFilter = THREE.LinearFilter;
  lut.magFilter = THREE.LinearFilter;
  lut.needsUpdate = true;

  // Texture noire de repli si l'étape 5 n'a pas produit de cible volumétrique.
  const repliNoir = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  repliNoir.needsUpdate = true;
  const uniformsCompo = {
    tDiffuse: { value: null },
    tVol: { value: C.cibleVol ? C.cibleVol.texture : repliNoir },
    uResolution: { value: new THREE.Vector2(innerWidth, innerHeight) },
  };
  const passeVol = new ShaderPass({
    uniforms: uniformsCompo,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform sampler2D tVol;
      uniform vec2 uResolution;
      vec3 borne(vec3 c){
        c = mix(c, vec3(0.0), vec3(isnan(c.r), isnan(c.g), isnan(c.b)));
        return clamp(c, vec3(0.0), vec3(60.0));
      }
      void main(){
        vec3 col = borne(texture2D(tDiffuse, vUv).rgb);
        // Sur-échantillonnage guidé par la couleur (contours respectés).
        vec3 vol = vec3(0.0);
        float poidsT = 0.0;
        for (int i = -1; i <= 1; i++)
          for (int j = -1; j <= 1; j++) {
            vec2 uv2 = vUv + vec2(float(i), float(j)) / uResolution;
            vec3 v = texture2D(tVol, uv2).rgb;
            vec3 ref = texture2D(tDiffuse, uv2).rgb;
            float w = 1.0 / (0.15 + length(ref - col));
            vol += v * w;
            poidsT += w;
          }
        col += borne(vol / max(poidsT, 0.001)) * 0.85;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  composer.addPass(passeVol);
  // ShaderPass clone les uniforms : on réassigne la texture volumétrique
  // vivante (celle de la cible de rendu de l'étape 5).
  if (C.cibleVol) passeVol.uniforms.tVol.value = C.cibleVol.texture;

  const uniformsGrade = {
    tDiffuse: { value: null },
    tLUT: { value: lut },
    uTemps: { value: 0 },
    uFlou: { value: 0 },
    uResolution: { value: new THREE.Vector2(innerWidth, innerHeight) },
  };
  const passeGrade = new ShaderPass({
    uniforms: uniformsGrade,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform sampler3D tLUT;
      uniform float uTemps, uFlou;
      uniform vec2 uResolution;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + uTemps * 61.7) * 43758.5453); }
      void main(){
        vec2 centre = vUv - 0.5;
        float dist2 = dot(centre, centre);
        // Aberration chromatique d'un demi-pixel aux bords.
        vec2 ca = centre * (0.9 / uResolution) * (0.4 + dist2 * 2.2);
        vec3 col;
        col.r = texture2D(tDiffuse, vUv + ca).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - ca).b;
        // Flou de mouvement : seuls le sol et l'extrême bord filent.
        if (uFlou > 0.01) {
          vec3 flou = vec3(0.0);
          for (int k = -2; k <= 2; k++)
            flou += texture2D(tDiffuse, vUv + vec2(float(k) * 0.0035 * uFlou, 0.0)).rgb;
          col = mix(col, flou / 5.0, clamp(dist2 * 2.4, 0.0, 1.0) * uFlou * 0.55);
        }
        // Traînées anamorphiques + halo chaud sur les lumières les plus fortes.
        vec3 trainee = vec3(0.0);
        for (int k = -5; k <= 5; k++)
          trainee += texture2D(tDiffuse, vUv + vec2(float(k) * 0.006, 0.0)).rgb * (1.0 - abs(float(k)) / 6.0);
        trainee /= 8.0;
        vec3 fort = max(trainee - 0.68, 0.0);
        col += fort * 0.35; // traînée de la couleur de la lampe
        col += fort * vec3(1.0, 0.42, 0.16) * 0.10; // halo pellicule rouge-orangé
        // LUT cinéma (courbe en S et split-toning inclus dans la table).
        col = texture(tLUT, clamp(col, 0.0, 1.0)).rgb;
        // Vignettage doux.
        col *= 1.0 - dist2 * 0.55;
        // Grain fin, différent à chaque image.
        col += (hash(vUv * uResolution) - 0.5) * 0.016;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  composer.addPass(passeGrade);

  // Caméra de cinéma : 1,6 m, proche, focale ~38 mm, retard dans les virages.
  C.cameraHauteur = 1.62;
  C.cameraDistance = 3.7;
  C.cameraSuivi = 3.1;
  C.cameraCibleY = 1.5;
  C.respiration = true;
  C.lisserCible = true;
  C.camera.fov = 46;
  C.camera.updateProjectionMatrix();

  let capPrec = C.joueur.cap;
  C.surTick.push((dt, t) => {
    uniformsGrade.uTemps.value = t;
    const vitesseCap = Math.abs(C.joueur.cap - capPrec) / Math.max(dt, 0.001);
    capPrec = C.joueur.cap;
    uniformsGrade.uFlou.value = THREE.MathUtils.clamp(vitesseCap * 0.5, 0, 1);
    passeGrade.enabled = C.etalonnage;
  });

  return {
    rendre() {
      composer.render();
    },
    passeGrade,
    passeVol,
  };
}
