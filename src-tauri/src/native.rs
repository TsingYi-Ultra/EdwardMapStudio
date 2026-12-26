use super::{Res, Storage};
use edward_map_studio::pdx;
use rfd::FileDialog;
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::State;

type Files = BTreeMap<String, String>;
fn allowed(game: &str, path: &str) -> bool {
    if matches!(
        path,
        "manifest.json" | "provinces.csv" | "说明.txt" | "說明.txt" | "readme.txt"
    ) {
        return true;
    }
    if game == "hoi4" && path == "map/buildings.txt" {
        return true;
    }
    if game == "vic3" && path == "common/history/states/00_states.txt" {
        return true;
    }
    let prefix = if game == "vic3" {
        "map_data/state_regions/"
    } else {
        "history/states/"
    };
    let Some(name) = path.strip_prefix(prefix) else {
        return false;
    };
    name.ends_with(".txt")
        && name.as_bytes().first().is_some_and(u8::is_ascii_digit)
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || " -_().'".contains(c))
        && !name.contains("..")
}
fn write(dir: &Path, game: &str, files: Files) -> Res<PathBuf> {
    let build = match game {
        "vic3" => "27028128",
        "hoi4" => "27391996",
        _ => return Err("未知游戏模块".into()),
    };
    let manifest: serde_json::Value =
        serde_json::from_str(files.get("manifest.json").ok_or("缺少导出记录")?)
            .map_err(|_| "导出记录损坏")?;
    if manifest["module"] != game
        || manifest["build"] != build
        || !files.contains_key("provinces.csv")
        || (game == "vic3" && !files.contains_key("common/history/states/00_states.txt"))
        || files.len() > 16_384
        || files.values().map(String::len).sum::<usize>() > 64_000_000
    {
        return Err("导出内容与游戏版本不符".into());
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "请检查系统时间")?
        .as_millis();
    let dest = dir.join(format!("Edward-{}-{}-{}", game, build, now));
    if dest.exists() {
        return Err("同名导出目录已存在".into());
    }
    let tmp = tempfile::Builder::new()
        .prefix(".edward-")
        .tempdir_in(dir)
        .map_err(|_| "无法创建导出目录")?;
    for (name, body) in files {
        if !allowed(game, &name) {
            return Err("不能写入未知文件".into());
        }
        if name == "map/buildings.txt" {
            if body.is_empty()
                || body.lines().any(|line| {
                    !line.trim().is_empty()
                        && (line.split(';').count() != 7
                            || line
                                .split(';')
                                .next()
                                .and_then(|id| id.parse::<u16>().ok())
                                .is_none())
                })
            {
                return Err("建筑位置表格式无效".into());
            }
        } else if name.contains('/') {
            let root =
                pdx::parse(&body).map_err(|msg| format!("地图脚本解析失败　{name}　{msg}"))?;
            let good = if name.starts_with("common/") {
                !root.list("STATES").is_empty()
            } else if game == "vic3" {
                root.children
                    .iter()
                    .all(|r| r.key.starts_with("STATE_") && !r.list("provinces").is_empty())
            } else {
                root.get("state")
                    .is_some_and(|v| v.get("history").is_some())
            };
            if !good {
                return Err(format!("地图脚本结构不符　{name}"));
            }
        }
        let p = tmp.path().join(name);
        fs::create_dir_all(p.parent().ok_or("目录无效")?)
            .and_then(|_| fs::write(p, body))
            .map_err(|_| "无法写入导出数据，请检查剩余空间")?;
    }
    fs::rename(tmp.path(), &dest).map_err(|_| "无法提交导出目录")?;
    Ok(dest)
}
#[tauri::command]
pub async fn export_native(
    game: String,
    files: Files,
    s: State<'_, Storage>,
) -> Res<Option<PathBuf>> {
    let folder = if let Some(dir) = &s.verification {
        Some(dir.clone())
    } else {
        let lang = s.language();
        tauri::async_runtime::spawn_blocking(move || {
            FileDialog::new()
                .set_title(super::caption(
                    &lang,
                    "选择保存位置，将在此处新建地图数据文件夹",
                ))
                .pick_folder()
        })
        .await
        .map_err(|_| "无法打开文件夹选择窗口")?
    };
    let Some(dir) = folder else { return Ok(None) };
    s.allow(&dir.join("Edward"))?;
    let dir = fs::canonicalize(dir).map_err(|_| "导出目录不可用")?;
    tauri::async_runtime::spawn_blocking(move || write(&dir, &game, files).map(Some))
        .await
        .map_err(|_| "未能生成地图数据")?
}
#[test]
fn export_paths() {
    assert!(allowed(
        "vic3",
        "map_data/state_regions/01_south_europe.txt"
    ));
    assert!(!allowed("vic3", "history/states/1-Corsica.txt"));
    assert!(!allowed("hoi4", "history/states/1/../../bad.txt"));
    assert!(allowed("hoi4", "map/buildings.txt"));
    assert!(!allowed("hoi4", "map/other.txt"));
    assert!(!allowed("vic3", "map/buildings.txt"));
    assert!(!allowed("vic3", "map_data/state_regions/10:alt.txt"));
    assert!(allowed("hoi4", "history/states/857-Ha'il.txt"));
}
