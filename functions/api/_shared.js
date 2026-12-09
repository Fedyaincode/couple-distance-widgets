// Общие утилиты для Cloudflare Pages Functions (/functions/api/*)
// Файлы с префиксом "_" игнорируются роутером Cloudflare Pages.

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Pair-Code, Authorization",
};

export function corsPreflight() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/** Приводит идентификатор профиля к "partner1" или "partner2". */
export function normalizeUser(raw) {
  const v = String(raw ?? "").trim().toLowerCase();
  if (v === "partner1" || v === "a" || v === "1") return "partner1";
  if (v === "partner2" || v === "b" || v === "2") return "partner2";
  return null;
}

/** Сравнение секретного кода пары за константное время через SHA-256. */
async function codesEqual(a, b) {
  const enc = new TextEncoder();
  const norm = (s) => String(s ?? "").trim().toUpperCase();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(norm(a))),
    crypto.subtle.digest("SHA-256", enc.encode(norm(b))),
  ]);
  const ua = new Uint8Array(ha);
  const ub = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ua.length; i++) diff |= ua[i] ^ ub[i];
  return diff === 0;
}

export function extractPairCode(request) {
  const headerCode = request.headers.get("X-Pair-Code");
  if (headerCode) return headerCode;

  const auth = request.headers.get("Authorization");
  if (auth && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "");

  const url = new URL(request.url);
  return url.searchParams.get("code");
}

/** Проверяет наличие COUPLE_KV, PAIR_CODE и валидность переданного кода пары. */
export async function verifyAuth(context) {
  const kv = context.env?.COUPLE_KV;
  if (!kv) {
    return {
      ok: false,
      response: json({ error: "KV binding COUPLE_KV не привязан в настройках Cloudflare Pages" }, 500),
    };
  }
  const expected = String(context.env?.PAIR_CODE ?? "").trim();
  if (!expected) {
    return {
      ok: false,
      response: json({ error: "Переменная окружения PAIR_CODE не задана в Cloudflare Pages" }, 500),
    };
  }
  const provided = extractPairCode(context.request);
  if (!provided || !(await codesEqual(provided, expected))) {
    return {
      ok: false,
      response: json({ error: "Неверный код пары" }, 401),
    };
  }
  return { ok: true, kv };
}

function defaultProfile() {
  return {
    emoji: "💗",
    status_text: "",
    status_updated_at: null,
    has_photo: false,
    photo_updated_at: null,
    lat: null,
    lon: null,
    tz: null,
    location_updated_at: null,
  };
}

export function defaultState() {
  return {
    couple: {
      name_partner1: "Фарзин",
      name_partner2: "Анохид",
      start_date: "2025-05-15",
      meet_at: "2027-01-15T12:00:00+06:00",
      updated_at: null,
    },
    profiles: {
      partner1: defaultProfile(),
      partner2: defaultProfile(),
    },
  };
}

export async function readState(kv) {
  const base = defaultState();
  let stored = null;
  try {
    stored = await kv.get("state", "json");
  } catch {
    stored = null;
  }
  if (!stored || typeof stored !== "object") return base;
  return {
    couple: {
      ...base.couple,
      ...(stored.couple || {}),
    },
    profiles: {
      partner1: { ...defaultProfile(), ...(stored.profiles?.partner1 || {}) },
      partner2: { ...defaultProfile(), ...(stored.profiles?.partner2 || {}) },
    },
  };
}

export async function writeState(kv, state) {
  await kv.put("state", JSON.stringify(state));
}

export function withServerTime(state) {
  return {
    couple: state.couple,
    profiles: state.profiles,
    server_time: new Date().toISOString(),
  };
}
