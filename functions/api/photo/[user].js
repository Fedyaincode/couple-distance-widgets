// GET /api/photo/[user] — отдаёт бинарное JPEG-фото партнёра из ключей
// "photo_partner1" / "photo_partner2" в COUPLE_KV для PWA и iOS Scriptable.
import { CORS_HEADERS, corsPreflight, json, normalizeUser, verifyAuth } from "../_shared.js";

export const onRequestOptions = () => corsPreflight();

export async function onRequestGet(context) {
  const auth = await verifyAuth(context);
  if (!auth.ok) return auth.response;

  const user = normalizeUser(context.params?.user);
  if (!user) return json({ error: "Неизвестный профиль (ожидался partner1 или partner2)" }, 400);

  const bytes = await auth.kv.get(`photo_${user}`, "arrayBuffer");
  if (!bytes || bytes.byteLength === 0) {
    return json({ error: "Фото ещё не загружено" }, 404);
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
