// Couple Distance Widgets — главный модуль PWA (Cloudflare Pages + Workers KV)
import { createApi, DEMO_CODE } from "./api.js";
import { distanceBetween, formatKm, getPosition, deviceTimeZone } from "./geo.js";
import { getWeather, cachedWeather, describeWeather } from "./weather.js";
import { compressImage } from "./image.js";
import {
  clockFor,
  offsetDiffLabel,
  tzCity,
  daysSince,
  countdownTo,
  hms,
  relTime,
  plural,
  formatDateRu,
  toLocalInput,
  fromLocalInput,
} from "./time.js";
import { esc, $, toast, openSheet, closeSheet, copyText } from "./ui.js";
import { buildScriptableCode } from "./scriptable.js";

const SESSION_KEY = "cdw-session-v2";
const DATA_KEY = "cdw-data-v2";
const POLL_MS = 60_000;
const USERS = ["partner1", "partner2"];

const params = new URLSearchParams(location.search);

const state = {
  session: loadJSON(SESSION_KEY),
  api: null,
  data: null,
  pendingLogin: null, // { code, data, demo } между шагами входа
  weather: { partner1: null, partner2: null },
  offline: false,
  lastSync: null,
  view: params.get("view") === "widget" ? "widget" : "dashboard",
  busy: { status: false, photo: false, geo: false },
  installPrompt: null,
};

const EMOJIS = ["💗", "🥰", "😊", "🤗", "🥺", "😴", "😔", "🤒", "😤", "😎", "🧑‍💻", "📚", "💼", "🏃", "🍽️", "☕", "✈️", "🚗", "🏠", "🎮", "🎧", "🌙", "🛁", "🤍"];
const PRESETS = ["Скучаю по тебе", "Думаю о тебе", "На работе", "Учусь", "В дороге", "Иду спать", "Свободен(на) — звони", "Занят(а), напишу позже"];

// ---------------------------------------------------------------------
// Хранилище
// ---------------------------------------------------------------------
function loadJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
function saveJSON(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

// ---------------------------------------------------------------------
// Производные данные
// ---------------------------------------------------------------------
const meKey = () => (state.session?.who === "partner2" ? "partner2" : "partner1");
const partnerKey = () => (meKey() === "partner1" ? "partner2" : "partner1");
const nameOf = (who, data = state.data) =>
  (who === "partner1" ? data?.couple?.name_partner1 : data?.couple?.name_partner2) ||
  (who === "partner1" ? "Партнёр 1" : "Партнёр 2");
const profileOf = (who) => state.data?.profiles?.[who] || {};
const photoUrl = (who) => state.api?.photoUrl(state.session?.code, who, profileOf(who)) || null;
const initial = (s) => (s || "?").trim().charAt(0).toUpperCase();

function tzFor(who) {
  const saved = profileOf(who).tz || state.weather[who]?.tz;
  if (saved) return saved;
  return who === meKey() ? deviceTimeZone() : null;
}

// ---------------------------------------------------------------------
// Запуск (init() вызывается в конце файла)
// ---------------------------------------------------------------------
function init() {
  registerServiceWorker();
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.installPrompt = e;
    const b = $("#install-banner");
    if (b) b.hidden = false;
  });

  if (state.session?.code && state.session?.who) {
    state.api = createApi({ demo: !!state.session.demo });
    const cached = loadJSON(DATA_KEY);
    if (cached && cached.code === state.session.code) {
      state.data = cached.data;
      state.lastSync = cached.savedAt;
      hydrateWeatherFromCache();
    }
    render();
    refresh().then(handleUrlAction);
  } else {
    render();
  }

  setInterval(tick, 1000);
  setInterval(() => document.visibilityState === "visible" && state.session && refresh({ silent: true }), POLL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.session) refresh({ silent: true });
  });
  window.addEventListener("online", () => state.session && refresh({ silent: true }));

  document.getElementById("app").addEventListener("click", onAppClick);
  document.getElementById("photo-input").addEventListener("change", onPhotoChosen);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const secure = location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(location.hostname);
  if (!secure) return;
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("SW:", e)));
}

