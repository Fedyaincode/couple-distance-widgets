// Погода через бесплатный Open-Meteo (без API-ключа).

const CACHE_KEY = "cdw-weather-v1";
const TTL_MS = 10 * 60 * 1000;

const CODES = {
  0: ["☀️", "Ясно"],
  1: ["🌤️", "Малооблачно"],
  2: ["⛅", "Переменная облачность"],
  3: ["☁️", "Пасмурно"],
  45: ["🌫️", "Туман"],
  48: ["🌫️", "Изморозь"],
  51: ["🌦️", "Слабая морось"],
  53: ["🌦️", "Морось"],
  55: ["🌧️", "Сильная морось"],
  56: ["🌧️", "Ледяная морось"],
  57: ["🌧️", "Ледяная морось"],
  61: ["🌦️", "Небольшой дождь"],
  63: ["🌧️", "Дождь"],
  65: ["🌧️", "Сильный дождь"],
  66: ["🌧️", "Ледяной дождь"],
  67: ["🌧️", "Ледяной дождь"],
  71: ["🌨️", "Небольшой снег"],
  73: ["🌨️", "Снег"],
  75: ["❄️", "Сильный снег"],
  77: ["🌨️", "Снежная крупа"],
  80: ["🌦️", "Ливень"],
  81: ["🌧️", "Ливень"],
  82: ["⛈️", "Сильный ливень"],
  85: ["🌨️", "Снегопад"],
  86: ["❄️", "Сильный снегопад"],
  95: ["⛈️", "Гроза"],
  96: ["⛈️", "Гроза с градом"],
  99: ["⛈️", "Гроза с градом"],
};

export function describeWeather(w) {
  if (!w) return { icon: "🌡️", text: "нет данных", temp: "—" };
  let [icon, text] = CODES[w.code] || ["🌡️", "—"];
  if (!w.isDay && (w.code === 0 || w.code === 1)) icon = "🌙";
  const t = Math.round(w.temp);
  return { icon, text, temp: `${t > 0 ? "+" : ""}${t}°` };
}

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY)) || {};
  } catch {
    return {};
  }
}

export function cachedWeather(lat, lon) {
  if (lat == null || lon == null) return null;
  return readCache()[key(lat, lon)] || null;
}

const key = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

export async function getWeather(lat, lon, { force = false } = {}) {
  if (lat == null || lon == null) return null;
  const cache = readCache();
  const k = key(lat, lon);
  const hit = cache[k];
  if (!force && hit && Date.now() - hit.fetchedAt < TTL_MS) return hit;

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,weather_code,is_day,apparent_temperature&timezone=auto`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const j = await res.json();
  const w = {
    temp: j.current.temperature_2m,
    feels: j.current.apparent_temperature,
    code: j.current.weather_code,
    isDay: j.current.is_day === 1,
    tz: j.timezone,
    offsetSec: j.utc_offset_seconds,
    fetchedAt: Date.now(),
  };
  cache[k] = w;
  // не копим старые точки
  const entries = Object.entries(cache).sort((a, b) => b[1].fetchedAt - a[1].fetchedAt).slice(0, 6);
  localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  return w;
}
