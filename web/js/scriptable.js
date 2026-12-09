// Генерация готового кода для iOS Scriptable (couple-widget.js) с подставленными настройками.

let templateCache = null;

export async function loadScriptTemplate() {
  if (templateCache) return templateCache;
  const candidates = ["./couple-widget.js", "../ios/couple-widget.js"];
  for (const url of candidates) {
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) continue;
      const text = await res.text();
      if (text.includes("const CONFIG") && text.includes("ListWidget")) {
        templateCache = text;
        return text;
      }
    } catch {
      /* пробуем следующий путь */
    }
  }
  throw new Error("Не найден файл couple-widget.js");
}

/** Подставляет значения в блок CONFIG шаблона: KEY: "..." → KEY: "<value>" */
export function fillTemplate(template, values) {
  let out = template;
  for (const [key, value] of Object.entries(values)) {
    const re = new RegExp(`(\\b${key}:\\s*)"[^"\\n]*"`);
    out = out.replace(re, (_, prefix) => prefix + JSON.stringify(String(value ?? "")));
  }
  return out;
}

export async function buildScriptableCode({ apiBaseUrl, code, me }) {
  const tpl = await loadScriptTemplate();
  return fillTemplate(tpl, {
    API_BASE_URL: String(apiBaseUrl || "").replace(/\/+$/, ""),
    PAIR_CODE: code,
    ME: me,
  });
}
