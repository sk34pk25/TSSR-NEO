import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Logo } from './Logo.tsx';
import { applyUpdate, onUpdateAvailable } from '../state/pwa.ts';
import {
  navigate,
  useHotkey,
  useRoute,
  useSession,
  useSessionRevision,
  useSimValue,
  type RouteName,
} from '../state/hooks.ts';

/*
 * Quatre concepts, et seulement quatre.
 *
 * La barre exposait six entrees dont quatre designaient un etat interne du
 * produit plutot qu un lieu : « Mission » n avait de contenu qu une fois une
 * mission lancee, « Revision » qu une fois une competence travaillee. Deux
 * destinations sur six etaient donc des impasses au premier clic. Ne restent
 * ici que des endroits ou l on peut toujours aller.
 */
/*
 * Trois entrees, et seulement trois.
 *
 * La version precedente en comptait quatre et laissait quatorze autres
 * destinations hors de la barre, dont sept atteignables uniquement par le
 * centre de commande. L utilisateur devait connaitre onze etiquettes de
 * produit pour se reperer. Il n a besoin que de trois questions : que dois-je
 * faire maintenant, qu est-ce que j apprends, et ou est-ce que je travaille.
 */
const NAV: { name: RouteName; label: string; hint: string }[] = [
  { name: 'accueil', label: 'Accueil', hint: 'ce qu’il y a à faire maintenant' },
  { name: 'parcours', label: 'Parcours', hint: 'ce que vous apprenez, et où vous en êtes' },
  { name: 'campus', label: 'NEO Systems', hint: 'les locaux, les équipements, les gens' },
];

export interface CommandEntry {
  id: string;
  label: string;
  hint: string;
  run: () => void;
}

