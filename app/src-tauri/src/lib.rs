//! Desktop shell for 小音 Little Sound.
//!
//! Starts the bundled separation engine (a local process that only listens on
//! 127.0.0.1), passes its port and per-launch token to the window, and stops it
//! when the app closes. The only network use is the engine getting an update of the app or a
//! tutorial video, when the user asks for it.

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
    /// last lines the engine wrote to stderr, shown if it stops
    log: std::sync::Arc<Mutex<Vec<String>>>,
    /// bumps on every start, so a stopped engine's reader can't touch the new one's state
    generation: std::sync::atomic::AtomicU64,
}

fn log_tail(engine: &Engine) -> String {
    let log = engine.log.lock().unwrap();
    let start = log.len().saturating_sub(12);
    log[start..].join("\n")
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
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    use std::sync::atomic::Ordering;
    let gen = engine.generation.fetch_add(1, Ordering::SeqCst) + 1;
    *engine.info.lock().unwrap() = None;
    *engine.error.lock().unwrap() = None;
    engine.log.lock().unwrap().clear();
    match cmd.spawn() {
        Ok(mut child) => {
            let stdout = child.stdout.take().expect("engine stdout");
            if let Some(stderr) = child.stderr.take() {
                let log = engine.log.clone();
                std::thread::spawn(move || {
                    for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                        let mut l = log.lock().unwrap();
                        l.push(line);
                        if l.len() > 200 {
                            l.remove(0);
                        }
                    }
                });
            }
            *engine.child.lock().unwrap() = Some(child);
            let handle = app.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    if handle.state::<Engine>().generation.load(Ordering::SeqCst) != gen {
                        return;
                    }
                    if let Some(json) = line.strip_prefix("LITTLESOUND_READY ") {
                        match serde_json::from_str::<EngineInfo>(json) {
                            Ok(info) => *handle.state::<Engine>().info.lock().unwrap() = Some(info),
                            Err(e) => *handle.state::<Engine>().error.lock().unwrap() = Some(e.to_string()),
                        }
                    }
                }
                // stdout closed: the engine has stopped
                std::thread::sleep(std::time::Duration::from_millis(300)); // let stderr finish
                let st = handle.state::<Engine>();
                if st.generation.load(Ordering::SeqCst) != gen {
                    return; // replaced by a restart
                }
                let tail = log_tail(&st);
                let what = if st.info.lock().unwrap().is_none() { "stopped while starting" } else { "stopped" };
                *st.error.lock().unwrap() = Some(format!("The separation engine {what}.\n{tail}"));
            });
        }
        Err(e) => {
            *engine.error.lock().unwrap() = Some(format!("Could not start the separation engine: {e}"));
        }
    }
}

/// Stop the engine if it is still there and start a fresh one (the "Try again" button).
#[tauri::command]
fn restart_engine(app: tauri::AppHandle) {
    stop_engine(&app);
    start_engine(&app);
}

fn stop_engine(app: &tauri::AppHandle) {
    if let Some(mut child) = app.state::<Engine>().child.lock().unwrap().take() {
        drop(child.stdin.take());
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Restart Windows' countdown to sleep and to switching the screen off. Without ES_CONTINUOUS
/// nothing stays set: the window calls this again and again while a song plays.
#[tauri::command]
fn stay_awake() {
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn SetThreadExecutionState(flags: u32) -> u32;
        }
        const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;
        const ES_DISPLAY_REQUIRED: u32 = 0x0000_0002;
        // SAFETY: takes a plain number and touches no memory of ours
        unsafe { SetThreadExecutionState(ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED) };
    }
}

/// Open the computer's email program with a message to the studio already started. The user reads it
/// and sends it; the app sends nothing. Only this address is ever opened.
#[tauri::command]
fn open_feedback_mail(url: String) -> Result<(), String> {
    if !url.starts_with("mailto:pinganrufengstudios@gmail.com?") || url.chars().any(|c| c.is_control() || c.is_whitespace() || c == '"') {
        return Err("Not the feedback address.".into());
    }
    #[cfg(windows)]
    {
        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(hwnd: *mut std::ffi::c_void, operation: *const u16, file: *const u16, parameters: *const u16, directory: *const u16, show: i32) -> isize;
        }
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (open, file) = (wide("open"), wide(&url));
        const SW_SHOWNORMAL: i32 = 1;
        // SAFETY: both strings end in a zero and outlive the call; the other pointers may be null
        let result = unsafe { ShellExecuteW(std::ptr::null_mut(), open.as_ptr(), file.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL) };
        if result <= 32 {
            return Err("No email program.".into()); // Windows answers with an error number up to 32
        }
    }
    #[cfg(not(windows))]
    Command::new(if cfg!(target_os = "macos") { "open" } else { "xdg-open" }).arg(&url).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Run an installer the engine downloaded and checked, then close: it replaces the files and
/// opens the new version.
#[tauri::command]
fn install_update(app: tauri::AppHandle, path: PathBuf) -> Result<(), String> {
    let named = path.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("LittleSound_") && n.ends_with(".exe"));
    let ours = path.parent().and_then(|p| p.file_name()).is_some_and(|d| d == "updates");
    if !named || !ours || !path.is_file() {
        return Err("The update file is missing.".into());
    }
    stop_engine(&app); // its files are about to be replaced
    // /P: only a progress bar, /UPDATE: keep shortcuts and settings, /R: open the app after
    if let Err(e) = Command::new(&path).args(["/P", "/UPDATE", "/R"]).spawn() {
        start_engine(&app);
        return Err(format!("Could not start the installer: {e}"));
    }
    app.exit(0);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_drag::init()) // stems dragged out of the window, into a DAW
        .manage(Engine::default())
        .invoke_handler(tauri::generate_handler![engine_info, restart_engine, install_update, open_feedback_mail, stay_awake])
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
