//! Сквозные проверки JSON-протокола ядра — то, чем пользуется приложение.

use xlmusic_core::dispatch;
use xlmusic_core::json::parse;

fn call(cmd: &str, payload: &str) -> String {
    dispatch(&format!(r#"{{"cmd":"{}","payload":{}}}"#, cmd, payload))
}

fn value(cmd: &str, payload: &str) -> xlmusic_core::json::Value {
    let response = call(cmd, payload);
    let parsed = parse(&response).expect("ответ должен быть JSON");
    assert_eq!(
        parsed.get("ok").and_then(|v| v.as_bool()),
        Some(true),
        "ошибка в ответе: {}",
        response
    );
    parsed.get("result").cloned().expect("нет result")
}

#[test]
fn version_is_reported() {
    let result = value("core.version", "{}");
    assert_eq!(result.get("version").unwrap().as_str(), Some("1.0.0"));
    assert_eq!(result.get("engine").unwrap().as_str(), Some("rust"));
}

#[test]
fn import_parse_spotify_link_gives_hint() {
    let result = value(
        "import.parse",
        r#"{"input":"https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"}"#,
    );
    assert_eq!(result.get("mode").unwrap().as_str(), Some("link"));
    assert_eq!(result.get("source").unwrap().as_str(), Some("spotify"));
    let notes = result.get("notes").unwrap();
    assert!(!notes.as_arr().is_empty());
}

#[test]
fn import_and_match_full_flow() {
    let parsed = value(
        "import.parse",
        r#"{"input":"Enya - Only Time\nКино - Группа крови (4:45)\nNirvana - Smells Like Teen Spirit"}"#,
    );
    assert_eq!(parsed.get("tracks").unwrap().as_arr().len(), 3);

    let match_request = r#"{"tracks":[
        {"title":"Only Time","artist":"Enya","durationMs":0,"candidates":[
            {"id":"audius-1","source":"audius","title":"Only Time","artist":"Enya","durationMs":211000},
            {"id":"audius-2","source":"audius","title":"Orinoco Flow","artist":"Enya","durationMs":250000}
        ]},
        {"title":"Группа крови","artist":"Кино","durationMs":285000,"candidates":[
            {"id":"audius-3","source":"audius","title":"Gruppa Krovi","artist":"Kino","durationMs":285000}
        ]},
        {"title":"Smells Like Teen Spirit","artist":"Nirvana","durationMs":301000,"candidates":[]}
    ]}"#;
    let matched = value("import.match", match_request);
    let results = matched.get("results").unwrap().as_arr();
    assert_eq!(results.len(), 3);
    assert_eq!(results[0].get("status").unwrap().as_str(), Some("exact"));
    assert_eq!(
        results[0].get("candidateId").unwrap().as_str(),
        Some("audius-1")
    );
    assert_eq!(results[2].get("status").unwrap().as_str(), Some("none"));
    let summary = matched.get("summary").unwrap();
    assert_eq!(summary.get("exact").unwrap().int_or(0), 2);
    assert_eq!(summary.get("none").unwrap().int_or(0), 1);
}

#[test]
fn search_rank_merges_and_orders() {
    let result = value(
        "search.rank",
        r#"{"query":"blinding lights","items":[
            {"id":"1","source":"itunes","title":"Blinding Lights","artist":"The Weeknd","preview":true},
            {"id":"2","source":"audius","title":"Blinding Lights","artist":"The Weeknd"},
            {"id":"3","source":"archive","title":"Save Your Tears","artist":"The Weeknd"}
        ]}"#,
    );
    let items = result.get("items").unwrap().as_arr();
    assert_eq!(items.len(), 1, "дубликат склеивается, нерелевантное отфильтровано");
    assert_eq!(items[0].get("id").unwrap().as_str(), Some("2"));
}

