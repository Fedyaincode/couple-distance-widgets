"""Генератор PNG-иконок PWA без внешних зависимостей (только stdlib).
Запуск: python tools/make_icons.py  (из корня репозитория)
"""
import math
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(__file__), "..", "web", "icons")
os.makedirs(OUT, exist_ok=True)


def lerp(a, b, t):
    return a + (b - a) * t


def mix(c1, c2, t):
    return tuple(lerp(c1[i], c2[i], t) for i in range(3))


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


BG_TOP = hexrgb("#2A1118")
BG_BOT = hexrgb("#14090C")
H1 = hexrgb("#FB7185")
H2 = hexrgb("#E11D48")
H3 = hexrgb("#9F1239")


def heart_value(x, y):
    # классическая кривая сердца: (x²+y²−1)³ − x²y³ ≤ 0
    return (x * x + y * y - 1) ** 3 - x * x * y ** 3


def render(size, heart_scale, rounded, ss=3):
    rows = []
    r_corner = size * 0.22 if rounded else 0
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            acc = [0.0, 0.0, 0.0, 0.0]
            for sy in range(ss):
                for sx in range(ss):
                    fx = px + (sx + 0.5) / ss
                    fy = py + (sy + 0.5) / ss
                    # фон
                    alpha = 1.0
                    if rounded:
                        cx = min(max(fx, r_corner), size - r_corner)
                        cy = min(max(fy, r_corner), size - r_corner)
                        if (fx - cx) ** 2 + (fy - cy) ** 2 > r_corner ** 2:
                            alpha = 0.0
                    t = fy / size
                    col = mix(BG_TOP, BG_BOT, t)
                    # мягкое свечение
                    d = math.hypot(fx - size * 0.5, fy - size * 0.47) / size
                    glow = max(0.0, 1 - d / 0.55) ** 2 * 0.55
                    col = mix(col, H2, glow * 0.6)
                    # сердце
                    hx = (fx - size / 2) / (size * heart_scale)
                    hy = -(fy - size * 0.5) / (size * heart_scale) + 0.1
                    if heart_value(hx * 1.0, hy * 1.08) <= 0:
                        ht = (hy + 1.1) / 2.3
                        hc = mix(H3, H2, min(1, ht * 1.4)) if ht < 0.7 else mix(H2, H1, (ht - 0.7) / 0.3)
                        # блик
                        if math.hypot(hx + 0.42, hy - 0.62) < 0.18:
                            hc = mix(hc, (255, 235, 240), 0.55)
                        col = hc
                    acc[0] += col[0]
                    acc[1] += col[1]
                    acc[2] += col[2]
                    acc[3] += alpha
            n = ss * ss
            row += bytes([int(acc[0] / n), int(acc[1] / n), int(acc[2] / n), int(acc[3] / n * 255)])
        rows.append(bytes(row))
    return rows


def write_png(path, size, rows):
    raw = b"".join(rows)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print("✓", os.path.relpath(path))


if __name__ == "__main__":
    write_png(os.path.join(OUT, "icon-192.png"), 192, render(192, 0.27, rounded=False))
    write_png(os.path.join(OUT, "icon-512.png"), 512, render(512, 0.27, rounded=False, ss=2))
    write_png(os.path.join(OUT, "maskable-512.png"), 512, render(512, 0.2, rounded=False, ss=2))
    write_png(os.path.join(OUT, "apple-touch-icon.png"), 180, render(180, 0.27, rounded=False))
