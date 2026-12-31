// Étape 3 — Reflets planaires sur les sols mouillés.
// La scène est rendue une deuxième fois par image avec une caméra miroir
// sous le sol (plan tangent y = 0 sous le joueur), dans une cible HalfFloat
// à mi-résolution avec mipmaps. Le sol et l'eau sont cachés pendant ce
// rendu. Les matières de sol projettent ensuite cette image : masque de
// mouillage à deux échelles (flaques nettes dans les creux et le long des
// bordures, sol simplement mouillé ailleurs), sol mouillé deux fois plus
// sombre, reflet étiré à la verticale (5 échantillons, mipmap croissant),
// intensité de Fresnel, perturbation par le relief et des ondes de gouttes
// animées. Simplification documentée : le plan de coupe est un plan de
// coupe global du renderer pendant le rendu miroir, au lieu de la
// projection oblique de Reflector.
import * as THREE from 'three';

export function appliquerReflets(C) {
  const { renderer, scene } = C;
  const taille = new THREE.Vector2();
  renderer.getSize(taille);
  const cible = new THREE.WebGLRenderTarget(Math.floor(taille.x / 2), Math.floor(taille.y / 2), {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
    depthBuffer: true,
  });

  const camMiroir = new THREE.PerspectiveCamera();
  const planCoupe = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.03);
  const matriceTexture = new THREE.Matrix4();
  const uniformsPartages = {
    tReflet: { value: cible.texture },
    uMatReflet: { value: matriceTexture },
    uTemps: { value: 0 },
    uMouille: { value: 1.0 },
  };
  C.uniformsReflet = uniformsPartages;

  // Injection dans les matières de sol (allée, trottoirs, parvis, voirie, parking).
  const matsVues = new Set();
  for (const solMesh of C.sols) {
    const mat = solMesh.material;
    if (!mat || solMesh.userData.typeSol === 'pelouse' || matsVues.has(mat)) continue;
    matsVues.add(mat);
    const precedent = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader) => {
      if (precedent) precedent(shader);
      shader.uniforms.tReflet = uniformsPartages.tReflet;
      shader.uniforms.uMatReflet = uniformsPartages.uMatReflet;
      shader.uniforms.uTemps = uniformsPartages.uTemps;
      shader.uniforms.uMouille = uniformsPartages.uMouille;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vUvReflet; uniform mat4 uMatReflet;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
           vUvReflet = uMatReflet * vec4(vPosMonde, 1.0);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec4 vUvReflet;
          uniform sampler2D tReflet;
          uniform float uTemps;
          uniform float uMouille;
          float bruitSol(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float bruitDoux(vec2 p){
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(bruitSol(i), bruitSol(i + vec2(1, 0)), f.x),
                       mix(bruitSol(i + vec2(0, 1)), bruitSol(i + vec2(1, 1)), f.x), f.y);
          }`)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           {
             vec2 pm = vPosMonde.xz;
             float grandes = bruitDoux(pm * 0.11);
             float fines = bruitDoux(pm * 0.85);
             // Flaques : grandes taches douces, renforcées le long des bordures (x proche de ±5).
             float bordure = smoothstep(3.4, 4.9, abs(pm.x)) * step(abs(pm.x), 5.2);
             float flaque = smoothstep(0.52, 0.72, grandes * 0.75 + fines * 0.35 + bordure * 0.25);
             float mouille = clamp(0.55 + fines * 0.45, 0.0, 1.0) * uMouille;
             // Le sol mouillé est deux fois plus sombre que sec.
             diffuseColor.rgb *= mix(1.0, 0.5, mouille);
             vFlaque = flaque * uMouille;
             vMouille = mouille;
           }`,
        )
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec3 vueDir = normalize(vViewPosition);
            float fresnel = pow(1.0 - clamp(dot(normal, vueDir), 0.0, 1.0), 3.0) * 0.85 + 0.08;
            vec2 uvR = vUvReflet.xy / max(vUvReflet.w, 0.0001);
            // Ondes de gouttes animées : perturbation de quelques pixels.
            float onde = sin(38.0 * length(fract(vPosMonde.xz * 1.7 + vec2(uTemps * 0.35, uTemps * 0.23)) - 0.5) - uTemps * 2.2);
            uvR += vec2(onde, onde * 0.6) * 0.0016 * (0.4 + vMouille);
            vec3 reflet = vec3(0.0);
            float poids = 0.0;
            // Étirement vertical : 5 échantillons vers le bas, flou croissant.
            for (int k = 0; k < 5; k++) {
              float fk = float(k);
              vec2 uvE = uvR + vec2(0.0, -fk * 0.006 * (0.4 + vFlaque));
              reflet += texture2D(tReflet, uvE, 1.0 + fk * 1.4).rgb * (1.0 - fk * 0.16);
              poids += 1.0 - fk * 0.16;
            }
            reflet /= max(poids, 0.001);
            float force = clamp(fresnel * (0.25 + vMouille * 0.55 + vFlaque * 0.65), 0.0, 1.0);
            totalEmissiveRadiance += reflet * force;
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.08, vFlaque * 0.9);`);
      // Déclare les varyings partagés.
      shader.fragmentShader = shader.fragmentShader.replace(
        'varying vec3 vPosMonde;',
        'varying vec3 vPosMonde;\nfloat vFlaque = 0.0;\nfloat vMouille = 0.0;',
      );
    };
    mat.customProgramCacheKey = () => 'sol-reflet-' + solMesh.userData.typeSol;
    mat.needsUpdate = true;
  }

  const biais = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5,
    0, 0.5, 0, 0.5,
    0, 0, 0.5, 0.5,
    0, 0, 0, 1,
  );
  const posVirt = new THREE.Vector3();
  const cibleVirt = new THREE.Vector3();
  const hautVirt = new THREE.Vector3();

  function rendre(dt, t) {
    uniformsPartages.uTemps.value = t;
    const cam = C.camera;
    // Caméra miroir : réflexion par rapport au plan y = 0.
    posVirt.set(cam.position.x, -cam.position.y, cam.position.z);
    cam.getWorldDirection(cibleVirt);
    cibleVirt.set(cibleVirt.x, -cibleVirt.y, cibleVirt.z).add(posVirt);
    hautVirt.copy(cam.up).setY(-cam.up.y);
    camMiroir.copy(cam);
    camMiroir.position.copy(posVirt);
    camMiroir.up.copy(hautVirt);
    camMiroir.lookAt(cibleVirt);
    camMiroir.updateMatrixWorld();
    // Matrice de texture : biais × projection × vue inverse.
    matriceTexture.copy(biais)
      .multiply(camMiroir.projectionMatrix)
      .multiply(camMiroir.matrixWorldInverse);

    for (const s of C.sols) s.visible = false;
    renderer.clippingPlanes = [planCoupe];
    const ancienneCible = renderer.getRenderTarget();
    renderer.setRenderTarget(cible);
    renderer.clear();
    renderer.render(scene, camMiroir);
    renderer.setRenderTarget(ancienneCible);
    renderer.clippingPlanes = [];
    for (const s of C.sols) s.visible = true;
  }

  return { rendre, cible, uniforms: uniformsPartages };
}