#[test]
fn playlist_tools_work_together() {
    let items = r#"[
        {"id":"1","title":"Groupa Krovi","artist":"Kino","durationMs":285000,"addedAt":20},
        {"id":"2","title":"Группа крови (Remaster)","artist":"Кино","durationMs":285000,"addedAt":10},
        {"id":"3","title":"Only Time","artist":"Enya","durationMs":211000,"addedAt":30}
    ]"#;

    let deduped = value("playlist.dedupe", &format!(r#"{{"items":{}}}"#, items));
    assert_eq!(deduped.get("removed").unwrap().int_or(0), 1);

    let sorted = value(
        "playlist.sort",
        &format!(r#"{{"items":{},"key":"addedAt","descending":true}}"#, items),
    );
    let sorted_items = sorted.get("items").unwrap().as_arr();
    assert_eq!(sorted_items[0].get("id").unwrap().as_str(), Some("3"));

    let stats = value("playlist.stats", &format!(r#"{{"items":{}}}"#, items));
    assert_eq!(stats.get("count").unwrap().int_or(0), 3);
    assert_eq!(stats.get("totalMs").unwrap().int_or(0), 781_000);

    let exported = value(
        "playlist.export",
        &format!(r#"{{"name":"Тест","items":{},"format":"csv"}}"#, items),
    );
    assert!(exported.get("filename").unwrap().as_str().unwrap().ends_with(".csv"));
}

#[test]
fn mix_respects_count_and_banishes_recent() {
    let items = r#"[
        {"id":"1","artist":"A","title":"one","playCount":5},
        {"id":"2","artist":"B","title":"two","playCount":1},
        {"id":"3","artist":"C","title":"three","playCount":0},
        {"id":"4","artist":"D","title":"four","playCount":0}
    ]"#;
    let result = value(
        "mix.smart",
        &format!(
            r#"{{"items":{},"count":3,"recent":["1"],"liked":["2"],"seed":99}}"#,
            items
        ),
    );
    let ids = result.get("ids").unwrap().as_arr();
    assert_eq!(ids.len(), 3);
    assert!(
        !ids.iter().any(|id| id.as_str() == Some("1")),
        "недавно прослушанный трек не должен попасть в микс"
    );
}

#[test]
fn queue_and_overview() {
    let step = value(
        "queue.step",
        r#"{"length":3,"index":2,"forward":true,"repeat":"all","shuffle":false}"#,
    );
    assert_eq!(step.get("index").unwrap().int_or(-1), 0);

    let overview = value(
        "library.overview",
        r#"{"items":[{"id":"1","title":"a"},{"id":"2","title":"b"}],"playlists":[{"id":"p1"}],"liked":["1"]}"#,
    );
    assert_eq!(overview.get("trackCount").unwrap().int_or(0), 2);
    assert_eq!(overview.get("playlistCount").unwrap().int_or(0), 1);
}

#[test]
fn search_expand_and_suggest_commands() {
    let expanded = value("search.expand", r#"{"query":"Кино — Группа крови"}"#);
    let variants = expanded.get("variants").unwrap().as_arr();
    assert!(variants.len() >= 3);
    assert_eq!(variants[0].get("kind").unwrap().as_str(), Some("original"));
    assert!(variants
        .iter()
        .any(|variant| variant.get("kind").and_then(|v| v.as_str()) == Some("translit")));

    let suggested = value(
        "search.suggest",
        r#"{"query":"kino","items":[{"id":"local:1","title":"Группа крови","artist":"Кино"}],"recent":["kino live"]}"#,
    );
    assert_eq!(suggested.get("tracks").unwrap().as_arr().len(), 1);
    assert!(suggested
        .get("queries")
        .unwrap()
        .as_arr()
        .iter()
        .any(|item| item.as_str() == Some("kino live")));
}

#[test]
fn search_rank_attaches_reasons_and_filters() {
    let ranked = value(
        "search.rank",
        r#"{"query":"only time","filters":{"fullOnly":true},"items":[
            {"id":"audius:1","source":"audius","sourceId":"1","title":"Only Time","artist":"Enya","durationMs":211000,"preview":false},
            {"id":"itunes:2","source":"itunes","sourceId":"2","title":"Only Time","artist":"Enya","durationMs":30000,"preview":true}
        ]}"#,
    );
    let items = ranked.get("items").unwrap().as_arr();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].get("id").unwrap().as_str(), Some("audius:1"));
    let why = items[0].get("why").unwrap().as_arr();
    assert!(why.iter().any(|code| code.as_str() == Some("full")));
}

#[test]
fn trends_list_returns_cis_seeds_with_tags() {
    let result = value("trends.list", r#"{"count":6}"#);
    let items = result.get("items").unwrap().as_arr();
    assert_eq!(items.len(), 6);
    assert!(items.iter().all(|item| item.get("tag").is_some()));
    assert_eq!(result.get("tags").unwrap().as_arr().len(), 6);
}

#[test]
fn trends_list_filters_by_tag_and_reports_kz_scene() {
    let tiktok = value("trends.list", r#"{"tag":"tiktok","count":10}"#);
    let items = tiktok.get("items").unwrap().as_arr();
    assert!(!items.is_empty());
    assert!(items.iter().all(|item| item.get("tag").unwrap().as_str() == Some("tiktok")));
    assert!(items.iter().any(|item| item.get("query").unwrap().as_str() == Some("Мэддисон")));

    let kz = value("trends.list", r#"{"tag":"kz","count":10}"#);
    assert!(!kz.get("items").unwrap().as_arr().is_empty());
}

#[test]
fn search_artist_keeps_only_that_artist_and_explains_aliases() {
    let result = value(
        "search.artist",
        r#"{"artist":"Кино","limit":10,"items":[
            {"id":"a","source":"deezer","title":"Группа крови","artist":"Кино","durationMs":280000},
            {"id":"b","source":"deezer","title":"Zvezda po imeni Solntse","artist":"Kino","durationMs":260000},
            {"id":"c","source":"deezer","title":"Выхода нет","artist":"Сплин","durationMs":240000}
        ]}"#,
    );
    let items = result.get("items").unwrap().as_arr();
    assert_eq!(items.len(), 2);
    assert!(items.iter().all(|item| item.get("artist").unwrap().as_str() != Some("Сплин")));
    let aliases = result.get("aliases").unwrap().as_arr();
    assert!(aliases
        .iter()
        .any(|alias| alias.as_str().map(|value| value.eq_ignore_ascii_case("kino")) == Some(true)));
}

#[test]
fn search_rank_keeps_preview_with_exact_artist() {
    let result = value(
        "search.rank",
        r#"{"query":"Мэддисон","explain":true,"items":[
            {"id":"d1","source":"deezer","title":"Плачу","artist":"Мэддисон","durationMs":180000,"preview":true,"streamUrl":"https://cdn/x.mp3"}
        ]}"#,
    );
    let items = result.get("items").unwrap().as_arr();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].get("source").unwrap().as_str(), Some("deezer"));
}

#[test]
fn search_rank_accepts_external_catalogue_tracks() {
    let result = value(
        "search.rank",
        r#"{"query":"Кино","explain":true,"items":[
            {"id":"y1","source":"yandex","title":"Группа крови","artist":"Кино","durationMs":300000,"externalUrl":"https://music.yandex.ru/track/1"}
        ]}"#,
    );
    let items = result.get("items").unwrap().as_arr();
    assert_eq!(items.len(), 1);
    assert_eq!(
        items[0].get("externalUrl").unwrap().as_str(),
        Some("https://music.yandex.ru/track/1")
    );
}