async function refresh({ silent = false } = {}) {
  if (!state.session || !state.api) return;
  try {
    const data = await state.api.getState(state.session.code);
    if (!data) {
      toast("Неверный код пары", "error");
      logout();
      return;
    }
    applyData(data);
    state.offline = false;
  } catch (e) {
    state.offline = true;
    if (!silent) toast(state.data ? "Нет связи — показаны сохранённые данные" : e.message, "error");
  }
  render();
  loadWeather();
}

function applyData(data) {
  state.data = data;
  state.lastSync = Date.now();
  saveJSON(DATA_KEY, { code: state.session.code, data, savedAt: state.lastSync });
}

function hydrateWeatherFromCache() {
  for (const who of USERS) {
    const p = profileOf(who);
    state.weather[who] = cachedWeather(p.lat, p.lon);
  }
}

async function loadWeather() {
  hydrateWeatherFromCache();
  patchWeather();
  await Promise.all(
    USERS.map(async (who) => {
      const p = profileOf(who);
      if (p.lat == null) return;
      try {
        state.weather[who] = await getWeather(p.lat, p.lon);
      } catch (e) {
        console.warn("weather", who, e);
      }
    })
  );
  patchWeather();
}

function handleUrlAction() {
  const action = params.get("action");
  if (!action || !state.data) return;
  history.replaceState(null, "", location.pathname + (state.view === "widget" ? "?view=widget" : ""));
  if (action === "status") openStatusSheet();
  else if (action === "geo") doGeo();
  else if (action === "photo") openPhotoPrompt();
}

// ---------------------------------------------------------------------
// Рендер
// ---------------------------------------------------------------------
function render() {
  const app = document.getElementById("app");
  if (!state.session) {
    app.innerHTML = state.pendingLogin ? loginWhoHtml() : loginCodeHtml();
    bindLogin();
    return;
  }
  if (!state.data) {
    app.innerHTML = `<div class="boot"><div class="boot-heart">❤</div><p class="muted">Загружаем вашу пару…</p></div>`;
    return;
  }
  app.innerHTML = state.view === "widget" ? widgetHtml() : dashboardHtml();
  tick();
  patchWeather();
}

// ---------- Вход ----------
function loginCodeHtml() {
  return `
  <main class="login">
    <div class="login-card card">
      <div class="login-logo"><span>❤</span><span>❤</span></div>
      <h1>Couple Distance</h1>
      <p class="muted center">Статус, фото дня, время, погода и километры между вами — в одном виджете.</p>
      <form id="code-form" class="stack" autocomplete="off">
        <label class="field">
          <span>Код пары</span>
          <input id="code-input" name="code" type="password" inputmode="text" autocapitalize="characters"
                 placeholder="Ваш общий секретный код" required />
        </label>
        <button class="btn btn-primary" type="submit">Войти</button>
      </form>
      <button class="btn btn-ghost" id="demo-btn" type="button">👀 Открыть демо-режим</button>
    </div>
    <p class="login-foot muted">Код задаётся переменной <code>PAIR_CODE</code> в Cloudflare Pages. Один код — на двоих.</p>
  </main>`;
}

function loginWhoHtml() {
  const d = state.pendingLogin.data;
  return `
  <main class="login">
    <div class="login-card card">
      <div class="login-logo"><span>❤</span><span>❤</span></div>
      <h1>Кто ты?</h1>
      <p class="muted center">Выбери свой профиль на этом устройстве. Поменять можно в настройках.</p>
      <div class="who-grid">
        ${USERS.map(
          (w) => `
          <button class="who-btn" data-who="${w}" type="button">
            <span class="who-avatar">${esc(initial(nameOf(w, d)))}</span>
            <span class="who-name">${esc(nameOf(w, d))}</span>
          </button>`
        ).join("")}
      </div>
      <button class="btn btn-ghost" id="back-btn" type="button">← Другой код</button>
    </div>
  </main>`;
}

