// POST /api/update — обновляет статус, координаты, фото профиля или общие настройки пары в COUPLE_KV.
// Фото сохраняются в бинарном виде (ArrayBuffer) в ключах "photo_partner1" и "photo_partner2".
import { corsPreflight, json, normalizeUser, verifyAuth, readState, writeState, withServerTime } from "./_shared.js";

const MAX_PHOTO_BYTES = 3 * 1024 * 1024; // 3 МБ (клиент сжимает до ≤ 800px JPEG ~50–200 КБ)

export const onRequestOptions = () => corsPreflight();

export async function onRequestPost(context) {
  const auth = await verifyAuth(context);
  if (!auth.ok) return auth.response;

  const { request } = context;
  const kv = auth.kv;
  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  const url = new URL(request.url);
  const now = new Date().toISOString();

  const state = await readState(kv);

  // 1) Загрузка фото через multipart/form-data
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const user = normalizeUser(form.get("user") || url.searchParams.get("user"));
    if (!user) return json({ error: "Укажите user: partner1 или partner2" }, 400);

    const file = form.get("photo");
    if (!file || typeof file.arrayBuffer !== "function") {
      return json({ error: "Поле photo не найдено" }, 400);
    }
    const bytes = await file.arrayBuffer();
    if (!bytes.byteLength) return json({ error: "Пустой файл фото" }, 400);
    if (bytes.byteLength > MAX_PHOTO_BYTES) {
      return json({ error: "Фото слишком большое (максимум 3 МБ)" }, 413);
    }

    await kv.put(`photo_${user}`, bytes, {
      metadata: { contentType: file.type || "image/jpeg", updatedAt: now },
    });
    state.profiles[user].has_photo = true;
    state.profiles[user].photo_updated_at = now;

    // Опционально: статус и координаты в том же multipart-запросе
    const rawLat = form.get("lat");
    const rawLon = form.get("lon");
    try {
      applyProfileFields(
        state.profiles[user],
        {
          emoji: form.get("emoji") ?? undefined,
          status: form.get("status") ?? undefined,
          lat: rawLat != null && String(rawLat).trim() !== "" ? Number(rawLat) : undefined,
          lon: rawLon != null && String(rawLon).trim() !== "" ? Number(rawLon) : undefined,
          tz: form.get("tz") ?? undefined,
        },
        now
      );
    } catch (e) {
      return json({ error: e.message }, 400);
    }

    await writeState(kv, state);
    return json(withServerTime(state));
  }

  // 2) Прямая отправка бинарного JPEG: POST /api/update?user=partner1 (Content-Type: image/jpeg)
  if (contentType.startsWith("image/")) {
    const user = normalizeUser(url.searchParams.get("user"));
    if (!user) return json({ error: "Укажите ?user=partner1 или ?user=partner2" }, 400);

    const bytes = await request.arrayBuffer();
    if (!bytes.byteLength) return json({ error: "Пустое тело изображения" }, 400);
    if (bytes.byteLength > MAX_PHOTO_BYTES) {
      return json({ error: "Фото слишком большое (максимум 3 МБ)" }, 413);
    }

    await kv.put(`photo_${user}`, bytes, {
      metadata: { contentType: "image/jpeg", updatedAt: now },
    });
    state.profiles[user].has_photo = true;
    state.profiles[user].photo_updated_at = now;

    await writeState(kv, state);
    return json(withServerTime(state));
  }

  // 3) JSON-обновление статуса, координат, base64-фото или общих настроек пары
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Ожидался JSON или multipart/form-data" }, 400);
  }
  if (!body || typeof body !== "object") {
    return json({ error: "Некорректное тело запроса" }, 400);
  }

  // Общие настройки пары (имена и даты)
  const settings = body.settings && typeof body.settings === "object" ? body.settings : body;
  let touchedSettings = false;
  if (typeof settings.name_partner1 === "string" && settings.name_partner1.trim()) {
    state.couple.name_partner1 = settings.name_partner1.trim().slice(0, 30);
    touchedSettings = true;
  }
  if (typeof settings.name_partner2 === "string" && settings.name_partner2.trim()) {
    state.couple.name_partner2 = settings.name_partner2.trim().slice(0, 30);
    touchedSettings = true;
  }
  if (typeof settings.start_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(settings.start_date.slice(0, 10))) {
    state.couple.start_date = settings.start_date.slice(0, 10);
    touchedSettings = true;
  }
  if (typeof settings.meet_at === "string" && !Number.isNaN(Date.parse(settings.meet_at))) {
    state.couple.meet_at = settings.meet_at;
    touchedSettings = true;
  }
  if (touchedSettings) state.couple.updated_at = now;

  // Профиль конкретного партнёра
  if (body.user != null) {
    const user = normalizeUser(body.user);
    if (!user) return json({ error: "user должен быть partner1 или partner2" }, 400);

    try {
      applyProfileFields(state.profiles[user], body, now);
    } catch (e) {
      return json({ error: e.message }, 400);
    }

    // Опциональная передача фото в base64 внутри JSON (сохраняется в KV в бинарном виде)
    if (typeof body.photo_base64 === "string" && body.photo_base64) {
      const clean = body.photo_base64.replace(/^data:image\/\w+;base64,/, "");
      const raw = atob(clean);
      if (raw.length > MAX_PHOTO_BYTES) {
        return json({ error: "Фото слишком большое (максимум 3 МБ)" }, 413);
      }
      const u8 = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
      await kv.put(`photo_${user}`, u8.buffer, {
        metadata: { contentType: "image/jpeg", updatedAt: now },
      });
      state.profiles[user].has_photo = true;
      state.profiles[user].photo_updated_at = now;
    }
  } else if (!touchedSettings) {
    return json({ error: "Укажите user (partner1 | partner2) или поля настроек пары" }, 400);
  }

  await writeState(kv, state);
  return json(withServerTime(state));
}

function applyProfileFields(profile, patch, now) {
  let statusTouched = false;
  if (typeof patch.emoji === "string" && patch.emoji.trim()) {
    profile.emoji = [...patch.emoji.trim()].slice(0, 8).join("");
    statusTouched = true;
  }
  if (typeof patch.status === "string") {
    profile.status_text = [...patch.status.trim()].slice(0, 40).join("");
    statusTouched = true;
  }
  if (statusTouched) profile.status_updated_at = now;

  if (patch.lat !== undefined && patch.lon !== undefined && patch.lat !== null && patch.lon !== null) {
    const lat = Number(patch.lat);
    const lon = Number(patch.lon);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      throw new Error("Некорректные координаты lat/lon");
    }
    profile.lat = lat;
    profile.lon = lon;
    if (typeof patch.tz === "string" && patch.tz.trim()) {
      profile.tz = patch.tz.trim().slice(0, 64);
    }
    profile.location_updated_at = now;
  }
}
