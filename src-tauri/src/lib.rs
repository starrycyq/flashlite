mod fp_player;

use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Duration;
use tauri::Manager;

static FRONTEND_DIR: OnceLock<PathBuf> = OnceLock::new();
static RESOURCE_DIR: OnceLock<PathBuf> = OnceLock::new();
static APP_DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

fn resource_dir() -> Option<&'static PathBuf> {
    RESOURCE_DIR.get()
}

fn set_resource_dir(dir: PathBuf) {
    let _ = RESOURCE_DIR.set(dir);
}

fn app_data_dir() -> Option<&'static PathBuf> {
    APP_DATA_DIR.get()
}

fn set_app_data_dir(dir: PathBuf) {
    let _ = APP_DATA_DIR.set(dir);
}

static DATA_ROOT: OnceLock<PathBuf> = OnceLock::new();

/// 数据根目录：优先安装目录下的 `data`（%LOCALAPPDATA%\FlashLite\data），
/// 不可写时回退到应用数据目录。
fn data_root() -> &'static PathBuf {
    DATA_ROOT.get_or_init(|| {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let dir = PathBuf::from(local).join("FlashLite").join("data");
            if std::fs::create_dir_all(&dir).is_ok() {
                let probe = dir.join(".write_probe");
                if std::fs::write(&probe, b"ok").is_ok() {
                    let _ = std::fs::remove_file(&probe);
                    return dir;
                }
            }
        }
        app_data_dir()
            .cloned()
            .unwrap_or_else(|| frontend_dir().join("_data"))
    })
}

fn data_dir_pref() -> Option<&'static PathBuf> {
    Some(data_root())
}

fn imports_dir_path() -> PathBuf {
    data_root().join("_imports")
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// 通过自定义协议把 SWF 提供给 WebView，避免静态服务把未知路径回退成 index.html。
fn swf_protocol_response(
    request: &tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<std::borrow::Cow<'static, [u8]>> {
    use std::borrow::Cow;

    fn not_found() -> tauri::http::Response<Cow<'static, [u8]>> {
        tauri::http::Response::builder()
            .status(404)
            .header("Access-Control-Allow-Origin", "*")
            .body(Cow::Borrowed(&b"not found"[..]))
            .unwrap()
    }

    let decoded = percent_decode(request.uri().path());
    let rest = decoded.strip_prefix("/swf/").unwrap_or("");

    // 缩略图路径：/thumb/filename.png （thumb_rel 不含目录前缀）
    if let Some(thumb_rel) = decoded.strip_prefix("/thumb/") {
        if !is_safe_path_component(thumb_rel) {
            return not_found();
        }
        let file = data_root().join("_thumbs").join(thumb_rel);
        if !file.is_file() {
            return not_found();
        }
        let data = match std::fs::read(&file) {
            Ok(d) => d,
            Err(_) => return not_found(),
        };
        let content_type = if thumb_rel.ends_with(".png") {
            "image/png"
        } else if thumb_rel.ends_with(".webp") {
            "image/webp"
        } else if thumb_rel.ends_with(".jpg") || thumb_rel.ends_with(".jpeg") {
            "image/jpeg"
        } else {
            "application/octet-stream"
        };
        return tauri::http::Response::builder()
            .status(200)
            .header("Content-Type", content_type)
            .header("Access-Control-Allow-Origin", "*")
            .header("Cache-Control", "no-cache")
            .body(Cow::Owned(data))
            .unwrap();
    }

    let file = if let Some(name) = rest.strip_prefix("imports/") {
        if !is_safe_path_component(name) {
            return not_found();
        }
        imports_dir_path().join(name)
    } else if let Some(tail) = rest.strip_prefix("collection/") {
        let mut parts = tail.splitn(2, '/');
        let id = parts.next().unwrap_or("");
        let rel = parts.next().unwrap_or("");
        if !is_safe_path_component(id) || !is_safe_relative_path(rel) {
            return not_found();
        }
        frontend_dir().join("collections").join(id).join(rel)
    } else {
        return not_found();
    };

    if !file.is_file() {
        return not_found();
    }
    let data = match std::fs::read(&file) {
        Ok(d) => d,
        Err(_) => return not_found(),
    };
    if data.len() < 8
        || !(data.starts_with(b"FWS") || data.starts_with(b"CWS") || data.starts_with(b"ZWS"))
    {
        return not_found();
    }

    tauri::http::Response::builder()
        .status(200)
        .header("Content-Type", "application/x-shockwave-flash")
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", "no-store")
        .body(Cow::Owned(data))
        .unwrap()
}