function bindLogin() {
  const form = $("#code-form");
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = $("#code-input").value.trim();
    if (!code) return;
    await tryLogin(code, code.toUpperCase() === DEMO_CODE);
  });
  $("#demo-btn")?.addEventListener("click", () => tryLogin(DEMO_CODE, true));
  $("#back-btn")?.addEventListener("click", () => {
    state.pendingLogin = null;
    render();
  });
  document.querySelectorAll(".who-btn").forEach((b) =>
    b.addEventListener("click", () => {
      const { code, data, demo } = state.pendingLogin;
      state.session = { code, who: b.dataset.who, demo };
      saveJSON(SESSION_KEY, state.session);
      state.api = createApi({ demo });
      state.pendingLogin = null;
      applyData(data);
      render();
      loadWeather();
      toast(`Привет, ${nameOf(b.dataset.who)}! 💗`);
    })
  );
}

async function tryLogin(code, demo) {
  const btn = document.querySelector("#code-form button[type=submit]");
  btn && (btn.disabled = true);
  try {
    const api = createApi({ demo });
    const data = await api.getState(code);
    if (!data) throw new Error("Неверный код пары");
    state.pendingLogin = { code, data, demo };
    render();
  } catch (e) {
    toast(e.message || "Ошибка входа", "error", 4200);
  } finally {
    btn && (btn.disabled = false);
  }
}

function logout() {
  state.session = null;
  state.data = null;
  state.pendingLogin = null;
  saveJSON(SESSION_KEY, null);
  saveJSON(DATA_KEY, null);
  closeSheet(true);
  render();
}

// ---------- Дашборд ----------
function dashboardHtml() {
  const me = meKey();
  const pt = partnerKey();
  const mp = profileOf(me);
  const pp = profileOf(pt);
  const meName = nameOf(me);
  const ptName = nameOf(pt);
  const km = distanceBetween(mp, pp);
  const dist = formatKm(km);
  const pPhoto = photoUrl(pt);
  const mPhoto = photoUrl(me);
  const c = state.data.couple;

  return `
  <div class="dash">
    <header class="topbar">
      <div class="brand">
        <span class="brand-heart">❤</span>
        <div>
          <div class="brand-title">${esc(meName)} <span class="amp">&</span> ${esc(ptName)}</div>
          <div class="brand-sub" id="sync-label"></div>
        </div>
      </div>
      <div class="top-actions">
        <button class="icon-btn" data-act="widget" title="Режим виджета" aria-label="Режим виджета">${ICONS.widget}</button>
        <button class="icon-btn" data-act="ios" title="Настройка iOS Scriptable" aria-label="Настройка iOS Scriptable">${ICONS.phone}</button>
        <button class="icon-btn" data-act="settings" title="Настройки" aria-label="Настройки">${ICONS.gear}</button>
      </div>
    </header>

    ${state.session.demo ? `<div class="demo-pill">Демо-режим · данные только на этом устройстве</div>` : ""}

    <div id="install-banner" class="install card" ${state.installPrompt ? "" : "hidden"}>
      <span>📲 Установи приложение на главный экран</span>
      <button class="btn btn-primary small" data-act="install">Установить</button>
    </div>

    <section class="hero card">
      <div class="hero-photo ${pPhoto ? "" : "empty"}" ${pPhoto ? 'data-act="view-photo"' : ""}>
        ${
          pPhoto
            ? `<img src="${esc(pPhoto)}" alt="Фото дня: ${esc(ptName)}" decoding="async" />`
            : `<div class="hero-empty"><span>${esc(pp.emoji || "💗")}</span><p>${esc(ptName)} ещё не добавил(а) фото дня</p></div>`
        }
        <div class="hero-top">
          <span class="chip"><span class="live-dot"></span>${esc(ptName)}</span>
          ${pp.photo_updated_at ? `<span class="chip ghost">📷 ${esc(relTime(pp.photo_updated_at))}</span>` : ""}
        </div>
      </div>
      <div class="hero-status">
        <span class="hero-emoji">${esc(pp.emoji || "💗")}</span>
        <div class="hero-text">
          <div class="hero-line">${esc(pp.status_text || "Статус пока пуст")}</div>
          <div class="hero-ago" data-rel="${esc(pp.status_updated_at || "")}">${esc(relTime(pp.status_updated_at))}</div>
        </div>
      </div>
    </section>

    <section class="card clocks">
      ${clockHtml("me", meName + " · ты", tzFor(me))}
      <div class="clock-divider"><span class="diff" id="tz-diff"></span></div>
      ${clockHtml("partner", ptName, tzFor(pt))}
    </section>

    <section class="card distance">
      <div class="label">Между нами</div>
      <div class="distance-value"><span class="num">${esc(dist.value)}</span><span class="unit">${esc(dist.unit)}</span></div>
      <div class="distance-line">
        <span class="pin">${esc(initial(meName))}</span>
        <span class="track"><span class="heart">❤</span></span>
        <span class="pin partner">${esc(initial(ptName))}</span>
      </div>
      <div class="distance-foot">
        ${
          km == null
            ? `Нажмите <b>📍 Гео</b>, чтобы обновить координаты${mp.lat == null ? "" : ` — ждём ${esc(ptName)}`}`
            : `📍 ты: ${esc(relTime(mp.location_updated_at))} · ${esc(ptName)}: ${esc(relTime(pp.location_updated_at))}`
        }
      </div>
    </section>

    <section class="counters">
      <div class="card counter">
        <div class="label">❤ Вместе</div>
        <div class="big" id="days-num">—</div>
        <div class="sub" id="days-word"></div>
        <div class="sub2">с ${esc(formatDateRu(c.start_date))}</div>
      </div>
      <div class="card counter accent">
        <div class="label">✈ До встречи</div>
        <div class="big" id="cd-days">—</div>
        <div class="sub" id="cd-hms"></div>
        <div class="sub2">${esc(formatDateRu(c.meet_at))}</div>
      </div>
    </section>

    <section class="card me-card">
      <div class="me-thumb">${mPhoto ? `<img src="${esc(mPhoto)}" alt="" />` : `<span>${esc(mp.emoji || "💗")}</span>`}</div>
      <div class="me-info">
        <div class="label">Так тебя видит ${esc(ptName)}</div>
        <div class="me-status">${esc(mp.emoji || "💗")} ${esc(mp.status_text || "статус не задан")}</div>
        <div class="ago">${esc(relTime(mp.status_updated_at))}</div>
      </div>
      <button class="btn btn-ghost small" data-act="status">Изменить</button>
    </section>
  </div>

  <nav class="quickbar" aria-label="Быстрые действия">
    <button data-act="status" class="${state.busy.status ? "busy" : ""}"><span class="qi">${esc(mp.emoji || "😊")}</span><span>Статус</span></button>
    <button data-act="photo" class="primary ${state.busy.photo ? "busy" : ""}"><span class="qi">📷</span><span>Фото дня</span></button>
    <button data-act="geo" class="${state.busy.geo ? "busy" : ""}"><span class="qi">📍</span><span>Гео</span></button>
  </nav>`;
}

