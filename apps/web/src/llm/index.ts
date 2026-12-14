/**
 * Dialogue libre des personnages (lot D) — point d'entrée public.
 *
 * Modèle local partagé (Qwen 1,5B puis 0,5B), âme et mémoire strictement
 * séparées par personnage, voix TTS par personnage, micro Whisper local.
 * Voir docs/llm-personnages.md.
 */
export * from './personnages.ts';
export * from './cadrage.ts';
export * from './memoire.ts';
export * from './moteur.ts';
export * from './service.ts';
export * from './voix.ts';
export * from './reconnaissance.ts';
