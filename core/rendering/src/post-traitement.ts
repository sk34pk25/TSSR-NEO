import * as THREE from 'three';
import {
  ABERRATION_PX,
  EXPOSITION_CINEMA,
  FORCE_COURBE_S,
  FORCE_GRAIN,
  FORCE_VIGNETTAGE,
  PLAFOND_AVANT_BLOOM,
  TAILLE_LUT,
  TAPS_FLOU,
  construireLUT3D,
  poidsBloom,
  poidsFlou,
} from './etalonnage.ts';

/**
 * Chaine de post-traitement cinema du campus.
 *
 * Une seule passe finale, dans l'ordre : exposition, courbe AgX, LUT 3D de la
 * note cinema, courbe en S, halo rouge-orange, trainee anamorphique,
 * vignettage, aberration chromatique et grain. Le bloom est calcule a part,
 * sur cinq niveaux, avec un noyau gaussien tronque a trois ecarts-types par
 * niveau : le halo s'eteint tout seul jusqu'a zero, sans bord droit.
 *
 * Toute defaillance (format non rendu par le GPU, perte de contexte) remonte
 * au moteur, qui revient au rendu direct : cette chaine ne doit jamais
 * empecher le campus de s'afficher.
 */

const SOMMET = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Assainissement commun : ni NaN, ni infini, ni negatif, 60 au plus. */
const PROPRETE = `
vec3 propre(vec3 c) {
  c = min(c, vec3(${PLAFOND_AVANT_BLOOM.toFixed(1)}));
  c = max(c, vec3(0.0));
  if (!(c.r >= 0.0)) c.r = 0.0;
  if (!(c.g >= 0.0)) c.g = 0.0;
  if (!(c.b >= 0.0)) c.b = 0.0;
  return c;
}
`;

const FRAGMENT_LUMINEUSE = `
varying vec2 vUv;
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uSeuil;
uniform float uGenou;
${PROPRETE}
void main() {
  vec3 c = texture2D(tSource, vUv + uTexel * vec2(-0.5, -0.5)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(0.5, -0.5)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(-0.5, 0.5)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(0.5, 0.5)).rgb;
  c = propre(c * 0.25);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float w = smoothstep(uSeuil, uSeuil + uGenou, l);
  gl_FragColor = vec4(c * w, 1.0);
}
`;

const FRAGMENT_FLOU = `
varying vec2 vUv;
uniform sampler2D tSource;
uniform vec2 uDirection;
uniform float uPoids[${TAPS_FLOU}];
void main() {
  vec3 somme = vec3(0.0);
  for (int i = 0; i < ${TAPS_FLOU}; i++) {
    float k = float(i - ${(TAPS_FLOU - 1) / 2});
    somme += texture2D(tSource, vUv + uDirection * k).rgb * uPoids[i];
  }
  gl_FragColor = vec4(somme, 1.0);
}
`;

