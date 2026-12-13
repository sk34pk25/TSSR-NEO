import type { DifficultyMode, PlayerProgress } from '@tssr/contracts';
import { BADGE_RULES } from '@tssr/progression';
import type { AppSession } from './session.ts';

/**
 * Libellés français affichés à l'utilisateur.
 *
 * Les identifiants techniques (`net-vlan-access`, `junior`, `guided`,
 * `technicalAccuracy`) ne doivent jamais atteindre l'écran : Patrik lit du
 * français, pas du code (audit 2026-12-13, B6).
 */

export function libelleCompetence(session: AppSession, competencyId: string): string {
  const competence = session.library.competency(competencyId);
  const label = competence?.label;
  if (typeof label === 'string' && label !== '') return label;
  if (label !== null && typeof label === 'object') {
    const record = label as Record<string, string>;
    return record['fr'] ?? Object.values(record)[0] ?? competencyId;
  }
  return competencyId;
}

const RANGS: Record<PlayerProgress['careerRank'], string> = {
  junior: 'Technicien junior',
  technician: 'Technicien',
  senior: 'Technicien senior',
  lead: 'Référent technique',
};

export function libelleRang(rank: PlayerProgress['careerRank']): string {
  return RANGS[rank] ?? rank;
}

const DIFFICULTES: Record<DifficultyMode, string> = {
  guided: 'Guidée',
  standard: 'Standard',
  advanced: 'Avancée',
  expert: 'Expert',
  adaptive: 'Adaptative',
};

export function libelleDifficulte(difficulty: DifficultyMode): string {
  return DIFFICULTES[difficulty] ?? difficulty;
}

const DIMENSIONS: Record<string, string> = {
  technicalAccuracy: 'Exactitude technique',
  diagnosis: 'Diagnostic',
  autonomy: 'Autonomie',
  efficiency: 'Efficacité',
  impact: 'Impact',
  safety: 'Sécurité',
  verification: 'Vérification',
  documentation: 'Documentation',
};

export function libelleDimension(dimension: string): string {
  return DIMENSIONS[dimension] ?? dimension;
}

export function libelleBadge(badgeId: string): string {
  return BADGE_RULES.find((rule) => rule.id === badgeId)?.label ?? badgeId;
}

export function descriptionBadge(badgeId: string): string | undefined {
  return BADGE_RULES.find((rule) => rule.id === badgeId)?.description;
}
