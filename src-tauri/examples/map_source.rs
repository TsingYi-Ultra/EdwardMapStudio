// 开发工具。配置由版本库固定，不从启动器、用户目录或最近的游戏日志推断。
use edward_map_studio::world;
use std::{env, fs, path::PathBuf};
fn main() -> Result<(), String> {
    let mut args = env::args_os().skip(1).map(PathBuf::from);
    let root = args.next().ok_or("缺少游戏源文件目录")?;
    let dest = args.next().ok_or("缺少输出目录")?;
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../../scripts/hoi4.json")).unwrap();
    let dlc = config["dlc"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| format!("Active DLC: {}", s.as_str().unwrap()))
        .collect::<Vec<_>>()
        .join("\n");
    let temp = tempfile::tempdir().map_err(|_| "无法创建临时目录")?;
    let info = world::import(&root, temp.path(), &dlc, &|_, _| Ok(()))?;
    fs::write(dest, world::cached(temp.path(), &info.key)?)
        .map_err(|_| "无法写入原始索引".to_string())
}
