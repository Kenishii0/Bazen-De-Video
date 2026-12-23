#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

const CREATE_NO_WINDOW: u32 = 0x08000000;
const CURRENT_VERSION: &str = "1.12.11";
const GITHUB_REPO: &str = "Kenishii0/Bazen-De-Video";
const BRIDGE_ADDR: &str = "127.0.0.1:45820";

const EXT_MANIFEST: &str = include_str!("../extension/manifest.json");
const EXT_BACKGROUND: &str = include_str!("../extension/background.js");
const EXT_CONTENT_CSS: &str = include_str!("../extension/content.css");
const EXT_CONTENT_JS: &str = include_str!("../extension/content.js");
const EXT_POPUP_HTML: &str = include_str!("../extension/popup.html");
const EXT_POPUP_JS: &str = include_str!("../extension/popup.js");
const EXT_ICON_32: &[u8] = include_bytes!("../icons/32x32.png");
const EXT_ICON_128: &[u8] = include_bytes!("../icons/128x128.png");

#[derive(Serialize, Clone)]
struct ProgressPayload {
    kind: String, // "download" | "install" | "update"
    stage: String,
    percent: f32,
    speed: String,
    eta: String,
}

#[derive(Serialize, Clone, Default)]
struct BridgeStatus {
    active: bool,
    stage: String,
    percent: f32,
    speed: String,
    eta: String,
    last_ok: bool,
    last_msg: String,
    last_error: String,
}

type SharedBridgeStatus = Arc<Mutex<BridgeStatus>>;

#[derive(Deserialize)]
struct BridgeDownloadReq {
    url: String,
    #[serde(default = "default_format")]
    format: String,
    #[serde(default = "default_quality")]
    quality: String,
    #[serde(default = "default_best")]
    fps: String,
    #[serde(default = "default_bitrate")]
    bitrate: String,
    #[serde(default = "default_bridge_source")]
    source: String,
}

fn default_format() -> String {
    "video".to_string()
}
fn default_quality() -> String {
    "1080".to_string()
}
fn default_best() -> String {
    "best".to_string()
}
fn default_bitrate() -> String {
    "320K".to_string()
}
fn default_bridge_source() -> String {
    "eklenti".to_string()
}

#[derive(Serialize)]
struct UpdateCheckResult {
    current: String,
    latest: String,
    has_update: bool,
    download_url: String,
    notes: String,
}

#[derive(Default)]
struct VideoMeta {
    vcodec: String,
    pix_fmt: String,
    width: u32,
    height: u32,
    acodec: Option<String>,
}

impl VideoMeta {
    fn short_side(&self) -> u32 {
        match (self.width, self.height) {
            (0, h) => h,
            (w, 0) => w,
            (w, h) => w.min(h),
        }
    }
}

fn silent_cmd(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut cmd = Command::new(program);
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

fn app_data_dir() -> PathBuf {
    std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\"))
        .join("VideoIndirici")
}

fn app_bin_dir() -> PathBuf {
    app_data_dir().join("bin")
}

fn find_cookies_file() -> Option<PathBuf> {
    let cand = app_data_dir().join("cookies.txt");
    if cand
        .metadata()
        .map(|m| m.is_file() && m.len() > 0)
        .unwrap_or(false)
    {
        Some(cand)
    } else {
        None
    }
}

fn bundled_bin_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            dirs.push(exe_dir.join("resources").join("bin"));
            dirs.push(exe_dir.join("bin"));
            dirs.push(exe_dir.to_path_buf());
        }
    }
    dirs
}

fn log_file_path() -> PathBuf {
    app_data_dir().join("app.log")
}

fn append_log(level: &str, msg: &str) {
    let dir = app_data_dir();
    let _ = fs::create_dir_all(&dir);
    let path = log_file_path();

    // 2 MB üstüne çıkarsa dosyayı sıfırla (diskte yer kaplamasın)
    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() > 2 * 1024 * 1024 {
            let _ = fs::write(&path, "");
        }
    }

    let ts = now_secs();
    let line = format!(
        "[ts:{}] [{}] {}\n",
        ts,
        level,
        msg.replace('\r', " ").replace('\n', " | ")
    );
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = f.write_all(line.as_bytes());
    }
}

fn find_tool_dir() -> Option<PathBuf> {
    // 1. Kullanıcının yerel olarak kurduğu/güncellediği tam klasör
    let local_bin = app_bin_dir();
    if local_bin.join("yt-dlp.exe").exists()
        && local_bin.join("ffmpeg.exe").exists()
        && local_bin.join("ffprobe.exe").exists()
    {
        return Some(local_bin);
    }

    // 2. Installer içine gömülen araçlar (yeni PC'de ilk açılışta direkt çalışır)
    for d in bundled_bin_dirs() {
        if d.join("yt-dlp.exe").exists() {
            return Some(d);
        }
    }

    // 3. Eksik de olsa yerel klasör
    if local_bin.join("yt-dlp.exe").exists() {
        return Some(local_bin);
    }

    // 4. Geliştirme/sunucu klasörü (varsa)
    let server_dir = PathBuf::from(r"C:\video_indirici");
    if server_dir.join("yt-dlp.exe").exists() {
        return Some(server_dir);
    }
    None
}

fn find_deno_path(tool_dir: &Path) -> Option<PathBuf> {
    let direct = tool_dir.join("deno.exe");
    if direct.exists() {
        return Some(direct);
    }
    let local = app_bin_dir().join("deno.exe");
    if local.exists() {
        return Some(local);
    }
    for d in bundled_bin_dirs() {
        let cand = d.join("deno.exe");
        if cand.exists() {
            return Some(cand);
        }
    }
    None
}

