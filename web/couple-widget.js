// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: red; icon-glyph: heart;

/* =====================================================================
 *  Couple Distance Widgets — iOS виджет для Scriptable (Cloudflare Pages + KV)
 *  Размеры: medium и large (small — компактный запасной вариант).
 *
 *  Параметр виджета (долгое нажатие → «Изменить виджет» → Parameter):
 *    partner1 | partner2  — переопределить, кто владелец этого iPhone
 *                           (виджет показывает второго партнёра).
 * ===================================================================== */

const CONFIG = {
  API_BASE_URL: "https://YOUR-PROJECT.pages.dev",
  PAIR_CODE: "YOUR-PAIR-CODE",
  ME: "partner1",          // "partner1" или "partner2" — кто вы. Виджет показывает партнёра.
  PREVIEW_SIZE: "medium",  // размер превью при запуске в приложении: small | medium | large
  REFRESH_MINUTES: 15,
};

// ---------------------------------------------------------------------
// Палитра
// ---------------------------------------------------------------------
const C = {
  bgTop: new Color("#1F0D12"),
  bgBottom: new Color("#14090C"),
  card: new Color("#2A1118"),
  border: new Color("#4A1D29"),
  text: new Color("#FDF2F4"),
  muted: new Color("#C99DA7"),
  accent: new Color("#E11D48"),
  accentSoft: new Color("#E11D48", 0.16),
};

// ---------------------------------------------------------------------
// Кэш (FileManager.local)
// ---------------------------------------------------------------------
const fm = FileManager.local();
const CACHE_DIR = fm.joinPath(fm.documentsDirectory(), "couple-distance-widget");
if (!fm.fileExists(CACHE_DIR)) fm.createDirectory(CACHE_DIR, true);
const DATA_FILE = fm.joinPath(CACHE_DIR, "data.json");
const PHOTO_FILE = fm.joinPath(CACHE_DIR, "partner-photo.jpg");

function readCache() {
  try {
    if (fm.fileExists(DATA_FILE)) return JSON.parse(fm.readString(DATA_FILE));
  } catch (e) {
    console.warn("Кэш повреждён: " + e);
  }
  return null;
}

function writeCache(obj) {
  try {
    fm.writeString(DATA_FILE, JSON.stringify(obj));
  } catch (e) {
    console.warn("Не удалось записать кэш: " + e);
  }
}

function normalizeRole(raw) {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "partner2" || v === "b" || v === "2") return "partner2";
  if (v === "partner1" || v === "a" || v === "1") return "partner1";
  return null;
}

// ---------------------------------------------------------------------
// Сеть (Cloudflare Pages Functions + Open-Meteo)
// ---------------------------------------------------------------------
const BASE = CONFIG.API_BASE_URL.replace(/\/+$/, "");

async function fetchState() {
  const url = BASE + "/api/state";
  const req = new Request(url);
  req.method = "GET";
  req.timeoutInterval = 12;
  req.headers = {
    "X-Pair-Code": CONFIG.PAIR_CODE,
    Accept: "application/json",
  };
  const json = await req.loadJSON();
  const status = req.response ? req.response.statusCode : 0;
  if (status >= 400) {
    throw new Error("API " + status + ": " + ((json && json.error) || "ошибка доступа"));
  }
  if (!json || !json.couple) throw new Error("Некорректный ответ /api/state");
  return json;
}

async function fetchWeather(lat, lon) {
  const url =
    "https://api.open-meteo.com/v1/forecast?latitude=" + lat +
    "&longitude=" + lon +
    "&current=temperature_2m,weather_code,is_day&timezone=auto";
  const req = new Request(url);
  req.timeoutInterval = 10;
  const j = await req.loadJSON();
  if (!j || !j.current) throw new Error("Нет данных погоды");
  return {
    temp: j.current.temperature_2m,
    code: j.current.weather_code,
    isDay: j.current.is_day === 1,
    tz: j.timezone,
    offsetSec: j.utc_offset_seconds,
    fetchedAt: Date.now(),
  };
}

async function getPartnerPhoto(partnerKey, profile, cachedStamp) {
  if (!profile || !profile.has_photo) return null;
  const stamp = partnerKey + ":" + (profile.photo_updated_at || "1");
  if (stamp === cachedStamp && fm.fileExists(PHOTO_FILE)) {
    return fm.readImage(PHOTO_FILE);
  }
  const url =
    BASE +
    "/api/photo/" +
    encodeURIComponent(partnerKey) +
    "?v=" +
    encodeURIComponent(profile.photo_updated_at || "1");
  const req = new Request(url);
  req.timeoutInterval = 15;
  req.headers = { "X-Pair-Code": CONFIG.PAIR_CODE };
  const img = await req.loadImage();
  fm.writeImage(PHOTO_FILE, img);
  return img;
}

