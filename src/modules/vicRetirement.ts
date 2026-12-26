import { blocks, body, type Block } from "./jomini";
import type { World } from "../model";

const actions = new Set([
  "create_diplomatic_pact",
  "create_treaty",
  "set_relations",
  "set_owes_obligation_to",
  "create_bidirectional_truce",
  "create_political_lobby",
  "set_secret_goal",
  "set_mutual_secret_goal",
]);

export function historyRewriter(
  w: World,
  files: Record<string, string>,
  retired: Set<string>,
  gone: Map<string, string>,
) {
  const missing = (s: string) =>
    Array.from(s.matchAll(/\bc:(\w+)/g)).some(([, tag]) => retired.has(tag)) ||
    Array.from(s.matchAll(/\bs:(STATE_\w+)\.region_state:(\w+)/g)).some(
      ([, key, tag]) => gone.has(key + ":" + tag),
    );

  const released = new Set(
    Object.entries(w.vic!.subjects)
      .filter(([tag, link]) => !retired.has(tag) && retired.has(link.overlord))
      .map(([tag]) => tag),
  );

  // A cancelled war also invalidates the other side's deployment orders.
  const standDown = new Set<string>();
  for (const [path, src] of Object.entries(files)) {
    if (!path.includes("/diplomatic_plays/")) continue;
    for (const root of blocks(src))
      for (const actor of root.children) {
        const play = actor.children.find(
          (child) => child.key === "create_diplomatic_play",
        );
        if (!play) continue;
        const war = body(src, play);
        if (!missing(actor.key) && !missing(war)) continue;
        standDown.add(actor.key);
        for (const [, tag] of war.matchAll(/\b(?:c|region_state):(\w+)/g))
          standDown.add("c:" + tag);
      }
  }

  function rewriteHistory(path: string, text: string) {
    const deployments = path.includes("/military_deployments/");
    if (
      !missing(text) &&
      !(deployments && standDown.size) &&
      !(
        released.size &&
        /add_liberty_desire|law_extraction_economy|law_caesaropapism|colonial_governor_term/.test(
          text,
        )
      )
    )
      return text;
    function rewrite(b: Block): string {
      if (deployments && standDown.has(b.key)) return "";
      // Country setups guarded by ?= stay dormant. Keeping the declarations
      // lets the engine resolve event and achievement variables on load.
      if (
        missing(b.key) &&
        !(
          b.key.startsWith("c:") &&
          /\/(countries|global|characters)\//.test(path) &&
          text.slice(b.start, b.begin).includes("?=")
        )
      )
        return "";
      if (actions.has(b.key) && missing(body(text, b))) return "";
      if (
        b.children.some(
          (child) =>
            child.key === "create_diplomatic_play" &&
            missing(body(text, child)),
        )
      )
        return "";

      let out = "",
        offset = b.start;
      for (const child of b.children) {
        out += text.slice(offset, child.start) + rewrite(child);
        offset = child.end;
      }
      out += text.slice(offset, b.end);
      if (!released.has(b.key.slice(2)) || !b.key.startsWith("c:")) return out;
      if (path.includes("/characters/")) {
        const governor = b.children.find(
          (c) =>
            c.key === "create_character" &&
            body(text, c).includes("colonial_governor_term"),
        );
        if (governor) {
          const original = text.slice(governor.start, governor.end);
          return out.replace(
            original,
            original.replace(
              /(\btemplate\s*=\s*\w+)/,
              "$1\n\t\t\tig_leader = no",
            ),
          );
        }
      }
      if (path.includes("/countries/"))
        return out
          .replace(/\blaw_extraction_economy\b/g, "law_traditionalism")
          .replace(/\blaw_caesaropapism\b/g, "law_state_religion");
      if (
        path.includes("/diplomacy/") &&
        !b.children.length &&
        /\badd_liberty_desire\s*=/.test(out)
      )
        return "";
      return out;
    }
    const result = rewrite({
      key: "",
      start: 0,
      begin: 0,
      end: text.length,
      children: blocks(text),
    });
    return result.replace(
      /^([ \t]*)(?:add_owned_country|add_claim|member|resolve_play_for)\s*=\s*"?c:(\w+)"?/gm,
      (line, _space, tag) => (retired.has(tag) ? "" : line),
    );
  }
  return { rewriteHistory, released };
}
