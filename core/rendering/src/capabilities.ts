import type { GraphicsQuality } from '@tssr/contracts';

export interface RenderCapabilities {
  webgpu: boolean;
  webgl2: boolean;
  webgl1: boolean;
  /** Nombre de coeurs logiques annonce par le navigateur, si disponible. */
  cores: number | undefined;
  deviceMemoryGb: number | undefined;
  maxTextureSize: number | undefined;
  devicePixelRatio: number;
  prefersReducedMotion: boolean;
  touch: boolean;
  offscreenCanvas: boolean;
  /** Renderer annonce par le pilote, quand l information est exposee. */
  rendererName: string | undefined;
}

function detectWebgl(): Pick<
  RenderCapabilities,
  'webgl2' | 'webgl1' | 'maxTextureSize' | 'rendererName'
> {
  if (typeof document === 'undefined') {
    return { webgl2: false, webgl1: false, maxTextureSize: undefined, rendererName: undefined };
  }
  const canvas = document.createElement('canvas');
  const gl2 = canvas.getContext('webgl2');
  const gl = gl2 ?? canvas.getContext('webgl');
  if (!gl)
    return { webgl2: false, webgl1: false, maxTextureSize: undefined, rendererName: undefined };
  let rendererName: string | undefined;
  try {
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) rendererName = String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL));
  } catch {
    rendererName = undefined;
  }
  const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  // Contexte de detection relache aussitot : il comptait dans la limite de
  // contextes WebGL du navigateur, en plus des rendus campus et materiel.
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return {
    webgl2: gl2 !== null,
    webgl1: true,
    maxTextureSize,
    rendererName,
  };
}

/**
 * Detection par capacites reelles, jamais par chaine d agent utilisateur.
 * Le resultat est purement descriptif : aucune donnee n est transmise a l exterieur.
 */
export function detectCapabilities(): RenderCapabilities {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  const webgl = detectWebgl();
  return {
    webgpu: typeof nav !== 'undefined' && 'gpu' in nav,
    ...webgl,
    cores: nav?.hardwareConcurrency,
    deviceMemoryGb: (nav as { deviceMemory?: number } | undefined)?.deviceMemory,
    devicePixelRatio: typeof window === 'undefined' ? 1 : window.devicePixelRatio,
    prefersReducedMotion:
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false,
    touch: typeof nav !== 'undefined' && nav.maxTouchPoints > 0,
    offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
  };
}

export interface QualityProfile {
  quality: Exclude<GraphicsQuality, 'auto'>;
  pixelRatio: number;
  shadows: boolean;
  /**
   * Distance de rendu relative, 0..1. Lue par le moteur : elle fixe le plan
   * lointain et le brouillard. Le chargement des modeles est priorise par
   * proximite mais n est plus interdit au-dela d un rayon (hors palier
   * logiciel, ou le rayon reste un garde-fou mesure).
   */
  drawDistance: number;
  /**
   * Nombre maximal de clones de modeles **animes** dans une scene.
   *
   * Les modeles statiques ne sont plus clones : chaque sous-maillage est
   * instancie une fois pour tous ses emplacements, donc le budget ne les
   * rationne plus et aucun objet du decor ne retombe sur sa primitive
   * faute de budget. Seuls les personnages animes, qui ont besoin d un
   * squelette par exemplaire, consomment ce plafond.
   */
  maxModelesClones: number;
  /**
   * Vrai quand aucun pilote graphique ne dessine (SwiftShader, llvmpipe) :
   * le processeur fait tout. Ce drapeau, et non le nom du profil, decide
   * des allegements qui coutent cher en logiciel mais peu sur un vrai GPU
   * (anticrenelage, anisotropie, chargement complet du decor).
   */
  renduLogiciel: boolean;
  /** Anticrenelage materiel demande au montage du contexte WebGL. */
  antialias: boolean;
  /** Anisotropie des textures, importees comme procedurales. */
  anisotropie: number;
  /** Echelle des textures procedurales, lue par le moteur. */
  textureScale: number;
  ambientParticles: boolean;
  targetFps: number;
  /** Vrai si le profil vient du reglage automatique : la degradation dynamique s applique. */
  automatique?: boolean | undefined;
}

