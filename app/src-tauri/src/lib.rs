//! Desktop shell for 小音 Little Sound.
//!
//! Starts the bundled separation engine (a local process that only listens on
//! 127.0.0.1), passes its port and per-launch token to the window, and stops it
//! when the app closes. The app makes no network calls of its own.

use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{Manager, RunEvent, State};

#[derive(Clone, Serialize, Deserialize)]
struct EngineInfo {
    port: u16,
    token: String,
}

#[derive(Default)]
struct Engine {
    info: Mutex<Option<EngineInfo>>,
    child: Mutex<Option<Child>>,
    error: Mutex<Option<String>>,
}

#[tauri::command]
fn engine_info(engine: State<'_, Engine>) -> Result<Option<EngineInfo>, String> {
    if let Some(e) = engine.error.lock().unwrap().clone() {
        return Err(e);
    }
    Ok(engine.info.lock().unwrap().clone())
}

/// Build the command that starts the engine.
/// Installed app: <resources>/engine/littlesound-engine(.exe), models in <resources>/models,
/// FFmpeg in <resources>/ffmpeg. Development: `python -m littlesound_engine` from ../../engine.
fn engine_command(resources: Option<PathBuf>) -> Command {
    let exe_name = if cfg!(windows) { "littlesound-engine.exe" } else { "littlesound-engine" };
    if let Some(res) = resources {
        let exe = res.join("engine").join(exe_name);
        if exe.exists() {
            let mut cmd = Command::new(exe);
            cmd.env("LITTLESOUND_MODELS", res.join("models"));
            cmd.env("LITTLESOUND_FFMPEG_DIR", res.join("ffmpeg"));
            return cmd;
        }
    }
    let python = std::env::var("LITTLESOUND_PYTHON").unwrap_or_else(|_| if cfg!(windows) { "python".into() } else { "python3".into() });
    let engine_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("engine");
    let mut cmd = Command::new(python);
    cmd.args(["-m", "littlesound_engine"]).current_dir(&engine_dir);
    if std::env::var_os("LITTLESOUND_MODELS").is_none() {
        cmd.env("LITTLESOUND_MODELS", engine_dir.join("..").join("models"));
    }
    cmd
}

fn start_engine(app: &tauri::AppHandle) {
    let engine = app.state::<Engine>();
    let mut cmd = engine_command(app.path().resource_dir().ok());
    cmd.arg("--watch-parent")
        .stdin(Stdio::piped()) // the engine exits when this pipe closes
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    match cmd.spawn() {
        Ok(mut child) => {
            let stdout = child.stdout.take().expect("engine stdout");
            *engine.child.lock().unwrap() = Some(child);
            let handle = app.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    if let Some(json) = line.strip_prefix("LITTLESOUND_READY ") {
                        match serde_json::from_str::<EngineInfo>(json) {
                            Ok(info) => *handle.state::<Engine>().info.lock().unwrap() = Some(info),
                            Err(e) => *handle.state::<Engine>().error.lock().unwrap() = Some(e.to_string()),
                        }
                    }
                }
                // stdout closed: the engine has stopped
                let st = handle.state::<Engine>();
                if st.info.lock().unwrap().is_none() {
                    *st.error.lock().unwrap() = Some("The separation engine stopped while starting.".into());
                }
            });
        }
        Err(e) => {
            *engine.error.lock().unwrap() = Some(format!("Could not start the separation engine: {e}"));
        }
    }
}

fn stop_engine(app: &tauri::AppHandle) {
    if let Some(mut child) = app.state::<Engine>().child.lock().unwrap().take() {
        drop(child.stdin.take());
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Engine::default())
        .invoke_handler(tauri::generate_handler![engine_info])
        .setup(|app| {
            start_engine(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building 小音 Little Sound")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_engine(app);
            }
        });
}
