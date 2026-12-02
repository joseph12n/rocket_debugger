use std::collections::HashSet;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use rocketdebug_core::db;
use rocketdebug_core::desktop::{self, DesktopDiff, DesktopProject, DesktopRobot, PromptRequest};
use rocketdebug_core::pack::DEFAULT_LOG_FILES;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

#[derive(Debug, Clone, Serialize)]
pub struct DiscoveredDb {
    pub path: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct McpStatus {
    pub running: bool,
    pub url: Option<String>,
}

struct McpHandle {
    stop: Arc<AtomicBool>,
    url: String,
}

#[derive(Default)]
pub struct AppState {
    initial_db: Mutex<Option<String>>,
    watcher: Mutex<Option<RecommendedWatcher>>,
    mcp: Mutex<Option<McpHandle>>,
}

#[tauri::command]
fn initial_db_path(state: State<'_, AppState>) -> Option<String> {
    state.initial_db.lock().ok().and_then(|g| g.clone())
}

fn push_discovered(out: &mut Vec<DiscoveredDb>, seen: &mut HashSet<String>, path: PathBuf) {
    if !path.is_file() {
        return;
    }
    let resolved = path.canonicalize().unwrap_or(path);
    let key = resolved.to_string_lossy().to_ascii_lowercase();
    if seen.insert(key) {
        out.push(DiscoveredDb {
            label: db::label(&resolved),
            path: resolved.display().to_string(),
        });
    }
}

#[tauri::command]
fn discover_databases() -> Vec<DiscoveredDb> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();

