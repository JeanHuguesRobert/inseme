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
