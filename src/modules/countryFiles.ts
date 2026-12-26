import type { Countries } from "./customCountries";
import { rgb, type World } from "../model";
import { dimensions, pixels, textures } from "./countryMedia";
import { tr } from "../i18n";

type Scripts = Record<string, string>;

// A user-provided name is never translated when switching the editor language.
function names(custom: Countries, victoria: boolean) {
  const files: Scripts = {};
  const root = victoria ? "localization" : "localisation";
  const lines: string[] = [];
  for (const { tag, name, profile: p } of custom.values()) {
    if (p?.leader) {
      lines.push(` EMS_${tag}_leader: "${p.leader}"`);
      if (victoria) lines.push(` EMS_${tag}_surname: ""`);
      else if (p.biography)
        lines.push(
          ` EMS_${tag}_leader_desc: "${p.biography.replaceAll("\n", "\\n")}"`,
        );
    }
    if (!victoria && p?.city) lines.push(` EMS_${tag}_capital: "${p.city}"`);
    const variants = victoria
      ? [""]
      : ["", "_neutrality", "_democratic", "_communism", "_fascism"];
    for (const variant of variants) {
      const key = tag + variant;
      for (const suffix of victoria ? ["", "_ADJ"] : ["", "_DEF", "_ADJ"])
        lines.push(` ${key}${suffix}: "${name}"`);
    }
  }
  for (const lang of ["simp_chinese", "english"])
    files[`${root}/${lang}/ems_countries_l_${lang}.yml`] =
      `\uFEFFl_${lang}:\n${lines.join("\n")}\n`;
  return files;
}

export function heartsCountries(custom: Countries): Scripts {
  if (!custom.size) return {};
  const files = names(custom, false);
  const tags: string[] = [],
    characters: string[] = [];
  for (const { tag, capital, color, profile: p } of custom.values()) {
    const party = p?.ideology ?? "neutrality";
    const ideology = {
      neutrality: "despotism",
      democratic: "conservatism",
      communism: "marxism",
      fascism: "fascism_ideology",
    }[party];
    if (p?.leader)
      characters.push(`    EMS_${tag}_leader = {
        name = EMS_${tag}_leader
        gender = ${p.female ? "female" : "male"}
        ${p.portrait ? `portraits = { civilian = { large = "gfx/leaders/EMS/Portrait_${tag}.dds" } }` : ""}
        country_leader = {
            ideology = ${ideology}
            ${p.biography ? `desc = EMS_${tag}_leader_desc` : ""}
            expire = "1990.1.1.1"
            id = -1
        }
    }`);
    tags.push(`${tag} = "countries/EMS_${tag}.txt"`);
    files[`common/countries/EMS_${tag}.txt`] =
      `graphical_culture = western_european_gfx
graphical_culture_2d = western_european_2d
color = { ${rgb(color).join(" ")} }
`;
    files[`history/countries/${tag} - EMS.txt`] = `capital = ${capital}
set_stability = ${(p?.stability ?? 60) / 100}
set_war_support = ${(p?.support ?? 30) / 100}
${p?.city ? `set_province_name = { id = ${p.capital} name = "EMS_${tag}_capital" }` : ""}
set_politics = {
    ruling_party = ${party}
    elections_allowed = ${party === "democratic" ? "yes" : "no"}
}
set_popularities = { ${party} = 100 }
${p?.leader ? `recruit_character = EMS_${tag}_leader` : ""}
set_technology = {
    infantry_weapons = 1
    basic_train = 1
    tech_support = 1
}
`;
  }
  if (characters.length)
    files["common/characters/EMS_leaders.txt"] =
      "characters = {\n" + characters.join("\n") + "\n}\n";
  // HOI4 treats all tags loaded after zz_dynamic_countries as dynamic.
  files["common/country_tags/01_ems_countries.txt"] = tags.join("\n") + "\n";
  return files;
}