fn downloads_dir() -> PathBuf {
    std::env::var("USERPROFILE")
        .map(|p| PathBuf::from(p).join("Downloads"))
        .unwrap_or_else(|_| PathBuf::from(r"C:\"))
}

fn dir_size_mb(dir: &PathBuf) -> f64 {
    let mut total: u64 = 0;
    if let Ok(entries) = fs::read_dir(dir) {
        for e in entries.flatten() {
            if let Ok(m) = e.metadata() {
                if m.is_file() {
                    total += m.len();
                }
            }
        }
    }
    (total as f64) / (1024.0 * 1024.0)
}

fn emit_progress(app: &AppHandle, kind: &str, stage: &str, percent: f32, speed: &str, eta: &str) {
    let _ = app.emit(
        "progress",
        ProgressPayload {
            kind: kind.to_string(),
            stage: stage.to_string(),
            percent,
            speed: speed.to_string(),
            eta: eta.to_string(),
        },
    );
}

fn parse_ver(v: &str) -> Vec<u32> {
    v.trim()
        .trim_start_matches('v')
        .split('.')
        .map(|s| s.parse::<u32>().unwrap_or(0))
        .collect()
}

fn is_newer(latest: &str, current: &str) -> bool {
    parse_ver(latest) > parse_ver(current)
}

fn parse_ytdlp_progress(line: &str) -> Option<(f32, Option<String>, Option<String>)> {
    if !line.contains("[download]") {
        return None;
    }
    let pct_idx = line.find('%')?;
    let pct_str = line[..pct_idx].split_whitespace().last()?;
    let pct = pct_str.parse::<f32>().ok()?;
    let speed = line
        .split(" at ")
        .nth(1)
        .and_then(|s| s.split_whitespace().next().map(|v| v.to_string()));
    let eta = line
        .split(" ETA ")
        .nth(1)
        .and_then(|s| s.split_whitespace().next().map(|v| v.to_string()));
    Some((pct, speed, eta))
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn is_direct_gif_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let base = lower.split('?').next().unwrap_or(&lower);
    base.ends_with(".gif")
}

fn is_audio_ext_path(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "m4a" | "mp3" | "opus" | "ogg" | "aac" | "wav" | "flac"
    )
}

fn parse_moved_path(line: &str) -> Option<PathBuf> {
    let rest = line.strip_prefix("[MoveFiles] Moving file ")?;
    let (_, dst_part) = rest.rsplit_once("\" to \"")?;
    let dst = dst_part.strip_suffix('"')?;
    if dst.is_empty() {
        None
    } else {
        Some(PathBuf::from(dst))
    }
}

fn is_invalid_ig_collection_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    if !lower.contains("instagram.com/") {
        return false;
    }
    let after_scheme = lower.split_once("://").map(|(_, r)| r).unwrap_or(&lower);
    let path_raw = match after_scheme.find('/') {
        Some(idx) => &after_scheme[idx..],
        None => return false,
    };
    let path_only = path_raw.split('?').next().unwrap_or(path_raw);
    let path_only = path_only.split('#').next().unwrap_or(path_only);
    let path_only = path_only.trim_end_matches('/');
    path_only == "/reels"
        || path_only == "/reel"
        || path_only.starts_with("/reels/audio")
        || path_only.starts_with("/reels/videos")
        || path_only.starts_with("/reels/effects")
        || path_only.starts_with("/reels/trending")
        || path_only.starts_with("/reels/saved")
}

fn normalize_instagram_url(url: &str) -> String {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !lower.contains("instagram.com/") {
        return trimmed.to_string();
    }
    let after_scheme = trimmed
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or(trimmed);
    let path_raw = match after_scheme.find('/') {
        Some(idx) => &after_scheme[idx..],
        None => return trimmed.to_string(),
    };
    let path_only = path_raw.split('?').next().unwrap_or(path_raw);
    let path_only = path_only.split('#').next().unwrap_or(path_only);
    let segs: Vec<&str> = path_only.split('/').filter(|s| !s.is_empty()).collect();

    let pair = if segs.len() >= 2
        && matches!(segs[0].to_ascii_lowercase().as_str(), "reel" | "reels" | "p")
    {
        Some((segs[0].to_ascii_lowercase(), segs[1]))
    } else if segs.len() >= 3
        && matches!(segs[1].to_ascii_lowercase().as_str(), "reel" | "reels" | "p")
    {
        Some((segs[1].to_ascii_lowercase(), segs[2]))
    } else {
        None
    };

    if let Some((kind, code)) = pair {
        let code_lower = code.to_ascii_lowercase();
        if code.len() >= 5
            && !matches!(
                code_lower.as_str(),
                "audio" | "videos" | "effects" | "trending" | "saved"
            )
            && code
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            let norm_kind = if kind == "p" { "p" } else { "reel" };
            return format!("https://www.instagram.com/{}/{}/", norm_kind, code);
        }
    }
    trimmed.to_string()
}

fn probe_video_meta(ffprobe_path: &Path, file_path: &Path) -> Option<VideoMeta> {
    if !ffprobe_path.exists() || !file_path.exists() {
        return None;
    }

    let v_out = silent_cmd(ffprobe_path)
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name,pix_fmt,width,height",
            "-of",
            "default=noprint_wrappers=1",
        ])
        .arg(file_path)
        .output()
        .ok()?;
    if !v_out.status.success() {
        return None;
    }

    let mut meta = VideoMeta::default();
    let v_txt = String::from_utf8_lossy(&v_out.stdout);
    for line in v_txt.lines() {
        let trimmed = line.trim();
        if let Some(v) = trimmed.strip_prefix("codec_name=") {
            meta.vcodec = v.trim().to_ascii_lowercase();
        } else if let Some(v) = trimmed.strip_prefix("pix_fmt=") {
            meta.pix_fmt = v.trim().to_ascii_lowercase();
        } else if let Some(v) = trimmed.strip_prefix("width=") {
            meta.width = v.trim().parse::<u32>().unwrap_or(0);
        } else if let Some(v) = trimmed.strip_prefix("height=") {
            meta.height = v.trim().parse::<u32>().unwrap_or(0);
        }
    }

    if let Ok(a_out) = silent_cmd(ffprobe_path)
        .args([
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=codec_name",
            "-of",
            "csv=p=0",
        ])
        .arg(file_path)
        .output()
    {
        if a_out.status.success() {
            let a_txt = String::from_utf8_lossy(&a_out.stdout).trim().to_ascii_lowercase();
            if !a_txt.is_empty() {
                meta.acodec = Some(a_txt.lines().next().unwrap_or("").trim().to_string());
            }
        }
    }

    Some(meta)
}

fn transcode_to_h264(
    app: &AppHandle,
    bridge_status: Option<&SharedBridgeStatus>,
    ffmpeg_path: &Path,
    input_path: &Path,
    copy_video: bool,
    copy_audio: bool,
    has_audio: bool,
) -> Result<PathBuf, String> {
    let parent = input_path.parent().unwrap_or_else(|| Path::new("."));
    let stem = input_path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "BazenDeVideo".to_string());
    let tmp_out = parent.join(format!("{}_h264_tmp.mp4", stem));
    let final_out = parent.join(format!("{}.mp4", stem));
    let bak = parent.join(format!("{}_orig_bak", stem));

    let stage_text = if !copy_video {
        "H.264'e çevriliyor..."
    } else if has_audio && !copy_audio {
        "Ses AAC'ye çevriliyor..."
    } else {
        "MP4 kapsayıcıya alınıyor..."
    };

    if let Some(st) = bridge_status {
        if let Ok(mut g) = st.lock() {
            g.stage = stage_text.to_string();
            g.percent = 97.0;
        }
    }
    emit_progress(app, "download", stage_text, 97.0, "-", "-");

    let mut cmd = silent_cmd(ffmpeg_path);
    cmd.args(["-y", "-i"]).arg(input_path);
    cmd.args(["-map", "0:v:0", "-map", "0:a:0?"]);

    if copy_video {
        cmd.args(["-c:v", "copy"]);
    } else {
        cmd.args([
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "21",
            "-pix_fmt",
            "yuv420p",
            "-profile:v",
            "high",
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        ]);
    }

    if has_audio {
        if copy_audio {
            cmd.args(["-c:a", "copy"]);
        } else {
            cmd.args(["-c:a", "aac", "-b:a", "192k"]);
        }
    }

    cmd.args(["-movflags", "+faststart"]).arg(&tmp_out);

    let output = cmd
        .output()
        .map_err(|e| format!("ffmpeg dönüştürme başlatılamadı: {}", e))?;

    let ok_size = tmp_out.metadata().map(|m| m.len() > 0).unwrap_or(false);
    if !output.status.success() || !ok_size {
        let _ = fs::remove_file(&tmp_out);
        let err_raw = String::from_utf8_lossy(&output.stderr);
        let err_trim = err_raw.trim();
        let err_tail = if err_trim.len() > 300 {
            let mut idx = err_trim.len() - 300;
            while idx < err_trim.len() && !err_trim.is_char_boundary(idx) {
                idx += 1;
            }
            &err_trim[idx..]
        } else {
            err_trim
        };
        return Err(if err_tail.is_empty() {
            "Video H.264 formatına dönüştürülemedi.".to_string()
        } else {
            format!("Video H.264 formatına dönüştürülemedi: {}", err_tail)
        });
    }

    if final_out.exists() {
        let _ = fs::remove_file(&bak);
        let _ = fs::rename(&final_out, &bak);
    }

    match fs::rename(&tmp_out, &final_out) {
        Ok(_) => {
            if input_path != final_out.as_path() {
                let _ = fs::remove_file(input_path);
            }
            let _ = fs::remove_file(&bak);
            Ok(final_out)
        }
        Err(e) => {
            if bak.exists() {
                let _ = fs::rename(&bak, &final_out);
            }
            let _ = fs::remove_file(&tmp_out);
            Err(format!("Dönüştürülen dosya taşınamadı: {}", e))
        }
    }
}

