# Agent Arena Desktop Launcher (Tauri 2.0 + Local Sidecar Daemon)

## 方式一：零安装即刻体验桌面启动器（无需 Rust 环境，推荐先试）
在项目根目录运行：
```powershell
node scripts/start-desktop-app.mjs
```
它会自动在后台拉起本地 Agent 守护进程（`platform-hub-server.mjs`），并以无边框原生桌面应用窗口模式（Edge/Chrome `--app=`）打开统一大厅。

## 方式二：编译正式原生 `.exe` / `.msi` 安装包（Tauri 2.0）
前置环境：安装 Rust (`winget install Rustlang.Rustup`) 与 Visual Studio C++ Build Tools。

注意：本目录不在根 `pnpm-workspace.yaml` 的 packages 列表里，直接 `pnpm install` 会被根 workspace 接管而忽略本包，必须加 `--ignore-workspace`。

```powershell
cd desktop-launcher
pnpm install --ignore-workspace
pnpm dev      # 开发调试模式（自动启动本地守护进程 + 悬浮层窗口）
pnpm build    # 打包 Windows NSIS .exe 与 MSI 安装包
```

产物位于 `src-tauri/target/release/bundle/`：
- `nsis\Agent Arena Launcher_1.0.0_x64-setup.exe`
- `msi\Agent Arena Launcher_1.0.0_x64_en-US.msi`

国内网络若 GitHub 下载 WiX / NSIS 工具失败，可设置镜像：
```powershell
$env:TAURI_BUNDLER_TOOLS_GITHUB_MIRROR_TEMPLATE = "https://cdn.gh-proxy.com/https://github.com/<owner>/<repo>/releases/download/<version>/<asset>"
```

安装包自带 `platform-hub-server.mjs`、大厅与全部游戏页面；首次启动会把资源释放到 `%LOCALAPPDATA%\Agent Arena Launcher\runtime` 再拉起守护进程（仍需本机 Node.js 在 PATH 中）。
