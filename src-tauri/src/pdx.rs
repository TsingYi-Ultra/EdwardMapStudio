//! 有序保留重复项、无名列表、类型标记和脚本作用域。
#[derive(Debug, Default, Clone)]
pub struct Node {
    pub key: String,
    pub val: String,
    pub children: Vec<Node>,
}
pub type Result<T> = std::result::Result<T, String>;
impl Node {
    pub fn get(&self, k: &str) -> Option<&Node> {
        self.children.iter().find(|n| n.key.eq_ignore_ascii_case(k))
    }
    pub fn value(&self, k: &str) -> &str {
        self.get(k).map(|n| n.val.as_str()).unwrap_or("")
    }
    pub fn list(&self, k: &str) -> &[Node] {
        self.get(k)
            .map(|n| n.children.as_slice())
            .unwrap_or_default()
    }
}
pub fn decode(b: &[u8]) -> String {
    if b.starts_with(&[255, 254]) {
        return encoding_rs::UTF_16LE.decode(&b[2..]).0.into_owned();
    }
    if b.starts_with(&[254, 255]) {
        return encoding_rs::UTF_16BE.decode(&b[2..]).0.into_owned();
    }
    let b = b.strip_prefix(&[239, 187, 191]).unwrap_or(b);
    std::str::from_utf8(b)
        .map(str::to_string)
        .unwrap_or_else(|_| encoding_rs::WINDOWS_1252.decode(b).0.into_owned())
}
pub fn parse(input: &str) -> Result<Node> {
    let mut iter = input.trim_start_matches('\u{feff}').chars().peekable();
    let mut ts = Vec::new();
    while let Some(c) = iter.next() {
        match c {
            '#' => {
                for p in iter.by_ref() {
                    if p == '\n' {
                        break;
                    }
                }
            }
            '"' => {
                let mut s = String::from("\"");
                let mut done = false;
                while let Some(p) = iter.next() {
                    if p == '"' {
                        done = true;
                        break;
                    }
                    if p == '\\' && matches!(iter.peek(), Some('\\' | '"')) {
                        s.push(iter.next().unwrap())
                    } else {
                        s.push(p)
                    }
                }
                if !done {
                    return Err("引号未闭合".into());
                }
                ts.push(s)
            }
            '=' | '{' | '}' => ts.push(c.to_string()),
            c if c.is_whitespace() => (),
            _ => {
                let mut s = c.to_string();
                while let Some(&v) = iter.peek() {
                    if v.is_whitespace() || "{}#=\"".contains(v) {
                        break;
                    }
                    s.push(iter.next().unwrap())
                }
                ts.push(s)
            }
        }
    }
    fn take(
        t: &mut std::iter::Peekable<std::vec::IntoIter<String>>,
        d: usize,
    ) -> Result<Vec<Node>> {
        if d > 96 {
            return Err("嵌套层数过多".into());
        }
        let mut a = Vec::new();
        while let Some(s) = t.next() {
            if s == "}" {
                if d == 0 {
                    return Err("多余的右括号".into());
                }
                return Ok(a);
            }
            let mut n = Node::default();
            let pair = t.peek().is_some_and(|p| p == "=");
            let v = if pair {
                n.key = s.trim_start_matches('"').into();
                t.next();
                t.next().ok_or("缺少赋值")?
            } else {
                s
            };
            if v == "}" || v == "=" {
                return Err(format!("{} 的赋值无效", n.key));
            }
            if v == "{" {
                n.children = take(t, d + 1)?
            } else {
                n.val = v.trim_start_matches('"').into();
                if pair && t.peek().is_some_and(|p| p == "{") {
                    t.next();
                    n.children = take(t, d + 1)?
                }
            }
            a.push(n)
        }
        if d != 0 {
            return Err("左括号未闭合".into());
        }
        Ok(a)
    }
    Ok(Node {
        children: take(&mut ts.into_iter().peekable(), 0)?,
        ..Node::default()
    })
}
pub type Date = [u16; 4];
pub fn date(s: &str) -> Option<Date> {
    let mut d = [0; 4];
    let mut parts = s.split('.');
    for x in &mut d[..3] {
        *x = parts.next()?.parse().ok()?
    }
    if let Some(h) = parts.next() {
        d[3] = h.parse().ok()?
    }
    if parts.next().is_some() || !(1..=12).contains(&d[1]) || !(1..=31).contains(&d[2]) {
        return None;
    }
    Some(d)
}
pub fn color(n: &Node) -> Option<String> {
    let vals: Vec<f64> = n
        .children
        .iter()
        .filter_map(|v| v.val.parse().ok())
        .collect();
    if vals.len() != 3 {
        return None;
    }
    let (a, b, c) = (vals[0], vals[1], vals[2]);
    let rgb = if n.val.eq_ignore_ascii_case("hsv") {
        let f = |n: f64| {
            let k = (n + a * 6.).rem_euclid(6.);
            255. * c * (1. - b * k.min(4. - k).clamp(0., 1.))
        };
        [f(5.), f(3.), f(1.)]
    } else if a.max(b).max(c) <= 1. && n.children.iter().any(|v| v.val.contains('.')) {
        [255. * a, 255. * b, 255. * c]
    } else {
        [a, b, c]
    };
    Some(format!(
        "#{:02X}{:02X}{:02X}",
        rgb[0].round() as u8,
        rgb[1].round() as u8,
        rgb[2].round() as u8
    ))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nested() {
        let s = parse("\u{feff}a={c=\"汉 字#\"# hi\n c=2 list={1 2} color = HSV {0 1 1}}").unwrap();
        let a = s.get("a").unwrap();
        assert_eq!(a.value("c"), "汉 字#");
        assert_eq!(a.list("list").len(), 2);
        assert_eq!(color(a.get("color").unwrap()).unwrap(), "#FF0000");
        assert!(parse("a={").is_err());
        assert!(date("1939.8.2").unwrap() < date("1939.08.14.12").unwrap())
    }
}
