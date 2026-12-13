import { useMemo, useState } from 'react';
import { Rng } from '@tssr/events';
import { buildReviewSession, checkAnswer, type ReviewChallenge } from '@tssr/knowledge';
import { useSession } from '../state/hooks.ts';
import { libelleCompetence } from '../state/labels.ts';
import { Drawer } from '../ui/index.tsx';
import type { EmbeddableViewProps } from './embeddable.ts';

interface ReponseEnregistree {
  challenge: ReviewChallenge;
  correct: boolean;
  avant: number;
  apres: number;
  dueAt: number | undefined;
}

/**
 * Révision : sessions courtes guidées par la répétition espacée.
 *
 * Trois règles issues de l'audit 2026-12-13 : jamais de question sur une
 * notion jamais travaillée sans le dire (ici : pas de question du tout, et
 * le bouton est désactivé avec l'explication), le plan affiché est
 * exactement la session qui sera jouée, et chaque réponse est enregistrée
 * (maîtrise + échéance) avec un bilan de fin affiché.
 */
export function ReviewView({ embedded = false }: EmbeddableViewProps = {}): JSX.Element {
  const session = useSession();
  const [minutes, setMinutes] = useState(10);
  const [challenges, setChallenges] = useState<ReviewChallenge[]>([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [result, setResult] = useState<'none' | 'correct' | 'incorrect'>('none');
  const [reponses, setReponses] = useState<ReponseEnregistree[]>([]);
  const [bilan, setBilan] = useState<ReponseEnregistree[] | undefined>(undefined);
  const [ficheOuverte, setFicheOuverte] = useState<string | undefined>(undefined);

  const notionsTravaillees = session.progress.competencies.filter((c) => c.observations > 0);

  /*
   * Aperçu = session réelle : on construit les questions une fois, on les
   * affiche en plan, et « Démarrer » joue exactement cette liste.
   */
  const apercu = useMemo(
    () =>
      buildReviewSession(session.library, session.progress.competencies, {
        minutes,
        rng: new Rng(20261213 + minutes),
      }),
    [session, minutes],
  );

  function start(): void {
    setChallenges(apercu);
    setIndex(0);
    setAnswer('');
    setResult('none');
    setReponses([]);
    setBilan(undefined);
  }

  const current = challenges[index];
  const correct = reponses.filter((r) => r.correct).length;

  function valider(reponse: string): void {
    if (!current || result !== 'none') return;
    const ok = checkAnswer(current, reponse);
    setResult(ok ? 'correct' : 'incorrect');
    void session.recordReviewAnswer(current.competencyId, ok).then((enregistrement) => {
      setReponses((precedentes) => [
        ...precedentes,
        {
          challenge: current,
          correct: ok,
          avant: enregistrement.before,
          apres: enregistrement.after,
          dueAt: enregistrement.dueAt,
        },
      ]);
    });
  }

  const fiche = ficheOuverte === undefined ? undefined : session.library.entry(ficheOuverte);

  return (
    <div>
      {embedded ? null : (
        <>
          <h1>Révision</h1>
          <p className="neo-muted" style={{ maxWidth: '70ch' }}>
            Une session courte pour ancrer ce qui a été travaillé. Les questions viennent des
            fiches réelles, uniquement sur des notions déjà rencontrées, et chaque réponse met à
            jour votre maîtrise et la prochaine échéance.
          </p>
        </>
      )}

      {bilan !== undefined ? (
        <div className="neo-card">
          <h2 style={{ fontSize: 'var(--neo-fs-lg)' }}>Bilan de la session</h2>
          <p>
            <strong>
              {bilan.filter((r) => r.correct).length} bonne
              {bilan.filter((r) => r.correct).length > 1 ? 's' : ''} réponse
              {bilan.filter((r) => r.correct).length > 1 ? 's' : ''} sur {bilan.length}
            </strong>
          </p>
          <table className="neo-table">
            <thead>
              <tr>
                <th>Compétence</th>
                <th>Résultat</th>
                <th>Maîtrise</th>
                <th>Prochaine révision</th>
              </tr>
            </thead>
            <tbody>
              {bilan.map((entree) => (
                <tr key={entree.challenge.id}>
                  <td>{libelleCompetence(session, entree.challenge.competencyId)}</td>
                  <td>{entree.correct ? 'Correct' : 'À revoir'}</td>
                  <td>
                    {Math.round(entree.avant * 100)} % → {Math.round(entree.apres * 100)} %
                  </td>
                  <td className="neo-muted">
                    {entree.dueAt === undefined
                      ? 'à déterminer'
                      : new Date(entree.dueAt).toLocaleDateString('fr-FR')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            type="button"
            className="neo-btn neo-btn--primary"
            style={{ marginTop: 'var(--neo-space-3)' }}
            onClick={() => setBilan(undefined)}
          >
            Retour à la révision
          </button>
        </div>
      ) : challenges.length === 0 ? (
        <div className="neo-card">
          <div className="neo-row">
            <label htmlFor="review-minutes" className="neo-muted">
              Durée
            </label>
            <select
              id="review-minutes"
              className="neo-select"
              style={{ width: 'auto' }}
              value={minutes}
              onChange={(event) => setMinutes(Number(event.target.value))}
            >
              <option value={5}>5 minutes</option>
              <option value={10}>10 minutes</option>
              <option value={15}>15 minutes</option>
            </select>
            <button
              type="button"
              className="neo-btn neo-btn--primary"
              onClick={start}
              disabled={apercu.length === 0}
            >
              Démarrer la session
            </button>
          </div>

          {notionsTravaillees.length === 0 ? (
            <p className="neo-muted" style={{ marginTop: 'var(--neo-space-3)' }} role="status">
              Aucune compétence suivie pour l’instant : terminez une mission pour alimenter les
              révisions. Aucune question ne vous sera posée sur une notion jamais travaillée.
            </p>
          ) : apercu.length === 0 ? (
            <p className="neo-muted" style={{ marginTop: 'var(--neo-space-3)' }} role="status">
              Aucune question disponible pour les notions travaillées dans cette durée.
            </p>
          ) : (
            <div style={{ marginTop: 'var(--neo-space-4)' }}>
              <h3 style={{ fontSize: 'var(--neo-fs-md)' }}>
                Ce qui sera révisé ({apercu.length} question{apercu.length > 1 ? 's' : ''})
              </h3>
              <table className="neo-table">
                <thead>
                  <tr>
                    <th>Compétence</th>
                    <th>Maîtrise</th>
                    <th>Motif</th>
                  </tr>
                </thead>
                <tbody>
                  {apercu.map((challenge) => {
                    const maitrise = session.progress.competencies.find(
                      (c) => c.competencyId === challenge.competencyId,
                    );
                    const due =
                      maitrise?.dueAt !== undefined && maitrise.dueAt <= Date.now();
                    return (
                      <tr key={challenge.id}>
                        <td>{libelleCompetence(session, challenge.competencyId)}</td>
                        <td>{Math.round((maitrise?.mastery ?? 0) * 100)} %</td>
                        <td className="neo-muted">
                          {due ? 'échéance atteinte' : 'maîtrise fragile'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : current ? (
        <div className="neo-card">
          <div className="neo-row" style={{ justifyContent: 'space-between' }}>
            <span className="neo-tag neo-tag--accent">
              {index + 1} / {challenges.length}
            </span>
            <span className="neo-tag">{libelleCompetence(session, current.competencyId)}</span>
          </div>
          <h2 style={{ marginTop: 'var(--neo-space-3)' }}>{current.question}</h2>

          {current.choices !== undefined && current.choices.length > 0 ? (
            <div className="neo-stack" role="group" aria-label="Choix de réponse">
              {current.choices.map((choix) => (
                <button
                  key={choix}
                  type="button"
                  className="neo-btn"
                  style={{ textAlign: 'left', justifyContent: 'flex-start' }}
                  disabled={result !== 'none'}
                  onClick={() => {
                    setAnswer(choix);
                    valider(choix);
                  }}
                >
                  {choix}
                </button>
              ))}
            </div>
          ) : (
            <form
              className="neo-row"
              onSubmit={(event) => {
                event.preventDefault();
                valider(answer);
              }}
            >
              <input
                className="neo-input neo-grow"
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                placeholder="Votre réponse (commande complète)"
                aria-label="Votre réponse"
                disabled={result !== 'none'}
              />
              <button
                type="submit"
                className="neo-btn"
                disabled={result !== 'none' || answer.trim() === ''}
              >
                Valider
              </button>
            </form>
          )}

          {result !== 'none' ? (
            <div
              className={`nova-message ${result === 'correct' ? 'nova-message--encouraging' : 'nova-message--warning'}`}
              style={{ marginTop: 'var(--neo-space-3)' }}
              role="status"
            >
              <strong>{result === 'correct' ? 'Correct' : 'À revoir'}</strong>
              <div>{current.explanation}</div>
              <button
                type="button"
                className="neo-tag neo-tag--accent"
                style={{ marginTop: 8 }}
                onClick={() => setFicheOuverte(current.entryId)}
              >
                Ouvrir la fiche
                {(() => {
                  const entree = session.library.entry(current.entryId);
                  return typeof entree?.title === 'string' ? ` : ${entree.title}` : '';
                })()}
              </button>
            </div>
          ) : null}

          {result !== 'none' ? (
            <button
              type="button"
              className="neo-btn neo-btn--primary"
              style={{ marginTop: 'var(--neo-space-3)' }}
              onClick={() => {
                if (index + 1 >= challenges.length) {
                  setBilan(reponses);
                  setChallenges([]);
                  return;
                }
                setIndex(index + 1);
                setAnswer('');
                setResult('none');
              }}
            >
              {index + 1 >= challenges.length
                ? `Terminer (${correct}/${challenges.length})`
                : 'Question suivante'}
            </button>
          ) : null}
        </div>
      ) : null}

      {fiche === undefined ? null : (
        <Drawer
          titre={typeof fiche.title === 'string' ? fiche.title : 'Fiche'}
          onFermer={() => setFicheOuverte(undefined)}
        >
          <p className="parcours__texte">
            {typeof fiche.summary === 'string' ? fiche.summary : ''}
          </p>
          <div className="ui-drawer__texte">
            {typeof fiche.body === 'string' ? fiche.body : ''}
          </div>
          {fiche.command === undefined ? null : (
            <div className="ui-drawer__commande">
              <strong>Syntaxe</strong>
              <code className="neo-mono">{fiche.command.syntax}</code>
            </div>
          )}
        </Drawer>
      )}
    </div>
  );
}
