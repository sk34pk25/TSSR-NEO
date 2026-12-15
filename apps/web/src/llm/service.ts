/**
 * Service de dialogue libre (lot D) : le point d'entrée unique.
 *
 * `repondrePersonnage` cadre la question avec l'âme du personnage et sa
 * mémoire propre. Ordre de réponse, décidé avec Patrik le 2026-12-14 :
 * 1. bibliothèque locale du cours intégré au jeu si la question y
 *    recouvre fortement une entrée (instantané, juste, aucun quota) ;
 * 2. service distant gratuit Pollinations, sans clé (voir `moteur.ts`) ;
 * 3. repli local Qwen3-0,6B réglé anti-charabia, réflexion désactivée
 *    (voir `moteur-local.ts`), téléchargé seulement au premier repli ;
 * 4. bibliothèque locale, puis dialogue classique écrit.
 * Garde-fous partout : cadre personnage strict, réponses courtes,
 * filtre de sortie (charabia détecté = repli suivant, jamais affiché).
 * L'échange est mémorisé localement, par personnage, quelle que soit
 * la source de la réponse.
 */

import {
  construireMessages,
  construireMessagesLocaux,
  nettoyerQuestion,
  nettoyerReponse,
  reponseClassique,
  type DialogueClassique,
} from './cadrage.ts';
import { MemoirePersonnage, type EchangeMemoire, type StockageMemoire } from './memoire.ts';
import { chercherDansBibliotheque, reponseBibliotheque } from './bibliotheque.ts';
import { moteurLocalPartage, type MoteurLocalPartage } from './moteur-local.ts';
import { AnnulationLlm, moteurPartage, type MoteurLlmPartage } from './moteur.ts';
import { profilGenerique, profilPersonnage, type ProfilPersonnage } from './personnages.ts';

/** Forme minimale d'un personnage, compatible avec NpcSpec de npc.ts. */
export interface PersonnageDialogue {
  id: string;
  nom: string;
  dialogue: DialogueClassique;
}

export interface ReponsePersonnage {
  texte: string;
  source: 'llm' | 'local' | 'bibliotheque' | 'classique';
  profil: ProfilPersonnage;
  /** Mémoire du personnage après cet échange. */
  memoire: EchangeMemoire[];
}

export interface OptionsReponse {
  /** Situation de mission à injecter dans le cadrage (état du jeu). */
  contexteMission?: string;
  moteur?: MoteurLlmPartage;
  moteurLocal?: MoteurLocalPartage;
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
  let source: 'llm' | 'local' | 'bibliotheque' | 'classique' = 'classique';
  if (question.length > 0) {
    const locale = chercherDansBibliotheque(question);
    if (locale && locale.score >= 4) {
      // Question de cours couverte par le jeu : réponse locale
      // immédiate et exacte, sans attente ni quota distant.
      texte = reponseBibliotheque(profil, locale);
      source = 'bibliotheque';
    } else {
      try {
        const moteur = options.moteur ?? moteurPartage;
        const brute = await moteur.generer(
          construireMessages(profil, historique, question, options.contexteMission),
        );
        const propre = nettoyerReponse(brute, profil);
        if (!propre) throw new Error('Réponse distante vide ou inutilisable');
        texte = propre;
        source = 'llm';
      } catch (erreurDistante) {
        // Annulation volontaire : pas de téléchargement local forcé,
        // repli bibliothèque/classique immédiat.
        if (erreurDistante instanceof AnnulationLlm) {
          texte = locale
            ? reponseBibliotheque(profil, locale)
            : reponseClassique(profil, personnage.dialogue, question);
          source = locale ? 'bibliotheque' : 'classique';
        } else {
        // Limite, échec réseau ou charabia distant :
        // repli local réglé, puis bibliothèque, puis classique.
        try {
          const local = options.moteurLocal ?? moteurLocalPartage;
          const bruteLocale = await local.generer(
            construireMessagesLocaux(profil, historique, question, options.contexteMission),
          );
          const propreLocale = nettoyerReponse(bruteLocale, profil);
          if (!propreLocale) throw new Error('Réponse locale vide ou charabia');
          texte = propreLocale;
          source = 'local';
        } catch {
          if (locale) {
            texte = reponseBibliotheque(profil, locale);
            source = 'bibliotheque';
          } else {
            texte = reponseClassique(profil, personnage.dialogue, question);
            source = 'classique';
          }
        }
        }
      }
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
