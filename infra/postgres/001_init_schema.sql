-- Agent Arena Milestone 4: 生产级 PostgreSQL 持久化 Schema
-- 涵盖角色 DNA 档案、俱乐部 5 槽位、幂等键、开放游戏注册表、赛前战术锦囊、外部 Agent 网关与对局战绩

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. 角色永久 DNA 档案表（DNA 不可变，带 Ed25519/HMAC 签名与 key_id）
CREATE TABLE IF NOT EXISTS characters (
  character_id        VARCHAR(64) PRIMARY KEY,
  owner_id            VARCHAR(64) NOT NULL,
  codename            VARCHAR(32) NOT NULL,
  pool                VARCHAR(16) NOT NULL CHECK (pool IN ('casual', 'ranked')),
  schema_version      VARCHAR(16) NOT NULL,
  generator_version   VARCHAR(16) NOT NULL,
  char_seed           VARCHAR(128) NOT NULL,
  dna_json            JSONB NOT NULL,
  identity_json       JSONB NOT NULL,
  signature_alg       VARCHAR(24) NOT NULL,
  signature_key_id    VARCHAR(64) NOT NULL,
  signature_value     TEXT NOT NULL,
  retired             BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_characters_owner ON characters(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_characters_pool ON characters(owner_id, pool) WHERE retired = FALSE;

-- 2. 俱乐部 5 槽位阵容表（每个玩家每个赛季最多 5 个现役槽位）
CREATE TABLE IF NOT EXISTS roster_slots (
  owner_id            VARCHAR(64) NOT NULL,
  slot_index          SMALLINT NOT NULL CHECK (slot_index BETWEEN 0 AND 4),
  character_id        VARCHAR(64) NOT NULL REFERENCES characters(character_id) ON DELETE RESTRICT,
  season_locked       BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, slot_index),
  UNIQUE (owner_id, character_id)
);

-- 3. 复合幂等键表（owner_id + idempotency_key 唯一，防并发重放与跨用户冲突）
CREATE TABLE IF NOT EXISTS idempotency_records (
  owner_id            VARCHAR(64) NOT NULL,
  idempotency_key     VARCHAR(128) NOT NULL,
  request_hash        CHAR(64) NOT NULL,
  response_json       JSONB NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at          TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (owner_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_expires ON idempotency_records(expires_at);

-- 4. 开放平台游戏注册表（GameManifest + 一键下架 takedown + 社区防刷分约束）
CREATE TABLE IF NOT EXISTS game_manifests (
  game_id                     VARCHAR(64) PRIMARY KEY,
  version                     VARCHAR(32) NOT NULL,
  display_name                VARCHAR(64) NOT NULL,
  developer_id                VARCHAR(64) NOT NULL,
  trust_tier                  VARCHAR(24) NOT NULL CHECK (trust_tier IN ('official', 'certified_ugc', 'community_ugc')),
  genre                       VARCHAR(32) NOT NULL,
  supported_control_modes     JSONB NOT NULL,
  stat_weights_hint           JSONB NOT NULL,
  allow_official_career_write BOOLEAN NOT NULL DEFAULT FALSE,
  original_content_attested   BOOLEAN NOT NULL DEFAULT FALSE,
  moderation_status           VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (moderation_status IN ('active', 'restricted', 'takedown')),
  takedown_reason             TEXT,
  manifest_json               JSONB NOT NULL,
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- 硬约束：社区 UGC 游戏绝对禁止写入官方生涯总榜
  CONSTRAINT chk_community_no_official_write CHECK (
    NOT (trust_tier = 'community_ugc' AND allow_official_career_write = TRUE)
  ),
  -- 硬约束：上线活跃游戏必须签署原创内容承诺
  CONSTRAINT chk_active_must_attest CHECK (
    NOT (moderation_status = 'active' AND original_content_attested = FALSE)
  )
);

-- 5. 第二层 AI：MCP 赛前自然语言战术锦囊（仅存消毒后的结构化白名单指令）
CREATE TABLE IF NOT EXISTS tactical_playbooks (
  playbook_id         VARCHAR(64) PRIMARY KEY,
  owner_id            VARCHAR(64) NOT NULL,
  character_id        VARCHAR(64) NOT NULL REFERENCES characters(character_id) ON DELETE CASCADE,
  game_id             VARCHAR(64) NOT NULL,
  safe_summary        VARCHAR(200) NOT NULL,
  directives_json     JSONB NOT NULL,
  active              BOOLEAN NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_playbooks_char_game ON tactical_playbooks(character_id, game_id) WHERE active = TRUE;

-- 6. 第三层 AI：外部自带 Agent（BYO-Agent）Webhook 端点注册表
CREATE TABLE IF NOT EXISTS external_agent_endpoints (
  endpoint_id         VARCHAR(64) PRIMARY KEY,
  owner_id            VARCHAR(64) NOT NULL,
  display_badge       VARCHAR(32) NOT NULL,
  webhook_url         TEXT NOT NULL,
  signing_secret_hash CHAR(64) NOT NULL,
  sync_mode           VARCHAR(16) NOT NULL CHECK (sync_mode IN ('sync_turn', 'async_realtime', 'both')),
  timeout_ms          INTEGER NOT NULL DEFAULT 1500 CHECK (timeout_ms BETWEEN 300 AND 2000),
  enabled             BOOLEAN NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. 权威对局战绩与回放索引表（区分赛制与官方/UGC 隔离）
CREATE TABLE IF NOT EXISTS match_records (
  match_id            VARCHAR(64) PRIMARY KEY,
  game_id             VARCHAR(64) NOT NULL REFERENCES game_manifests(game_id),
  ruleset_version     VARCHAR(16) NOT NULL,
  decision_mode       VARCHAR(24) NOT NULL CHECK (decision_mode IN ('utility_only', 'hybrid_llm', 'byo_agent', 'human_mixed')),
  official_career     BOOLEAN NOT NULL DEFAULT FALSE,
  participants_json   JSONB NOT NULL,
  winner_slot         VARCHAR(16) NOT NULL,
  total_turns         INTEGER NOT NULL,
  final_state_hash    VARCHAR(64) NOT NULL,
  replay_uri          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matches_game_time ON match_records(game_id, created_at DESC);