const FRAGMENT_FINAL = `
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tN0;
uniform sampler2D tN1;
uniform sampler2D tN2;
uniform sampler2D tN3;
uniform sampler2D tN4;
uniform float uPoidsBloom[5];
uniform sampler2D tLut;
uniform float uLutTaille;
uniform float uExposition;
uniform float uBloom;
uniform float uHalo;
uniform float uTrainee;
uniform float uLongueur;
uniform float uVignette;
uniform float uGrain;
uniform float uAberration;
uniform float uCourbeS;
uniform vec2 uResolution;
uniform float uTemps;
${PROPRETE}

vec3 agx(vec3 couleur, float exposition) {
  float echelle = exposition / 0.6;
  const mat3 entree = mat3(
    0.842479062253094, 0.0423282422610123, 0.0423756549057051,
    0.0784335999999992, 0.878468636469772, 0.0784336,
    0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 sortie = mat3(
    1.1271005818144368, -0.1413297634984383, -0.14132976349843826,
    -0.11060664309660323, 1.157823702216272, -0.11060664309660294,
    -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  const float evMin = -12.47393;
  const float evMax = 4.026069;
  couleur = entree * (couleur * echelle);
  couleur = clamp(log2(max(couleur, vec3(1e-8))), evMin, evMax);
  couleur = (couleur - evMin) / (evMax - evMin);
  vec3 x2 = couleur * couleur;
  vec3 x4 = x2 * x2;
  couleur = 15.5 * x4 * x2 - 40.14 * x4 * couleur + 31.96 * x4 - 6.868 * x2 * couleur + 0.4298 * x2 + 0.1191 * couleur - 0.00232;
  return sortie * couleur;
}

vec3 versSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  vec3 bas = c * 12.92;
  vec3 haut = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(bas, haut, step(vec3(0.0031308), c));
}

vec3 lutTexel(float x, float y) {
  return texture2D(tLut, vec2((x + 0.5) / (uLutTaille * uLutTaille), (y + 0.5) / uLutTaille)).rgb;
}

vec3 lireLut(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  float echelle = uLutTaille - 1.0;
  vec3 p = c * echelle;
  vec3 i0 = floor(p);
  vec3 f = p - i0;
  float r0 = i0.r;
  float g0 = i0.g;
  float b0 = i0.b;
  float r1 = min(r0 + 1.0, echelle);
  float g1 = min(g0 + 1.0, echelle);
  float b1 = min(b0 + 1.0, echelle);
  float n = uLutTaille;
  vec3 c000 = lutTexel(r0 + b0 * n, g0);
  vec3 c100 = lutTexel(r1 + b0 * n, g0);
  vec3 c010 = lutTexel(r0 + b0 * n, g1);
  vec3 c110 = lutTexel(r1 + b0 * n, g1);
  vec3 c001 = lutTexel(r0 + b1 * n, g0);
  vec3 c101 = lutTexel(r1 + b1 * n, g0);
  vec3 c011 = lutTexel(r0 + b1 * n, g1);
  vec3 c111 = lutTexel(r1 + b1 * n, g1);
  vec3 c00 = mix(c000, c100, f.r);
  vec3 c10 = mix(c010, c110, f.r);
  vec3 c01 = mix(c001, c101, f.r);
  vec3 c11 = mix(c011, c111, f.r);
  return mix(mix(c00, c10, f.g), mix(c01, c11, f.g), f.b);
}

void main() {
  vec2 d = vUv - 0.5;
  float r2 = dot(d, d);
  vec2 dec = d * (uAberration * 2.0 * r2) / uResolution;

  vec3 brut;
  brut.r = texture2D(tScene, vUv + dec).r;
  brut.g = texture2D(tScene, vUv).g;
  brut.b = texture2D(tScene, vUv - dec).b;
  vec3 scene = propre(brut);

  vec3 n0 = propre(texture2D(tN0, vUv).rgb);
  vec3 n1 = propre(texture2D(tN1, vUv).rgb);
  vec3 n2 = propre(texture2D(tN2, vUv).rgb);
  vec3 n3 = propre(texture2D(tN3, vUv).rgb);
  vec3 n4 = propre(texture2D(tN4, vUv).rgb);
  vec3 bloom = n0 * uPoidsBloom[0] + n1 * uPoidsBloom[1] + n2 * uPoidsBloom[2] + n3 * uPoidsBloom[3] + n4 * uPoidsBloom[4];

  vec3 lumiere = scene + bloom * uBloom;
  vec3 aff = versSrgb(agx(lumiere, uExposition));
  aff = lireLut(aff);

  vec3 courbe = aff * aff * (3.0 - 2.0 * aff);
  aff = mix(aff, courbe, uCourbeS);

  float lvif = dot(n0, vec3(0.2126, 0.7152, 0.0722));
  aff += vec3(1.0, 0.30, 0.10) * smoothstep(0.15, 0.85, lvif) * uHalo;

  vec3 trainee = vec3(0.0);
  float somme = 0.0;
  for (int i = -10; i <= 10; i++) {
    float t = float(i) / 10.0;
    float w = exp(-t * t * 3.5) * (1.0 - abs(t) * 0.55);
    vec3 e = texture2D(tN0, vUv + vec2(t * uLongueur / uResolution.x, 0.0)).rgb;
    trainee += e * w;
    somme += w;
  }
  trainee /= somme;
  aff += trainee * uTrainee;

  float lv = sqrt(r2) / 0.7071;
  float bord = clamp((lv - 0.45) / 0.55, 0.0, 1.0);
  aff *= 1.0 - uVignette * bord * bord * (3.0 - 2.0 * bord);

  float b1 = fract(sin(dot(gl_FragCoord.xy + vec2(uTemps * 37.719), vec2(12.9898, 78.233))) * 43758.5453);
  aff += (b1 - 0.5) * uGrain;

  gl_FragColor = vec4(clamp(aff, 0.0, 1.0), 1.0);
}
`;