export const QUALITY_PROFILES: Record<Exclude<GraphicsQuality, 'auto'>, QualityProfile> = {
  performance: {
    quality: 'performance',
    // Sur un vrai GPU, 1,25 et l anticrenelage coutent peu et suppriment
    // l essentiel du scintillement des aretes en mouvement ; le palier
    // logiciel ci-dessous garde ses valeurs basses, inchangees.
    pixelRatio: 1.25,
    shadows: false,
    drawDistance: 0.5,
    maxModelesClones: 240,
    renduLogiciel: false,
    antialias: true,
    anisotropie: 4,
    textureScale: 0.5,
    ambientParticles: false,
    targetFps: 30,
  },
  balanced: {
    quality: 'balanced',
    pixelRatio: 1.25,
    shadows: true,
    drawDistance: 0.75,
    maxModelesClones: 420,
    renduLogiciel: false,
    antialias: true,
    anisotropie: 8,
    textureScale: 0.75,
    ambientParticles: false,
    targetFps: 60,
  },
  quality: {
    quality: 'quality',
    pixelRatio: 1.5,
    shadows: true,
    drawDistance: 1,
    maxModelesClones: 900,
    renduLogiciel: false,
    antialias: true,
    anisotropie: 12,
    textureScale: 1,
    ambientParticles: true,
    targetFps: 60,
  },
  ultra: {
    quality: 'ultra',
    pixelRatio: 2,
    shadows: true,
    drawDistance: 1,
    maxModelesClones: 1800,
    renduLogiciel: false,
    antialias: true,
    anisotropie: 16,
    textureScale: 1,
    ambientParticles: true,
    targetFps: 60,
  },
};

/** Le pilote annonce est-il un rendu purement logiciel, sans GPU ? */
export function estRenduLogiciel(capabilities: RenderCapabilities): boolean {
  return /swiftshader|llvmpipe|software/i.test(capabilities.rendererName ?? '');
}

/** Profil deduit des capacites reelles de la machine. */
export function autoProfile(capabilities: RenderCapabilities): QualityProfile {
  // Rendu purement logiciel (SwiftShader, llvmpipe) : aucun pilote graphique,
  // le processeur dessine tout. Sans allegement franc, la scene detaillee
  // sature le fil principal et l interface ne repond plus, clics compris.
  if (estRenduLogiciel(capabilities)) {
    return {
      ...QUALITY_PROFILES.performance,
      pixelRatio: 0.4,
      targetFps: 15,
      maxModelesClones: 80,
      drawDistance: 0.35,
      renduLogiciel: true,
      antialias: false,
      anisotropie: 1,
    };
  }
  const cores = capabilities.cores ?? 4;
  const memory = capabilities.deviceMemoryGb ?? 4;
  if (!capabilities.webgl2 && !capabilities.webgpu) return QUALITY_PROFILES.performance;
  if (capabilities.touch && cores <= 6) return QUALITY_PROFILES.performance;
  if (cores >= 12 && memory >= 8 && capabilities.webgpu) return QUALITY_PROFILES.quality;
  if (cores >= 8 && memory >= 8) return QUALITY_PROFILES.balanced;
  if (cores <= 4 || memory <= 4) return QUALITY_PROFILES.performance;
  return QUALITY_PROFILES.balanced;
}

export function resolveProfile(
  setting: GraphicsQuality,
  capabilities: RenderCapabilities,
): QualityProfile {
  const profile = setting === 'auto' ? autoProfile(capabilities) : QUALITY_PROFILES[setting];
  /*
   * Le drapeau logiciel suit la machine, pas le reglage : un profil
   * « performance » choisi a la main sur SwiftShader ne doit ni activer
   * l anticrenelage ni relever l anisotropie, sinon le premier montage
   * (avant lecture des preferences) paie plein tarif en logiciel.
   */
  const logiciel = estRenduLogiciel(capabilities);
  return {
    ...profile,
    automatique: setting === 'auto',
    renduLogiciel: logiciel,
    antialias: profile.antialias && !logiciel,
    anisotropie: logiciel ? 1 : profile.anisotropie,
    pixelRatio: Math.min(profile.pixelRatio, capabilities.devicePixelRatio || 1),
    ambientParticles: profile.ambientParticles && !capabilities.prefersReducedMotion,
  };
}

/**
 * Ajustement dynamique : si la cadence reste sous la cible, on redescend d un cran.
 * On ne remonte jamais automatiquement pour eviter les oscillations.
 */
export function degradeProfile(profile: QualityProfile): QualityProfile | undefined {
  const ladder: Exclude<GraphicsQuality, 'auto'>[] = [
    'ultra',
    'quality',
    'balanced',
    'performance',
  ];
  const index = ladder.indexOf(profile.quality);
  const next = ladder[index + 1];
  if (next === undefined) return undefined;
  // Le pixelRatio ne remonte jamais lors d une degradation, et le caractere
  // automatique se conserve pour permettre le cran suivant.
  return {
    ...QUALITY_PROFILES[next],
    pixelRatio: Math.min(QUALITY_PROFILES[next].pixelRatio, profile.pixelRatio),
    // Degrader ne doit jamais rallumer ce que le palier logiciel a eteint.
    renduLogiciel: profile.renduLogiciel,
    antialias: QUALITY_PROFILES[next].antialias && !profile.renduLogiciel,
    anisotropie: Math.min(QUALITY_PROFILES[next].anisotropie, profile.anisotropie),
    automatique: profile.automatique,
  };
}
