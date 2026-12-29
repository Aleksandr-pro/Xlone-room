//! Открытый поиск: ранжирование результатов из разных каталогов и склейка
//! дубликатов (один и тот же трек из Audius, Archive и iTunes — один результат).

use crate::model::Track;
use crate::text::{normalize, similarity, transliterate};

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
        // Порог низкий намеренно: точное попадание из Deezer/iTunes — это уже
        // превью с меньшим весом, и раньше оно отсекалось как «нерелевантное».
        scored.retain(|(_, score)| *score >= 0.12);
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

// ----------------------------------------------------------- расширение

/// Вариант запроса: исходный, без «шумовых» слов, транслит, слова местами.
#[derive(Debug, Clone)]
pub struct Variant {
    pub query: String,
    pub kind: &'static str,
}

fn push_variant(out: &mut Vec<Variant>, query: &str, kind: &'static str) {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return;
    }
    let key = normalize(trimmed);
    if key.is_empty() {
        return;
    }
    if out.iter().any(|item| normalize(&item.query) == key) {
        return;
    }
    out.push(Variant {
        query: trimmed.to_string(),
        kind,
    });
}

/// Разворачивает запрос: «Кино — Группа крови» → ещё и латиницу, и «без шума».
/// Это и есть «догадка» открытого поиска: человек пишет по-русски, а каталоги
/// хранят латиницу — ядро пробует оба варианта и склеивает результаты.
pub fn expand(query: &str) -> Vec<Variant> {
    let mut out: Vec<Variant> = Vec::new();
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return out;
    }
    push_variant(&mut out, trimmed, "original");

    let normalized = normalize(trimmed);
    if !normalized.is_empty() {
        push_variant(&mut out, &normalized, "clean");
    }

    let latin = transliterate(trimmed);
    if latin != trimmed {
        push_variant(&mut out, &latin, "translit");
    }
    let latin_clean = transliterate(&normalized);
    if latin_clean != latin {
        push_variant(&mut out, &latin_clean, "translit");
    }

    for separator in [" - ", " — ", " – ", " | "] {
        if let Some(position) = trimmed.find(separator) {
            let left = trimmed[..position].trim();
            let right = trimmed[position + separator.len()..].trim();
            if !left.is_empty() && !right.is_empty() {
                push_variant(&mut out, &format!("{} {}", right, left), "swap");
                push_variant(&mut out, &format!("{} {}", transliterate(left), transliterate(right)), "translit");
            }
            break;
        }
    }

    out.truncate(5);
    out
}

/// Причины, по которым трек попал в выдачу: интерфейс показывает их плашками.
pub fn explain(query: &str, track: &Track) -> Vec<&'static str> {
    let mut reasons: Vec<&'static str> = Vec::new();
    let query_norm = normalize(query);
    if query_norm.is_empty() {
        return reasons;
    }
    let title_norm = normalize(&track.title);
    let artist_norm = normalize(&track.artist);

    if !title_norm.is_empty() && title_norm == query_norm {
        reasons.push("exact");
    }

    let query_latin = normalize(&transliterate(&query_norm));
    let title_latin = normalize(&transliterate(&title_norm));
    let artist_latin = normalize(&transliterate(&artist_norm));
    let transliterated_match = (!title_latin.is_empty() && title_latin.contains(query_latin.as_str()))
        || (!artist_latin.is_empty() && artist_latin.contains(query_latin.as_str()));
    if query_latin != query_norm && transliterated_match {
        reasons.push("translit");
    }

    let tokens: Vec<&str> = query_norm.split_whitespace().collect();
    if !artist_norm.is_empty()
        && !tokens.is_empty()
        && tokens.iter().all(|token| artist_norm.contains(token))
        && !reasons.contains(&"exact")
    {
        reasons.push("artist");
    }

    if track.preview {
        reasons.push("preview");
    } else if !track.stream_url.is_empty() || track.source == "audius" || track.source == "archive" {
        reasons.push("full");
    }
    reasons.truncate(3);
    reasons
}

