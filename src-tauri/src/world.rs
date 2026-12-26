use crate::{atomic, history::*, pdx::*};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    time::Instant,
};

#[derive(Serialize)]
struct Nation {
    name: String,
    color: String,
    capital: u16,
}
#[derive(Serialize)]
struct World {
    key: String,
    version: String,
    w: usize,
    h: usize,
    wrap: bool,
    kind: Vec<u8>,
    state: Vec<u16>,
    states: BTreeMap<u16, State>,
    countries: BTreeMap<String, Nation>,
    starts: [Start; 2],
    config: Config,
    notes: BTreeSet<String>,
    adjacent: usize,
    shore: usize,
    fragments: Vec<(u16, Vec<(u32, u32)>)>,
}
// Store extra land fragments as runs of pixels without changing province IDs.
type Fragment = (u16, Vec<(u32, u32)>);
fn fragments(grid: &[u16], kind: &[u8], w: usize, wrap: bool) -> Result<Vec<Fragment>> {
    let mut seen = vec![false; grid.len()];
    let mut first = vec![false; kind.len()];
    let mut todo = Vec::new();
    let mut parts = Vec::new();
    for (seed, &id) in grid.iter().enumerate() {
        if seen[seed] || kind[id as usize] != 1 {
            continue;
        }
        todo.clear();
        todo.push(seed);
        seen[seed] = true;
        let mut head = 0;
        while head < todo.len() {
            let p = todo[head];
            head += 1;
            let mut add = |q: usize| {
                if !seen[q] && grid[q] == id {
                    seen[q] = true;
                    todo.push(q)
                }
            };
            if p % w != 0 {
                add(p - 1)
            } else if wrap {
                add(p + w - 1)
            }
            if p % w != w - 1 {
                add(p + 1)
            } else if wrap {
                add(p + 1 - w)
            }
            if p >= w {
                add(p - w)
            }
            if p + w < grid.len() {
                add(p + w)
            }
        }
        if !first[id as usize] {
            first[id as usize] = true;
            continue;
        }
        if parts.len() + kind.len() >= 65535 {
            return Err("地图分块数量超过支持上限".into());
        }
        todo.sort_unstable();
        let mut runs = vec![];
        let mut i = 0;
        while i < todo.len() {
            let start = todo[i];
            i += 1;
            while i < todo.len() && todo[i] == todo[i - 1] + 1 {
                i += 1
            }
            runs.push((start as u32, (todo[i - 1] + 1) as u32));
        }
        parts.push((id, runs));
    }
    Ok(parts)
}
#[derive(Serialize)]
pub struct Info {
    pub key: String,
    pub cached: bool,
    pub ms: u128,
}

