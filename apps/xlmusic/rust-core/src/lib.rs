//! XLMusic core — сердце приложения.
//!
//! Ядро ничего не знает про Android и интерфейс: на вход приходит JSON-запрос,
//! на выход — JSON-ответ. Так одна и та же логика работает в нативном APK
//! (через JNI), в браузере (dev-превью) и в тестах.
//!
//! Что внутри:
//! * `text`      — нормализация, транслитерация RU<->LAT, похожесть строк;
//! * `import`    — разбор ссылок и выгрузок Spotify / Apple / Яндекс / VK / Deezer,
//!                 CSV (Exportify), JSON, M3U и простого текста;
//! * `matching`  — нечёткое сопоставление импортированных треков с каталогами;
//! * `playlists` — сортировка, дедупликация, объединение, статистика, экспорт;
//! * `mix`       — умные миксы, шаффл и очередь воспроизведения;
//! * `search`    — ранжирование и склейка результатов открытого поиска.

pub mod import;
pub mod json;
pub mod matching;
pub mod mix;
pub mod model;
pub mod playlists;
pub mod search;
pub mod text;
mod trends;

#[cfg(target_os = "android")]
mod jni_bridge;

use json::{arr, num, obj, s, Value};
use model::{tracks_to_value, Track};

pub const VERSION: &str = "1.0.0";

fn ok(result: Value) -> String {
    obj(vec![
        ("ok", Value::Bool(true)),
        ("version", s(VERSION)),
        ("result", result),
    ])
    .to_json()
}

fn fail(message: &str) -> String {
    obj(vec![
        ("ok", Value::Bool(false)),
        ("version", s(VERSION)),
        ("error", s(message)),
    ])
    .to_json()
}

fn extract_items(payload: &Value, key: &str) -> Vec<Track> {
    match payload.get(key) {
        Some(value) => model::tracks_from_value(value.as_arr()),
        None => Vec::new(),
    }
}

fn string_list(payload: &Value, key: &str) -> Vec<String> {
    match payload.get(key) {
        Some(value) => value
            .as_arr()
            .iter()
            .filter_map(|item| item.as_str().map(|text| text.to_string()))
            .collect(),
        None => Vec::new(),
    }
}

