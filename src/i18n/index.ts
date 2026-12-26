import messages from "./messages.json";

export const locales = {
  "zh-CN": "简体中文",
  "en-US": "English (US)",
  "zh-TW": "繁體中文（台灣）",
} as const;
export type Locale = keyof typeof locales;
const translations: Record<string, string[]> = messages;
let current: Locale = "zh-CN";
const listeners = new Set<() => void>();

export const locale = () => current;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function setLocale(value?: string) {
  current =
    value && Object.hasOwn(locales, value) ? (value as Locale) : "zh-CN";
  if (typeof document !== "undefined") document.documentElement.lang = current;
  listeners.forEach((listener) => listener());
}

// Translate UI keys only. Insert names and paths after lookup.
export function tr(key: string, ...values: (number | string)[]): string {
  const pair = translations[key];
  const text =
    current === "zh-CN" || !Array.isArray(pair)
      ? key
      : pair[current === "en-US" ? 0 : 1];
  return values.length
    ? text.replace(/\{(\d+)\}/g, (_, i) => String(values[+i]))
    : text;
}

export function dateName([year, month, day]: number[]) {
  return tr("{0} 年 {1} 月 {2} 日", year, month, day);
}
