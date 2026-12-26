#!/usr/bin/env node
/**
 * Agent Arena 即时桌面启动器脚本（无需安装 Rust/Tauri 也能立刻以原生无边框桌面窗口启动！）
 * 1. 自动检查并拉起本地守护进程 platform-hub-server.mjs
 * 2. 自动探测系统 Edge / Chrome，挂载独立 --user-data-dir 隔离会话，确保以真正独立的无边框 --app= 桌面窗口启动
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.PORT || 8788);
const LOBBY_URL = `http://127.0.0.1:${PORT}/platform-lobby.html`;
const PROFILE_DIR = path.resolve(
  process.cwd(),
  process.env.ARENA_DESKTOP_PROFILE_DIR || '.agent-arena-desktop-profile'
);

async function isDaemonUp() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/games/status`);
    return r.ok;
  } catch {
    return false;
  }
}

function findChromiumBrowser() {
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      ]
    : process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        ]
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge'];

  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function main() {
  let daemonProc = null;
  if (!(await isDaemonUp())) {
    console.log('🚀 正在后台启动本地 Agent 守护进程 (platform-hub-server.mjs)...');
    daemonProc = spawn(process.execPath, ['platform-hub-server.mjs'], {
      cwd: process.cwd(),
      env: { ...process.env, PORT: String(PORT) },
      stdio: 'inherit',
    });
    for (let i = 0; i < 30; i++) {
      if (await isDaemonUp()) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  } else {
    console.log('✅ 本地 Agent 守护进程已在运行，直接复用。');
  }

  const browser = findChromiumBrowser();
  if (browser) {
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
    console.log(`🖥 正在以独立无边框桌面窗口模式启动：${LOBBY_URL}`);
    console.log(`📁 独立窗口会话目录：${PROFILE_DIR}`);
    const win = spawn(
      browser,
      [
        `--user-data-dir=${PROFILE_DIR}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--new-window',
        `--app=${LOBBY_URL}`,
        '--window-size=1440,900',
      ],
      {
        detached: true,
        stdio: 'ignore',
      }
    );
    win.unref();
  } else {
    console.log(`🌐 未探测到 Edge/Chrome，请手动在浏览器打开：${LOBBY_URL}`);
  }

  if (daemonProc) {
    console.log('💡 本地守护进程保持运行中（按 Ctrl+C 退出启动器）。');
  }
}

main().catch((err) => {
  console.error('❌ 启动失败:', err);
  process.exit(1);
});
