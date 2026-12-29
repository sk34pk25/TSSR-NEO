import type { Vec3 } from './scene3d.ts';

/**
 * Degre de ciel, du plus pale a l horizon au plus profond au zenith.
 *
 * Le fond de la scene etait une couleur unique : derriere les baies vitrees,
 * il se lisait comme un fond de studio. Un ciel reel est plus clair a
 * l horizon, ou la lumiere traverse plus d atmosphere, et plus profond au
 * zenith. Le calcul reste ici, sans dependance graphique, pour etre verifie
 * par un test unitaire.
 *
 * Retourne une image RGBA opaque de deux colonnes sur `rows` lignes, la
 * premiere ligne etant l horizon (v = 0 dans une texture de donnees).
 */
export function skyGradient(zenith: Vec3, horizon: Vec3, rows = 64): Uint8Array<ArrayBuffer> {
  const hauteur = Math.max(2, Math.round(rows));
  const donnees = new Uint8Array(hauteur * 2 * 4);
  for (let y = 0; y < hauteur; y += 1) {
    // Courbe douce : la zone claire reste concentree pres de l horizon.
    const t = Math.pow(y / (hauteur - 1), 0.85);
    for (let x = 0; x < 2; x += 1) {
      const base = (y * 2 + x) * 4;
      for (let canal = 0; canal < 3; canal += 1) {
        const bas = horizon[canal] ?? 0.5;
        const haut = zenith[canal] ?? 0.5;
        const valeur = bas + (haut - bas) * t;
        donnees[base + canal] = Math.max(0, Math.min(255, Math.round(valeur * 255)));
      }
      donnees[base + 3] = 255;
    }
  }
  return donnees;
}

/**
 * Couleur d horizon quand la scene ne declare pas de brouillard.
 * Le fond est eclairci vers le blanc en rechauffant legerement : un ciel
 * parfaitement bleu jusqu au sol n existe pas.
 */
export function horizonFromBackground(background: Vec3): Vec3 {
  return [
    background[0] + (1 - background[0]) * 0.6,
    background[1] + (1 - background[1]) * 0.52,
    background[2] + (1 - background[2]) * 0.42,
  ];
}
