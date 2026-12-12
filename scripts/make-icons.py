#!/usr/bin/env python3
"""Draw the home-screen icon. Opaque PNG, no extra libraries."""

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "public"
GREEN = (12, 92, 52, 255)
WHITE = (255, 255, 255, 255)


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def dist_to_segment(px: float, py: float, x1: float, y1: float, x2: float, y2: float) -> float:
    dx, dy = x2 - x1, y2 - y1
    length = dx * dx + dy * dy
    if length == 0:
        return math.hypot(px - x1, py - y1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / length))
    return math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))


def in_triangle(px: float, py: float) -> bool:
    ax, ay = 82.0, 32.0
    bx, by = 150.0, 60.0
    cx, cy = 82.0, 88.0

    def sign(x1: float, y1: float, x2: float, y2: float, x3: float, y3: float) -> float:
        return (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3)

    b1 = sign(px, py, ax, ay, bx, by) < 0
    b2 = sign(px, py, bx, by, cx, cy) < 0
    b3 = sign(px, py, cx, cy, ax, ay) < 0
    return b1 == b2 == b3


def sample(x: float, y: float) -> tuple[int, int, int, int]:
    if dist_to_segment(x, y, 78, 28, 78, 152) <= 4.2 or in_triangle(x, y):
        return WHITE
    return GREEN


def write_png(path: Path, size: int) -> None:
    scale = 4
    big = size * scale
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)
        for x in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(scale):
                for sx in range(scale):
                    gx = ((x * scale + sx) + 0.5) / big * 180
                    gy = ((y * scale + sy) + 0.5) / big * 180
                    color = sample(gx, gy)
                    for i in range(4):
                        acc[i] += color[i]
            count = scale * scale
            pixels.extend(channel // count for channel in acc)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(pixels), 9))
    png += chunk(b"IEND", b"")
    path.write_bytes(png)


def main() -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    write_png(ROOT / "apple-touch-icon.png", 180)
    write_png(ROOT / "icon-192.png", 192)
    write_png(ROOT / "icon-512.png", 512)


if __name__ == "__main__":
    main()
