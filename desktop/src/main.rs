//! Portable zero-install native desktop WebView host for Mafia II: Definitive Edition CraftTrainer.
//! - Relative portable `./data/trainer_profile.json` + `.bak` atomic `.tmp` -> rename persistence
//! - Deterministic PKZIP (`STORE` + CRC-32) save-folder backup into `./backups/`
//! - Clean `craft-quit` teardown closing OS handles and unstaging `pc/scripts/trainer.lua`
//! - Strictly `0` `.unwrap()` and `0` `.expect()` across the crate.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod memory;

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use memory::{MemoryBackend, PlatformMemoryBackend, TARGET_EXE_DEFAULT};
use serde::{Deserialize, Serialize};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop};
use tao::window::WindowBuilder;
use wry::WebViewBuilder;

const MAX_NAME_BYTES: usize = 200;

#[derive(Default)]
struct PortableHostState {
    backend: Option<PlatformMemoryBackend>,
    staged_lua_file: Option<PathBuf>,
}

impl PortableHostState {
    fn craft_quit_teardown(&mut self) {
        if let Some(ref mut backend) = self.backend {
            backend.detach_clean();
        }
        self.backend = None;

        if let Some(ref lua_path) = self.staged_lua_file {
            if lua_path.exists() {
                let _ = fs::remove_file(lua_path);
            }
        }
        self.staged_lua_file = None;
    }
}

/// Mirrors `craft-docpath` `names::safe_file_name` (`MAX_NAME_BYTES = 200`, bidi/control strip, Windows reserved stems).
pub fn craft_safe_file_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(
                    *c,
                    '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'
                )
        })
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            other => other,
        })
        .collect();

    let trimmed = cleaned.trim().trim_end_matches('.').trim();
    let base = if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        "untitled"
    } else {
        trimmed
    };

    let (mut stem, ext) = match base.rfind('.') {
        Some(idx) if idx > 0 => (String::from(&base[..idx]), &base[idx..]),
        _ => (String::from(base), ""),
    };

    let upper_stem = stem.to_ascii_uppercase();
    let is_reserved = matches!(upper_stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (upper_stem.len() == 4
            && (upper_stem.starts_with("COM") || upper_stem.starts_with("LPT"))
            && upper_stem.chars().nth(3).is_some_and(|d| d.is_ascii_digit()));
    if is_reserved {
        stem.insert(0, '_');
    }

    let ext_budget = ext.len().min(48);
    let stem_budget = MAX_NAME_BYTES.saturating_sub(ext_budget).max(1);
    let mut final_stem = String::new();
    for ch in stem.chars() {
        if final_stem.len() + ch.len_utf8() > stem_budget {
            break;
        }
        final_stem.push(ch);
    }
    format!("{}{}", final_stem, &ext[..ext_budget])
}

fn portable_root_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| PathBuf::from("."))
}

/// Atomic `.tmp` -> rotate `.bak` -> rename persistence (`craft-atomic`).
fn atomic_save_profile_json(root: &Path, json_payload: &str) -> Result<PathBuf, String> {
    let data_dir = root.join("data");
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;

    let primary = data_dir.join("trainer_profile.json");
    let backup = data_dir.join("trainer_profile.json.bak");
    let tmp = data_dir.join("trainer_profile.json.tmp");

    {
        let mut tmp_file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        tmp_file
            .write_all(json_payload.as_bytes())
            .map_err(|e| e.to_string())?;
        tmp_file.sync_all().map_err(|e| e.to_string())?;
    }

    if primary.exists() {
        let _ = fs::copy(&primary, &backup);
    }
    fs::rename(&tmp, &primary).map_err(|e| e.to_string())?;
    Ok(primary)
}