// ---------------------------------------------------------------------
// Утилиты
// ---------------------------------------------------------------------
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function groupThousands(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\u2009");
}

function formatKm(km) {
  if (km == null || isNaN(km)) return "— км";
  if (km < 1) return Math.round(km * 1000) + " м";
  if (km < 10) return km.toFixed(1).replace(".", ",") + " км";
  return groupThousands(Math.round(km)) + " км";
}

function plural(n, forms) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function tzOffsetSecFromName(tz) {
  try {
    const now = new Date();
    const local = new Date(now.toLocaleString("en-US", { timeZone: tz }));
    const utc = new Date(now.toLocaleString("en-US", { timeZone: "UTC" }));
    return Math.round((local - utc) / 1000);
  } catch (e) {
    return null;
  }
}

function partnerTime(profile, weather) {
  let off = null;
  if (profile && profile.tz) off = tzOffsetSecFromName(profile.tz);
  if (off == null && weather && typeof weather.offsetSec === "number") off = weather.offsetSec;
  if (off == null) return { text: "--:--", off: null };
  const d = new Date(Date.now() + off * 1000);
  return { text: pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()), off };
}

function diffLabel(partnerOffSec) {
  if (partnerOffSec == null) return "";
  const mine = -new Date().getTimezoneOffset() * 60;
  const diffH = (partnerOffSec - mine) / 3600;
  if (diffH === 0) return "как у тебя";
  const sign = diffH > 0 ? "+" : "−";
  const v = Math.abs(diffH);
  return sign + (Number.isInteger(v) ? v : v.toFixed(1).replace(".", ",")) + " ч";
}

const WEATHER = {
  0: ["☀️", "Ясно"], 1: ["🌤️", "Малооблачно"], 2: ["⛅", "Облачно"], 3: ["☁️", "Пасмурно"],
  45: ["🌫️", "Туман"], 48: ["🌫️", "Изморозь"],
  51: ["🌦️", "Морось"], 53: ["🌦️", "Морось"], 55: ["🌧️", "Морось"],
  56: ["🌧️", "Лед. морось"], 57: ["🌧️", "Лед. морось"],
  61: ["🌦️", "Дождик"], 63: ["🌧️", "Дождь"], 65: ["🌧️", "Ливень"],
  66: ["🌧️", "Лед. дождь"], 67: ["🌧️", "Лед. дождь"],
  71: ["🌨️", "Снежок"], 73: ["🌨️", "Снег"], 75: ["❄️", "Снегопад"], 77: ["🌨️", "Крупа"],
  80: ["🌦️", "Ливень"], 81: ["🌧️", "Ливень"], 82: ["⛈️", "Ливень"],
  85: ["🌨️", "Снегопад"], 86: ["❄️", "Снегопад"],
  95: ["⛈️", "Гроза"], 96: ["⛈️", "Гроза"], 99: ["⛈️", "Гроза"],
};

function weatherLabel(w) {
  if (!w) return { icon: "🌡️", text: "нет погоды", temp: "—" };
  let [icon, text] = WEATHER[w.code] || ["🌡️", "—"];
  if (!w.isDay && (w.code === 0 || w.code === 1)) icon = "🌙";
  const t = Math.round(w.temp);
  return { icon, text, temp: (t > 0 ? "+" : "") + t + "°" };
}

function daysTogether(startDate) {
  if (!startDate) return null;
  const [y, m, d] = String(startDate).slice(0, 10).split("-").map(Number);
  const now = new Date();
  const a = Date.UTC(y, m - 1, d);
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.floor((b - a) / 86400000));
}

function countdown(meetAt) {
  if (!meetAt) return null;
  const ms = new Date(meetAt).getTime() - Date.now();
  if (isNaN(ms)) return null;
  if (ms <= 0) return { past: true };
  const totalH = Math.floor(ms / 3600000);
  return { past: false, days: Math.floor(totalH / 24), hours: totalH % 24, minutes: Math.floor(ms / 60000) % 60 };
}

function countdownText(cd) {
  if (!cd) return "—";
  if (cd.past) return "уже вместе 💞";
  if (cd.days > 0) return cd.days + " д " + cd.hours + " ч";
  return cd.hours + " ч " + cd.minutes + " мин";
}

