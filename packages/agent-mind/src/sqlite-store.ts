import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CanonicalCharacter, AgentMindState, MatchEvent } from './types.js';
import { CanonicalCharacterSchema, PersistentArenaStore } from './canonical-storage.js';

export interface ArenaStorageEngine {
  readonly driver: 'node:sqlite' | 'json-atomic';
  upsertCharacter(char: CanonicalCharacter): CanonicalCharacter;
  listCharacters(): CanonicalCharacter[];
  upsertMind(mind: AgentMindState): void;
  getMind(mindId: string): AgentMindState | undefined;
  listMinds(): AgentMindState[];
  appendEvent(ev: MatchEvent): void;
  getEvents(matchId?: string): MatchEvent[];
  close(): void;
}

interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Array<Record<string, unknown>>;
  };
  close(): void;
}

/**
 * Phase 13: 生产级统一存储底座
 * - 优先使用 Node 22+ 原生零依赖 `node:sqlite` (DatabaseSync, WAL 模式)
 * - 若运行环境不支持 `node:sqlite`，自动无缝回退到原子落盘的 PersistentArenaStore
 */
export function createArenaStorage(dbFilePath: string): ArenaStorageEngine {
  try {
    const req = createRequire(import.meta.url);
    const mod = req('node:sqlite') as { DatabaseSync?: new (p: string) => SqliteDatabaseLike };
    if (mod && typeof mod.DatabaseSync === 'function') {
      const dir = path.dirname(dbFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const db = new mod.DatabaseSync(dbFilePath);
      db.exec(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS characters (
          character_id TEXT PRIMARY KEY,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS minds (
          mind_id TEXT PRIMARY KEY,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS match_events (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          event_id TEXT NOT NULL,
          match_id TEXT NOT NULL,
          frame INTEGER NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_match_events_match ON match_events(match_id, seq);
      `);

      const upsertCharStmt = db.prepare(
        `INSERT INTO characters(character_id, payload, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(character_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`
      );
      const listCharStmt = db.prepare(`SELECT payload FROM characters ORDER BY updated_at DESC`);
      const upsertMindStmt = db.prepare(
        `INSERT INTO minds(mind_id, payload, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(mind_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`
      );
      const getMindStmt = db.prepare(`SELECT payload FROM minds WHERE mind_id = ?`);
      const listMindStmt = db.prepare(`SELECT payload FROM minds ORDER BY updated_at DESC`);
      const insertEvStmt = db.prepare(
        `INSERT INTO match_events(event_id, match_id, frame, payload) VALUES (?, ?, ?, ?)`
      );
      const getEvAllStmt = db.prepare(`SELECT payload FROM match_events ORDER BY seq ASC LIMIT 2000`);
      const getEvByMatchStmt = db.prepare(
        `SELECT payload FROM match_events WHERE match_id = ? ORDER BY seq ASC LIMIT 2000`
      );

      return {
        driver: 'node:sqlite',
        upsertCharacter(char: CanonicalCharacter): CanonicalCharacter {
          const valid = CanonicalCharacterSchema.parse(char);
          upsertCharStmt.run(valid.characterId, JSON.stringify(valid), new Date().toISOString());
          return valid;
        },
        listCharacters(): CanonicalCharacter[] {
          return listCharStmt.all().map((r) => JSON.parse(String(r.payload)) as CanonicalCharacter);
        },
        upsertMind(mind: AgentMindState): void {
          upsertMindStmt.run(mind.mindId, JSON.stringify(mind), new Date().toISOString());
        },
        getMind(mindId: string): AgentMindState | undefined {
          const row = getMindStmt.get(mindId);
          return row ? (JSON.parse(String(row.payload)) as AgentMindState) : undefined;
        },
        listMinds(): AgentMindState[] {
          return listMindStmt.all().map((r) => JSON.parse(String(r.payload)) as AgentMindState);
        },
        appendEvent(ev: MatchEvent): void {
          insertEvStmt.run(ev.eventId, ev.matchId, ev.frame, JSON.stringify(ev));
        },
        getEvents(matchId?: string): MatchEvent[] {
          const rows = matchId ? getEvByMatchStmt.all(matchId) : getEvAllStmt.all();
          return rows.map((r) => JSON.parse(String(r.payload)) as MatchEvent);
        },
        close(): void {
          db.close();
        },
      };
    }
  } catch {
    // Fall back gracefully to atomic JSON store
  }

  const jsonPath = dbFilePath.endsWith('.sqlite')
    ? dbFilePath.replace(/\.sqlite$/, '.json')
    : dbFilePath;
  const fallback = new PersistentArenaStore(jsonPath);
  const mindIds = new Set<string>();
  return {
    driver: 'json-atomic',
    upsertCharacter: (c) => fallback.upsertCharacter(c),
    listCharacters: () => fallback.listCharacters(),
    upsertMind: (m) => {
      mindIds.add(m.mindId);
      fallback.upsertMind(m);
    },
    getMind: (id) => fallback.getMind(id),
    listMinds: () => [...mindIds].map((id) => fallback.getMind(id)).filter((x): x is AgentMindState => Boolean(x)),
    appendEvent: (ev) => fallback.appendEvent(ev),
    getEvents: (mId) => fallback.getEvents(mId),
    close: () => {
      fallback.save();
    },
  };
}
