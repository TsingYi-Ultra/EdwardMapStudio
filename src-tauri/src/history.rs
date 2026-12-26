use crate::pdx::*;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Default, Serialize, Clone)]
pub struct Config {
    pub dlc: BTreeSet<String>,
    pub mods: Vec<String>,
    pub last: String,
}
impl Config {
    pub fn read(log: &str, integrated: bool) -> Self {
        let mut c = Self::default();
        for line in log.lines() {
            if let Some((_, s)) = line.split_once("Active DLC: ") {
                c.dlc.insert(s.trim().into());
            }
            if let Some((_, s)) = line.split_once("Active Mod: ") {
                c.mods.push(s.trim().into());
            }
            if let Some((_, s)) = line.split_once("]: Version: ") {
                c.last = s.split(" build time").next().unwrap().into()
            }
        }
        if integrated {
            c.dlc.insert("Waking the Tiger".into());
        }
        c
    }
    fn matches(&self, n: &Node) -> Option<bool> {
        let mut yes = true;
        for p in &n.children {
            yes &= match p.key.to_ascii_lowercase().as_str() {
                "has_dlc" => self.dlc.iter().any(|d| d.eq_ignore_ascii_case(&p.val)),
                "not" => !self.matches(p)?,
                "always" => p.val == "yes",
                _ => return None,
            }
        }
        Some(yes)
    }
}
#[derive(Serialize, Default, Debug)]
pub struct State {
    pub name: String,
    pub impassable: bool,
    pub link: u16,
}
#[derive(Serialize, Debug)]
pub struct Start {
    pub date: Date,
    pub owners: Vec<String>,
    pub controls: Vec<String>,
}
#[derive(Debug)]
enum Change {
    Owner(String),
    Control(String),
    Province(u16, String),
}
struct Event {
    date: Date,
    state: u16,
    change: Change,
}
#[derive(Default)]
pub struct Histories {
    pub states: BTreeMap<u16, State>,
    pub membership: Vec<u16>,
    events: Vec<Event>,
    pub notes: BTreeSet<String>,
}
fn political(n: &Node) -> bool {
    matches!(
        n.key.as_str(),
        "owner"
            | "controller"
            | "set_province_controller"
            | "transfer_state"
            | "transfer_state_to"
            | "set_state_owner"
            | "set_state_controller"
    ) || n.children.iter().any(political)
}
impl Histories {
    fn visit(&mut self, n: &Node, scope: &str, id: u16, when: Date, config: &Config, source: &str) {
        for item in &n.children {
            let k = item.key.as_str();
            if let Some(d) = date(k) {
                self.visit(item, scope, id, d, config, source);
                continue;
            }
            let v = item.val.clone();
            let change = match k.to_ascii_lowercase().as_str() {
                "owner" | "transfer_state_to" => Change::Owner(v),
                "controller" => Change::Control(v),
                "transfer_state" if !scope.is_empty() && v.eq_ignore_ascii_case("prev") => {
                    Change::Owner(scope.into())
                }
                "set_province_controller" if !scope.is_empty() => {
                    Change::Province(v.parse().unwrap_or_default(), scope.into())
                }
                "if" => {
                    if let Some(l) = item.get("limit") {
                        match config.matches(l) {
                            Some(true) => self.visit(item, scope, id, when, config, source),
                            Some(false) => (),
                            None => {
                                if political(item) {
                                    self.notes.insert(format!(
                                        "{source} 州 {id} 日期 {when:?} 的条件未识别"
                                    ));
                                }
                            }
                        }
                    } else if political(item) {
                        self.notes
                            .insert(format!("{source} 州 {id} 的条件缺少限制"));
                    }
                    continue;
                }
                _ if k.len() == 3
                    && k.bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
                    && !item.children.is_empty() =>
                {
                    self.visit(item, k, id, when, config, source);
                    continue;
                }
                _ => {
                    if political(item) {
                        self.notes
                            .insert(format!("{source} 州 {id} 日期 {when:?} 跳过脚本 {k}"));
                    }
                    continue;
                }
            };
            self.events.push(Event {
                date: when,
                state: id,
                change,
            });
        }
    }
    pub fn add(
        &mut self,
        root: &Node,
        source: &str,
        config: &Config,
        local: &BTreeMap<String, String>,
    ) -> Result<()> {
        let n = root.get("state").ok_or("缺少州定义")?;
        let id: u16 = n.value("id").parse().map_err(|_| "州编号无效")?;
        if id == 0 || self.states.contains_key(&id) {
            return Err(format!("州编号 {id} 重复或无效"));
        }
        let name = local
            .get(n.value("name"))
            .cloned()
            .unwrap_or_else(|| format!("第 {id} 州"));
        self.states.insert(
            id,
            State {
                name,
                impassable: n.value("impassable") == "yes",
                link: n.value("force_link_ownership_to").parse().unwrap_or(0),
            },
        );
        if n.list("provinces").is_empty() {
            return Err("州缺少省份清单".into());
        }
        for p in n.list("provinces") {
            let i: usize = p
                .val
                .parse()
                .map_err(|_| format!("省份编号无效 {}", p.val))?;
            if i == 0 || i >= self.membership.len() {
                return Err(format!("州 {id} 的省份 {i} 未定义"));
            }
            if self.membership[i] != 0 && self.membership[i] != id {
                return Err(format!(
                    "省份 {i} 同时属于州 {} 和 {id}",
                    self.membership[i]
                ));
            }
            self.membership[i] = id;
        }
        self.visit(
            n.get("history").ok_or("缺少州历史")?,
            "",
            id,
            [0; 4],
            config,
            source,
        );
        Ok(())
    }
    pub fn scenario(&mut self, when: Date) -> Start {
        self.events.sort_by_key(|e| e.date);
        let mut owners = vec![String::new(); self.membership.len()];
        let mut controls = owners.clone();
        let mut members: BTreeMap<u16, Vec<usize>> = BTreeMap::new();
        for (i, &s) in self.membership.iter().enumerate() {
            members.entry(s).or_default().push(i)
        }
        for e in &self.events {
            if e.date > when {
                break;
            }
            if let Change::Province(p, c) = &e.change {
                let pid = *p as usize;
                if pid == 0 || pid >= controls.len() || self.membership[pid] == 0 {
                    self.notes
                        .insert(format!("州 {} 对未归州省份 {pid} 的控制指令无效", e.state));
                    continue;
                }
                if self.membership[pid] != e.state {
                    self.notes.insert(format!(
                        "州 {} 跨州指定省份 {pid} 的控制方为 {c}（实际州 {}）",
                        e.state, self.membership[pid]
                    ));
                }
                controls[pid] = c.clone();
                continue;
            }
            for &pid in &members[&e.state] {
                match &e.change {
                    Change::Owner(o) => {
                        owners[pid] = o.clone();
                        controls[pid] = o.clone()
                    }
                    Change::Control(c) => controls[pid] = c.clone(),
                    _ => (),
                }
            }
        }
        for (&s, meta) in &self.states {
            let m = members[&s][0];
            if owners[m].is_empty() {
                self.notes.insert(format!("州 {s} 缺少所有者"));
            }
            if meta.link != 0
                && members
                    .get(&meta.link)
                    .is_some_and(|v| owners[v[0]] != owners[m])
            {
                self.notes.insert(format!(
                    "州 {s} 与关联州 {} 归属不一致，保留显式历史",
                    meta.link
                ));
            }
        }
        Start {
            date: when,
            owners,
            controls,
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sequence() {
        let mut h = Histories {
            membership: vec![0; 4],
            ..Default::default()
        };
        let n=parse(r#"state={id=2 provinces={1 2 3} history={owner=AAA 1939.8.15={owner=CCC} 1939.8.14={controller=DDD EEE={set_province_controller=2}} 1937.1.2={IF={limit={has_dlc="扩展"} transfer_state_to=BBB}}}}"#).unwrap();
        let mut config = Config::default();
        config.dlc.insert("扩展".into());
        h.add(&n, "测试地图", &config, &BTreeMap::new()).unwrap();
        assert_eq!(h.scenario([1936, 1, 1, 12]).owners[2], "AAA");
        let s = h.scenario([1939, 8, 14, 12]);
        assert_eq!(s.owners[3], "BBB");
        assert_eq!(s.controls[2], "EEE");
        assert_eq!(s.controls[3], "DDD")
    }
}
