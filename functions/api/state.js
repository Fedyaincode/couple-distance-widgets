// GET /api/state — возвращает JSON состояния пары и обоих профилей из ключа "state" в COUPLE_KV.
import { corsPreflight, json, verifyAuth, readState, withServerTime } from "./_shared.js";

export const onRequestOptions = () => corsPreflight();

export async function onRequestGet(context) {
  const auth = await verifyAuth(context);
  if (!auth.ok) return auth.response;

  const state = await readState(auth.kv);
  return json(withServerTime(state));
}
