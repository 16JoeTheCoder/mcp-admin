---
name: d1-sqlite-edge-migrations
description: How to change a Cloudflare D1 (SQLite) schema in production without losing data. Use when writing migrations, seeds or bulk imports for D1.
---

# D1 and SQLite migrations at the edge

D1 is SQLite behind an HTTP API. Its rules are SQLite's rules plus a few platform limits. Most data loss comes from treating it like Postgres.

## Migration files

- One numbered file per change in `migrations/` (`0004_add_cooldown.sql`). Never edit a file that has been applied anywhere; add a new one.
- `wrangler d1 migrations apply <db> --local` first, then `--remote`. The `d1_migrations` table records what ran, so a failed file can be fixed and re-applied.
- Keep migrations additive: new tables, new nullable columns, new indexes. Removing or renaming waits until no deployed code reads the old shape.

## What SQLite cannot do in place

- There is no `ADD COLUMN IF NOT EXISTS`. Check the schema history (or `PRAGMA table_info(t)`) and only write the `ALTER` you need.
- `ADD COLUMN` cannot add a `PRIMARY KEY` or `UNIQUE` column, and a `NOT NULL` column needs a constant `DEFAULT`.
- To change a constraint or type, use the rebuild pattern: create `t_new`, `INSERT INTO t_new SELECT … FROM t`, `DROP TABLE t`, `ALTER TABLE t_new RENAME TO t`, then recreate indexes. Copy every column explicitly, including encrypted secrets.
- Foreign keys are enforced on D1. Rebuild child tables after parents, or the copy fails.

## Platform limits that bite

- A single statement is capped at 100 KB of SQL. Bulk content (Markdown, JSON) must be split across statements or loaded through bound parameters from a Worker.
- Batches run in one transaction: if one statement fails, none apply. Use that for multi-table writes that must stay consistent.
- Large `IN (…)` lists hit the bound-parameter cap (100). Chunk them.

## Seeds

- Make seeds idempotent: `INSERT … ON CONFLICT(id) DO UPDATE SET …` or `INSERT OR IGNORE`. Running a seed twice must give the same result.
- Use stable, readable ids (`official:frontend-design`) so later seeds update rows instead of duplicating them.
- Keep generated seed SQL out of git when it contains third-party content; commit the generator instead.

## Hot paths

- Read paths should not write. Counters and status flags belong in a write that happens only on a state change, or in `ctx.waitUntil` after the response.
- Index every column used in a `WHERE` on a request path; check with `EXPLAIN QUERY PLAN`.

## Before you apply remotely

1. Applied cleanly to a fresh local DB and to a copy of production (`wrangler d1 export`).
2. Old and new Worker code both run against the new schema.
3. Seed re-run is a no-op.
4. You know the rollback: usually a new forward migration, not a restore.
