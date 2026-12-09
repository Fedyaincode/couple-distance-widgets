// Геолокация и расстояние (формула гаверсинусов).

const EARTH_RADIUS_KM = 6371.0088; // средний радиус Земли (IUGG)

const toRad = (deg) => (deg * Math.PI) / 180;

/**
 * Расстояние по дуге большого круга между двумя точками.
 *   a = sin²(Δφ/2) + cos φ1 · cos φ2 · sin²(Δλ/2)
 *   d = 2R · asin(√a)
 */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function distanceBetween(p1, p2) {
  if (!p1 || !p2 || p1.lat == null || p2.lat == null) return null;
  return haversineKm(p1.lat, p1.lon, p2.lat, p2.lon);
}

const nf0 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

export function formatKm(km) {
  if (km == null || Number.isNaN(km)) return { value: "—", unit: "км" };
  if (km < 1) return { value: nf0.format(Math.round(km * 1000)), unit: "м" };
  if (km < 10) return { value: nf1.format(km), unit: "км" };
  return { value: nf0.format(Math.round(km)), unit: "км" };
}

export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Браузер не поддерживает геолокацию"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lon: Number(pos.coords.longitude.toFixed(5)),
          accuracy: pos.coords.accuracy,
        }),
      (err) => {
        const map = {
          1: "Доступ к геолокации запрещён. Разрешите его в настройках браузера.",
          2: "Не удалось определить местоположение. Включите GPS.",
          3: "Геолокация не ответила вовремя. Попробуйте ещё раз.",
        };
        reject(new Error(map[err.code] || err.message || "Ошибка геолокации"));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  });
}

export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}
