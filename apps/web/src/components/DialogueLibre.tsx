import { useEffect, useRef, useState } from 'react';
import type { DialogueClassique } from '../llm/cadrage.ts';
import type { EchangeMemoire } from '../llm/memoire.ts';
import { moteurPartage, type InstantaneMoteur } from '../llm/moteur.ts';
import { MicroPersonnage, TAILLE_WHISPER_MO, type EtatMicro } from '../llm/reconnaissance.ts';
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
 * composant sous le dialogue classique. Le petit modèle local
 * (Qwen 0,5B, dans un worker isolé) ne commence à se télécharger qu'à
 * la première question libre envoyée (ou au micro) : ouvrir un
 * dialogue, cliquer dans le champ ou taper ne charge rien, et le
 * campus reste fluide pendant le chargement, annulable à tout moment.
 * Le dialogue classique ne sert de réponse libre qu'en tout dernier
 * recours, après échec réel ou annulation.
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

function libelleEtat(instantane: InstantaneMoteur): string {
  switch (instantane.etat) {
    case 'repos':
      return 'Modèle local léger : se chargera à votre première question envoyée';
    case 'chargement': {
      const tentative = instantane.tentative;
      const progression =
        instantane.progression !== undefined && instantane.progression > 0
          ? ` ${instantane.progression} %`
          : '';
      return `Modèle local : chargement ${tentative?.libelle ?? ''}${progression} (premier usage ~${tentative?.tailleMo ?? ''} Mo, ensuite en cache)`;
    }
    case 'pret':
      return `Modèle local prêt : ${instantane.tentative?.libelle ?? ''}`;
    case 'generation':
      return 'Réflexion…';
    case 'repli':
      return 'Modèle local indisponible : réponses classiques';
  }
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
  const [etat, setEtat] = useState<InstantaneMoteur>(moteurPartage.etat);
  const [envoi, setEnvoi] = useState(false);
  const [voixActive, setVoixActive] = useState(true);
  const [etatMicro, setEtatMicro] = useState<EtatMicro>('repos');
  const [detailMicro, setDetailMicro] = useState<string | undefined>(undefined);
  const microRef = useRef<MicroPersonnage | undefined>(undefined);
  // Dernier rappel fourni : l effet de montage ne doit pas se relancer
  // (ni recharger le modele) parce que l appelant recree sa fonction.
  const onReponseRef = useRef(onReponse);
  onReponseRef.current = onReponse;
  const personnage = { id: personnageId, nom, dialogue };
  const profil = profilPour(personnage);

  // Chargement paresseux : seulement à la première question envoyée
  // ou au micro, jamais à l'ouverture, au focus ou à la saisie.
  const chargementLanceRef = useRef(false);
  const demarrerChargement = (): void => {
    if (chargementLanceRef.current) return;
    chargementLanceRef.current = true;
    void moteurPartage.precharger();
  };
  useEffect(() => {
    const desabonner = moteurPartage.abonner(setEtat);
    return () => {
      desabonner();
      microRef.current?.abandonner();
      // Si l appelant possede la voix (lot C), c est lui qui fait taire
      // a la fermeture : annuler ici la synthese globale couperait sa
      // replique et reintroduirait une seconde autorite vocale.
      if (!onReponseRef.current) arreterVoix();
    };
  }, [personnageId]);

  const envoyer = async (texte: string): Promise<void> => {
    const propre = texte.trim();
    if (!propre || envoi) return;
    demarrerChargement();
    setEnvoi(true);
    setQuestion('');
    try {
      const reponse = await repondrePersonnage(personnage, propre, {
        ...(contexteMission ? { contexteMission } : {}),
      });
      setMemoire(reponse.memoire);
      if (onReponseRef.current) onReponseRef.current(reponse.texte, reponse.profil);
      else if (voixActive) parlerPersonnage(reponse.texte, reponse.profil);
    } finally {
      setEnvoi(false);
    }
  };

  const basculerMicro = (): void => {
    demarrerChargement();
    microRef.current ??= new MicroPersonnage();
    void microRef.current.basculer({
      onEtat: (nouvelEtat, detail) => {
        setEtatMicro(nouvelEtat);
        setDetailMicro(detail);
      },
      onTranscription: (texte) => {
        setQuestion(texte);
        void envoyer(texte);
      },
    });
  };

  const microOccupe = etatMicro === 'demande-permission' || etatMicro === 'transcription';

  return (
    <div className="dialogue-libre">
      <p className="dialogue-libre__etat" role="status">
        <span
          className={`dialogue-libre__pastille dialogue-libre__pastille--${etat.etat}`}
          aria-hidden="true"
        />
        {libelleEtat(etat)}
        {etat.etat === 'chargement' || etat.etat === 'generation' ? (
          <button
            type="button"
            className="neo-btn neo-btn--sm neo-btn--ghost"
            onClick={() => moteurPartage.annuler()}
          >
            Annuler le modèle
          </button>
        ) : null}
      </p>
      {etat.etat === 'chargement' ? (
        <progress
          className="dialogue-libre__progression"
          max={100}
          value={etat.progression ?? 0}
          aria-label="Progression du chargement du modèle local"
        />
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
          onChange={(evenement) => setQuestion(evenement.target.value)}
        />
        <button
          type="button"
          className="neo-btn neo-btn--sm"
          aria-pressed={etatMicro === 'enregistrement'}
          disabled={microOccupe || envoi}
          onClick={basculerMicro}
          title={`Parler au micro : Whisper local (~${TAILLE_WHISPER_MO} Mo au premier usage, en cache ensuite), permission demandée au clic`}
        >
          {etatMicro === 'enregistrement'
            ? 'Arrêter le micro'
            : etatMicro === 'transcription'
              ? 'Transcription…'
              : etatMicro === 'ecoute-navigateur'
                ? 'Écoute…'
                : 'Micro'}
        </button>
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
      {detailMicro ? (
        <p className="neo-dim dialogue-libre__note" role="status">
          {detailMicro}
        </p>
      ) : (
        <p className="neo-dim dialogue-libre__note">
          Réponses générées sur votre machine, mémoire propre à {profil.nom.split(' ')[0]}. Micro :
          Whisper local, permission seulement au clic.
        </p>
      )}
    </div>
  );
}
