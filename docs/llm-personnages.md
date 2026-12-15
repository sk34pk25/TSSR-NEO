# LLM des personnages (lot D)

Discussion libre écrite avec les six personnages du campus, réponses
automatiques à sélectionner conservées en parallèle pour répondre
vite. Décisions de Patrik le 2026-12-15 : **micro retiré** (ça ne
marchait pas), **modèle distant en ligne retiré** (Pollinations),
**seul Qwen3 local reste**, optimisé. Les personnages parlent
toujours à voix haute (synthèse fr-FR, timbre femme/homme).

## Ordre de réponse

1. **Bibliothèque locale du cours** (`llm/bibliotheque.ts`) si la
   question recouvre fortement une entrée : instantané, exact. Le
   cours sera intégré directement dans TSSR-NEO, adapté et local.
2. **Qwen3-0,6B local** (`moteur-local.ts` + `worker-llm.ts`) :
   `onnx-community/Qwen3-0.6B-ONNX-OPT`, q4f16 WebGPU ~355 Mo puis
   q4 WASM ~403 Mo, Apache-2.0, worker isolé annulable, cache
   navigateur. Réflexion coupée par construction (gabarit
   `enable_thinking: false`, bloc think vide prérempli, `/no_think`
   en fin de question) : aucun jeton de réflexion généré.
   Anti-charabia : température 0,3, top_p 0,8, pénalité 1,2,
   72 jetons max, filtre de sortie.
3. **Bibliothèque locale, puis dialogue classique.** Jamais de plantage.

## Performances (runtime d'inférence navigateur)

- Préchargement dès l'intention d'écrire (focus/saisie), jamais à
  l'ouverture du campus ; préconnexions CDN/Hugging Face ; cache
  navigateur persistant demandé (`storage.persist`).
- Génération en flux : texte partiel affiché au fil des jetons.
- Échauffement (1 jeton) dans le worker après chargement : les
  shaders WebGPU sont compilés avant la première vraie réponse.
- Optimisation complète du graphe ONNX, fils WASM bornés à 4.
- Contexte borné strictement (2 400 caractères) : fenêtre glissante
  2 échanges tronqués + résumé compact des anciens ; mémoire
  8 échanges/personnage ; worker recyclé toutes les 20 générations
  (purge KV/mémoire, rechargement depuis le cache en arrière-plan).
  Test longue conversation simulée (60 échanges) dans les tests.

## Âme, isolation, garde-fous

Six profils, mémoire `localStorage` propre à chacun, cadre strict
(rôle, faits connus seulement, limites, redirection hors sujet,
ne jamais révéler la cause de la panne), réponse relue avant
affichage. Test d'isolation avec secret témoin.

## Non prouvé ici

Le téléchargement réel (~355 Mo) et la génération WebGPU ne tournent
pas dans cette machine sans GPU : fluidité et français à confirmer
sur le PC de Patrik.

## Compatibilité navigateurs (étude du 2026-12-15)

WebGPU par défaut : Chrome/Edge 113+, Safari 26+ (macOS/iOS 26),
Firefox 141+ Windows et Mac Apple Silicon ; absent ailleurs
(Firefox Linux/Android, Safari < 26, vieux systèmes). Runtimes
comparés : **WebLLM/MLC** = WebGPU seulement, aucun repli CPU,
exclu ; **wllama** (llama.cpp WASM/GGUF) = CPU seulement, fils
multiples uniquement avec COOP/COEP (en-têtes impossibles sur
GitHub Pages, donc 1 fil, lent), exclu comme principal ;
**Transformers.js/ONNX** = WebGPU q4f16 + repli WASM q4 dans le
même runtime, retenu : c'est la seule combinaison qui couvre
Chrome, Edge, Firefox et Safari avec repli propre partout.
Sonde réelle avant téléchargement : adaptateur WebGPU matériel +
extension `shader-f16` exigés pour q4f16, sinon WASM direct sans
télécharger le modèle WebGPU pour rien.

Publication du 2026-12-15 : micro et modèle distant retirés,
Qwen3 local seul, voix des personnages conservées, contexte borné.