fn set_bridge_error(bridge_status: Option<&SharedBridgeStatus>, err_msg: &str) {
    if let Some(st) = bridge_status {
        if let Ok(mut g) = st.lock() {
            g.active = false;
            g.last_ok = false;
            g.last_error = err_msg.to_string();
        }
    }
}

fn set_bridge_ok(bridge_status: Option<&SharedBridgeStatus>, ok_msg: &str) {
    if let Some(st) = bridge_status {
        if let Ok(mut g) = st.lock() {
            g.active = false;
            g.stage = "Tamamlandı!".to_string();
            g.percent = 100.0;
            g.last_ok = true;
            g.last_msg = ok_msg.to_string();
            g.last_error.clear();
        }
    }
}

fn run_download_local(
    app: &AppHandle,
    bridge_status: Option<&SharedBridgeStatus>,
    source: &str,
    url: String,
    format: String,
    quality: String,
    fps: String,
    bitrate: String,
) -> Result<String, String> {
    let raw_url = url.trim().to_string();
    if raw_url.is_empty() {
        append_log("WARN", &format!("[{}] Boş link ile indirme denendi.", source));
        return Err("Lütfen bir video linki yapıştır.".to_string());
    }

    if is_invalid_ig_collection_url(&raw_url) {
        let err_msg = "Geçersiz Instagram Reels sayfa/ses linki yakalandı. Videonun kendi linkiyle (/reel/KOD/) tekrar dene.".to_string();
        append_log("WARN", &format!("[{}] Geçersiz IG linki: {}", source, raw_url));
        set_bridge_error(bridge_status, &err_msg);
        return Err(err_msg);
    }

    let url = normalize_instagram_url(&raw_url);

    let fmt_norm = match format.trim().to_ascii_lowercase().as_str() {
        "audio" => "audio",
        "gif" => "gif",
        _ => "video",
    };
    let is_gif = fmt_norm == "gif";
    let out_dir = downloads_dir();

    if let Some(st) = bridge_status {
        if let Ok(mut g) = st.lock() {
            g.active = true;
            g.stage = "Başlatılıyor...".to_string();
            g.percent = 0.0;
            g.speed = "-".to_string();
            g.eta = "-".to_string();
            g.last_ok = false;
            g.last_msg.clear();
            g.last_error.clear();
        }
    }
    emit_progress(app, "download", "Başlatılıyor...", 0.0, "-", "-");

    // Doğrudan .gif linki ise yt-dlp gerektirmeden hızlıca indir
    if is_gif && is_direct_gif_url(&url) {
        append_log("INFO", &format!("[{}] Doğrudan GIF indiriliyor: {}", source, url));
        let gif_out = out_dir.join(format!("BazenDeVideo_{}.gif", now_secs()));
        if let Some(st) = bridge_status {
            if let Ok(mut g) = st.lock() {
                g.stage = "GIF indiriliyor...".to_string();
                g.percent = 35.0;
            }
        }
        emit_progress(app, "download", "GIF indiriliyor...", 35.0, "-", "-");

        let status = silent_cmd("curl.exe")
            .args([
                "-fsSL",
                "--max-time",
                "60",
                "-o",
                &gif_out.to_string_lossy(),
                &url,
            ])
            .status()
            .map_err(|e| format!("GIF indirilemedi: {}", e))?;

        if status.success() && gif_out.exists() {
            let ok_msg = format!("GIF indirildi! Klasör: {}", out_dir.display());
            set_bridge_ok(bridge_status, &ok_msg);
            emit_progress(app, "download", "Tamamlandı!", 100.0, "-", "0s");
            return Ok(ok_msg);
        } else {
            let _ = fs::remove_file(&gif_out);
            let err_msg = "GIF dosyası indirilemedi.".to_string();
            set_bridge_error(bridge_status, &err_msg);
            return Err(err_msg);
        }
    }

    let dir = find_tool_dir().ok_or_else(|| {
        let msg = "Gerekli araçlar bulunamadı. Sol menüden 'Ayarlar & Kurulum' sekmesine girip 'Eksik Araçları İndir / Kur' butonuna bas.".to_string();
        set_bridge_error(bridge_status, &msg);
        msg
    })?;

    let ytdlp_path = dir.join("yt-dlp.exe");
    let deno_opt = find_deno_path(&dir);
    let cookies_opt = find_cookies_file();
    let ffmpeg_path = dir.join("ffmpeg.exe");
    let ffprobe_path = dir.join("ffprobe.exe");
    let has_ffmpeg = ffmpeg_path.exists();
    let has_deno = deno_opt.is_some();

    if is_gif && !has_ffmpeg {
        let err_msg = "GIF dönüştürme için ffmpeg.exe gerekli. 'Ayarlar & Kurulum' sekmesinden araçları kur.".to_string();
        append_log("ERROR", &format!("[{}] GIF için ffmpeg eksik: {}", source, dir.display()));
        set_bridge_error(bridge_status, &err_msg);
        return Err(err_msg);
    }

    if fmt_norm == "audio" && !has_ffmpeg {
        let err_msg = "MP3 dönüştürme için ffmpeg.exe gerekli. 'Ayarlar & Kurulum' sekmesinden araçları kur.".to_string();
        append_log("ERROR", &format!("[{}] MP3 için ffmpeg eksik: {}", source, dir.display()));
        set_bridge_error(bridge_status, &err_msg);
        return Err(err_msg);
    }

    let ts = now_secs();
    let temp_gif_src = std::env::temp_dir().join(format!("bdv_gif_src_{}.mp4", ts));
    let out_tpl = if is_gif {
        temp_gif_src.to_string_lossy().to_string()
    } else {
        out_dir
            .join("%(title)s.%(ext)s")
            .to_string_lossy()
            .to_string()
    };

    let mut cmd = silent_cmd(&ytdlp_path);
    let old_path = std::env::var("PATH").unwrap_or_default();
    cmd.env("PATH", format!("{};{}", dir.display(), old_path));
    cmd.env("PYTHONIOENCODING", "utf-8");
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    cmd.args([
        "--newline",
        "--progress",
        "--no-playlist",
        "--concurrent-fragments",
        "8",
    ]);

    if has_ffmpeg {
        cmd.args(["--ffmpeg-location", &dir.to_string_lossy()]);
    }

    if let Some(ref deno_path) = deno_opt {
        cmd.args(["--js-runtimes", &format!("deno:{}", deno_path.display())]);
    }

    if let Some(ref cookies_path) = cookies_opt {
        cmd.arg("--cookies").arg(cookies_path);
    }

    let selected_fmt_log: String;

    if fmt_norm == "audio" {
        let br = match bitrate.as_str() {
            "320K" | "192K" | "128K" => bitrate.as_str(),
            _ => "192K",
        };
        selected_fmt_log = format!("mp3 ({})", br);
        cmd.args([
            "-x",
            "--audio-format",
            "mp3",
            "--audio-quality",
            br,
            "-o",
            &out_tpl,
            &url,
        ]);
    } else if is_gif {
        let target_res = if quality == "480" { "480" } else { "720" };
        let sort_expr = format!("res:{},vcodec:h264,acodec:aac,ext:mp4:m4a", target_res);
        let fmt_expr = "bv*[vcodec!=none]+ba/b[vcodec!=none]/bv*[vcodec!=none]";
        selected_fmt_log = format!("-S {} -f {}", sort_expr, fmt_expr);
        cmd.args([
            "-S",
            &sort_expr,
            "-f",
            fmt_expr,
            "--merge-output-format",
            "mp4",
            "-o",
            &out_tpl,
            &url,
        ]);
    } else {
        // -S içindeki res: kısa kenarı baz alır (dikey 1080x1920 Reels dahil doğru seçer)
        let sort_expr = match (quality.as_str(), fps.as_str()) {
            (q @ ("2160" | "1440" | "1080" | "720" | "480" | "360"), f @ ("60" | "30")) => {
                format!("res:{},fps:{},vcodec:h264,acodec:aac,ext:mp4:m4a", q, f)
            }
            (q @ ("2160" | "1440" | "1080" | "720" | "480" | "360"), _) => {
                format!("res:{},vcodec:h264,fps,acodec:aac,ext:mp4:m4a", q)
            }
            (_, f @ ("60" | "30")) => {
                format!("res,fps:{},vcodec:h264,acodec:aac,ext:mp4:m4a", f)
            }
            _ => "res,fps,vcodec:h264,acodec:aac,ext:mp4:m4a".to_string(),
        };

        let fmt_expr = if !has_ffmpeg {
            "b[vcodec!=none][ext=mp4]/b[vcodec!=none]"
        } else {
            "bv*[vcodec!=none]+ba/b[vcodec!=none]/bv*[vcodec!=none]"
        };

        selected_fmt_log = format!("-S {} -f {}", sort_expr, fmt_expr);
        cmd.args(["-S", &sort_expr, "-f", fmt_expr]);
        if has_ffmpeg {
            cmd.args(["--merge-output-format", "mp4"]);
        }
        cmd.args(["-o", &out_tpl, &url]);
    }

    append_log(
        "INFO",
        &format!(
            "[{}] İndirme başlatıldı: format={} quality={} fps={} bitrate={} ffmpeg={} ffprobe={} deno={} cookies={} dir={} fmt={} url={}",
            source,
            fmt_norm,
            quality,
            fps,
            bitrate,
            has_ffmpeg,
            ffprobe_path.exists(),
            has_deno,
            cookies_opt.is_some(),
            dir.display(),
            selected_fmt_log,
            url
        ),
    );

    let mut child = cmd.spawn().map_err(|e| {
        let msg = format!("yt-dlp başlatılamadı: {}", e);
        append_log("ERROR", &msg);
        set_bridge_error(bridge_status, &msg);
        msg
    })?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let source_err = source.to_string();

    let err_handle = std::thread::spawn(move || {
        let mut err_text = String::new();
        if let Some(e) = stderr {
            let reader = BufReader::new(e);
            for line in reader.lines().flatten() {
                if line.contains("WARNING:") {
                    append_log("WARN", &format!("[{}] {}", source_err, line.trim()));
                }
                err_text.push_str(&line);
                err_text.push('\n');
            }
        }
        err_text
    });

    let mut merged_path: Option<PathBuf> = None;
    let mut last_video_dest_path: Option<PathBuf> = None;
    let mut last_dest_path: Option<PathBuf> = None;

    if let Some(out) = stdout {
        let reader = BufReader::new(out);
        for line in reader.lines().flatten() {
            if line.contains("Downloading 1 format")
                || line.contains("[Merger]")
                || line.contains("[VideoRemuxer]")
                || line.contains("[MoveFiles]")
                || line.contains("Destination:")
            {
                append_log("INFO", &format!("[{}] yt-dlp: {}", source, line.trim()));
            }

            if let Some(rest) = line.strip_prefix("[Merger] Merging formats into \"") {
                if let Some(p) = rest.strip_suffix('"') {
                    merged_path = Some(PathBuf::from(p));
                }
            } else if let Some(p) = parse_moved_path(&line) {
                merged_path = Some(p);
            } else if line.contains("[VideoRemuxer]") {
                if let Some(idx) = line.find("Destination: ") {
                    let p = line[idx + "Destination: ".len()..].trim();
                    if !p.is_empty() {
                        merged_path = Some(PathBuf::from(p));
                    }
                }
            } else if let Some(idx) = line.find("Destination: ") {
                let p = line[idx + "Destination: ".len()..].trim();
                if !p.is_empty() {
                    let pb = PathBuf::from(p);
                    if !is_audio_ext_path(&pb) {
                        last_video_dest_path = Some(pb.clone());
                    }
                    last_dest_path = Some(pb);
                }
            } else if let Some(rest) = line.strip_prefix("[download] ") {
                if let Some(p) = rest.strip_suffix(" has already been downloaded") {
                    let pb = PathBuf::from(p.trim());
                    if !is_audio_ext_path(&pb) {
                        last_video_dest_path = Some(pb.clone());
                    }
                    last_dest_path = Some(pb);
                }
            }

            if let Some((pct, sp, eta)) = parse_ytdlp_progress(&line) {
                let speed = sp.as_deref().unwrap_or("-");
                let eta_s = eta.as_deref().unwrap_or("-");
                if let Some(st) = bridge_status {
                    if let Ok(mut g) = st.lock() {
                        g.stage = "İndiriliyor...".to_string();
                        g.percent = pct;
                        g.speed = speed.to_string();
                        g.eta = eta_s.to_string();
                    }
                }
                emit_progress(app, "download", "İndiriliyor...", pct, speed, eta_s);
            } else if line.contains("[Merger]") {
                if let Some(st) = bridge_status {
                    if let Ok(mut g) = st.lock() {
                        g.stage = "Video ve ses birleştiriliyor...".to_string();
                        g.percent = 95.0;
                    }
                }
                emit_progress(
                    app,
                    "download",
                    "Video ve ses birleştiriliyor...",
                    95.0,
                    "-",
                    "-",
                );
            } else if line.contains("[ExtractAudio]") {
                if let Some(st) = bridge_status {
                    if let Ok(mut g) = st.lock() {
                        g.stage = "MP3'e dönüştürülüyor...".to_string();
                        g.percent = 99.0;
                    }
                }
                emit_progress(
                    app,
                    "download",
                    "MP3'e dönüştürülüyor...",
                    99.0,
                    "-",
                    "-",
                );
            }
        }
    }

    let status = child
        .wait()
        .map_err(|e| format!("yt-dlp beklenirken hata: {}", e))?;
    let err_text = err_handle.join().unwrap_or_default();

    if status.success() {
        if is_gif {
            if let Some(st) = bridge_status {
                if let Ok(mut g) = st.lock() {
                    g.stage = "GIF'e dönüştürülüyor...".to_string();
                    g.percent = 95.0;
                }
            }
            emit_progress(app, "download", "GIF'e dönüştürülüyor...", 95.0, "-", "-");

            let gif_out = out_dir.join(format!("BazenDeVideo_{}.gif", ts));
            let scale_w = if quality == "480" {
                "480"
            } else if quality == "720" {
                "720"
            } else {
                "min(720\\,iw)"
            };
            let vf = format!(
                "fps=12,scale={}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5",
                scale_w
            );

            let ff_status = silent_cmd(&ffmpeg_path)
                .args([
                    "-y",
                    "-i",
                    &temp_gif_src.to_string_lossy(),
                    "-vf",
                    &vf,
                    "-loop",
                    "0",
                    &gif_out.to_string_lossy(),
                ])
                .status();

            let _ = fs::remove_file(&temp_gif_src);

            match ff_status {
                Ok(s) if s.success() && gif_out.exists() => {
                    let ok_msg = format!("GIF hazır! Klasör: {}", out_dir.display());
                    append_log("INFO", &format!("[{}] GIF başarılı: {}", source, url));
                    set_bridge_ok(bridge_status, &ok_msg);
                    emit_progress(app, "download", "Tamamlandı!", 100.0, "-", "0s");
                    return Ok(ok_msg);
                }
                _ => {
                    let _ = fs::remove_file(&gif_out);
                    let err_msg = "FFmpeg GIF dönüştürme başarısız oldu.".to_string();
                    append_log("ERROR", &format!("[{}] {}", source, err_msg));
                    set_bridge_error(bridge_status, &err_msg);
                    return Err(err_msg);
                }
            }
        }

        let resolved_downloaded = merged_path
            .filter(|p| p.exists())
            .or_else(|| last_video_dest_path.filter(|p| p.exists()))
            .or_else(|| {
                last_dest_path.map(|p| {
                    if !p.exists() && p.with_extension("mp4").exists() {
                        p.with_extension("mp4")
                    } else {
                        p
                    }
                })
            });

        let mut extra_note = String::new();
        if fmt_norm == "video" {
            if let Some(ref downloaded_path) = resolved_downloaded {
                let ext = downloaded_path
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();

                if is_audio_ext_path(downloaded_path) {
                    let err_msg = format!(
                        "Bu video sadece ses olarak indi (.{}). yt-dlp güncel olmayabilir veya bu linkte görüntü akışı yok.",
                        ext
                    );
                    append_log(
                        "ERROR",
                        &format!(
                            "[{}] Ses uzantısı yakalandı ({}): {}",
                            source,
                            downloaded_path.display(),
                            url
                        ),
                    );
                    set_bridge_error(bridge_status, &err_msg);
                    return Err(err_msg);
                }

                let probed = probe_video_meta(&ffprobe_path, downloaded_path);
                match probed {
                    Some(ref meta) if meta.vcodec.is_empty() => {
                        let err_msg = "İndirilen dosyada görüntü akışı bulunamadı (sadece ses indi). yt-dlp'yi güncelleyip tekrar dene.".to_string();
                        append_log(
                            "ERROR",
                            &format!(
                                "[{}] ffprobe görüntü akışı bulamadı: {}",
                                source,
                                downloaded_path.display()
                            ),
                        );
                        set_bridge_error(bridge_status, &err_msg);
                        return Err(err_msg);
                    }
                    Some(ref meta) => {
                        let short_side = meta.short_side();
                        let video_ok = meta.vcodec == "h264" && meta.pix_fmt == "yuv420p";
                        let has_audio = meta.acodec.is_some();
                        let audio_ok = match meta.acodec.as_deref() {
                            None => true,
                            Some("aac") => true,
                            Some(_) => false,
                        };
                        let ext_ok = ext == "mp4";

                        if video_ok && audio_ok && ext_ok {
                            append_log(
                                "INFO",
                                &format!(
                                    "[{}] Dosya doğrulandı: video={}/{} {}x{} ses={} path={}",
                                    source,
                                    meta.vcodec,
                                    meta.pix_fmt,
                                    meta.width,
                                    meta.height,
                                    meta.acodec.as_deref().unwrap_or("yok"),
                                    downloaded_path.display()
                                ),
                            );
                        } else {
                            append_log(
                                "WARN",
                                &format!(
                                    "[{}] Uyumsuz akış algılandı: video={}/{} {}x{} ses={} ext={} path={}",
                                    source,
                                    meta.vcodec,
                                    meta.pix_fmt,
                                    meta.width,
                                    meta.height,
                                    meta.acodec.as_deref().unwrap_or("yok"),
                                    ext,
                                    downloaded_path.display()
                                ),
                            );

                            let can_transcode_video = short_side > 0 && short_side <= 1080;
                            if has_ffmpeg && (video_ok || can_transcode_video) {
                                match transcode_to_h264(
                                    app,
                                    bridge_status,
                                    &ffmpeg_path,
                                    downloaded_path,
                                    video_ok,
                                    audio_ok,
                                    has_audio,
                                ) {
                                    Ok(new_path) => {
                                        append_log(
                                            "INFO",
                                            &format!(
                                                "[{}] MP4/H.264 uyumlu hale getirildi: {}",
                                                source,
                                                new_path.display()
                                            ),
                                        );
                                        if !video_ok && !audio_ok {
                                            extra_note = format!(" ({} → H.264/AAC'ye çevrildi)", meta.vcodec);
                                        } else if !video_ok {
                                            extra_note = format!(
                                                " ({}/{} → H.264 yuv420p'ye çevrildi)",
                                                meta.vcodec,
                                                if meta.pix_fmt.is_empty() { "?" } else { &meta.pix_fmt }
                                            );
                                        } else if !audio_ok {
                                            extra_note = format!(
                                                " (ses {} → AAC'ye çevrildi)",
                                                meta.acodec.as_deref().unwrap_or("?")
                                            );
                                        } else {
                                            extra_note = " (MP4 kapsayıcıya alındı)".to_string();
                                        }
                                    }
                                    Err(e) => {
                                        append_log("WARN", &format!("[{}] {}", source, e));
                                        extra_note = format!(
                                            " (kodek: {} — siyah açılırsa VLC ile aç)",
                                            meta.vcodec
                                        );
                                    }
                                }
                            } else {
                                extra_note = format!(
                                    " (kodek: {} {}p — görüntü gelmezse 1080p seç veya VLC ile aç)",
                                    meta.vcodec, short_side
                                );
                            }
                        }
                    }
                    None => {
                        append_log(
                            "INFO",
                            &format!(
                                "[{}] ffprobe yok/çalışmadı, doğrulama atlandı: {}",
                                source,
                                downloaded_path.display()
                            ),
                        );
                    }
                }
            }
        }

        let label = if fmt_norm == "audio" {
            "Ses (MP3)"
        } else {
            "Video (MP4)"
        };
        let ok_msg = format!("{} indirildi!{} Klasör: {}", label, extra_note, out_dir.display());
        append_log("INFO", &format!("[{}] İndirme başarılı ({}): {}", source, fmt_norm, url));
        set_bridge_ok(bridge_status, &ok_msg);
        emit_progress(app, "download", "Tamamlandı!", 100.0, "-", "0s");
        Ok(ok_msg)
    } else {
        let _ = fs::remove_file(&temp_gif_src);
        let err_msg = if err_text.trim().is_empty() {
            "İndirme başarısız oldu.".to_string()
        } else {
            err_text
        };
        append_log(
            "ERROR",
            &format!("[{}] İndirme hatası ({}): {}", source, url, err_msg.trim()),
        );
        set_bridge_error(bridge_status, &err_msg);
        Err(err_msg)
    }
}

fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Private-Network: true\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

fn start_local_bridge(app: AppHandle, status: SharedBridgeStatus) {
    std::thread::spawn(move || {
        let listener = match TcpListener::bind(BRIDGE_ADDR) {
            Ok(l) => l,
            Err(e) => {
                append_log("ERROR", &format!("Köprü başlatılamadı ({}): {}", BRIDGE_ADDR, e));
                return;
            }
        };

        for stream in listener.incoming().flatten() {
            let app_c = app.clone();
            let status_c = status.clone();
            std::thread::spawn(move || {
                let mut stream = stream;
                let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));

                let mut buf = Vec::with_capacity(4096);
                let mut tmp = [0u8; 1024];
                let header_end;
                loop {
                    match stream.read(&mut tmp) {
                        Ok(0) => return,
                        Ok(n) => {
                            buf.extend_from_slice(&tmp[..n]);
                            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                                header_end = pos + 4;
                                break;
                            }
                            if buf.len() > 32768 {
                                return;
                            }
                        }
                        Err(_) => return,
                    }
                }

                let header_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
                let first_line = header_str.lines().next().unwrap_or("");
                let mut parts = first_line.split_whitespace();
                let method = parts.next().unwrap_or("");
                let path = parts.next().unwrap_or("");

                if method == "OPTIONS" {
                    write_http_response(&mut stream, "204 No Content", "text/plain", "");
                    return;
                }

                if method == "GET" && path == "/ping" {
                    let body = serde_json::json!({ "ok": true, "version": CURRENT_VERSION }).to_string();
                    write_http_response(&mut stream, "200 OK", "application/json", &body);
                    return;
                }

                if method == "GET" && path == "/api/status" {
                    let body = status_c
                        .lock()
                        .map(|g| serde_json::to_string(&*g).unwrap_or_else(|_| "{}".to_string()))
                        .unwrap_or_else(|_| "{}".to_string());
                    write_http_response(&mut stream, "200 OK", "application/json", &body);
                    return;
                }

                if method == "POST" && path == "/api/download" {
                    let content_length: usize = header_str
                        .lines()
                        .find_map(|l| {
                            let lower = l.to_ascii_lowercase();
                            if lower.starts_with("content-length:") {
                                l.split(':').nth(1)?.trim().parse().ok()
                            } else {
                                None
                            }
                        })
                        .unwrap_or(0);

                    let mut body_bytes = buf[header_end..].to_vec();
                    while body_bytes.len() < content_length && body_bytes.len() < 65536 {
                        match stream.read(&mut tmp) {
                            Ok(0) | Err(_) => break,
                            Ok(n) => body_bytes.extend_from_slice(&tmp[..n]),
                        }
                    }
                    if content_length > 0 && body_bytes.len() > content_length {
                        body_bytes.truncate(content_length);
                    }

                    let req: BridgeDownloadReq = match serde_json::from_slice(&body_bytes) {
                        Ok(r) => r,
                        Err(_) => {
                            write_http_response(
                                &mut stream,
                                "400 Bad Request",
                                "application/json",
                                r#"{"error":"Geçersiz istek verisi."}"#,
                            );
                            return;
                        }
                    };

                    if req.url.trim().is_empty() {
                        write_http_response(
                            &mut stream,
                            "400 Bad Request",
                            "application/json",
                            r#"{"error":"Video linki boş."}"#,
                        );
                        return;
                    }

                    if let Ok(g) = status_c.lock() {
                        if g.active {
                            write_http_response(
                                &mut stream,
                                "409 Conflict",
                                "application/json",
                                r#"{"error":"Şu an devam eden bir indirme var, bitmesini bekle."}"#,
                            );
                            return;
                        }
                    }

                    let app_dl = app_c.clone();
                    let status_dl = status_c.clone();
                    let req_source = req.source.clone();
                    std::thread::spawn(move || {
                        let _ = run_download_local(
                            &app_dl,
                            Some(&status_dl),
                            &req_source,
                            req.url,
                            req.format,
                            req.quality,
                            req.fps,
                            req.bitrate,
                        );
                    });

                    write_http_response(
                        &mut stream,
                        "200 OK",
                        "application/json",
                        r#"{"ok":true,"message":"İndirme başlatıldı."}"#,
                    );
                    return;
                }

                write_http_response(
                    &mut stream,
                    "404 Not Found",
                    "application/json",
                    r#"{"error":"Bulunamadı"}"#,
                );
            });
        }
    });
}