/** Centre de commande global, ouvert par Ctrl+K. */
function CommandCenter({
  entries,
  rechercherFiches,
  onClose,
}: {
  entries: CommandEntry[];
  /** Recherche tolerante aux fautes dans les fiches (B5). */
  rechercherFiches: (query: string) => CommandEntry[];
  onClose: () => void;
}): JSX.Element {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const boiteRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const normalized = query.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    if (normalized === '') return entries;
    const directes = entries.filter((entry) =>
      `${entry.label} ${entry.hint}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .includes(normalized),
    );
    const fiches = rechercherFiches(query).filter(
      (fiche) => !directes.some((entry) => entry.id === fiche.id),
    );
    return [...fiches, ...directes];
  }, [entries, query, rechercherFiches]);

  useEffect(() => setActive(0), [query]);

  /*
   * Dialogue modal : Echap ferme partout, Tab reste dans la boite, et le
   * focus revient a l element qui l a ouvert (modele de l onboarding).
   */
  useEffect(() => {
    const precedent = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusables = boiteRef.current?.querySelectorAll<HTMLElement>(
        'input, button:not([disabled])',
      );
      if (!focusables || focusables.length === 0) return;
      const premier = focusables[0] as HTMLElement;
      const dernier = focusables[focusables.length - 1] as HTMLElement;
      if (event.shiftKey && document.activeElement === premier) {
        event.preventDefault();
        dernier.focus();
      } else if (!event.shiftKey && document.activeElement === dernier) {
        event.preventDefault();
        premier.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      precedent?.focus?.();
    };
  }, [onClose]);

  return (
    <div
      className="command-center"
      role="dialog"
      aria-modal="true"
      aria-label="Centre de commande"
      onClick={onClose}
    >
      <div
        className="command-center__box"
        ref={boiteRef}
        onClick={(event) => event.stopPropagation()}
      >
        <input
          className="command-center__input"
          autoFocus
          value={query}
          placeholder="Rechercher une action, un cours, une fiche, un écran…"
          aria-label="Rechercher une action"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose();
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive((index) => Math.min(filtered.length - 1, index + 1));
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((index) => Math.max(0, index - 1));
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              const entry = filtered[active];
              if (entry) {
                entry.run();
                onClose();
              }
            }
          }}
        />
        <ul className="command-center__list">
          {filtered.length === 0 ? (
            <li className="command-center__item neo-muted">Aucun résultat</li>
          ) : (
            filtered.map((entry, index) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="command-center__item"
                  data-active={index === active}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => {
                    entry.run();
                    onClose();
                  }}
                >
                  <span>{entry.label}</span>
                  <span className="command-center__hint">{entry.hint}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}

const CONTENU_CLASSE: Record<'page' | 'large' | 'lieu', string> = {
  page: 'shell__content',
  large: 'shell__content shell__content--wide',
  lieu: 'shell__content shell__content--place',
};

interface AppShellProps {
  children: ReactNode;
  /**
   * `page` : un document lisible, largeur mesuree.
   * `large` : un plan de travail dense, toute la largeur.
   * `lieu` : un environnement, toute la surface, sans defilement de page.
   */
  variant?: 'page' | 'large' | 'lieu';
}

/**
 * Coquille applicative.
 * Elle repond en permanence a : ou suis-je, que dois-je faire, pourquoi.
 */
export function AppShell({ children, variant = 'page' }: AppShellProps): JSX.Element {
  const session = useSession();
  const route = useRoute();
  const [commandOpen, setCommandOpen] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => onUpdateAvailable(setUpdateReady), []);

  /*
   * Retour sonore des commandes.
   *
   * Ecouter une fois a la racine plutot que d ajouter un appel a chaque bouton :
   * la regle reste vraie pour les boutons qui n existent pas encore, et aucun
   * composant n a besoin de connaitre l audio.
   */
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      const cible = event.target as HTMLElement | null;
      const bouton = cible?.closest('button, a[href], [role="tab"]');
      if (!bouton) return;
      session.jouer(bouton.getAttribute('data-son') === 'validation' ? 'validation' : 'clic');
    };
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, [session]);

  const openCommand = useCallback(() => setCommandOpen(true), []);
  useHotkey({ key: 'k', ctrlOrMeta: true }, openCommand);

  const revision = useSessionRevision();
  /* Le libelle suit l etat reel du deroulement, jamais un drapeau d interface. */
  const missionEnCours = useSimValue(revision, () => {
    const runner = session.runner;
    const statut = runner?.state.status;
    if (!runner || (statut !== 'active' && statut !== 'briefing')) return undefined;
    const titre = runner.summary().title;
    return typeof titre === 'string' ? titre : 'Mission en cours';
  });
  const entries: CommandEntry[] = useSimValue(revision, () => {
    const items: CommandEntry[] = NAV.map((item) => ({
      id: `nav-${item.name}`,
      label: `Aller a ${item.label}`,
      hint: 'navigation',
      run: () => navigate(item.name),
    }));
    /*
     * Ce qui a quitte la barre reste atteignable en une frappe : reduire la
     * navigation visible ne doit jamais reduire ce qu on peut atteindre.
     */
    items.push(
      {
        id: 'nav-reviser',
        label: 'Session de révision',
        hint: 'apprendre',
        run: () => navigate('revision'),
      },
      {
        id: 'nav-labo',
        label: 'Laboratoire libre',
        hint: 'pratiquer',
        run: () => navigate('laboratoire'),
      },
      {
        id: 'nav-reglages',
        label: 'Ouvrir les réglages',
        hint: 'navigation',
        run: () => navigate('reglages'),
      },
      {
        id: 'nav-diag',
        label: 'Ouvrir NEO Diagnostics',
        hint: 'navigation',
        run: () => navigate('diagnostics'),
      },
      {
        id: 'nav-formateur',
        label: 'Cockpit formateur',
        hint: 'navigation',
        run: () => navigate('formateur'),
      },
      {
        id: 'nav-supervision',
        label: 'Supervision',
        hint: 'navigation',
        run: () => navigate('supervision'),
      },
      { id: 'nav-tickets', label: 'Tickets', hint: 'navigation', run: () => navigate('tickets') },
      {
        id: 'nav-postes',
        label: 'Postes du campus (Linux réel)',
        hint: 'pratiquer',
        run: () => navigate('postes'),
      },
    );
    for (const cours of session.courses) {
      const titre = typeof cours.title === 'string' ? cours.title : cours.id;
      items.push({
        id: `cours-${cours.id}`,
        label: `Cours : ${titre}`,
        hint: 'parcours',
        run: () => navigate('parcours'),
      });
    }
    for (const fiche of session.library.all()) {
      const titre = typeof fiche.title === 'string' ? fiche.title : fiche.id;
      items.push({
        id: `fiche-${fiche.id}`,
        label: `Fiche : ${titre}`,
        hint: 'fiche de référence',
        run: () => navigate('parcours', fiche.id),
      });
    }
    items.push({
      id: 'nav-a-propos',
      label: 'À propos',
      hint: 'navigation',
      run: () => navigate('a-propos'),
    });
    for (const mission of session.missions) {
      const title = typeof mission.title === 'string' ? mission.title : mission.id;
      items.push({
        id: `mission-${mission.id}`,
        label: `Démarrer : ${title}`,
        hint: 'mission',
        run: () => {
          /*
           * Demarrer ecrase la tentative en cours : jamais sans confirmation
           * explicite (audit 2026-12-13, point 3).
           */
          if (
            session.tentativeEnCours() &&
            !window.confirm(
              'Une mission est en cours. La démarrer à nouveau abandonnera la tentative actuelle. Continuer ?',
            )
          ) {
            return;
          }
          session.startMission(mission.id);
          navigate('mission');
        },
      });
    }
    if (session.world) {
      items.push({
        id: 'snapshot',
        label: 'Prendre un instantané de la situation',
        hint: 'session',
        run: () =>
          void session.takeSnapshot(`Instantané ${new Date().toLocaleTimeString('fr-FR')}`),
      });
    }
    return items;
  });

  return (
    <div className="shell">
      {/*
       * Bouton, pas lien #contenu : le fragment sert au routage, l ecraser
       * renvoyait a l accueil depuis tout autre ecran.
       */}
      <button
        type="button"
        className="neo-skip-link"
        onClick={() => document.getElementById('contenu')?.focus()}
      >
        Aller au contenu
      </button>
      <header className="shell__top">
        <a
          href="#/accueil"
          aria-label="TSSR NEO, accueil"
          style={{ textDecoration: 'none', color: 'inherit' }}
        >
          <Logo size={30} />
        </a>
        <nav className="shell__nav neo-grow" aria-label="Navigation principale">
          {NAV.map((item) => (
            <a
              key={item.name}
              href={`#/${item.name}`}
              aria-current={route.name === item.name ? 'page' : undefined}
              title={item.hint}
            >
              {item.label}
            </a>
          ))}
          {/*
           * Une mission n est pas un lieu : elle n apparait que lorsqu elle
           * existe reellement, plutot que d occuper en permanence une place
           * dans la barre pour y annoncer qu il n y a rien.
           */}
          {missionEnCours !== undefined ? (
            <a
              className="shell__nav-live"
              href="#/mission"
              aria-current={route.name === 'mission' ? 'page' : undefined}
            >
              <span className="shell__nav-dot" aria-hidden="true" />
              {missionEnCours}
            </a>
          ) : null}
        </nav>
        <button type="button" className="neo-btn neo-btn--ghost neo-btn--sm" onClick={openCommand}>
          Rechercher
          <kbd className="neo-dim" style={{ fontSize: 'var(--neo-fs-xs)' }}>
            Ctrl+K
          </kbd>
        </button>
        <a href="#/reglages" className="neo-btn neo-btn--ghost neo-btn--sm">
          Réglages
        </a>
      </header>
      {updateReady ? (
        <div className="update-bar" role="status">
          <span>Une nouvelle version de TSSR NEO est prête.</span>
          <button
            type="button"
            className="neo-btn neo-btn--sm neo-btn--primary"
            onClick={applyUpdate}
          >
            Recharger maintenant
          </button>
          <button
            type="button"
            className="neo-btn neo-btn--sm neo-btn--ghost"
            onClick={() => setUpdateReady(false)}
          >
            Plus tard
          </button>
        </div>
      ) : null}
      <main
        id="contenu"
        tabIndex={-1}
        className={
          variant === 'lieu' ? 'shell__main shell__main--place' : 'shell__main neo-scroll'
        }
      >
        <div className={CONTENU_CLASSE[variant]}>{children}</div>
      </main>
      {commandOpen ? (
        <CommandCenter
          entries={entries}
          rechercherFiches={(query) =>
            session.library.search(query, { limit: 5 }).map((resultat) => ({
              id: `fiche-${resultat.entry.id}`,
              label: `Fiche : ${resultat.title}`,
              hint: 'fiche de référence',
              run: () => navigate('parcours', resultat.entry.id),
            }))
          }
          onClose={() => setCommandOpen(false)}
        />
      ) : null}
    </div>
  );
}