function clockHtml(slot, label, tz) {
  return `
    <div class="clock" id="clock-${slot}">
      <div class="clock-name">${esc(label)}</div>
      <div class="clock-time"><span class="t" data-t>--:--</span><span class="s" data-s></span></div>
      <div class="clock-date"><span data-d></span>${tz ? ` · ${esc(tzCity(tz))}` : ""}</div>
      <div class="clock-weather" data-w>🌡️ —</div>
    </div>`;
}

// ---------- Режим виджета (для ярлыка на Android) ----------
function widgetHtml() {
  const me = meKey();
  const pt = partnerKey();
  const pp = profileOf(pt);
  const ptName = nameOf(pt);
  const dist = formatKm(distanceBetween(profileOf(me), pp));
  const pPhoto = photoUrl(pt);
  return `
  <main class="widget-view">
    <section class="wgt card">
      <div class="wgt-head">
        <span class="wgt-name">💞 ${esc(ptName)}</span>
        <span class="muted small" id="sync-label"></span>
      </div>
      <div class="wgt-photo ${pPhoto ? "" : "empty"}">
        ${pPhoto ? `<img src="${esc(pPhoto)}" alt="" />` : `<span>${esc(pp.emoji || "💗")}</span>`}
      </div>
      <div class="wgt-status inner">
        <span class="wgt-emoji">${esc(pp.emoji || "💗")}</span>
        <div><div class="wgt-text">${esc(pp.status_text || "Статус пока пуст")}</div>
        <div class="muted small">${esc(relTime(pp.status_updated_at))}</div></div>
      </div>
      <div class="wgt-row">
        <div class="inner" id="clock-partner">
          <div class="muted small">🕒 у ${esc(ptName)}</div>
          <div class="wgt-big"><span data-t>--:--</span></div>
          <div class="small" data-w>🌡️ —</div>
        </div>
        <div class="inner">
          <div class="muted small">📍 между нами</div>
          <div class="wgt-big">${esc(dist.value)} <small>${esc(dist.unit)}</small></div>
          <div class="small">и это временно 🤍</div>
        </div>
      </div>
      <div class="wgt-badges">
        <span class="badge">❤️ Вместе <b id="days-num">—</b> <span id="days-word"></span></span>
        <span class="badge">✈️ До встречи <b id="cd-days">—</b> <span id="cd-hms"></span></span>
      </div>
    </section>
    <div class="widget-actions">
      <button class="btn btn-ghost" data-act="refresh">⟳ Обновить</button>
      <button class="btn btn-primary" data-act="dashboard">Открыть приложение</button>
    </div>
  </main>`;
}