fn is_safe_path_component(s: &str) -> bool {
    !s.is_empty()
        && s != "."
        && s != ".."
        && !s.contains('/')
        && !s.contains('\\')
        && !s.contains('\0')
}

fn frontend_dir() -> &'static PathBuf {
    FRONTEND_DIR.get_or_init(|| {
        if let Some(dir) = resource_dir() {
            let bundled = dir.join("frontend");
            if bundled.exists() {
                return bundled;
            }
        }
        let mut p = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        p.push("..");
        p.push("frontend");
        p.canonicalize().unwrap_or(p)
    })
}

fn is_safe_relative_path(s: &str) -> bool {
    !s.is_empty()
        && !s.starts_with('/')
        && !s.starts_with('\\')
        && !s.contains("..")
        && !s.contains('\0')
}

fn is_path_in_frontend(path: &PathBuf) -> bool {
    let frontend = frontend_dir();
    if let Ok(canonical) = path.canonicalize() {
        if let Ok(frontend_canonical) = frontend.canonicalize() {
            return canonical.starts_with(&frontend_canonical);
        }
    }
    false
}

fn validate_swf_signature(data: &[u8]) -> Result<bool, String> {
    if data.len() < 8 {
        return Err("文件太小".into());
    }
    let sig = &data[0..3];
    Ok(sig == b"FWS" || sig == b"CWS" || sig == b"ZWS")
}

/// 导入文件在开发态位于 frontend/_imports，打包后写入 app_data/_imports。
/// 读取时优先 app_data，再回退 frontend，避免两处路径不一致。
fn imports_file_path(filename: &str) -> PathBuf {
    if let Some(data_dir) = data_dir_pref() {
        let p = data_dir.join("_imports").join(filename);
        if p.exists() {
            return p;
        }
    }
    frontend_dir().join("_imports").join(filename)
}

fn imports_dir_writable() -> PathBuf {
    if let Some(data_dir) = data_dir_pref() {
        data_dir.join("_imports")
    } else {
        frontend_dir().join("_imports")
    }
}

fn check_existing_file(filename: &str) -> Result<bool, String> {
    if !is_safe_path_component(filename) {
        return Err("无效的文件名".into());
    }
    Ok(imports_file_path(filename).exists())
}

#[tauri::command]
fn resolve_swf_path(collection_id: String, local_file: String) -> Result<String, String> {
    if !is_safe_path_component(&collection_id) || !is_safe_relative_path(&local_file) {
        return Err("无效的路径参数".into());
    }
    let path = if local_file.contains('/') {
        if local_file.starts_with("_imports/") {
            let filename = local_file.strip_prefix("_imports/").unwrap_or(&local_file);
            if let Some(data_dir) = data_dir_pref() {
                let data_path = data_dir.join("_imports").join(filename);
                if data_path.exists() {
                    return Ok(data_path.to_string_lossy().to_string());
                }
            }
            frontend_dir().join(&local_file)
        } else {
            frontend_dir().join(&local_file)
        }
    } else if collection_id == "_imports" || collection_id.starts_with("custom_") {
        if let Some(data_dir) = data_dir_pref() {
            let data_path = data_dir.join("_imports").join(&local_file);
            if data_path.exists() {
                return Ok(data_path.to_string_lossy().to_string());
            }
        }
        frontend_dir().join("_imports").join(&local_file)
    } else {
        frontend_dir()
            .join("collections")
            .join(&collection_id)
            .join(&local_file)
    };
    if path.exists() {
        Ok(path.to_string_lossy().to_string())
    } else {
        Err(format!("SWF 文件不存在: {}", path.display()))
    }
}

