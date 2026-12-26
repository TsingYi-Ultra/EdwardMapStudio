import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { Model } from "../src/model";
import { decodeMap } from "../src/modules/hoi4";
import { assignments } from "../src/native";
import { heartsArchive } from "../src/modules/hoiArchive";

const root = process.env.EMS_HOI4;
assert.ok(root, "Set EMS_HOI4 to your unmodified installation.");
const w = decodeMap(
  fs.readFileSync("src-tauri/resources/hoi4/world.bin").buffer,
);
const source = JSON.parse(
  fs.readFileSync("src-tauri/resources/hoi4/native.json", "utf8"),
);
const importer = path.resolve(
  "src-tauri/target/release/examples/map_source" +
    (process.platform === "win32" ? ".exe" : ""),
);
const seed = [
  "launcher-settings.json",
  "map/default.map",
  "map/definition.csv",
  "map/adjacencies.csv",
  "map/provinces.bmp",
  "common/bookmarks",
  "common/countries",
  "common/country_tags",
  "history/countries",
  "history/states",
];
for (const preset of [1, 2]) {
  for (const mode of ["Trier", "all"]) {
    const m = new Model(w, preset, "所有权");
    const tags = new Map([...m.groups.values()].map((g) => [g.tag, g.id]));
    const land = Map.groupBy([...m.parts.keys()], (p) => w.state[p]);
    for (const [s, provs] of land) {
      if ((mode === "Trier" && s !== 42) || provs.length < 2) continue;
      const p = mode === "Trier" ? 9575 : provs[0];
      m.paint(
        m.parts.get(p)[0],
        "省份",
        tags.get(m.start.owners[p] === "FRA" ? "GER" : "FRA"),
      );
    }
    m.commit();
    const plan = assignments(m);
    const result = await heartsArchive(m, source, plan);
    const base = fs.mkdtempSync(path.join(tmpdir(), "ems-reload-"));
    try {
      for (const file of seed)
        fs.cpSync(path.join(root, file), path.join(base, file), {
          recursive: true,
        });
      const dlc = "integrated_dlc/dlc022_waking_the_tiger";
      if (fs.existsSync(path.join(root, dlc)))
        fs.mkdirSync(path.join(base, dlc), { recursive: true });
      for (const [file, data] of Object.entries(unzipSync(result.zip))) {
        assert.match(
          file,
          /^(?:history\/states\/[\w .()'-]+\.txt|map\/buildings\.txt)$/,
        );
        fs.writeFileSync(path.join(base, file), data);
      }
      const dest = path.join(base, "index.bin");
      execFileSync(importer, [base, dest], { windowsHide: true });
      const data = fs.readFileSync(dest);
      const read = JSON.parse(
        data.subarray(4, 4 + data.readUInt32LE()).toString(),
      );
      assert.equal(
        Object.keys(read.states).length,
        Object.keys(w.states).length + plan.changed.size,
      );
      const actual = read.starts[preset - 1];
      const errors = [...m.parts.keys()].filter(
        (p) => plan.owners[p] !== actual.owners[p],
      );
      assert.equal(
        errors.length,
        0,
        JSON.stringify(
          errors
            .slice(0, 8)
            .map((p) => [w.state[p], p, plan.owners[p], actual.owners[p]]),
        ),
      );
      console.log(
        m.start.date.slice(0, 3).join("."),
        mode,
        result.summary,
        "重载核对",
        m.parts.size,
        "个陆地省份，归属一致。",
      );
    } finally {
      // Only the fresh mkdtemp workspace is disposable.
      if (
        path.dirname(base) === tmpdir() &&
        path.basename(base).startsWith("ems-reload-")
      )
        fs.rmSync(base, { recursive: true, force: true });
    }
  }
}