const NIVEAUX = 5;

function cible(largeur: number, hauteur: number, profondeur: boolean, samples: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(1, Math.round(largeur)), Math.max(1, Math.round(hauteur)), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: profondeur,
    stencilBuffer: false,
    samples,
  });
}

export class ChaineCinema {
  private readonly moteur: THREE.WebGLRenderer;
  private readonly cibleScene: THREE.WebGLRenderTarget;
  private readonly cibleLumineuse: THREE.WebGLRenderTarget;
  private readonly niveaux: { horizontal: THREE.WebGLRenderTarget; vertical: THREE.WebGLRenderTarget }[] = [];
  private readonly lut: THREE.DataTexture;
  private readonly geometrie = new THREE.PlaneGeometry(2, 2);
  private readonly sceneQuad = new THREE.Scene();
  private readonly cameraQuad = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly maillage: THREE.Mesh;
  private readonly matLumineuse: THREE.ShaderMaterial;
  private readonly matFlou: THREE.ShaderMaterial;
  private readonly matFinal: THREE.ShaderMaterial;
  private readonly poidsFlou = poidsFlou();

  constructor(moteur: THREE.WebGLRenderer, largeur: number, hauteur: number, antialias: boolean) {
    this.moteur = moteur;
    this.cibleScene = cible(largeur, hauteur, true, antialias ? 4 : 0);
    this.cibleLumineuse = cible(largeur / 2, hauteur / 2, false, 0);
    for (let i = 0; i < NIVEAUX; i += 1) {
      const facteur = Math.pow(2, i + 1);
      this.niveaux.push({
        horizontal: cible(largeur / facteur, hauteur / facteur, false, 0),
        vertical: cible(largeur / facteur, hauteur / facteur, false, 0),
      });
    }
    this.lut = new THREE.DataTexture(construireLUT3D(TAILLE_LUT), TAILLE_LUT * TAILLE_LUT, TAILLE_LUT, THREE.RGBAFormat);
    this.lut.minFilter = THREE.NearestFilter;
    this.lut.magFilter = THREE.NearestFilter;
    this.lut.generateMipmaps = false;
    this.lut.wrapS = THREE.ClampToEdgeWrapping;
    this.lut.wrapT = THREE.ClampToEdgeWrapping;
    this.lut.needsUpdate = true;

    const poids = poidsBloom(NIVEAUX);
    const flou = [...this.poidsFlou];

    this.matLumineuse = new THREE.ShaderMaterial({
      vertexShader: SOMMET,
      fragmentShader: FRAGMENT_LUMINEUSE,
      uniforms: {
        tSource: { value: this.cibleScene.texture },
        uTexel: { value: new THREE.Vector2(1 / this.cibleScene.width, 1 / this.cibleScene.height) },
        uSeuil: { value: 0.85 },
        uGenou: { value: 0.6 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.matFlou = new THREE.ShaderMaterial({
      vertexShader: SOMMET,
      fragmentShader: FRAGMENT_FLOU,
      uniforms: {
        tSource: { value: null },
        uDirection: { value: new THREE.Vector2(0, 0) },
        uPoids: { value: flou },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.matFinal = new THREE.ShaderMaterial({
      vertexShader: SOMMET,
      fragmentShader: FRAGMENT_FINAL,
      uniforms: {
        tScene: { value: this.cibleScene.texture },
        tN0: { value: this.niveaux[0]!.vertical.texture },
        tN1: { value: this.niveaux[1]!.vertical.texture },
        tN2: { value: this.niveaux[2]!.vertical.texture },
        tN3: { value: this.niveaux[3]!.vertical.texture },
        tN4: { value: this.niveaux[4]!.vertical.texture },
        uPoidsBloom: { value: poids },
        tLut: { value: this.lut },
        uLutTaille: { value: TAILLE_LUT },
        uExposition: { value: EXPOSITION_CINEMA },
        uBloom: { value: 0.5 },
        uHalo: { value: 0.06 },
        uTrainee: { value: 0.035 },
        uLongueur: { value: 130 },
        uVignette: { value: FORCE_VIGNETTAGE },
        uGrain: { value: FORCE_GRAIN },
        uAberration: { value: ABERRATION_PX },
        uCourbeS: { value: FORCE_COURBE_S },
        uResolution: { value: new THREE.Vector2(largeur, hauteur) },
        uTemps: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.maillage = new THREE.Mesh(this.geometrie, this.matFinal);
    this.maillage.frustumCulled = false;
    this.sceneQuad.add(this.maillage);
    this.redimensionner(largeur, hauteur);
  }

  redimensionner(largeur: number, hauteur: number): void {
    const l = Math.max(2, Math.round(largeur));
    const h = Math.max(2, Math.round(hauteur));
    this.cibleScene.setSize(l, h);
    this.cibleLumineuse.setSize(Math.max(1, Math.round(l / 2)), Math.max(1, Math.round(h / 2)));
    for (let i = 0; i < NIVEAUX; i += 1) {
      const facteur = Math.pow(2, i + 1);
      const w = Math.max(1, Math.round(l / facteur));
      const hh = Math.max(1, Math.round(h / facteur));
      this.niveaux[i]!.horizontal.setSize(w, hh);
      this.niveaux[i]!.vertical.setSize(w, hh);
    }
    this.matLumineuse.uniforms.uTexel!.value = new THREE.Vector2(1 / l, 1 / h);
    (this.matFinal.uniforms.uResolution!.value as THREE.Vector2).set(l, h);
  }

  private dessiner(materiau: THREE.ShaderMaterial, destination: THREE.WebGLRenderTarget | null): void {
    this.maillage.material = materiau;
    this.moteur.setRenderTarget(destination);
    this.moteur.render(this.sceneQuad, this.cameraQuad);
  }

  private flou(
    source: THREE.Texture,
    largeurSource: number,
    hauteurSource: number,
    cibleFlou: THREE.WebGLRenderTarget,
    sigma: number,
    horizontal: boolean,
  ): void {
    const direction = this.matFlou.uniforms.uDirection!.value as THREE.Vector2;
    // Douze pas lateraux couvrent exactement six sigma : trois de chaque cote.
    const pas = (0.5 * sigma) / Math.max(1, horizontal ? largeurSource : hauteurSource);
    direction.set(horizontal ? pas : 0, horizontal ? 0 : pas);
    this.matFlou.uniforms.tSource!.value = source;
    this.dessiner(this.matFlou, cibleFlou);
  }

  rendre(scene: THREE.Scene, camera: THREE.Camera, secondes: number): void {
    const moteur = this.moteur;
    moteur.setRenderTarget(this.cibleScene);
    moteur.render(scene, camera);

    this.dessiner(this.matLumineuse, this.cibleLumineuse);

    let source: THREE.Texture = this.cibleLumineuse.texture;
    let largeurSource = this.cibleLumineuse.width;
    let hauteurSource = this.cibleLumineuse.height;
    for (let i = 0; i < NIVEAUX; i += 1) {
      const niveau = this.niveaux[i]!;
      const sigma = Math.pow(2, i);
      this.flou(source, largeurSource, hauteurSource, niveau.horizontal, sigma, true);
      this.flou(niveau.horizontal.texture, niveau.horizontal.width, niveau.horizontal.height, niveau.vertical, sigma, false);
      source = niveau.vertical.texture;
      largeurSource = niveau.vertical.width;
      hauteurSource = niveau.vertical.height;
    }

    this.matFinal.uniforms.uTemps!.value = secondes;
    this.dessiner(this.matFinal, null);
    moteur.setRenderTarget(null);
  }

  liberer(): void {
    this.cibleScene.dispose();
    this.cibleLumineuse.dispose();
    for (const niveau of this.niveaux) {
      niveau.horizontal.dispose();
      niveau.vertical.dispose();
    }
    this.niveaux.length = 0;
    this.lut.dispose();
    this.geometrie.dispose();
    this.matLumineuse.dispose();
    this.matFlou.dispose();
    this.matFinal.dispose();
    this.sceneQuad.remove(this.maillage);
  }
}
