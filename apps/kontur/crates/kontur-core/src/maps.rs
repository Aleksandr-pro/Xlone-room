//! Контуры карт: разбор геометрии Natural Earth и перевод в доли карты.

use crate::catalog::MapKind;
use crate::json::{arr, n, obj, s, Value};
use crate::basemap_data::{KZ_LAKES, KZ_REGIONS, KZ_RIVERS};
use crate::maps_data::{KAZAKHSTAN, WORLD};

fn parse_ring(text: &str) -> Vec<(f32, f32)> {
    let mut points = Vec::new();
    for pair in text.split_whitespace() {
        let mut parts = pair.split(',');
        let lon = parts.next().and_then(|v| v.parse::<f32>().ok());
        let lat = parts.next().and_then(|v| v.parse::<f32>().ok());
        if let (Some(lon), Some(lat)) = (lon, lat) {
            points.push((lon, lat));
        }
    }
    points
}

fn round4(value: f32) -> f64 {
    ((value * 10_000.0).round() / 10_000.0) as f64
}

/// Подписи на основе карты: что и где написано ещё до работы ученика.
const KZ_LABELS: &[(&str, f32, f32, &str)] = &[
    ("Каспийское море", 50.6, 43.4, "water"),
    ("Арал", 59.9, 45.2, "water"),
    ("Балхаш", 74.4, 46.4, "water"),
    ("Зайсан", 84.2, 47.9, "water"),
    ("Алаколь", 81.7, 46.1, "water"),
    ("Маркаколь", 85.7, 48.7, "water"),
    ("Тенгиз", 68.9, 50.4, "water"),
    ("Ертис", 82.4, 49.6, "river"),
    ("Есиль", 68.2, 52.0, "river"),
    ("Иле", 77.3, 44.5, "river"),
    ("Тобол", 63.4, 53.1, "river"),
    ("Жайык", 51.6, 48.9, "river"),
    ("Сырдария", 62.4, 44.7, "river"),
];

fn lines_json(map: MapKind, source: &[&str]) -> Value {
    let rings: Vec<Value> = source
        .iter()
        .map(|ring| {
            let points: Vec<Value> = parse_ring(ring)
                .into_iter()
                .map(|(lon, lat)| {
                    let (x, y) = map.project(lon, lat);
                    arr(vec![n(round4(x)), n(round4(y))])
                })
                .collect();
            arr(points)
        })
        .collect();
    arr(rings)
}

/// Контуры карты в долях рабочего поля: массив колец, кольцо — массив [x, y].
pub fn geometry_json(map: MapKind) -> Value {
    let source = match map {
        MapKind::Kazakhstan => KAZAKHSTAN,
        MapKind::World => WORLD,
    };
    lines_json(map, source)
}

/// Полная основа карты: контур, границы областей, реки, озёра и подписи.
pub fn map_json(map: MapKind) -> Value {
    let (regions, rivers, lakes, labels): (&[&str], &[&str], &[&str], Value) = match map {
        MapKind::Kazakhstan => {
            let labels = KZ_LABELS
                .iter()
                .map(|(text, lon, lat, kind)| {
                    let (x, y) = map.project(*lon, *lat);
                    obj(vec![("text", s(*text)), ("x", n(round4(x))), ("y", n(round4(y))), ("kind", s(*kind))])
                })
                .collect();
            (KZ_REGIONS, KZ_RIVERS, KZ_LAKES, arr(labels))
        }
        MapKind::World => (&[], &[], &[], arr(vec![])),
    };
    obj(vec![
        ("rings", geometry_json(map)),
        ("regions", lines_json(map, regions)),
        ("rivers", lines_json(map, rivers)),
        ("lakes", lines_json(map, lakes)),
        ("labels", labels),
    ])
}

pub fn point_count(map: MapKind) -> usize {
    let source = match map {
        MapKind::Kazakhstan => KAZAKHSTAN,
        MapKind::World => WORLD,
    };
    source.iter().map(|ring| parse_ring(ring).len()).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kazakhstan_has_outline() {
        let points = point_count(MapKind::Kazakhstan);
        assert!(points > 100, "контур Казахстана подозрительно короткий: {}", points);
        assert!(points < 1500, "контур Казахстана слишком тяжёлый: {}", points);
    }

    #[test]
    fn world_has_continents() {
        let value = geometry_json(MapKind::World);
        let rings = value.as_arr().unwrap();
        assert!(rings.len() >= 8, "контуров мира слишком мало: {}", rings.len());
        assert!(point_count(MapKind::World) < 6000);
    }

    #[test]
    fn coordinates_inside_unit_square() {
        for map in [MapKind::Kazakhstan, MapKind::World] {
            let rings = geometry_json(map);
            for ring in rings.as_arr().unwrap() {
                for point in ring.as_arr().unwrap() {
                    let pair = point.as_arr().unwrap();
                    let x = pair[0].as_f64().unwrap();
                    let y = pair[1].as_f64().unwrap();
                    assert!((0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y), "точка вне поля: {x},{y}");
                }
            }
        }
    }

    #[test]
    fn kazakhstan_has_regions_rivers_and_labels() {
        let value = map_json(MapKind::Kazakhstan);
        assert!(value.arr_of("regions").len() >= 12, "границы областей не попали в карту");
        assert!(value.arr_of("rivers").len() >= 5, "крупные реки не попали в карту");
        assert!(value.arr_of("lakes").len() >= 5, "озёра не попали в карту");
        let labels = value.arr_of("labels");
        assert!(labels.len() >= 10);
        assert!(labels.iter().any(|l| l.str_of("text") == Some("Балхаш")));
    }

    #[test]
    fn world_has_no_extra_layers() {
        let value = map_json(MapKind::World);
        assert!(value.arr_of("regions").is_empty());
        assert!(value.arr_of("rivers").is_empty());
        assert!(value.arr_of("labels").is_empty());
    }

    #[test]
    fn parse_ring_skips_broken_pairs() {
        assert_eq!(parse_ring("1,2 3,x 4,5"), vec![(1.0, 2.0), (4.0, 5.0)]);
        assert!(parse_ring("").is_empty());
    }
}
