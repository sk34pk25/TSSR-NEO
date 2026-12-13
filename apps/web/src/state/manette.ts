import type { ControllerInput } from '@tssr/rendering';

/**
 * Manettes Xbox et PlayStation, via la Gamepad API (mapping standard).
 *
 * Le mapping « standard » du navigateur normalise les deux familles :
 * boutons 0-3 en croix (A/B/X/Y chez Xbox, Croix/Rond/Carre/Triangle
 * chez PlayStation), gachettes 6/7, sticks 0/1 et 2/3. On ne lit donc
 * qu un seul schema, et seuls les libelles des invites changent selon
 * la famille detectee dans l identifiant.
 *
 * Stick gauche : deplacement. Stick droit : camera. Croix/A ou RB :
 * interagir. Rond/B : retour. Triangle/Y ou Back : plan du site.
 * Carre/X ou Start : aide/commandes. RT ou clic stick gauche : courir.
 * LB : sauter. LT : s accroupir. Croix directionnelle : deplacement.
 */

export type FamilleManette = 'xbox' | 'playstation' | 'standard';

/** Forme minimale d une manette, pour tester sans navigateur. */
export interface ManetteBrute {
  id: string;
  connected: boolean;
  mapping: string;
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

export interface LectureManette {
  famille: FamilleManette;
  /** Deplacement et regard, a fusionner avec le clavier. */
  input: ControllerInput;
  interagir: boolean;
  retour: boolean;
  carte: boolean;
  aide: boolean;
  /** Libelles des boutons principaux, pour les invites. */
  libelles: { interagir: string; retour: string; carte: string; aide: string };
}

const ZONE_MORTE = 0.18;

export function familleManette(id: string): FamilleManette {
  const nom = id.toLowerCase();
  if (
    nom.includes('xbox') ||
    nom.includes('xinput') ||
    nom.includes('045e') // Microsoft
  ) {
    return 'xbox';
  }
  if (
    nom.includes('playstation') ||
    nom.includes('dualsense') ||
    nom.includes('dualshock') ||
    nom.includes('054c') // Sony
  ) {
    return 'playstation';
  }
  return 'standard';
}

export function libellesManette(famille: FamilleManette): LectureManette['libelles'] {
  if (famille === 'playstation') {
    return { interagir: '✕', retour: '○', carte: '△', aide: '□' };
  }
  if (famille === 'xbox') {
    return { interagir: 'A', retour: 'B', carte: 'Y', aide: 'X' };
  }
  return { interagir: 'Bouton bas', retour: 'Bouton droit', carte: 'Bouton haut', aide: 'Bouton gauche' };
}

/** Zone morte radiale : le centre ne derive pas, la course reste lineaire. */
export function zoneMorte(x: number, y: number, seuil = ZONE_MORTE): [number, number] {
  const norme = Math.hypot(x, y);
  if (norme <= seuil) return [0, 0];
  const echelle = Math.min(1, (norme - seuil) / (1 - seuil)) / norme;
  return [x * echelle, y * echelle];
}

function presse(manette: ManetteBrute, index: number): boolean {
  const bouton = manette.buttons[index];
  return bouton !== undefined && (bouton.pressed || bouton.value > 0.5);
}

export function lireManette(manette: ManetteBrute): LectureManette {
  const famille = familleManette(manette.id);
  const [deplacementX, deplacementY] = zoneMorte(manette.axes[0] ?? 0, manette.axes[1] ?? 0);
  const [regardX, regardY] = zoneMorte(manette.axes[2] ?? 0, manette.axes[3] ?? 0);
  const croixHaut = presse(manette, 12);
  const croixBas = presse(manette, 13);
  const croixGauche = presse(manette, 14);
  const croixDroite = presse(manette, 15);
  const borner = (valeur: number): number => Math.max(-1, Math.min(1, valeur));

  return {
    famille,
    input: {
      forward: borner(-deplacementY + (croixHaut ? 1 : 0) - (croixBas ? 1 : 0)),
      strafe: borner(deplacementX + (croixDroite ? 1 : 0) - (croixGauche ? 1 : 0)),
      // Stick droit : tourner et lever/baisser la tete, en intention -1..1.
      turn: -regardX,
      look: -regardY,
      yaw: 0,
      pitch: 0,
      run: presse(manette, 7) || presse(manette, 10),
      // LB : sauter. Croix/A reste l interaction, comme dans les jeux du genre.
      jump: presse(manette, 4),
      crouch: presse(manette, 6),
    },
    interagir: presse(manette, 0) || presse(manette, 5),
    retour: presse(manette, 1),
    carte: presse(manette, 3) || presse(manette, 8),
    aide: presse(manette, 2) || presse(manette, 9),
    libelles: libellesManette(famille),
  };
}

/** Premiere manette connectee, ou undefined. */
export function manetteConnectee(): ManetteBrute | undefined {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return undefined;
  }
  for (const manette of navigator.getGamepads()) {
    if (manette !== null && manette.connected) return manette;
  }
  return undefined;
}