/// Точка входа: JSON-запрос → JSON-ответ.
pub fn dispatch(request: &str) -> String {
    let parsed = match json::parse(request) {
        Some(value) => value,
        None => return fail("Некорректный JSON-запрос"),
    };
    let cmd = parsed.get("cmd").map(|value| value.str_or("")).unwrap_or_default();
    let payload = parsed.get("payload").cloned().unwrap_or_else(Value::obj);

    match cmd.as_str() {
        "core.version" => ok(obj(vec![
            ("version", s(VERSION)),
            ("engine", s("rust")),
        ])),

        "text.normalize" => {
            let text = payload.get("text").map(|v| v.str_or("")).unwrap_or_default();
            let artist = payload.get("artist").map(|v| v.str_or("")).unwrap_or_default();
            ok(obj(vec![
                ("normalized", s(text::normalize(&text))),
                (
                    "transliterated",
                    s(text::transliterate(&text::normalize(&text))),
                ),
                ("artistNormalized", s(text::normalize(&artist))),
                ("similarity", num(text::similarity(&text, &artist))),
            ]))
        }

        "import.parse" => {
            let input = payload.get("input").map(|v| v.str_or("")).unwrap_or_default();
            let filename = payload
                .get("filename")
                .map(|v| v.str_or(""))
                .unwrap_or_default();
            let parsed_import = import::parse_input(&input, &filename);
            ok(parsed_import.to_value())
        }

        "import.match" => {
            let threshold = payload
                .get("threshold")
                .and_then(|v| v.as_f64())
                .unwrap_or(0.58);
            let entries = payload
                .get("tracks")
                .map(|value| value.as_arr().to_vec())
                .unwrap_or_default();
            let mut results: Vec<Value> = Vec::new();
            let mut exact = 0i64;
            let mut likely = 0i64;
            let mut none = 0i64;
            for (index, entry) in entries.iter().enumerate() {
                let title = entry.get("title").map(|v| v.str_or("")).unwrap_or_default();
                let artist = entry.get("artist").map(|v| v.str_or("")).unwrap_or_default();
                let duration = entry
                    .get("durationMs")
                    .map(|v| v.int_or(0))
                    .unwrap_or(0);
                let candidates = extract_items(entry, "candidates");
                let (best, score, status) =
                    matching::best_match(&title, &artist, duration, &candidates);
                let mut resolved_status = status;
                if score < threshold && resolved_status != matching::MatchStatus::None {
                    resolved_status = matching::MatchStatus::None;
                }
                match resolved_status {
                    matching::MatchStatus::Exact => exact += 1,
                    matching::MatchStatus::Likely => likely += 1,
                    matching::MatchStatus::None => none += 1,
                }
                let candidate_id = best
                    .and_then(|position| candidates.get(position))
                    .map(|track| track.id.clone())
                    .unwrap_or_default();
                results.push(obj(vec![
                    ("index", num(index as f64)),
                    ("best", num(best.map(|v| v as f64).unwrap_or(-1.0))),
                    ("score", num(score)),
                    ("status", s(resolved_status.as_str())),
                    ("candidateId", s(candidate_id)),
                ]));
            }
            ok(obj(vec![
                ("results", arr(results)),
                (
                    "summary",
                    obj(vec![
                        ("exact", num(exact as f64)),
                        ("likely", num(likely as f64)),
                        ("none", num(none as f64)),
                        ("total", num(entries.len() as f64)),
                    ]),
                ),
            ]))
        }

        "search.expand" => {
            let query = payload.get("query").map(|v| v.str_or("")).unwrap_or_default();
            let variants: Vec<Value> = search::expand(&query)
                .into_iter()
                .map(|variant| {
                    obj(vec![
                        ("query", s(variant.query)),
                        ("kind", s(variant.kind)),
                    ])
                })
                .collect();
            ok(obj(vec![
                ("variants", arr(variants)),
                ("transliterated", s(&text::transliterate(&query))),
            ]))
        }

        "search.suggest" => {
            let query = payload.get("query").map(|v| v.str_or("")).unwrap_or_default();
            let items = extract_items(&payload, "items");
            let recent = string_list(&payload, "recent");
            let limit = payload
                .get("limit")
                .map(|value| value.int_or(5).max(1) as usize)
                .unwrap_or(5);
            let (scored, queries) = search::suggest_local(&query, &items, &recent, limit);
            let tracks: Vec<Track> = scored.into_iter().map(|(track, _)| track).collect();
            ok(obj(vec![
                ("tracks", tracks_to_value(&tracks)),
                ("queries", arr(queries.into_iter().map(s).collect())),
            ]))
        }

        "search.rank" => {
            let query = payload.get("query").map(|v| v.str_or("")).unwrap_or_default();
            let items = extract_items(&payload, "items");
            let filters = payload
                .get("filters")
                .cloned()
                .unwrap_or_else(Value::obj);
            let rank_filters = search::RankFilters {
                full_only: filters.get("fullOnly").map(|v| v.bool_or(false)).unwrap_or(false),
                min_duration_ms: filters
                    .get("minDurationMs")
                    .map(|v| v.int_or(0))
                    .unwrap_or(0),
            };
            let explain = payload
                .get("explain")
                .map(|v| v.bool_or(true))
                .unwrap_or(true);
            let ranked = search::rank_filtered(&query, &items, rank_filters);
            let mut out: Vec<Value> = Vec::new();
            for (track, score) in &ranked {
                let mut value = track.to_value();
                value.set("score", num(*score));
                if explain {
                    value.set(
                        "why",
                        arr(search::explain(&query, track)
                            .into_iter()
                            .map(s)
                            .collect()),
                    );
                }
                out.push(value);
            }
            ok(obj(vec![
                ("items", arr(out)),
                ("total", num(ranked.len() as f64)),
                ("query", s(&query)),
                (
                    "suggestions",
                    arr(search::suggestions(&query, &items, 5)
                        .into_iter()
                        .map(s)
                        .collect()),
                ),
            ]))
        }

        "search.artist" => {
            let artist = payload.get("artist").map(|v| v.str_or("")).unwrap_or_default();
            let items = extract_items(&payload, "items");
            let limit = payload
                .get("limit")
                .map(|value| value.int_or(40).max(1) as usize)
                .unwrap_or(40);
            let (found, aliases) = search::artist_tracks(&artist, &items, limit);
            let mut out: Vec<Value> = Vec::new();
            for (track, score) in &found {
                let mut value = track.to_value();
                value.set("score", num(*score));
                out.push(value);
            }
            ok(obj(vec![
                ("items", arr(out)),
                ("aliases", arr(aliases.into_iter().map(s).collect())),
                ("artist", s(&artist)),
                ("total", num(found.len() as f64)),
            ]))
        }

        "trends.list" => {
            let tag = payload.get("tag").map(|v| v.str_or("")).unwrap_or_default();
            let count = payload
                .get("count")
                .map(|value| value.int_or(10).clamp(1, 40) as usize)
                .unwrap_or(10);
            let offset = match payload.get("offset") {
                Some(value) => value.int_or(0).max(0) as usize,
                None => {
                    let now = payload.get("nowMs").map(|v| v.int_or(0)).unwrap_or(0);
                    if now > 0 {
                        trends::daily_offset(now)
                    } else {
                        0
                    }
                }
            };
            let picked = if tag.is_empty() {
                trends::list(offset, count)
            } else {
                trends::by_tag(&tag, offset, count)
            };
            let items: Vec<Value> = picked
                .into_iter()
                .map(|trend| {
                    obj(vec![
                        ("query", s(trend.query)),
                        ("label", s(trend.label)),
                        ("kind", s(trend.kind)),
                        ("tag", s(trend.tag)),
                    ])
                })
                .collect();
            ok(obj(vec![
                ("items", arr(items)),
                ("total", num(trends::total() as f64)),
                ("offset", num(offset as f64)),
                ("tags", arr(trends::tags().into_iter().map(s).collect())),
            ]))
        }

        "playlist.sort" => {
            let items = extract_items(&payload, "items");
            let key = payload.get("key").map(|v| v.str_or("title")).unwrap_or_else(|| "title".into());
            let descending = payload
                .get("descending")
                .map(|v| v.bool_or(false))
                .unwrap_or(false);
            let sorted = playlists::sort_tracks(&items, &key, descending);
            ok(obj(vec![("items", tracks_to_value(&sorted))]))
        }

        "playlist.dedupe" => {
            let items = extract_items(&payload, "items");
            let (kept, removed) = playlists::dedupe(&items);
            ok(obj(vec![
                ("items", tracks_to_value(&kept)),
                ("removed", num(removed as f64)),
            ]))
        }

        "playlist.reorder" => {
            let items = extract_items(&payload, "items");
            let from = payload.get("from").map(|v| v.int_or(0)).unwrap_or(0).max(0) as usize;
            let to = payload.get("to").map(|v| v.int_or(0)).unwrap_or(0).max(0) as usize;
            let moved = playlists::reorder(&items, from, to);
            ok(obj(vec![("items", tracks_to_value(&moved))]))
        }

        "playlist.stats" => {
            let items = extract_items(&payload, "items");
            ok(playlists::stats(&items))
        }

        "playlist.export" => {
            let items = extract_items(&payload, "items");
            let name = payload.get("name").map(|v| v.str_or("Плейлист")).unwrap_or_else(|| "Плейлист".into());
            let format = payload.get("format").map(|v| v.str_or("m3u")).unwrap_or_else(|| "m3u".into());
            let (text, extension, mime) = match format.as_str() {
                "csv" => (playlists::export_csv(&items), "csv", "text/csv"),
                "txt" => (playlists::export_text(&items), "txt", "text/plain"),
                _ => (playlists::export_m3u(&name, &items), "m3u8", "audio/x-mpegurl"),
            };
            let safe_name: String = name
                .chars()
                .map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' || c == '_' { c } else { '_' })
                .collect();
            ok(obj(vec![
                ("text", s(text)),
                ("filename", s(format!("{}.{}", safe_name.trim(), extension))),
                ("mime", s(mime)),
            ]))
        }

        "mix.smart" => {
            let items = extract_items(&payload, "items");
            let seed_id = payload.get("seedId").and_then(|v| v.as_str());
            let count = payload.get("count").map(|v| v.int_or(30)).unwrap_or(30).max(1) as usize;
            let recent = string_list(&payload, "recent");
            let liked = string_list(&payload, "liked");
            let seed = payload.get("seed").map(|v| v.int_or(1) as u64).unwrap_or(1);
            let ids = mix::smart_mix(&items, seed_id, count, &recent, &liked, seed);
            ok(obj(vec![
                ("ids", arr(ids.into_iter().map(s).collect())),
                ("count", num(count as f64)),
            ]))
        }

        "mix.radio" => {
            let items = extract_items(&payload, "items");
            let seed_track = payload.get("seedTrack").map(Track::from_value);
            let count = payload.get("count").map(|v| v.int_or(20)).unwrap_or(20).max(1) as usize;
            let seed = payload.get("seed").map(|v| v.int_or(1) as u64).unwrap_or(1);
            let ids = match seed_track {
                Some(track) => mix::radio_from(&track, &items, count, seed),
                None => mix::smart_mix(&items, None, count, &[], &[], seed),
            };
            ok(obj(vec![("ids", arr(ids.into_iter().map(s).collect()))]))
        }

        "queue.step" => {
            let length = payload.get("length").map(|v| v.int_or(0)).unwrap_or(0).max(0) as usize;
            let index = payload.get("index").map(|v| v.int_or(-1)).unwrap_or(-1);
            let forward = payload.get("forward").map(|v| v.bool_or(true)).unwrap_or(true);
            let repeat = payload.get("repeat").map(|v| v.str_or("off")).unwrap_or_else(|| "off".into());
            let shuffle = payload.get("shuffle").map(|v| v.bool_or(false)).unwrap_or(false);
            let order: Vec<usize> = payload
                .get("order")
                .map(|value| {
                    value
                        .as_arr()
                        .iter()
                        .map(|item| item.int_or(0).max(0) as usize)
                        .collect()
                })
                .unwrap_or_default();
            let seed = payload.get("seed").map(|v| v.int_or(1) as u64).unwrap_or(1);
            let step = mix::queue_step(length, index, forward, &repeat, shuffle, &order, seed);
            ok(obj(vec![
                ("index", num(step.index as f64)),
                ("order", arr(step.order.into_iter().map(|i| num(i as f64)).collect())),
            ]))
        }

        "library.overview" => {
            let items = extract_items(&payload, "items");
            let playlists = payload
                .get("playlists")
                .map(|value| value.as_arr().len())
                .unwrap_or(0);
            let liked = string_list(&payload, "liked").len();
            let stats = playlists::stats(&items);
            ok(obj(vec![
                ("playlistCount", num(playlists as f64)),
                ("trackCount", num(items.len() as f64)),
                ("likedCount", num(liked as f64)),
                ("stats", stats),
            ]))
        }

        other => fail(&format!("Неизвестная команда: {}", other)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dispatch_unknown_command() {
        let response = dispatch(r#"{"cmd":"nope"}"#);
        assert!(response.contains("\"ok\":false"));
    }

    #[test]
    fn dispatch_import_parse() {
        let response = dispatch(r#"{"cmd":"import.parse","payload":{"input":"Кино - Группа крови"}}"#);
        assert!(response.contains("\"ok\":true"));
        assert!(response.contains("Группа крови"));
    }

    #[test]
    fn dispatch_import_match() {
        let request = r#"{"cmd":"import.match","payload":{"tracks":[{"title":"Blinding Lights","artist":"The Weeknd","durationMs":200000,"candidates":[{"id":"a1","source":"audius","title":"Blinding Lights","artist":"The Weeknd","durationMs":200000}]}]}}"#;
        let response = dispatch(request);
        assert!(response.contains("\"status\":\"exact\""), "{response}");
        assert!(response.contains("\"candidateId\":\"a1\""));
    }

    #[test]
    fn dispatch_playlist_export() {
        let request = r#"{"cmd":"playlist.export","payload":{"name":"Тест","items":[{"id":"1","title":"Песня","artist":"Кино"}],"format":"m3u"}}"#;
        let response = dispatch(request);
        assert!(response.contains("#EXTM3U"));
    }

    #[test]
    fn dispatch_queue_step() {
        let response = dispatch(r#"{"cmd":"queue.step","payload":{"length":3,"index":0,"forward":true,"repeat":"off","shuffle":false}}"#);
        assert!(response.contains("\"index\":1"), "{response}");
    }
}
