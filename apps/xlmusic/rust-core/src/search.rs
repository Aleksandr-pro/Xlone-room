//! Открытый поиск: ранжирование результатов из разных каталогов и склейка
//! дубликатов (один и тот же трек из Audius, Archive и iTunes — один результат).

use crate::model::Track;
use crate::text::{normalize, similarity};

const SOURCE_WEIGHT_AUDIUS: f64 = 1.0;
const SOURCE_WEIGHT_ARCHIVE: f64 = 0.96;
const SOURCE_WEIGHT_ITUNES: f64 = 0.92;
const SOURCE_WEIGHT_DEEZER: f64 = 0.9;

fn source_weight(source: &str) -> f64 {
    match source {
        "audius" => SOURCE_WEIGHT_AUDIUS,
        "archive" => SOURCE_WEIGHT_ARCHIVE,
        "itunes" => SOURCE_WEIGHT_ITUNES,
        "deezer" => SOURCE_WEIGHT_DEEZER,
        _ => 0.85,
    }
}

pub fn score_track(query: &str, track: &Track) -> f64 {
    let query_normalized = normalize(query);
    if query_normalized.is_empty() {
        return 0.5;
    }
    let title_score = similarity(query, &track.title);
    let artist_score = similarity(query, &track.artist);
    let combined_score = similarity(query, &format!("{} {}", track.artist, track.title));

    let query_tokens: Vec<String> = query_normalized.split_whitespace().map(|t| t.to_string()).collect();
    let haystack = normalize(&format!("{} {} {}", track.title, track.artist, track.album));
    let matched_tokens = query_tokens
        .iter()
        .filter(|token| haystack.contains(&token[..]))
        .count();
    let token_ratio = if query_tokens.is_empty() {
        0.0
    } else {
        matched_tokens as f64 / query_tokens.len() as f64
    };

    let popularity = if track.play_count > 0 {
        (track.play_count as f64).min(100_000.0).ln() / 11.5
    } else {
        0.0
    };

    let mut score = 0.34 * title_score
        + 0.22 * artist_score
        + 0.26 * combined_score
        + 0.12 * token_ratio
        + 0.06 * popularity;
    score *= source_weight(&track.source);
    if track.preview {
        score *= 0.94;
    }
    score.clamp(0.0, 1.0)
}

/// Ранжирует и склеивает результаты, сохраняя порядок по убыванию релевантности.
pub fn rank(query: &str, items: &[Track]) -> Vec<(Track, f64)> {
    let mut scored: Vec<(Track, f64)> = items
        .iter()
        .map(|track| (track.clone(), score_track(query, track)))
        .collect();

    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    if !query.trim().is_empty() {
        scored.retain(|(_, score)| *score >= 0.2);
    }

    let mut result: Vec<(Track, f64)> = Vec::new();
    let mut keys: Vec<String> = Vec::new();
    for (track, score) in scored {
        let key = track.dedupe_key();
        if let Some(position) = keys.iter().position(|existing| existing == &key) {
            // Дубликат: оставляем более релевантный, но повышаем его вес —
            // трек есть в нескольких каталогах, значит он «живой».
            if score > result[position].1 {
                result[position] = (track, score);
            }
            let boosted = (result[position].1 + 0.03).min(1.0);
            result[position].1 = boosted;
            continue;
        }
        keys.push(key);
        result.push((track, score));
    }
    result.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    result
}

/// Подсказки «возможно, вы искали» — схожие названия из уже показанных треков.
pub fn suggestions(query: &str, items: &[Track], limit: usize) -> Vec<String> {
    let mut scored: Vec<(String, f64)> = Vec::new();
    for track in items {
        let label = if track.artist.is_empty() {
            track.title.clone()
        } else {
            format!("{} — {}", track.artist, track.title)
        };
        let score = similarity(query, &label);
        if score > 0.35 && !scored.iter().any(|(existing, _)| existing == &label) {
            scored.push((label, score));
        }
    }
    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    scored.into_iter().take(limit).map(|(label, _)| label).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(id: &str, source: &str, title: &str, artist: &str) -> Track {
        Track {
            id: id.into(),
            source: source.into(),
            source_id: id.into(),
            title: title.into(),
            artist: artist.into(),
            ..Default::default()
        }
    }

    #[test]
    fn ranks_by_relevance() {
        let items = vec![
            track("1", "audius", "Some Other Song", "Random"),
            track("2", "audius", "Blinding Lights", "The Weeknd"),
            track("3", "archive", "Blinding Lights (Cover)", "Jazz Ensemble"),
        ];
        let ranked = rank("blinding lights", &items);
        assert_eq!(ranked[0].0.id, "2");
    }

    #[test]
    fn merges_cross_source_duplicates() {
        let items = vec![
            track("1", "audius", "Only Time", "Enya"),
            track("2", "itunes", "Only Time", "Enya"),
            // Трек другого артиста с похожим названием не должен склеиться.
            track("3", "archive", "Only Time", "The Sax Players"),
        ];
        let ranked = rank("only time", &items);
        assert_eq!(ranked.len(), 1, "дубликаты из разных каталогов склеиваются");
        // Побеждает Audius: у него полный трек и максимальный вес источника.
        assert_eq!(ranked[0].0.source, "audius");
        assert_eq!(ranked[0].0.id, "1");

        // Нерелевантные результаты для запроса отфильтровываются целиком.
        let noise = vec![
            track("1", "audius", "Only Time", "Enya"),
            track("2", "archive", "Orinoco Flow", "Enya"),
        ];
        let filtered = rank("only time", &noise);
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].0.id, "1");
    }

    #[test]
    fn empty_query_keeps_everything() {
        let items = vec![
            track("1", "audius", "A", "x"),
            track("2", "audius", "B", "y"),
        ];
        assert_eq!(rank("", &items).len(), 2);
    }
}
