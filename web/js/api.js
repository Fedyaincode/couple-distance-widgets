// Слой данных: Cloudflare Pages Functions (/api/state, /api/update, /api/photo/[user])
// и локальный демо-режим без бэкенда.

export const DEMO_CODE = "DEMO";

export function createApi({ demo = false } = {}) {
  return demo ? createDemoApi() : createCloudflareApi();
}

// ---------------------------------------------------------------------
// Cloudflare Pages Functions + Workers KV
// ---------------------------------------------------------------------
function createCloudflareApi() {
  async function requestJson(url, options) {
    const res = await fetch(url, options);
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (res.status === 401) return { unauthorized: true, body };
    if (!res.ok) throw new Error(humanError(body, res.status));
    return { unauthorized: false, body };
  }

  return {
    demo: false,

    async getState(code) {
      const { unauthorized, body } = await requestJson("/api/state", {
        method: "GET",
        headers: { "X-Pair-Code": code, Accept: "application/json" },
      });
      if (unauthorized) return null;
      return body;
    },

    async updateProfile(code, user, patch) {
      const { unauthorized, body } = await requestJson("/api/update", {
        method: "POST",
        headers: {
          "X-Pair-Code": code,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ user, ...patch }),
      });
      if (unauthorized) throw new Error("Неверный код пары");
      return body;
    },

    async updateSettings(code, settings) {
      const { unauthorized, body } = await requestJson("/api/update", {
        method: "POST",
        headers: {
          "X-Pair-Code": code,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ settings }),
      });
      if (unauthorized) throw new Error("Неверный код пары");
      return body;
    },

    async uploadPhoto(code, user, blob) {
      const form = new FormData();
      form.append("user", user);
      form.append("photo", blob, `${user}.jpg`);
      const { unauthorized, body } = await requestJson("/api/update", {
        method: "POST",
        headers: { "X-Pair-Code": code, Accept: "application/json" },
        body: form,
      });
      if (unauthorized) throw new Error("Неверный код пары");
      return body;
    },

    photoUrl(code, user, profile) {
      if (!profile || !profile.has_photo) return null;
      const v = encodeURIComponent(profile.photo_updated_at || "1");
      return `/api/photo/${encodeURIComponent(user)}?code=${encodeURIComponent(code)}&v=${v}`;
    },
  };
}

function humanError(body, status) {
  const msg = body && (body.error || body.message);
  if (status === 404) {
    return (
      msg ||
      "Эндпоинт /api не найден (404). Запустите проект через npx wrangler pages dev, python tools/dev_server.py или откройте демо-режим."
    );
  }
  if (status === 413) return msg || "Фото слишком большое (максимум 3 МБ)";
  return msg || `Ошибка сервера (${status})`;
}

// ---------------------------------------------------------------------
// Демо-режим (без сервера, данные хранятся в localStorage устройства)
// ---------------------------------------------------------------------
const DEMO_KEY = "cdw-demo-db-v2";

const SAMPLE_PHOTO =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3b0a1a"/><stop offset=".55" stop-color="#b3264a"/><stop offset="1" stop-color="#f59e8b"/>
    </linearGradient>
    <radialGradient id="sun" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#ffe4d6"/><stop offset="1" stop-color="#ff8a7a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="800" height="800" fill="url(#sky)"/>
  <circle cx="400" cy="470" r="230" fill="url(#sun)"/>
  <circle cx="400" cy="470" r="95" fill="#ffd9c9"/>
  <path d="M0 560 L150 420 L260 520 L390 360 L520 510 L640 410 L800 540 L800 800 L0 800Z" fill="#2a0d17"/>
  <path d="M0 640 L180 540 L330 620 L470 520 L620 610 L800 560 L800 800 L0 800Z" fill="#14090c"/>
  <path d="M400 250 C370 205 300 215 300 270 C300 320 360 350 400 385 C440 350 500 320 500 270 C500 215 430 205 400 250Z" fill="#e11d48" opacity=".9"/>
</svg>`);

function seedDemo() {
  const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
  return {
    couple: {
      name_partner1: "Фарзин",
      name_partner2: "Анохид",
      start_date: "2025-05-15",
      meet_at: "2027-01-15T12:00:00+06:00",
      updated_at: ago(0),
    },
    profiles: {
      partner1: {
        emoji: "🧑‍💻",
        status_text: "Пишу для нас виджет",
        status_updated_at: ago(12),
        has_photo: false,
        photo_updated_at: null,
        lat: 42.8746,
        lon: 74.5698,
        tz: "Asia/Bishkek",
        location_updated_at: ago(40),
      },
      partner2: {
        emoji: "🥰",
        status_text: "Скучаю по тебе",
        status_updated_at: ago(7),
        has_photo: true,
        photo_updated_at: ago(90),
        lat: 55.7558,
        lon: 37.6173,
        tz: "Europe/Moscow",
        location_updated_at: ago(25),
      },
    },
    photos: {
      partner2: SAMPLE_PHOTO,
    },
  };
}

function createDemoApi() {
  const load = () => {
    try {
      const raw = localStorage.getItem(DEMO_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    const db = seedDemo();
    save(db);
    return db;
  };
  const save = (db) => {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(db));
    } catch (e) {
      console.warn("demo: localStorage переполнен", e);
    }
  };
  const view = (db) => ({
    couple: { ...db.couple },
    profiles: JSON.parse(JSON.stringify(db.profiles)),
    server_time: new Date().toISOString(),
  });
  const check = (code) => {
    if (String(code || "").trim().toUpperCase() !== DEMO_CODE) throw new Error("Неверный код пары");
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  return {
    demo: true,

    async getState(code) {
      await wait(120);
      if (String(code || "").trim().toUpperCase() !== DEMO_CODE) return null;
      return view(load());
    },

    async updateProfile(code, user, patch) {
      check(code);
      await wait(180);
      const db = load();
      const p = db.profiles[user];
      const now = new Date().toISOString();
      if ("emoji" in patch || "status" in patch) {
        if (patch.emoji) p.emoji = patch.emoji;
        if (typeof patch.status === "string") p.status_text = patch.status.slice(0, 40);
        p.status_updated_at = now;
      }
      if ("lat" in patch) {
        p.lat = patch.lat;
        p.lon = patch.lon;
        p.tz = patch.tz || p.tz;
        p.location_updated_at = now;
      }
      save(db);
      return view(db);
    },

    async updateSettings(code, s) {
      check(code);
      await wait(150);
      const db = load();
      Object.assign(db.couple, {
        name_partner1: s.name_partner1 || db.couple.name_partner1,
        name_partner2: s.name_partner2 || db.couple.name_partner2,
        start_date: s.start_date || db.couple.start_date,
        meet_at: s.meet_at || db.couple.meet_at,
        updated_at: new Date().toISOString(),
      });
      save(db);
      return view(db);
    },

    async uploadPhoto(code, user, blob) {
      check(code);
      const dataUrl = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = reject;
        fr.readAsDataURL(blob);
      });
      const db = load();
      db.photos[user] = dataUrl;
      db.profiles[user].has_photo = true;
      db.profiles[user].photo_updated_at = new Date().toISOString();
      save(db);
      return view(db);
    },

    photoUrl(_code, user, profile) {
      if (!profile || !profile.has_photo) return null;
      return load().photos?.[user] || null;
    },

    reset() {
      localStorage.removeItem(DEMO_KEY);
    },
  };
}
