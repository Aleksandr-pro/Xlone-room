//! Операции над плейлистами: сортировка, дедупликация, перестановка,
//! объединение, статистика и экспорт (M3U / CSV / текст).

use crate::json::{arr, num, obj, s, Value};
use crate::model::Track;

pub fn sort_tracks(tracks: &[Track], key: &str, descending: bool) -> Vec<Track> {
    let mut sorted: Vec<Track> = tracks.to_vec();
    sorted.sort_by(|a, b| {
        let ordering = match key {
            "artist" => a.artist.to_lowercase().cmp(&b.artist.to_lowercase()),
            "album" => a.album.to_lowercase().cmp(&b.album.to_lowercase()),
            "duration" | "durationMs" => a.duration_ms.cmp(&b.duration_ms),
            "added" | "addedAt" => a.added_at.cmp(&b.added_at),
            "plays" | "playCount" => a.play_count.cmp(&b.play_count),
            "source" => a.source.cmp(&b.source),
            "year" => a.year.cmp(&b.year),
            _ => a.title.to_lowercase().cmp(&b.title.to_lowercase()),
        };
        if descending {
            ordering.reverse()
        } else {
            ordering
        }
    });
    sorted
}

/// Умная дедупликация: сравнивает не только точные ключи, но и «похожие»
/// треки («Groupa Krovi» / «Группа крови (Remaster)»). Сравнение идёт внутри
/// ведра по первой букве нормализованного названия, чтобы не терять скорость
/// на больших библиотеках.
pub fn dedupe(tracks: &[Track]) -> (Vec<Track>, usize) {
    let mut buckets: Vec<(char, Vec<Track>)> = Vec::new();
    let mut kept: Vec<Track> = Vec::new();

    for track in tracks {
        let normalized_title = crate::text::transliterate(&crate::text::normalize(&track.title));
        let bucket_key = normalized_title.chars().next().unwrap_or('_');
        let position = buckets.iter().position(|(key, _)| *key == bucket_key);
        let bucket_index = match position {
            Some(index) => index,
            None => {
                buckets.push((bucket_key, Vec::new()));
                buckets.len() - 1
            }
        };

        let is_duplicate = buckets[bucket_index].1.iter().any(|existing| {
            let title_score = crate::text::similarity(&track.title, &existing.title);
            if title_score < 0.80 {
                return false;
            }
            if track.artist.trim().is_empty() || existing.artist.trim().is_empty() {
                return true;
            }
            crate::text::similarity(&track.artist, &existing.artist) >= 0.72
        });

        if is_duplicate {
            continue;
        }
        buckets[bucket_index].1.push(track.clone());
        kept.push(track.clone());
    }

    let removed = tracks.len() - kept.len();
    (kept, removed)
}

pub fn reorder(tracks: &[Track], from: usize, to: usize) -> Vec<Track> {
    let mut items: Vec<Track> = tracks.to_vec();
    if from >= items.len() || to >= items.len() || from == to {
        return items;
    }
    let item = items.remove(from);
    items.insert(to, item);
    items
}

pub fn stats(tracks: &[Track]) -> Value {
    let total_ms: i64 = tracks.iter().map(|track| track.duration_ms).sum();
    let mut artist_counts: Vec<(String, i64)> = Vec::new();
    let mut source_counts: Vec<(String, i64)> = Vec::new();
    for track in tracks {
        let artist = if track.artist.is_empty() {
            "Неизвестный".to_string()
        } else {
            track.artist.clone()
        };
        match artist_counts.iter_mut().find(|(name, _)| name == &artist) {
            Some(slot) => slot.1 += 1,
            None => artist_counts.push((artist, 1)),
        }
        let source = if track.source.is_empty() {
            "unknown".to_string()
        } else {
            track.source.clone()
        };
        match source_counts.iter_mut().find(|(name, _)| name == &source) {
            Some(slot) => slot.1 += 1,
            None => source_counts.push((source, 1)),
        }
    }
    artist_counts.sort_by(|a, b| b.1.cmp(&a.1));
    let top_artists: Vec<Value> = artist_counts
        .iter()
        .take(5)
        .map(|(name, count)| {
            obj(vec![
                ("name", s(name)),
                ("count", num(*count as f64)),
            ])
        })
        .collect();
    let by_source: Vec<Value> = source_counts
        .iter()
        .map(|(name, count)| {
            obj(vec![
                ("source", s(name)),
                ("count", num(*count as f64)),
            ])
        })
        .collect();
    let previews = tracks.iter().filter(|track| track.preview).count();
    obj(vec![
        ("count", num(tracks.len() as f64)),
        ("totalMs", num(total_ms as f64)),
        ("avgMs", num(if tracks.is_empty() {
            0.0
        } else {
            total_ms as f64 / tracks.len() as f64
        })),
        ("previews", num(previews as f64)),
        ("topArtists", arr(top_artists)),
        ("bySource", arr(by_source)),
    ])
}