/// Локальные подсказки: что уже есть в библиотеке и как формулировали раньше.
pub fn suggest_local(
    query: &str,
    library: &[Track],
    recent: &[String],
    limit: usize,
) -> (Vec<(Track, f64)>, Vec<String>) {
    let mut tracks: Vec<(Track, f64)> = Vec::new();
    let mut queries: Vec<String> = Vec::new();
    let trimmed = query.trim();
    if trimmed.is_empty() {
        for item in recent.iter().take(limit) {
            if !queries.iter().any(|existing| existing.eq_ignore_ascii_case(item)) {
                queries.push(item.clone());
            }
        }
        return (tracks, queries);
    }

    for track in library {
        let title_score = similarity(trimmed, &track.title);
        let artist_score = similarity(trimmed, &track.artist);
        let label = format!("{} {}", track.artist, track.title);
        let combined = similarity(trimmed, &label);
        let score = title_score.max(artist_score * 0.9).max(combined);
        if score >= 0.45 {
            tracks.push((track.clone(), score));
        }
    }
    tracks.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    tracks.truncate(limit);

    let lower = trimmed.to_lowercase();
    for item in recent {
        if queries.len() >= limit {
            break;
        }
        if item.to_lowercase().contains(lower.as_str()) && !queries.iter().any(|existing| existing.eq_ignore_ascii_case(item)) {
            queries.push(item.clone());
        }
    }
    for (track, _) in tracks.iter().take(limit) {
        if queries.len() >= limit * 2 {
            break;
        }
        let completion = if track.artist.is_empty() {
            track.title.clone()
        } else {
            format!("{} — {}", track.artist, track.title)
        };
        if !queries.iter().any(|existing| existing.eq_ignore_ascii_case(&completion)) {
            queries.push(completion);
        }
    }
    (tracks, queries)
}

/// Фильтры выдачи, которые приходят из интерфейса.
#[derive(Debug, Clone, Copy, Default)]
pub struct RankFilters {
    pub full_only: bool,
    pub min_duration_ms: i64,
}

/// Ранжирование с фильтрами: «только полные треки», «длиннее N секунд».
pub fn rank_filtered(query: &str, items: &[Track], filters: RankFilters) -> Vec<(Track, f64)> {
    let filtered: Vec<Track> = items
        .iter()
        .filter(|track| {
            if filters.full_only && track.preview {
                return false;
            }
            if filters.min_duration_ms > 0
                && track.duration_ms > 0
                && track.duration_ms < filters.min_duration_ms
            {
                return false;
            }
            true
        })
        .cloned()
        .collect();
    rank(query, &filtered)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(title: &str, artist: &str, duration_ms: i64) -> Track {
        Track {
            id: format!("audius:{title}"),
            source: "audius".into(),
            source_id: title.into(),
            title: title.into(),
            artist: artist.into(),
            duration_ms,
            ..Default::default()
        }
    }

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
            track("3", "archive", "Orinoco Flow", "Enya"),
        ];
        let ranked = rank("only time", &items);
        assert_eq!(ranked.len(), 1, "дубликаты склеиваются, нерелевантное отсекается");
        // Побеждает Audius: полный трек и максимальный вес источника.
        assert_eq!(ranked[0].0.id, "1");
        assert_eq!(ranked[0].0.source, "audius");
    }


    #[test]
    fn expands_cyrillic_query() {
        let variants = expand("Кино — Группа крови");
        assert_eq!(variants[0].kind, "original");
        assert!(variants
            .iter()
            .any(|variant| variant.kind == "translit" && variant.query.to_lowercase().contains("kino")));
        assert!(variants.iter().any(|variant| variant.kind == "swap"));
        let mut keys: Vec<String> = variants.iter().map(|variant| normalize(&variant.query)).collect();
        keys.sort();
        keys.dedup();
        assert_eq!(keys.len(), variants.len(), "варианты не должны дублироваться");
    }

    #[test]
    fn explains_transliterated_track() {
        let mut item = sample("Gruppa Krovi", "Kino", 285_000);
        item.stream_url = "https://example.com/stream".into();
        let reasons = explain("Группа крови", &item);
        assert!(reasons.contains(&"translit"), "reasons = {reasons:?}");
        assert!(reasons.contains(&"full"));
    }

    #[test]
    fn preview_from_deezer_keeps_exact_artist_match() {
        let mut track = sample("Плачу", "Мэддисон", 180_000);
        track.source = "deezer".into();
        track.preview = true;
        let ranked = rank("Мэддисон", &[track]);
        assert_eq!(ranked.len(), 1, "точное попадание по исполнителю не должно отсекаться порогом");
        assert!(ranked[0].1 > 0.12);
    }

    #[test]
    fn empty_query_keeps_every_item_for_fallback() {
        let items = vec![
            sample("A", "Artist One", 200_000),
            sample("B", "Artist Two", 210_000),
            sample("C", "Artist Three", 220_000),
        ];
        assert_eq!(rank("", &items).len(), 3);
    }

    #[test]
    fn filters_previews_and_short_tracks() {
        let mut preview = sample("Only Time", "Enya", 30_000);
        preview.preview = true;
        let items = vec![sample("Only Time", "Enya", 211_000), preview];
        let full = rank_filtered(
            "only time",
            &items,
            RankFilters {
                full_only: true,
                min_duration_ms: 0,
            },
        );
        assert_eq!(full.len(), 1);
        assert!(!full[0].0.preview);

        let longer = rank_filtered(
            "only time",
            &items,
            RankFilters {
                full_only: false,
                min_duration_ms: 120_000,
            },
        );
        assert_eq!(longer.len(), 1);
    }

    #[test]
    fn suggests_local_tracks_and_queries() {
        let mut item = sample("Группа крови", "Кино", 285_000);
        item.id = "local:1".into();
        let library = vec![item];
        let recent = vec!["kino live".to_string(), "nirvana".to_string()];
        let (tracks, queries) = suggest_local("kino", &library, &recent, 5);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].0.id, "local:1");
        assert!(queries.iter().any(|query| query.as_str() == "kino live"));
        assert!(queries.iter().any(|query| query.contains("Кино")));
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

