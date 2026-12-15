import { useEffect, useRef, useState } from 'react';
import type { DialogueClassique } from '../llm/cadrage.ts';
import type { EchangeMemoire } from '../llm/memoire.ts';
import { moteurLocalPartage, type InstantaneLocal } from '../llm/moteur-local.ts';
import {
  effacerMemoirePersonnage,
  memoireDuPersonnage,
  profilPour,
  repondrePersonnage,
} from '../llm/service.ts';
import { arreterVoix, parlerPersonnage } from '../llm/voix.ts';
import type { ProfilPersonnage } from '../llm/personnages.ts';

/**
 * Discussion libre avec un personnage (lot D).
 *
 * Point d'intégration minimal et documenté : `CampusInteraction` rend ce
 * composant sous le dialogue classique, dont les réponses automatiques
 * à sélectionner restent affichées en parallèle pour répondre vite.
 * Décisions de Patrik le 2026-12-15 : micro retiré (ça ne marchait
 * pas), modèle distant en ligne retiré, seul Qwen3 local reste,
 * optimisé : préchargement dès le focus/la saisie (jamais à
 * l'ouverture du campus), génération en flux affichée au fil des
 * jetons, cache navigateur persistant demandé. Écrit conservé,
 * personnages qui parlent à voix haute conservés.
 *
 * Voix : si `onReponse` est fourni (lot C, branchement effectif depuis
 * Campus3D via CampusInteraction), l'appelant possède la synthèse
 * vocale — réglages son, bouton couper, une seule parole à la fois —
 * et ce composant ne parle ni ne coupe rien lui-même ; sinon (usage
 * autonome) il fait parler le personnage avec sa voix propre (timbre
 * femme/homme, hauteur, débit), désactivable.
 */

interface DialogueLibreProps {
  personnageId: string;
  nom: string;
  dialogue: DialogueClassique;
  contexteMission?: string;
  onReponse?: (texte: string, profil: ProfilPersonnage) => void;
}

function libelleEtat(instantane: InstantaneLocal): string {
  switch (instantane.etat) {
    case 'repos':
      return 'Personnage prêt (modèle local Qwen3, téléchargé au premier usage puis en cache)';
    case 'chargement':
      return `Chargement du modèle local ${instantane.tentative?.libelle ?? ''} ${instantane.progression ?? 0} % (~${instantane.tentative?.tailleMo ?? ''} Mo, ensuite en cache)`;
    case 'pret':
      return 'Modèle local prêt';
    case 'generation':
      return 'Réflexion…';
    case 'repli':
      return 'Modèle local indisponible : réponses du cours et réponses automatiques';
  }
}

/** Préconnexions + cache persistant, une seule fois, dès l'intention d'écrire. */
let preparationFaite = false;
function preparerModeleLocal(): void {
  moteurLocalPartage.precharger();
  if (preparationFaite || typeof document === 'undefined') return;
  preparationFaite = true;
  for (const origine of ['https://cdn.jsdelivr.net', 'https://huggingface.co']) {
    const lien = document.createElement('link');
    lien.rel = 'preconnect';
    lien.href = origine;
    document.head.appendChild(lien);
  }
  // Demander au navigateur de ne pas évincer le modèle du cache.
  void navigator.storage?.persist?.().catch(() => undefined);
}

