use super::{Res, Storage};
use base64::{engine::general_purpose::STANDARD, Engine as _};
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

fn valid_tag(tag: &str) -> bool {
    tag.len() == 3
        && tag.as_bytes()[0].is_ascii_uppercase()
        && tag
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
        && !matches!(tag, "PRN" | "NUL" | "AUX" | "CON")
}

fn tagged(path: &str, prefix: &str, suffix: &str) -> bool {
    path.strip_prefix(prefix)
        .and_then(|name| name.strip_suffix(suffix))
        .is_some_and(valid_tag)
}

fn flag_size(path: &str) -> Option<(u8, u8)> {
    [
        ("gfx/flags/", 82, 52),
        ("gfx/flags/medium/", 41, 26),
        ("gfx/flags/small/", 10, 7),
    ]
    .into_iter()
    .find_map(|(prefix, w, h)| tagged(path, prefix, ".tga").then_some((w, h)))
}

fn country_file(game: &str, path: &str) -> bool {
    match game {
        "hoi4" => {
            matches!(
                path,
                "common/characters/EMS_leaders.txt"
                    | "common/country_tags/01_ems_countries.txt"
                    | "localisation/simp_chinese/ems_countries_l_simp_chinese.yml"
                    | "localisation/english/ems_countries_l_english.yml"
            ) || tagged(path, "common/countries/EMS_", ".txt")
                || tagged(path, "history/countries/", " - EMS.txt")
                || tagged(path, "gfx/leaders/EMS/Portrait_", ".dds")
                || flag_size(path).is_some()
        }
        "vic3" => {
            tagged(path, "gfx/coat_of_arms/textured_emblems/te_ems_", ".dds")
                || matches!(
                    path,
                    "common/country_definitions/90_ems_countries.txt"
                        | "common/history/characters/90_ems_countries.txt"
                        | "common/coat_of_arms/coat_of_arms/90_ems_countries.txt"
                        | "common/history/countries/90_ems_countries.txt"
                        | "common/history/population/90_ems_countries.txt"
                        | "localization/simp_chinese/ems_countries_l_simp_chinese.yml"
                        | "localization/english/ems_countries_l_english.yml"
                )
        }
        _ => false,
    }
}

fn country_bytes(name: &str, body: String) -> Res<Vec<u8>> {
    if name.ends_with(".dds") {
        let (w, h): (u32, u32) = if name.starts_with("gfx/leaders/") {
            (156, 210)
        } else {
            (384, 256)
        };
        let bytes = STANDARD.decode(body).map_err(|_| "图片数据无效。")?;
        if bytes.len() != 128 + (w * h * 4) as usize
            || &bytes[..4] != b"DDS "
            || bytes[12..16] != h.to_le_bytes()
            || bytes[16..20] != w.to_le_bytes()
        {
            return Err("图片数据无效。".into());
        }
        return Ok(bytes);
    }
    if let Some((width, height)) = flag_size(name) {
        let raw = STANDARD.decode(body).map_err(|_| "国旗数据无效")?;
        if raw.len() != 18 + usize::from(width) * usize::from(height) * 4
            || raw[..12] != [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]
            || raw[12..18] != [width, 0, height, 0, 32, 8]
        {
            return Err("国旗数据无效".into());
        }
        return Ok(raw);
    }
    if name.ends_with(".yml") {
        if !body.starts_with("\u{feff}l_simp_chinese:\n")
            && !body.starts_with("\u{feff}l_english:\n")
        {
            return Err("国家名称文件无效".into());
        }
    } else if pdx::parse(&body)
        .map_err(|_| "国家脚本解析失败")?
        .children
        .is_empty()
    {
        return Err("国家脚本解析失败".into());
    }
    Ok(body.into_bytes())
}

fn allowed(game: &str, path: &str) -> bool {
    if country_file(game, path) {
        return true;
    }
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
        let country = country_file(game, &name);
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
        } else if name.contains('/') && !country {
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
        let bytes = if country {
            country_bytes(&name, body)?
        } else {
            body.into_bytes()
        };
        let p = tmp.path().join(name);
        fs::create_dir_all(p.parent().ok_or("目录无效")?)
            .and_then(|_| fs::write(p, bytes))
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
    assert!(allowed("hoi4", "common/countries/EMS_QZ1.txt"));
    assert!(allowed("hoi4", "gfx/flags/medium/QZX.tga"));
    assert!(!allowed("hoi4", "gfx/flags/NUL.tga"));
    assert!(!allowed("hoi4", "gfx/flags/../QZX.tga"));
    assert!(!allowed("hoi4", "common/countries/EMS_A/B.txt"));
    assert!(allowed(
        "vic3",
        "common/country_definitions/90_ems_countries.txt"
    ));
    assert!(!allowed(
        "vic3",
        "common/country_definitions/00_countries.txt"
    ));
    assert!(!allowed("vic3", "history/countries/QZ1 - EMS.txt"));
    assert!(country_bytes("gfx/flags/QZ1.tga", "AQ==".into()).is_err());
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