#[tauri::command]
fn delete_swf_file(collection_id: String, local_file: String) -> Result<String, String> {
    if !is_safe_path_component(&collection_id) || !is_safe_relative_path(&local_file) {
        return Err("无效的路径参数".into());
    }
    let path = if local_file.contains('/') {
        if local_file.starts_with("_imports/") {
            let filename = local_file.strip_prefix("_imports/").unwrap_or(&local_file);
            if let Some(data_dir) = data_dir_pref() {
                let data_path = data_dir.join("_imports").join(filename);
                if data_path.exists() {
                    data_path
                } else {
                    frontend_dir().join(&local_file)
                }
            } else {
                frontend_dir().join(&local_file)
            }
        } else {
            frontend_dir().join(&local_file)
        }
    } else if collection_id == "_imports" || collection_id.starts_with("custom_") {
        if let Some(data_dir) = data_dir_pref() {
            let data_path = data_dir.join("_imports").join(&local_file);
            if data_path.exists() {
                data_path
            } else {
                frontend_dir().join("_imports").join(&local_file)
            }
        } else {
            frontend_dir().join("_imports").join(&local_file)
        }
    } else {
        frontend_dir()
            .join("collections")
            .join(&collection_id)
            .join(&local_file)
    };
    if !path.exists() {
        return Err(format!("文件不存在: {}", path.display()));
    }
    std::fs::remove_file(&path).map_err(|e| format!("删除失败: {}", e))?;
    Ok(format!("已删除: {}", path.display()))
}

#[tauri::command]
fn copy_swf_file(
    src_collection_id: String,
    src_local_file: String,
    dest_collection_id: String,
) -> Result<String, String> {
    if !is_safe_path_component(&src_collection_id) || !is_safe_relative_path(&src_local_file) {
        return Err("无效的源路径参数".into());
    }
    if !is_safe_path_component(&dest_collection_id) {
        return Err("无效的目标合集参数".into());
    }

    let src_path = if src_local_file.contains('/') {
        if src_local_file.starts_with("_imports/") {
            let filename = src_local_file
                .strip_prefix("_imports/")
                .unwrap_or(&src_local_file);
            if let Some(data_dir) = data_dir_pref() {
                let data_path = data_dir.join("_imports").join(filename);
                if data_path.exists() {
                    data_path
                } else {
                    frontend_dir().join(&src_local_file)
                }
            } else {
                frontend_dir().join(&src_local_file)
            }
        } else {
            frontend_dir().join(&src_local_file)
        }
    } else if src_collection_id == "_imports" || src_collection_id.starts_with("custom_") {
        if let Some(data_dir) = data_dir_pref() {
            let data_path = data_dir.join("_imports").join(&src_local_file);
            if data_path.exists() {
                data_path
            } else {
                frontend_dir().join("_imports").join(&src_local_file)
            }
        } else {
            frontend_dir().join("_imports").join(&src_local_file)
        }
    } else {
        frontend_dir()
            .join("collections")
            .join(&src_collection_id)
            .join(&src_local_file)
    };

    if !src_path.exists() {
        return Err(format!("源文件不存在: {}", src_path.display()));
    }

    let dest_dir = if dest_collection_id == "_imports" || dest_collection_id.starts_with("custom_")
    {
        if let Some(data_dir) = data_dir_pref() {
            data_dir.join("_imports")
        } else {
            frontend_dir().join("_imports")
        }
    } else {
        frontend_dir().join("collections").join(&dest_collection_id)
    };

    if !dest_dir.exists() {
        std::fs::create_dir_all(&dest_dir).map_err(|e| format!("创建目录失败: {}", e))?;
    }

    let filename = src_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("game.swf");
    let mut dest_path = dest_dir.join(filename);

    if dest_path.exists() {
        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let new_filename = format!("{}_{}.swf", filename.replace(".swf", ""), timestamp);
        dest_path = dest_path.with_file_name(new_filename);
    }

    std::fs::copy(&src_path, &dest_path).map_err(|e| format!("复制失败: {}", e))?;

    let dest_local_file =
        if dest_collection_id == "_imports" || dest_collection_id.starts_with("custom_") {
            format!(
                "_imports/{}",
                dest_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(filename)
            )
        } else {
            dest_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(filename)
                .to_string()
        };

    Ok(dest_local_file)
}