#[tauri::command]
fn get_app_version() -> String {
    CURRENT_VERSION.to_string()
}

#[tauri::command]
fn check_local_tools() -> String {
    let dir = match find_tool_dir() {
        Some(d) => d,
        None => return "Kurulu değil (yt-dlp ve ffmpeg eksik)".to_string(),
    };
    let yt = dir.join("yt-dlp.exe").exists();
    let ff = dir.join("ffmpeg.exe").exists();
    let fp = dir.join("ffprobe.exe").exists();
    let dn = find_deno_path(&dir).is_some();
    let mb = dir_size_mb(&dir);

    if yt && ff && fp {
        if dn {
            format!(
                "Hazır (yt-dlp + ffmpeg + ffprobe + deno, ~{:.0} MB): {}",
                mb,
                dir.display()
            )
        } else {
            format!(
                "Hazır (yt-dlp + ffmpeg + ffprobe, ~{:.0} MB): {}",
                mb,
                dir.display()
            )
        }
    } else {
        format!(
            "Eksik var -> yt-dlp: {}, ffmpeg: {}, ffprobe: {}, deno (opsiyonel): {} ({})",
            if yt { "Var" } else { "Yok" },
            if ff { "Var" } else { "Yok" },
            if fp { "Var" } else { "Yok" },
            if dn { "Var" } else { "Yok" },
            dir.display()
        )
    }
}

