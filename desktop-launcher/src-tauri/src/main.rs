#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::{Manager, State};

struct DaemonState {
    child: Mutex<Option<Child>>,
    daemon_url: String,
}

fn bundled_resource_dir() -> Option<PathBuf> {
    let exe_dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    for cand in [exe_dir.join("resources"), exe_dir] {
        if cand.join("platform-hub-server.mjs").exists() {
            return Some(cand);
        }
    }
    None
}

fn copy_runtime_dir(src: &Path, dest: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dest)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        // 不覆盖已存在的本地运行态数据库与用户数据
        if name.to_string_lossy().starts_with(".agent-arena") {
            continue;
        }
        let from = entry.path();
        let to = dest.join(&name);
        let ft = entry.file_type()?;
        if ft.is_dir() {
            copy_runtime_dir(&from, &to)?;
        } else if ft.is_file() {
            let needs_copy = !to.exists()
                || from
                    .metadata()
                    .and_then(|m| m.modified())
                    .ok()
                    .zip(to.metadata().and_then(|m| m.modified()).ok())
                    .map(|(s, d)| s > d)
                    .unwrap_or(false);
            if needs_copy {
                std::fs::copy(&from, &to)?;
            }
        }
    }
    Ok(())
}

/// 安装包场景下，把随包资源释放到用户可写目录，避免 Program Files 只读导致 SQLite 写入失败。
fn prepare_installed_runtime() -> Option<PathBuf> {
    let src = bundled_resource_dir()?;
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let dest = base.join("Agent Arena Launcher").join("runtime");
    copy_runtime_dir(&src, &dest).ok()?;
    Some(dest)
}

fn locate_project_root() -> PathBuf {
    // 优先使用环境变量，其次安装包释放目录，最后回退当前目录及上级目录定位 platform-hub-server.mjs
    if let Ok(custom) = std::env::var("ARENA_PROJECT_ROOT") {
        let p = PathBuf::from(custom);
        if p.join("platform-hub-server.mjs").exists() {
            return p;
        }
    }
    if let Some(installed) = prepare_installed_runtime() {
        if installed.join("platform-hub-server.mjs").exists() {
            return installed;
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        for cand in [
            cwd.clone(),
            cwd.join(".."),
            cwd.join("../.."),
            cwd.join("../../.."),
        ] {
            if cand.join("platform-hub-server.mjs").exists() {
                return cand;
            }
        }
    }
    PathBuf::from(".")
}

fn spawn_local_daemon(port: u16) -> Option<Child> {
    if TcpStream::connect(("127.0.0.1", port)).is_ok() {
        // 守护进程已在运行，直接复用
        return None;
    }
    let root = locate_project_root();
    let script = root.join("platform-hub-server.mjs");
    if !script.exists() {
        return None;
    }
    let child = Command::new("node")
        .arg(script)
        .current_dir(&root)
        .env("PORT", port.to_string())
        .spawn()
        .ok()?;

    // 等待本地守护进程就绪（最多 5 秒）
    for _ in 0..25 {
        if TcpStream::connect(("127.0.0.1", port)).is_ok() {
            break;
        }
        thread::sleep(Duration::from_millis(200));
    }
    Some(child)
}

#[tauri::command]
fn get_daemon_url(state: State<'_, DaemonState>) -> String {
    state.daemon_url.clone()
}

#[tauri::command]
fn toggle_overlay_window(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("overlay") {
        let visible = win.is_visible().map_err(|e| e.to_string())?;
        if visible {
            win.hide().map_err(|e| e.to_string())?;
            Ok(false)
        } else {
            win.show().map_err(|e| e.to_string())?;
            let _ = win.set_focus();
            Ok(true)
        }
    } else {
        Err("Overlay window not configured".to_string())
    }
}

fn main() {
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8788);

    let daemon_child = spawn_local_daemon(port);
    let daemon_state = DaemonState {
        child: Mutex::new(daemon_child),
        daemon_url: format!("http://127.0.0.1:{}", port),
    };

    let app = tauri::Builder::default()
        .manage(daemon_state)
        .invoke_handler(tauri::generate_handler![
            get_daemon_url,
            toggle_overlay_window
        ])
        .build(tauri::generate_context!())
        .expect("error while building Agent Arena Launcher");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<DaemonState>() {
                if let Ok(mut guard) = state.child.lock() {
                    if let Some(mut child) = guard.take() {
                        let _ = child.kill();
                    }
                }
            }
        }
    });
}
