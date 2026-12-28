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

## État effectivement démontré à Corte — 28 décembre 2026

Le premier vertical slice de #48 est désormais opérationnel avant toute contribution humaine réelle.

La vue publique de Corte agrège actuellement cinq dimensions :

| Dimension | Source | Portée effectivement affichée | État |
| --- | --- | --- | --- |
| Atmosphère | Open-Meteo | locale / Corte | observation live |
| Événements | agenda.corsica, calendrier ICS de Corte | commune / lieux | disponible |
| Électricité | EDF / eCorsicaWatt | Corse | observation régionale live |
| Mobilité | GTFS-RT Via Strada / Collectivité de Corse | Corse | flux temps réel disponible |
| Présence humaine | Olé Olé | Corte | aucune contribution humaine réelle pour l'instant |
| IRVE / activité | Base nationale IRVE du PAN | Corte / station / point de charge | 4 stations, 9 points ; 3 points avec état dynamique récent ; 0 occupation observée dans le snapshot |

Cette dernière ligne est volontairement distincte des quatre sources instrumentales ou publiées : **absence de contribution humaine ne signifie pas absence de personnes**.

Le test de production du 28 décembre a notamment observé : atmosphère à 4,3 °C et ciel majoritairement dégagé, signal électrique corse gris avec recharge conseillée à 50 %, flux mobilité régional disponible et un événement actif à Corte. Ces valeurs sont des observations de test à cet instant et ne constituent pas un état permanent.

## Résolution spatiale variable

Une même vue centrée sur Corte peut donc légitimement juxtaposer :

```text
Corte / local       → atmosphère
Corte / communal    → événements
Corse / régional    → électricité
Corse / régional    → mobilité
Corte / humain      → contributions
```

Olé Olé ne doit ni dégrader les données régionales en pseudo-mesures locales, ni rejeter une donnée régionale parce qu'elle n'est pas assez fine.

## Audience et observabilité

Olé Olé est désormais également enregistré comme **surface publique observée par La NASA**, sous l'identifiant `oleole-public`, avec le même contrat `public-surface.audience/v1` que les autres surfaces publiques.

La chaîne effectivement démontrée est :

```text
visite de https://oleole.acorsica.org/
        ↓
journal d'accès Caddy sans données d'identification réseau
        ↓
observateur ONA
        ↓
public-surface.audience/v1
        ↓
agrégation La NASA
```

La mesure d'audience de la page est distincte du trafic fonctionnel de l'API : les requêtes de contexte, présence, météo, événements ou mobilité ne sont pas assimilées à des visites de la surface.

Le premier test de production a produit un état `observed` avec **1 page** pour `oleole-public`. La NASA observait simultanément ses autres surfaces selon leurs propres fenêtres : `nasa-public` était alors `observed`, tandis que `capable` était `partial`. Les fenêtres ne doivent pas être additionnées comme s'il s'agissait d'une série historique commune.

Cette observabilité constitue désormais une capacité effective d'Olé Olé, pas une simple intention.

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

Le principe inverse est également important : les sources publiques ne doivent pas masquer l'absence de connaissance humaine. Pour Corte, tant qu'aucune contribution humaine réelle n'existe, Olé Olé doit afficher explicitement cette absence plutôt qu'inférer « calme », « peu fréquentée » ou « personne présente ».

## IRVE comme proxy d'activité

La couche IRVE est volontairement traitée comme plus qu'un annuaire cartographique : l'état dynamique d'un point de charge peut fournir un **proxy d'activité territoriale**. Une occupation observée est un signal indirect d'activité humaine ; elle ne constitue ni une PresenceClaim ni, à elle seule, une conclusion sur la fréquentation d'un lieu.

Le premier snapshot de Corte contient 4 stations et 9 points de charge. Trois points disposent d'un état dynamique considéré récent dans une fenêtre de 48 heures ; aucun n'est occupé dans ce snapshot. Olé Olé doit donc afficher les stations, mais ne doit pas fabriquer de « point chaud » IRVE en l'absence d'occupation observée.

Ce sera une base pour une future couche de **hotspots** qui pourra combiner plusieurs proxys : occupations IRVE, mobilité, événements et contributions humaines.

## Première expérimentation proposée

La première expérimentation prévue ci-dessus est désormais partiellement réalisée en production :

1. **Atmosphère** — Open-Meteo opérationnel.
2. **Électricité** — eCorsicaWatt / mix corse EDF opérationnel.
3. **Événements** — calendrier ICS spécifique à Corte opérationnel.
4. **Mobilité** — GTFS-RT régional opérationnel.
5. **IRVE / activité** — carte de 4 stations et 9 points de charge à Corte, issue de la base nationale PAN ; le dynamique récent est conservé comme proxy potentiel d'activité, sans appeler « activité » une simple disponibilité.
6. **Audience** — surface publique `oleole-public` désormais observée par La NASA.

Les prochaines dimensions restent à qualifier et raccorder progressivement, notamment IRVE, eau et autres observations environnementales ou territoriales.

## Sources actuelles identifiées

- EDF Corse — production électrique par filière en temps réel : https://opendata-corse.edf.fr/datasets/production-delectricite-par-filiere-en-temps-reel
- EDF Corse — eCorsicaWatt : https://opendata-corse.edf.fr/datasets/ecorsicawatt
- L'Agenda Corse — flux publics, dont JSON et flux spécifique Corte : https://agenda.corsica/donnees
- L'Agenda Corse — page de référence Corte : https://agenda.corsica/sortir/corte

Les disponibilités, fréquences et conditions d'utilisation doivent être vérifiées au moment du raccordement effectif.
