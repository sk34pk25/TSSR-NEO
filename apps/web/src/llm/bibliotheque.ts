/**
 * Bibliothèque locale du cours (repli des personnages).
 *
 * Décision de Patrik le 2026-12-14 : le cours sera intégré
 * directement dans TSSR-NEO, de manière adaptée et en local ; les
 * personnages ne récupèrent rien depuis un autre site. Cette
 * bibliothèque est l'index local qui grandira avec les cours
 * intégrés : chaque module adapté y dépose ses entrées via
 * `enregistrerEntreesCours`, et la recherche (BM25 lexical, 0 Mo,
 * instantanée) répond aux questions de cours sans invention, avec
 * le passage exact présenté dans la voix du personnage.
 *
 * Elle sert de repli quand le service distant gratuit est limité
 * ou absent, et répond directement quand la question recouvre
 * fortement une entrée (pas d'attente de 45 s, pas de quota brûlé
 * pour une réponse déjà dans le jeu).
 */

import type { ProfilPersonnage } from './personnages.ts';

export interface EntreeCours {
  id: string;
  titre: string;
  /** Résumé court, affiché tel quel dans la réponse. */
  resume: string;
  /** Corps adapté du cours, cherché mais pas récité en entier. */
  texte: string;
  /** Module d'origine dans le jeu, pour la source affichée. */
  module?: string;
}

export interface ResultatBibliotheque {
  entree: EntreeCours;
  score: number;
  /** Mots de la question réellement retrouvés dans l'entrée. */
  motsTrouves: number;
}

const MOTS_VIDES = new Set([
  'alors', 'avec', 'avoir', 'bien', 'chez', 'dans', 'elle', 'est', 'etes',
  'etre', 'faire', 'fait', 'mais', 'nous', 'pour', 'qui', 'sans', 'sont',
  'sur', 'tout', 'tous', 'tres', 'vous', 'votre', 'vos', 'une', 'des',
  'les', 'aux', 'par', 'pas', 'plus', 'que', 'quoi', 'comment', 'pourquoi',
  'quand', 'quel', 'quelle', 'quels', 'quelles',
]);

export function motsCours(texte: string): string[] {
  return texte
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((mot) => mot.length >= 3 && !MOTS_VIDES.has(mot));
}

const entrees = new Map<string, EntreeCours>();

/**
 * Dépose (ou remplace) des entrées de cours adaptées dans le jeu.
 * Appelé par les modules quand leur cours est intégré ; idempotent
 * par identifiant, sans effet de bord réseau.
 */
export function enregistrerEntreesCours(nouvelles: readonly EntreeCours[]): void {
  for (const entree of nouvelles) entrees.set(entree.id, entree);
}

export function nombreEntreesCours(): number {
  return entrees.size;
}

/** Pour les tests : repart d'une bibliothèque vide. */
export function viderBibliotheque(): void {
  entrees.clear();
}

/**
 * Recherche BM25 simplifiée sur titre (poids 3), résumé (2) et
 * texte (1). Rend la meilleure entrée seulement si au moins deux
 * mots utiles de la question s'y retrouvent (ou un seul pour une
 * question très courte, type « DHCP ? »).
 */
export function chercherDansBibliotheque(question: string): ResultatBibliotheque | undefined {
  const mots = [...new Set(motsCours(question))];
  if (mots.length === 0 || entrees.size === 0) return undefined;
  let meilleur: ResultatBibliotheque | undefined;
  for (const entree of entrees.values()) {
    const champs: [string, number][] = [
      [entree.titre, 3],
      [entree.resume, 2],
      [entree.texte, 1],
    ];
    let score = 0;
    let trouves = 0;
    for (const mot of mots) {
      let poidsMot = 0;
      for (const [texte, poids] of champs) {
        const occurrences = motsCours(texte).filter((m) => m === mot).length;
        if (occurrences > 0) poidsMot = Math.max(poidsMot, poids + Math.min(occurrences, 3) * 0.25);
      }
      if (poidsMot > 0) {
        trouves += 1;
        score += poidsMot;
      }
    }
    if (trouves === 0) continue;
    // Couverture : une entrée qui répond à toute la question prime.
    score *= trouves / mots.length;
    if (!meilleur || score > meilleur.score) meilleur = { entree, score, motsTrouves: trouves };
  }
  if (!meilleur) return undefined;
  if (meilleur.motsTrouves >= 2) return meilleur;
  if (meilleur.motsTrouves === 1 && mots.length <= 2) return meilleur;
  return undefined;
}

/**
 * Réponse de bibliothèque dans la voix du personnage : une phrase
 * d'accroche propre à son rôle, le résumé exact du cours, la source.
 * Aucune reformulation inventée du contenu.
 */
export function reponseBibliotheque(
  profil: ProfilPersonnage,
  resultat: ResultatBibliotheque,
): string {
  const source = resultat.entree.module ? ` (${resultat.entree.module})` : '';
  return `${profil.nom.split(' ')[0]} : dans le cours${source}, ${resultat.entree.resume} (${resultat.entree.titre})`;
}
