---
title: Cortideri Ingestion Script
author: Jean Hugues Noël Robert, baron Mariani
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
date: '2026-09-15'
last_modified_at: '2026-09-15'
version: '0.1'
status: working-paper
license: CC BY-SA 4.0
language: en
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

# Cortideri Ingestion Script

## Parked collection — 2026-12-23

The Principal decided to defer fresh Corti d'Eri scraping rather than maintain
Cheerio and its vulnerable transitive dependency graph. The three historical
Corte agenda/map/news crawlers (each duplicated in platform and brique-communes)
are parked alongside it because they also import Cheerio and have no identified
scheduled consumer. Their original source and dependency manifest are preserved
at [Inseme 010a8ad](https://github.com/JeanHuguesRobert/inseme/tree/010a8ad205708be2dc95fc20ccb38eae1dd81db7).

Restore only the collectors that are useful when collection resumes, and qualify
a maintained parser and a clean dependency graph then. Existing collected
records, sources, database schema and downstream ingestion remain unchanged.
There is no active scraping command or compatibility wrapper.

## What it does

Transforms `cortideri_items` into `knowledge_chunks` with:

1. **Intelligent Chunking**: Splits articles >1500 tokens by paragraphs
2. **Vector Embeddings**: Generates embeddings using OpenAI `text-embedding-3-small` (batched for
   efficiency)
3. **Deduplication**: Uses `text_hash` to avoid duplicate chunks
4. **Document Tracking**: Creates/updates `document_sources` entries
5. **Idempotency**: Re-running the script only processes changed articles

## Prerequisites

- ✅ Migration `001_rag_infrastructure.sql` applied
- ✅ `OPENAI_API_KEY` in `.env` or configured via vault (see `docs/CONFIGURATION_VAULT.md`)
- Existing `cortideri_items` records (the historical scraper is currently parked).

## Usage

```bash
node scripts/ingest_cortideri_chunks.js
```

## What happens

For each article in `cortideri_items`:

1. **Check if changed**: Compare `content_hash` in `document_sources`
2. **Skip if unchanged**: Idempotent behavior
3. **Chunk the article**:
   - ≤1500 tokens → 1 chunk
   - \>1500 tokens → Split by paragraphs
4. **Generate embeddings**: OpenAI API call for each chunk
5. **Insert into `knowledge_chunks`**: With deduplication via `text_hash`
6. **Update `synced_at`**: Mark article as processed

## Output example

```
📄 Processing: Mairie de Corte – Conseil Municipal de Toussaint Pierucci
  Source created: cortideri:10657
  📦 Chunks: 3
  🔹 Chunk 1/3: queued for embedding
  🔹 Chunk 2/3: queued for embedding
  🔹 Chunk 3/3: queued for embedding
    Processing 1 embedding batch(es)...
    Batch 1/1: 3 chunks
    Generating embeddings for 3 chunks...
    Inserting 3 chunks...
    Total inserted: 3 chunks
  ✅ Done (3/3 new chunks)
```

## Cost estimation

- **Embeddings**: ~$0.00002 per 1000 tokens
- **454 articles** × ~1000 tokens avg = ~$0.01 total

## Troubleshooting

### Error: "vector type not found"

→ Run migration to enable `pgvector` extension

### Error: "OPENAI_API_KEY not found"

→ Add to `.env` file or configure via the vault system (see `docs/CONFIGURATION_VAULT.md`)

### Chunks not appearing

→ Check `knowledge_chunks` table:

```sql
SELECT COUNT(*) FROM knowledge_chunks;
```

## Next steps

After ingestion:

1. Verify chunks: `SELECT * FROM knowledge_chunks LIMIT 10;`
2. Test vector search
3. Update chatbot to use RAG