#[derive(Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

#[tauri::command]
async fn check_for_update() -> Result<UpdateCheckResult, String> {
    let repo = GITHUB_REPO.trim().trim_matches('/');
    if repo.is_empty() || !repo.contains('/') {
        return Err("GitHub repo adı ayarlanmamış. src/main.rs içindeki GITHUB_REPO satırını güncelle.".to_string());
    }

    let url = format!("https://api.github.com/repos/{}/releases/latest", repo);
    let ua = format!("BazenDeVideo/{}", CURRENT_VERSION);
    let output = silent_cmd("curl.exe")
        .args([
            "-sSL",
            "--connect-timeout",
            "10",
            "--max-time",
            "20",
            "-H",
            "Accept: application/vnd.github+json",
            "-H",
            &format!("User-Agent: {}", ua),
            "-w",
            "\n%{http_code}",
            &url,
        ])
        .output()
        .map_err(|e| format!("Güncelleme kontrol edilemedi: {}", e))?;

    let raw = String::from_utf8_lossy(&output.stdout).to_string();
    let (body, status_line) = match raw.rsplit_once('\n') {
        Some((b, code)) => (b.trim(), code.trim()),
        None => ("", raw.trim()),
    };

    if !output.status.success() && (status_line.is_empty() || status_line == "000") {
        append_log("WARN", &format!("GitHub güncelleme kontrol hatası: çıkış={}", output.status));
        return Err("GitHub'a ulaşılamadı. İnternet bağlantını kontrol et.".to_string());
    }

    match status_line {
        "200" => {}
        "404" => {
            return Err("GitHub'da yayınlanmış sürüm (Release) bulunamadı veya repo gizli (Private).".to_string());
        }
        "403" => {
            return Err("GitHub API istek limiti doldu. Biraz sonra tekrar dene.".to_string());
        }
        other => {
            append_log("WARN", &format!("GitHub güncelleme HTTP {}: {}", other, url));
            return Err(format!("GitHub yanıt hatası (HTTP {}).", other));
        }
    }

    let release: GithubRelease =
        serde_json::from_str(body).map_err(|_| "GitHub sürüm bilgisi okunamadı.".to_string())?;

    let latest = release
        .tag_name
        .trim()
        .trim_start_matches(|c| c == 'v' || c == 'V')
        .to_string();
    let mut parts: Vec<u32> = latest
        .split('.')
        .map(|s| {
            let digits: String = s.chars().take_while(|c| c.is_ascii_digit()).collect();
            digits.parse::<u32>().unwrap_or(0)
        })
        .collect();
    while parts.len() < 3 {
        parts.push(0);
    }
    let latest_cmp = parts
        .iter()
        .map(|n| n.to_string())
        .collect::<Vec<_>>()
        .join(".");
    let has_update = is_newer(&latest_cmp, CURRENT_VERSION);

    let exe_asset = release
        .assets
        .iter()
        .find(|a| {
            let n = a.name.to_ascii_lowercase();
            n.ends_with("-setup.exe") || n.ends_with("_setup.exe") || n.ends_with("setup.exe")
        })
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
        });

    let dl_url = exe_asset
        .map(|a| a.browser_download_url.clone())
        .unwrap_or_default();

    if has_update && dl_url.is_empty() {
        return Err(format!(
            "Yeni sürüm (v{}) bulundu ama Release içinde kurulum (.exe) dosyası yok.",
            latest
        ));
    }

    append_log(
        "INFO",
        &format!(
            "GitHub sürüm kontrolü: mevcut={} son={} yeni_var={}",
            CURRENT_VERSION, latest, has_update
        ),
    );

    Ok(UpdateCheckResult {
        current: CURRENT_VERSION.to_string(),
        latest,
        has_update,
        download_url: dl_url,
        notes: release.body.unwrap_or_default(),
    })
}