// SWF header: FWS/CWS + version(1) + fileLen(4) + RECT(variable) + fps(2) + frameCount(2)
fn parse_swf_rect(data: &[u8], offset: &mut usize) -> Result<(u32, u32), String> {
    if *offset >= data.len() * 8 {
        return Err("数据不足".into());
    }
    let bit_len = data.len() * 8;
    let mut read_bits = |n: u32| -> Result<i32, String> {
        if *offset + n as usize > bit_len {
            return Err("RECT 数据不足".into());
        }
        let mut val: i32 = 0;
        for _ in 0..n {
            let byte = *offset / 8;
            let bit = 7 - (*offset % 8);
            val = (val << 1) | (((data[byte] >> bit) & 1) as i32);
            *offset += 1;
        }
        Ok(val)
    };

    let nbits = read_bits(5)? as u32;
    let _xmin = read_bits(nbits)?;
    let xmax = read_bits(nbits)?;
    let _ymin = read_bits(nbits)?;
    let ymax = read_bits(nbits)?;
    // twips → pixels (1 twip = 1/20 pixel)
    Ok(((xmax as u32) / 20, (ymax as u32) / 20))
}

#[derive(serde::Serialize)]
struct SwfHeader {
    version: u8,
    width: u32,
    height: u32,
    frame_rate: f64,
    frame_count: u16,
    compressed: bool,
}

#[derive(serde::Serialize)]
struct SwfCheckResult {
    valid: bool,
    signature: String,
    version: u8,
    exists: bool,
}

#[tauri::command]
fn check_swf_file(filename: String) -> Result<SwfCheckResult, String> {
    if !is_safe_path_component(&filename) {
        return Err("无效的文件名".into());
    }
    let exists = check_existing_file(&filename)?;
    let path = imports_file_path(&filename);

    if !exists {
        return Ok(SwfCheckResult {
            valid: false,
            signature: "".into(),
            version: 0,
            exists: false,
        });
    }

    let data = std::fs::read(&path).map_err(|e| format!("读取文件失败: {}", e))?;
    if data.len() < 8 {
        return Ok(SwfCheckResult {
            valid: false,
            signature: "".into(),
            version: 0,
            exists: true,
        });
    }

    let sig = &data[0..3];
    let sig_str = String::from_utf8_lossy(sig).to_string();
    let version = data[3];
    let valid = sig == b"FWS" || sig == b"CWS" || sig == b"ZWS";

    Ok(SwfCheckResult {
        valid,
        signature: sig_str,
        version,
        exists: true,
    })
}

#[tauri::command]
fn parse_swf_header(filename: String) -> Result<SwfHeader, String> {
    if !is_safe_path_component(&filename) {
        return Err("无效的文件名".into());
    }
    let path = imports_file_path(&filename);
    let data = std::fs::read(&path).map_err(|e| format!("读取文件失败: {}", e))?;
    if data.len() < 14 {
        return Err("文件太小".into());
    }

    let signature = &data[0..3];
    let version = data[3];

    let (swf_body, compressed) = match signature {
        b"FWS" => (data[8..].to_vec(), false),
        b"CWS" => {
            use std::io::Read;
            let mut decoder = flate2::read::ZlibDecoder::new(&data[8..]);
            let mut body = Vec::new();
            decoder
                .read_to_end(&mut body)
                .map_err(|_| String::from("Zlib 解压失败"))?;
            (body, true)
        }
        b"ZWS" => {
            let mut input = std::io::Cursor::new(&data[8..]);
            let mut body = Vec::new();
            lzma_rs::lzma_decompress(&mut input, &mut body)
                .map_err(|_| String::from("LZMA 解压失败"))?;
            (body, true)
        }
        _ => return Err("不是有效的 SWF 文件（签名应为 FWS/CWS/ZWS）".into()),
    };

    let mut offset = 0;
    let (width, height) = parse_swf_rect(&swf_body, &mut offset)?;

    if offset + 4 > swf_body.len() * 8 {
        return Err("无法解析帧率/帧数".into());
    }
    let fps_raw = u16::from_le_bytes([swf_body[offset / 8], swf_body[offset / 8 + 1]]);
    let frame_rate = (fps_raw as f64) / 256.0;
    offset += 16;

    let frame_count = u16::from_le_bytes([swf_body[offset / 8], swf_body[offset / 8 + 1]]);

    Ok(SwfHeader {
        version,
        width,
        height,
        frame_rate,
        frame_count,
        compressed,
    })
}

