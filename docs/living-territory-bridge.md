---
title: "Olé Olé — pont vers les Livres Vivants territoriaux"
date: "2026-12-28"
status: "working-paper"
---

# Olé Olé — pont vers les Livres Vivants territoriaux

## But

Olé Olé peut afficher l'état actuel d'un territoire, tandis qu'un Livre Vivant communal en conserve la mémoire : lieux, cartes, récits, événements historiques, sources et enquêtes.

Le pont `living-territory/v1` relie ces deux couches sans dupliquer les données éditoriales.

```text
Livre Vivant territorial
        │
        │ manifest + identifiants stables
        ▼
   living-territory/v1
        │
        ▼
      Olé Olé
        │
        ├── maintenant : météo / mobilité / IRVE / événements / présence
        └── mémoire : lieu → Livre Vivant
```

## Contrat minimal

Un territoire publie :

- un identifiant territorial stable ;
- le Livre Vivant correspondant ;
- son atlas, s'il existe ;
- les identifiants stables des lieux de cet atlas ;
- une politique explicite de correspondance vers les `place_ref` d'Olé Olé.

Olé Olé conserve seulement les relations nécessaires à l'intégration. Le contenu historique reste dans le Livre Vivant source.

## Premier exemplaire : Corte

`Corte` est la première implémentation du contrat. Le Livre Vivant `Corti` publie `projects/corti/territory-manifest.yml`. Son atlas est déjà structuré autour de 62 notices documentaires et d'identifiants `corti:place:*`.

Le premier raccordement Olé Olé est volontairement minuscule : la Citadelle de Corte et la commune elle-même disposent d'un lien de mémoire depuis la carte. Les autres correspondances pourront être ajoutées lorsqu'elles sont explicitement vérifiées, sans rapprochement automatique par proximité géographique.

## Extension future

Le même contrat doit permettre à d'autres Livres Vivants communaux de devenir des « mémoires territoriales » d'Olé Olé :

```text
Livre Vivant de X
      ↓
living-territory/v1
      ↓
Olé Olé pour X
```

Corte est donc une commune pilote et non une exception architecturale.

## État du pilote Corte — 28 décembre 2026

L'instance Corte expose désormais les **49 notices géoréférencées** du répertoire `corti:place:*` comme une couche de mémoire territoriale superposable aux observations Olé Olé. Les 13 notices sans géométrie restent dans le Livre Vivant et ne sont pas artificiellement placées sur la carte.

Chaque repère mémoire conserve son identifiant `corti:place:*`, son nom, sa géométrie publiée par le Livre Vivant et un lien direct vers sa notice dans l'atlas. La couche mémoire ne devient jamais une observation actuelle et ne remplace pas les `place_ref` d'Olé Olé.

## Propagation des évolutions

Le Livre Vivant est la source de vérité. Les données géographiques consommées par Olé Olé sont des artefacts dérivés, régénérables à partir de l'atlas courant.

Le synchroniseur `scripts/sync-corte-territory.mjs` :

1. récupère l'atlas canonique et le manifeste territorial du Livre Vivant ;
2. régénère la couche des lieux géoréférencés ;
3. régénère le registre des correspondances explicites ;
4. conserve le hash des sources consommées ;
5. avec `--check`, signale toute dérive sans modifier les fichiers.

Les correspondances `corti:place:* → place_ref` sont déclarées dans `territory-manifest.yml`. Olé Olé ne contient donc pas de décision cachée qu'une mise à jour du Livre Vivant pourrait laisser derrière elle.

Commandes depuis `apps/oleole` : `pnpm sync:territory:corte` pour régénérer, `pnpm check:territory:corte` pour vérifier la concordance sans écrire, puis `pnpm check:territory:places:corte` pour vérifier que chaque correspondance reliée possède bien son seed, son dossier mémoire et une géométrie identique.

Les correspondances de lieux ne sont jamais déduites. Une évolution du nom, de la géométrie ou de la structure de l'atlas peut donc être propagée automatiquement, tandis qu'une nouvelle identité entre un lieu du Livre Vivant et un `place_ref` Olé Olé doit faire l'objet d'une relation explicite.

Le modèle attendu est donc :

```text
Livre Vivant
    │
    ├── modification de l'atlas
    │          ↓
    │   synchronisation déterministe
    │          ↓
    │   test de dérive (--check)
    │          ↓
    └── nouvelle version Olé Olé

Correspondance nouvelle
    │
    └── ajout explicite et vérifié dans le registre
```

## Lieu augmenté : premier démonstrateur

La Citadelle constitue le premier démonstrateur complet du concept « lieu augmenté ». Lorsqu'un `place_ref` Olé Olé est explicitement relié à un `corti:place:*`, la fiche de contexte peut réunir :

- les observations contemporaines d'Olé Olé ;
- un résumé documentaire du lieu issu de l'atlas ;
- ses événements historiques documentés ;
- les chapitres du Livre Vivant qui le traitent ;
- ses sources et, lorsqu'elle existe, sa protection patrimoniale ;
- un lien direct vers le dossier complet du Livre Vivant.

Cette couche ne copie pas le récit historique lui-même. Elle en expose les métadonnées et les portes d'accès, tandis que le Livre Vivant reste la source éditoriale.

## Batch mode

La généralisation des correspondances est traitée comme un lot : le manifeste territorial reçoit plusieurs `place_links` explicites, puis un seul `sync-corte-territory.mjs` régénère les lieux mémoire, le registre des correspondances et les `place_ref` Olé Olé correspondants.

Le batch pilote courant relie cinq lieux : Citadelle, Cours Paoli, Place Paoli, Gare de Corte et ancien Couvent des Capucins / L’Aiglon. Pour passer à l'échelle, les notices géoréférencées obtiennent en outre automatiquement un `place:corte-<slug>` déterministe. Une identité explicitement déclarée dans le manifeste reste `verified` ; une identité dérivée mécaniquement est `derived` et ne prétend pas à une correspondance éditoriale préexistante.

Le synchroniseur consomme désormais le contenu canonique du dépôt via l'API GitHub, ce qui évite qu'un cache CDN de `raw.githubusercontent.com` retarde une propagation. La règle de génération des `place_ref` est pure et déterministe : `corti:place:<id>` devient `place:corte-<id>`, sauf lorsqu'un lien explicite du manifeste fournit déjà une cible. Toute collision est une erreur de synchronisation.

## Lieux géoréférencés : génération déterministe

Le pilote Corte est maintenant généralisé à l'ensemble des notices géoréférencées de son atlas. La règle est pure :

`corti:place:<id>` → `place:corte-<id>`

Les cinq correspondances explicitement déclarées dans le manifeste restent `verified` et peuvent conserver un `place_ref` historique. Toutes les autres notices ponctuelles reçoivent un identifiant `derived` selon cette règle, sans inférence sémantique ou géographique.

État du pilote : 62 notices, 49 géoréférencées, 49 `place_ref` territoriaux, dont 5 `verified` et 44 `derived` ; 13 notices restent `unmapped` faute de géométrie publiée. Les collisions de `place_ref` font échouer la synchronisation.

Une identité `derived` signifie seulement « objet territorial déterministe issu de l'atlas » ; elle ne prétend pas qu'un ancien `place_ref` Olé Olé ou une identité éditoriale différente lui soit équivalente.
