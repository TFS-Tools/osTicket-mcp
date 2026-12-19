"""Rasterize the sidebar icon to PNG sizes Firefox can show on all clients."""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent / 'src' / 'icons'
BG = (31, 75, 143, 255)
PAPER = (244, 247, 251, 255)
MUTED = (122, 147, 184, 255)
TRANSPARENT = (0, 0, 0, 0)
SIZES = (16, 32, 48, 64, 96, 128)


def round_rect_alpha(px: float, py: float, x: float, y: float, w: float, h: float, r: float) -> float:
    if w <= 0 or h <= 0:
        return 0.0
    r = max(0.0, min(r, w / 2, h / 2))
    cx = min(max(px, x + r), x + w - r)
    cy = min(max(py, y + r), y + h - r)
    if r <= 0:
        inside = x <= px <= x + w and y <= py <= y + h
        return 1.0 if inside else 0.0
    dx = px - cx
    dy = py - cy
    dist = (dx * dx + dy * dy) ** 0.5
    edge = dist - r
    if edge <= -0.55:
        return 1.0
    if edge >= 0.55:
        return 0.0
    return max(0.0, min(1.0, 0.5 - edge))


def blend(dst: tuple[int, int, int, int], src: tuple[int, int, int, int], a: float) -> tuple[int, int, int, int]:
    if a <= 0:
        return dst
    if a >= 1:
        return src
    ia = 1.0 - a
    return (
        round(dst[0] * ia + src[0] * a),
        round(dst[1] * ia + src[1] * a),
        round(dst[2] * ia + src[2] * a),
        round(dst[3] * ia + src[3] * a),
    )


def color_at(u: float, v: float, small: bool) -> tuple[int, int, int, int]:
    pixel = TRANSPARENT
    pixel = blend(pixel, BG, round_rect_alpha(u, v, 0, 0, 64, 64, 12))
    pixel = blend(pixel, PAPER, round_rect_alpha(u, v, 14, 16, 36, 32, 4))
    if small:
        pixel = blend(pixel, BG, round_rect_alpha(u, v, 20, 22, 24, 6, 1.2))
        pixel = blend(pixel, MUTED, round_rect_alpha(u, v, 20, 31, 18, 6, 1.2))
        pixel = blend(pixel, MUTED, round_rect_alpha(u, v, 20, 40, 14, 6, 1.2))
    else:
        pixel = blend(pixel, BG, round_rect_alpha(u, v, 20, 24, 24, 3, 1.5))
        pixel = blend(pixel, MUTED, round_rect_alpha(u, v, 20, 31, 18, 3, 1.5))
        pixel = blend(pixel, MUTED, round_rect_alpha(u, v, 20, 38, 14, 3, 1.5))
    return pixel


def rasterize(size: int) -> bytes:
    samples = 3 if size <= 32 else 2
    small = size <= 16
    rows: list[bytes] = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            acc = [0.0, 0.0, 0.0, 0.0]
            for sy in range(samples):
                for sx in range(samples):
                    u = ((x + (sx + 0.5) / samples) * 64) / size
                    v = ((y + (sy + 0.5) / samples) * 64) / size
                    r, g, b, a = color_at(u, v, small)
                    acc[0] += r
                    acc[1] += g
                    acc[2] += b
                    acc[3] += a
            n = samples * samples
            row.extend(round(c / n) for c in acc)
        rows.append(b'\x00' + bytes(row))
    return b''.join(rows)


def chunk(tag: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', crc)


def write_png(path: Path, size: int) -> None:
    raw = rasterize(size)
    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    path.write_bytes(png)


def main() -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        dest = ROOT / f'icon-{size}.png'
        write_png(dest, size)
        print(dest.name, dest.stat().st_size)


if __name__ == '__main__':
    main()
