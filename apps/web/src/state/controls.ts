import type { Preferences } from '@tssr/contracts';

/**
 * Commandes du campus.
 *
 * Elles etaient cablees dans le composant de rendu, decrites nulle part, et la
 * seule aide affichee decrivait des touches qui n existaient pas. Elles vivent
 * desormais ici : nommees, remappables, et exprimees dans un vocabulaire que
 * l utilisateur reconnait.
 */

export type ActionCampus =
  | 'avancer'
  | 'reculer'
  | 'gauche'
  | 'droite'
  | 'tournerGauche'
  | 'tournerDroite'
  | 'regarderHaut'
  | 'regarderBas'
  | 'courir'
  | 'sauter'
  | 'accroupi'
  | 'interagir'
  | 'carte'
  | 'commandes';

export interface DescriptionAction {
  action: ActionCampus;
  libelle: string;
  /** Regroupement pour l affichage : deplacement, regard, actions. */
  famille: 'deplacement' | 'regard' | 'action';
}

export const ACTIONS: readonly DescriptionAction[] = [
  { action: 'avancer', libelle: 'Avancer', famille: 'deplacement' },
  { action: 'reculer', libelle: 'Reculer', famille: 'deplacement' },
  { action: 'gauche', libelle: 'Pas à gauche', famille: 'deplacement' },
  { action: 'droite', libelle: 'Pas à droite', famille: 'deplacement' },
  { action: 'courir', libelle: 'Marcher plus vite', famille: 'deplacement' },
  { action: 'sauter', libelle: 'Sauter', famille: 'deplacement' },
  { action: 'accroupi', libelle: 'S’accroupir', famille: 'deplacement' },
  { action: 'tournerGauche', libelle: 'Tourner à gauche', famille: 'regard' },
  { action: 'tournerDroite', libelle: 'Tourner à droite', famille: 'regard' },
  { action: 'regarderHaut', libelle: 'Regarder vers le haut', famille: 'regard' },
  { action: 'regarderBas', libelle: 'Regarder vers le bas', famille: 'regard' },
  { action: 'interagir', libelle: 'Utiliser ce qu’on a devant soi', famille: 'action' },
  { action: 'carte', libelle: 'Plan du site (carte)', famille: 'action' },
  { action: 'commandes', libelle: 'Afficher les commandes (aide)', famille: 'action' },
];

export type Bindings = Record<ActionCampus, string>;

export type Disposition = 'azerty' | 'qwerty';

/**
 * Dispositions, en codes physiques (`KeyboardEvent.code`).
 *
 * Le code nomme la position, pas la lettre gravee : la touche « Z » d un
 * clavier AZERTY est en position `KeyW`, et sa touche « Q » en position
 * `KeyA`. L ancien preset AZERTY (`KeyZ`/`KeyQ`) visait donc les touches
 * gravees W et A ; le deplacement ne marchait que parce que le moteur
 * acceptait en dur les deux positions, ce qui rendait aussi le remappage
 * inoperant. ZQSD en AZERTY et WASD en QWERTY occupent les memes
 * positions physiques : seuls les noms affiches changent.
 */
export const PRESET_AZERTY: Bindings = {
  avancer: 'KeyW',
  reculer: 'KeyS',
  gauche: 'KeyA',
  droite: 'KeyD',
  tournerGauche: 'ArrowLeft',
  tournerDroite: 'ArrowRight',
  regarderHaut: 'ArrowUp',
  regarderBas: 'ArrowDown',
  courir: 'ShiftLeft',
  sauter: 'Space',
  accroupi: 'KeyC',
  interagir: 'KeyE',
  // Touche gravee M : position Semicolon en AZERTY, ; en QWERTY.
  carte: 'Semicolon',
  // H comme aide, meme position dans les deux dispositions ; F1 ouvrait
  // l aide du navigateur des que le focus quittait le campus.
  commandes: 'KeyH',
};

export const PRESET_QWERTY: Bindings = { ...PRESET_AZERTY };

export const PRESETS: Record<'azerty' | 'qwerty', Bindings> = {
  azerty: PRESET_AZERTY,
  qwerty: PRESET_QWERTY,
};

/**
 * Nom lisible d un code de touche.
 *
 * Le code physique ne dit rien a personne : `KeyZ` doit s afficher « Z », et
 * `ArrowLeft` « Fleche gauche ».
 */
