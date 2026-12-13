import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { SwitchConsole } from '@tssr/sim-network';
import { scoreLabel } from '@tssr/evaluation';
import { NetworkXray } from '../components/NetworkXray.tsx';
import {
  MonitoringPanel,
  NovaPanel,
  ObjectivesPanel,
  TicketsPanel,
} from '../components/MissionPanels.tsx';
import {
  TerminalPanel,
  switchConsoleAdapter,
  terminalAdapter,
} from '../components/TerminalPanel.tsx';
import { navigate, useSession, useSimValue } from '../state/hooks.ts';
import {
  descriptionBadge,
  libelleBadge,
  libelleCompetence,
  libelleDifficulte,
  libelleDimension,
} from '../state/labels.ts';

// La vue materielle embarque le moteur 3D : elle est chargee a la demande.
const Hardware3D = lazy(() =>
  import('../components/Hardware3D.tsx').then((module) => ({ default: module.Hardware3D })),
);

type CenterTab = 'terminal' | 'console' | 'materiel';
type SideTab = 'nova' | 'tickets' | 'supervision';

/** Ecran de mission : simulation, diagnostic et suivi au meme endroit. */
export function MissionView(): JSX.Element {
  const session = useSession();
  const [version, setVersion] = useState(0);
  const [centerTab, setCenterTab] = useState<CenterTab>('terminal');
  const [sideTab, setSideTab] = useState<SideTab>('nova');
  const [machineChoice, setMachineChoice] = useState<string>('');
  const [switchChoice, setSwitchChoice] = useState<string>('');
  const [debrief, setDebrief] = useState<ReturnType<typeof scoreLabel> | undefined>(undefined);
  const [recompense, setRecompense] = useState<
    Awaited<ReturnType<typeof session.completeMission>> | undefined
  >(undefined);

  const world = session.world;
  const runner = session.runner;

  const machines = useSimValue(version, () => world?.state.systems ?? []);
  const switches = useSimValue(
    version,
    () =>
      world?.state.network.nodes.filter((n) => n.kind === 'switch' || n.kind === 'router') ?? [],
  );

  /*
   * La cible courante est **derivee** : tant que rien n est choisi, c est le
   * premier element disponible. Synchroniser cela par un effet provoquerait un
   * rendu en cascade et un ecran vide au premier passage.
   */
  const machineId = machineChoice !== '' ? machineChoice : (machines[0]?.id ?? '');
  const switchId = switchChoice !== '' ? switchChoice : (switches[0]?.id ?? '');

  const terminal = useMemo(() => {
    if (!world || machineId === '') return undefined;
    const created = world.terminal(machineId);
    return created ? terminalAdapter(created) : undefined;
  }, [world, machineId]);

  const switchConsole = useMemo(() => {
    if (!world || switchId === '') return undefined;
    return switchConsoleAdapter(new SwitchConsole(world.network, switchId, { bus: world.bus }));
  }, [world, switchId]);

  function refresh(): void {
    session.tick();
    setVersion((v) => v + 1);
  }

  useEffect(() => {
    if (
      runner &&
      (runner.state.status === 'succeeded' || runner.state.status === 'failed') &&
      debrief === undefined
    ) {
      void session.completeMission().then((resultat) => {
        setRecompense(resultat);
        setDebrief(scoreLabel(runner.score().overall));
      });
    }
  }, [runner, runner?.state.status, debrief, session]);

  if (!world) {
    return (
      <div className="neo-card">
        <h1 style={{ fontSize: 'var(--neo-fs-lg)' }}>Aucune intervention en cours</h1>
        <p className="neo-muted">
          Une intervention se lance depuis votre parcours, ou depuis un ticket dans les locaux de
          NEO Systems.
        </p>
        <div className="neo-row">
          <button
            type="button"
            className="neo-btn neo-btn--primary"
            onClick={() => navigate('parcours')}
          >
            Voir mon parcours
          </button>
          <button
            type="button"
            className="neo-btn"
            onClick={() => {
              session.startFreeLab();
              navigate('laboratoire');
            }}
          >
            Laboratoire libre
          </button>
        </div>
      </div>
    );
  }

  const summary = runner?.summary();

  return (
    <div className="mission-layout">
      {/* Le titre situe l intervention : il manquait entierement. */}
      <h1 className="neo-visually-hidden">
        {typeof summary?.title === 'string' ? summary.title : 'Intervention en cours'}
      </h1>
      <aside className="neo-stack" style={{ minHeight: 0, overflow: 'auto' }}>
        {runner ? (
          <>
            <div className="neo-panel">
              <div className="neo-panel__head">
                <span>Mission</span>
                <span className="neo-tag">{libelleDifficulte(runner.state.difficulty)}</span>
              </div>
              <div className="neo-panel__body">
                <h3 style={{ fontSize: 'var(--neo-fs-md)' }}>{summary?.title}</h3>
                <p className="neo-muted" style={{ fontSize: 'var(--neo-fs-sm)' }}>
                  {typeof runner.definition.briefing === 'string' ? runner.definition.briefing : ''}
                </p>
                <div className="neo-row">
                  <button
                    type="button"
                    className="neo-btn neo-btn--sm"
                    onClick={() => session.advanceTime(5)}
                  >
                    Avancer de 5 min
                  </button>
                  <button
                    type="button"
                    className="neo-btn neo-btn--ghost neo-btn--sm"
                    onClick={() =>
                      void session.takeSnapshot(
                        `Avant intervention ${new Date().toLocaleTimeString('fr-FR')}`,
                      )
                    }
                  >
                    Instantané
                  </button>
                </div>
              </div>
            </div>
            <ObjectivesPanel runner={runner} version={version} />
          </>
        ) : (
          <div className="neo-panel">
            <div className="neo-panel__head">Laboratoire libre</div>
            <div className="neo-panel__body neo-muted" style={{ fontSize: 'var(--neo-fs-sm)' }}>
              Aucun objectif imposé. Fixez-vous un état cible et vérifiez-le avec la vue réseau
              ou le terminal.
            </div>
          </div>
        )}

        {debrief !== undefined && runner ? (
          <div className="neo-panel">
            <div className="neo-panel__head">
              <span>Débrief</span>
              <span className="neo-tag neo-tag--accent">{debrief}</span>
            </div>
            <div className="neo-panel__body neo-scroll">
              {recompense === undefined ? null : (
                <div className="neo-stack" style={{ marginBottom: 'var(--neo-space-3)' }}>
                  <p style={{ margin: 0 }}>
                    <strong>
                      {recompense.alreadyCounted
                        ? 'Récompense déjà comptabilisée pour cette tentative.'
                        : recompense.xpGained > 0
                          ? `+${recompense.xpGained} XP`
                          : 'Aucun XP : le seuil de réussite n’est pas atteint.'}
                    </strong>
                    {recompense.levelUp ? ' Niveau supérieur atteint !' : ''}
                  </p>
                  {recompense.newBadges.map((badge) => (
                    <p key={badge.id} className="neo-tag neo-tag--accent" style={{ margin: 0 }}>
                      Badge « {libelleBadge(badge.id)} »
                      {descriptionBadge(badge.id) ? ` — ${descriptionBadge(badge.id)}` : ''}
                    </p>
                  ))}
                  {recompense.masteryChanges.length > 0 ? (
                    <dl className="kv">
                      {recompense.masteryChanges.map((changement) => (
                        <div key={changement.competencyId} style={{ display: 'contents' }}>
                          <dt>{libelleCompetence(session, changement.competencyId)}</dt>
                          <dd>
                            {Math.round(changement.before * 100)} % →{' '}
                            {Math.round(changement.after * 100)} %
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </div>
              )}
              <dl className="kv">
                {Object.entries(runner.score().dimensions).map(([key, value]) => (
                  <div key={key} style={{ display: 'contents' }}>
                    <dt>{libelleDimension(key)}</dt>
                    <dd>{Math.round((value as number) * 100)} %</dd>
                  </div>
                ))}
              </dl>
              <h3 style={{ fontSize: 'var(--neo-fs-md)', marginTop: 'var(--neo-space-4)' }}>
                Points clés
              </h3>
              <ul style={{ paddingLeft: 18 }}>
                {summary?.keyPoints.map((point) => (
                  <li key={point} className="neo-muted" style={{ fontSize: 'var(--neo-fs-sm)' }}>
                    {point}
                  </li>
                ))}
              </ul>
              <h3 style={{ fontSize: 'var(--neo-fs-md)' }}>Stratégies possibles</h3>
              {summary?.alternatives.map((alternative) => (
                <div key={alternative.id} className="nova-message" style={{ marginBottom: 8 }}>
                  <strong>{typeof alternative.label === 'string' ? alternative.label : ''}</strong>
                  <div className="neo-row" style={{ gap: 6, margin: '4px 0' }}>
                    <span
                      className={`neo-tag ${alternative.worksTechnically ? 'neo-tag--ok' : 'neo-tag--danger'}`}
                    >
                      {alternative.worksTechnically ? 'fonctionne' : 'ne fonctionne pas'}
                    </span>
                    <span
                      className={`neo-tag ${alternative.professionallySound ? 'neo-tag--ok' : 'neo-tag--warn'}`}
                    >
                      {alternative.professionallySound
                        ? 'bonne pratique'
                        : 'à éviter en production'}
                    </span>
                  </div>
                  <span className="neo-muted" style={{ fontSize: 'var(--neo-fs-sm)' }}>
                    {typeof alternative.explanation === 'string' ? alternative.explanation : ''}
                  </span>
                </div>
              ))}
              <button
                type="button"
                className="neo-btn neo-btn--sm"
                onClick={() => navigate('parcours')}
              >
                Retour au parcours
              </button>
            </div>
          </div>
        ) : null}
      </aside>

      <div className="mission-center">
        <div className="neo-panel" style={{ minHeight: 0 }}>
          <div className="neo-panel__head">
            <div className="tabs" role="tablist" aria-label="Outils techniques">
              <button
                type="button"
                role="tab"
                aria-selected={centerTab === 'terminal'}
                onClick={() => setCenterTab('terminal')}
              >
                Terminal
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={centerTab === 'console'}
                onClick={() => setCenterTab('console')}
              >
                Console équipement
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={centerTab === 'materiel'}
                onClick={() => setCenterTab('materiel')}
              >
                Matériel
              </button>
            </div>
            {centerTab === 'materiel' ? null : centerTab === 'terminal' ? (
              <select
                className="neo-select"
                style={{ width: 'auto' }}
                value={machineId}
                onChange={(event) => setMachineChoice(event.target.value)}
                aria-label="Machine cible du terminal"
              >
                {machines.map((machine) => (
                  <option key={machine.id} value={machine.id}>
                    {machine.hostname} ({machine.os})
                  </option>
                ))}
              </select>
            ) : (
              <select
                className="neo-select"
                style={{ width: 'auto' }}
                value={switchId}
                onChange={(event) => setSwitchChoice(event.target.value)}
                aria-label="Équipement cible de la console"
              >
                {switches.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.hostname}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="neo-panel__body neo-panel__body--flush" style={{ minHeight: 0 }}>
            {centerTab === 'materiel' ? (
              <Suspense
                fallback={<div style={{ padding: 16 }}>Chargement de la vue matérielle…</div>}
              >
                <Hardware3D
                  world={world}
                  profile={session.profile}
                  version={version}
                  onChange={refresh}
                />
              </Suspense>
            ) : null}
            {centerTab === 'terminal' && terminal ? (
              <TerminalPanel
                key={machineId}
                console={terminal}
                title={machines.find((m) => m.id === machineId)?.hostname ?? 'terminal'}
                intro={
                  'Terminal simulé. Tapez « aide » pour la liste exacte des commandes implémentées.'
                }
                onCommand={refresh}
              />
            ) : null}
            {centerTab === 'console' && switchConsole ? (
              <TerminalPanel
                key={switchId}
                console={switchConsole}
                title={switches.find((n) => n.id === switchId)?.hostname ?? 'console'}
                intro={'Console équipement. Tapez « ? » pour la liste des commandes.'}
                onCommand={refresh}
              />
            ) : null}
          </div>
        </div>

        <NetworkXray world={world} profile={session.profile} version={version} />
      </div>

      <aside style={{ minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div
          className="tabs"
          role="tablist"
          aria-label="Panneaux latéraux"
          style={{ marginBottom: 8 }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={sideTab === 'nova'}
            onClick={() => setSideTab('nova')}
          >
            NOVA
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sideTab === 'tickets'}
            onClick={() => setSideTab('tickets')}
          >
            Tickets
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sideTab === 'supervision'}
            onClick={() => setSideTab('supervision')}
          >
            Supervision
          </button>
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          {sideTab === 'nova' && session.nova ? (
            <NovaPanel nova={session.nova} version={version} onAction={refresh} />
          ) : null}
          {sideTab === 'tickets' ? (
            <TicketsPanel world={world} version={version} onChange={refresh} />
          ) : null}
          {sideTab === 'supervision' ? (
            <MonitoringPanel world={world} version={version} onChange={refresh} />
          ) : null}
        </div>
      </aside>
    </div>
  );
}
