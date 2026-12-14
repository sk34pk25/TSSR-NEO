/**
 * Service de dialogue libre (lot D) : le point d'entrée unique.
 *
 * `repondrePersonnage` cadre la question avec l'âme du personnage et sa
 * mémoire propre, tente réellement le modèle local partagé (petit Qwen 0,5B
 * dans un worker, voir `moteur.ts`), relit la réponse, et ne bascule sur le
 * dialogue classique écrit qu'en tout dernier recours, après échec réel
 * de toutes les tentatives. L'échange est mémorisé localement, par
 * personnage, quelle que soit la source de la réponse.
 */

import {
  construireMessages,
  nettoyerQuestion,
  nettoyerReponse,
  reponseClassique,
  type DialogueClassique,
} from './cadrage.ts';
import { MemoirePersonnage, type EchangeMemoire, type StockageMemoire } from './memoire.ts';
import { moteurPartage, type MoteurLlmPartage } from './moteur.ts';
import { profilGenerique, profilPersonnage, type ProfilPersonnage } from './personnages.ts';

/** Forme minimale d'un personnage, compatible avec NpcSpec de npc.ts. */
export interface PersonnageDialogue {
  id: string;
  nom: string;
  dialogue: DialogueClassique;
}

export interface ReponsePersonnage {
  texte: string;
  source: 'llm' | 'classique';
  profil: ProfilPersonnage;
  /** Mémoire du personnage après cet échange. */
  memoire: EchangeMemoire[];
}

export interface OptionsReponse {
  /** Situation de mission à injecter dans le cadrage (état du jeu). */
  contexteMission?: string;
  moteur?: MoteurLlmPartage;
  stockage?: StockageMemoire;
}

export function profilPour(personnage: PersonnageDialogue): ProfilPersonnage {
  return (
    profilPersonnage(personnage.id) ??
    profilGenerique(personnage.id, personnage.nom, 'Personnel du campus')
  );
}

export async function repondrePersonnage(
  personnage: PersonnageDialogue,
  questionBrute: string,
  options: OptionsReponse = {},
): Promise<ReponsePersonnage> {
  const profil = profilPour(personnage);
  const question = nettoyerQuestion(questionBrute);
  const memoire = new MemoirePersonnage(personnage.id, options.stockage);
  const historique = memoire.lire();

  let texte: string | undefined;
  let source: 'llm' | 'classique' = 'classique';
  if (question.length > 0) {
    try {
      const moteur = options.moteur ?? moteurPartage;
      const brute = await moteur.generer(
        construireMessages(profil, historique, question, options.contexteMission),
      );
      const propre = nettoyerReponse(brute, profil);
      if (!propre) throw new Error('Réponse du modèle vide ou inutilisable');
      texte = propre;
      source = 'llm';
    } catch {
      // Dernier recours seulement : toutes les tentatives modèle ont
      // réellement échoué (ou la réponse était inutilisable).
      texte = reponseClassique(profil, personnage.dialogue, question);
      source = 'classique';
    }
  } else {
    texte = profil.redirection;
  }

  const suite = memoire.ajouter({
    question: question || questionBrute.slice(0, 500),
    reponse: texte,
    source,
    ts: Date.now(),
  });
  return { texte, source, profil, memoire: suite };
}

export function memoireDuPersonnage(
  personnageId: string,
  stockage?: StockageMemoire,
): EchangeMemoire[] {
  return new MemoirePersonnage(personnageId, stockage).lire();
}

export function effacerMemoirePersonnage(personnageId: string, stockage?: StockageMemoire): void {
  new MemoirePersonnage(personnageId, stockage).effacer();
}