function relTime(iso) {
  if (!iso) return "давно";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "только что";
  if (s < 3600) return Math.floor(s / 60) + " мин назад";
  if (s < 86400) return Math.floor(s / 3600) + " ч назад";
  const d = Math.floor(s / 86400);
  return d + " " + plural(d, ["день", "дня", "дней"]) + " назад";
}

// Обрезка фото «по заполнению» в нужное соотношение сторон.
function coverCrop(img, w, h, dim = 0) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = false;
  const iw = img.size.width;
  const ih = img.size.height;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImageInRect(img, new Rect((w - dw) / 2, (h - dh) / 2, dw, dh));
  if (dim > 0) {
    ctx.setFillColor(new Color("#14090C", dim));
    ctx.fillRect(new Rect(0, 0, w, h));
  }
  return ctx.getImage();
}

// ---------------------------------------------------------------------
// Строительные блоки UI
// ---------------------------------------------------------------------
function setBackground(w) {
  const g = new LinearGradient();
  g.colors = [C.bgTop, C.bgBottom, new Color("#2A0E16")];
  g.locations = [0, 0.65, 1];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(1, 1);
  w.backgroundGradient = g;
}

function card(parent, padV = 7, padH = 9, radius = 12) {
  const s = parent.addStack();
  s.backgroundColor = C.card;
  s.borderColor = C.border;
  s.borderWidth = 1;
  s.cornerRadius = radius;
  s.setPadding(padV, padH, padV, padH);
  return s;
}

function txt(parent, value, size, color = C.text, weight = "regular", lines = 1) {
  const t = parent.addText(String(value));
  if (weight === "bold") t.font = Font.boldSystemFont(size);
  else if (weight === "semibold") t.font = Font.semiboldSystemFont(size);
  else if (weight === "rounded") t.font = Font.boldRoundedSystemFont(size);
  else if (weight === "medium") t.font = Font.mediumSystemFont(size);
  else t.font = Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = lines;
  t.minimumScaleFactor = 0.7;
  return t;
}

function badge(parent, icon, label, value) {
  const b = parent.addStack();
  b.backgroundColor = C.accentSoft;
  b.borderColor = new Color("#E11D48", 0.45);
  b.borderWidth = 1;
  b.cornerRadius = 9;
  b.setPadding(4, 7, 4, 7);
  b.centerAlignContent();
  txt(b, icon, 10, C.text);
  b.addSpacer(4);
  if (label) {
    txt(b, label, 10, C.muted, "medium");
    b.addSpacer(4);
  }
  txt(b, value, 10.5, C.text, "bold");
  return b;
}

function photoBlock(parent, img, w, h, radius, fallbackEmoji) {
  if (img) {
    const wi = parent.addImage(coverCrop(img, w * 2, h * 2));
    wi.imageSize = new Size(w, h);
    wi.cornerRadius = radius;
    return wi;
  }
  const s = parent.addStack();
  s.size = new Size(w, h);
  s.cornerRadius = radius;
  s.borderColor = C.border;
  s.borderWidth = 1;
  const g = new LinearGradient();
  g.colors = [new Color("#4A1D29"), new Color("#2A1118")];
  g.locations = [0, 1];
  s.backgroundGradient = g;
  s.layoutVertically();
  s.addSpacer();
  const r = s.addStack();
  r.addSpacer();
  txt(r, fallbackEmoji || "💗", Math.min(w, h) * 0.32);
  r.addSpacer();
  s.addSpacer();
  return s;
}

// ---------------------------------------------------------------------
// Модель для отрисовки
// ---------------------------------------------------------------------
function buildModel(payload, me, weather, offline) {
  const partner = me === "partner1" ? "partner2" : "partner1";
  const c = payload.couple;
  const pp = (payload.profiles && payload.profiles[partner]) || {};
  const mp = (payload.profiles && payload.profiles[me]) || {};
  let km = null;
  if (pp.lat != null && mp.lat != null) km = haversineKm(mp.lat, mp.lon, pp.lat, pp.lon);
  const time = partnerTime(pp, weather);
  return {
    partnerName: partner === "partner1" ? c.name_partner1 : c.name_partner2,
    myName: me === "partner1" ? c.name_partner1 : c.name_partner2,
    emoji: pp.emoji || "💗",
    status: pp.status_text || "без статуса",
    statusAgo: relTime(pp.status_updated_at),
    km,
    kmText: formatKm(km),
    time: time.text,
    timeDiff: diffLabel(time.off),
    weather: weatherLabel(weather),
    days: daysTogether(c.start_date),
    countdown: countdown(c.meet_at),
    offline,
  };
}

