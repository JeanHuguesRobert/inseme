---
title: Stratégie de Migration des Données — LePP (lepp.fr / Pertitellu-Corte)
author: Jean Hugues Noël Robert, baron Mariani
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
date: '2026-09-15'
last_modified_at: '2026-12-31'
version: '0.2'
status: working-paper
license: CC BY-SA 4.0
language: fr
document_role: archive
document_kind: software-doc
update_policy: UP-DEFAULT-REVIEWED
provenance:
  origin_type: repository
  origin_repository: unknown
  origin_ref: unknown
  origin_date: '2026-09-15'
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
---

# Stratégie de Migration des Données — Survey → Inseme Platform

## Orientation du Principal — 31 décembre 2026

**Survey était principalement U Pertitellu de Corte. Les données historiques
migrent donc vers [U Pertitellu](https://pertitellu.baronsmariani.org).**
Le Petit Parti national ([lepp.baronsmariani.org](https://lepp.baronsmariani.org))
et Corsica2038 utilisent la même plateforme générique, au minimum à parité
fonctionnelle avec Survey, sans duplication des contenus historiques de Corte.

Cette décision remplace notre précédente exigence de réconciliation
territoriale objet par objet. Le lieu de publication d'une contribution
n'est pas sa portée géographique ou thématique. Conserver les portées
historiques (y compris scope=national pour un questionnaire) sans
les utiliser comme règles de routage de l'import. Un seul rattachement
pour le lot Survey : l'instance de Corte. Voir la
[matrice de parité](LEPP_SURVEY_TO_INSEME_PARITY.md) et les paquets
[#59](https://github.com/JeanHuguesRobert/inseme/issues/59) et
[#30](https://github.com/JeanHuguesRobert/inseme/issues/30).

Les identités et autorités des instances demeurent distinctes. Le code
applicatif reste générique ; cette règle concerne le lot de migration Survey,
pas les autres installations de Platform. Partager par référence quand
cela suffit.

### Identité et transparence de la plateforme civique

Périmètre : `apps/platform` dans son incarnation civique (actes, communes,
fil, group, democracy, map, ophelia, tasks, wiki et fonctions transversales).
Ne pas étendre cette règle à Agora temps réel, Cyrnea, Olé Olé ou aux
façades personnelles de John.

- **Visiteur** : non authentifié. **Usager** : personne inscrite dans
  `users`, représentée telle qu'elle est vue depuis la plateforme (Jumeau
  Documentaire situé). Aucun Jumeau Personnel, AgentInstance ni mandat
  n'est créé implicitement. L'association facultative à un Jumeau Personnel
  existant relève de #34.
- Les informations volontairement communiquées par l'Usager à la plateforme,
  adresse électronique authentifiée comprise, ont vocation à être publiques
  dans le respect des lois. Sans choix éclairé de cette participation
  publique, la personne reste visiteur. Les secrets instrumentaux, données
  de tiers et données personnelles de John sont distincts.
- Préserver les consentements historiques comme faits historiques. Un ancien
  `public_profile=true` ou un consentement général ne prouve pas l'adhésion
  à cette nouvelle règle, les anciens textes promettant la confidentialité
  de l'adresse électronique. Les profils anciens gardent leurs références ;
  recueillir le choix de participation publique avant publication nouvelle
  des adresses. Ne pas traiter les anciens comptes anonymes ou l'acteur IA
  comme des Usagers humains authentifiés.
- La table technique `public.users` du projet JHN est mutualisée : la
  représentation publique des Usagers civiques doit distinguer inscription
  consentie et compte technique, sans exposer l'ensemble des comptes
  de John. Préserver la correction des droits d'écriture du rôle ; un
  rôle historique ne confère pas automatiquement une autorité nouvelle.

### Audit transversal prévu — 31 décembre 2026

Le Principal demande de qualifier juridiquement et techniquement l'hébergement,
la confidentialité et le consentement des Usagers lorsque Platform V2 aura
suffisamment migré. Le jalon, son périmètre et ses critères sont définis dans
la [matrice de parité](LEPP_SURVEY_TO_INSEME_PARITY.md#jalon-transversal--audit-de-lhébergement-de-lintimité-et-du-consentement-décision-du-principal-31-décembre-2026)
(#59, en coordination avec #185 et #30). Les obligations déjà applicables et
les défauts constatés pendant la reprise des données restent à traiter sans
attendre ce jalon. Aucune modification du schéma ou des consentements par
cette inscription au plan.

### Récupération effective de la source — 30 décembre

Projet historique Kudocracy `opnotbjrbphwcezaqgim` : restauration
administrative depuis INACTIVE vers ACTIVE_HEALTHY ; accès SQL confirmé,
Data API REST toujours indisponible (HTTP 503 avec les clés publiques
anon et publishable). Ce n'est pas une réactivation du runtime Survey.
Projet cible JHN `ndiysuhzmztatpxbkezn` inchangé.

Inventaire SQL exact : 3 profils, 13 comptes Auth (11 anonymes, 2 comptes
avec email confirmé liés aux profils ; le troisième profil est IA),
2 consentements généraux version 1.0, 17 Wiki, 16 traces git_sync_log,
2 consultations actives (une locale, une nationale) et zéro réponse,
5 groupes, 4 appartenances, 9 posts, 1 commentaire, 1 réaction,
9 abonnements, 1 proposition, 1 vote, 2 tags, 1 association
proposition-tag et zéro délégation. 454 cortideri_items, 486 document_sources,
519 knowledge_chunks, 617 retrieval_chunks ; 1 collectivité,
1 municipal_transparency, 10 deadline_template, 15 legal_status_registry.
Un bucket public-documents contient un objet. Les 69 messages d'assemblée
et leur salle ne relèvent pas de la présente parité civique. La table
public.users source n'a pas de colonne email ; le lien Auth est donc
nécessaire. Cet inventaire décrit la source, non l'état actuel des imports.

### Reprise effective des comptes historiques — 31 décembre 2026

Les deux comptes personnels confirmés de Survey ont été repris dans JHN
par une transaction SQL atomique, précédée d'une exécution intégrale
annulée. La documentation Supabase
[Migration des utilisateurs Auth](https://supabase.com/kb/troubleshooting/migrating-auth-users-between-projects)
confirme la possibilité de conserver les empreintes des mots de passe
sans réutiliser les clés de signature du projet source.

La sélection porte exclusivement sur les deux comptes humains avec
identité email confirmée, mot de passe bcrypt et profil historique.
Le rapprochement de la cible avec la source a vérifié 2/2 correspondances
exactes : UUID Auth et UUID de l'identité email, adresse confirmée,
empreinte bcrypt, données de l'identité email, nom, dates, quartier,
intérêts et avatar du profil. Les conflits d'identifiants, d'adresses
et d'identités sont refusés avant écriture ; aucun compte existant
n'est écrasé.

Les deux profils techniques repris ont le rôle ordinaire user, sans
nouveau mandat, adhésion, Jumeau Personnel ou publication d'adresse.
Le marqueur metadata.survey_import conserve le projet et l'identifiant
source ainsi que les anciens rôle, visibilité et consentement comme
faits historiques ; il ne constitue pas une preuve d'autorité ni un
nouveau consentement. L'attribution publique antérieure doit rester restituable
selon sa provenance dans les archives et contributions reprises.
La nouvelle inscription publique suit le contrat #30
(platform-public-v1, migration 20261230224537).

Les sessions, clés de signature, jetons de récupération et autorisations
OAuth de l'ancien projet n'ont pas été transférés. Une identité Facebook
historique reste dans la source ; la reprise porte sur la connexion
email/mot de passe. Les onze comptes anonymes ne sont pas repris en tant
qu'Usagers. Le troisième profil, acteur IA sans compte Auth, reste dans
Survey : aucune référence à cet acteur n'a été retrouvée dans les
Wiki, publications, groupes, appartenances, propositions, votes,
commentaires, réactions ou abonnements. Pas de compte humain fictif
ni de nouveau registre pour ce profil.

La relecture après commit SQL vérifie deux comptes et profils repris,
aucune session ni participation civique nouvelle, aucun rôle privilégié
ni instance personnelle acquise. La tentative de recette HTTP Auth
sur un compte synthétique a été arrêtée par un contrôle du fournisseur
de l'outil ; les lignes et sessions de test ont été supprimées et leur
absence vérifiée. La connexion réelle reste à qualifier, sans demander
ni manipuler les mots de passe des personnes. Les secrets et les données
nominatives n'ont pas été écrits dans Git. La source n'a pas été modifiée.

### Reprise sociale complétée — 31 décembre

Réemploi de civic_social_import, sans migration de schéma : les six
lignes retenues pour un motif territorial ont été importées dans Corte
(A Meza Vuci, son appartenance, Première publication !, commentaire,
réaction et abonnement). Relecture par empreinte des lignes source :
28/29 identiques (5 groupes, 9 posts, 4 appartenances, 1 commentaire,
1 réaction, 8 abonnements), toutes dans Corte. Le dernier abonnement
référence un post absent de Survey ; il reste dans la source, sans
fabrication de cible. Aucun changement de rôle ni nouveau compte.

### Reprise et réconciliation

1. Préserver une source récupérable à accès approprié et une provenance
   stable (projet, table, identifiant, version/dates et empreinte quand utile).
   Distinguer les données déjà publiques, celles dont la visibilité doit
   être réconciliée et les secrets instrumentaux. Aucun dump nominatif
   dans Git public.
2. Réconcilier identifiants historiques, comptes Auth existants et
   représentations situées ; pas d'écrasement d'un UUID en conflit,
   pas d'adhésion, mandat, qualification électorale ou Act COP inventé.
   L'import est un événement nouveau ; le fait historique garde date
   et attribution d'origine.
3. Réutiliser les contrats actifs : #32 Wiki Git-first, #207
   profil/portefeuille/social, #208 consultations, #201 Kudocracy,
   #209 missions/projets, #11 Ophélia, #185 hébergement/isolation.
   Les anciens schémas ne sont pas automatiquement les contrats cibles.
   Pour chaque ensemble vérifier compte exact, intégrité des références,
   conservation des valeurs, idempotence et restitution fonctionnelle.
4. Mesurer séparément disponibilité, reprise qualifiée et accessibilité
   dans la plateforme nationale. Les fixtures et une route HTTP seule
   ne suffisent pas à établir la parité.

Le script historique `scripts/migrate-survey-to-pertitellu.js` est une
bibliothèque de transformations candidates, pas un exportateur/importateur
opérationnel. Son CLI n'effectue aucune mutation. Les transformations
utilisent un rattachement unique pour le lot Survey et ne fabriquent ni
date d'origine ni vote neutre pour une valeur inconnue.

## Plan historique (septembre 2026, supplanté par l'orientation ci-dessus)

> **Cadre** : Migration _one-shot_ de la production historique Survey (`opnotbjrbphwcezaqgim`) et
> des actifs spécifiques `lepp.fr` vers la plateforme Inseme hébergée sur la base Supabase d''Agent
> John (`ndiysuhzmztatpxbkezn`).

---

## 1. Périmètre & Typologie des Données

### A. Données GitHub (Continuité de référence)

- **Nature** : Dépôts de code, historiques de commits, Markdown de documentation et de briques.
- **Stratégie** : Aucun déplacement de données nécessaire. La table `git_sync_log` et le module
  `wikiFederation.js` continuent de pointer directement vers les URLs et hashes canoniques de
  GitHub.

---

### B. Données Supabase (Base relationnelle & Stockage Blobs)

- **Source** : Projet Supabase legacy `opnotbjrbphwcezaqgim`.
- **Cible** : Projet Supabase Agent John `ndiysuhzmztatpxbkezn`, sous
  `instance_id = '00000000-0000-0000-0000-000000000010'` (`pertitellu-corte`).

#### 1. Tables SQL Relationnelles :

| Table Source                       | Table Cible Inseme                        | Stratégie de Transformation                                                                                                                                  |
| :--------------------------------- | :---------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public.users`                     | `public.users`                            | Conservation stricte des UUID `id`, synchronisation avec `auth.users`, préservation des consentements RGPD et rôles.                                         |
| `public.wiki_pages`                | `public.wiki_pages`                       | Injection sous `instance_id = pertitellu-corte`, génération des tokens FTS français via trigger, conservation de `slug`, `author_id`, `summary`, `metadata`. |
| `public.propositions`              | `public.propositions`                     | Migration avec `instance_id = pertitellu-corte`, statut (`active`, `closed`, `draft`), conservation des UUIDs.                                               |
| `public.tags` & `proposition_tags` | `public.tags` & `public.proposition_tags` | Migration des catégories thématiques et associations.                                                                                                        |
| `public.votes`                     | `public.votes`                            | Import des votes directs avec déduplication stricte `(user_id, proposition_id)`.                                                                             |
| `public.delegations`               | `public.delegations`                      | Import des délégations liquides avec validation `delegator_id <> delegate_id`.                                                                               |
| `public.acte` & `demande_admin`    | `public.acte` & `public.demande_admin`    | Actes municipaux et dossiers administratifs de Corte.                                                                                                        |
| `public.posts` & `comments`        | `public.posts` & `public.comments`        | Fils de discussion et commentaires du café citoyen.                                                                                                          |

#### 2. Storage Buckets :

| Bucket Source                  | Destination / Équivalent Cible                         | Volume & Contenu                                                         |
| :----------------------------- | :----------------------------------------------------- | :----------------------------------------------------------------------- |
| `wiki-content` / `wiki-images` | Bucket `wiki-content` sur `ndiysuhzmztatpxbkezn`       | Images et illustrations des fiches Wiki.                                 |
| `documents` / `proofs`         | Bucket `proofs` + miroir local `public/docs/officiel/` | 41 fichiers PDF originaux des délibérations et convocations (2023-2025). |
| `avatars`                      | Bucket `avatars`                                       | Photos de profil des utilisateurs.                                       |

---

### C. Données & Actifs Spécifiques à `lepp.fr` (Hors Supabase / GitHub)

1. **DNS & Reverse Proxy (Caddy / Let''s Encrypt)** :
   - Zone DNS `lepp.fr` et sous-domaines (`www.lepp.fr`).
   - Fragment Caddy configuré pour router le trafic vers le runtime Fracta Preview (port `8893`)
     puis production.
2. **Identité Visuelle & Métadonnées Statiques** :
   - Logo LePP, favicon SVG (`images/favicon.svg`), images de partage social OpenGraph
     (`images/og-image.png`).
3. **Corpus Documentaire Consolidé** :
   - Fiche d''identité communale : `apps/platform/public/docs/fiche_identité_corte.md` (40 Ko).
   - Corpus sémantique des conseils municipaux :
     `apps/platform/public/docs/conseils/conseil-consolidated.md` (503 Ko),
     `conseil-consolidated.semantic.json` (165 Ko).
   - Charte de transparence municipale et guide citoyen des actes.
4. **Paramétrage Vault & Identifiants Tiers** :
   - Contact email : `contact@lepp.fr`.
   - Coordonnées géographiques de Corte : `[42.3084, 9.1505]`, Code INSEE : `2B096`.
   - Facebook App ID / OAuth si applicables.

---

## 2. Procédure d''Exécution One-Shot

```mermaid
flowchart TD
    A[Phase 1 : Snapshot & Export Read-Only] --> B[Phase 2 : Transformation & Scoping instance_id]
    B --> C[Phase 3 : Injection SQL vers Base John ndiysuhzmztatpxbkezn]
    C --> D[Phase 4 : Synchronisation des Blobs Storage]
    D --> E[Phase 5 : Validation d'Intégrité & Test de Réconciliation]
    E --> F[Phase 6 : Basculement DNS lepp.fr & Cutover Définitif]
```

1. **Snapshot Read-Only** :
   - L''ancien projet `opnotbjrbphwcezaqgim` est exporté en lecture seule (pg_dump / script
     d''extraction JSON).
2. **Scoping & Re-mappage** :
   - Ajout de la clé `instance_id = '00000000-0000-0000-0000-000000000010'` sur toutes les entités.
   - Validation de non-collision avec les Digital Twins existants de John.
3. **Chargement dans la base d''Agent John** :
   - Exécution du script de chargement avec contrôle d''intégrité des clés étrangères.
4. **Validation sémantique & Replay** :
   - Vérification que la consultation des propositions, du Wiki et des votes fonctionne
     immédiatement sous l''interface Inseme.
5. **Basculement DNS** :
   - Modification de l''enregistrement A/CNAME de `lepp.fr` vers le serveur Fracta/Inseme.
