import { useEffect, useState } from 'react';
import { MissionView } from './MissionView.tsx';
import { navigate, useSession } from '../state/hooks.ts';

/**
 * NEO Lab Builder.
 * Meme moteur que les missions, sans objectif impose : instantanes,
 * injection de panne controlee et remise a zero deterministe.
 */
export function LabView(): JSX.Element {
  const session = useSession();
  const [seed, setSeed] = useState(1);
  const [message, setMessage] = useState<string | undefined>(undefined);

  const missionEnCours = session.tentativeEnCours();

  useEffect(() => {
    if (!session.world && !missionEnCours) session.startFreeLab(undefined, seed);
  }, [session, seed, missionEnCours]);

  const world = session.world;

  /*
   * Le laboratoire ne doit ni afficher la mission en cours, ni l ecraser :
   * tant qu une tentative vit, on propose de la reprendre ou de l abandonner
   * explicitement (audit 2026-12-13, point 3).
   */
  if (missionEnCours) {
    return (
      <div className="neo-card">
        <h1 style={{ fontSize: 'var(--neo-fs-lg)' }}>Une mission est en cours</h1>
        <p className="neo-muted">
          Le laboratoire libre utilise la même infrastructure que votre intervention. L’ouvrir
          maintenant abandonnerait la tentative en cours : rien n’est écrasé sans votre accord.
        </p>
        <div className="neo-row">
          <button
            type="button"
            className="neo-btn neo-btn--primary"
            onClick={() => navigate('mission')}
          >
            Reprendre la mission
          </button>
          <button
            type="button"
            className="neo-btn neo-btn--danger"
            onClick={() => {
              if (
                window.confirm(
                  'Abandonner la mission en cours et ouvrir le laboratoire libre ? La tentative actuelle sera perdue.',
                )
              ) {
                session.startFreeLab(undefined, seed);
              }
            }}
          >
            Abandonner et ouvrir le laboratoire
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="neo-stack">
      <div className="neo-card">
        <div className="neo-row" style={{ justifyContent: 'space-between' }}>
          <div>
            <h1 style={{ marginBottom: 4 }}>Laboratoire libre</h1>
            <p className="neo-muted" style={{ margin: 0, fontSize: 'var(--neo-fs-sm)' }}>
              Manipulez sans contrainte. La même graine reproduit toujours exactement le même
              laboratoire.
            </p>
          </div>
          <div className="neo-row">
            <label className="neo-visually-hidden" htmlFor="lab-seed">
              Graine du laboratoire
            </label>
            <input
              id="lab-seed"
              className="neo-input"
              style={{ width: 110 }}
              type="number"
              min={0}
              value={seed}
              onChange={(event) => setSeed(Number(event.target.value))}
            />
            <button
              type="button"
              className="neo-btn neo-btn--sm"
              onClick={() => {
                session.startFreeLab(undefined, seed);
                setMessage(`Laboratoire régénéré avec la graine ${seed}.`);
              }}
            >
              Régénérer
            </button>
            <button
              type="button"
              className="neo-btn neo-btn--ghost neo-btn--sm"
              onClick={() =>
                void session.takeSnapshot(`Lab ${new Date().toLocaleTimeString('fr-FR')}`)
              }
            >
              Enregistrer un instantané
            </button>
          </div>
        </div>

        {world ? (
          <div className="neo-row" style={{ marginTop: 'var(--neo-space-3)' }}>
            <button
              type="button"
              className="neo-btn neo-btn--sm neo-btn--danger"
              onClick={() => {
                const link = world.state.network.links[0];
                if (!link) return;
                world.network.setLinkConnected(link.id, !link.connected);
                setMessage(
                  `Panne injectée : le lien ${link.id} est maintenant ${link.connected ? 'raccordé' : 'coupé'}.`,
                );
                session.tick();
              }}
            >
              Injecter une coupure de lien
            </button>
            <button
              type="button"
              className="neo-btn neo-btn--sm neo-btn--danger"
              onClick={() => {
                const node = world.state.network.nodes.find((n) => n.services.length > 0);
                const service = node?.services[0];
                if (!node || !service) return;
                world.network.setServiceStatus(
                  node.id,
                  service.id,
                  service.status === 'running' ? 'stopped' : 'running',
                );
                setMessage(`Service ${service.name} de ${node.hostname} basculé.`);
                session.tick();
              }}
            >
              Basculer un service
            </button>
          </div>
        ) : null}

        {message !== undefined ? (
          <p className="neo-tag neo-tag--accent" style={{ marginTop: 'var(--neo-space-3)' }}>
            {message}
          </p>
        ) : null}
      </div>

      {session.snapshots.length > 0 ? (
        <div className="neo-card">
          <h2 style={{ fontSize: 'var(--neo-fs-lg)' }}>Instantanés</h2>
          <table className="neo-table">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Type</th>
                <th>Date</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {session.snapshots.map((snapshot) => (
                <tr key={snapshot.id}>
                  <td>{snapshot.name}</td>
                  <td className="neo-muted">{snapshot.kind}</td>
                  <td className="neo-muted">
                    {new Date(snapshot.createdAt).toLocaleString('fr-FR')}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="neo-btn neo-btn--sm"
                      onClick={() => {
                        void session.restoreSnapshot(snapshot.id).then((ok) => {
                          setMessage(
                            ok
                              ? `État restauré depuis « ${snapshot.name} ».`
                              : 'Instantané illisible.',
                          );
                        });
                      }}
                    >
                      Restaurer
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <MissionView />
    </div>
  );
}
