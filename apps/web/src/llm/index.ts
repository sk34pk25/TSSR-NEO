/**
 * Dialogue libre des personnages (lot D) — point d'entrée public.
 *
 * Qwen3 local seul (modèle distant et micro retirés le 2026-12-15),
 * bibliothèque locale du cours, âme et mémoire strictement séparées
 * par personnage, voix TTS par personnage.
 * Voir docs/llm-personnages.md.
 */
export * from './personnages.ts';
export * from './cadrage.ts';
export * from './memoire.ts';
export * from './bibliotheque.ts';
export * from './moteur-local.ts';
export * from './service.ts';
export * from './voix.ts';
