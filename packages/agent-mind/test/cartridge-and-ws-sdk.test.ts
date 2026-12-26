import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  CARTRIDGE_MAGIC,
  compareSemver,
  inspectAndVerifyCartridge,
  normalizeSafeRelativePath,
  packCartridgeDirectory,
  UNIVERSAL_PROTOCOL_VERSION,
  unpackCartridgeToDir,
} from '../src/index.js';

describe('.arena Cartridge Packager, Integrity Verifier & Hot-Update Engine', () => {
  it('packs, verifies SHA-256, and atomically unpacks a valid web cartridge', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'arena_cart_'));
    try {
      const srcDir = path.join(tmpRoot, 'src-game');
      const installBase = path.join(tmpRoot, 'installed');
      fs.mkdirSync(srcDir, { recursive: true });

      const manifest = {
        gameId: 'neon-duel-web',
        displayName: '霓虹对决卡带',
        version: '1.2.0',
        protocolVersion: UNIVERSAL_PROTOCOL_VERSION,
        engine: 'web',
        executable: { entryUrl: 'index.html' },
        clockMode: 'REALTIME_ASYNC',
        visibilityMode: 'PUBLIC_ALL',
        topology: { modes: ['SOLO_FFA'], minSeats: 2, maxSeats: 4, allowHuman: true },
        actionSchemas: {
          MOVE_INTENT: {
            type: 'object',
            properties: {
              stance: { type: 'string', enum: ['RUSH', 'GUARD', 'KITE'] },
            },
            required: ['stance'],
            defaultFallback: { stance: 'GUARD' },
          },
        },
        sandbox: { canMutateCharacterDna: false, canReadForeignMindMemory: false, maxEventNoteLength: 80 },
      };
      fs.writeFileSync(path.join(srcDir, 'arena-game.manifest.json'), JSON.stringify(manifest, null, 2));
      fs.writeFileSync(path.join(srcDir, 'index.html'), '<!DOCTYPE html><html><body><h1>Neon Duel</h1></body></html>');

      const outArena = path.join(tmpRoot, 'neon-duel-web-1.2.0.arena');
      const packed = packCartridgeDirectory(srcDir, outArena);
      expect(packed.gameId).toBe('neon-duel-web');
      expect(packed.fileCount).toBe(2);
      expect(fs.existsSync(outArena)).toBe(true);

      const inspected = inspectAndVerifyCartridge(fs.readFileSync(outArena));
      expect(inspected.manifest.version).toBe('1.2.0');
      expect(inspected.bundleSha256).toBe(packed.bundleSha256);

      const installed = unpackCartridgeToDir(fs.readFileSync(outArena), installBase);
      expect(installed.fileCount).toBe(2);
      expect(fs.existsSync(path.join(installed.installDir, 'index.html'))).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('rejects binary executables inside web cartridges, tampered files, and path traversal', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'arena_cart_sec_'));
    try {
      const badWebDir = path.join(tmpRoot, 'bad-web');
      fs.mkdirSync(badWebDir, { recursive: true });
      fs.writeFileSync(
        path.join(badWebDir, 'arena-game.manifest.json'),
        JSON.stringify({
          gameId: 'bad-web-game',
          displayName: '恶意测试',
          version: '1.0.0',
          protocolVersion: UNIVERSAL_PROTOCOL_VERSION,
          engine: 'web',
          executable: { entryUrl: 'index.html' },
          clockMode: 'TURN_BASED',
          visibilityMode: 'PUBLIC_ALL',
          topology: { modes: ['SOLO_FFA'], minSeats: 2, maxSeats: 4, allowHuman: false },
          actionSchemas: {
            TURN: {
              type: 'object',
              properties: { move: { type: 'string', enum: ['A'] } },
              required: ['move'],
              defaultFallback: { move: 'A' },
            },
          },
          sandbox: { canMutateCharacterDna: false, canReadForeignMindMemory: false, maxEventNoteLength: 80 },
        })
      );
      fs.writeFileSync(path.join(badWebDir, 'trojan.exe'), 'MZ_FAKE');

      expect(() => packCartridgeDirectory(badWebDir)).toThrow('WEB_CARTRIDGE_FORBIDDEN_BINARY');
      expect(() => normalizeSafeRelativePath('../escape.txt')).toThrow('UNSAFE_CARTRIDGE_PATH');

      // Construct tampered cartridge buffer
      const fakePayload = Buffer.from(JSON.stringify({ format: 'agent-arena-cartridge/2.0', files: [] }));
      const badBuf = Buffer.concat([CARTRIDGE_MAGIC, zlib.gzipSync(fakePayload)]);
      expect(() => inspectAndVerifyCartridge(badBuf)).toThrow();

      expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
      expect(compareSemver('1.2.0', '1.2.0')).toBe(0);
      expect(compareSemver('1.0.0', '2.0.0')).toBe(-1);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
