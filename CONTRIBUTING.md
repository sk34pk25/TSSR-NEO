# Contribuer à TSSR NEO

Merci de votre intérêt. Ce guide résume l'essentiel ; la référence structurelle est
[`CLAUDE.md`](./CLAUDE.md), à lire avant toute contribution, puis
[`docs/project-state.md`](./docs/project-state.md) pour l'état réel du projet.

## Mise en route

Prérequis : Node.js ≥ 20.11 (22 recommandé).

```bash
npm ci
npm run dev        # http://localhost:5173
```

Le cache npm est local au dépôt (`.npmrc`) : ne pas revenir sur ce réglage sans corriger la
cause (cache global de la machine appartenant à root).

## Portes de qualité

Avant toute demande de fusion, les commandes suivantes doivent passer :

```bash
npm run verify        # types + lint + architecture + tests
npm run build
npm run check:budget
```

La CI ajoute la campagne de bout en bout (`npm run test:e2e:ci`) et la fumée sur la production.
Voir `docs/testing.md` et `docs/testing-e2e.md`.

## Règles d'or (extraits de CLAUDE.md)

1. **Aucune fonctionnalité factice** : une commande non implémentée est refusée explicitement ;
   un objectif est validé par une assertion sur l'état simulé, jamais par un clic.
2. **Déterminisme** : toute variabilité passe par `Rng` ; pas de `Math.random()` ni de
   `Date.now()` dans la simulation.
3. **Frontières architecturales** : les dépendances vont vers le bas ; `npm run check:arch`
   fait foi.
4. **Pas de secret, pas de donnée personnelle, pas de document privé** dans le dépôt.
5. **Docs à jour** : si l'état du projet change, mettre à jour `docs/project-state.md` et
   `docs/roadmap.md`.

Langue : code, identifiants et API en anglais ; commentaires, interface et documentation en
français.

## Convention de commits

```text
type(perimetre): message court en français
```

Types employés dans l'historique : `feat`, `fix`, `docs`, `chore`, `perf`, `test`,
`refactor`, `ci`, `build`. Exemple : `fix(campus): Thomas reste à son poste`.

## Démarche

1. créer une branche dédiée (jamais directement sur `main`) ;
2. modifier, ajouter un test pour tout corrigé ;
3. lancer `npm run verify`, `npm run build`, `npm run check:budget` ;
4. ouvrir une pull request en remplissant le modèle proposé ;
5. mettre à jour la documentation si nécessaire.

## Signaler un problème

- pour une vulnérabilité : voir [`SECURITY.md`](./SECURITY.md), pas d'issue publique détaillée ;
- pour un défaut ou une idée : ouvrir une issue avec le contexte, une capture si utile, et le
  chemin pour reproduire.
