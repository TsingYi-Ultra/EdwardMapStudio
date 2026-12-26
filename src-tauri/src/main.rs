#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod native;
use edward_map_studio::{atomic, backup, project, world};
use rfd::FileDialog;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    Manager, State,
};
type Res<T> = Result<T, String>;
const MANIFEST: &[u8] = include_bytes!("../resources/hoi4/manifest.json");
const VICTORIA: &[u8] = include_bytes!("../resources/vic3/manifest.json");
const REPAIR: &str = "内置资源缺失或损坏，请重新运行 Edward Map Studio 1.1.5 安装程序。";
fn resource(dir: &Path, name: &str) -> Res<Vec<u8>> {
    let (dir, manifest, name) = match name {
        "vic3.bin" | "victoria.png" | "vic3-native.json" => (
            dir.with_file_name("vic3"),
            VICTORIA,
            match name {
                "vic3.bin" => "world.bin",
                "victoria.png" => name,
                _ => "native.json",
            },
        ),
        "hoi4-native.json" => (dir.to_owned(), MANIFEST, "native.json"),
        "world.bin" | "atlas.png" | "serif.ttf" => (dir.to_owned(), MANIFEST, name),
        _ => return Err(REPAIR.into()),
    };
    let bytes = fs::read(dir.join("manifest.json")).map_err(|_| REPAIR)?;
    if bytes != manifest {
        return Err(REPAIR.into());
    }
    let m: Value = serde_json::from_slice(manifest).map_err(|_| REPAIR)?;
    let r = m["resources"]
        .as_array()
        .and_then(|a| a.iter().find(|v| v["file"] == name))
        .ok_or(REPAIR)?;
    let len = r["bytes"].as_u64().ok_or(REPAIR)?;
    let b = world::bytes(&dir.join(name), len).map_err(|_| REPAIR)?;
    if b.len() as u64 != len || format!("{:x}", Sha256::digest(&b)) != r["sha256"] {
        return Err(REPAIR.into());
    }
    Ok(b)
}
#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(default)]
struct Settings {
    recent: Vec<PathBuf>,
    matte: bool,
    dark: bool,
    language: String,
}
struct Storage {
    // 仅隔离的便携验证实例使用独占新目录，不打开系统文件选择器。
    verification: Option<PathBuf>,
    dir: PathBuf,
    prefs: Mutex<Settings>,
    resources: PathBuf,
    allowed: Mutex<Vec<PathBuf>>,
    png: Mutex<Option<PathBuf>>,
    archive: Mutex<Option<(PathBuf, String)>>,
    io: Mutex<()>,
}
impl Storage {
    fn language(&self) -> String {
        self.prefs.lock().unwrap().language.clone()
    }
    fn file(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }
    fn update(&self, f: impl FnOnce(&mut Settings)) -> Res<()> {
        let mut p = self.prefs.lock().unwrap();
        let mut next = p.clone();
        f(&mut next);
        atomic(
            &self.file("settings-0.2.json"),
            &serde_json::to_vec(&next).unwrap(),
            false,
        )?;
        *p = next;
        Ok(())
    }
    fn allow(&self, path: &Path) -> Res<()> {
        let dir = fs::canonicalize(path.parent().ok_or("请另选保存目录")?)
            .map_err(|_| "保存目录不可用")?;
        if dir.starts_with(fs::canonicalize(&self.dir).map_err(|_| "本地数据目录不可用")?)
        {
            return Err("请保存在程序数据目录之外".into());
        }
        if let Ok(folder) = fs::canonicalize(self.resources.parent().ok_or(REPAIR)?) {
            if dir.starts_with(folder) {
                return Err("请在内置资源目录之外保存作品".into());
            }
        }
        if dir.ancestors().any(|d| {
            d.join("map/provinces.bmp").exists() && d.join("map/definition.csv").exists()
                || d.join("game/map_data/provinces.png").exists()
                || d.join("map_data/provinces.png").exists()
        }) {
            return Err("请将作品保存在游戏目录之外".into());
        }
        Ok(())
    }
    fn remember(&self, path: &PathBuf) -> Res<()> {
        self.allowed.lock().unwrap().push(path.clone());
        self.update(|p| {
            p.recent.retain(|r| r != path);
            p.recent.insert(0, path.clone());
            p.recent.truncate(8)
        })
    }
}
#[tauri::command]
fn settings(window: tauri::WebviewWindow, s: State<Storage>) -> Value {
    let prefs = s.prefs.lock().unwrap().clone();
    let a = s.file("recovery.ems");
    let scale = if s.verification.is_some() {
        verify_scale()
    } else {
        None
    };
    json!({
        "prefs": prefs,
        "windowDark": window.theme().is_ok_and(|t| t == tauri::Theme::Dark),
        "layout": scale,
        "verification": s.verification.is_some(),
        "recovery": a.exists() || backup(&a).exists()
    })
}
#[tauri::command]
fn verification_layout(window: tauri::WebviewWindow, s: State<Storage>) -> Res<()> {
    let scale = verify_scale()
        .filter(|_| s.verification.is_some())
        .ok_or("未启用便携缩放验证")?;
    let system = window.scale_factor().map_err(|e| e.to_string())?;
    window
        .set_size(tauri::PhysicalSize::new(1480u32, 960u32))
        .map_err(|e| e.to_string())?;
    window
        .set_zoom(scale as f64 / (100. * system))
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn verification_report(
    status: String,
    done: bool,
    app: tauri::AppHandle,
    s: State<Storage>,
) -> Res<()> {
    let dir = s.verification.as_ref().ok_or("未启用便携验证")?;
    atomic(&dir.join("report.txt"), status.as_bytes(), false)?;
    if done {
        app.exit(0);
    }
    Ok(())
}
#[tauri::command]
async fn bundled(name: String, s: State<'_, Storage>) -> Res<Response> {
    let dir = s.resources.clone();
    tauri::async_runtime::spawn_blocking(move || resource(&dir, &name).map(Response::new))
        .await
        .map_err(|_| REPAIR)?
}
// 从主页另开项目时留存旧版恢复数据，避免首次自动保存覆盖尚未打开的作品。
#[tauri::command]
fn preserve_recovery(s: State<Storage>) -> Res<()> {
    let _guard = s.io.lock().unwrap();
    let path = s.file("recovery.ems");
    for file in [path.clone(), backup(&path)] {
        if !file.exists() {
            continue;
        }
        let b = world::bytes(&file, 16_000_000)?;
        let archive = s.file(&format!("保留的恢复副本-{:x}.ems", Sha256::digest(&b)));
        if !archive.exists() {
            atomic(&archive, &b, false)?;
        }
    }
    Ok(())
}
#[tauri::command]
fn matte(value: bool, s: State<Storage>) -> Res<()> {
    s.update(|p| p.matte = value)
}
fn title_theme(dark: bool) -> tauri::Theme {
    if dark {
        tauri::Theme::Dark
    } else {
        tauri::Theme::Light
    }
}

#[tauri::command]
fn set_dark(window: tauri::WebviewWindow, value: bool, s: State<Storage>) -> Res<()> {
    // Scope the native title bar to the calling window.
    window
        .set_theme(Some(title_theme(value)))
        .map_err(|e| e.to_string())?;
    s.update(|p| p.dark = value)
}
#[tauri::command]
fn set_language(value: String, s: State<Storage>) -> Res<()> {
    if !matches!(value.as_str(), "zh-CN" | "en-US" | "zh-TW") {
        return Err("不支持该语言".into());
    }
    s.update(|p| p.language = value)
}

// Share file dialog captions with the web UI.
fn caption(lang: &str, key: &'static str) -> &'static str {
    static MESSAGES: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    let index = match lang {
        "en-US" => 0,
        "zh-TW" => 1,
        _ => return key,
    };
    let messages = MESSAGES.get_or_init(|| {
        serde_json::from_str(include_str!("../../src/i18n/messages.json"))
            .expect("invalid locale catalog")
    });
    messages[key][index].as_str().unwrap_or(key)
}
fn dialog(save: bool, image: bool, lang: &str) -> Res<Option<PathBuf>> {
    let ext = if image { "png" } else { "ems" };
    let title = |key| caption(lang, key);
    let d = FileDialog::new().add_filter(
        title(if image {
            "地图图像"
        } else {
            "地图项目"
        }),
        &[ext],
    );
    let p = if save {
        d.set_title(title(if image {
            "导出地图"
        } else {
            "保存项目"
        }))
        .set_file_name(format!("{}.{ext}", title("未命名地图")))
        .save_file()
    } else {
        d.set_title(title("打开项目")).pick_file()
    };
    if let Some(path) = &p {
        if !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case(ext))
        {
            return Err(format!("请使用 .{ext} 扩展名"));
        }
    }
    Ok(p)
}
#[tauri::command]
async fn destination(
    image: bool,
    victoria: Option<bool>,
    sample: Option<String>,
    s: State<'_, Storage>,
) -> Res<Option<PathBuf>> {
    let p = if let Some(dir) = &s.verification {
        if let Some(
            code @ ("a" | "b" | "lux" | "canada" | "hearts" | "canada-4k" | "canada-shift"
            | "victoria-world" | "hearts-4k" | "hearts-world" | "transparent" | "cancelled"
            | "pieces-hearts" | "pieces-canada" | "extended-canada" | "extended-hearts"),
        ) = sample.as_deref()
        {
            Some(dir.join(format!(
                "campaign-{}.{}",
                code,
                if image { "png" } else { "ems" }
            )))
        } else {
            Some(dir.join(match (victoria.unwrap_or(false), image) {
                (true, true) if dir.join("campaign-canada.ems").is_file() => "campaign-canada.png",
                (true, true) => "victoria.png",
                (true, false) => "victoria.ems",
                (false, true) => "result.png",
                _ => "result.ems",
            }))
        }
    } else {
        let lang = s.language();
        tauri::async_runtime::spawn_blocking(move || dialog(true, image, &lang))
            .await
            .map_err(|_| "无法打开保存窗口")??
    };
    if let Some(path) = &p {
        s.allow(path)?;
        if image {
            *s.png.lock().unwrap() = Some(path.clone())
        } else {
            s.allowed.lock().unwrap().push(path.clone())
        }
    }
    Ok(p)
}
#[tauri::command]
async fn open_project(recent: i32, s: State<'_, Storage>) -> Res<Option<Value>> {
    let lang = s.language();
    let path = match recent {
        -2 => s.file("recovery.ems"),
        -1 if s
            .verification
            .as_ref()
            .is_some_and(|d| d.join("victoria.ems").is_file()) =>
        {
            s.verification
                .as_ref()
                .ok_or("缺少验证目录")?
                .join("victoria.ems")
        }
        -1 if s.verification.is_some() => s
            .verification
            .as_ref()
            .ok_or("缺少验证目录")?
            .join("result.ems"),
        -1 => match tauri::async_runtime::spawn_blocking(move || dialog(false, false, &lang))
            .await
            .map_err(|_| "无法打开选择窗口")??
        {
            Some(p) => p,
            None => return Ok(None),
        },
        i => s
            .prefs
            .lock()
            .unwrap()
            .recent
            .get(i as usize)
            .cloned()
            .ok_or("最近项目记录已变更")?,
    };
    if !path
        .extension()
        .is_some_and(|x| x.eq_ignore_ascii_case("ems"))
    {
        return Err("请选择地图项目".into());
    }
    let read = |p: &Path| project(&world::bytes(p, 16_000_000)?);
    let (doc, restored) = match read(&path) {
        Ok(v) => (v, false),
        Err(e) => (read(&backup(&path)).map_err(|_| e)?, true),
    };
    let file = if recent == -2 {
        None
    } else {
        s.remember(&path)?;
        Some(path)
    };
    Ok(Some(json!({"doc":doc,"path":file,"restored":restored})))
}
#[tauri::command]
async fn save_project(path: Option<PathBuf>, data: String, s: State<'_, Storage>) -> Res<()> {
    if data.len() > 16_000_000 {
        return Err("项目过大，未覆盖原文件".into());
    }
    project(data.as_bytes())?;
    let _guard = s.io.lock().unwrap();
    if let Some(p) = path {
        if !s.allowed.lock().unwrap().contains(&p) {
            return Err("请先选择项目保存位置".into());
        }
        s.allow(&p)?;
        atomic(&p, data.as_bytes(), true)?;
        s.remember(&p)
    } else {
        atomic(&s.file("recovery.ems"), data.as_bytes(), true)
    }
}
#[tauri::command]
fn clear_recovery(s: State<Storage>) -> Res<()> {
    let _guard = s.io.lock().unwrap();
    let p = s.file("recovery.ems");
    for file in [p.clone(), backup(&p)] {
        if file.is_file() {
            fs::remove_file(file).map_err(|_| "无法移除恢复副本")?
        }
    }
    Ok(())
}
#[tauri::command]
fn write_image(request: Request<'_>, s: State<Storage>) -> Res<()> {
    let p = s.png.lock().unwrap().take().ok_or("请重新选择导出位置")?;
    s.allow(&p)?;
    if let InvokeBody::Raw(b) = request.body() {
        if b.starts_with(b"\x89PNG\r\n\x1a\n") {
            return atomic(&p, b, false);
        }
    }
    Err("图像编码失败，未写入文件".into())
}
#[tauri::command]
async fn archive_destination(receipt: String, s: State<'_, Storage>) -> Res<Option<PathBuf>> {
    let lang = s.language();
    let victoria = receipt.starts_with(&format!(
        "\u{feff}{}",
        caption(&lang, "Edward Map Studio 1.1.5　维多利亚 3 原版地图")
    ));
    let hearts = receipt.starts_with(&format!(
        "\u{feff}{}",
        caption(&lang, "Edward Map Studio 1.1.5　钢铁雄心 IV 地图")
    ));
    if !(victoria && receipt.contains("Steam 27028128")
        || hearts && receipt.contains("Steam 27391996"))
        || receipt.len() > 12_000_000
    {
        return Err("无法核对导出清单".into());
    }
    let p = if let Some(dir) = &s.verification {
        Some(dir.join(if hearts {
            if dir.join("hoi4.zip").exists() {
                "hoi4-split.zip"
            } else {
                "hoi4.zip"
            }
        } else if dir.join("campaign-b.zip").exists() {
            "campaign-lux.zip"
        } else if dir.join("campaign-a.zip").exists() {
            "campaign-b.zip"
        } else {
            "campaign-a.zip"
        }))
    } else {
        let year = if receipt.contains("27391996　1939.8.14") {
            "1939"
        } else {
            "1936"
        };
        tauri::async_runtime::spawn_blocking(move || {
            FileDialog::new()
                .add_filter(
                    caption(
                        &lang,
                        if victoria {
                            "维多利亚 3 原版地图"
                        } else {
                            "钢铁雄心 IV 州历史"
                        },
                    ),
                    &["zip"],
                )
                .set_file_name(if victoria {
                    caption(&lang, "维多利亚3-1836地图.zip").to_string()
                } else {
                    caption(&lang, "钢铁雄心IV-{0}地图.zip").replace("{0}", year)
                })
                .set_title(caption(&lang, "导出游戏地图 ZIP"))
                .save_file()
        })
        .await
        .map_err(|_| "无法打开保存窗口")?
    };
    if let Some(path) = &p {
        if !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("zip"))
        {
            return Err("请使用 .zip 扩展名".into());
        }
        s.allow(path)?;
        *s.archive.lock().unwrap() = Some((path.clone(), receipt));
    }
    Ok(p)
}
#[tauri::command]
fn write_archive(request: Request<'_>, s: State<Storage>) -> Res<()> {
    let (path, receipt) = s
        .archive
        .lock()
        .unwrap()
        .take()
        .ok_or("请重新选择 ZIP 导出位置")?;
    let _guard = s.io.lock().unwrap();
    s.allow(&path)?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("未收到 ZIP 内容".into());
    };
    if bytes.len() < 52
        || bytes.len() > 16_000_000
        || !bytes.starts_with(b"PK\x03\x04")
        || !bytes[bytes.len() - 22..].starts_with(b"PK\x05\x06")
        || !receipt.contains(&format!("ZIP SHA-256　{:x}", Sha256::digest(bytes)))
    {
        return Err("ZIP 校验失败，文件未写入".into());
    }
    let side = path.with_extension(caption(&s.language(), "zip.说明.txt"));
    if side.exists()
        && !fs::read_to_string(&side)
            .is_ok_and(|s| s.starts_with("\u{feff}Edward Map Studio 1.1.5"))
    {
        return Err("同名说明文件已存在，请改用其他文件名".into());
    }
    atomic(&path, bytes, false)?;
    atomic(&side, receipt.as_bytes(), false)
        .map_err(|_| "已导出 ZIP，但未能保存同目录的说明文件。".to_string())
}
// 仅适用于显式便携验证模式，不改系统显示设置。
fn verify_scale() -> Option<u32> {
    std::env::args().find_map(|arg| match arg.as_str() {
        "--layout100" => Some(100),
        "--layout125" => Some(125),
        "--layout150" => Some(150),
        _ => None,
    })
}
fn main() {
    let portable = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_owned))
        .filter(|p| p.join("portable.ini").is_file())
        .map(|p| p.join("工作区"));
    let mut context = tauri::generate_context!();
    // Apply the saved theme before showing the first frame.
    context.config_mut().app.windows[0].visible = false;
    let verification = if std::env::args_os().any(|s| s == "--verify-offline") {
        let Some(dir) = portable.as_ref().and_then(|d| d.parent()) else {
            std::process::exit(2);
        };
        let fresh = dir.join(format!("verification-{}", std::process::id()));
        if fs::create_dir(&fresh).is_err() {
            std::process::exit(3);
        }
        let window = &mut context.config_mut().app.windows[0];
        window.focus = false;
        window.width = 1480.;
        window.height = 900.;
        Some(fresh)
    } else {
        None
    };
    let portable = verification
        .as_ref()
        .map(|d| d.join("profile"))
        .or(portable);
    if let Some(dir) = &portable {
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", dir.join("WebView2"));
    }
    let result = tauri::Builder::default()
        .setup(|app| {
            let dir = portable.unwrap_or(app.path().app_local_data_dir()?);
            let base = if cfg!(debug_assertions) {
                PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            } else {
                app.path().resource_dir()?
            };
            let resources = base.join("resources/hoi4");
            fs::create_dir_all(&dir)?;
            let prefs: Settings = fs::read(dir.join("settings-0.2.json"))
                .or_else(|_| fs::read(dir.join("settings.json")))
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default();

            let window = app.get_webview_window("main").ok_or("主窗口不可用")?;
            window.set_theme(Some(title_theme(prefs.dark)))?;
            let show = verification.is_none();
            app.manage(Storage {
                verification,
                dir,
                prefs: Mutex::new(prefs),
                resources,
                allowed: Mutex::default(),
                png: Mutex::default(),
                archive: Mutex::default(),
                io: Mutex::default(),
            });
            if show {
                window.show()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            settings,
            verification_report,
            verification_layout,
            bundled,
            preserve_recovery,
            matte,
            set_language,
            set_dark,
            destination,
            open_project,
            save_project,
            clear_recovery,
            native::export_native,
            archive_destination,
            write_archive,
            write_image
        ])
        .run(context);
    if let Err(e) = result {
        rfd::MessageDialog::new()
            .set_title("Edward Map Studio")
            .set_description(format!(
                "无法启动，请安装或修复 Microsoft Edge WebView2 运行时。\n{e}"
            ))
            .show();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn package_integrity() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/hoi4");
        for f in [
            "world.bin",
            "atlas.png",
            "serif.ttf",
            "victoria.png",
            "vic3.bin",
            "vic3-native.json",
            "hoi4-native.json",
        ] {
            assert!(resource(&dir, f).is_ok(), "{f}");
        }
        assert!(resource(&dir, "../manifest.json").is_err());
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join("manifest.json"), MANIFEST).unwrap();
        assert_eq!(resource(tmp.path(), "world.bin").unwrap_err(), REPAIR);
        let mut b = resource(&dir, "atlas.png").unwrap();
        b[300] ^= 1;
        fs::write(tmp.path().join("atlas.png"), b).unwrap();
        assert_eq!(resource(tmp.path(), "atlas.png").unwrap_err(), REPAIR);
        fs::write(tmp.path().join("manifest.json"), b"{}").unwrap();
        assert_eq!(resource(tmp.path(), "world.bin").unwrap_err(), REPAIR);
    }
}
