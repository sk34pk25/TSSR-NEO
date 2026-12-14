# LLM des personnages (lot D)

Discussion libre avec les six personnages du campus : un seul petit modèle
de langage, partagé, tourne **dans le navigateur** ; chaque personnage a
son âme (personnalité, rôle, tâche, faits connus, limites), sa mémoire
locale strictement séparée et sa voix. Aucun serveur, aucun compte,
aucune clé. Le dialogue classique écrit reste en place et ne sert de
réponse libre qu'en tout dernier recours.

## Chaîne de tentatives (ordre validé par Patrik)

On tente réellement chaque modèle, dans l'ordre, sans refus préventif
sur estimation (aucun test d'appareil/mémoire pour renoncer d'avance).
Chaque tentative a un délai maximal de chargement et de génération.

| #   | Modèle                                        | Moteur   | Fichier modèle                                    | Licence                           |
| --- | --------------------------------------------- | -------- | ------------------------------------------------- | --------------------------------- |
| 1   | `onnx-community/Qwen2.5-1.5B-Instruct`, q4f16 | WebGPU   | 1 221 878 940 octets (~1,22 Go) + tokenizer ~7 Mo | Apache-2.0 (Qwen / Alibaba Cloud) |
| 2   | `onnx-community/Qwen2.5-0.5B-Instruct`, q4f16 | WebGPU   | ~483 Mo (483 003 582 octets) + tokenizer ~7 Mo    | Apache-2.0                        |
| 3   | `onnx-community/Qwen2.5-0.5B-Instruct`, q4    | WASM/CPU | ~512 Mo                                           | Apache-2.0                        |
| —   | Dialogue classique écrit                      | —        | 0                                                 | —                                 |

Bibliothèque : Transformers.js (`@huggingface/transformers@4.3.2`,
Apache-2.0), importée dynamiquement depuis jsDelivr **seulement à la
première intention libre** (focus/saisie dans le champ de question ou
micro) : rien dans le bundle initial, rien au chargement du campus,
rien à la simple ouverture d'un dialogue classique. Le modèle vient de
Hugging Face à cette première question libre, puis le cache du
navigateur (Cache API) le sert ; les visites
suivantes ne retéléchargent pas. Le code du lot D lui-même voyage dans
le bloc paresseux du campus (quelques Ko).

Pourquoi Qwen et pas Gemma : Gemma est sous licence restrictive et pas
plus léger à qualité comparable ; Qwen2.5 est Apache-2.0, multilingue
avec un bon français. Le 1,5B est le principal malgré ses ~1,22 Go :
c'est le choix de Patrik, le 0,5B prend le relais en cas d'échec réel
(mémoire GPU insuffisante, WebGPU absent, téléchargement ou génération
en échec/délai dépassé).

Limite honnête : un délai dépassé abandonne l'attente, mais le
téléchargement sous-jacent peut continuer en arrière-plan dans le
navigateur ; la tentative suivante démarre quand même.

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

Pastille discrète + libellé dans le dialogue : chargement (modèle,
progression, taille du premier téléchargement), prêt, réflexion,
repli classique.

## Point d'intégration

- Modules séparés : `apps/web/src/llm/` (`personnages`, `cadrage`,
  `memoire`, `moteur`, `service`, `voix`, `reconnaissance`, `index`).
- Composant : `apps/web/src/components/DialogueLibre.tsx`.
- Intégration minimale : une ligne dans `CampusInteraction.tsx` sous le
  dialogue classique. `Campus3D.tsx` et `npc.ts` (lot C) non touchés.
- API : `repondrePersonnage(personnage, question, { contexteMission })`
  rend `{ texte, source: 'llm' | 'classique', profil, memoire }`.

## Ce qui n'a pas pu être prouvé ici

Le téléchargement réel des modèles (~1,22 Go) et la génération WebGPU
n'ont pas été exécutés dans cet environnement (pas de navigateur/GPU) :
la chaîne, le cadrage, la mémoire, l'isolation et le repli sont prouvés
par tests unitaires avec chargeur injecté ; la qualité française réelle
du Qwen 1,5B cadré et la latence restent à vérifier sur la machine de
Patrik, premier dialogue ouvert.
