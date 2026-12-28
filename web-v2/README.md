# Agent Arena Web Platform v2.2 — TapTap式浏览器 AI 游戏平台（6 款原版游戏接入版）

已彻底删除临时示例 RPG，完整接入原有全部 **6 款核心游戏**，旧版桌面端/进程拉起代码 100% 物理隔离至 `desktop-client-legacy/`。

## 6 款官方接入游戏
1. **🏎 3D 极速道具赛** (`games/drift-kart-3d/drift-kart-3d-v5-physics.html`) — 已内置并完成沙箱与触屏适配
2. **🥊 2D 街机格斗场 v8.0** (`games/fighter-2d/fighter-arcade-v4-physics-llm.html`) — 已内置并完成 PixiJS/Canvas2D 双渲染与虚拟手柄适配
3. **🐺 AI杀 · 霓虹夜影** (`games/ai-werewolf/ai-werewolf-arena.html`) — 已接入沙箱桥接与大厅注册
4. **⚔ 3D 玄天四方台** (`games/wuxia-3d/wuxia-sky-platform-3d-v3-grand.html`) — 已接入沙箱桥接与大厅注册
5. **🛡 星穹军团 TD** (`games/legion-td-3d/legion-td-3d.html`) — 已接入沙箱桥接与大厅注册
6. **☣ 孤镇尸潮 v2.0** (`games/zombie-shelter-3d/zombie-shelter-3d.html`) — 已接入沙箱桥接与大厅注册

## 一键导入你本地的 4 款原版游戏 HTML 并启动
```powershell
# 方式 A：一条命令自动从旧目录迁入 4 款原版游戏 HTML 并完成沙箱注入与语法校验
node scripts/import-legacy-games.mjs "C:\Users\jay02\Documents\Codex\2026-12-22\agent-mcp-kof97-agent\work\123789"

# 方式 B：直接启动平台，在浏览器大厅点「📥 多选导入旧游戏 HTML」选中 4 个 HTML 文件即可
node scripts/verify-platform.mjs
node apps/gateway/server.mjs
```
启动后浏览器访问：`http://127.0.0.1:8788/`