// Uncompressed BGRA TGA images, with the same aspect ratios as the three flag atlases.
export function heartsFlags(custom: Countries) {
  const files = textures(custom, false);
  for (const { tag, color, profile: p } of custom.values()) {
    const image = p?.flag ? pixels("flag", p.flag) : undefined;
    const [r, g, b] = rgb(color);
    const stripe = r + g + b > 510 ? 38 : 245;
    for (const [dir, width, height] of [
      ["", 82, 52],
      ["medium/", 41, 26],
      ["small/", 10, 7],
    ] as const) {
      const data = new Uint8Array(18 + width * height * 4);
      data[2] = 2;
      data.set([width, 0, height, 0, 32, 8], 12);
      for (let i = 0; i < width * height; i++) {
        if (image) {
          const [w, h] = dimensions.flag;
          const x = Math.floor((((i % width) + 0.5) * w) / width);
          const y =
            h - 1 - Math.floor(((Math.floor(i / width) + 0.5) * h) / height);
          const pos = (y * w + x) * 3;
          data.set(
            [image[pos + 2], image[pos + 1], image[pos], 255],
            18 + i * 4,
          );
          continue;
        }
        const accent = Math.abs((i % width) - width * 0.3) < width * 0.07;
        data.set(
          accent ? [stripe, stripe, stripe, 255] : [b, g, r, 255],
          18 + i * 4,
        );
      }
      files[`gfx/flags/${dir}${tag}.tga`] = data;
    }
  }
  return files;
}

// Victoria 3 flag patterns reference named dyes, unlike map colours.
function flagDye(color: string) {
  const palette: Record<string, number[]> = {
    red: [183, 37, 41],
    green: [29, 119, 68],
    blue: [32, 70, 155],
    blue_light: [116, 181, 226],
    black: [25, 25, 25],
    yellow: [255, 211, 50],
    orange: [235, 123, 37],
    purple: [128, 53, 125],
    brown: [122, 79, 50],
  };
  const target = rgb(color);
  const distance = (dye: string) =>
    palette[dye].reduce((sum, v, i) => sum + (v - target[i]) ** 2, 0);
  return Object.keys(palette).sort((a, b) => distance(a) - distance(b))[0];
}

export function victoriaCountries(w: World, custom: Countries): Scripts {
  if (!custom.size) return {};
  const files = names(custom, true);
  const definitions: string[] = [],
    politics: string[] = [],
    population: string[] = [],
    flags: string[] = [],
    characters: string[] = [];
  for (const { tag, color, capital, donor, profile: p } of custom.values()) {
    const key = w.vic!.keys[capital];
    const cultures = w.countries[donor]?.cultures;
    if (!key || !cultures?.length || cultures.some((c) => !/^\w+$/.test(c)))
      throw Error(tr("自创国家的领地设置无效。"));
    definitions.push(`${tag} = {
    color = { ${rgb(color).join(" ")} }
    country_type = ${p?.recognized === false ? "unrecognized" : "recognized"}
    tier = ${p?.tier ?? "grand_principality"}
    cultures = { ${cultures.join(" ")} }
    capital = ${key}
}`);
    politics.push(`    c:${tag} ?= {
        effect_starting_technology_tier_${p?.technology ?? 2}_tech = yes
        effect_starting_politics_reactionary = yes
        activate_law = law_type:law_national_supremacy
        activate_law = law_type:law_freedom_of_conscience
    }`);
    population.push(`    c:${tag} ?= {
        effect_starting_pop_wealth_medium = yes
        effect_starting_pop_literacy_middling = yes
    }`);
    if (p?.leader)
      characters.push(`    c:${tag} ?= {
        create_character = {
            first_name = "EMS_${tag}_leader"
            last_name = "EMS_${tag}_surname"
            female = ${p.female ? "yes" : "no"}
            birth_date = ${p.birthYear ?? 1796}.1.1
            ruler = yes
            culture = cu:${cultures[0]}
            home_region = ${key}
            interest_group = ig_landowners
            ideology = ideology_moderate
        }
    }`);
    if (p?.flag)
      flags.push(`${tag} = {
    pattern = "pattern_solid.tga"
    color1 = "white"
    textured_emblem = {
        texture = "te_ems_${tag}.dds"
        instance = { scale = { 1.0 1.0 } position = { 0.5 0.5 } }
    }
}`);
    else
      flags.push(`${tag} = {
    pattern = "pattern_horizontal_split_01.tga"
    color1 = "${flagDye(color)}"
    color2 = "white"
}`);
  }
  if (characters.length)
    files["common/history/characters/90_ems_countries.txt"] =
      "\uFEFFCHARACTERS = {\n" + characters.join("\n") + "\n}\n";
  files["common/country_definitions/90_ems_countries.txt"] =
    "\uFEFF" + definitions.join("\n") + "\n";
  files["common/history/countries/90_ems_countries.txt"] =
    `\uFEFFCOUNTRIES = {\n${politics.join("\n")}\n}\n`;
  files["common/history/population/90_ems_countries.txt"] =
    `\uFEFFPOPULATION = {\n${population.join("\n")}\n}\n`;
  files["common/coat_of_arms/coat_of_arms/90_ems_countries.txt"] =
    "\uFEFF" + flags.join("\n") + "\n";
  return files;
}