export function DialogueLibre({
  personnageId,
  nom,
  dialogue,
  contexteMission,
  onReponse,
}: DialogueLibreProps): JSX.Element {
  const [question, setQuestion] = useState('');
  const [memoire, setMemoire] = useState<EchangeMemoire[]>(() => memoireDuPersonnage(personnageId));
  const [etatLocal, setEtatLocal] = useState<InstantaneLocal>(moteurLocalPartage.etat);
  const [envoi, setEnvoi] = useState(false);
  const [partiel, setPartiel] = useState('');
  const [voixActive, setVoixActive] = useState(true);
  // Dernier rappel fourni : l effet de montage ne doit pas se relancer
  // (ni recharger le modele) parce que l appelant recree sa fonction.
  const onReponseRef = useRef(onReponse);
  onReponseRef.current = onReponse;
  const personnage = { id: personnageId, nom, dialogue };
  const profil = profilPour(personnage);

  useEffect(() => {
    const desabonnerLocal = moteurLocalPartage.abonner(setEtatLocal);
    return () => {
      desabonnerLocal();
      // Si l appelant possede la voix (lot C), c est lui qui fait taire
      // a la fermeture : annuler ici la synthese globale couperait sa
      // replique et reintroduirait une seconde autorite vocale.
      if (!onReponseRef.current) arreterVoix();
    };
  }, [personnageId]);

  const envoyer = async (texte: string): Promise<void> => {
    const propre = texte.trim();
    if (!propre || envoi) return;
    setEnvoi(true);
    setQuestion('');
    setPartiel('');
    try {
      const reponse = await repondrePersonnage(personnage, propre, {
        ...(contexteMission ? { contexteMission } : {}),
        onPartiel: (textePartiel) =>
          setPartiel(textePartiel.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim()),
      });
      setMemoire(reponse.memoire);
      if (onReponseRef.current) onReponseRef.current(reponse.texte, reponse.profil);
      else if (voixActive) parlerPersonnage(reponse.texte, reponse.profil);
    } finally {
      setEnvoi(false);
      setPartiel('');
    }
  };

  return (
    <div className="dialogue-libre">
      <p className="dialogue-libre__etat" role="status">
        <span
          className={`dialogue-libre__pastille dialogue-libre__pastille--${etatLocal.etat}`}
          aria-hidden="true"
        />
        {libelleEtat(etatLocal)}
        {etatLocal.etat === 'chargement' || etatLocal.etat === 'generation' ? (
          <button
            type="button"
            className="neo-btn neo-btn--sm neo-btn--ghost"
            onClick={() => moteurLocalPartage.annuler()}
          >
            Annuler
          </button>
        ) : null}
      </p>
      {envoi && partiel ? (
        <p className="dialogue__replique" role="status">
          {partiel}
        </p>
      ) : null}

      {memoire.length > 0 ? (
        <div className="dialogue-libre__historique">
          {memoire.map((echange) => (
            <div key={echange.ts} className="dialogue__echange">
              <p className="dialogue__question">{echange.question}</p>
              <p className="dialogue__replique">{echange.reponse}</p>
            </div>
          ))}
          <button
            type="button"
            className="neo-btn neo-btn--sm neo-btn--ghost"
            onClick={() => {
              effacerMemoirePersonnage(personnageId);
              setMemoire([]);
            }}
          >
            Effacer la mémoire de {profil.nom.split(' ')[0]}
          </button>
        </div>
      ) : null}

      <form
        className="dialogue-libre__formulaire"
        onSubmit={(evenement) => {
          evenement.preventDefault();
          void envoyer(question);
        }}
      >
        <label className="neo-visually-hidden" htmlFor={`dialogue-libre-${personnageId}`}>
          Votre question à {nom}
        </label>
        <input
          id={`dialogue-libre-${personnageId}`}
          className="neo-input dialogue-libre__champ"
          value={question}
          maxLength={500}
          placeholder={`Posez votre question à ${profil.nom.split(' ')[0]}…`}
          onFocus={preparerModeleLocal}
          onChange={(evenement) => {
            preparerModeleLocal();
            setQuestion(evenement.target.value);
          }}
        />
        <button
          type="submit"
          className="neo-btn neo-btn--sm neo-btn--primary"
          disabled={envoi || question.trim().length === 0}
        >
          {envoi ? '…' : 'Demander'}
        </button>
        {!onReponse ? (
          <button
            type="button"
            className="neo-btn neo-btn--sm neo-btn--ghost"
            aria-pressed={voixActive}
            onClick={() => {
              if (voixActive) arreterVoix();
              setVoixActive(!voixActive);
            }}
          >
            Voix {voixActive ? 'oui' : 'non'}
          </button>
        ) : null}
      </form>
      <p className="neo-dim dialogue-libre__note">
        Réponses du modèle local Qwen3 ou de la bibliothèque locale du cours, mémoire propre à{' '}
        {profil.nom.split(' ')[0]}. Les réponses automatiques ci-dessus restent disponibles pour
        répondre vite.
      </p>
    </div>
  );
}
