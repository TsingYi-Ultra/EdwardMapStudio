import { tr } from "../i18n";
// 保留块起止偏移，导出时只替换目标州的建州语句，州内的其他脚本保持原样。
export type Block = {
  key: string;
  start: number;
  begin: number;
  end: number;
  children: Block[];
};
export function blocks(source: string) {
  const root: Block = {
    key: "",
    start: 0,
    begin: 0,
    end: source.length,
    children: [],
  };
  const stack = [root];
  let token = "",
    offset = 0,
    pending = "",
    pendingOffset = 0;
  for (const m of source.matchAll(
    /#[^\r\n]*|"(?:\\.|[^"\\])*"|\?\s*=|[{}=]|[^\s#{}="?]+/g,
  )) {
    const s = m[0];
    if (s.startsWith("#")) continue;
    if (s.endsWith("=")) {
      pending = token;
      pendingOffset = offset;
      continue;
    }
    if (s === "{") {
      const b: Block = {
        key: pending,
        start: pending ? pendingOffset : m.index!,
        begin: m.index! + 1,
        end: 0,
        children: [],
      };
      stack.at(-1)!.children.push(b);
      stack.push(b);
      pending = "";
      token = "";
    } else if (s === "}") {
      if (stack.length === 1) throw Error(tr("地图脚本多出右括号"));
      stack.pop()!.end = m.index! + 1;
      pending = "";
      token = "";
    } else {
      token = s.replace(/^"|"$/g, "");
      offset = m.index!;
      pending = "";
    }
  }
  if (stack.length !== 1) throw Error(tr("地图脚本缺少右括号"));
  return root.children;
}
export const body = (s: string, b: Block) =>
  s.slice(b.begin, b.end - 1).replace(/#.*/g, "");
export const code = (n: number) =>
  "x" + n.toString(16).toUpperCase().padStart(6, "0");
export const codes = (s: string) =>
  Array.from(s.matchAll(/\bx([0-9a-f]{6})\b/gi), (m) =>
    code(parseInt(m[1], 16)),
  );
export function stateHistory(source: string) {
  const roots = blocks(source).filter((x) => x.key === "STATES");
  if (!roots.length) throw Error(tr("缺少维多利亚 3 州历史"));
  return roots.flatMap((root) =>
    root.children.map((b) => {
      const key = b.key.replace(/^s:/, "");
      if (!/^STATE_[A-Z0-9_]+$/i.test(key))
        throw Error(tr("未知州编号 ") + key);
      const parts = b.children
        .filter((c) => c.key === "create_state")
        .map((c) => {
          const owner = body(source, c).match(
            /\bcountry\s*=\s*"?c:([A-Z0-9]+)/,
          )?.[1];
          const owned = c.children.find((x) => x.key === "owned_provinces");
          if (!owner || !owned) throw Error(tr("无法解析建州记录 ") + key);
          return {
            ...c,
            owner,
            owned,
            ids: codes(body(source, owned)),
            type: body(source, c).match(/\bstate_type\s*=\s*(\w+)/)?.[1],
          };
        });
      return { ...b, key, parts };
    }),
  );
}