const LETTRES_AZERTY: Record<string, string> = {
  KeyW: 'Z',
  KeyA: 'Q',
  KeyQ: 'A',
  KeyZ: 'W',
  Semicolon: 'M',
  Comma: '?',
  Period: '.',
  Slash: '/',
  Quote: 'ù',
  BracketLeft: '^',
  BracketRight: '$',
  Backslash: '*',
  Minus: ')',
  Equal: '=',
  Digit1: '&',
  Digit2: 'é',
  Digit3: '"',
  Digit4: "'",
  Digit5: '(',
  Digit6: '-',
  Digit7: 'è',
  Digit8: '_',
  Digit9: 'ç',
  Digit0: 'à',
};

const NOMS_QWERTY: Record<string, string> = {
  Semicolon: ';',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
};

export function nomDeTouche(code: string, disposition: Disposition = 'azerty'): string {
  if (disposition === 'azerty' && LETTRES_AZERTY[code] !== undefined) {
    return LETTRES_AZERTY[code] as string;
  }
  if (disposition === 'qwerty' && NOMS_QWERTY[code] !== undefined) {
    return NOMS_QWERTY[code] as string;
  }
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) {
    const suffixe = code.slice(6);
    const nomsPave: Record<string, string> = {
      Enter: 'Pavé Entrée',
      Add: 'Pavé +',
      Subtract: 'Pavé -',
      Multiply: 'Pavé *',
      Divide: 'Pavé /',
      Decimal: 'Pavé .',
    };
    return nomsPave[suffixe] ?? `Pavé ${suffixe}`;
  }
  const noms: Record<string, string> = {
    ArrowLeft: 'Flèche gauche',
    ArrowRight: 'Flèche droite',
    ArrowUp: 'Flèche haut',
    ArrowDown: 'Flèche bas',
    ShiftLeft: 'Maj gauche',
    ShiftRight: 'Maj droite',
    ControlLeft: 'Ctrl gauche',
    ControlRight: 'Ctrl droit',
    AltLeft: 'Alt',
    AltRight: 'Alt Gr',
    Space: 'Espace',
    Escape: 'Échap',
    Tab: 'Tab',
    Enter: 'Entrée',
    Backquote: '²',
  };
  return noms[code] ?? code;
}

/** Disposition choisie, stockee avec les touches sous une cle reservee. */
export function dispositionDe(preferences: Preferences): Disposition {
  const stockees = preferences.keybindings as Record<string, string>;
  return stockees['__disposition'] === 'qwerty' ? 'qwerty' : 'azerty';
}

/** Action deja associee a une touche, pour signaler un conflit. */
export function conflit(
  bindings: Bindings,
  code: string,
  sauf: ActionCampus,
): ActionCampus | undefined {
  return (Object.keys(bindings) as ActionCampus[]).find(
    (action) => action !== sauf && bindings[action] === code,
  );
}

/** Touches valides : on refuse ce qui casserait le navigateur ou la page. */
const INTERDITES = new Set(['Escape', 'F1', 'F5', 'F11', 'F12', 'MetaLeft', 'MetaRight', 'Tab']);

export function toucheAcceptable(code: string): boolean {
  return code.length > 0 && !INTERDITES.has(code);
}

/** Commandes effectives, avec repli sur la disposition francaise. */
export function bindingsDe(preferences: Preferences): Bindings {
  const stockees = preferences.keybindings as Partial<Record<ActionCampus, string>>;
  const base = { ...PRESET_AZERTY };
  for (const action of Object.keys(base) as ActionCampus[]) {
    const code = stockees[action];
    if (typeof code === 'string' && toucheAcceptable(code)) base[action] = code;
  }
  /*
   * Migration de l ancien preset AZERTY errone (KeyZ/KeyQ, touches gravees
   * W/A) vers les positions physiques des touches Z/Q.
   */
  if (base.avancer === 'KeyZ' && base.gauche === 'KeyQ') {
    base.avancer = 'KeyW';
    base.gauche = 'KeyA';
  }
  // Migration F1 (aide du navigateur) vers H, sans ecraser un remappage.
  if (base.commandes === 'F1') base.commandes = 'KeyH';
  return base;
}