pub fn merged(lists: &[Vec<Track>]) -> Vec<Track> {
    let mut all: Vec<Track> = Vec::new();
    for list in lists {
        all.extend(list.iter().cloned());
    }
    let (deduped, _) = dedupe(&all);
    deduped
}

pub fn export_m3u(name: &str, tracks: &[Track]) -> String {
    let mut out = String::from("#EXTM3U\n");
    out.push_str(&format!("#PLAYLIST:{}\n", name));
    for track in tracks {
        let seconds = track.duration_ms / 1000;
        out.push_str(&format!("#EXTINF:{},{} - {}\n", seconds, track.artist, track.title));
        if !track.stream_url.is_empty() {
            out.push_str(&track.stream_url);
        } else {
            out.push_str(&format!(
                "xlmusic://{}/{}",
                track.source, track.source_id
            ));
        }
        out.push('\n');
    }
    out
}

pub fn export_csv(tracks: &[Track]) -> String {
    let mut out = String::from("Artist,Title,Album,Duration,Source,Stream\n");
    for track in tracks {
        out.push_str(&format!(
            "{},{},{},{},{},{}\n",
            csv_field(&track.artist),
            csv_field(&track.title),
            csv_field(&track.album),
            track.duration_ms / 1000,
            csv_field(&track.source),
            csv_field(&track.stream_url)
        ));
    }
    out
}

fn csv_field(value: &str) -> String {
    let cleaned = value.replace('"', "'");
    if cleaned.contains(',') || cleaned.contains('\n') {
        format!("\"{}\"", cleaned)
    } else {
        cleaned
    }
}

pub fn export_text(tracks: &[Track]) -> String {
    tracks
        .iter()
        .map(|track| {
            if track.artist.is_empty() {
                track.title.clone()
            } else {
                format!("{} - {}", track.artist, track.title)
            }
        })
        .collect::<Vec<String>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(id: &str, title: &str, artist: &str, duration_ms: i64) -> Track {
        Track {
            id: id.into(),
            title: title.into(),
            artist: artist.into(),
            duration_ms,
            ..Default::default()
        }
    }

    #[test]
    fn sorts_by_title_and_duration() {
        let items = vec![
            track("1", "b", "x", 300),
            track("2", "a", "y", 100),
            track("3", "c", "z", 200),
        ];
        let by_title = sort_tracks(&items, "title", false);
        assert_eq!(by_title[0].id, "2");
        let by_duration = sort_tracks(&items, "duration", true);
        assert_eq!(by_duration[0].id, "1");
    }

    #[test]
    fn dedupe_removes_noisy_duplicates() {
        let items = vec![
            track("1", "Groupa Krovi", "Kino", 285_000),
            track("2", "Группа крови (Remaster)", "Кино", 285_000),
            track("3", "Only Time", "Enya", 210_000),
        ];
        let (kept, removed) = dedupe(&items);
        assert_eq!(removed, 1);
        assert_eq!(kept.len(), 2);
    }

    #[test]
    fn reorders_items() {
        let items = vec![track("1", "a", "", 0), track("2", "b", "", 0), track("3", "c", "", 0)];
        let moved = reorder(&items, 0, 2);
        assert_eq!(moved[2].id, "1");
    }

    #[test]
    fn exports_m3u() {
        let items = vec![track("1", "Песня", "Кино", 285_000)];
        let text = export_m3u("Тест", &items);
        assert!(text.contains("#EXTM3U"));
        assert!(text.contains("Кино - Песня"));
    }
}