#[derive(serde::Serialize)]
struct SaveResult {
    success: bool,
    message: String,
    file_name: String,
    size_bytes: u64,
    already_exists: bool,
    is_valid_swf: bool,
}

#[tauri::command]
fn save_imported_swf(
    file_name: String,
    data: Vec<u8>,
    import_dir: String,
    overwrite: bool,
) -> Result<SaveResult, String> {
    if !is_safe_path_component(&file_name) {
        return Err("无效的文件名".into());
    }

    let is_valid = validate_swf_signature(&data).map_err(|e| e)?;

    let path = if import_dir == "_imports" {
        if let Some(data_dir) = data_dir_pref() {
            data_dir.join("_imports")
        } else {
            frontend_dir().join("_imports")
        }
    } else {
        let path = PathBuf::from(&import_dir);
        if path.is_relative() {
            frontend_dir().join(&path)
        } else {
            if !is_path_in_frontend(&path) {
                return Err("导入目录不在允许范围内".into());
            }
            path
        }
    };

    std::fs::create_dir_all(&path).map_err(|e| format!("无法创建目录: {}", e))?;

    let dest = path.join(&file_name);
    let already_exists = dest.exists();

    if already_exists && !overwrite {
        return Ok(SaveResult {
            success: false,
            message: "文件已存在".into(),
            file_name,
            size_bytes: data.len() as u64,
            already_exists: true,
            is_valid_swf: is_valid,
        });
    }

    std::fs::write(&dest, &data).map_err(|e| format!("写入文件失败: {}", e))?;

    Ok(SaveResult {
        success: true,
        message: format!("已保存: {} ({} 字节)", file_name, data.len()),
        file_name,
        size_bytes: data.len() as u64,
        already_exists,
        is_valid_swf: is_valid,
    })
}

// ===================== Ruffle WASM (bundled) =====================

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let url = url.trim();
    // 只允许 http/https，避免被构造出 file:// 或本地协议链接
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("只允许打开 http/https 链接".into());
    }

    #[cfg(target_os = "windows")]
    {
        // 直接交给 Shell 协议处理器，不经过 cmd，避免命令注入
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| format!("打开链接失败: {}", e))?;
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("打开链接失败: {}", e))?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("打开链接失败: {}", e))?;
        Ok(())
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        Err("不支持的平台".into())
    }
}

#[tauri::command]
fn read_swf_file(path: String) -> Result<(String, Vec<u8>), String> {
    let p = PathBuf::from(&path);

    if !is_path_in_frontend(&p) {
        return Err("文件路径不在允许范围内".into());
    }

    let name = p
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "无法获取文件名".to_string())?;
    if !name.ends_with(".swf") {
        return Err("不是 SWF 文件".into());
    }

    if !p.exists() {
        return Err("文件不存在".into());
    }

    let data = std::fs::read(&p).map_err(|e| format!("读取文件失败: {}", e))?;

    let is_valid = validate_swf_signature(&data).map_err(|e| e)?;
    if !is_valid {
        return Err("文件签名无效，不是有效的 SWF 文件".into());
    }

    Ok((name.to_string(), data))
}

// ===================== SWF Downloader =====================

const MAX_RETRIES: u32 = 3;
const INITIAL_RETRY_DELAY_SECS: u64 = 1;

/// Flash 保存计划使用按哈希首位分片的 CDN：https://{0-f}.swf.flash.homes/{sha}.swf
fn archive_url(sha: &str) -> String {
    format!("https://{}.swf.flash.homes/{}.swf", &sha[..1], sha)
}

#[derive(Debug, Clone, serde::Serialize)]
struct DownloadResult {
    success: bool,
    message: String,
    sha256: String,
    file_path: Option<String>,
    size_bytes: Option<u64>,
}

#[derive(Clone, serde::Serialize)]
struct DownloadProgress {
    sha256: String,
    received: u64,
    total: Option<u64>,
}

