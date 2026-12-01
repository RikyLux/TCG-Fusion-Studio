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

CREATE TABLE IF NOT EXISTS sprite_analysis_details (
  cache_key TEXT PRIMARY KEY REFERENCES sprite_analyses(cache_key) ON DELETE CASCADE,
  metadata  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_external_requests (
  job_id     TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_usage (
  id             TEXT PRIMARY KEY,
  provider       TEXT NOT NULL,
  operation      TEXT NOT NULL,
  actual_cost    REAL,
  cost_estimate  REAL,
  credits        REAL,
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS card_exports (
  id              INTEGER PRIMARY KEY,
  illustration_id TEXT NOT NULL REFERENCES illustrations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_card_exports_illustration ON card_exports(illustration_id);

CREATE TABLE IF NOT EXISTS training_samples (
  illustration_id TEXT PRIMARY KEY REFERENCES illustrations(id) ON DELETE CASCADE,
  permission      TEXT NOT NULL,
  instruction     TEXT NOT NULL,
  created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS training_datasets (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  manifest   TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lora_adapters (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  version     TEXT NOT NULL,
  kind        TEXT NOT NULL,
  checkpoint  TEXT NOT NULL,
  trigger     TEXT NOT NULL,
  weights_url TEXT NOT NULL,
  dataset_id  TEXT REFERENCES training_datasets(id),
  cost_usd    REAL,
  validation  TEXT,
  UNIQUE(name, version)
);

CREATE TABLE IF NOT EXISTS training_runs (
  id          TEXT PRIMARY KEY,
  dataset_id  TEXT NOT NULL REFERENCES training_datasets(id),
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL,
  version     TEXT NOT NULL,
  trigger     TEXT NOT NULL,
  steps       INTEGER NOT NULL,
  estimate    REAL NOT NULL,
  status      TEXT NOT NULL,
  request_id  TEXT,
  adapter_id  TEXT REFERENCES lora_adapters(id),
  error       TEXT,
  created_at  TEXT NOT NULL,
  submitted_at TEXT,
  UNIQUE(name, version)
);
`;
