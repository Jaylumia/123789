# Desktop Client Legacy (Isolated)

本目录用于**物理隔离**旧版桌面客户端（Steam / Tauri Sidecar 模式）相关代码，使其与新版 **TapTap 式浏览器即玩平台** (`apps/portal` + `apps/gateway` + `packages/web-sdk`) 彻底解耦。

### 被隔离的旧桌面端能力
1. `platform-hub-server-desktop-legacy.mjs`：包含旧版 `child_process.spawn` 本地进程拉起 (`/api/launcher/*`)、本地可执行文件扫描与旧单行 JSON-in-SQLite 存储。
2. `platform-lobby-desktop-legacy.html`：包含旧版 `window.__TAURI__` 悬浮窗调用与本地目录扫描面板。

### 新版浏览器平台替代方案
* **主网关**：`apps/gateway/server.mjs`（零 `child_process` 依赖、无本地 `.exe` 执行风险、模块化拆分为 7 个职责清晰的子模块）。
* **门户与试玩壳**：`apps/portal/index.html`（TapTap 风格网页大厅 + `iframe sandbox` 沙箱运行 + `postMessage` 跨源 SDK）。
* 如未来需要给硬核玩家提供可选的“本地 Ollama / 原生重度游戏桥接插件”，可直接基于本目录独立发布，不影响公网 Web 平台的主干安全与稳定性。
