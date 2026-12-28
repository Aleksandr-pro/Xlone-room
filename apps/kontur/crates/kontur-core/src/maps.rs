//! Контуры карт: разбор геометрии Natural Earth и перевод в доли карты.

use crate::catalog::MapKind;
use crate::json::{arr, n, Value};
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

/// Контуры карты в долях рабочего поля: массив колец, кольцо — массив [x, y].
pub fn geometry_json(map: MapKind) -> Value {
    let source = match map {
        MapKind::Kazakhstan => KAZAKHSTAN,
        MapKind::World => WORLD,
    };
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
    fn parse_ring_skips_broken_pairs() {
        assert_eq!(parse_ring("1,2 3,x 4,5"), vec![(1.0, 2.0), (4.0, 5.0)]);
        assert!(parse_ring("").is_empty());
    }
}
