import type { CompetencyMastery, KnowledgeEntry } from '@tssr/contracts';
import type { Rng } from '@tssr/events';
import type { KnowledgeLibrary } from './library.ts';

export interface ReviewChallenge {
  id: string;
  competencyId: string;
  kind: 'command' | 'concept' | 'diagnostic';
  question: string;
  /** Reponses acceptees, comparees apres normalisation. */
  answers: string[];
  choices?: string[];
  explanation: string;
  entryId: string;
}

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Verification d une reponse.
 *
 * Pour une commande, le premier mot seul ne suffit plus (« show » validait
 * « show vlan brief ») : tous les mots attendus doivent etre presents, dans
 * l ordre, le premier en tete. Des arguments supplementaires restent
 * acceptes. Pour un concept, la reponse est un choix parmi des resumes
 * reels de fiches : on ne demande plus de retaper un resume au mot pres.
 */
export function checkAnswer(challenge: ReviewChallenge, given: string): boolean {
  const normalized = normalize(given);
  if (normalized === '') return false;
  return challenge.answers.some((answer) => {
    const expected = normalize(answer);
    if (expected === normalized) return true;
    if (challenge.kind !== 'command') return false;
    const expectedTokens = expected.split(' ');
    const givenTokens = normalized.split(' ');
    if (givenTokens[0] !== expectedTokens[0]) return false;
    let cursor = 0;
    for (const token of givenTokens) {
      if (token === expectedTokens[cursor]) cursor += 1;
      if (cursor >= expectedTokens.length) return true;
    }
    return cursor >= expectedTokens.length;
  });
}

function localized(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, string>;
    return record['fr'] ?? Object.values(record)[0] ?? '';
  }
  return '';
}

/** Nombre de questions d une session : meme regle que le plan affiche. */
export function reviewCapacity(minutes: number): number {
  return Math.max(1, Math.floor(minutes / 2.5));
}

/**
 * Sessions de revision courtes.
 *
 * Les questions sont derivees des fiches reelles, et uniquement de notions
 * deja travaillees : proposer une revision sur une competence jamais vue,
 * sans le dire, etait le defaut central releve a l audit. Sans notion
 * travaillee, la session est vide et l interface doit le dire.
 */
export function buildReviewSession(
  library: KnowledgeLibrary,
  masteries: readonly CompetencyMastery[],
  options: { minutes?: number; rng?: Rng; competencyIds?: string[]; now?: number } = {},
): ReviewChallenge[] {
  const minutes = options.minutes ?? 10;
  const capacity = reviewCapacity(minutes);
  const now = options.now ?? Date.now();
  const travaillees = new Set(
    masteries.filter((m) => m.observations > 0).map((m) => m.competencyId),
  );
  if (travaillees.size === 0) return [];

  const eligible = (entry: KnowledgeEntry): boolean =>
    entry.competencies.some((c) => travaillees.has(c)) &&
    (options.competencyIds === undefined ||
      entry.competencies.some((c) => options.competencyIds?.includes(c)));

  const recommended = library
    .recommend(masteries, capacity * 3, now)
    .map((r) => library.entry(r.entryId))
    .filter((e): e is KnowledgeEntry => e !== undefined && eligible(e));
  const pool = recommended.length > 0 ? recommended : library.all().filter(eligible);

  const challenges: ReviewChallenge[] = [];
  for (const entry of pool) {
    const competencyId =
      entry.competencies.find((c) => travaillees.has(c)) ?? entry.competencies[0] ?? 'general';
    if (entry.command) {
      for (const example of entry.command.examples) {
        challenges.push({
          id: `rev-${entry.id}-${challenges.length}`,
          competencyId,
          kind: 'command',
          question: `Quelle commande permet de : ${localized(example.explanation)} ?`,
          answers: [example.cmd],
          explanation: `${example.cmd} — ${localized(example.explanation)}`,
          entryId: entry.id,
        });
      }
    }
    if (entry.kind === 'pitfall' || entry.kind === 'concept' || entry.kind === 'procedure') {
      const title = localized(entry.title);
      const summary = localized(entry.summary);
      /*
       * Choix multiple tire des resumes des autres fiches reelles : la
       * bonne reponse se reconnait, elle ne se recopie pas de memoire.
       */
      const distracteurs = library
        .all()
        .filter((autre) => autre.id !== entry.id && localized(autre.summary) !== '')
        .map((autre) => localized(autre.summary))
        .slice(0, 3);
      challenges.push({
        id: `rev-${entry.id}-${challenges.length}`,
        competencyId,
        kind: 'concept',
        question: `« ${title} » : quelle affirmation est juste ?`,
        answers: [summary],
        ...(distracteurs.length >= 2
          ? { choices: melangerDeterministe([summary, ...distracteurs], entry.id) }
          : {}),
        explanation: summary,
        entryId: entry.id,
      });
    }
    if (challenges.length >= capacity * 2) break;
  }

  const ordered = options.rng ? options.rng.shuffle(challenges) : challenges;
  return ordered.slice(0, capacity);
}

/** Melange stable par fiche : la bonne reponse n est pas toujours en tete. */
function melangerDeterministe(valeurs: string[], graine: string): string[] {
  let hash = 0;
  for (const caractere of graine) hash = (hash * 31 + caractere.charCodeAt(0)) >>> 0;
  const copie = [...valeurs];
  for (let i = copie.length - 1; i > 0; i -= 1) {
    hash = (hash * 1103515245 + 12345) >>> 0;
    const j = hash % (i + 1);
    const tmp = copie[i] as string;
    copie[i] = copie[j] as string;
    copie[j] = tmp;
  }
  return copie;
}
