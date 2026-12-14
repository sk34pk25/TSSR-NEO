import { useEffect, useState } from 'react';
import { npcById, roleLibelle, type InteractiveSpec } from '@tssr/rendering';
import { PosteLinux } from './PosteLinux.tsx';
import { DialogueLibre } from './DialogueLibre.tsx';
import { useSession, useSimValue } from '../state/hooks.ts';


/**
 * Conversation avec une personne du campus.
 *
 * Le dialogue enseigne le diagnostic humain : depuis quand, qu est-ce qui a
 * change, quel message exact. Aucune reponse ne donne la cause ; elles donnent
 * des symptomes, que le joueur doit relier lui-meme. NOVA n a pas a remplacer
 * cette etape : demander a un utilisateur ce qu il constate fait partie du
 * metier.
 */
function Dialogue({
  npcId,
  onReponseLibre,
}: {
  npcId: string;
  /** Voix du campus (lot C) : reponse libre prononcee par le moteur partage. */
  onReponseLibre?: (npcId: string, texte: string) => void;
}): JSX.Element {
  const npc = npcById(npcId);
  const [posees, setPosees] = useState<readonly number[]>([]);

  if (!npc) {
    return <p className="neo-muted">Cette personne n est pas disponible.</p>;
  }

  return (
    <div className="dialogue">
      <p className="dialogue__role">{roleLibelle(npc.role)}</p>
      <p className="dialogue__replique">{npc.dialogue.ouverture}</p>

      {posees.map((index) => {
        const echange = npc.dialogue.questions[index];
        if (!echange) return null;
        return (
          <div key={index} className="dialogue__echange">
            <p className="dialogue__question">{echange.question}</p>
            <p className="dialogue__replique">{echange.reponse}</p>
          </div>
        );
      })}

      <div className="dialogue__choix">
        {npc.dialogue.questions.map((echange, index) =>
          posees.includes(index) ? null : (
            <button
              key={echange.question}
              type="button"
              className="neo-btn neo-btn--sm"
              onClick={() => setPosees([...posees, index])}
            >
              {echange.question}
            </button>
          ),
        )}
        {posees.length === npc.dialogue.questions.length ? (
          <span className="neo-dim">Vous avez fait le tour de ce qu il ou elle peut vous dire.</span>
        ) : null}
      </div>

      {/* Lot D : discussion libre (modèle local partagé, âme et mémoire
          propres à ce personnage). Point d'intégration minimal : le
          dialogue classique ci-dessus reste inchangé et sert de repli
          en tout dernier recours. */}
      <DialogueLibre
        personnageId={npc.id}
        nom={npc.nom}
        dialogue={npc.dialogue}
        {...(onReponseLibre
          ? { onReponse: (texte: string) => onReponseLibre(npc.id, texte) }
          : {})}
      />
    </div>
  );
}

interface CampusInteractionProps {
  interaction: InteractiveSpec;
  onFermer: () => void;
  /**
   * Reponse du dialogue libre a prononcer. Fourni par Campus3D, qui
   * possede le moteur voix du lot C : reglages son globaux, bouton
   * couper les voix et une seule parole a la fois gouvernent alors
   * aussi les reponses libres, sans double voix.
   */
  onReponseLibre?: (npcId: string, texte: string) => void;
}

/**
 * Outil ouvert sur place, dans le campus.
 *
 * Franchir une porte basculait systematiquement vers un ecran classique : le
 * campus n etait donc jamais un lieu de travail, seulement un vestibule. Ce
 * panneau ouvre le vrai outil par-dessus la vue, et se referme sans avoir
 * quitte les lieux.
 *
 * Rien n est simule deux fois : un poste ouvre le vrai mini Linux de la
 * personne, relie au reseau simule par le pont campus ; une baie montre
 * l etat reel des equipements.
 */
export function CampusInteraction({ interaction, onFermer, onReponseLibre }: CampusInteractionProps): JSX.Element {
  const session = useSession();
  const [version, setVersion] = useState(0);
  const world = session.world;

  /*
   * Le monde simule est mute en place : son identite ne change jamais, donc la
   * memorisation standard ne peut pas savoir qu il faut recalculer. Le numero
   * de version joue ce role, comme partout ailleurs dans l application.
   */

  const equipements = useSimValue(version, () =>
    (world?.state.network.nodes ?? []).filter(
      (node) => node.kind === 'switch' || node.kind === 'router' || node.kind === 'firewall',
    ),
  );

  /*
   * Un poste ouvert dans le campus doit etre relie a l infrastructure :
   * sans monde charge, on demarre le laboratoire libre, qui porte la panne
   * de Camille et le reseau de tout le campus.
   */
  useEffect(() => {
    if (interaction.kind === 'workstation' && session.world === undefined) {
      session.startFreeLab();
      setVersion((v) => v + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interaction.kind]);

  return (
    <div
      className={interaction.kind === 'workstation' ? 'interaction interaction--poste' : 'interaction'}
      role="dialog"
      aria-label={interaction.label}
    >
      <div className="interaction__entete">
        <div>
          <strong>{interaction.label}</strong>
          {interaction.description === undefined ? null : (
            <span className="neo-muted"> — {interaction.description}</span>
          )}
        </div>
        <button type="button" className="neo-btn neo-btn--sm neo-btn--ghost" onClick={onFermer}>
          {interaction.kind === 'workstation' ? 'Fermer le poste' : 'Fermer (Echap)'}
        </button>
      </div>

      <div className="interaction__corps">
        {interaction.kind === 'npc' ? (
          <Dialogue npcId={interaction.targetId} {...(onReponseLibre ? { onReponseLibre } : {})} />
        ) : interaction.kind === 'workstation' ? (
          <PosteLinux posteIdInitial={interaction.targetId} onFermer={onFermer} />
        ) : (
          <div className="neo-scroll">
            {equipements.length === 0 ? (
              <p className="neo-muted">Cette baie ne contient aucun equipement actif.</p>
            ) : (
              <table className="neo-table">
                <caption className="neo-visually-hidden">
                  Equipements montes dans la baie, avec l etat reel de leurs interfaces
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Equipement</th>
                    <th scope="col">Type</th>
                    <th scope="col">Interfaces activees</th>
                  </tr>
                </thead>
                <tbody>
                  {equipements.map((equipement) => {
                    const actives = equipement.interfaces.filter((face) => face.enabled).length;
                    return (
                      <tr key={equipement.id}>
                        <th scope="row">{equipement.hostname}</th>
                        <td>{equipement.kind}</td>
                        <td>
                          {actives} sur {equipement.interfaces.length}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <p className="neo-dim" style={{ fontSize: 'var(--neo-fs-sm)' }}>
              Ces valeurs sont lues sur l etat simule au moment de l ouverture. Le brassage physique
              et les temoins lumineux se manipulent dans la vue materielle d une intervention.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
