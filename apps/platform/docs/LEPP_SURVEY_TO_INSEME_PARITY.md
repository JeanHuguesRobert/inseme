---
title: Matrice de Parité Survey → Inseme Platform — LePP / pertitellu-corte
date: '2026-08-31'
last_modified_at: '2026-12-31'
author: unknown
document_role: source
document_kind: software-doc
visibility: public
lifecycle_state: working
canonical_url: https://github.com/JeanHuguesRobert/inseme/blob/main/apps/platform/docs/LEPP_SURVEY_TO_INSEME_PARITY.md
version: 1.0.0
issue: https://github.com/JeanHuguesRobert/inseme/issues/59
instance: pertitellu-corte
canonical_domain: pertitellu.baronsmariani.org
status: working-paper
license: CC BY-SA 4.0
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
language: fr
update_policy: UP-DEFAULT-REVIEWED
review:
  status: unreviewed
  reviewed_by: []
provenance:
  origin_type: unknown
  origin_repository: unknown
  origin_ref: unknown
  origin_date: unknown
  derived_from: []
---


# Matrice de Parité Survey → Inseme Platform (pertitellu-corte)

Ce document établit la référence opérationnelle vivante pour la migration de **LePP / Pertitellu
Corte (`lepp.fr`)** depuis le runtime historique
[`JeanHuguesRobert/survey`](https://github.com/JeanHuguesRobert/survey) vers le runtime unifié
[`apps/platform`](../README.md) dans `inseme`, conformément aux contrats du **Continuous Operation
Protocol (COP)** et à l'issue [#59](https://github.com/JeanHuguesRobert/inseme/issues/59).

---

## 0. Orientation consolidée — décision du Principal, 10 décembre 2026

Inseme est la seconde génération de Survey. Il s'agit de poursuivre la reprise
progressive des fonctionnalités effectivement développées dans Survey, sans
recommencer leur conception ni réactiver leurs anciens chemins d'écriture
sans examen. Le socle de la nouvelle génération est COP, en particulier sa
comptabilité stricte. La parité fonctionnelle est une trajectoire, non une
obligation de reproduire à l'identique les mécanismes historiques.

Les faits et décisions sont inscrits une fois comme événements durables,
avec identité, provenance et autorité adaptées à l'acte ; les biographies,
portefeuilles et historiques en sont des projections. Les ressources
effectivement mobilisées relèvent de [COP/Accounting](../../../packages/cop-core/COP_ACCOUNTING.md) :
quantités et unités explicites, réservation et règlement lorsque requis,
imputation unique, consolidation sans double comptage, corrections par
événements compensatoires. Ne pas inventer une valorisation monétaire ni une
émission de Kudos pour chaque contribution. La traçabilité des actes et la
comptabilité des ressources sont complémentaires, pas synonymes.

Les Livres Vivants offrent un premier terrain de reprise fonctionnelle :
un contributeur humain identifié nominativement, une contribution attribuée,
une révision Wiki gouvernée et une publication éditoriale. Le contributeur
est un rôle du Subject existant (#30), non une seconde identité ni un registre
universel. La lecture reste libre ; identité publique et coordonnées privées
restent distinctes. Les actes d'un mandataire sont contrôlables par ses
mandants. Voir [asymétrie démocratique](https://github.com/JeanHuguesRobert/cogentia/blob/main/research/cogentia_commons_visibility_and_private_modes.md#32-democratic-transparency-asymmetry--principal-clarification-2026-12-10).

**Complément du Principal :** chaque contributeur identifié doit être représenté
dans Supabase, au minimum par un Provisional Twin si aucune représentation
appropriée n'existe. Il s'agit du sujet tel qu'il est « vu depuis ici »,
non d'une appropriation de son identité ni d'un mandat. La consolidation
concerne aussi les personnes historiques et les collectifs ; elle réutilise
les instances, Subjects et traces existants. Voir
[Provisional Twins, §1.1 et §4.1](../../../docs/provisional-twins-multi-instance.md#11-situated-representation--principal-clarification-2026-12-10).

### Rectification de l'état historique

Les sections historiques ci-dessous décrivent le projet de preview d'août 2026 ;
elles ne constituent pas une preuve de l'état opérationnel actuel. La cible
canonique historique du 13 novembre était lepp.baronsmariani.org. Elle est
supplantée par la décision du 12 décembre ci-dessous.
Fracta a été détruit ; Fracta2 est le nœud principal provisoire, sans que cela
établisse à lui seul un déploiement civique. La migration civique
`20260901110000_civic_wiki_and_kudocracy_baseline.sql` a été écartée, non
déployée : voir [migrations superseded](../supabase/superseded/README.md).
La base historique Survey est une source d'archive distincte ; son Data API
a été désactivé et vérifié le 22 novembre (#59). Ne pas la réutiliser comme
runtime ni recopier la migration écartée.

### Décision du Principal — 12 décembre 2026 : trois échelles

| Incarnation | Échelle | Adresse publique | Identité |
| --- | --- | --- | --- |
| U Pertitellu | Corte | pertitellu.baronsmariani.org | pertitellu-corte, historique, UUID inchangé |
| Corsica2038 | Corse | 2038.baronsmariani.org | Livre Vivant actif ; instance civique à préparer |
| Le Petit Parti | France | lepp.baronsmariani.org | lepp-national, identité enregistrée le 29 décembre ; service à ouvrir |

Les trois incarnations sont destinées à être hébergées initialement chez John sans héritage
d'autorité ni fusion des données. Voir #185 pour l'incubation et l'émancipation,
#201 pour Kudocracy, barons-Mariani#28 pour Corsica2038. Le livre Corti reste une
surface documentaire complémentaire, distincte de l'instance civique.
L'ancien domaine lepp.fr reste abandonné. Ne pas attribuer l'alias national
à Corte, ni exécuter les anciens seeds en production. Vérifier les alias
existants et leur procédure de correction gouvernée avant activation.

Premier incrément documentaire : 41 PDF officiels retrouvés à l'identique
dans Survey et Inseme ; 35 Markdown présents avec corps identiques après retrait du frontmatter
et des espaces périphériques (comparaison exhaustive).
Reprendre par référence les sources publiques versionnées, sans republier
automatiquement l'archive Supabase. L'inventaire public constitue une
projection, non un nouveau Corpus canonique. Les 17 pages Wiki et la
proposition historique recensées en novembre restent à qualifier.

### Décision du Principal — 29 décembre 2026 : incarnation nationale et parité mesurable

La finalité opérationnelle de la reprise fonctionnelle Survey → Inseme est
désormais son incarnation sur **https://lepp.baronsmariani.org/**, Le Petit Parti
à l'échelle nationale. U Pertitellu reste le pilote historique cortenais ;
Corsica2038 reste l'incarnation corse. Le runtime et les briques sont communs ;
les sujets collectifs, identités, autorités, données et configurations sont
distincts. Le domaine abandonné lepp.fr n'est pas réactivé. Ne pas attribuer
à l'instance nationale les archives, UUID, alias ou mandats de Corte.

**Objectif de calendrier du Principal, 29 décembre : ouvrir la V2 du
Pertitellu avant la fin de l'année 2026 (31 décembre).** Le Petit Parti
est le nom national ; U Pertitellu est le nom cortenais. L'objectif est
une ouverture applicative progressive, distincte de la publication
documentaire déjà acquise, et non une affirmation que toute la parité
sera atteinte au 31 décembre. Le domaine national reste la cible
d'incarnation du résultat de la migration ; le pilote Corte conserve
son identité historique.

Premier défaut de préparation : le résolveur du client pouvait retomber
sur l'instance par défaut après un échec de résolution. Les deux origines
civiques sont désormais liées exclusivement à une réponse de leur propre
`/api/instance`, avec identité et URL canonique concordantes ; un
paramètre URL ne peut pas les détourner. Le 29 décembre, réconciliation
effective des identités dans la base mutualisée : U Pertitellu conserve
`00000000-0000-0000-0000-000000000010`, Le Petit Parti dispose de
`56cc64dd-56a9-452d-8bac-d0fdd8b179e7` (slug `lepp-national`,
statut provisional, sans Principal lié), les deux FQDN sont liés à
leurs identités distinctes. Les anciens alias `lepp` et `lepp.fr`
restent des références historiques de Corte, pas des routes nationales.
Script de réconciliation :
[reconcile-civic-identities.sql](../instances/sql/reconcile-civic-identities.sql).
Les configurations publiques des deux instances sont distinctes et
relues en SQL. Le client sélectionne l'UUID résolu avant de charger
la configuration et contrôle la concordance des valeurs d'identité.
Cette vérification ne constitue pas une isolation SQL. Les tables
civiques Wiki, propositions, votes, délégations, consultations, posts,
groupes et missions sont toujours absentes le 29 décembre.
Aucun ancien seed Corte ne doit être rejoué. L'adaptateur commun
`fracta/pertitellu-server.ts` utilise le runtime Node existant, vérifie
l'UUID, le sujet, le FQDN et les six valeurs publiques de configuration
dans le registre (clé publique uniquement). Les deux réponses
`/api/instance` ont été éprouvées en lecture réelle depuis Fracta2,
HTTP 200 avec les deux UUID attendus. L'adaptateur n'est pas encore
installé derrière Caddy ; son health distingue identity_ready de
backend_ready, qui reste false. Le bundle civique est compilable ;
les fonctions civiques et l'isolation des données restent à qualifier.

### Clarification du Principal — Pluralisme Démocratique et hébergement (29 décembre)

La distinction de finalité entre Le Petit Parti (U Pertitellu à Corte),
le Mouvement Capable et les engagements associatifs de C.O.R.S.I.C.A.
est explicitée dans la
[carte doctrinale de Capable](https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/projects/capable/doctrine.md#pluralisme-démocratique--clarification-du-principal-29-décembre-2026).
Le Petit Parti est le premier utilisateur des outils transpartisans de
Capable, accessibles gratuitement à tous les candidats, sans privilège
particulier.

Les trois instances civiques (nationale, corse, cortenaise) seront
initialement hébergées dans **le même projet Supabase d'Agent John**.
Réutiliser `instances.host_instance_id` et les configurations existantes
de `instance_config`, identifiées par `(instance_id, key)`, sans
créer un projet Supabase par incarnation. John est l'hôte technique,
pas le titulaire des mandats des communautés hébergées.

Conséquences pour la qualification : vérifier la résolution par FQDN,
la configuration propre à chaque UUID, les droits et les effets
durables rattachés à l'instance concernée. L'héritage technique des
paramètres communs ne doit pas transmettre identité, autorité ou
avantage électoral. Le statut de premier utilisateur ne doit pas
modifier les conditions d'accès aux services communs de Capable.
La gratuité d'accès ne supprime pas la mesure des ressources réelles
par COP. Ne pas créer de mécanisme parallèle de configuration ni
confondre configuration et isolation des données.

État vérifié le 29 décembre : national et Corte enregistrés chez
John ; l'incarnation civique corse reste à préparer, son Livre Vivant
étant déjà actif. Cette clarification ne provisionne aucune instance.

### Clarification du Principal — plateforme générique et instances hébergées (30 décembre 2026)

La cible applicative de ce chantier est exclusivement **Inseme Platform
(`apps/platform`)**, successeur de Kudocracy.Survey. Les autres applications
du monorepo, notamment Cyrnea, ne sont pas la cible de cette migration.
Les briques et bibliothèques communes restent réutilisables par Platform.

**Le Petit Parti (`lepp.baronsmariani.org`) est une instance de cette
plateforme générique, pas une application distincte.** Ses données sont
initialement hébergées dans la base Supabase du Jumeau Numérique Agent John,
comme celles des incarnations cortenaise et corse. Hébergement, identité,
configuration et autorité restent des dimensions distinctes. La plateforme
ne se confond ni avec Le Petit Parti ni avec l'hôte John.

**Clarification du Principal — 31 décembre :** la continuité des
données historiques de Survey est U Pertitellu de Corte. Importer le lot
dans cette instance, sans classer chaque objet par territoire.
La portée thématique ou géographique d'un contenu reste une information
du contenu, pas un critère de choix de l'instance. Les autres instances
bénéficient de la parité fonctionnelle sans duplication automatique
des données de Corte. Voir la [stratégie de migration](LEPP_DATA_MIGRATION_STRATEGY.md).

Conséquences opérationnelles pour les paquets de #59 :

- Restaurer et faire évoluer les fonctionnalités dans l'application
  principale et ses briques existantes ; les instances les consomment
  selon leur configuration. Ne pas développer de fork ou de parcours
  applicatif parallèle propre à LePP, U Pertitellu ou Corsica2038.
- L'adaptateur HTTP transitoire `fracta/civic-platform-server.mjs` est
  écrit en JavaScript et commun aux instances de Platform. Faire converger
  ses capacités vers le runtime générique et les contrats communs, sans
  dupliquer les implémentations de `src/App.jsx` et de ses briques.
  L'ancien nom `pertitellu-server.ts` ne subsiste provisoirement que comme
  lanceur JavaScript de compatibilité de l'ExecStart protégé, à retirer
  dès la bascule coordonnée du broker et de l'unité (#93, Cogentia #399).
  Cet adaptateur n'est pas une nouvelle application ni une architecture
  définitive. Réutiliser les acquis utiles.
- Résoudre l'instance par le registre et sa configuration ; le nom de
  domaine est une adresse d'instance, non un sélecteur d'une application
  politique codée en dur. Les bindings nominatifs existants sont des
  données de déploiement à faire converger, sans casser les sites actifs.
- Utiliser le Supabase de John comme hébergement mutualisé initial, avec
  `instances.host_instance_id`, `instance_config`, séparation des données
  et autorité située. Ne pas faire du stockage de John une dépendance
  structurelle définitive : l'émancipation demeure facultative (#185).
- Qualifier les mêmes parcours génériques sur plusieurs instances,
  notamment LePP national et Corte, sans confondre disponibilité d'une
  façade ou d'une API spécialisée avec restauration de Platform.

Cette décision précise le cadre de la parité, non un changement d'objectif
de calendrier. #59 demeure le paquet directeur ; #185 porte l'hébergement
et l'émancipation, Operium #93 la convergence du runtime public.

La matrice de la section 2 exprime le périmètre et les choix de remplacement,
non une mesure de fonctionnement. Pour chaque capacité, séparer les preuves
suivantes : comportement historique identifié ; source retrouvée ; candidat
Inseme identifié ; raccordement au substrat et au profil ; recette
fonctionnelle ; Reality Test sur l'incarnation nationale. Une déclaration de
route, un homonyme ou une brique expérimentale ne valent pas une recette.
Une capacité historique supprimée intentionnellement reste identifiable
avec le motif et, le cas échéant, son équivalent.

Inventaire structurel reproductible en lecture seule, depuis la racine Inseme :

```sh
node apps/platform/scripts/survey-parity.mjs ../survey .
node --test apps/platform/scripts/survey-parity.test.mjs
```

Le script compare deux arbres Git committés (révisions optionnelles après les
deux chemins), produit du JSON déterministe, conserve les candidats ambigus
et signale les fichiers d'API vides. Il ne compile pas les briques, n'exécute
pas les routes, ne qualifie pas les schémas actifs et ne déduit aucune
équivalence sémantique des noms. Ne pas traiter les ratios comme une
progression fonctionnelle. Les routes dynamiques et les API renommées
demandent une qualification complémentaire.

Premier relevé sur Survey `6e4ddbe` et Inseme `eb1d76f` :

| Surface | Déclarations historiques | Candidats nominaux |
| --- | ---: | ---: |
| Composants de page (y compris dormants) | 92 | 84 |
| Routes littérales du dernier App.jsx Survey | 19 | 18 |
| Fichiers d'API Netlify de premier niveau | 39 | 33 |

Dix fichiers API candidats sont entièrement vides, dont café, fil,
activité et RAG. Six API n'ont aucun homonyme ; certaines ont été déplacées
ou renommées. La route Wiki `/wiki/new/:slug` est absente dans ce relevé,
alors que WikiPage la génère et WikiCreate sait utiliser ce paramètre.
Le premier correctif réintroduit cette route dans la brique et le profil
de Corte ; sa recette applicative reste à faire.

Ordre de reprise dans #59, sans nouveau registre concurrent :

1. Inventaire de la totalité des parcours Survey (routes actives et code
   dormant), API, schémas et tests ; distinguer reprise, remplacement et retrait.
2. Préparer l'incarnation nationale distincte : résolution d'identité, profil
   civique, configuration, DNS/TLS et surface de recette observable ; aucune
   confusion avec l'identité historique. Le 29 décembre, aucun DNS utilisable
   ni HTTPS national n'a été observé depuis Fracta2.
3. Première chaîne réelle : identité, contribution, Wiki Git-first,
   Portefeuille Citoyen et reçu d'acte ; réutiliser #30, #32, #185.
4. Réintégrer social, Café, groupes, abonnements, consultations, propositions,
   votes et délégations (#201), missions et Ophélia, par tranches verticales
   partageables entre les trois incarnations.
5. Pour chaque tranche, vérifier les opérations représentatives sur la cible
   nationale, les effets durables et l'isolation inter-instance, en plus des
   tests locaux. Une page documentaire seule ne satisfait pas ce critère.

### Jalon transversal — audit de l'hébergement, de l'intimité et du consentement (décision du Principal, 31 décembre 2026)

- [ ] Lorsque les parcours de Platform V2 seront suffisamment restaurés pour
  examiner les traitements effectifs, réaliser un audit juridique et technique
  de l'hébergement et des relations avec les Usagers. Inscrire les constats,
  preuves et corrections dans #59, en coordination avec #185 (hébergement,
  séparation et émancipation) et #30 (identité civique).

Périmètre : l'application principale `apps/platform`, ses instances civiques
hébergées et leurs parcours réels ; les autres applications du monorepo
ne sont pas incluses dans ce chantier. L'audit couvrira notamment :

- qualifier les rôles et responsabilités effectives de l'hôte, des opérateurs
  des instances, des responsables de traitement, des éventuels sous-traitants
  et fournisseurs d'infrastructure ; examiner les obligations applicables
  (RGPD, droit français de l'hébergement et des services numériques, selon
  les services effectivement rendus) ;
- vérifier l'information préalable des Visiteurs et Usagers, les conditions
  d'utilisation, finalités et bases légales des traitements ; distinguer
  consentement lorsqu'il est requis, choix éclairé de participation publique,
  Mandat COP et acceptation contractuelle ; conserver les preuves historiques
  sans assimiler un ancien accord à un nouveau consentement ;
- cartographier les données publiques, privées et secrets instrumentaux,
  notamment les données susceptibles de révéler des opinions politiques ;
  vérifier les accès réels (RLS, API, rôles administratifs et service role,
  Agents, journaux, sauvegardes, stockage et projections). La séparation
  logique n'établit pas à elle seule une confidentialité vis-à-vis de l'hôte ;
- vérifier l'effectivité des droits des personnes, notamment information,
  accès, rectification, effacement et portabilité selon les traitements et
  le droit applicable, ainsi que l'articulation avec les traces historiques ;
- examiner la possibilité d'un Foyer Numérique propre au Principal : transfert
  ou export utilisable de ses données autorisées, continuité de l'identité,
  contrôle des ressources et possibilité de préserver son intimité à l'égard
  de l'ancien hébergeur. La maturité cognitive et la majorité
  infrastructurelle restent distinctes. Réutiliser
  [Provisional Twins, §7](../../../docs/provisional-twins-multi-instance.md#7-majority-emancipation-and-hosting--9-december-2026).

**Écart concret relevé le 31 décembre :** les notices légales sources de `packages/brique-kudocracy/public/legal/` et leurs projections dans `apps/platform/public/briques/democracy/legal/` mentionnent encore Netlify/GitHub Pages ; la publication actuelle est sur Fracta2/Caddy. Qualifier les hébergeurs et responsables effectifs par incarnation, puis corriger la source et régénérer les projections via le mécanisme cop-host existant. Vérifier les notices réellement servies. Préserver les consentements historiques et distinguer les nouveaux choix de participation. Ce relevé ne vaut pas qualification juridique.

**Orientation institutionnelle du Principal (31 décembre 2026).** Jean Hugues Noël Robert assume personnellement la responsabilité éditoriale des services dont il est l'éditeur. L'infrastructure technique est gérée par l'association C.O.R.S.I.C.A., dont il est le président, plus particulièrement dans le cadre de son Institut Mariani, émanation et unité de recherche et développement de l'association. L'Institut n'est pas présenté comme une personne morale distincte. Cette organisation distingue responsabilité éditoriale et mutualisation de l'infrastructure ; elle ne préjuge pas de l'identité de l'éditeur d'une instance indépendante ou émancipée.

Le soutien associatif au développement de logiciels open source et leur mise en œuvre dans l'infrastructure mutualisée sont explicités dans la [note institutionnelle transversale](https://github.com/JeanHuguesRobert/JeanHuguesRobert/blob/main/research/acorsica-et-corpus.md). Distinguer les responsabilités de chaque instance de la contribution aux communs logiciels.

Formulation commune proposée pour la prochaine correction des notices : « L'infrastructure technique de ce service est gérée par l'association C.O.R.S.I.C.A., présidée par Jean Hugues Noël Robert, dans le cadre des activités de son Institut Mariani, unité de recherche et développement de l'association. » Pour chaque instance, compléter l'identité et les coordonnées de l'éditeur, du directeur de publication, des prestataires effectifs d'hébergement et de stockage (notamment Oracle Cloud Infrastructure et Supabase, entités contractuelles à identifier), ainsi que du responsable de traitement. La qualification RGPD découle de la détermination effective des finalités et moyens, non du seul titre de président ou d'exploitant. Sources : [LCEN, article 1-1](https://www.legifrance.gouv.fr/loda/id/LEGISCTA000006136111), [CNIL, qualification des rôles](https://www.cnil.fr/fr/rgpd-comment-bien-identifier-son-role). Réutiliser la configuration publique d'instance existante ; ne pas créer un registre concurrent. Cette inscription documente l'orientation et le texte de travail, non la publication de nouvelles conditions contractuelles.

Le besoin d'intimité peut motiver une émancipation avant le besoin de calcul
indépendant. Un Usager civique n'est pas implicitement titulaire d'un Jumeau
Personnel hébergé. L'audit doit distinguer ces relations et leurs responsabilités.
Réutiliser les surfaces légales, mécanismes RGPD et contrôles existants ;
vérifier leur effectivité avant de proposer des compléments. Restituer les
écarts, leur priorité et les corrections nécessaires sur des parcours
reproductibles. Ce jalon n'est ni une déclaration de conformité actuelle ni
un report des obligations déjà applicables aux services ouverts ; ne pas
attendre l'audit différé pour traiter un défaut concret constaté pendant la
migration. Aucun nouveau registre ni cérémonie de validation générale.

### Première tranche verticale proposée : contribution Wiki et portefeuille

Cas de référence : Corti (Barons-Mariani #165), sans l'assimiler à l'instance
civique Pertitellu. Réutiliser la brique Wiki, les identités Inseme et le
Portefeuille Citoyen, plutôt que créer une application ou une base de
contributeurs concurrente.

| Étape | Source ou brique à réutiliser | Preuve attendue |
|---|---|---|
| Identifier le contributeur | #30, compte et Subject | Identité nominative déclarée et provenance du rattachement ; preuve d'authentification distincte |
| Proposer une correction | brique-wiki et parcours courriel existant | Acte durable attribué ; proposition distincte de l'acceptation |
| Accepter et inscrire la révision | #32, GitWikiRepository | SHA attendu, commit canonique, conflit explicite |
| Projeter la page | Wiki + projection reconstruisible | Révision source et état courant concordants |
| Projeter les biographies | CivicPortfolio, Factory #353 | Même référence d'acte côté personne et Livre, pas de duplication |
| Rendre compte des ressources | COP/Accounting existant | Mesure ou non-mesure explicite, budget applicable, imputation et consolidation vérifiables |

Constat du dépôt au 10 décembre : Survey possède encore un endpoint JSON Feed
`/api/feed/activity/:userId` (posts, compteurs, profil public) ;
l'équivalent Inseme `apps/platform/netlify/edge-functions/feed-endpoints.js`
est un fichier vide sur le plan fonctionnel. Le composant CivicPortfolio
existe des deux côtés. Restaurer son contrat de lecture à partir de faits
COP publics, plutôt que recopier l'ancien SELECT sur les tables applicatives.
Les compteurs inconnus doivent rester inconnus et le feed historique ne
constitue pas un journal COP. Les écritures actuelles du Wiki sont encore
DB-first ; la convergence Git-first de #32 reste ouverte.

**Recette minimale avant migration de production** : un scénario local avec
deux Subjects de test, une proposition puis une révision canonique, reprise
après échec de projection, rejet d'une révision concurrente périmée,
rejeu idempotent sans double imputation, reconstruction du portefeuille et de
la biographie depuis les traces, et contrôle de la non-publication des
coordonnées et des contenus privés. Les coûts de l'assistance éventuelle
sont suivis dans leur traitement COP existant, non dans un nouveau ledger.
Aucun déploiement ni changement de schéma de production n'est impliqué par
cette recette. Les paquets #30, #32, #59 et Cogentia #353 restent propriétaires
de leurs responsabilités.

---

## 1. Principes et Invariants de Migration

1. **`pertitellu-corte` est l'identité canonique** de l'instance civique (première instance
   collective et hub de la fédération Pertitellu).
2. **Preview isolée sur `fracta`** : la preview s'exécute sur le VPS `fracta` (port dédié 8893,
   `/health` explicite) sans modifier la production active `lepp.fr`.
3. **Sécurité des données / Zero write de production** : aucune écriture intempestive sur la base de
   production Survey pendant la phase preview.
4. **COP n'est pas décoratif** : les actes significatifs (Wiki, Kudocracy, délégations, décisions)
   sont traçables, imputables et idempotents.
5. **Ophélia sans autorité implicite** : les mutations suggérées par l'agent conversationnel passent
   par des Capability/Mandates contrôlés au commit boundary.
6. **Configuration par le Vault (`instance_config`)** : aucun secret applicatif dans le dépôt Git.

---

## 2. Matrice Comparative des Capacités

Légende des statuts :

- `required-for-parity` : Indispensable pour atteindre la parité fonctionnelle minimale avec
  `lepp.fr`.
- `native-better-replacement` : Remplacé avantageusement par une brique ou un contrat Inseme / COP
  natif.
- `deprecated-by-design` : Supprimé intentionnellement car non conforme ou obsolète.
- `missing` : À implémenter ou brancher dans la preview.
- `post-cutover` : Évolution différée après le basculement officiel.

| Domaine           | Capacité Survey (Legacy)                       | État `apps/platform` / Briques Inseme                                      | Statut Parité               | Cible & Notes d'implémentation                                                                |
| :---------------- | :--------------------------------------------- | :------------------------------------------------------------------------- | :-------------------------- | :-------------------------------------------------------------------------------------------- |
| **Identité**      | Auth Supabase classique (email / mot de passe) | Supabase Auth + gestion des rôles / membership                             | `required-for-parity`       | Séparation explicite compte / Subject / rôle / mandat.                                        |
| **Identité**      | Connexion Facebook OAuth legacy                | Intégration Supabase Auth générique                                        | `deprecated-by-design`      | Remplacé par auth standard sans couplage rigide à un tiers.                                   |
| **Identité**      | Profil utilisateur éditable en base            | `@inseme/ui` / `UserProfile.jsx` + instance config                         | `native-better-replacement` | Données de profil sanitizées et rattachées au Subject.                                        |
| **Consultation**  | Consultation Quasquara (locale Corte)          | `apps/platform/src/pages/consultations/ConsultationQuasquara.jsx`          | `required-for-parity`       | Module de consultation locale nativement supporté.                                            |
| **Consultation**  | Baromètre Démocratie Locale (national)         | `@inseme/brique-communes` / `ConsultationDemocratieLocale.jsx`             | `required-for-parity`       | Fédération des consultations avec agrégation hub.                                             |
| **Consultation**  | Questionnaires modulaires dynamiques           | `apps/platform/src/pages/DataCollector.jsx`                                | `required-for-parity`       | Questionnaire configurable par schéma.                                                        |
| **Consultation**  | Synthèses & graphiques de restitution          | `GlobalDashboard.jsx`, `VotingDashboard.jsx`                               | `required-for-parity`       | Restitution visuelle et anonymisation des réponses.                                           |
| **Wiki**          | Wiki collaboratif / Markdown / GFM             | `@inseme/brique-wiki` (`Wiki.jsx`, `WikiPage.jsx`, `WikiEdit.jsx`)         | `native-better-replacement` | Wiki modulaire avec support des WikiWords, projections et traces COP.                         |
| **Wiki**          | Révisions & historique de modification         | Event/Artifact/Projection COP (`brique-wiki`)                              | `native-better-replacement` | Traçabilité des versions et attribution des révisions.                                        |
| **Kudocracy**     | Liste et consultation des propositions         | `@inseme/brique-kudocracy` (`PropositionList`, `VotingDashboard`)          | `required-for-parity`       | Filtrage par tags, état (active, closed, draft).                                              |
| **Kudocracy**     | Création de proposition citoyenne              | `@inseme/brique-kudocracy` (`PropositionCreate`, `Proposition.jsx`)        | `required-for-parity`       | Validation au commit boundary et idempotence des créations.                                   |
| **Kudocracy**     | Vote direct (Pour / Contre / Neutre)           | `@inseme/brique-kudocracy` / `tool-vote-proposition.js`                    | `required-for-parity`       | Traitement idempotent des votes pour éviter les doubles effets.                               |
| **Kudocracy**     | Démocratie liquide & délégation thématique     | `@inseme/brique-kudocracy` (`governance.js`, `manage_delegation`)          | `native-better-replacement` | Délégations révocables, auditables et reconstructibles.                                       |
| **Assistant**     | Chatbot "Bob" non gouverné                     | Dérivé Agent John / `@inseme/brique-ophelia` (persona Ophélia)             | `deprecated-by-design`      | Remplacé par l'Agent Ophélia, dérivé direct de la _reasoning loop_ gouvernée de l'Agent John. |
| **Assistant**     | RAG / Contexte Wiki & Actes                    | `brique-ophelia` (`tool-search-wiki`, `capability-democracy`, `sql_query`) | `native-better-replacement` | Contexte borné, sourcé depuis les projections durables et les données attestées.              |
| **Assistant**     | Propositions d'actions depuis le chat          | `brique-ophelia` + Capability / Mandates (#55)                             | `native-better-replacement` | Modèle gouverné dérivé de John : Suggestion -> Autorisation -> Commit boundary -> Receipt.    |
| **Transparence**  | Vitrine de transparence municipale             | `Transparence.jsx`, `TransparenceVitrine.jsx`                              | `required-for-parity`       | Consultation publique des engagements et indicateurs.                                         |
| **Actes**         | Répertoire des actes & délibérations           | `@inseme/brique-actes` (`ActesHome`, `ActesList`, `ActeDetail`)            | `native-better-replacement` | Brique d'actes administratifs avec recherche et timeline.                                     |
| **Social / Café** | Espace Café / sessions citoyennes              | `CafePage.jsx`, `CafeSessionPage.jsx`, `Social.jsx`                        | `required-for-parity`       | Discussions civiques et feed communautaire.                                                   |
| **Territoire**    | Cartographie & signalements locaux             | `@inseme/brique-map`, `Incidents.jsx`, `IncidentEditor.jsx`                | `required-for-parity`       | Cartographie OpenStreetMap / Géoportail intégrée.                                             |
| **Agenda**        | Agenda citoyen des événements                  | `Agenda.jsx`                                                               | `required-for-parity`       | Consultation des réunions publiques et dates clés.                                            |
| **Missions**      | Bourse de missions & projets d'action          | `@inseme/brique-tasks` (`ProjectList`, `TaskDetail`)                       | `required-for-parity`       | Gestion de tâches citoyennes collaboratives.                                                  |
| **Ops / Vault**   | `.env` partagé contenant tous les secrets      | `instance_config` (Vault Supabase) + bootstrap minimal                     | `native-better-replacement` | Séparation stricte secrets / config publique conforme #41.                                    |

---

## 3. Schémas et Stratégie de Données (Hébergement sur la base Agent John)

### Modèle d'hébergement multi-instance :

Plutôt que d'instancier un projet Supabase séparé pour `lepp.fr`, l'instance civique
`pertitellu-corte` est **hébergée directement dans la base Supabase d'Agent John
(`ndiysuhzmztatpxbkezn`)**, en s'appuyant sur l'extension multi-instance et d'héritage déjà déployée
(migration `20260827130000_hosted_instances_and_scoped_config.sql`, #57) :

1. **Enregistrement canonique** : `pertitellu-corte` est enregistrée dans `public.instances` avec
   `host_instance_id = '00000000-0000-0000-0000-000000000001'` (JHN root) et
   `deployment_kind = 'civic'`.
2. **Table `instance_aliases`** : Résolution stricte sans usurpation (`resolve_instance_id`) des
   alias `lepp`, `lepp.fr`, `pertitellu`, `corte` vers l'instance.
3. **Table `instance_config` scopée par `(instance_id, key)`** :
   - `pertitellu-corte` possède ses propres valeurs d'identité, de branding (Ophélia), de domaine et
     de paramètres de communauté.
   - **Héritage automatique des secrets et infrastructure** : La fonction RPC
     `get_effective_instance_config(p_instance_id, p_key)` hérite automatiquement des clés
     d'infrastructure (modèles IA OpenAI/Anthropic/Mistral, embeddings, etc.) définies sur l'hôte
     racine JHN sans duplication de secrets.
4. **Script de seed** :
   [`apps/platform/instances/sql/pertitellu-hosted-seed.sql`](../instances/sql/pertitellu-hosted-seed.sql).

### Protocole de migration des données historiques :

- **Production historique Survey** : Projet Supabase legacy `opnotbjrbphwcezaqgim`.
- **Phase Preview** : Lecture seule / dry-run sans écriture sur la base historique.
- **Validation sémantique** : Mapping des identifiants (propositions Kudocracy, votes,
  pages/révisions Wiki) et vérification d'intégrité vers les schémas Inseme / COP hébergés.
- **Rehearsal & Basculement** : Rejeu de la migration vers la base hébergée, puis cutover DNS
  `lepp.fr`.

---

## 4. Architecture de Déploiement Fracta Preview

```text
                                  ┌───────────────────────────────┐
                                  │      Client (Navigateur)      │
                                  └───────────────┬───────────────┘
                                                  │ HTTPS
                                                  ▼
                                  ┌───────────────────────────────┐
                                  │      Caddy (Reverse Proxy)    │
                                  │     fracta.fractavolta.com    │
                                  └───────┬───────────────┬───────┘
                                          │               │
                    /pertitellu/* (static)│               │ /api/* (reverse proxy)
                                          ▼               ▼
                      ┌─────────────────────┐   ┌─────────────────────────┐
                      │ dist-fracta-preview │   │ Deno Preview Adapter    │
                      │ (Platform Vite SPA) │   │ (pertitellu-server.ts)  │
                      │                     │   │ 127.0.0.1:8893          │
                      │                     │   │ /health -> 200 OK       │
                      └─────────────────────┘   └─────────────────────────┘
```

---

## 5. Architecture de l'Agent Ophélia — Dérivé de la Reasoning Loop d'Agent John

L'Agent Ophélia pour LePP / Pertitellu-Corte n'est pas un chatbot isolé ou un simple prompt système
statique : **il s'agit d'un dérivé direct de l'Agent John (`agent:jhn`)**, bénéficiant de
l'intégralité des innovations introduites dans sa _reasoning loop_ et le substrat COP
(`@inseme/cop-kernel`) :

### 1. Boucle par Tour Borné & Epistemic Boundary

- Chaque interaction utilisateur est bornée en un tour formel (`turn`) consignant dans le journal
  d'événements :
  - L'intention observée (`conversation.user_message` avec `epistemic_status: observed`,
    `actor_ref`, `subject_ref: collective:pertitellu-corte`).
  - La recherche de preuves attestées (FTS/Vecteurs sur `wiki_pages`, `acte`, `propositions`) via un
    contexte strictement délimité.
  - La réponse de l'assistant (`conversation.assistant_message`).

### 2. Rôles et Registre de Capacités (`CapabilityRegistry`)

- Ophélia instancie un `CapabilityRegistry` alimenté par les rôles modulaires de
  `@inseme/brique-ophelia` :
  - `mediator` : Modération et facilitation d'assemblées civiques / réunions de café citoyen
    (gestion des tours de parole, consensus, proposition formelle).
  - `analyst` : Requêtes SQL et recherche sémantique FTS dans la mémoire municipale et le Wiki.
  - `oracle` : Restitution factuelle des archives, délibérations et délais légaux sans spéculation.
  - `scribe` : Génération automatisée de procès-verbaux (PV) et synthèses d'assemblée.

### 3. Frontière d'Action et de Mandat (Commit Boundary)

- Ophélia suit scrupuleusement la séparation issue de la doctrine Agent John :
  $$\text{Suggestion} \longrightarrow \text{Autorisation} \longrightarrow \text{Commit Boundary} \longrightarrow \text{Reçu (Receipt)}$$
- Aucune écriture (création de proposition Kudocracy, édition Wiki, tâche citoyenne) n'est exécutée
  clandestinement : l'agent génère un objet d'action pré-formaté et validé qui nécessite la
  signature/confirmation explicite du citoyen ou de l'assemblée.

---

## 6. Prochaines Slices Recommandées

1. **Slice 1 (Terminée)** : Matrice de parité, profil de déploiement `pertitellu-corte.json`,
   runtime adaptateur Deno sur Fracta avec `/health`, script de build dédié et templates Operium.
2. **Slice 2 (Terminée)** : Hébergement sur la base Supabase d'Agent John (`ndiysuhzmztatpxbkezn`),
   extension `instance_config` scopée avec héritage, script de seed `pertitellu-hosted-seed.sql` et
   bundle `dist-fracta-preview`.
3. **Slice 3 & 4 (À reprendre)** : le schéma civique initial a été écarté avant déploiement.
   Remplacement testé à construire selon #59 et #32 ; la migration superseded ne doit pas être rejouée.
4. **Slice 5 (Phase 6)** : Intégration conversationnelle Ophélia avec persona civique, RAG
   Wiki/Actes et frontière de mandat gouverné (`Capability / Mandates`).