// ---------------------------------------------------------------------
// Вёрстка: MEDIUM
// ---------------------------------------------------------------------
function renderMedium(w, m, img) {
  w.setPadding(12, 12, 12, 12);
  const row = w.addStack();
  row.layoutHorizontally();

  photoBlock(row, img, 128, 131, 16, m.emoji);
  row.addSpacer(10);

  const col = row.addStack();
  col.layoutVertically();

  const head = col.addStack();
  head.centerAlignContent();
  txt(head, m.partnerName, 15, C.text, "bold");
  if (m.offline) {
    head.addSpacer(5);
    txt(head, "⚠︎", 11, C.muted);
  }
  head.addSpacer();
  txt(head, m.time, 13, C.text, "rounded");
  col.addSpacer(5);

  const st = card(col, 6, 8, 11);
  st.centerAlignContent();
  txt(st, m.emoji, 18);
  st.addSpacer(6);
  const stc = st.addStack();
  stc.layoutVertically();
  txt(stc, m.status, 11.5, C.text, "semibold", 2);
  txt(stc, m.statusAgo, 9, C.muted);
  st.addSpacer();
  col.addSpacer(5);

  const info = col.addStack();
  info.centerAlignContent();
  const wc = card(info, 4, 7, 9);
  wc.centerAlignContent();
  txt(wc, m.weather.icon + " " + m.weather.temp, 11, C.text, "semibold");
  info.addSpacer(5);
  const dc = card(info, 4, 7, 9);
  dc.centerAlignContent();
  txt(dc, "📍 " + m.kmText, 11, C.text, "semibold");
  info.addSpacer();
  col.addSpacer();

  const badges = col.addStack();
  badge(badges, "❤️", "Вместе", m.days != null ? m.days + " д" : "—");
  badges.addSpacer(4);
  badge(badges, "✈️", "", countdownText(m.countdown));
  badges.addSpacer();
}

// ---------------------------------------------------------------------
// Вёрстка: LARGE
// ---------------------------------------------------------------------
function renderLarge(w, m, img) {
  w.setPadding(14, 14, 14, 14);

  const head = w.addStack();
  head.centerAlignContent();
  txt(head, "💞 ", 15);
  txt(head, m.partnerName, 17, C.text, "bold");
  head.addSpacer();
  txt(head, m.offline ? "⚠︎ офлайн" : "обновлено " + pad(new Date().getHours()) + ":" + pad(new Date().getMinutes()), 10, C.muted);
  w.addSpacer(8);

  photoBlock(w, img, 301, 128, 18, m.emoji);
  w.addSpacer(8);

  const st = card(w, 8, 10, 14);
  st.centerAlignContent();
  txt(st, m.emoji, 26);
  st.addSpacer(8);
  const stc = st.addStack();
  stc.layoutVertically();
  txt(stc, m.status, 14, C.text, "semibold", 2);
  stc.addSpacer(1);
  txt(stc, m.statusAgo, 10, C.muted);
  st.addSpacer();
  w.addSpacer(8);

  const row = w.addStack();
  const tc = card(row, 8, 10, 14);
  tc.layoutVertically();
  txt(tc, "🕒 у " + m.partnerName, 10, C.muted, "medium");
  const tl = tc.addStack();
  tl.bottomAlignContent();
  txt(tl, m.time, 22, C.text, "rounded");
  tl.addSpacer(5);
  txt(tl, m.timeDiff, 10, C.muted);
  tl.addSpacer();
  txt(tc, m.weather.icon + " " + m.weather.temp + "  " + m.weather.text, 11, C.text, "medium");
  row.addSpacer(8);

  const dc = card(row, 8, 10, 14);
  dc.layoutVertically();
  txt(dc, "📍 между нами", 10, C.muted, "medium");
  const dl = dc.addStack();
  txt(dl, m.kmText, 22, C.text, "rounded");
  dl.addSpacer();
  txt(dc, m.km != null && m.km < 1 ? "совсем рядом 🫶" : "и это временно 🤍", 11, C.text, "medium");
  w.addSpacer();

  const b = w.addStack();
  badge(b, "❤️", "Вместе", m.days != null ? m.days + " " + plural(m.days, ["день", "дня", "дней"]) : "—");
  b.addSpacer();
  badge(b, "✈️", "До встречи", countdownText(m.countdown));
}

