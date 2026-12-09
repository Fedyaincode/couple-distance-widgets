// Время, часовые пояса и счётчики дат.

export function plural(n, [one, few, many]) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

const pad = (n) => String(n).padStart(2, "0");

function validTz(tz) {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Смещение часового пояса от UTC в минутах (с учётом летнего времени). */
export function tzOffsetMinutes(tz, date = new Date()) {
  if (!validTz(tz)) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/**
 * Местное время в зоне tz. Если tz неизвестен — используем смещение из Open-Meteo.
 * @returns {{time:string, seconds:string, date:string, offsetMin:number|null}}
 */
export function clockFor(tz, fallbackOffsetSec, now = new Date()) {
  let offsetMin = tzOffsetMinutes(tz, now);
  if (offsetMin == null && typeof fallbackOffsetSec === "number") offsetMin = Math.round(fallbackOffsetSec / 60);
  if (offsetMin == null) return { time: "--:--", seconds: "", date: "", offsetMin: null };
  const d = new Date(now.getTime() + offsetMin * 60000);
  const date = new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
    .format(d)
    .replace(".", "");
  return { time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`, seconds: pad(d.getUTCSeconds()), date, offsetMin };
}

export function offsetDiffLabel(partnerMin, myMin) {
  if (partnerMin == null || myMin == null) return "";
  const diff = (partnerMin - myMin) / 60;
  if (diff === 0) return "одно время";
  const v = Math.abs(diff);
  const s = Number.isInteger(v) ? String(v) : v.toFixed(1).replace(".", ",");
  return `${diff > 0 ? "+" : "−"}${s} ч`;
}

export function tzCity(tz) {
  if (!tz) return "";
  const city = tz.split("/").pop().replace(/_/g, " ");
  const RU = {
    Bishkek: "Бишкек", Almaty: "Алматы", Dushanbe: "Душанбе", Tashkent: "Ташкент", Moscow: "Москва",
    Istanbul: "Стамбул", Berlin: "Берлин", London: "Лондон", Paris: "Париж", Dubai: "Дубай",
    Seoul: "Сеул", Tokyo: "Токио", "New York": "Нью-Йорк", Kiev: "Киев", Kyiv: "Киев", Minsk: "Минск",
    Warsaw: "Варшава", Prague: "Прага", Vienna: "Вена", Rome: "Рим", Madrid: "Мадрид", Astana: "Астана",
    Samarkand: "Самарканд", Tbilisi: "Тбилиси", Yerevan: "Ереван", Baku: "Баку", Kabul: "Кабул",
    Novosibirsk: "Новосибирск", Yekaterinburg: "Екатеринбург", Shanghai: "Шанхай",
  };
  return RU[city] || city;
}

/** Количество полных дней с даты начала (по календарю устройства). */
export function daysSince(dateStr, now = new Date()) {
  if (!dateStr) return null;
  const [y, m, d] = String(dateStr).slice(0, 10).split("-").map(Number);
  const start = Date.UTC(y, m - 1, d);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.floor((today - start) / 86400000));
}

export function countdownTo(iso, now = new Date()) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now.getTime();
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) return { past: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  const s = Math.floor(ms / 1000);
  return {
    past: false,
    days: Math.floor(s / 86400),
    hours: Math.floor((s % 86400) / 3600),
    minutes: Math.floor((s % 3600) / 60),
    seconds: s % 60,
  };
}

export function hms(cd) {
  return `${pad(cd.hours)}:${pad(cd.minutes)}:${pad(cd.seconds)}`;
}

export function relTime(iso, now = Date.now()) {
  if (!iso) return "ещё не обновлялось";
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 45) return "только что";
  if (s < 3600) {
    const m = Math.max(1, Math.round(s / 60));
    return `${m} мин назад`;
  }
  if (s < 86400) {
    const h = Math.floor(s / 3600);
    return `${h} ${plural(h, ["час", "часа", "часов"])} назад`;
  }
  const d = Math.floor(s / 86400);
  return `${d} ${plural(d, ["день", "дня", "дней"])} назад`;
}

export function formatDateRu(iso, withTime = false) {
  if (!iso) return "";
  const d = new Date(iso.length <= 10 ? iso + "T00:00:00" : iso);
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(d);
}

/** ISO (timestamptz) → значение для <input type="datetime-local"> в местном времени */
export function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Значение datetime-local (местное время устройства) → ISO c учётом пояса */
export function fromLocalInput(value) {
  if (!value) return null;
  return new Date(value).toISOString();
}
