import { historyRewriter } from "./vicRetirement";
import { tr } from "../i18n";
import { blocks, body, type Block } from "./jomini";
import type { World } from "../model";

type Files = Record<string, string>;
type Part = { tag: string; weight: number };
type Flow = Map<string, Part[]>;
type Edit = [number, number, string];
export const historyPath = "game/common/history/states/00_states.txt";
const stop = (why: string): never => {
  throw Error(tr("无法生成原版地图。") + why);
};
export function spliceText(src: string, edits: Edit[]) {
  let p = 0,
    out = "";
  for (const [i, j, value] of edits.sort((a, b) => a[0] - b[0])) {
    if (i < p || j < i || j > src.length) stop(tr("出现重叠的脚本替换。"));
    out += src.slice(p, i) + value;
    p = j;
  }
  return out + src.slice(p);
}
const parts = (s: Block) =>
  s.children.filter((c) => c.key.startsWith("region_state:"));
const stateKey = (s: Block) => s.key.slice(2);
const stateTag = (s: Block) => s.key.slice(13);
const raw = (txt: string, b: Block) => txt.slice(b.start, b.end);
function* descendants(parent: Block): Generator<Block> {
  for (const child of parent.children) {
    yield child;
    yield* descendants(child);
  }
}
const regions = (txt: string) =>
  blocks(txt).flatMap((root) =>
    [...descendants(root)].filter((s) => s.key.startsWith("s:STATE_")),
  );
