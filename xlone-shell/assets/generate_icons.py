#!/usr/bin/env python3
"""Generate the small, dependency-free rounded-folder ICO assets.

Run from any directory with Python 3. The script writes alongside itself.
The ICO contains 16, 32, 48, and 256 pixel PNG-compressed images.
"""
from pathlib import Path
import struct
import zlib

COLORS = {
    "violet": (139, 92, 246),
    "blue": (59, 130, 246),
    "green": (34, 197, 94),
    "orange": (249, 115, 22),
    "pink": (236, 72, 153),
    "slate": (100, 116, 139),
}


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def rounded_rect(x, y, left, top, right, bottom, radius):
    if not (left <= x <= right and top <= y <= bottom):
        return False
    cx = min(max(x, left + radius), right - radius)
    cy = min(max(y, top + radius), bottom - radius)
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2


def png(size, rgb):
    rows = []
    for py in range(size):
        row = bytearray([0])
        y = (py + 0.5) / size
        for px in range(size):
            x = (px + 0.5) / size
            body = rounded_rect(x, y, 0.07, 0.25, 0.93, 0.88, 0.12)
            tab = rounded_rect(x, y, 0.07, 0.12, 0.50, 0.39, 0.07)
            if not (body or tab):
                row.extend((0, 0, 0, 0))
                continue
            # A darker lower edge and a light upper-left facet make the icon
            # readable at both 16 px and 256 px without external artwork.
            shade = 0.82 if y > 0.72 else (1.10 if x < 0.35 and y < 0.48 else 1.0)
            color = tuple(min(255, max(0, int(c * shade))) for c in rgb)
            if 0.17 < y < 0.23 and 0.15 < x < 0.43:
                color = tuple(min(255, int(c + 45)) for c in color)
            row.extend((*color, 255))
        rows.append(bytes(row))
    raw = b"".join(rows)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def ico(rgb):
    images = [(size, png(size, rgb)) for size in (16, 32, 48, 256)]
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries = []
    payload = []
    for size, data in images:
        dimension = 0 if size == 256 else size
        entries.append(struct.pack("<BBBBHHII", dimension, dimension, 0, 0, 1, 32, len(data), offset))
        payload.append(data)
        offset += len(data)
    return header + b"".join(entries) + b"".join(payload)


def main():
    destination = Path(__file__).resolve().parent
    for name, rgb in COLORS.items():
        (destination / f"{name}.ico").write_bytes(ico(rgb))
        print(f"wrote {name}.ico")


if __name__ == "__main__":
    main()
