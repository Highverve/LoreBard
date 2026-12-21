//! Starting the programs LoreBard talks to, which a page can't do itself:
//! LM Studio's server (and loading its model, through its `lms` tool) and ComfyUI.
//! The dev server (dataServer.ts) does the same for LoreBard in a browser.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tauri::{AppHandle, Manager};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

/// No console window for the programs started.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn hidden(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

/// LoreBard's ComfyUI helper (lets LoreBard restart ComfyUI to free video memory), built in.
const HELPER: &str = include_str!("../../tools/comfyui/lorebard_helper/__init__.py");

fn home() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_default()
}

/// LM Studio's command-line tool, where its installer puts it.
fn lms_path() -> Option<PathBuf> {
    let mut places = vec![home().join(".lmstudio").join("bin").join("lms.exe"), home().join(".lmstudio").join("bin").join("lms")];
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        places.push(PathBuf::from(local).join("Programs").join("LM Studio").join("resources").join("app").join(".webpack").join("lms.exe"));
    }
    places.into_iter().find(|p| p.exists())
}

/// Runs `lms` with the given arguments and returns what it printed. Only the commands LoreBard needs.
#[tauri::command]
pub async fn run_lms(args: Vec<String>) -> Result<String, String> {
    let allowed = ["server", "load", "ps", "ls"];
    if !args.first().is_some_and(|a| allowed.contains(&a.as_str())) {
        return Err("Not an allowed lms command".into());
    }
    let lms = lms_path().ok_or("LM Studio's command-line tool (lms) wasn't found. Is LM Studio installed?")?;
    tauri::async_runtime::spawn_blocking(move || {
        let out = hidden(Command::new(lms).args(&args)).stdin(Stdio::null()).output().map_err(|e| e.to_string())?;
        let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        if out.status.success() { Ok(text) } else { Err(text.trim().to_string()) }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Starts ComfyUI from its portable folder (the one holding python_embeded), hidden, with its
/// output in logs/comfyui.log in LoreBard's data folder. Returns the log's path.
#[tauri::command]
pub async fn start_comfy(app: AppHandle, folder: String, port: u16) -> Result<String, String> {
    let folder = if folder.trim().is_empty() {
        home().join("Applications").join("AI").join("Software").join("ComfyUI").join("ComfyUI_windows_portable")
    } else {
        PathBuf::from(folder.trim())
    };
    let python = folder.join("python_embeded").join("python.exe");
    if !python.exists() {
        return Err(format!("ComfyUI wasn't found in {} (set its folder in Settings → Pictures).", folder.display()));
    }
    let helper = folder.join("ComfyUI").join("custom_nodes").join("lorebard_helper");
    let _ = fs::create_dir_all(&helper).and_then(|_| fs::write(helper.join("__init__.py"), HELPER));

    let logs = app.path().app_data_dir().map_err(|e| e.to_string())?.join("logs");
    fs::create_dir_all(&logs).map_err(|e| e.to_string())?;
    let log_path = logs.join("comfyui.log");
    let log = fs::File::create(&log_path).map_err(|e| e.to_string())?;
    let err = log.try_clone().map_err(|e| e.to_string())?;
    hidden(Command::new(&python).current_dir(&folder).args([
        "-s",
        &Path::new("ComfyUI").join("main.py").to_string_lossy(),
        "--listen",
        "127.0.0.1",
        "--port",
        &port.to_string(),
        "--enable-cors-header",
        "*",
        "--disable-auto-launch",
    ]))
    .stdin(Stdio::null())
    .stdout(log)
    .stderr(err)
    .spawn()
    .map_err(|e| e.to_string())?;
    Ok(log_path.to_string_lossy().into_owned())
}
