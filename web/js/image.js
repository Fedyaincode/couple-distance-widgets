// Сжатие фото на клиенте: длинная сторона ≤ 800px, JPEG.
// Маленький файл = быстрый виджет и никаких падений Scriptable по памяти.

export async function compressImage(file, { maxSide = 800, quality = 0.82, maxBytes = 450 * 1024 } = {}) {
  if (!file || !file.type.startsWith("image/")) throw new Error("Выберите изображение");

  const source = await decode(file);
  const sw = source.width;
  const sh = source.height;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#14090C"; // фон для PNG с прозрачностью
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source.image, 0, 0, w, h);
  if (source.close) source.close();

  let q = quality;
  let blob = await toBlob(canvas, q);
  while (blob.size > maxBytes && q > 0.5) {
    q -= 0.08;
    blob = await toBlob(canvas, q);
  }
  return { blob, width: w, height: h, bytes: blob.size };
}

function toBlob(canvas, quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Не удалось сжать фото"))), "image/jpeg", quality)
  );
}

async function decode(file) {
  // createImageBitmap учитывает EXIF-ориентацию (фото с телефона не «ложатся на бок»)
  if ("createImageBitmap" in window) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { image: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* fallback ниже */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Формат фото не поддерживается браузером"));
      i.src = url;
    });
    return { image: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