// ---------------------------------------------------------------------
// Вёрстка: SMALL (запасной вариант)
// ---------------------------------------------------------------------
function renderSmall(w, m, img) {
  w.setPadding(12, 12, 12, 12);
  if (img) w.backgroundImage = coverCrop(img, 340, 340, 0.45);
  const top = w.addStack();
  txt(top, m.emoji, 22);
  top.addSpacer();
  txt(top, m.time, 12, C.text, "rounded");
  w.addSpacer();
  const box = card(w, 6, 8, 12);
  box.layoutVertically();
  txt(box, m.partnerName, 12, C.text, "bold");
  txt(box, m.status, 10, C.muted, "regular", 2);
  w.addSpacer(5);
  const b = w.addStack();
  txt(b, "📍 " + m.kmText, 10, C.text, "semibold");
  b.addSpacer();
  txt(b, "❤️ " + (m.days != null ? m.days : "—"), 10, C.text, "semibold");
}

function renderError(w, message) {
  w.setPadding(14, 14, 14, 14);
  txt(w, "💔 Couple Widget", 14, C.text, "bold");
  w.addSpacer(6);
  txt(w, message, 11, C.muted, "regular", 4);
  w.addSpacer();
  txt(w, "Проверьте CONFIG в начале скрипта", 9, C.muted);
}

// ---------------------------------------------------------------------
// Главный поток
// ---------------------------------------------------------------------
async function main() {
  const paramRole = normalizeRole(args.widgetParameter);
  const me = paramRole || normalizeRole(CONFIG.ME) || "partner1";
  const partner = me === "partner1" ? "partner2" : "partner1";

  const family = config.widgetFamily || CONFIG.PREVIEW_SIZE || "medium";
  const widget = new ListWidget();
  setBackground(widget);
  widget.refreshAfterDate = new Date(Date.now() + CONFIG.REFRESH_MINUTES * 60 * 1000);
  if (BASE && !BASE.includes("YOUR-PROJECT")) widget.url = BASE + "/";

  const cache = readCache() || {};
  let payload = cache.payload || null;
  let weather = cache.weather || null;
  let offline = false;

  try {
    payload = await fetchState();
  } catch (e) {
    console.warn("Сеть/API недоступны: " + e);
    offline = true;
  }

  let img = null;
  if (payload) {
    const pp = (payload.profiles && payload.profiles[partner]) || {};

    // Погода партнёра (обновляем не чаще раза в 10 минут или при смене координат)
    if (!offline && pp.lat != null && pp.lon != null) {
      const sameSpot = weather && weather.lat === pp.lat && weather.lon === pp.lon;
      const fresh = weather && Date.now() - weather.fetchedAt < 10 * 60 * 1000;
      if (!sameSpot || !fresh) {
        try {
          weather = Object.assign(await fetchWeather(pp.lat, pp.lon), { lat: pp.lat, lon: pp.lon });
        } catch (e) {
          console.warn("Погода недоступна: " + e);
        }
      }
    }

    // Фото партнёра из /api/photo/<user> (перекачиваем только при новом photo_updated_at)
    const stamp = pp.has_photo ? partner + ":" + (pp.photo_updated_at || "1") : null;
    try {
      img = offline
        ? (pp.has_photo && fm.fileExists(PHOTO_FILE) ? fm.readImage(PHOTO_FILE) : null)
        : await getPartnerPhoto(partner, pp, cache.photoStamp);
    } catch (e) {
      console.warn("Фото недоступно: " + e);
      img = pp.has_photo && fm.fileExists(PHOTO_FILE) ? fm.readImage(PHOTO_FILE) : null;
    }

    if (!offline) {
      writeCache({
        payload,
        weather,
        photoStamp: img ? stamp : cache.photoStamp,
        savedAt: Date.now(),
      });
    }

    const model = buildModel(payload, me, weather, offline);
    if (family === "large" || family === "extraLarge") renderLarge(widget, model, img);
    else if (family === "small") renderSmall(widget, model, img);
    else renderMedium(widget, model, img);
  } else {
    renderError(widget, "Нет данных и нет кэша. Проверьте интернет, API_BASE_URL и PAIR_CODE.");
  }

  if (config.runsInWidget) {
    Script.setWidget(widget);
  } else if (family === "large") {
    await widget.presentLarge();
  } else if (family === "small") {
    await widget.presentSmall();
  } else {
    await widget.presentMedium();
  }
  Script.complete();
}

await main();
