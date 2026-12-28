---
title: "Olé Olé — observations territoriales à résolution variable"
date: "2026-12-28"
status: "working-paper"
document_role: "architecture"
visibility: "public"
---

# Olé Olé — observations territoriales à résolution variable

## Principe

Olé Olé ne doit pas imposer une résolution spatiale uniforme à toutes ses dimensions. **La résolution est une propriété de chaque observation.** Une vue centrée sur Corte peut donc juxtaposer une observation météorologique locale, une donnée d'événement attachée à un lieu, un état de transport limité à une ligne ou un arrêt, et un indicateur électrique valable pour toute la Corse.

Le lieu consulté fournit un **centre d'intérêt**, pas nécessairement la maille de toutes les données affichées.

```text
                 vue Olé Olé : Corte
                         │
         ┌───────────────┼────────────────┐
         │               │                │
      météo          événements       électricité
      Corte           lieu précis       Corse
      locale          / commune         régionale
```

Cette hétérogénéité n'est pas une faiblesse à masquer. Elle constitue une information sur la portée réelle de la connaissance.

## Contrat minimal

Toute observation affichée par Olé Olé devrait pouvoir être décrite par au moins :

```yaml
dimension: electricity
value: ...
observed_at: ...
source:
  id: edf-ecorsicawatt
  name: EDF Corse / eCorsicaWatt
epistemic_type: observation
spatial_scope:
  kind: region
  id: corsica
spatial_resolution:
  kind: regional
freshness: ...
provenance: ...
```

Les champs `spatial_scope` et `spatial_resolution` ne doivent jamais être déduits artificiellement du lieu d'affichage. Ils décrivent la source elle-même.

## Dimensions initiales pour Corte

| Dimension | Source candidate | Portée native | Nature |
| --- | --- | --- | --- |
| Atmosphère | Open-Meteo / Météo-France | locale / station | observation ou prévision |
| Présence humaine | Olé Olé | lieu / commune selon claim | contribution |
| Événements | agenda.corsica | lieu / commune / territoire | annonce publiée |
| Mobilité | GTFS / transport.data.gouv.fr | ligne / arrêt / réseau | horaire publié |
| Recharge | données IRVE | borne / infrastructure | inventaire ou état |
| Électricité | EDF / eCorsicaWatt | Corse | observation système |
| Consommation électrique | EDF Open Data | commune / Corse selon jeu | historique |
| Eau | stations hydrométriques | station / bassin | observation |
| Qualité de l'air | Qualitair / Data.Corsica | station / secteur | observation |
| Incendies | BDIFF / Data.Corsica | point / secteur / historique | observation historique |

Cette table est un inventaire de possibilités, pas une promesse de raccordement. Chaque source doit être qualifiée avant affichage.

## EDF : exemple fondateur de résolution régionale

Le cas électrique est particulièrement intéressant. EDF publie le mix de production électrique corse en temps réel, avec une mise à jour annoncée toutes les quinze minutes, à partir de télémesures et d'estimations. Le signal eCorsicaWatt fournit également un état de marge du système corse sur une échelle verte, grise, orange ou rouge.

Une vue centrée sur Corte peut donc afficher une information énergétique dont la portée est explicitement **Corse**. Il serait faux de présenter cette information comme une mesure de la consommation de Corte ; il est parfaitement légitime de la présenter comme l'état du système électrique auquel Corte appartient.

Cette distinction vaut aussi pour les données historiques de consommation électrique par commune : une consommation annuelle de Corte est une observation communale historique, tandis que le signal réseau est une observation régionale actuelle.

## Principes UX

Une carte ou une carte dimensionnelle devrait permettre de voir, au moins sur demande :

- ce qui est observé ;
- où cela est observé ;
- à quelle échelle ;
- quand ;
- par qui ou par quelle source ;
- avec quelle fraîcheur ;
- s'il s'agit d'une observation, d'une prévision, d'une annonce, d'une contribution humaine ou d'une déduction.

Le système ne doit jamais transformer une donnée régionale en pseudo-mesure locale simplement parce que l'utilisateur consulte Corte.

Inversement, l'information régionale ne doit pas être rejetée comme « trop peu locale » lorsqu'elle est matériellement pertinente pour Corte.

## Phase pré-utilisateurs

Avant qu'Olé Olé ne dispose d'un nombre significatif de contributeurs, les sources publiques et ouvertes servent de **substrat initial de connaissance territoriale**. Les premiers utilisateurs arrivent ainsi sur un territoire déjà informatif et peuvent compléter cette représentation par leurs propres observations.

Le réseau humain n'est donc pas nécessaire pour démarrer le service ; il constitue une couche supplémentaire de connaissance, notamment pour les dimensions que les instruments et sources publiques décrivent mal.

Le principe inverse est également important : les sources publiques ne doivent pas masquer l'absence de connaissance humaine. Pour Corte, tant qu'aucune contribution humaine réelle n'existe, Olé Olé doit afficher explicitement cette absence plutôt qu'inférer « calme », « peu fréquenté » ou « personne présente ».

## Première expérimentation proposée

Pour Corte, commencer par trois familles :

1. **Atmosphère** — Open-Meteo déjà opérationnel.
2. **Électricité** — eCorsicaWatt / mix corse EDF, comme première observation volontairement régionale.
3. **Événements** — flux JSON d'agenda.corsica, avec filtrage Corte et communes voisines.

Cette combinaison permet de tester immédiatement trois résolutions différentes : locale, régionale et lieu/commune. Elle constitue un test plus intéressant du modèle qu'un ensemble de sources toutes artificiellement ramenées à Corte.

## Sources actuelles identifiées

- EDF Corse — production électrique par filière en temps réel : https://opendata-corse.edf.fr/datasets/production-delectricite-par-filiere-en-temps-reel
- EDF Corse — eCorsicaWatt : https://opendata-corse.edf.fr/datasets/ecorsicawatt
- L'Agenda Corse — flux publics, dont JSON et flux spécifique Corte : https://agenda.corsica/donnees
- L'Agenda Corse — page de référence Corte : https://agenda.corsica/sortir/corte

Les disponibilités, fréquences et conditions d'utilisation doivent être vérifiées au moment du raccordement effectif.