/// 允许 GUI 读写的资料文件白名单（与 CLI 共用同一份）。
const DATA_FILES: [&str; 2] = ["collections.json", "app-config.json"];

fn data_file_path(name: &str) -> Result<PathBuf, String> {
    if !DATA_FILES.contains(&name) {
        return Err(format!("不允许访问的数据文件: {}", name));
    }
    Ok(data_root().join(name))
}

#[tauri::command]
fn read_data_json(name: String) -> Result<Option<String>, String> {
    let path = data_file_path(&name)?;
    if !path.is_file() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_data_json(name: String, content: String) -> Result<String, String> {
    if content.len() > 8 * 1024 * 1024 {
        return Err("内容超过 8MB，拒绝写入".into());
    }
    serde_json::from_str::<serde_json::Value>(&content)
        .map_err(|e| format!("不是合法的 JSON: {}", e))?;
    let path = data_file_path(&name)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, content.as_bytes()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn write_thumbnail(filename: String, data_base64: String) -> Result<String, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&data_base64)
        .map_err(|e| format!("base64 解码失败: {}", e))?;
    if bytes.len() > 2 * 1024 * 1024 {
        return Err("缩略图超过 2MB".into());
    }
    let path = data_file_path(&format!("_thumbs/{}", filename))?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("png.tmp");
    std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(format!("_thumbs/{}", filename))
}

#[tauri::command]
fn data_paths() -> serde_json::Value {
    let root = data_root();
    serde_json::json!({
        "dataDir": root.to_string_lossy(),
        "importsDir": imports_dir_path().to_string_lossy(),
        "libraryFile": root.join("collections.json").to_string_lossy(),
        "configFile": root.join("app-config.json").to_string_lossy(),
    })
}

fn build_client() -> Result<reqwest::blocking::Client, String> {
    let mut builder = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent("FlashLite/1.0");

    let no_proxy = std::env::var("FLASHLITE_NO_PROXY")
        .ok()
        .map(|v| v == "1" || v.to_lowercase() == "true")
        .unwrap_or(false);

    if no_proxy {
        builder = builder.no_proxy();
    }

    builder
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {}", e))
}

/// 下载目录限制在 frontend 目录内（或 app_data 的 _imports），避免任意写文件。
fn resolve_download_dir(output_dir: &str) -> Result<PathBuf, String> {
    if output_dir == "_imports" {
        return Ok(imports_dir_writable());
    }
    let p = PathBuf::from(output_dir);
    let abs = if p.is_relative() {
        frontend_dir().join(p)
    } else {
        p
    };
    let abs_c = abs.canonicalize().unwrap_or_else(|_| abs.clone());
    let frontend_c = frontend_dir()
        .canonicalize()
        .unwrap_or_else(|_| frontend_dir().clone());
    if !abs_c.starts_with(&frontend_c) {
        return Err("下载目录不在允许范围内".into());
    }
    Ok(abs)
}