// ---------- Обновления «на лету» ----------
function tick() {
  if (!state.data || !state.session) return;
  const now = new Date();
  const me = meKey();
  const pt = partnerKey();
  const meClock = clockFor(tzFor(me), state.weather[me]?.offsetSec, now);
  const ptClock = clockFor(tzFor(pt), state.weather[pt]?.offsetSec, now);
  setClock("#clock-me", meClock);
  setClock("#clock-partner", ptClock);
  const diff = $("#tz-diff");
  if (diff) diff.textContent = offsetDiffLabel(ptClock.offsetMin, meClock.offsetMin);

  const c = state.data.couple;
  const days = daysSince(c.start_date, now);
  setText("#days-num", days ?? "—");
  setText("#days-word", days == null ? "" : plural(days, ["день", "дня", "дней"]));

  const cd = countdownTo(c.meet_at, now);
  if (!cd) {
    setText("#cd-days", "—");
    setText("#cd-hms", "дата не задана");
  } else if (cd.past) {
    setText("#cd-days", "🎉");
    setText("#cd-hms", "встреча настала!");
  } else {
    setText("#cd-days", cd.days);
    setText("#cd-hms", `${plural(cd.days, ["день", "дня", "дней"])} · ${hms(cd)}`);
  }

  const sync = $("#sync-label");
  if (sync) {
    sync.textContent = state.offline
      ? `офлайн · данные ${relTime(state.lastSync)}`
      : state.lastSync
      ? `синхронизировано ${relTime(state.lastSync)}`
      : "";
    sync.classList.toggle("warn", state.offline);
  }
  if (now.getSeconds() % 30 === 0) {
    document.querySelectorAll("[data-rel]").forEach((el) => (el.textContent = relTime(el.dataset.rel || null)));
  }
}

function setClock(sel, clock) {
  const el = $(sel);
  if (!el) return;
  const t = el.querySelector("[data-t]");
  const s = el.querySelector("[data-s]");
  const d = el.querySelector("[data-d]");
  if (t) t.textContent = clock.time;
  if (s) s.textContent = clock.seconds ? `:${clock.seconds}` : "";
  if (d) d.textContent = clock.date;
}

function patchWeather() {
  const map = { me: meKey(), partner: partnerKey() };
  for (const [slot, who] of Object.entries(map)) {
    const el = document.querySelector(`#clock-${slot} [data-w]`);
    if (!el) continue;
    const p = profileOf(who);
    if (p.lat == null) {
      el.textContent = "📍 нет координат";
      continue;
    }
    const w = describeWeather(state.weather[who]);
    el.innerHTML = `${w.icon} <b>${esc(w.temp)}</b> <span>${esc(w.text)}</span>`;
  }
}

function setText(sel, v) {
  const el = $(sel);
  if (el) el.textContent = v;
}