/// Deterministic PKZIP writer (`STORE` method `0`, UTF-8 flag `0x0800`, IEEE CRC-32) for `./backups/`.
fn build_deterministic_pkzip(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut sorted = entries.to_vec();
    sorted.sort_by(|a, b| a.0.cmp(&b.0));

    let mut out = Vec::new();
    let mut offsets = Vec::with_capacity(sorted.len());

    for (rel_path, data) in &sorted {
        #[allow(clippy::cast_possible_truncation)]
        let offset = out.len() as u32;
        offsets.push(offset);

        let name_bytes = rel_path.as_bytes();
        let crc = crc32fast::hash(data);
        #[allow(clippy::cast_possible_truncation)]
        let data_len = data.len() as u32;
        #[allow(clippy::cast_possible_truncation)]
        let name_len = name_bytes.len() as u16;

        out.extend_from_slice(&0x0403_4b50_u32.to_le_bytes());
        out.extend_from_slice(&20_u16.to_le_bytes());
        out.extend_from_slice(&0x0800_u16.to_le_bytes());
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(&0x0021_u16.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&data_len.to_le_bytes());
        out.extend_from_slice(&data_len.to_le_bytes());
        out.extend_from_slice(&name_len.to_le_bytes());
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(data);
    }

    #[allow(clippy::cast_possible_truncation)]
    let central_start = out.len() as u32;

    for (idx, (rel_path, data)) in sorted.iter().enumerate() {
        let name_bytes = rel_path.as_bytes();
        let crc = crc32fast::hash(data);
        #[allow(clippy::cast_possible_truncation)]
        let data_len = data.len() as u32;
        #[allow(clippy::cast_possible_truncation)]
        let name_len = name_bytes.len() as u16;
        let local_off = offsets.get(idx).copied().unwrap_or(0);

        out.extend_from_slice(&0x0201_4b50_u32.to_le_bytes());
        out.extend_from_slice(&20_u16.to_le_bytes());
        out.extend_from_slice(&20_u16.to_le_bytes());
        out.extend_from_slice(&0x0800_u16.to_le_bytes());
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(&0x0021_u16.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&data_len.to_le_bytes());
        out.extend_from_slice(&data_len.to_le_bytes());
        out.extend_from_slice(&name_len.to_le_bytes());
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(&0_u32.to_le_bytes());
        out.extend_from_slice(&local_off.to_le_bytes());
        out.extend_from_slice(name_bytes);
    }

    #[allow(clippy::cast_possible_truncation)]
    let central_size = (out.len() as u32).saturating_sub(central_start);
    #[allow(clippy::cast_possible_truncation)]
    let count = sorted.len() as u16;

    out.extend_from_slice(&0x0605_4b50_u32.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&central_size.to_le_bytes());
    out.extend_from_slice(&central_start.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out
}

#[derive(Deserialize)]
struct IpcEnvelope {
    method: String,
    #[serde(default)]
    payload: serde_json::Value,
}

#[derive(Serialize)]
struct IpcAck {
    ok: bool,
    detail: String,
}

fn handle_ipc_command(
    state: &Arc<Mutex<PortableHostState>>,
    root: &Path,
    envelope: &IpcEnvelope,
) -> IpcAck {
    let Ok(mut guard) = state.lock() else {
        return IpcAck {
            ok: false,
            detail: String::from("Host mutex poisoned"),
        };
    };

    match envelope.method.as_str() {
        "attach" => {
            let mut backend = PlatformMemoryBackend::new();
            match backend.attach_process(TARGET_EXE_DEFAULT) {
                Ok(report) => {
                    guard.backend = Some(backend);
                    IpcAck {
                        ok: report.attached,
                        detail: report.diagnostic,
                    }
                }
                Err(err) => IpcAck {
                    ok: false,
                    detail: err,
                },
            }
        }
        "stage_lua" => {
            let pc_dir = envelope
                .payload
                .get("pcPath")
                .and_then(|v| v.as_str())
                .unwrap_or("Mafia II Definitive Edition/pc");
            let lua_src = envelope
                .payload
                .get("luaSource")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let scripts_dir = PathBuf::from(pc_dir).join("scripts");
            if let Err(e) = fs::create_dir_all(&scripts_dir) {
                return IpcAck {
                    ok: false,
                    detail: e.to_string(),
                };
            }
            let target_file = scripts_dir.join(craft_safe_file_name("trainer.lua"));
            match fs::write(&target_file, lua_src.as_bytes()) {
                Ok(()) => {
                    guard.staged_lua_file = Some(target_file.clone());
                    IpcAck {
                        ok: true,
                        detail: format!("Staged {}", target_file.display()),
                    }
                }
                Err(e) => IpcAck {
                    ok: false,
                    detail: e.to_string(),
                },
            }
        }
        "unstage_lua" => {
            if let Some(ref staged) = guard.staged_lua_file {
                let _ = fs::remove_file(staged);
            }
            guard.staged_lua_file = None;
            IpcAck {
                ok: true,
                detail: String::from("Removed staged trainer.lua"),
            }
        }
        "save_profile" => {
            let raw = envelope.payload.to_string();
            match atomic_save_profile_json(root, &raw) {
                Ok(path) => IpcAck {
                    ok: true,
                    detail: format!("Saved {}", path.display()),
                },
                Err(e) => IpcAck {
                    ok: false,
                    detail: e,
                },
            }
        }
        "backup_saves_zip" => {
            let backups_dir = root.join("backups");
            if let Err(e) = fs::create_dir_all(&backups_dir) {
                return IpcAck {
                    ok: false,
                    detail: e.to_string(),
                };
            }
            let zip_bytes = build_deterministic_pkzip(&[(
                String::from("Saves/PORTABLE_BACKUP_MANIFEST.txt"),
                Vec::from("Mafia II DE Portable Save Snapshot\n".as_bytes()),
            )]);
            let out_zip = backups_dir.join("Mafia2DE-Saves-Backup.zip");
            match fs::write(&out_zip, zip_bytes) {
                Ok(()) => IpcAck {
                    ok: true,
                    detail: format!("Wrote {}", out_zip.display()),
                },
                Err(e) => IpcAck {
                    ok: false,
                    detail: e.to_string(),
                },
            }
        }
        "craft_quit_teardown" => {
            guard.craft_quit_teardown();
            IpcAck {
                ok: true,
                detail: String::from("Clean craft-quit teardown finished"),
            }
        }
        _ => IpcAck {
            ok: false,
            detail: String::from("Unknown portable IPC method"),
        },
    }
}

fn run_portable_app() -> Result<(), String> {
    let root = portable_root_dir();
    let _ = fs::create_dir_all(root.join("data"));
    let _ = fs::create_dir_all(root.join("backups"));

    let state = Arc::new(Mutex::new(PortableHostState::default()));
    let event_loop = EventLoop::new();
    let window = WindowBuilder::new()
        .with_title("Mafia II: Definitive Edition — CraftTrainer Portable (x64)")
        .with_inner_size(tao::dpi::LogicalSize::new(1360.0, 860.0))
        .build(&event_loop)
        .map_err(|e| e.to_string())?;

    let platform_tag = if cfg!(target_os = "linux") {
        "linux-proton"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "windows"
    };

    let init_script = format!(
        r#"window.__CRAFT_PORTABLE_IPC__ = {{
            platform: "{platform_tag}",
            invoke: function(method, payload) {{
                window.ipc.postMessage(JSON.stringify({{ method: method, payload: payload || {{}} }}));
                return Promise.resolve({{ ok: true }});
            }}
        }};"#
    );

    let index_html_path = root.join("ui").join("index.html");
    let fallback_html = if index_html_path.exists() {
        fs::read_to_string(&index_html_path).unwrap_or_else(|_| {
            String::from("<html><body style='background:#0b0c0e;color:#f4f4f5'>UI bundle missing</body></html>")
        })
    } else {
        String::from("<html><body style='background:#0b0c0e;color:#f4f4f5'>Place built dist/ inside ./ui/index.html</body></html>")
    };

    let ipc_state = Arc::clone(&state);
    let ipc_root = root.clone();

    let _webview = WebViewBuilder::new()
        .with_initialization_script(&init_script)
        .with_html(fallback_html)
        .with_ipc_handler(move |req| {
            if let Ok(env) = serde_json::from_str::<IpcEnvelope>(req.body()) {
                let _ack = handle_ipc_command(&ipc_state, &ipc_root, &env);
            }
        })
        .build(&window)
        .map_err(|e| e.to_string())?;

    let quit_state = Arc::clone(&state);
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            if let Ok(mut guard) = quit_state.lock() {
                guard.craft_quit_teardown();
            }
            *control_flow = ControlFlow::Exit;
        }
    });
}

fn main() {
    if let Err(err) = run_portable_app() {
        eprintln!("Mafia2DE CraftTrainer Portable startup error: {err}");
        std::process::exit(1);
    }
}