#[tauri::command]
fn download_swf(app: tauri::AppHandle, sha256: String, output_dir: String) -> DownloadResult {
    use std::io::Read;
    use tauri::Emitter;

    let sha = sha256.trim().to_lowercase();
    if sha.len() != 64 || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return DownloadResult {
            success: false,
            message: "无效的 SHA256 哈希（需要 64 位十六进制字符）".into(),
            sha256: sha,
            file_path: None,
            size_bytes: None,
        };
    }

    let client = match build_client() {
        Ok(c) => c,
        Err(e) => {
            return DownloadResult {
                success: false,
                message: e,
                sha256: sha,
                file_path: None,
                size_bytes: None,
            }
        }
    };

    let file_name = format!("{}.swf", &sha[..16]);

    let dir = match resolve_download_dir(&output_dir) {
        Ok(dir) => dir,
        Err(e) => {
            return DownloadResult {
                success: false,
                message: e,
                sha256: sha,
                file_path: None,
                size_bytes: None,
            }
        }
    };
    let output_path = dir.join(&file_name);

    let urls = vec![archive_url(&sha)];

    let mut last_error = String::new();

    for url in &urls {
        for attempt in 1..=MAX_RETRIES {
            let response = match client.get(url).send() {
                Ok(r) => r,
                Err(e) => {
                    let msg = e.to_string();
                    if msg.to_lowercase().contains("proxy")
                        || msg.to_lowercase().contains("connect")
                    {
                        last_error = format!("HTTP 请求失败: {}. 可能是代理/VPN 导致的问题，可尝试设置环境变量 FLASHLITE_NO_PROXY=1 关闭代理检测", e);
                    } else {
                        last_error = format!("HTTP 请求失败: {}", e);
                    }
                    if attempt < MAX_RETRIES {
                        std::thread::sleep(Duration::from_secs(
                            INITIAL_RETRY_DELAY_SECS * (1u64 << (attempt - 1)),
                        ));
                    }
                    continue;
                }
            };

            if !response.status().is_success() {
                last_error = format!("服务器返回 {}", response.status());
                if response.status().is_client_error() {
                    break;
                }
                if attempt < MAX_RETRIES {
                    std::thread::sleep(Duration::from_secs(
                        INITIAL_RETRY_DELAY_SECS * (1u64 << (attempt - 1)),
                    ));
                }
                continue;
            }

            let total = response.content_length();
            let mut bytes: Vec<u8> = Vec::with_capacity(total.unwrap_or(0) as usize);
            let mut received: u64 = 0;
            let mut failed = false;
            {
                let mut reader = response;
                let mut buf = [0u8; 64 * 1024];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            bytes.extend_from_slice(&buf[..n]);
                            received += n as u64;
                            let _ = app.emit(
                                "download-progress",
                                DownloadProgress {
                                    sha256: sha.clone(),
                                    received,
                                    total,
                                },
                            );
                        }
                        Err(e) => {
                            last_error = format!("读取响应体失败: {}", e);
                            failed = true;
                            break;
                        }
                    }
                }
            }
            if failed {
                continue;
            }

            let mut hasher = Sha256::new();
            hasher.update(&bytes);
            let actual_sha = format!("{:x}", hasher.finalize());
            if actual_sha != sha {
                last_error = format!("SHA256 不匹配 (期望 {}, 实际 {})", sha, actual_sha);
                continue;
            }

            let size = bytes.len() as u64;

            if let Err(e) = std::fs::create_dir_all(&dir) {
                return DownloadResult {
                    success: false,
                    message: format!("创建输出目录失败: {}", e),
                    sha256: sha,
                    file_path: None,
                    size_bytes: Some(size),
                };
            }

            let output_str = output_path.to_string_lossy().to_string();
            if let Err(e) = std::fs::write(&output_path, &bytes) {
                return DownloadResult {
                    success: false,
                    message: format!("写入文件失败: {}", e),
                    sha256: sha,
                    file_path: Some(output_str),
                    size_bytes: Some(size),
                };
            }

            let msg = if attempt > 1 {
                format!("下载成功 ({} 字节, 第 {} 次尝试)", size, attempt)
            } else {
                format!("下载成功 ({} 字节)", size)
            };

            return DownloadResult {
                success: true,
                message: msg,
                sha256: sha,
                file_path: Some(output_str),
                size_bytes: Some(size),
            };
        }
        if url == &urls[0] {
            last_error = format!("源站 {} 不可用，重试中...", url);
        }
    }

    DownloadResult {
        success: false,
        message: format!("下载失败: {}", last_error),
        sha256: sha,
        file_path: None,
        size_bytes: None,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("flashlite", |_app, request| {
            swf_protocol_response(&request)
        })
        .setup(|app| {
            let rd = app.path().resource_dir().map_err(|e| e.to_string()).ok();
            if let Some(dir) = rd {
                set_resource_dir(dir);
            }
            let ad = app.path().app_data_dir().map_err(|e| e.to_string()).ok();
            if let Some(dir) = ad {
                set_app_data_dir(dir);
            }
            fp_player::init(app)
        })
        .invoke_handler(tauri::generate_handler![
            fp_player::open_with_fp,
            fp_player::flash_player_available,
            save_imported_swf,
            resolve_swf_path,
            delete_swf_file,
            copy_swf_file,
            download_swf,
            open_url,
            read_swf_file,
            parse_swf_header,
            check_swf_file,
            read_data_json,
            write_data_json,
            write_thumbnail,
            data_paths,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
