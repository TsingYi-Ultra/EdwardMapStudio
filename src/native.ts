import { tr } from "./i18n";
import {
  customTags,
  newCountries,
  validateCustom,
} from "./modules/customCountries";
import type { Model } from "./model";
import { encodeBase64, textures } from "./modules/countryMedia";
import {
  heartsCountries,
  heartsFlags,
  victoriaCountries,
} from "./modules/countryFiles";
import { moduleOf, bundled } from "./modules/catalog";
import { victoriaFiles, type VictoriaSource } from "./modules/vicExport";
import { heartsPlan, type HeartsSource } from "./modules/hoiExport";
import { invoke } from "@tauri-apps/api/core";

export function assignments(m: Model) {
  const w = m.w,
    base = m.start ?? w.starts[0],
    owners = base.owners.slice();
  const changed = new Set<number>(),
    missing = new Set<string>();
  for (const g of m.groups.values()) validateCustom(m, g);
  for (const [p, blocks] of m.parts) {
    const values = new Set<string>();
    for (const b of blocks) {
      // 钢四控制权图上的原始占领色不能转化成永久所有权。
      if (m.fill[b] === m.initial[b]) {
        values.add(base.owners[p]);
        continue;
      }
      const group = m.groups.get(m.fill[b]);
      if (!group)
        throw Error(
          tr(
            "省份 {0} 的原始归属已擦除。请重新指定国家后再导出。",
            w.vic?.ids[p] ?? p,
          ),
        );
      const tag = group.tag || group.nativeTag || group.customTag;
      if (
        !tag ||
        !/^[A-Z0-9]{3}$/.test(tag) ||
        (!group.customTag && !Object.hasOwn(w.countries, tag))
      ) {
        missing.add(tr("{0}（领地 {1}）", group.name, group.id));
        continue;
      }
      values.add(tag);
    }
    if (values.size > 1)
      throw Error(tr("省份 {0} 的各部分需分配给同一个国家。", p));
    if (values.size) owners[p] = [...values][0];
    if (owners[p] !== base.owners[p]) changed.add(w.state[p]);
  }
  if (missing.size)
    throw Error(
      tr(
        "请先在「领地与文字」中设置国家代码。需要映射的领地有 {0}。",
        [...missing].slice(0, 8).join(tr("，")) +
          (missing.size > 8 ? " " + tr("等 {0} 个", missing.size) : ""),
      ),
    );
  return { owners, changed };
}
export function nativeFiles(m: Model, source: VictoriaSource | HeartsSource) {
  const { w } = m,
    { owners, changed } = assignments(m),
    mod = moduleOf(w);
  const plan = w.vic
    ? undefined
    : heartsPlan(
        w,
        source as HeartsSource,
        owners,
        changed,
        m.preset,
        customTags(m),
      );
  const custom = newCountries(m, owners, plan?.destination);
  const files =
    plan?.files ??
    victoriaFiles(w, source as VictoriaSource, owners, changed, custom);
  Object.assign(
    files,
    w.vic ? victoriaCountries(w, custom) : heartsCountries(custom),
  );
  for (const [path, bytes] of Object.entries(
    w.vic ? textures(custom, true) : heartsFlags(custom),
  ))
    files[path] = encodeBase64(bytes);
  const rows = [tr("省份,地理州编号,地理州键,所有者")];
  for (const p of m.parts.keys())
    rows.push(
      [
        w.vic?.ids[p] ?? p,
        plan?.destination.get(p) ?? w.state[p],
        w.vic?.keys[w.state[p]] ?? "",
        owners[p],
      ].join(","),
    );
  const date = (m.start ?? w.starts[0]).date.slice(0, 3).join(".");
  files["provinces.csv"] = "\uFEFF" + rows.join("\r\n") + "\r\n";
  files["manifest.json"] = JSON.stringify(
    {
      module: mod.id,
      version: mod.pack.version,
      build: w.pack!.steamBuild,
      dataset: w.pack!.id,
      source: w.key,
      mapping: w.pack!.mapping,
      date,
      ...(custom.size && {
        countries: [...custom.values()].map(
          ({ tag, name, color, capital }) => ({ tag, name, color, capital }),
        ),
      }),
      changed: [...changed].sort((a, b) => a - b),
      files: Object.keys(files),
    },
    null,
    2,
  );
  files[tr("说明.txt")] =
    "\uFEFFEdward Map Studio 1.2.0\r\n《" +
    tr(mod.title) +
    "》" +
    mod.pack.version +
    tr("　构建 ") +
    w.pack!.steamBuild +
    tr("　基准 ") +
    date +
    tr("\r\n变更州数 ") +
    changed.size +
    tr(
      "。空白地图未填色的省份沿用原版。包括归属和自创国家资料，不含像素覆盖和绘图标注。\r\n",
    ) +
    (w.vic
      ? tr(
          "保留地理州范围及原有国家的建州属性。变更州按省重建归属，未修改州保留原文。",
        )
      : tr(
          "按省份归属拆分州，新增州和建筑坐标表须一同使用。控制权差异不转为所有权。",
        )) +
    tr(
      "\r\n这是供制作模组使用的数据文件。外交与事件仍可能影响归属。请用独立模组进行测试，保留原游戏文件。",
    );
  return files;
}
export async function exportNative(m: Model) {
  const game = moduleOf(m.w).id;
  const data = await bundled(game + "-native.json");
  const files = nativeFiles(m, JSON.parse(new TextDecoder().decode(data)));
  return invoke<string | null>("export_native", { game, files });
}
export async function previewArchive(m: Model) {
  if (!m.w.vic) {
    const { heartsArchive } = await import("./modules/hoiArchive");
    const data = await bundled("hoi4-native.json");
    return heartsArchive(
      m,
      JSON.parse(new TextDecoder().decode(data)),
      assignments(m),
    );
  }
  const { archive } = await import("./modules/vicArchive");
  const data = await bundled("vic3-native.json");
  return archive(m, JSON.parse(new TextDecoder().decode(data)), assignments(m));
}
export async function saveArchive(
  item: import("./modules/vicArchive").Preview,
) {
  const path = await invoke<string | null>("archive_destination", {
    receipt: item.receipt,
  });
  if (path) await invoke("write_archive", item.zip);
  return path;
}
