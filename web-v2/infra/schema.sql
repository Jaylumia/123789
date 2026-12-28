-- Agent Arena Web Platform (TapTap-style Browser AI Game Portal)
-- Normalized PostgreSQL 16 Schema (Stage 1-4)

CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  email           TEXT UNIQUE NOT NULL,
  username        TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'PLAYER',
  credits         INTEGER NOT NULL DEFAULT 500,
  byok_enc_json   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS characters (
  id              TEXT PRIMARY KEY,
  owner_user_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  codename        TEXT NOT NULL,
  mbti            TEXT NOT NULL,
  genes_json      JSONB NOT NULL,
  axes_json       JSONB NOT NULL,
  speech_style    TEXT NOT NULL DEFAULT '',
  quirk           TEXT NOT NULL DEFAULT '',
  color_hex       TEXT NOT NULL DEFAULT '#38bdf8',
  is_public       BOOLEAN NOT NULL DEFAULT TRUE,
  clones_count    INTEGER NOT NULL DEFAULT 0,
  likes_count     INTEGER NOT NULL DEFAULT 0,
  elo_rating      INTEGER NOT NULL DEFAULT 1200,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS games (
  game_id         TEXT PRIMARY KEY,
  display_name    TEXT NOT NULL,
  category        TEXT NOT NULL DEFAULT 'ACTION',
  version         TEXT NOT NULL DEFAULT '1.0.0',
  description     TEXT NOT NULL DEFAULT '',
  cover_emoji     TEXT NOT NULL DEFAULT '🎮',
  entry_url       TEXT NOT NULL,
  min_slots       INTEGER NOT NULL DEFAULT 2,
  max_slots       INTEGER NOT NULL DEFAULT 8,
  default_tier    TEXT NOT NULL DEFAULT 'fast',
  author_user_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  is_official     BOOLEAN NOT NULL DEFAULT FALSE,
  sandbox_csp     TEXT NOT NULL,
  play_count      INTEGER NOT NULL DEFAULT 0,
  manifest_json   JSONB NOT NULL,
  published_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  match_id        TEXT PRIMARY KEY,
  room_id         TEXT NOT NULL,
  game_id         TEXT NOT NULL,
  winner          TEXT,
  duration_sec    REAL NOT NULL DEFAULT 0,
  summary_json    JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS decision_logs (
  id              TEXT PRIMARY KEY,
  match_id        TEXT NOT NULL,
  game_id         TEXT NOT NULL,
  seat_index      INTEGER NOT NULL,
  codename        TEXT NOT NULL,
  mbti            TEXT NOT NULL DEFAULT '',
  persona         TEXT NOT NULL DEFAULT '',
  source          TEXT NOT NULL,
  model           TEXT NOT NULL,
  brain_tier      TEXT NOT NULL DEFAULT 'fast',
  latency_ms      INTEGER NOT NULL DEFAULT 0,
  ttft_ms         INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'ADOPTED',
  non_speech_reason TEXT,
  trigger_event   TEXT NOT NULL DEFAULT '',
  trigger_detail  TEXT NOT NULL DEFAULT '',
  act             TEXT NOT NULL DEFAULT '',
  target          TEXT NOT NULL DEFAULT '',
  say             TEXT NOT NULL DEFAULT '',
  is_ai_to_ai     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_decision_logs_match ON decision_logs(match_id, created_at);

CREATE TABLE IF NOT EXISTS combat_events (
  id              TEXT PRIMARY KEY,
  match_id        TEXT NOT NULL,
  game_id         TEXT NOT NULL,
  event_type      TEXT NOT NULL,
  actor           TEXT NOT NULL,
  target          TEXT,
  detail          TEXT NOT NULL DEFAULT '',
  meta_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_combat_events_match ON combat_events(match_id, created_at);

CREATE TABLE IF NOT EXISTS relationships (
  observer_name   TEXT NOT NULL,
  subject_name    TEXT NOT NULL,
  trust           INTEGER NOT NULL DEFAULT 0,
  resentment      INTEGER NOT NULL DEFAULT 0,
  evidence_count  INTEGER NOT NULL DEFAULT 0,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (observer_name, subject_name)
);

CREATE TABLE IF NOT EXISTS billing_ledger (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL,
  mode            TEXT NOT NULL,
  model           TEXT NOT NULL,
  credits_delta   INTEGER NOT NULL,
  tokens_used     INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blind_evals (
  id              TEXT PRIMARY KEY,
  match_id        TEXT NOT NULL,
  speaker_alias   TEXT NOT NULL,
  actual_source   TEXT NOT NULL,
  guessed_source  TEXT NOT NULL,
  human_score     INTEGER NOT NULL DEFAULT 4,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
