/**
 * Schema logico (sezione 6 della specifica). Le immagini vivono sul filesystem,
 * il database conserva solo percorsi relativi e metadati.
 */
export const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS pokemon (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  name_prefix  TEXT,
  name_suffix  TEXT,
  sprite_file  TEXT,
  source       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pokemon_sources (
  source       TEXT NOT NULL,
  id           INTEGER NOT NULL,
  name         TEXT NOT NULL,
  name_prefix  TEXT,
  name_suffix  TEXT,
  sprite_file  TEXT,
  PRIMARY KEY (source, id)
);

CREATE TABLE IF NOT EXISTS fusion_sprites (
  id           TEXT PRIMARY KEY,            -- es. "12.45" oppure "12.45b"
  head_id      INTEGER NOT NULL REFERENCES pokemon(id),
  body_id      INTEGER NOT NULL REFERENCES pokemon(id),
  variant      TEXT NOT NULL DEFAULT '',    -- '' = sprite principale
  file         TEXT NOT NULL,
  artists      TEXT,                        -- JSON string[] oppure NULL se non disponibile
  source       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fusion_sprites_pair ON fusion_sprites(head_id, body_id);

CREATE TABLE IF NOT EXISTS fusiondex_entries (
  head_id      INTEGER NOT NULL,
  body_id      INTEGER NOT NULL,
  name         TEXT NOT NULL,
  primary_variant TEXT,
  PRIMARY KEY (head_id, body_id)
);

CREATE TABLE IF NOT EXISTS ideas (
  id           TEXT PRIMARY KEY,
  head_id      INTEGER NOT NULL,
  body_id      INTEGER NOT NULL,
  sprite_id    TEXT NOT NULL REFERENCES fusion_sprites(id),
  title        TEXT NOT NULL,
  mode         TEXT NOT NULL,               -- 'auto' | 'custom'
  direction    TEXT NOT NULL,               -- JSON ArtDirection
  variants     TEXT NOT NULL,               -- JSON ('creative' | 'guided')[]
  providers    TEXT NOT NULL,               -- JSON ProviderId[]
  quantity     INTEGER NOT NULL,
  concepts     TEXT,                        -- JSON concept autonomi per la modalità auto
  request_key  TEXT UNIQUE,                 -- idempotenza: doppio click non duplica
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id                TEXT PRIMARY KEY,
  idea_id           TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
  kind              TEXT NOT NULL,          -- 'generate' | 'edit' | 'regenerate'
  variant           TEXT NOT NULL,          -- 'creative' | 'guided'
  provider          TEXT NOT NULL,
  model             TEXT NOT NULL,
  prompt            TEXT NOT NULL,
  prompt_version    TEXT NOT NULL,
  refs              TEXT NOT NULL,          -- JSON: riferimenti immagine usati, in ordine
  params            TEXT NOT NULL,          -- JSON parametri originali (direction, concept, edit...)
  parent_illustration_id TEXT,
  status            TEXT NOT NULL,          -- queued | running | completed | failed | cancelled
  cancel_requested  INTEGER NOT NULL DEFAULT 0,
  attempts          INTEGER NOT NULL DEFAULT 0,
  max_attempts      INTEGER NOT NULL,
  error             TEXT,
  idempotency_key   TEXT NOT NULL UNIQUE,
  cost_estimate     REAL,
  run_after         TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  started_at        TEXT,
  finished_at       TEXT,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, run_after);
CREATE INDEX IF NOT EXISTS idx_jobs_idea ON jobs(idea_id);

CREATE TABLE IF NOT EXISTS illustrations (
  id             TEXT PRIMARY KEY,
  job_id         TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  idea_id        TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
  file           TEXT NOT NULL,
  width          INTEGER,
  height         INTEGER,
  version        INTEGER NOT NULL,
  parent_id      TEXT REFERENCES illustrations(id),
  lineage_id     TEXT NOT NULL,             -- radice della catena di versioni
  review_status  TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  metadata       TEXT NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_illustrations_idea ON illustrations(idea_id);

CREATE TABLE IF NOT EXISTS sprite_analyses (
  id             TEXT PRIMARY KEY,
  cache_key      TEXT NOT NULL UNIQUE,      -- hash(sprite, count, prompt_version, model)
  sprite_id      TEXT NOT NULL,
  model          TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  concept_count  INTEGER NOT NULL,
  result         TEXT NOT NULL,             -- JSON validato
  attempts       INTEGER NOT NULL,
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);
`;
