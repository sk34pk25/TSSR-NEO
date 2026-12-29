# Politique de sécurité

## Signaler une vulnérabilité

Merci de ne pas ouvrir d'issue publique contenant les détails d'une faille.

1. Utilisez le canal privé du dépôt : onglet **Security** → « Signaler une vulnérabilité »
   (Private vulnerability reporting), lorsqu'il est proposé.
2. À défaut, ouvrez une issue courte intitulée « Sécurité : demande de contact » sans détail
   exploitable, et le mainteneur vous répondra pour convenir d'un canal.

Donnez si possible : la version ou le commit, la description de la faille, les étapes de
reproduction, l'impact estimé et une piste de correction.

**Délais.** Le projet est maintenu bénévolement : l'accusé de réception est visé sous 5 jours
ouvrés, sans engagement contractuel de délai de correction. Merci de ne pas publier les détails
avant qu'un correctif soit disponible.

## Versions couvertes

Seule la branche `main` (et la dernière publication sur GitHub Pages) reçoit des correctifs.

## Périmètre

**Dans le périmètre :**

- l'application TSSR NEO (code de ce dépôt, version publiée sur GitHub Pages) ;
- la chaîne de construction, le service worker et les workflows GitHub Actions ;
- d'éventuels secrets ou données personnelles présents dans le dépôt ;
- une faille permettant de s'évader du bac à sable de la simulation (accès à la machine réelle
  ou au réseau local de l'utilisateur) ou d'altérer les résultats d'évaluation sans passer par
  l'état simulé.

**Hors périmètre :**

- le contenu pédagogique lui-même (une « panne » ou une « vulnérabilité » simulée est le sujet
  du jeu, pas un défaut) ;
- les vulnérabilités de services tiers (GitHub, CDN jsDelivr, Hugging Face) : à signaler à
  l'éditeur concerné ;
- l'absence de fonctionnalité, les choix de conception assumés dans
  `docs/project-state.md` (limitations réelles connues).

## Modèle de sécurité en bref

- **Application statique sans serveur** : aucun compte, aucun back-end, aucun traqueur.
  La progression reste dans le navigateur (IndexedDB).
- **Simulation isolée** : elle n'inspecte ni la machine réelle ni le réseau local.
- **Aucun secret** dans le dépôt ; les workflows n'utilisent que le jeton automatique de
  GitHub avec des permissions minimales (`contents: read`, écriture de Pages réservée au job
  de déploiement).
- **Ressources externes** : les personnages du campus téléchargent un modèle de langue libre
  (Qwen3-0.6B, 355 à 403 Mo) depuis le CDN jsDelivr et Hugging Face lors de la première
  utilisation du dialogue libre. L'inférence a lieu dans le navigateur ; les questions ne sont
  pas envoyées à un service distant. Voir `docs/security-privacy.md`.

## Bonnes pratiques attendues d'une contribution

Pas de secret, pas de donnée personnelle, pas de document privé ajouté au dépôt (voir
`CONTRIBUTING.md`).
