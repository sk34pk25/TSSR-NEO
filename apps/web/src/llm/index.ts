/**
 * Dialogue libre des personnages (lot D) — point d'entrée public.
 *
 * Service distant gratuit Pollinations sans clé, bibliothèque locale du cours,
 * âme et mémoire strictement
 * séparées par personnage, voix TTS par personnage, micro Whisper local.
 * Voir docs/llm-personnages.md.
 */
export * from './personnages.ts';
export * from './cadrage.ts';
export * from './memoire.ts';
export * from './moteur.ts';
export * from './bibliotheque.ts';
export * from './moteur-local.ts';
export * from './service.ts';
export * from './voix.ts';
export * from './reconnaissance.ts';