const population = (s: string) =>
  Array.from(s.replace(/#.*/g, "").matchAll(/\bsize\s*=\s*(\d+)/g)).reduce(
    (sum, m) => sum + Number(m[1]),
    0,
  );
const pid = (key: string, tag: string) => key + ":" + tag;
const buildingType = (txt: string, b: Block) =>
  body(txt, b).match(/\bbuilding\s*=\s*"?([\w]+)/)?.[1];
const countryOf = (txt: string) => txt.match(/\bcountry\s*=\s*"?c:(\w+)/)?.[1];
const regionOf = (txt: string) =>
  txt.match(/\bregion\s*=\s*"?(STATE_\w+)/)?.[1];

function split(size: number, targets: Part[]) {
  const total = targets.reduce((n, d) => n + d.weight, 0);
  const shares = targets
    .map(({ tag, weight }) => ({
      tag,
      n: Math.floor((size * weight) / total),
      rest: (size * weight) % total,
    }))
    .sort((a, b) => b.rest - a.rest);
  const left = size - shares.reduce((sum, d) => sum + d.n, 0);
  for (let i = 0; i < left; i++) shares[i].n++;
  return shares;
}
// 开局人口按所属州定义。以原图陆地面积作估算，逐条保留文化、宗教、阶层，余数按份额分配。
function pops(txt: string, flows: Map<string, Flow>) {
  const edits: Edit[] = [];
  for (const s of regions(txt)) {
    const key = stateKey(s),
      flow = flows.get(key);
    if (!flow) continue;
    const to = new Map<string, string[]>(),
      owners = parts(s);
    for (const part of owners) {
      const tag = stateTag(part),
        targets = flow.get(tag)!;
      const unchanged = targets.length === 1 && targets[0].tag === tag;
      if (unchanged) continue;
      for (const item of part.children) {
        const size = Number(body(txt, item).match(/\bsize\s*=\s*(\d+)\b/)?.[1]);
        if (item.key !== "create_pop" || !Number.isSafeInteger(size))
          stop(tr("无法分配 ") + key + tr(" 的人口。"));
        for (const { tag: dest, n } of split(size, targets)) {
          if (!n) continue;
          if (!to.has(dest)) to.set(dest, []);
          to.get(dest)!.push(
            raw(txt, item).replace(
              /(\bsize\s*=\s*)\d+/,
              (_, prefix) => prefix + n,
            ),
          );
        }
      }
    }
    for (const part of owners) {
      const tag = stateTag(part),
        targets = flow.get(tag)!;
      const keep = targets.length === 1 && targets[0].tag === tag;
      const addition = to.get(tag)?.join("\n\t\t\t");
      if (keep) {
        if (addition)
          edits.push([part.end - 1, part.end - 1, "\t" + addition + "\n\t\t"]);
      } else if (addition)
        edits.push([
          part.begin,
          part.end - 1,
          "\n\t\t\t" + addition + "\n\t\t",
        ]);
      else edits.push([part.start, part.end, ""]);
      to.delete(tag);
    }
    for (const [tag, items] of to)
      edits.push([
        s.end - 1,
        s.end - 1,
        "\tregion_state:" +
          tag +
          " = {\n\t\t\t" +
          items.join("\n\t\t\t") +
          "\n\t\t}\n\t",
      ]);
  }
  const out = spliceText(txt, edits);
  if (population(txt) !== population(out)) stop(tr("人口总数变化。"));
  return out;
}
// 只有来源州实例消失时才迁移其建筑。遇到同一建筑类型，追加所有权与等级，沿用接收州生产方式。
function buildings(
  txt: string,
  gone: Map<string, string>,
  retired: Set<string>,
) {
  const edits: Edit[] = [];
  for (const s of regions(txt)) {
    const key = stateKey(s),
      list = parts(s);
    if (!list.some((p) => gone.has(pid(key, stateTag(p))))) continue;
    const groups = new Map<string, Block[]>();
    for (const p of list) {
      const dest = gone.get(pid(key, stateTag(p))) || stateTag(p);
      if (!groups.has(dest)) groups.set(dest, []);
      if (stateTag(p) === dest) groups.get(dest)!.unshift(p);
      else groups.get(dest)!.push(p);
    }
    for (const [dest, group] of groups) {
      if (group.length === 1 && stateTag(group[0]) === dest) continue;
      const rows = new Map<string, string>();
      for (const part of group) {
        for (const b of part.children) {
          const source = stateTag(part);
          const item = raw(txt, b).replace(
            /(\bcountry\s*=\s*"?c:)(\w+)/g,
            (line, prefix, tag) =>
              tag === source && !retired.has(tag) ? prefix + dest : line,
          );
          // DLC-gated landmark buildings retain their original condition.
          if (b.key === "if") {
            rows.set("if:" + b.start, item);
            continue;
          }
          const kind = buildingType(txt, b);
          if (b.key !== "create_building" || !kind)
            throw Error(tr("请保留 ") + key + tr(" 的条件建筑所在国。"));
          const found = rows.get(kind);
          if (!found) {
            rows.set(kind, item);
            continue;
          }
          const extra = blocks(item)[0]
            .children.filter((a) => a.key === "add_ownership")
            .map((a) => raw(item, a));
          if (!extra.length) stop(key + tr(" 无法合并的建筑 ") + kind);
          rows.set(
            kind,
            found.slice(0, -1) + "\t" + extra.join("\n\t\t\t\t") + "\n\t\t\t}",
          );
        }
      }
      edits.push([
        group[0].start,
        group[0].end,
        "region_state:" +
          dest +
          " = {\n\t\t\t" +
          [...rows.values()].join("\n\t\t\t") +
          "\n\t\t}",
      ]);
      for (const b of group.slice(1)) edits.push([b.start, b.end, ""]);
    }
  }
  let next = spliceText(txt, edits);
  const refs: Edit[] = [];
  for (const s of regions(next))
    for (const part of parts(s))
      for (const own of descendants(part)) {
        if (own.key !== "add_ownership") continue;
        for (const record of own.children) {
          const val = body(next, record),
            tag = countryOf(val),
            region = regionOf(val);
          if (!tag) continue;
          const to =
            (region && gone.get(pid(region, tag))) ||
            (retired.has(tag) && stateTag(part));
          if (!to) continue;
          // A dissolved company's shares become public ownership at the host.
          const value =
            record.key === "company" && retired.has(tag)
              ? 'country = { country = "c:' +
                to +
                '" levels = ' +
                val.match(/\blevels\s*=\s*(\d+)/)?.[1] +
                " }"
              : raw(next, record).replace("c:" + tag, "c:" + to);
          refs.push([record.start, record.end, value]);
        }
      }
  next = spliceText(next, refs);
  const levels = (text: string) =>
    Array.from(
      text.replace(/#.*/g, "").matchAll(/\blevels\s*=\s*(\d+)/g),
    ).reduce((n, m) => n + Number(m[1]), 0);
  if (levels(next) !== levels(txt)) stop(tr("建筑等级不守恒。"));
  return next;
}

export function setup(
  w: World,
  base: Files,
  owners: string[],
  changed: Set<number>,
) {
  const keys = w.vic!.keys,
    old = w.starts[0].owners;
  const area = new Uint32Array(old.length),
    present = new Set<string>(),
    active = new Map<string, Map<string, number>>();
  const movements = new Map<string, Map<string, Map<string, number>>>();
  for (let i = 0; i < w.grid.length; i++) area[w.grid[i]]++;
  for (let p = 1; p < old.length; p++) {
    if (w.kind[p] !== 1) continue;
    const tag = owners[p],
      state = w.state[p],
      key = keys[state];
    present.add(pid(key, tag));
    if (!active.has(tag)) active.set(tag, new Map());
    const land = active.get(tag)!;
    land.set(key, (land.get(key) ?? 0) + area[p]);
    if (!changed.has(state)) continue;
    if (!movements.has(key)) movements.set(key, new Map());
    const data = movements.get(key)!;
    if (!data.has(old[p])) data.set(old[p], new Map());
    const tally = data.get(old[p])!;
    tally.set(tag, (tally.get(tag) ?? 0) + area[p]);
  }
  const retired = new Set(old.filter((tag) => tag && !active.has(tag)));
  const flows = new Map<string, Flow>(),
    gone = new Map<string, string>();
  for (const [key, states] of movements) {
    const flow: Flow = new Map();
    for (const [tag, tally] of states) {
      const targets = Array.from(tally, ([tag, weight]) => ({
        tag,
        weight,
      })).sort((a, b) => b.weight - a.weight || a.tag.localeCompare(b.tag));
      flow.set(tag, targets);
      if (!present.has(pid(key, tag))) gone.set(pid(key, tag), targets[0].tag);
    }
    flows.set(key, flow);
  }
  const files: Files = {},
    capitals = new Map<string, string>();
  const { rewriteHistory, released } = historyRewriter(w, base, retired, gone);
  const former = new Set([...gone.keys()]);
  for (const [tag, territories] of active) {
    const capital = w.countries[tag]?.capital;
    if (capital && former.has(pid(keys[capital], tag)))
      capitals.set(
        tag,
        [...territories].sort(
          (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
        )[0][0],
      );
  }
  for (const [file, txt] of Object.entries(base)) {
    if (!file.includes("/history/") || file === historyPath) continue;
    let out = txt;
    if (file.includes("/pops/") && flows.size) out = pops(txt, flows);
    else if (file.includes("/buildings/") && gone.size)
      out = buildings(txt, gone, retired);
    else if (gone.size && /\/(trade|production_methods)\//.test(file)) {
      const edits: Edit[] = [];
      for (const s of regions(txt))
        for (const part of parts(s)) {
          const next = gone.get(pid(stateKey(s), stateTag(part)));
          if (next)
            edits.push([
              part.start,
              part.begin,
              txt
                .slice(part.start, part.begin)
                .replace(part.key, "region_state:" + next),
            ]);
        }
      out = spliceText(txt, edits);
    } else if (file.includes("/countries/") && txt.includes("set_capital")) {
      const tag = file.split("/").at(-1)!.slice(0, 3).toUpperCase();
      out = txt.replace(
        /(set_capital\s*=\s*)(STATE_\w+)/g,
        (entry, prefix, key) => {
          if (!active.has(tag) || !gone.has(pid(key, tag))) return entry;
          const dest = [...active.get(tag)!].sort((a, b) => b[1] - a[1])[0][0];
          capitals.set(tag, dest);
          return prefix + dest;
        },
      );
    }
    if (retired.size && !/\/(pops|buildings|trade)\//.test(file))
      out = rewriteHistory(file, out);
    if (out !== txt) files[file] = out;
  }
  return { files, capitals, gone, present, retired, released, rewriteHistory };
}

// 以原目录为底，再覆盖导出项。条件战争与条约中的特定目标不能自动转移给另一国。
export function validateSetup(
  base: Files,
  patch: Files,
  present: Set<string>,
  gone: Map<string, string>,
  retired: Set<string>,
) {
  const inhabited = new Set<string>();
  for (const [file, txt] of Object.entries({ ...base, ...patch })) {
    if (!file.includes("/history/")) continue;
    const script = txt.replace(/#.*/g, "");
    if (retired.size) {
      for (const ref of script.matchAll(/\b(?:c|region_state):(\w+)/g)) {
        if (!retired.has(ref[1])) continue;
        // ?= and exists explicitly allow absent countries.
        const start = ref.index!;
        if (
          ref[0].startsWith("c:") &&
          (/^\s*\?=/.test(script.slice(start + ref[0].length)) ||
            /\bexists\s*=\s*$/.test(
              script.slice(Math.max(0, start - 32), start),
            ))
        )
          continue;
        stop(file + tr(" 仍引用 ") + ref[0]);
      }
    }
    for (const m of script.matchAll(/s:(STATE_\w+)\.region_state:(\w+)/g)) {
      if (gone.has(pid(m[1], m[2])))
        stop(file + tr(" 仍引用 ") + m[0] + tr("。请保留这个开局州实例。"));
    }
    if (!txt.includes("region_state:")) continue;
    for (const s of regions(txt))
      for (const p of parts(s)) {
        const link = pid(stateKey(s), stateTag(p));
        if (!present.has(link)) stop(tr("找不到州实例 ") + link + "　" + file);
        if (file.includes("/pops/")) inhabited.add(link);
        if (file.includes("/buildings/") && gone.size)
          for (const own of descendants(p))
            if (own.key === "add_ownership")
              for (const record of own.children) {
                const val = body(txt, record),
                  tag = countryOf(val),
                  region = regionOf(val);
                if (tag && region && gone.has(pid(region, tag)))
                  stop(tr("建筑引用失效 ") + region + " " + tag);
              }
      }
  }
  for (const pair of present)
    if (!inhabited.has(pair)) stop(tr("缺少人口数据 ") + pair);
}