// ---------------------------------------------------------------------
// Действия
// ---------------------------------------------------------------------
function onAppClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const act = btn.dataset.act;
  switch (act) {
    case "status":
      return openStatusSheet();
    case "photo":
      return pickPhoto();
    case "geo":
      return doGeo();
    case "settings":
      return openSettingsSheet();
    case "ios":
      return openIosSheet();
    case "view-photo":
      return openPhotoViewer();
    case "install":
      return promptInstall();
    case "refresh":
      return refresh().then(() => toast("Обновлено"));
    case "widget":
      state.view = "widget";
      history.replaceState(null, "", "?view=widget");
      return render();
    case "dashboard":
      state.view = "dashboard";
      history.replaceState(null, "", location.pathname);
      return render();
  }
}

function setBusy(key, value) {
  state.busy[key] = value;
  document.querySelectorAll(`.quickbar [data-act="${key}"]`).forEach((b) => b.classList.toggle("busy", value));
}

// ---------- Статус ----------
function openStatusSheet() {
  const mp = profileOf(meKey());
  let emoji = mp.emoji || "💗";
  const body = `
    <div class="emoji-grid">
      ${EMOJIS.map((e) => `<button type="button" class="emoji-opt ${e === emoji ? "on" : ""}" data-emoji="${e}">${e}</button>`).join("")}
    </div>
    <label class="field">
      <span>Свой эмодзи</span>
      <input id="emoji-custom" maxlength="8" value="${esc(emoji)}" />
    </label>
    <label class="field">
      <span>Статус <em id="status-count">0/40</em></span>
      <input id="status-text" maxlength="40" placeholder="Что у тебя сейчас?" value="${esc(mp.status_text || "")}" />
    </label>
    <div class="presets">${PRESETS.map((p) => `<button type="button" class="chip-btn" data-preset="${esc(p)}">${esc(p)}</button>`).join("")}</div>
    <button class="btn btn-primary block" id="status-save">Отправить ${esc(nameOf(partnerKey()))}</button>`;

  openSheet("Мой статус", body, (panel, close) => {
    const input = panel.querySelector("#status-text");
    const custom = panel.querySelector("#emoji-custom");
    const count = panel.querySelector("#status-count");
    const upd = () => (count.textContent = `${[...input.value].length}/40`);
    upd();
    input.addEventListener("input", upd);
    panel.querySelectorAll("[data-emoji]").forEach((b) =>
      b.addEventListener("click", () => {
        emoji = b.dataset.emoji;
        custom.value = emoji;
        panel.querySelectorAll(".emoji-opt").forEach((x) => x.classList.toggle("on", x === b));
      })
    );
    custom.addEventListener("input", () => {
      emoji = custom.value.trim() || emoji;
      panel.querySelectorAll(".emoji-opt").forEach((x) => x.classList.toggle("on", x.dataset.emoji === emoji));
    });
    panel.querySelectorAll("[data-preset]").forEach((b) =>
      b.addEventListener("click", () => {
        input.value = b.dataset.preset.slice(0, 40);
        upd();
      })
    );
    panel.querySelector("#status-save").addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      setBusy("status", true);
      try {
        const data = await state.api.updateProfile(state.session.code, meKey(), {
          emoji: emoji.slice(0, 16),
          status: input.value.trim().slice(0, 40),
        });
        applyData(data);
        close();
        render();
        toast("Статус обновлён 💌", "success");
      } catch (e) {
        toast(e.message, "error");
        btn.disabled = false;
      } finally {
        setBusy("status", false);
      }
    });
    setTimeout(() => input.focus({ preventScroll: true }), 250);
  });
}

// ---------- Фото дня ----------
function pickPhoto() {
  if (state.busy.photo) return;
  const input = document.getElementById("photo-input");
  input.value = "";
  input.click();
}

function openPhotoPrompt() {
  openSheet(
    "Фото дня",
    `<p class="muted">Фото автоматически уменьшится до 800px по длинной стороне и сохранится в бинарном виде в Workers KV — виджет на iPhone не упадёт по памяти.</p>
     <button class="btn btn-primary block" id="pick">📷 Выбрать или снять фото</button>`,
    (panel, close) =>
      panel.querySelector("#pick").addEventListener("click", () => {
        close();
        pickPhoto();
      })
  );
}

