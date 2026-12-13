import { useCallback, useEffect, useState } from 'react';
import {
  ACTIONS,
  bindingsDe,
  conflit,
  dispositionDe,
  nomDeTouche,
  PRESETS,
  toucheAcceptable,
  type ActionCampus,
  type Bindings,
  type Disposition,
} from '../state/controls.ts';
import { Drawer } from '../ui/index.tsx';
import { useSession } from '../state/hooks.ts';

const FAMILLES: { cle: 'deplacement' | 'regard' | 'action'; titre: string }[] = [
  { cle: 'deplacement', titre: 'Se déplacer' },
  { cle: 'regard', titre: 'Regarder' },
  { cle: 'action', titre: 'Agir' },
];

/**
 * Panneau des commandes.
 *
 * Les touches n etaient expliquees nulle part et ne pouvaient pas etre
 * changees ; la seule aide affichee decrivait meme des commandes qui
 * n existaient pas. Ce panneau s ouvre depuis le campus, sans passer par les
 * reglages, parce que c est la qu on se pose la question.
 */
export function PanneauCommandes({ onFermer }: { onFermer: () => void }): JSX.Element {
  const session = useSession();
  const bindings = bindingsDe(session.progress.preferences);
  const disposition = dispositionDe(session.progress.preferences);
  const [enEcoute, setEnEcoute] = useState<ActionCampus | undefined>(undefined);
  const [message, setMessage] = useState<string | undefined>(undefined);

  const enregistrer = useCallback(
    (suivantes: Bindings, nouvelleDisposition?: Disposition): void => {
      void session.updatePreferences({
        keybindings: {
          ...suivantes,
          __disposition: nouvelleDisposition ?? disposition,
        } as Record<string, string>,
      });
    },
    [session, disposition],
  );

  useEffect(() => {
    if (enEcoute === undefined) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === 'Escape') {
        setEnEcoute(undefined);
        setMessage(undefined);
        return;
      }
      if (!toucheAcceptable(event.code)) {
        setMessage(`${nomDeTouche(event.code, disposition)} est réservée au navigateur.`);
        return;
      }
      const occupee = conflit(bindings, event.code, enEcoute);
      if (occupee !== undefined) {
        const libelle = ACTIONS.find((a) => a.action === occupee)?.libelle ?? occupee;
        setMessage(`${nomDeTouche(event.code, disposition)} est déjà utilisée pour « ${libelle} ».`);
        return;
      }
      enregistrer({ ...bindings, [enEcoute]: event.code });
      setEnEcoute(undefined);
      setMessage(undefined);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [enEcoute, bindings, enregistrer, disposition]);

  return (
    <Drawer titre="Commandes" onFermer={onFermer}>
      <p className="neo-muted" style={{ marginTop: 0 }}>
        Cliquez une touche pour la remplacer, puis appuyez sur la nouvelle. Échap annule. Les
        noms affichés sont ceux gravés sur un clavier {disposition.toUpperCase()}.
      </p>

      <div className="commandes__presets">
        <button
          type="button"
          className="neo-btn neo-btn--sm"
          onClick={() => enregistrer(PRESETS.azerty, 'azerty')}
        >
          Disposition AZERTY (ZQSD)
        </button>
        <button
          type="button"
          className="neo-btn neo-btn--sm"
          onClick={() => enregistrer(PRESETS.qwerty, 'qwerty')}
        >
          Disposition QWERTY (WASD)
        </button>
        <button
          type="button"
          className="neo-btn neo-btn--sm neo-btn--ghost"
          onClick={() => enregistrer(PRESETS.azerty, 'azerty')}
        >
          Réinitialiser les commandes
        </button>
      </div>

      {message === undefined ? null : (
        <p className="commandes__conflit" role="alert">
          {message}
        </p>
      )}

      {FAMILLES.map((famille) => (
        <section key={famille.cle} className="commandes__famille">
          <h3>{famille.titre}</h3>
          <ul className="commandes__liste">
            {ACTIONS.filter((action) => action.famille === famille.cle).map((action) => (
              <li key={action.action}>
                <span>{action.libelle}</span>
                <button
                  type="button"
                  className={
                    enEcoute === action.action
                      ? 'commandes__touche commandes__touche--ecoute'
                      : 'commandes__touche'
                  }
                  onClick={() => {
                    setEnEcoute(action.action);
                    setMessage(undefined);
                  }}
                  aria-label={`Changer la touche de ${action.libelle}`}
                >
                  {enEcoute === action.action
                    ? 'Appuyez sur une touche'
                    : nomDeTouche(bindings[action.action], disposition)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <p className="neo-dim" style={{ fontSize: 'var(--neo-fs-sm)' }}>
        La souris fait tourner la vue lorsqu’on maintient le bouton enfoncé. Échap ferme un outil
        ouvert. Manette Xbox ou PlayStation : stick gauche pour se déplacer, stick droit pour la
        caméra, Croix/A pour utiliser, Rond/B pour revenir, Triangle/Y pour le plan, Carré/X pour
        cette aide, RT pour courir, LB pour sauter, LT pour s’accroupir.
      </p>
    </Drawer>
  );
}
