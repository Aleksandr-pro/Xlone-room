//! Нечёткое сопоставление импортированных треков с кандидатами из открытых
//! каталогов. Учитывает название, исполнителя, длительность, транслитерацию
//! и «шумные» пометки вроде (Remastered) / [Official Video].

use crate::model::Track;
use crate::text::{normalize, similarity, transliterate};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum MatchStatus {
    Exact,
    Likely,
    None,
}

impl MatchStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            MatchStatus::Exact => "exact",
            MatchStatus::Likely => "likely",
            MatchStatus::None => "none",
        }
    }
}

const EXACT_THRESHOLD: f64 = 0.82;
const LIKELY_THRESHOLD: f64 = 0.58;

pub fn score_candidate(
    title: &str,
    artist: &str,
    duration_ms: i64,
    candidate: &Track,
) -> f64 {
    let title_score = similarity(title, &candidate.title);

    let artist_score = if artist.trim().is_empty() {
        // Нет исполнителя в источнике — не наказываем кандидата, но и не хвалим.
        if candidate.artist.trim().is_empty() {
            0.55
        } else {
            0.72
        }
    } else if candidate.artist.trim().is_empty() {
        0.45
    } else {
        let direct = similarity(artist, &candidate.artist);
        // Иногда исполнитель «спрятан» в названии: «Кино - Группа крови».
        let combined = similarity(
            &format!("{} {}", artist, title),
            &format!("{} {}", candidate.artist, candidate.title),
        );
        direct.max(combined * 0.9)
    };

    let duration_score = if duration_ms > 0 && candidate.duration_ms > 0 {
        let diff = (duration_ms - candidate.duration_ms).abs() as f64;
        (1.0 - diff / 25_000.0).clamp(0.0, 1.0)
    } else {
        0.7
    };

    let mut total = 0.55 * title_score + 0.30 * artist_score + 0.15 * duration_score;

    // Точное совпадение нормализованных названий — сильный сигнал.
    if !title.is_empty() && normalize(title) == normalize(&candidate.title) {
        total += 0.08;
    }
    // Транслит-совпадение исполнителя.
    if !artist.trim().is_empty()
        && normalize(&transliterate(artist)) == normalize(&transliterate(&candidate.artist))
    {
        total += 0.03;
    }
    // Сначала «насыщаем» до 1.0, и только потом штрафуем превью: иначе оба
    // кандидата упираются в 1.0 и полный трек не выигрывает у 30-секундного.
    let saturated = total.clamp(0.0, 1.0);
    let adjusted = if candidate.preview {
        saturated - 0.04
    } else {
        saturated
    };
    adjusted.clamp(0.0, 1.0)
}

pub fn best_match(
    title: &str,
    artist: &str,
    duration_ms: i64,
    candidates: &[Track],
) -> (Option<usize>, f64, MatchStatus) {
    let mut best_index: Option<usize> = None;
    let mut best_score = 0.0f64;
    for (index, candidate) in candidates.iter().enumerate() {
        let score = score_candidate(title, artist, duration_ms, candidate);
        if score > best_score {
            best_score = score;
            best_index = Some(index);
        }
    }
    let status = if best_score >= EXACT_THRESHOLD {
        MatchStatus::Exact
    } else if best_score >= LIKELY_THRESHOLD {
        MatchStatus::Likely
    } else {
        MatchStatus::None
    };
    if status == MatchStatus::None {
        (None, best_score, status)
    } else {
        (best_index, best_score, status)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(title: &str, artist: &str, duration_ms: i64) -> Track {
        Track {
            title: title.into(),
            artist: artist.into(),
            duration_ms,
            ..Default::default()
        }
    }

    #[test]
    fn matches_exact_with_noise() {
        let candidates = vec![
            track("Come As You Are", "Nirvana", 219_000),
            track("Smells Like Teen Spirit (Remastered 2011)", "Nirvana", 301_000),
        ];
        let (index, score, status) =
            best_match("Smells Like Teen Spirit", "Nirvana", 301_000, &candidates);
        assert_eq!(index, Some(1));
        assert!(score > 0.9, "score = {score}");
        assert_eq!(status, MatchStatus::Exact);
    }

    #[test]
    fn matches_transliterated_artist() {
        let candidates = vec![track("Gruppa Krovi", "Kino", 285_000)];
        let (index, _, status) = best_match("Группа крови", "Кино", 285_000, &candidates);
        assert_eq!(index, Some(0));
        assert!(status != MatchStatus::None);
    }

    #[test]
    fn rejects_wrong_track() {
        let candidates = vec![track("Wonderwall", "Oasis", 258_000)];
        let (index, _, status) = best_match("Smells Like Teen Spirit", "Nirvana", 301_000, &candidates);
        assert_eq!(index, None);
        assert_eq!(status, MatchStatus::None);
    }

    #[test]
    fn prefers_full_track_over_preview() {
        let mut preview = track("Blinding Lights", "The Weeknd", 200_000);
        preview.preview = true;
        let candidates = vec![preview, track("Blinding Lights", "The Weeknd", 200_000)];
        let (index, _, _) = best_match("Blinding Lights", "The Weeknd", 200_000, &candidates);
        assert_eq!(index, Some(1));
    }
}
