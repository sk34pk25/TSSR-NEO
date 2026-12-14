/**
 * Voix des personnages (lot D, en appui du lot C).
 *
 * Synthèse vocale du navigateur (`speechSynthesis`), sans serveur : on
 * choisit une voix française dont le timbre correspond au personnage
 * (femme/homme), avec sa hauteur et son débit propres, pour que Léa,
 * Camille, Thomas… ne sonnent pas tous pareil. Si le lot C branche son
 * propre moteur vocal, il peut réutiliser `choisirVoix` et les profils
 * `voix` de `personnages.ts`, ou prendre la main via le rappel
 * `onReponse` de `DialogueLibre` (dans ce cas ce module ne parle pas).
 */

import type { ProfilPersonnage, VoixPersonnage } from './personnages.ts';

/** Forme minimale d'une voix, pour tester le choix sans navigateur. */
export interface VoixDisponible {
  name: string;
  lang: string;
}

const PRENOMS_FEMININS = [
  'amelie',
  'audrey',
  'aurelie',
  'camille',
  'celine',
  'denise',
  'eloise',
  'hortense',
  'julie',
  'lea',
  'marie',
  'nadia',
  'sophie',
  'virginie',
];
const PRENOMS_MASCULINS = [
  'antoine',
  'bernard',
  'henri',
  'jacques',
  'marc',
  'mathieu',
  'nicolas',
  'paul',
  'pierre',
  'thomas',
  'yanis',
];

function normaliser(texte: string): string {
  return texte
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Choisit la meilleure voix française pour un timbre donné. Les voix
 * « Natural »/« Neural » (Edge) et « Google français » sonnent plus
 * naturellement que les voix système anciennes : bonus de score.
 */
export function choisirVoix<T extends VoixDisponible>(
  voix: readonly T[],
  profil: VoixPersonnage,
): T | undefined {
  const francaises = voix.filter((v) => normaliser(v.lang).startsWith('fr'));
  const candidates = francaises.length > 0 ? francaises : [...voix];
  let meilleure: T | undefined;
  let meilleurScore = -Infinity;
  for (const candidate of candidates) {
    const nom = normaliser(candidate.name);
    let score = 0;
    if (normaliser(candidate.lang) === 'fr-fr') score += 4;
    else if (normaliser(candidate.lang).startsWith('fr')) score += 2;
    const prenoms = profil.timbre === 'feminine' ? PRENOMS_FEMININS : PRENOMS_MASCULINS;
    const autres = profil.timbre === 'feminine' ? PRENOMS_MASCULINS : PRENOMS_FEMININS;
    if (prenoms.some((prenom) => nom.includes(prenom))) score += 6;
    if (autres.some((prenom) => nom.includes(prenom))) score -= 6;
    if (/(natural|neural|google)/.test(nom)) score += 3;
    if (/(female|femme)/.test(nom)) score += profil.timbre === 'feminine' ? 4 : -4;
    if (/(male|homme)/.test(nom) && !/(female|femme)/.test(nom)) {
      score += profil.timbre === 'masculine' ? 4 : -4;
    }
    if (score > meilleurScore) {
      meilleurScore = score;
      meilleure = candidate;
    }
  }
  return meilleure;
}

/** Fait parler un personnage. Sans effet si la synthèse est absente. */
export function parlerPersonnage(texte: string, profil: ProfilPersonnage): boolean {
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') {
    return false;
  }
  const propre = texte.replace(/\s+/g, ' ').trim();
  if (!propre) return false;
  speechSynthesis.cancel();
  const phrase = new SpeechSynthesisUtterance(propre);
  phrase.lang = 'fr-FR';
  phrase.pitch = profil.voix.hauteur;
  phrase.rate = profil.voix.debit;
  const voix = choisirVoix(speechSynthesis.getVoices(), profil.voix);
  if (voix) phrase.voice = voix as SpeechSynthesisVoice;
  speechSynthesis.speak(phrase);
  return true;
}

export function arreterVoix(): void {
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}