/// Совпадает ли исполнитель трека с запрошенным именем — с учётом транслита
/// (Кино / Kino), порядка слов и частичного вхождения.
pub fn artist_matches(name: &str, artist: &str) -> bool {
    let wanted = normalize(name);
    let have = normalize(artist);
    if wanted.is_empty() || have.is_empty() {
        return false;
    }
    if wanted == have {
        return true;
    }
    let wanted_latin = normalize(&transliterate(&wanted));
    let have_latin = normalize(&transliterate(&have));
    if wanted_latin == have_latin {
        return true;
    }
    let shorter = wanted.len().min(have.len());
    if shorter >= 3 && (have.contains(&wanted) || wanted.contains(&have)) {
        return true;
    }
    let shorter_latin = wanted_latin.len().min(have_latin.len());
    if shorter_latin >= 3 && (have_latin.contains(&wanted_latin) || wanted_latin.contains(&have_latin)) {
        return true;
    }
    // «Кино» и «Виктор Цой» — не одно и то же, но «Miyagi» и «Miyagi & Andy Panda» — да:
    // сравниваем токены имени с токенами исполнителя.
    let have_tokens: Vec<&str> = have.split_whitespace().collect();
    let wanted_tokens: Vec<String> = wanted.split_whitespace().map(|t| t.to_string()).collect();
    !wanted_tokens.is_empty()
        && wanted_tokens.iter().all(|token| {
            token.len() >= 3 && have_tokens.iter().any(|part| part.contains(token.as_str()))
        })
}

/// Треки конкретного исполнителя из общего пула выдачи, отсортированные по весу.
pub fn artist_tracks(name: &str, items: &[Track], limit: usize) -> (Vec<(Track, f64)>, Vec<String>) {
    let mut aliases: Vec<String> = Vec::new();
    let wanted = name.trim().to_string();
    if !wanted.is_empty() && !aliases.contains(&wanted) {
        aliases.push(wanted.clone());
    }
    let latin = transliterate(&wanted);
    if !latin.is_empty() && normalize(&latin) != normalize(&wanted) && !aliases.contains(&latin) {
        aliases.push(latin.clone());
    }

    let mut scored: Vec<(Track, f64)> = items
        .iter()
        .filter(|track| artist_matches(&wanted, &track.artist) || artist_matches(&latin, &track.artist))
        .map(|track| (track.clone(), score_track(&wanted, track)))
        .collect();
    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(limit);
    (scored, aliases)
}

#[cfg(test)]
mod artist_tests {
    use super::*;
    use crate::model::Track;

    fn track(artist: &str, title: &str) -> Track {
        let mut item = Track::default();
        item.id = format!("{}-{}", artist, title);
        item.artist = artist.to_string();
        item.title = title.to_string();
        item.source = "deezer".into();
        item
    }

    #[test]
    fn matches_transliterated_artist() {
        assert!(artist_matches("Кино", "Kino"));
        assert!(artist_matches("Kino", "Кино"));
        assert!(artist_matches("Скриптонит", "Skriptonit"));
        assert!(!artist_matches("Кино", "Сплин"));
    }

    #[test]
    fn matches_partial_and_token_names() {
        assert!(artist_matches("Miyagi", "Miyagi & Andy Panda"));
        assert!(artist_matches("мэддисон", "Мэддисон"));
        assert!(!artist_matches("a", "Мэддисон"));
    }

    #[test]
    fn artist_tracks_filters_and_orders() {
        let items = vec![
            track("Мэддисон", "Плачу"),
            track("Инстасамка", "За деньги да"),
            track("Кино", "Группа крови"),
            track("Kino", "Zvezda po imeni Solntse"),
        ];
        let (found, aliases) = artist_tracks("Кино", &items, 10);
        assert_eq!(found.len(), 2);
        assert!(aliases.iter().any(|alias| alias.as_str() == "Кино"));
        assert!(aliases.iter().any(|alias| alias.as_str() == "Kino"));
        assert!(found.iter().all(|(item, _)| item.artist != "Инстасамка"));
    }
}
