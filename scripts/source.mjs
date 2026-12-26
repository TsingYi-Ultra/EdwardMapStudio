import fs from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";

export function sourceFiles() {
  const read = (f) => fs.readFileSync(f);
  const files = {};
  function include(f) {
    const item = fs.lstatSync(f);
    assert.ok(!item.isSymbolicLink(), f);
    if (item.isDirectory()) {
      for (const name of fs.readdirSync(f)) {
        include(f + "/" + name);
      }
    } else {
      assert.ok(
        f === ".gitignore" ||
          f === ".gitattributes" ||
          f === "LICENSE" ||
          /\.(md|rs|ts|tsx|mjs|css|glsl|svg|html|lock|toml|nsh|json|png|ico|txt)$/.test(
            f,
          ),
        f,
      );
      files[f] = read(f);
    }
  }
  for (const p of [
    ".gitignore",
    ".gitattributes",
    "LICENSE",
    "README.md",
    "index.html",
    "package-lock.json",
    "package.json",
    "tsconfig.json",
    "vite.config.ts",
    "src",
    "tests",
    "scripts",
    "assets",
    "src-tauri/build.rs",
    "src-tauri/Cargo.lock",
    "src-tauri/Cargo.toml",
    "src-tauri/tauri.conf.json",
    "src-tauri/icons",
    "src-tauri/src",
    "src-tauri/examples",
    "src-tauri/zh-CN.nsh",
    "src-tauri/installer.nsh",
  ])
    include(p);
  for (const file of fs
    .readdirSync("src-tauri/resources")
    .filter((f) => f.endsWith(".txt")))
    include("src-tauri/resources/" + file);
  assert.deepEqual(
    Object.keys(files).filter((f) => f.endsWith(".md")),
    ["README.md"],
  );

  return files;
}

// Use the same allowlist for the source ZIP and the local GitHub checkout.
export function stageFiles(files, dir = ".github") {
  const base = path.resolve(dir);
  for (const [file, bytes] of Object.entries(files)) {
    const dest = path.resolve(base, file);
    assert.ok(dest.startsWith(base + path.sep), file);
    for (let node = dest; ; node = path.dirname(node)) {
      if (fs.existsSync(node))
        assert.ok(!fs.lstatSync(node).isSymbolicLink(), node);
      if (node === base) break;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (!fs.existsSync(dest) || !fs.readFileSync(dest).equals(bytes))
      fs.writeFileSync(dest, bytes);
    assert.ok(fs.readFileSync(dest).equals(bytes), file);
  }
}