#[tauri::command]
async fn install_update(app: AppHandle, download_url: String) -> Result<String, String> {
    let url = download_url.trim();
    if !url.starts_with("https://github.com/")
        && !url.starts_with("https://objects.githubusercontent.com/")
    {
        return Err("Geçersiz güncelleme indirme adresi.".to_string());
    }

    append_log("INFO", &format!("Güncelleme indiriliyor: {}", url));
    emit_progress(&app, "update", "Güncelleme GitHub'dan indiriliyor...", 10.0, "-", "-");
    let setup_path = std::env::temp_dir().join("BazenDeVideo-Update.exe");
    let _ = fs::remove_file(&setup_path);

    let ua = format!("BazenDeVideo/{}", CURRENT_VERSION);
    let status = silent_cmd("curl.exe")
        .args([
            "-fsSL",
            "--connect-timeout",
            "20",
            "--retry",
            "2",
            "-H",
            &format!("User-Agent: {}", ua),
            "-o",
            &setup_path.to_string_lossy(),
            url,
        ])
        .status()
        .map_err(|e| format!("Güncelleme indirilemedi: {}", e))?;

    let ok_size = setup_path
        .metadata()
        .map(|m| m.len() > 100 * 1024)
        .unwrap_or(false);
    if !status.success() || !ok_size {
        let _ = fs::remove_file(&setup_path);
        append_log("ERROR", &format!("Güncelleme dosyası indirilemedi: {}", url));
        return Err("Güncelleme dosyası GitHub'dan indirilemedi.".to_string());
    }

    emit_progress(&app, "update", "Kurulum başlatılıyor...", 100.0, "-", "0s");

    Command::new(&setup_path)
        .spawn()
        .map_err(|e| format!("Kurulum başlatılamadı: {}", e))?;

    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(800));
        std::process::exit(0);
    });

    Ok("Kurulum başlatıldı, uygulama kapanıyor...".to_string())
}

