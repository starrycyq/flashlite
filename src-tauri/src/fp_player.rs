use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

/// Adobe Flash Player 独立播放器 **不随本项目分发**。
///
/// 构建/安装后，若用户自行将 `FlashPlayer.exe` 放到以下任一位置，应用会自动识别并启用
/// “用 Flash Player 打开”按钮：
///   1. 安装资源目录（`resource_dir()`）
///   2. 应用可执行文件所在目录
///   3. 开发时的 `src-tauri/resources/` 目录
struct FpState {
    resolved_path: Mutex<Option<PathBuf>>,
}

fn candidate_paths(app_handle: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Ok(dir) = app_handle.path().resource_dir() {
        paths.push(dir.join("FlashPlayer.exe"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            paths.push(dir.join("FlashPlayer.exe"));
        }
    }
    paths.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("FlashPlayer.exe"),
    );

    paths
}

fn find_flash_player(app_handle: &tauri::AppHandle) -> Option<PathBuf> {
    let state = app_handle.state::<FpState>();
    let mut guard = state.resolved_path.lock().unwrap_or_else(|e| e.into_inner());

    if let Some(ref path) = *guard {
        if path.exists() {
            return Some(path.clone());
        }
        *guard = None;
    }

    for path in candidate_paths(app_handle) {
        if path.is_file() {
            *guard = Some(path.clone());
            return Some(path);
        }
    }
    None
}

#[tauri::command]
pub fn flash_player_available(app_handle: tauri::AppHandle) -> bool {
    find_flash_player(&app_handle).is_some()
}

#[tauri::command]
pub fn open_with_fp(app_handle: tauri::AppHandle, swf_path: String) -> Result<String, String> {
    let fp_exe = find_flash_player(&app_handle).ok_or_else(|| {
        "未检测到 FlashPlayer.exe。本项目不随包分发该播放器，请自行将 FlashPlayer.exe 放到安装目录后重试。"
            .to_string()
    })?;

    let path = PathBuf::from(&swf_path);
    if !path.exists() {
        return Err(format!("SWF 文件不存在: {}", swf_path));
    }

    let parent = path.parent().unwrap_or(&path).to_path_buf();

    std::process::Command::new(&fp_exe)
        .arg(&path)
        .current_dir(&parent)
        .spawn()
        .map_err(|e| format!("启动 Flash Player 失败: {}", e))?;

    Ok(format!(
        "Flash Player 已启动: {}",
        path.file_name().unwrap_or_default().to_string_lossy()
    ))
}

pub fn init(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    app.manage(FpState {
        resolved_path: Mutex::new(None),
    });
    Ok(())
}