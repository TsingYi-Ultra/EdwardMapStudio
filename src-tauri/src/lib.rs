mod history;
pub mod pdx;
pub mod world;
use pdx::Result;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use winreg::{enums::*, RegKey};
pub fn backup(p: &Path) -> PathBuf {
    let mut n = p.as_os_str().to_os_string();
    n.push(".bak");
    n.into()
}
pub fn atomic(p: &Path, b: &[u8], save_backup: bool) -> Result<()> {
    let parent = p.parent().ok_or("无法确定父目录")?;
    let write = || -> std::io::Result<()> {
        let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
        tmp.write_all(b)?;
        tmp.as_file().sync_all()?;
        if save_backup && p.exists() {
            let prev = fs::read(p)?;
            if project(&prev).is_ok() {
                let mut old = tempfile::NamedTempFile::new_in(parent)?;
                old.write_all(&prev)?;
                old.as_file().sync_all()?;
                old.persist(backup(p))?;
            }
        }
        tmp.persist(p)?;
        Ok(())
    };
    write().map_err(|e| format!("写入失败，请检查剩余空间或另选位置（{e}）"))
}
pub fn project(b: &[u8]) -> Result<serde_json::Value> {
    let v: serde_json::Value = serde_json::from_slice(b).map_err(|_| "项目数据损坏")?;
    if v["format"] != "Edward Map Studio"
        || !matches!(v["version"].as_u64(), Some(1..=10))
        || (matches!(v["version"].as_u64(), Some(3..=10)) && !v["arrows"].is_array())
        || (matches!(v["version"].as_u64(), Some(6..=10)) && !v["counters"].is_array())
        || (v["version"] == 5 && !v["symbols"].is_array())
        || (matches!(v["version"].as_u64(), Some(4..=10))
            && v["module"] != "hoi4"
            && v["module"] != "vic3")
        || (v["version"] != 1
            && (!v["dataset"].is_string() || v["mapping"].as_str().map(str::len) != Some(64)))
        || !v["edits"].is_array()
        || !v["groups"].is_array()
        || v["map"].as_str().map(str::len) != Some(64)
    {
        return Err("项目格式不兼容或缺少必要信息".into());
    }
    Ok(v)
}
pub fn detect() -> Option<PathBuf> {
    let mut paths = Vec::new();
    for (hive, key, name) in [
        (HKEY_CURRENT_USER, "Software\\Valve\\Steam", "SteamPath"),
        (
            HKEY_LOCAL_MACHINE,
            "SOFTWARE\\WOW6432Node\\Valve\\Steam",
            "InstallPath",
        ),
    ] {
        if let Ok(k) = RegKey::predef(hive).open_subkey(key) {
            if let Ok(v) = k.get_value::<String, _>(name) {
                paths.push(PathBuf::from(v))
            }
        }
    }
    for drive in 'C'..='Z' {
        for sub in ["Steam", "Program Files (x86)\\Steam", "SteamLibrary"] {
            let dir = PathBuf::from(format!("{drive}:\\{sub}"));
            if dir.is_dir() {
                paths.push(dir)
            }
        }
    }
    for base in paths.clone() {
        if let Ok(v) = fs::read_to_string(base.join("steamapps/libraryfolders.vdf")) {
            if let Ok(n) = pdx::parse(&v) {
                for k in n.list("libraryfolders") {
                    if !k.value("path").is_empty() {
                        paths.push(k.value("path").into())
                    }
                }
            }
        }
    }
    paths
        .into_iter()
        .map(|p| p.join("steamapps/common/Hearts of Iron IV"))
        .find(|p| p.join("map/provinces.bmp").is_file())
}
pub fn logs() -> String {
    let doc = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders")
        .and_then(|k| k.get_value::<String, _>("Personal"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| {
            PathBuf::from(std::env::var_os("USERPROFILE").unwrap_or_default()).join("Documents")
        });
    let dir = doc.join("Paradox Interactive/Hearts of Iron IV");
    let mut log = world::bytes(&dir.join("logs/system.log"), 32_000_000)
        .map(|b| pdx::decode(&b))
        .unwrap_or_default();
    if let Ok(v) = world::bytes(&dir.join("dlc_load.json"), 2_000_000).and_then(|b| {
        serde_json::from_slice::<serde_json::Value>(&b).map_err(|_| "配置无法读取".to_string())
    }) {
        if let Some(a) = v["enabled_mods"].as_array() {
            if !a.is_empty() && !log.contains("Active Mod: ") {
                log.push_str(&format!("\nActive Mod: 启动器列出了 {} 个模组", a.len()));
            }
        }
    }
    log
}
pub fn font(input: &[u8]) -> Result<(String, Vec<u8>)> {
    // 上游 v1.2.2-rare-cjk 发布文件摘要。先核对输入，再解压和检查字形。
    let variant=match format!("{:x}",Sha256::digest(input)).as_str(){
 "afa51753c2e449a9dc5408d1ff7bd9d1c7049b6abeb24bd1b73d156f533caa7a"|"c2c0a12922963ca5453e05fa94ad5682c153313f773906feec47f524323fa168"=>"full",
 "6d12710d5c87609efcdada83cd412d18311cc3a5142c96dec2407da8d19a074c"|"522f84ab5771a56e5672a12958453664290b73d1bcece63713c698274a8350c2"=>"cjk-bold",
 "feebdd335c4fee397493977bf9a7da1fc8e453f6d242a4b13bef7cbfa2a25b89"|"56757405a793533d726003d5b136a30b4ba51422ba221a7e7b1a5d3dad8e471c"=>"cjk-only",
 "9d0f41765a0accd5f064c256635a8dff0a366674a10a8a518753a2d49a88412e"|"7607536655f2522b6dcd90f0841a47e38db3f6eb244e635fccbc03ad851b1f57"=>"multilingual",
 _=>return Err("字体文件不匹配。请使用 Anthropic Serif CJK Extension 的 v1.2.2-rare-cjk 原始 TTF 或 WOFF2 文件。".into())
 };
    let data = if input.starts_with(b"wOF2") {
        woff2_patched::convert_woff2_to_ttf(&mut &input[..])
            .map_err(|_| "无法解压字体，请选择对应的 TTF")?
    } else {
        input.to_vec()
    };
    let face = ttf_parser::Face::parse(&data, 0).map_err(|_| "字体数据损坏")?;
    if face.units_per_em() != 2000
        || !"地图大明 · Beiping 1936"
            .chars()
            .all(|c| face.glyph_index(c).is_some())
    {
        return Err("字体缺少必要字形".into());
    }
    Ok((variant.into(), data))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn storage() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("测试地图.ems");
        let b=serde_json::to_vec(&serde_json::json!({"format":"Edward Map Studio","version":1,"groups":[],"edits":[],"map":"0".repeat(64)})).unwrap();
        atomic(&p, &b, true).unwrap();
        atomic(&p, "错误".as_bytes(), true).unwrap();
        assert_eq!(fs::read(backup(&p)).unwrap(), b);
        assert!(atomic(&d.path().join("不存在/x"), b"", false).is_err());
        assert!(font(&b).is_err());
        assert!(world::import(&d.path().join("不存在"), d.path(), "", &|_, _| Ok(())).is_err())
    }
    #[test]
    #[ignore]
    fn local_assets() {
        let d = PathBuf::from("../.local");
        fs::create_dir_all(&d).unwrap();
        let g = detect().expect("未发现游戏");
        println!("目录 {}", g.display());
        let log = logs();
        let cancelled = world::import(&g, &d, &log, &|i, _| {
            if i > 10 {
                Err("取消".into())
            } else {
                Ok(())
            }
        });
        assert!(cancelled.is_err());
        for _ in 0..2 {
            let info = world::import(&g, &d, &log, &|_, _| Ok(())).unwrap();
            println!("缓存 {} {} 毫秒 {}", info.cached, info.ms, info.key);
        }
    }
    #[test]
    #[ignore]
    fn local_fonts() {
        for ext in ["ttf", "woff2"] {
            let b = fs::read(format!("../.tools/AnthropicSerifWebText-Full.{ext}")).unwrap();
            let (k, data) = font(&b).unwrap();
            let f = ttf_parser::Face::parse(&data, 0).unwrap();
            println!("{k} {ext} {} 个字形", f.number_of_glyphs());
            for c in "大明 · Beiping 1936𪀋漢한яΩ龘".chars() {
                assert!(f.glyph_index(c).is_some(), "{c}")
            }
        }
    }
}