async function onPhotoChosen(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  setBusy("photo", true);
  try {
    const { blob, width, height, bytes } = await compressImage(file, { maxSide: 800 });
    const data = await state.api.uploadPhoto(state.session.code, meKey(), blob);
    applyData(data);
    render();
    toast(`Фото дня отправлено · ${width}×${height}, ${Math.round(bytes / 1024)} КБ`, "success");
  } catch (err) {
    toast(err.message || "Не удалось загрузить фото", "error", 4000);
  } finally {
    setBusy("photo", false);
  }
}

function openPhotoViewer() {
  const url = photoUrl(partnerKey());
  if (!url) return;
  const pp = profileOf(partnerKey());
  openSheet(
    `Фото дня · ${nameOf(partnerKey())}`,
    `<img class="viewer-img" src="${esc(url)}" alt="" />
     <p class="muted center">${esc(relTime(pp.photo_updated_at))}</p>`
  );
}

// ---------- Геолокация ----------
async function doGeo() {
  if (state.busy.geo) return;
  setBusy("geo", true);
  try {
    const pos = await getPosition();
    const data = await state.api.updateProfile(state.session.code, meKey(), {
      lat: pos.lat,
      lon: pos.lon,
      tz: deviceTimeZone(),
    });
    applyData(data);
    render();
    loadWeather();
    const km = distanceBetween(profileOf(meKey()), profileOf(partnerKey()));
    const f = formatKm(km);
    toast(km == null ? "Координаты сохранены 📍" : `Между вами ${f.value} ${f.unit} 💞`, "success");
  } catch (e) {
    toast(e.message, "error", 4500);
  } finally {
    setBusy("geo", false);
  }
}

// ---------- Настройки ----------
function openSettingsSheet() {
  const c = state.data.couple;
  const me = meKey();
  const body = `
    <div class="field">
      <span>Кто я на этом устройстве</span>
      <div class="segmented" id="who-seg">
        <button type="button" data-who="partner1" class="${me === "partner1" ? "on" : ""}">${esc(c.name_partner1)}</button>
        <button type="button" data-who="partner2" class="${me === "partner2" ? "on" : ""}">${esc(c.name_partner2)}</button>
      </div>
    </div>
    <div class="grid2">
      <label class="field"><span>Партнёр 1</span><input id="s-name-1" maxlength="30" value="${esc(c.name_partner1)}" /></label>
      <label class="field"><span>Партнёр 2</span><input id="s-name-2" maxlength="30" value="${esc(c.name_partner2)}" /></label>
    </div>
    <label class="field"><span>Мы вместе с</span><input id="s-start" type="date" value="${esc(String(c.start_date).slice(0, 10))}" /></label>
    <label class="field"><span>Следующая встреча</span><input id="s-meet" type="datetime-local" value="${esc(toLocalInput(c.meet_at))}" /></label>
    <button class="btn btn-primary block" id="s-save">Сохранить для обоих</button>
    <hr class="sep" />
    ${state.installPrompt ? `<button class="btn btn-ghost block" id="s-install">📲 Установить приложение</button>` : ""}
    ${state.session.demo ? `<button class="btn btn-ghost block" id="s-reset">↺ Сбросить демо-данные</button>` : ""}
    <button class="btn btn-danger block" id="s-logout">Выйти из пары на этом устройстве</button>`;

  openSheet("Настройки", body, (panel, close) => {
    panel.querySelectorAll("#who-seg button").forEach((b) =>
      b.addEventListener("click", () => {
        state.session.who = b.dataset.who;
        saveJSON(SESSION_KEY, state.session);
        panel.querySelectorAll("#who-seg button").forEach((x) => x.classList.toggle("on", x === b));
        render();
        toast(`Теперь ты — ${nameOf(b.dataset.who)}`);
      })
    );
    panel.querySelector("#s-save").addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const data = await state.api.updateSettings(state.session.code, {
          name_partner1: panel.querySelector("#s-name-1").value.trim(),
          name_partner2: panel.querySelector("#s-name-2").value.trim(),
          start_date: panel.querySelector("#s-start").value || null,
          meet_at: fromLocalInput(panel.querySelector("#s-meet").value),
        });
        applyData(data);
        close();
        render();
        toast("Настройки сохранены", "success");
      } catch (e) {
        toast(e.message, "error");
        btn.disabled = false;
      }
    });
    panel.querySelector("#s-install")?.addEventListener("click", promptInstall);
    panel.querySelector("#s-reset")?.addEventListener("click", async () => {
      state.api.reset?.();
      close();
      await refresh();
      toast("Демо сброшено");
    });
    panel.querySelector("#s-logout").addEventListener("click", () => {
      if (confirm("Выйти? Код пары понадобится для повторного входа.")) logout();
    });
  });
}

