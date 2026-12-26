import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Languages } from "lucide-react";
import { locale, locales, setLocale, tr } from "./index";

export function LanguagePicker() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  async function choose(value: string) {
    setSaving(true);
    setError(false);
    try {
      await invoke("set_language", { value });
      setLocale(value);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="language">
      <label title={tr("界面语言")}>
        <Languages aria-hidden />
        <select
          aria-label={tr("界面语言")}
          value={locale()}
          disabled={saving}
          onChange={(e) => void choose(e.target.value)}
        >
          {Object.entries(locales).map(([id, name]) => (
            <option lang={id} key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <small role="alert">{tr("无法保存语言设置，请检查写入权限。")}</small>
      )}
    </div>
  );
}