    if let Some(env_db) = std::env::var_os("ROCKETBOT_DB") {
        if !env_db.is_empty() {
            push_discovered(&mut out, &mut seen, PathBuf::from(env_db));
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        for rel in [
            "robot.db",
            "studio/demo/robot.db",
            "../studio/demo/robot.db",
            "../../studio/demo/robot.db",
        ] {
            push_discovered(&mut out, &mut seen, cwd.join(rel));
        }
    }

    push_discovered(&mut out, &mut seen, PathBuf::from(db::DEFAULT_DB));
    out
}

#[tauri::command]
fn load_project(db_path: String, logs_dir: Option<String>) -> Result<DesktopProject, String> {
    let logs = logs_dir
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(Path::new);
    desktop::load_project(Path::new(&db_path), logs).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_robot(
    db_path: String,
    robot: String,
    snapshot: Option<i64>,
    logs_dir: Option<String>,
) -> Result<DesktopRobot, String> {
    let logs = logs_dir
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(Path::new);
    desktop::load_robot(Path::new(&db_path), &robot, snapshot, logs).map_err(|e| e.to_string())
}

#[tauri::command]
fn diff_snapshots(
    db_path: String,
    robot: String,
    from_id: i64,
    to_id: i64,
) -> Result<DesktopDiff, String> {
    desktop::diff_snapshots(Path::new(&db_path), &robot, from_id, to_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn build_prompt(db_path: String, request: PromptRequest) -> Result<String, String> {
    desktop::build_prompt(Path::new(&db_path), &request).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_markdown_file(path: String, content: String) -> Result<(), String> {
    let target = Path::new(&path);
    if target
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .map(|e| !e.eq_ignore_ascii_case("md"))
        .unwrap_or(true)
    {
        return Err("solo se permite guardar archivos con extension .md".to_string());
    }
    std::fs::write(target, content).map_err(|e| e.to_string())
}

fn event_matches_db(event: &Event, db_name: &str) -> bool {
    let wal = format!("{db_name}-wal");
    let shm = format!("{db_name}-shm");
    event.paths.iter().any(|p| {
        p.file_name()
            .and_then(|n| n.to_str())
            .map(|n| {
                let lower = n.to_ascii_lowercase();
                lower == db_name || lower == wal || lower == shm || lower.ends_with(".log")
            })
            .unwrap_or(false)
    })
}

#[tauri::command]
fn watch_db(
    app: AppHandle,
    state: State<'_, AppState>,
    db_path: String,
    logs_dir: Option<String>,
) -> Result<(), String> {
    let target = PathBuf::from(&db_path);
    let parent = target
        .parent()
        .ok_or_else(|| "ruta de base de datos sin directorio padre".to_string())?
        .to_path_buf();
    let db_name = target
        .file_name()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("robot.db")
        .to_ascii_lowercase();

    let last_emit = Arc::new(Mutex::new(Instant::now() - Duration::from_secs(5)));
    let app_handle = app.clone();
    let last_emit_clone = Arc::clone(&last_emit);

    let mut watcher = RecommendedWatcher::new(
        move |res: notify::Result<Event>| {
            if let Ok(event) = res {
                if !event_matches_db(&event, &db_name) {
                    return;
                }
                if let Ok(mut guard) = last_emit_clone.lock() {
                    if guard.elapsed() >= Duration::from_millis(450) {
                        *guard = Instant::now();
                        let _ = app_handle.emit("db-changed", ());
                    }
                }
            }
        },
        Config::default(),
    )
    .map_err(|e| e.to_string())?;

    watcher
        .watch(&parent, RecursiveMode::NonRecursive)
        .map_err(|e| e.to_string())?;

    if let Some(dir) = logs_dir.as_deref().filter(|s| !s.trim().is_empty()) {
        let log_path = Path::new(dir);
        if log_path.is_dir() && log_path != parent {
            let _ = watcher.watch(log_path, RecursiveMode::NonRecursive);
        }
    }

    let mut slot = state
        .watcher
        .lock()
        .map_err(|_| "estado del watcher bloqueado".to_string())?;
    *slot = Some(watcher);
    Ok(())
}

#[tauri::command]
fn mcp_server_status(state: State<'_, AppState>) -> McpStatus {
    if let Ok(guard) = state.mcp.lock() {
        if let Some(handle) = guard.as_ref() {
            if !handle.stop.load(Ordering::Relaxed) {
                return McpStatus {
                    running: true,
                    url: Some(handle.url.clone()),
                };
            }
        }
    }
    McpStatus {
        running: false,
        url: None,
    }
}

#[tauri::command]
fn toggle_mcp_server(
    state: State<'_, AppState>,
    enable: bool,
    db_path: Option<String>,
    port: u16,
) -> Result<McpStatus, String> {
    let mut guard = state
        .mcp
        .lock()
        .map_err(|_| "estado del servidor MCP bloqueado".to_string())?;

    if let Some(existing) = guard.take() {
        existing.stop.store(true, Ordering::Relaxed);
    }

    if !enable {
        return Ok(McpStatus {
            running: false,
            url: None,
        });
    }

    let bind_port = if port == 0 { 8765 } else { port };
    let listener = TcpListener::bind(("127.0.0.1", bind_port))
        .map_err(|e| format!("no se pudo iniciar MCP en 127.0.0.1:{bind_port}: {e}"))?;
    let actual_port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let url = format!("http://127.0.0.1:{actual_port}/mcp");

    let mut settings = rocketdebug_mcp::Settings::from_env();
    if let Some(path_str) = db_path.as_deref().filter(|s| !s.trim().is_empty()) {
        let path = PathBuf::from(path_str);
        let (logs_dir, _) = desktop::resolve_logs_dir(&path, None);
        settings.env_db = Some(path);
        if let Some(dir) = logs_dir {
            settings.logs = Some((dir, DEFAULT_LOG_FILES));
        }
    }

    let stop = Arc::new(AtomicBool::new(false));
    let stop_thread = Arc::clone(&stop);
    std::thread::Builder::new()
        .name("rocketdebug-desktop-mcp".to_string())
        .spawn(move || {
            let _ = rocketdebug_mcp::serve_until(listener, settings, stop_thread);
        })
        .map_err(|e| e.to_string())?;

    *guard = Some(McpHandle {
        stop,
        url: url.clone(),
    });

    Ok(McpStatus {
        running: true,
        url: Some(url),
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    run_with_initial_db(None);
}

pub fn run_with_initial_db(initial_db: Option<String>) {
    let state = AppState {
        initial_db: Mutex::new(initial_db),
        ..AppState::default()
    };
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            initial_db_path,
            discover_databases,
            load_project,
            load_robot,
            diff_snapshots,
            build_prompt,
            save_markdown_file,
            watch_db,
            mcp_server_status,
            toggle_mcp_server
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar rocket_debugger desktop");
}
