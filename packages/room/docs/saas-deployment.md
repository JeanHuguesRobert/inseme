---
title: 'Inseme v3.0 : Déploiement SaaS & Stockage R2'
author: Jean Hugues Noël Robert, baron Mariani
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
date: '2026-09-15'
last_modified_at: '2026-12-31'
version: '0.1'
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

# Inseme v3.0 : Déploiement SaaS & Stockage R2

**Actualisation du 31 décembre 2026 :** les instructions Netlify ci-dessous concernent le profil SaaS historique, pas la production courante. Fracta2/Caddy est notre serveur principal. Les fonctions portables restent des capacités du Compute Fabric.

Ce guide explique comment configurer Inseme pour un déploiement multi-tenant (SaaS) et comment utiliser Cloudflare R2 pour le stockage des archives et des messages vocaux.

## 🏢 Architecture Multi-Instances

Le système est conçu pour le déploiement de masse via **Kudocracy SaaS**. Chaque instance créée est totalement isolée :
- **Identification** : Chaque salle possède son propre `slug` unique dans la table `inseme_rooms`.
- **Isolation des Données** : Dans une architecture multi-tenant avancée, chaque instance peut pointer vers sa propre table `users` (ou profil), permettant une gestion souveraine des membres par chaque collectif ou commune.
- **Personnalité IA** : Ophélia adapte son comportement et son contexte en fonction de l'instance active.

### Configuration des Salles (`inseme_rooms`)
Assurez-vous d'avoir appliqué la migration `20251223020400_saas_rooms.sql` qui crée la table des salons et les politiques de sécurité (RLS) associées.

```sql
CREATE TABLE public.inseme_rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT UNIQUE NOT NULL,
    owner_id UUID REFERENCES auth.users(id),
    name TEXT NOT NULL,
    settings JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now()
);
```

## 2. Configuration Cloudflare R2

Inseme supporte nativement Cloudflare R2 pour le stockage des fichiers (PV, messages vocaux, snapshots). Si R2 n'est pas configuré, le système bascule automatiquement sur Supabase Storage.

### Avantages de R2
- Coût de stockage et de bande passante (egress) nul.
- Performance accrue via le réseau Cloudflare.
- Compatibilité S3 totale.

### Variables d'Environnement (Netlify/Edge)
Configurez les variables suivantes dans votre interface Netlify :

| Variable | Description |
| :--- | :--- |
| `R2_ACCOUNT_ID` | Votre ID de compte Cloudflare. |
| `R2_ACCESS_KEY_ID` | Clé d'accès API R2. |
| `R2_SECRET_ACCESS_KEY` | Clé secrète API R2. |
| `R2_PUBLIC_DOMAIN` | (Optionnel) Votre domaine personnalisé R2 (ex: `cdn.inseme.org`). |

### Activation côté Client
Pour activer l'upload vers R2, définissez cette variable dans votre `.env` de build :
```env
VITE_USE_R2=true
```

## 3. Déploiement des Edge Functions

Les fonctions Edge gèrent la logique intelligente (Ophélia) et les opérations de stockage sécurisées.

1.  **Ophélia (`/api/ophelia`)** : Gère les appels OpenAI et la médiation.
2.  **Upload (`/api/upload`)** : Gère l'upload vers R2 via le SDK AWS S3.
3.  **Sessions (`/api/sessions`)** : Analyse l'historique pour regrouper les messages par sessions.

### Déploiement Netlify
Les fonctions dans `src/netlify/edge-functions/` sont automatiquement détectées par Netlify si le fichier `netlify.toml` est présent à la racine.

```toml
[[edge_functions]]
  path = "/api/ophelia"
  function = "ophelia"

[[edge_functions]]
  path = "/api/upload"
  function = "upload"
```

## 4. Archivage des Procès-Verbaux (PV)

Chaque salon peut configurer son propre bucket de stockage dans ses réglages :
```json
{
  "storage_bucket": "mon-organisation-pv"
}
```
Si non spécifié, le bucket par défaut est `public-documents`.

## 5. Sécurité & RLS

Le trigger `handle_new_user` (migration `20251223150000_fix_guest_trigger_robust.sql`) assure que chaque utilisateur (invité ou membre) possède un profil public synchronisé. Cela est crucial pour que les messages soient correctement attribués dans les archives.
