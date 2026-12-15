# LLM des personnages (lot D)

Discussion libre avec les six personnages du campus : intelligence
distante gratuite sans clé, bibliothèque locale du cours en repli ;
chaque personnage a
son âme (personnalité, rôle, tâche, faits connus, limites), sa mémoire
locale strictement séparée et sa voix. Aucun serveur, aucun compte,
aucune clé. Le dialogue classique écrit reste en place et ne sert de
réponse libre qu'en tout dernier recours.

## Ordre de réponse (décision de Patrik du 2026-12-14 au soir)

Le modèle local (Qwen 0,5B, ~483 Mo) sortait du charabia chez
Patrik : il est **retiré**, worker compris. L'intelligence vient du
service distant gratuit **Pollinations Classic**, sans compte ni clé
(donc rien à voler dans le code public) :
`POST https://text.pollinations.ai/` avec les messages cadrés,
réponse texte brut. Limites anonymes par IP du joueur : une requête
à la fois, au moins **45 s entre questions**, au plus **100 réponses
par jour** (remise à zéro 00:00 UTC) ; au-delà, 402/429 avec
`Retry-After`. Service « best effort », sans garantie : le jeu
fonctionne toujours sans lui.

Ordre de réponse (`service.ts`) :

1. **Bibliothèque locale du cours** (`llm/bibliotheque.ts`) si la
   question recouvre fortement une entrée : instantané, exact,
   aucun quota. Le cours sera intégré directement dans TSSR-NEO, de
   manière adaptée et en local (rien récupéré depuis un autre
   site) ; chaque module dépose ses entrées via
   `enregistrerEntreesCours`. Aujourd'hui : les fiches du labo de
   formation déjà dans le jeu.
2. **Pollinations** pour la conversation libre, attente de 45 s
   affichée en compte à rebours, compteur du jour affiché,
   annulation réelle.
3. **Repli local Qwen3-0,6B réglé** (`moteur-local.ts`, worker
   isolé annulable) : `onnx-community/Qwen3-0.6B-ONNX-OPT`, q4f16
   WebGPU ~355 Mo puis q4 WASM ~403 Mo, Apache-2.0, téléchargé
   seulement au premier repli réel puis en cache. Réglages
   anti-charabia : réflexion désactivée (`/no_think`, blocs
   `<think>` retirés), température 0,3, top_p 0,8, pénalité de
   répétition 1,2, prompt système raccourci avec exemples de
   bonnes réponses et de redirection hors sujet, mémoire 2 échanges.
   Qwen2.5-0,5B est complètement retiré.
4. **Bibliothèque locale, puis dialogue classique.** Jamais de plantage.

Garde-fous, distant comme local : cadre personnage strict (rôle,
faits connus seulement, limites, isolation), réponses courtes
(3 phrases max), redirection hors sujet, filtre de sortie
`estCharabia` (boucles, mots sans voyelle, non-français, réflexion)
— charabia détecté = repli suivant, jamais affiché. Tests dédiés
hors-sujet et charabia dans `tests/llm-personnages.test.ts`.

## Âme, cadrage, isolation

`apps/web/src/llm/personnages.ts` : six profils (Léa accueil, Camille
utilisatrice en panne, Thomas témoin, Yanis technicien réseau, Nadia
responsable d'exploitation, Marc formateur). Le prompt système
(`cadrage.ts`) est reconstruit à chaque échange : identité, rôle,
tâche, zone, contexte campus/mission INC-2041, faits connus seulement,
limites, règles (français, 1 à 3 phrases, rester dans le sujet,
rediriger, ne rien inventer, ne jamais révéler la cause de la panne —
aucun profil ne la contient). La question est nettoyée (longueur,
jetons de gabarit neutralisés) et la réponse relue (phrases bornées,
sorties de rôle remplacées par la redirection du personnage).

**Isolation stricte** : le modèle partagé ne garde aucun état. Chaque
requête ne contient que le prompt du personnage et **sa** mémoire
(clé `localStorage` propre : `tssr-neo.llm.memoire.v1.<id>`, bornée à
12 échanges / 6 000 caractères, effaçable dans l'interface). Un
personnage ignore donc les conversations et souvenirs des autres ; le
prompt le lui dit explicitement. Test d'isolation avec secret témoin
dans `tests/llm-personnages.test.ts`.

## Voix (réponses) et micro (joueur)

- **Voix** : synthèse du navigateur (`speechSynthesis`, fr-FR), voix
  française choisie selon le timbre du personnage (femme/homme), avec
  hauteur/débit propres (`llm/voix.ts`). Bouton « Voix oui/non ». Si le
  lot C branche son moteur, il passe `onReponse` à `DialogueLibre` et
  prend la main (pas de double parole).
- **Micro** : bouton explicite, permission demandée **seulement au
  clic**. Principal : Whisper local `onnx-community/whisper-base`
  multilingue q8/WASM (~77 Mo au premier usage, ensuite en cache ;
  poids Whisper d'OpenAI sous MIT), chargé pendant l'enregistrement,
  audio jamais envoyé. Le tiny (~41 Mo) a été écarté, trop peu fiable
  en français. Repli si Whisper échoue réellement : Web Speech API
  (`SpeechRecognition`, fr-FR) — signalé dans l'interface car, selon le
  navigateur (Chrome), l'audio peut alors passer par un service du
  fournisseur du navigateur. Enregistrement limité à 20 s.

## Indicateur d'état

Pastille discrète + libellé dans le dialogue : connecté (réponses
gratuites restantes du jour), attente avec compte à rebours,
réflexion, limite atteinte, repli local. Bouton annuler pendant
l'attente et la réflexion.

## Point d'intégration

- Modules séparés : `apps/web/src/llm/` (`personnages`, `cadrage`,
  `memoire`, `moteur`, `bibliotheque`, `service`, `voix`, `reconnaissance`, `index`).
- Composant : `apps/web/src/components/DialogueLibre.tsx`.
- Intégration minimale : une ligne dans `CampusInteraction.tsx` sous le
  dialogue classique. `Campus3D.tsx` et `npc.ts` (lot C) non touchés.
- API : `repondrePersonnage(personnage, question, { contexteMission })`
  rend `{ texte, source: 'llm' | 'local' | 'bibliotheque' | 'classique', profil, memoire }`.

## Ce qui n'a pas pu être prouvé ici

Aucun appel réel à Pollinations n'est fait en CI : le service est
simulé dans les tests (succès, 402 + Retry-After, compteur du jour,
attente annulable, échec réseau). La qualité française réelle et le
respect des limites depuis l'IP de Patrik restent à confirmer sur
sa machine.