async function promptInstall() {
  if (!state.installPrompt) {
    toast("Откройте меню браузера → «Установить приложение»");
    return;
  }
  state.installPrompt.prompt();
  const { outcome } = await state.installPrompt.userChoice;
  state.installPrompt = null;
  const b = $("#install-banner");
  if (b) b.hidden = true;
  if (outcome === "accepted") toast("Приложение установлено 💗", "success");
}

// ---------- iOS Scriptable ----------
function openIosSheet() {
  const c = state.data.couple;
  let who = meKey();
  const demo = state.session.demo;
  const body = `
    ${
      demo
        ? `<div class="notice">Вы в демо-режиме: для работы виджета на iPhone откройте приложение на вашем домене Cloudflare Pages и войдите по <code>PAIR_CODE</code>.</div>`
        : ""
    }
    <ol class="steps">
      <li>Установите бесплатное приложение <b>Scriptable</b> из App Store.</li>
      <li>Нажмите «Скопировать код» ниже (URL Cloudflare Pages и ваш код пары уже подставлены).</li>
      <li>В Scriptable: <b>＋</b> → вставьте код → назовите скрипт «Couple Widget».</li>
      <li>Главный экран → удерживайте → <b>＋</b> → Scriptable → размер <b>Medium</b> или <b>Large</b>.</li>
      <li>Удерживайте виджет → «Изменить» → Script: <b>Couple Widget</b>.</li>
    </ol>
    <div class="field">
      <span>Чей это iPhone (виджет покажет партнёра)</span>
      <div class="segmented" id="ios-who">
        <button type="button" data-who="partner1" class="${who === "partner1" ? "on" : ""}">${esc(c.name_partner1)}</button>
        <button type="button" data-who="partner2" class="${who === "partner2" ? "on" : ""}">${esc(c.name_partner2)}</button>
      </div>
    </div>
    <div class="code-box"><pre id="ios-code">Загрузка шаблона…</pre></div>
    <div class="grid2">
      <button class="btn btn-primary" id="ios-copy">📋 Скопировать код</button>
      <button class="btn btn-ghost" id="ios-download">⬇ Скачать .js</button>
    </div>
    <p class="muted small">⚠️ В коде указан ваш секретный код пары — не публикуйте его.</p>`;

  openSheet("Настройка iOS Scriptable", body, (panel) => {
    let code = "";
    const pre = panel.querySelector("#ios-code");
    const build = async () => {
      try {
        code = await buildScriptableCode({
          apiBaseUrl: location.origin,
          code: state.session.code,
          me: who,
        });
        pre.textContent = code;
      } catch (e) {
        pre.textContent = e.message;
      }
    };
    build();
    panel.querySelectorAll("#ios-who button").forEach((b) =>
      b.addEventListener("click", () => {
        who = b.dataset.who;
        panel.querySelectorAll("#ios-who button").forEach((x) => x.classList.toggle("on", x === b));
        build();
      })
    );
    panel.querySelector("#ios-copy").addEventListener("click", async () => {
      if (!code) return;
      const ok = await copyText(code);
      toast(ok ? "Код скопирован — вставьте его в Scriptable" : "Не удалось скопировать, выделите код вручную", ok ? "success" : "error");
    });
    panel.querySelector("#ios-download").addEventListener("click", () => {
      if (!code) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      a.download = "couple-widget.js";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  });
}

// ---------------------------------------------------------------------
// Иконки (inline SVG)
// ---------------------------------------------------------------------
const ICONS = {
  gear: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`,
  phone: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></svg>`,
  widget: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="18" height="8" rx="2"/></svg>`,
};

init();
