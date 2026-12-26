import { tr } from "../i18n";
import type { World } from "../model";
import { blocks, body, type Block } from "./jomini";

export type HeartsSource = {
  states: Record<string, string>;
  buildings: string;
};
type StatePart = {
  original: number;
  id: number;
  file: string;
  tag: string;
  provinces: number[];
};
type Edit = { start: number; end: number; value: string };
export const positionsFile = "map/buildings.txt";
export const provinceIds = (text: string, b: Block) =>
  (body(text, b).match(/\d+/g) ?? []).map(Number);

function splitHistory(
  text: string,
  state: Block,
  part: StatePart,
  share: (value: number) => number,
  dockState: number,
  airState: number,
) {
  const { id, original, provinces } = part;
  const added = id !== original;
  const has = new Set(provinces);
  const changes: Edit[] = [];
  // Preserve comments and script offsets. Only edit scalars at their own nesting level.
  const plain = text.replace(/#[^\r\n]*|"(?:\\.|[^"\\])*"/g, (s) =>
    " ".repeat(s.length),
  );
  function scalars(b: Block, start: number, end: number) {
    const regex = /\b([a-zA-Z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?|[A-Z_]+)\b/g;
    for (const match of plain.slice(start, end).matchAll(regex)) {
      const [line, key, raw] = match,
        n = Number(raw);
      const left = start + match.index!;
      const replace = (value: number) =>
        changes.push({
          start: left + line.length - raw.length,
          end: left + line.length,
          value: String(value),
        });
      const remove = () =>
        changes.push({ start: left, end: left + line.length, value: "" });
      if (b === state && key === "id") replace(id);
      else if ((b === state && key === "manpower") || b.key === "resources")
        replace(share(n));
      else if (key === "force_link_ownership_to") remove();
      else if (
        b.key === "strategic_province_location" ||
        key === "set_province_controller"
      ) {
        if (!has.has(n) || (added && key === "set_province_controller"))
          remove();
      } else if (b.key === "buildings") {
        const target =
          key === "dockyard"
            ? dockState
            : key === "air_base"
              ? airState
              : original;
        if (key !== "infrastructure" && id !== target) remove();
      } else if (
        added &&
        (key === "add_extra_state_shared_building_slots" ||
          key === "controller")
      )
        remove();
    }
  }
  function visit(b: Block) {
    let start = b.begin;
    for (const child of b.children) {
      scalars(b, start, child.start);
      start = child.end;
      const { key } = child;
      let value: string | undefined;
      if (key === "provinces")
        value = "provinces = { " + provinces.join(" ") + " }";
      else if (key === "victory_points" || key === "add_victory_points") {
        const p =
          key === "victory_points"
            ? provinceIds(text, child)[0]
            : Number(body(text, child).match(/\bprovince\s*=\s*(\d+)/)?.[1]);
        if (!has.has(p)) value = "";
      } else if (b.key === "buildings" && /^\d+$/.test(key)) {
        if (!has.has(Number(key))) value = "";
        else continue; // Keep the whole province building block, including DLC conditions.
      } else if (
        added &&
        (key === "remove_building" || key === "strategic_state_location")
      )
        value = "";
      if (value !== undefined)
        changes.push({ start: child.start, end: child.end, value });
      else visit(child);
    }
    scalars(b, start, b.end - 1);
  }
  visit(state);
  for (const change of changes.reverse())
    text = text.slice(0, change.start) + change.value + text.slice(change.end);
  return text;
}

// Relocate model coordinates by province, without creating actual factories or bases.
function splitPositions(
  w: World,
  source: string,
  split: Set<number>,
  destination: Map<number, number>,
) {
  const models = new Map<number, Map<string, string>>();
  const docks = new Map<number, number>(),
    airfields = new Map<number, number>();
  const result = source.replace(/^\d+;[^\r\n]*/gm, (line) => {
    const [head, kind, x, , z] = line.split(";");
    const old = Number(head);
    if (!split.has(old)) return line;
    const p =
      w.grid[(w.h - 1 - Math.floor(Number(z))) * w.w + Math.floor(Number(x))];
    const id = w.state[p] === old ? (destination.get(p) ?? old) : old;
    if (kind === "dockyard" && (!docks.has(old) || id === old))
      docks.set(old, id);
    if (kind === "air_base") airfields.set(old, id);
    if (!models.has(id)) models.set(id, new Map());
    models.get(id)!.set(kind, line.slice(head.length + kind.length + 1));
    return id + line.slice(head.length);
  });
  const extra: string[] = [];
  // State-level spawns need a valid anchor even when the old airfield moved.
  for (const [id, points] of models) {
    const center = points.get("supply_node") ?? points.get("bunker");
    if (!center) continue;
    for (const type of [
      "air_base",
      "rocket_site_spawn",
      "nuclear_reactor_spawn",
      "radar_station",
      "industrial_complex",
      "arms_factory",
      "anti_air_building",
      "synthetic_refinery",
      "fuel_silo",
      "stronghold_network",
    ]) {
      if (!points.has(type)) extra.push(id + ";" + type + center);
    }
  }
  return {
    text: extra.length ? result.trimEnd() + "\n" + extra.join("\n") : result,
    docks,
    airfields,
  };
}

export function heartsPlan(
  w: World,
  source: HeartsSource,
  owners: string[],
  changed: Set<number>,
  preset: number,
  custom?: ReadonlyMap<string, number | undefined>,
) {
  const base = w.starts[preset - 1] ?? w.starts[0];
  const date = base.date.slice(0, 3).join(".");
  const files: Record<string, string> = {};
  const parts: StatePart[] = [];
  const split = new Set<number>(),
    destination = new Map<number, number>();
  const pending = new Set(changed);
  let nextId = Math.max(...Object.keys(w.states).map(Number)) + 1;
  const jobs = [];
  for (const [name, text] of Object.entries(source.states).sort(
    ([a], [b]) => parseInt(a) - parseInt(b),
  )) {
    if (!pending.size) break;
    const state = blocks(text).find((b) => b.key === "state");
    if (!state) continue;
    const original = Number(body(text, state).match(/\bid\s*=\s*(\d+)/)?.[1]);
    if (!pending.delete(original)) continue;
    const prov = state.children.find((b) => b.key === "provinces");
    if (!prov) throw Error(tr("州省份清单不符　") + name);
    const list = provinceIds(text, prov);
    const land = list.filter((p) => w.kind[p] === 1);
    const old = base.owners[land[0]];
    const counts = new Map<string, number>();
    for (const p of land)
      counts.set(owners[p], (counts.get(owners[p]) ?? 0) + 1);
    const tags = [...counts.keys()].sort(
      (a, b) =>
        Number(b === old) - Number(a === old) ||
        counts.get(b)! - counts.get(a)!,
    );
    if (!tags.length || list.some((p) => w.state[p] !== original))
      throw Error(tr("州省份清单不符　") + name);
    if (tags.length > 1) split.add(original);
    let offset = 0;
    for (const tag of tags) {
      const added = offset > 0,
        id = added ? nextId++ : original;
      const file =
        "history/states/" +
        (added ? id + "-EMS-" + original + "-" + tag + ".txt" : name);
      const provinces = list.filter((p) =>
        w.kind[p] === 1 ? owners[p] === tag : !added,
      );
      const part = { original, id, file, tag, provinces };
      parts.push(part);
      for (const p of provinces) destination.set(p, id);
      const lo = offset,
        hi = (offset += counts.get(tag)!);
      // Cumulative rounding keeps all manpower and resource totals intact.
      const share = (n: number) =>
        Math.round((n * hi) / land.length) - Math.round((n * lo) / land.length);
      jobs.push({ text, state, part, share });
    }
  }
  if (pending.size)
    throw Error(tr("缺少对应的州历史文件　") + [...pending].join("、"));
  const positions = split.size
    ? splitPositions(w, source.buildings, split, destination)
    : undefined;
  if (positions) files[positionsFile] = positions.text;
  for (const { text, state, part, share } of jobs) {
    const { original, file, tag } = part;
    const raw = split.has(original)
      ? splitHistory(
          text,
          state,
          part,
          share,
          positions!.docks.get(original) ?? original,
          positions!.airfields.get(original) ?? original,
        )
      : text;
    const h = blocks(raw)
      .find((b) => b.key === "state")
      ?.children.find((b) => b.key === "history");
    if (!h) throw Error(tr("州历史缺失　") + file);
    const core = custom?.has(tag) ? "\n\t\tadd_core_of = " + tag : "";
    const capital = custom?.get(tag);
    const addPoint =
      capital &&
      part.provinces.includes(capital) &&
      !h.children.some(
        (c) => c.key === "victory_points" && provinceIds(raw, c)[0] === capital,
      );
    const entry =
      core +
      (addPoint ? "\n\t\tvictory_points = { " + capital + " 1 }" : "") +
      "\n\t\t" +
      date +
      " = { owner = " +
      tag +
      " }\n\t";
    files[file] = raw.slice(0, h.end - 1) + entry + raw.slice(h.end - 1);
  }
  return { files, parts, destination };
}