pub fn bytes(path: &Path, limit: u64) -> Result<Vec<u8>> {
    if fs::metadata(path)
        .map_err(|_| format!("找不到文件 {}", path.display()))?
        .len()
        > limit
    {
        return Err(format!("文件过大 {}", path.display()));
    }
    fs::read(path).map_err(|e| format!("读取失败 {}（{e}）", path.display()))
}
pub fn gamefile(root: &Path, name: &str) -> Result<PathBuf> {
    let p = fs::canonicalize(root.join(name))
        .map_err(|_| format!("缺少 {name}，请重新选择完整游戏目录"))?;
    if !p.starts_with(root) {
        return Err(format!("文件超出游戏目录 {name}"));
    }
    Ok(p)
}
fn list(root: &Path, folder: &str) -> Result<Vec<String>> {
    let mut v = vec![];
    for f in fs::read_dir(gamefile(root, folder)?)
        .map_err(|_| format!("无法读取 {folder}"))?
        .flatten()
    {
        let s = f.file_name().to_string_lossy().into_owned();
        if s.to_ascii_lowercase().ends_with(".txt") {
            v.push(format!("{folder}/{s}"))
        }
    }
    v.sort();
    if v.is_empty() {
        return Err(format!("{folder} 没有数据"));
    }
    Ok(v)
}
fn definitions(data: &str) -> Result<(Vec<u16>, Vec<u8>)> {
    let mut colors = vec![u16::MAX; 1 << 24];
    let mut kind = vec![0; 1];
    for (idx, line) in data.lines().enumerate() {
        let s = line.trim();
        if s.is_empty() || s.starts_with('#') {
            continue;
        }
        let mut cols = s.split(';').map(str::trim);
        let err = format!("省份定义第 {} 行无效", idx + 1);
        let id: u16 = cols.next().and_then(|v| v.parse().ok()).ok_or(&err)?;
        if id == u16::MAX {
            return Err(err);
        }
        let mut rgb = 0usize;
        for _ in 0..3 {
            rgb = rgb * 256 + cols.next().and_then(|v| v.parse::<u8>().ok()).ok_or(&err)? as usize
        }
        let ty = match cols.next() {
            Some("land") => 1,
            Some("sea") => 2,
            Some("lake") => 3,
            _ => return Err(err),
        };
        if kind.len() <= id as usize {
            kind.resize(id as usize + 1, 0)
        }
        if colors[rgb] != u16::MAX || kind[id as usize] != 0 {
            return Err(format!("{err}，颜色或编号重复"));
        }
        kind[id as usize] = ty;
        colors[rgb] = id;
    }
    kind[0] = 0;
    Ok((colors, kind))
}
fn raster(
    b: &[u8],
    table: &[u16],
    progress: &dyn Fn(u8, &str) -> Result<()>,
) -> Result<(usize, usize, Vec<u16>)> {
    if b.len() < 54 || &b[..2] != b"BM" {
        return Err("省份位图损坏".into());
    }
    let int = |i: usize| i32::from_le_bytes(b[i..i + 4].try_into().unwrap());
    let off = int(10) as usize;
    let w = int(18) as usize;
    let sh = int(22);
    let h = sh.unsigned_abs() as usize;
    if !(1..=16384).contains(&w)
        || !(1..=8192).contains(&h)
        || off < 54
        || off > b.len()
        || int(30) != 0
        || b[26..30] != [1, 0, 24, 0]
    {
        return Err("需要无压缩的 24 位省份位图".into());
    }
    let stride = (w * 3 + 3) & !3;
    if off + h * stride > b.len() {
        return Err("省份位图不完整".into());
    }
    let mut v = Vec::with_capacity(w * h);
    for y in 0..h {
        if y % 100 == 0 {
            progress(36 + (y * 34 / h) as u8, "逐像素匹配省份")?
        }
        let row = off + if sh > 0 { h - 1 - y } else { y } * stride;
        for (x, p) in b[row..row + 3 * w].as_chunks::<3>().0.iter().enumerate() {
            let code = (p[2] as usize) * 65536 + (p[1] as usize) * 256 + p[0] as usize;
            let id = table[code];
            if id == u16::MAX {
                return Err(format!(
                    "坐标（{x}，{y}）的颜色 #{code:06X} 没有对应省份，请检查定义表"
                ));
            }
            v.push(id)
        }
    }
    Ok((w, h, v))
}
fn localization(s: &str, map: &mut BTreeMap<String, String>) {
    for line in s.lines() {
        if let Some((key, v)) = line.trim().split_once(':') {
            let name = v.split('"').nth(1).unwrap_or("");
            if !name.is_empty()
                && !name.contains(['$', '§', '['])
                && name.chars().any(|c| ('\u{3400}'..='\u{9fff}').contains(&c))
            {
                map.insert(key.trim().into(), name.into());
            }
        }
    }
}
fn checked(bin: &[u8], key: &str) -> bool {
    if bin.len() < 36 {
        return false;
    }
    let n = u32::from_le_bytes(bin[..4].try_into().unwrap()) as usize;
    if n > bin.len() - 36 {
        return false;
    }
    let end = bin.len() - 32;
    if Sha256::digest(&bin[..end])[..] != bin[end..] {
        return false;
    }
    serde_json::from_slice::<serde_json::Value>(&bin[4..4 + n]).is_ok_and(|v| v["key"] == key)
}
pub fn cached(dir: &Path, key: &str) -> Result<Vec<u8>> {
    if key.len() != 64 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("地图标识无效".into());
    }
    let b = bytes(&dir.join(format!("{key}.bin")), 350_000_000)?;
    if !checked(&b, key) {
        return Err("缓存损坏，请重新导入游戏目录".into());
    }
    Ok(b)
}
pub fn import(
    root: &Path,
    dir: &Path,
    log: &str,
    progress: &dyn Fn(u8, &str) -> Result<()>,
) -> Result<Info> {
    let start = Instant::now();
    progress(2, "检查游戏目录")?;
    let root = &fs::canonicalize(root).map_err(|_| "游戏目录不可用，请重新选择")?;
    let config = Config::read(
        log,
        root.join("integrated_dlc/dlc022_waking_the_tiger").exists(),
    );
    let version_file = bytes(&gamefile(root, "launcher-settings.json")?, 2_000_000)?;
    let settings: serde_json::Value =
        serde_json::from_slice(&version_file).map_err(|_| "启动器版本信息损坏")?;
    let version = settings["version"]
        .as_str()
        .unwrap_or("版本未知")
        .to_string();
    let mut sha = Sha256::new();
    sha.update(b"Edward/map/6");
    sha.update(&version_file);
    sha.update(serde_json::to_vec(&config).unwrap());
    let bmp = bytes(&gamefile(root, "map/provinces.bmp")?, 410_000_000)?;
    sha.update(&bmp);
    let mut names: Vec<String> = [
        "map/default.map",
        "map/definition.csv",
        "map/adjacencies.csv",
        "common/countries/colors.txt",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    for sub in [
        "common/bookmarks",
        "common/country_tags",
        "history/states",
        "history/countries",
    ] {
        names.extend(list(root, sub)?)
    }
    for f in ["countries", "state_names", "countries_cosmetic"] {
        let path = format!("localisation/simp_chinese/{f}_l_simp_chinese.yml");
        if root.join(&path).is_file() {
            names.push(path)
        }
    }
    let mut files = BTreeMap::new();
    for (i, f) in names.iter().enumerate() {
        if i % 50 == 0 {
            progress(6 + (i * 24 / names.len()) as u8, "检查版本与州文件")?
        }
        let b = bytes(&gamefile(root, f)?, 16_000_000)?;
        sha.update(f.as_bytes());
        sha.update((b.len() as u64).to_le_bytes());
        sha.update(&b);
        files.insert(f.clone(), decode(&b));
    }
    let colors =
        parse(&files["common/countries/colors.txt"]).map_err(|e| format!("国家颜色表 {e}"))?;
    let mut defaults = BTreeMap::new();
    for (f, s) in files
        .iter()
        .filter(|(f, _)| f.starts_with("common/country_tags/"))
    {
        for n in parse(s).map_err(|e| format!("{f} {e}"))?.children {
            if n.key.len() == 3 && colors.get(&n.key).is_none() && n.val.starts_with("countries/") {
                if let Ok(path) = gamefile(root, &format!("common/{}", n.val)) {
                    let b = bytes(&path, 2_000_000)?;
                    sha.update(&b);
                    if let Some(c) = parse(&decode(&b))
                        .ok()
                        .and_then(|p| p.get("color").and_then(color))
                    {
                        defaults.insert(n.key, c);
                    }
                }
            }
        }
    }
    let key = format!("{:x}", sha.finalize());
    let target = dir.join(format!("{key}.bin"));
    if target.exists() && cached(dir, &key).is_ok() {
        progress(100, "已读取本地缓存")?;
        return Ok(Info {
            key,
            cached: true,
            ms: start.elapsed().as_millis(),
        });
    }
    let meta = parse(&files["map/default.map"])?;
    if meta.value("provinces") != "provinces.bmp" || meta.value("definitions") != "definition.csv" {
        return Err("当前版本使用了自定义底图路径，请选择原版目录".into());
    }
    // 原版世界地图水平循环。显式禁用循环时遵从地图元数据。
    let wrap = meta.value("wrap_x") != "no" && meta.value("wrap") != "no";
    let adjacent = files["map/adjacencies.csv"]
        .lines()
        .filter(|l| {
            l.split(';')
                .next()
                .is_some_and(|s| s.parse::<u16>().is_ok())
        })
        .count();
    let (table, mut kind) = definitions(&files["map/definition.csv"])?;
    let (w, h, grid) = raster(&bmp, &table, progress)?;
    drop(table);
    drop(bmp);
    let shore = (0..h)
        .filter(|y| grid[y * w] == grid[y * w + w - 1])
        .count();
    let mut local = BTreeMap::new();
    let mut dates = BTreeMap::new();
    let mut tags = BTreeSet::new();
    let mut history = Histories::default();
    let mut capitals = BTreeMap::new();
    history.membership = vec![0; kind.len()];
    for (f, s) in &files {
        if f.starts_with("localisation/") {
            localization(s, &mut local)
        }
        if let Some(file) = f.strip_prefix("history/countries/") {
            if let Some(tag) = file.get(0..3) {
                // 首都只用于在面积较大的海外领地与本土之间选取初始文字区域。
                if let Ok(node) = parse(s) {
                    if let Ok(capital) = node.value("capital").parse::<u16>() {
                        capitals.insert(tag.to_owned(), capital);
                    }
                }
            }
        }
        if f.starts_with("common/bookmarks/") {
            let n = parse(s).map_err(|e| format!("{f} {e}"))?;
            for b in n.list("bookmarks") {
                if let Some(d) = date(b.value("date")) {
                    dates.insert(d[0], d);
                }
                if b.list("effect")
                    .iter()
                    .any(|v| v.key != "randomize_weather")
                {
                    history
                        .notes
                        .insert(format!("{f} 存在额外书签效果，未执行"));
                }
            }
        }
        if f.starts_with("common/country_tags/") {
            for n in parse(s).map_err(|e| format!("{f} {e}"))?.children {
                if n.key.len() == 3 {
                    tags.insert(n.key);
                }
            }
        }
    }
    for (i, (f, s)) in files
        .iter()
        .filter(|(f, _)| f.starts_with("history/states/"))
        .enumerate()
    {
        if i % 50 == 0 {
            progress(72 + (i * 15 / files.len()) as u8, "解析州历史与控制权")?
        }
        let n = parse(s).map_err(|e| format!("{f} {e}"))?;
        history
            .add(&n, f, &config, &local)
            .map_err(|e| format!("{f} {e}"))?
    }
    let mut seen = vec![false; kind.len()];
    for &pid in &grid {
        seen[pid as usize] = true
    }
    for i in 1..kind.len() {
        if kind[i] == 1 && (history.membership[i] == 0 || !seen[i]) {
            kind[i] = 0;
            history
                .notes
                .insert(format!("省份 {i} 缺少州或像素，标为不可编辑"));
        }
    }
    let starts = [
        history.scenario(*dates.get(&1936).ok_or("找不到 1936 年书签")?),
        history.scenario(*dates.get(&1939).ok_or("找不到 1939 年书签")?),
    ];
    let mut countries = BTreeMap::new();
    for tag in starts
        .iter()
        .flat_map(|s| s.owners.iter().chain(&s.controls))
        .filter(|t| !t.is_empty())
    {
        if countries.contains_key(tag) {
            continue;
        }
        if !tags.contains(tag) {
            history.notes.insert(format!("国家代码表缺少 {tag}"));
        }
        let color = colors
            .get(tag)
            .and_then(|n| n.get("color"))
            .and_then(color)
            .or_else(|| defaults.get(tag).cloned())
            .unwrap_or_else(|| {
                history.notes.insert(format!("{tag} 缺少可识别的国家颜色"));
                String::from("#BCA991")
            });
        let key = match tag.as_str() {
            "SOV" => "SOV_communism",
            "PRC" => "PRC_communism",
            "CHI" => "CHI_neutrality",
            "ENG" => "ENG_democratic",
            "SAU" => "SAU_neutrality",
            "MAN" => "MAN_JAP_fascism_autonomy_puppet",
            _ => tag,
        };
        let name = local
            .get(key)
            .or_else(|| local.get(tag))
            .or_else(|| local.get(&format!("{tag}_ADJ")))
            .or_else(|| local.get(&format!("{tag}_neutrality")))
            .cloned()
            .unwrap_or_else(|| {
                history.notes.insert(format!("{tag} 缺少中文名"));
                format!("未知国家（{tag}）")
            });
        countries.insert(
            tag.clone(),
            Nation {
                name,
                color,
                capital: capitals.get(tag).copied().unwrap_or(0),
            },
        );
    }
    progress(91, "生成地图索引")?;
    let fragments = fragments(&grid, &kind, w, wrap)?;
    let world = World {
        fragments,
        version,
        w,
        h,
        wrap,
        kind,
        state: history.membership,
        states: history.states,
        notes: history.notes,
        countries,
        config,
        starts,
        key: key.clone(),
        adjacent,
        shore,
    };
    let mut json = serde_json::to_vec(&world).map_err(|_| "生成地图索引失败")?;
    while json.len() % 4 != 0 {
        json.push(b' ')
    }
    let mut bin = Vec::with_capacity(json.len() + grid.len() * 2 + 36);
    bin.extend((json.len() as u32).to_le_bytes());
    bin.extend(json);
    for id in grid {
        bin.extend(id.to_le_bytes())
    }
    bin.extend(Sha256::digest(&bin));
    progress(97, "写入本地缓存")?;
    atomic(&target, &bin, false)?;
    progress(100, "导入完成")?;
    Ok(Info {
        key,
        cached: false,
        ms: start.elapsed().as_millis(),
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn separate_islands() {
        let g = [1, 2, 1, 1, 2, 1, 2, 2];
        let k = [0, 1, 2];
        assert_eq!(fragments(&g, &k, 4, true).unwrap(), vec![(1, vec![(5, 6)])]);
        assert_eq!(
            fragments(&g, &k, 4, false).unwrap(),
            vec![(1, vec![(2, 4)]), (1, vec![(5, 6)])]
        );
    }
    #[test]
    fn bitmap() {
        let (t, k) = definitions("1;255;0;0;land\n2;2;3;4;sea\n3;3;2;1;lake").unwrap();
        assert_eq!(k, [0, 1, 2, 3]);
        let mut b = [0; 70];
        b[0..2].copy_from_slice(b"BM");
        b[10] = 54;
        b[18] = 2;
        b[22] = 2;
        b[26] = 1;
        b[28] = 24;
        b[54..].copy_from_slice(&[0, 0, 255, 4, 3, 2, 0, 0, 1, 2, 3, 0, 0, 255, 0, 0]);
        assert_eq!(raster(&b, &t, &|_, _| Ok(())).unwrap().2, [3, 1, 1, 2]);
        b[54] = 9;
        assert!(raster(&b, &t, &|_, _| Ok(())).is_err());
        assert!(definitions("1;1;2;3;land\n2;1;2;3;sea").is_err())
    }
}
