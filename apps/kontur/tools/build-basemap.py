#!/usr/bin/env python3
"""Генератор основы контурной карты Казахстана: границы областей, крупные реки и озёра.

Источники (обе лицензии — public domain):
  * границы областей — GADM 3.6 через репозиторий open-data-kazakhstan/geo-boundaries-kz
    (data/geojson/kz_1.json);
  * реки и озёра — Natural Earth 1:10m (ne_10m_rivers_lake_centerlines.geojson,
    ne_10m_lakes.geojson).

Запуск:
  python3 tools/build-basemap.py <kz_1.json> <rivers.geojson> <lakes.geojson> [out.rs]

Скрипт упрощает линии (Дуглас–Пеккер), обрезает всё по рамке карты Казахстана и
печатает Rust-файл со строками "lon,lat lon,lat ...".
"""

import json
import math
import sys

# Рамка карты Казахстана — должна совпадать с MapKind::Kazakhstan::bounds().
LON0, LAT0, LON1, LAT1 = 46.0, 40.0, 88.0, 56.0

RIVERS = {
    "Ertis": "Ертис",
    "Irtysh": "Ертис",
    "Ertix": "Ертис",
    "Esil": "Есиль",
    "Ishim": "Есиль",
    "Ile": "Иле",
    "Tobol": "Тобол",
    "Ural": "Жайык",
    "Syr  Darya": "Сырдария",
    "Naryn": "Нарын",
}

LAKES = {
    "Lake Balkhash": "Балхаш",
    "Lake Zaysan": "Зайсан",
    "Alakol": "Алаколь",
    "Marqakol": "Маркаколь",
    "Tengiz Köli": "Тенгиз",
    "Lake Sasykkol": "Сасыкколь",
    "North Aral Sea": "Арал",
    "South Aral Sea": "Арал",
}


def perp_distance(point, start, end):
    px, py = point
    ax, ay = start
    bx, by = end
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def simplify(points, tolerance):
    if len(points) < 3:
        return points
    index, best = 0, 0.0
    for i in range(1, len(points) - 1):
        distance = perp_distance(points[i], points[0], points[-1])
        if distance > best:
            index, best = i, distance
    if best <= tolerance:
        return [points[0], points[-1]]
    left = simplify(points[: index + 1], tolerance)
    right = simplify(points[index:], tolerance)
    return left[:-1] + right


def ring_area(ring):
    total = 0.0
    for i in range(len(ring)):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % len(ring)]
        total += x1 * y2 - x2 * y1
    return abs(total / 2)


def inside(point):
    return LON0 - 0.4 <= point[0] <= LON1 + 0.4 and LAT0 - 0.4 <= point[1] <= LAT1 + 0.4


def clip_line(points):
    """Разрезает линию по рамке карты: остаются только куски внутри рамки."""
    runs, current = [], []
    for point in points:
        if inside(point):
            current.append(point)
        elif current:
            if len(current) > 1:
                runs.append(current)
            current = []
    if len(current) > 1:
        runs.append(current)
    return runs


def rings_of(geometry):
    if geometry["type"] == "Polygon":
        return [geometry["coordinates"][0]]
    if geometry["type"] == "MultiPolygon":
        return [polygon[0] for polygon in geometry["coordinates"]]
    return []


def lines_of(geometry):
    if geometry["type"] == "LineString":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiLineString":
        return geometry["coordinates"]
    return []


def fmt(value):
    return f"{value:.2f}".rstrip("0").rstrip(".")


def to_rust_ring(ring):
    return " ".join(f"{fmt(x)},{fmt(y)}" for x, y in ring)


def wrap(name, description, rings):
    lines = "\n".join(f'    "{to_rust_ring(ring)}",' for ring in rings)
    return f"/// {description}\npub const {name}: &[&str] = &[\n{lines}\n];\n"


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        return 1
    kz_path, rivers_path, lakes_path = sys.argv[1:4]
    out_path = sys.argv[4] if len(sys.argv) > 4 else "crates/kontur-core/src/basemap_data.rs"

    regions = []
    for feature in json.load(open(kz_path, encoding="utf-8"))["features"]:
        for ring in rings_of(feature["geometry"]):
            ring = simplify(ring, 0.09)
            if len(ring) >= 3 and ring_area(ring) > 0.08:
                regions.append(ring)

    rivers = []
    for feature in json.load(open(rivers_path, encoding="utf-8"))["features"]:
        if feature["properties"].get("name") not in RIVERS:
            continue
        for line in lines_of(feature["geometry"]):
            for run in clip_line(line):
                run = simplify(run, 0.05)
                if len(run) >= 2:
                    rivers.append(run)

    lakes = []
    for feature in json.load(open(lakes_path, encoding="utf-8"))["features"]:
        if feature["properties"].get("name") not in LAKES:
            continue
        for ring in rings_of(feature["geometry"]):
            if not any(inside(point) for point in ring):
                continue
            ring = simplify(ring, 0.04)
            if len(ring) >= 3 and ring_area(ring) > 0.03:
                lakes.append(ring)

    header = (
        "// ВНИМАНИЕ: файл сгенерирован tools/build-basemap.py. Не редактировать вручную.\n"
        "// Границы областей: GADM 3.6 (open-data-kazakhstan/geo-boundaries-kz).\n"
        "// Реки и озёра: Natural Earth 1:10m. Обе базы — public domain.\n"
        "// Формат строки: \"lon,lat lon,lat ...\", координаты в градусах.\n\n"
    )
    text = header
    text += wrap("KZ_REGIONS", "Границы областей Казахстана.", regions)
    text += "\n"
    text += wrap("KZ_RIVERS", "Крупные реки Казахстана.", rivers)
    text += "\n"
    text += wrap("KZ_LAKES", "Крупные озёра и моря Казахстана.", lakes)
    open(out_path, "w", encoding="utf-8").write(text)
    print(f"областей: {len(regions)} контуров, рек: {len(rivers)}, озёр: {len(lakes)}")
    print(f"записано {out_path}: {len(text.encode('utf-8')) / 1024:.1f} КБ")
    return 0


if __name__ == "__main__":
    sys.exit(main())