#[tauri::command]
async fn install_local_ytdlp(app: AppHandle, include_deno: Option<bool>) -> Result<String, String> {
    let want_deno = include_deno.unwrap_or(false);
    let existing = find_tool_dir();
    let bundled_ok = existing
        .as_ref()
        .map(|d| {
            d.join("yt-dlp.exe").exists()
                && d.join("ffmpeg.exe").exists()
                && d.join("ffprobe.exe").exists()
        })
        .unwrap_or(false);
    let deno_already = existing
        .as_ref()
        .map(|d| find_deno_path(d).is_some())
        .unwrap_or(false);

    let bin = app_bin_dir();
    fs::create_dir_all(&bin).map_err(|e| format!("Klasör oluşturulamadı: {}", e))?;

    if !bundled_ok {
        // 1. yt-dlp.exe
        let yt_target = bin.join("yt-dlp.exe");
        if !yt_target.exists() {
            emit_progress(&app, "install", "yt-dlp.exe indiriliyor...", 15.0, "-", "-");
            let s = silent_cmd("curl.exe")
                .args([
                    "-fsSL",
                    "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
                    "-o",
                    &yt_target.to_string_lossy(),
                ])
                .status()
                .map_err(|e| format!("yt-dlp indirilemedi: {}", e))?;
            if !s.success() || !yt_target.exists() {
                let _ = fs::remove_file(&yt_target);
                return Err("yt-dlp.exe indirilemedi. İnternet bağlantını kontrol et.".to_string());
            }
        }

        // 2. ffmpeg.exe + ffprobe.exe
        let ff_target = bin.join("ffmpeg.exe");
        let fp_target = bin.join("ffprobe.exe");
        if !ff_target.exists() || !fp_target.exists() {
            emit_progress(
                &app,
                "install",
                "ffmpeg ve ffprobe indiriliyor (biraz sürebilir)...",
                65.0,
                "-",
                "-",
            );
            let ff_zip = bin.join("ffmpeg.zip");
            let ff_tmp = bin.join("ff_tmp");
            let s = silent_cmd("curl.exe")
                .args([
                    "-fsSL",
                    "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
                    "-o",
                    &ff_zip.to_string_lossy(),
                ])
                .status()
                .map_err(|e| format!("FFmpeg indirilemedi: {}", e))?;
            if !s.success() || !ff_zip.exists() {
                let _ = fs::remove_file(&ff_zip);
                return Err("ffmpeg indirilemedi. İnternet bağlantını kontrol et.".to_string());
            }
            emit_progress(&app, "install", "ffmpeg çıkarılıyor...", 90.0, "-", "-");
            let ps_cmd = format!(
                "Expand-Archive -Path '{}' -DestinationPath '{}' -Force; Get-ChildItem -Path '{}' -Recurse -Filter 'ffmpeg.exe' | Copy-Item -Destination '{}' -Force; Get-ChildItem -Path '{}' -Recurse -Filter 'ffprobe.exe' | Copy-Item -Destination '{}' -Force",
                ff_zip.display(),
                ff_tmp.display(),
                ff_tmp.display(),
                bin.join("ffmpeg.exe").display(),
                ff_tmp.display(),
                bin.join("ffprobe.exe").display()
            );
            let _ = silent_cmd("powershell")
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_cmd])
                .status();
            let _ = fs::remove_file(&ff_zip);
            let _ = fs::remove_dir_all(&ff_tmp);
        }
    }

    // 3. deno.exe (opsiyonel)
    let deno_target = bin.join("deno.exe");
    if want_deno && !deno_target.exists() && !deno_already {
        emit_progress(&app, "install", "deno.exe indiriliyor...", 40.0, "-", "-");
        let deno_zip = bin.join("deno.zip");
        let s = silent_cmd("curl.exe")
            .args([
                "-fsSL",
                "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip",
                "-o",
                &deno_zip.to_string_lossy(),
            ])
            .status()
            .map_err(|e| format!("Deno indirilemedi: {}", e))?;
        if s.success() && deno_zip.exists() {
            emit_progress(&app, "install", "deno.exe çıkarılıyor...", 55.0, "-", "-");
            let ps_cmd = format!(
                "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
                deno_zip.display(),
                bin.display()
            );
            let _ = silent_cmd("powershell")
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_cmd])
                .status();
        }
        let _ = fs::remove_file(&deno_zip);
    }

    emit_progress(&app, "install", "Kurulum tamamlandı!", 100.0, "-", "0s");
    Ok(check_local_tools())
}

#[tauri::command]
async fn update_local_ytdlp() -> Result<String, String> {
    let dir = find_tool_dir().ok_or_else(|| "Önce araçları kurmalısın.".to_string())?;
    let ytdlp_path = dir.join("yt-dlp.exe");
    let output = silent_cmd(&ytdlp_path)
        .arg("-U")
        .output()
        .map_err(|e| format!("yt-dlp güncellenemedi: {}", e))?;

    let out = String::from_utf8_lossy(&output.stdout).to_string();
    let err = String::from_utf8_lossy(&output.stderr).to_string();
    if output.status.success() {
        Ok(if out.trim().is_empty() {
            "yt-dlp güncel.".to_string()
        } else {
            out.trim().to_string()
        })
    } else {
        Err(if err.trim().is_empty() {
            out.trim().to_string()
        } else {
            err.trim().to_string()
        })
    }
}

#[tauri::command]
async fn download_local(
    app: AppHandle,
    url: String,
    format: String,
    quality: String,
    fps: String,
    bitrate: String,
) -> Result<String, String> {
    run_download_local(&app, None, "uygulama", url, format, quality, fps, bitrate)
}

#[tauri::command]
fn open_downloads() {
    let _ = Command::new("explorer").arg(downloads_dir()).spawn();
}

#[tauri::command]
fn get_logs() -> String {
    let path = log_file_path();
    match fs::read_to_string(&path) {
        Ok(text) => {
            let lines: Vec<&str> = text.lines().collect();
            let start = lines.len().saturating_sub(150);
            if lines.is_empty() {
                "Henüz log kaydı yok.".to_string()
            } else {
                lines[start..].join("\n")
            }
        }
        Err(_) => "Henüz log dosyası oluşturulmadı.".to_string(),
    }
}

#[tauri::command]
fn open_log_file() {
    let path = log_file_path();
    if !path.exists() {
        append_log("INFO", "Log dosyası oluşturuldu.");
    }
    let _ = Command::new("notepad").arg(&path).spawn();
}

#[tauri::command]
fn clear_logs() -> String {
    let path = log_file_path();
    let _ = fs::write(&path, "");
    append_log("INFO", "Loglar temizlendi.");
    "Log kayıtları temizlendi.".to_string()
}

#[tauri::command]
fn prepare_extension() -> Result<String, String> {
    let base = downloads_dir().join("BazenDeVideo-Eklenti");

    fs::create_dir_all(&base).map_err(|e| format!("Klasör oluşturulamadı: {}", e))?;

    let text_files = [
        ("manifest.json", EXT_MANIFEST),
        ("background.js", EXT_BACKGROUND),
        ("content.css", EXT_CONTENT_CSS),
        ("content.js", EXT_CONTENT_JS),
        ("popup.html", EXT_POPUP_HTML),
        ("popup.js", EXT_POPUP_JS),
    ];

    for (name, content) in text_files {
        fs::write(base.join(name), content)
            .map_err(|e| format!("{} yazılamadı: {}", name, e))?;
    }

    fs::write(base.join("icon32.png"), EXT_ICON_32)
        .map_err(|e| format!("icon32.png yazılamadı: {}", e))?;
    fs::write(base.join("icon128.png"), EXT_ICON_128)
        .map_err(|e| format!("icon128.png yazılamadı: {}", e))?;

    let path_str = base.to_string_lossy().to_string();
    let escaped = path_str.replace('\'', "''");
    let _ = silent_cmd("powershell")
        .args([
            "-NoProfile",
            "-WindowStyle",
            "Hidden",
            "-Command",
            &format!("Set-Clipboard -Value '{}'", escaped),
        ])
        .status();
    let _ = Command::new("explorer").arg(&base).spawn();

    Ok(format!(
        "Eklenti İndirilenler klasörüne çıkarıldı ve yolu panoya kopyalandı:\n{}\n\nChrome/Edge'de chrome://extensions → Geliştirici Modu → Paketlenmemiş öğe yükle → bu klasörü seç.",
        path_str
    ))
}

fn main() {
    // WebView2 siyah kutu / GPU compositor çizim hatalarını engelle
    if std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_err() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-gpu-compositing",
        );
    }

    let bridge_status: SharedBridgeStatus = Arc::new(Mutex::new(BridgeStatus::default()));

    tauri::Builder::default()
        .setup(move |app| {
            append_log("INFO", &format!("Bazen De Video v{} başlatıldı.", CURRENT_VERSION));
            start_local_bridge(app.handle().clone(), bridge_status.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_version,
            check_local_tools,
            check_for_update,
            install_update,
            install_local_ytdlp,
            update_local_ytdlp,
            download_local,
            open_downloads,
            prepare_extension,
            get_logs,
            open_log_file,
            clear_logs
        ])
        .run(tauri::generate_context!())
        .expect("Tauri başlatılamadı");
}
