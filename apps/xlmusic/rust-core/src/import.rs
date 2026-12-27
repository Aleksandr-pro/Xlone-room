//! Перенос музыки с других платформ.
//!
//! Поддерживаются: ссылки Spotify / Apple Music / Яндекс Музыки / VK / YouTube
//! Music / Deezer / SoundCloud / Tidal / Zvuk, выгрузки CSV (Exportify,
//! Soundiiz), JSON-экспорты, M3U/M3U8-плейлисты и обычный текст
//! «Исполнитель — Название» (его копируют из любого сервиса).

use crate::json::{arr, num, obj, s, Value};
use crate::text::parse_duration_ms;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ParsedTrack {
    pub artist: String,
    pub title: String,
    pub album: String,
    pub duration_ms: i64,
}

impl ParsedTrack {
    fn to_value(&self) -> Value {
        obj(vec![
            ("artist", s(&self.artist)),
            ("title", s(&self.title)),
            ("album", s(&self.album)),
            ("durationMs", num(self.duration_ms as f64)),
        ])
    }
}

#[derive(Debug, Clone, Default)]
pub struct ParsedImport {
    pub mode: String,
    pub source: String,
    pub source_id: String,
    pub name: String,
    pub tracks: Vec<ParsedTrack>,
    pub notes: Vec<String>,
}

impl ParsedImport {
    pub fn to_value(&self) -> Value {
        obj(vec![
            ("mode", s(&self.mode)),
            ("source", s(&self.source)),
            ("sourceId", s(&self.source_id)),
            ("name", s(&self.name)),
            (
                "tracks",
                arr(self.tracks.iter().map(|track| track.to_value()).collect()),
            ),
            (
                "notes",
                arr(self.notes.iter().map(|note| s(note)).collect()),
            ),
        ])
    }
}

const KNOWN_HOSTS: &[(&str, &str)] = &[
    ("open.spotify.com", "spotify"),
    ("spotify.link", "spotify"),
    ("music.apple.com", "apple"),
    ("itunes.apple.com", "apple"),
    ("music.yandex", "yandex"),
    ("yandex.ru/music", "yandex"),
    ("zvuk.com", "zvuk"),
    ("deezer.com", "deezer"),
    ("deezer.page.link", "deezer"),
    ("soundcloud.com", "soundcloud"),
    ("music.youtube.com", "youtube"),
    ("youtube.com/playlist", "youtube"),
    ("vk.com", "vk"),
    ("tidal.com", "tidal"),
    ("music.amazon", "amazon"),
];

/// Определяет платформу по ссылке и вытаскивает идентификатор плейлиста.
pub fn link_info(input: &str) -> Option<(String, String)> {
    let lowered = input.to_lowercase();
    if !lowered.starts_with("http") {
        return None;
    }
    let mut source = "";
    for (host, name) in KNOWN_HOSTS {
        if lowered.contains(host) {
            source = name;
            break;
        }
    }
    if source.is_empty() {
        return None;
    }
    let id = extract_id(input);
    Some((source.to_string(), id))
}

fn extract_id(url: &str) -> String {
    let markers = [
        "/playlist/",
        "/album/",
        "/track/",
        "playlist/",
        "playlist_id=",
        "list=",
        "/sets/",
        "/users/",
    ];
    for marker in markers {
        if let Some(position) = url.find(marker) {
            let rest = &url[position + marker.len()..];
            let id: String = rest
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .collect();
            if !id.is_empty() {
                return id;
            }
        }
    }
    String::new()
}

pub fn parse_input(input: &str, filename: &str) -> ParsedImport {
    let trimmed = input.trim().trim_start_matches('\u{feff}');
    let mut result = ParsedImport {
        mode: "tracks".into(),
        ..Default::default()
    };

    if trimmed.is_empty() {
        result.notes.push("Пустой ввод".into());
        return result;
    }

    if let Some((source, id)) = link_info(trimmed) {
        result.mode = "link".into();
        result.source = source.clone();
        result.source_id = id;
        result.name = link_title(&source);
        result.notes.push(link_hint(&source));
        return result;
    }

    if let Some(name) = name_from_filename(filename) {
        result.name = name;
    }

    let first = trimmed.chars().find(|c| !c.is_whitespace()).unwrap_or(' ');
    if first == '{' || first == '[' {
        if let Some(tracks) = parse_json(trimmed) {
            if !tracks.is_empty() {
                result.tracks = tracks;
                result.mode = "json".into();
                return finish(result);
            }
        }
    }

    let lowered = trimmed.to_lowercase();
    if lowered.contains("#extm3u") || lowered.contains("#extinf") || filename.ends_with(".m3u") || filename.ends_with(".m3u8") {
        let tracks = parse_m3u(trimmed);
        if !tracks.is_empty() {
            result.tracks = tracks;
            result.mode = "m3u".into();
            return finish(result);
        }
    }

    if looks_like_csv(trimmed) {
        let tracks = parse_csv(trimmed);
        if !tracks.is_empty() {
            result.tracks = tracks;
            result.mode = "csv".into();
            return finish(result);
        }
    }

    result.tracks = parse_text(trimmed);
    result.mode = "text".into();
    finish(result)
}

fn finish(mut result: ParsedImport) -> ParsedImport {
    if result.name.is_empty() {
        let first_track = result.tracks.first().cloned().unwrap_or_default();
        result.name = if first_track.artist.is_empty() {
            "Импортированный плейлист".to_string()
        } else {
            format!("Импорт: {}", first_track.artist)
        };
    }
    // Убираем пустые и полные дубликаты внутри файла.
    let mut seen: Vec<String> = Vec::new();
    let mut cleaned: Vec<ParsedTrack> = Vec::new();
    let mut duplicates = 0usize;
    for track in result.tracks.drain(..) {
        if track.title.trim().is_empty() {
            continue;
        }
        let key = format!(
            "{}|{}",
            crate::text::normalize(&track.artist),
            crate::text::normalize(&track.title)
        );
        if seen.contains(&key) {
            duplicates += 1;
            continue;
        }
        seen.push(key);
        cleaned.push(track);
    }
    if duplicates > 0 {
        result
            .notes
            .push(format!("Убрано дубликатов внутри файла: {}", duplicates));
    }
    result.tracks = cleaned;
    result
}

fn link_title(source: &str) -> String {
    let name = match source {
        "spotify" => "Spotify",
        "apple" => "Apple Music",
        "yandex" => "Яндекс Музыка",
        "vk" => "VK Музыка",
        "youtube" => "YouTube Music",
        "deezer" => "Deezer",
        "soundcloud" => "SoundCloud",
        "tidal" => "Tidal",
        "zvuk" => "Звук",
        "amazon" => "Amazon Music",
        other => other,
    };
    format!("Импорт из {}", name)
}

fn link_hint(source: &str) -> String {
    match source {
        "deezer" => "Ссылка Deezer читается напрямую — загружаем треки.".to_string(),
        "spotify" => "Spotify не отдаёт содержимое плейлиста без входа в аккаунт. Выгрузите CSV через Exportify (exportify.net) или скопируйте треклист текстом — дальше XLMusic всё сопоставит сам.".to_string(),
        "apple" => "Apple Music закрыт для чтения. В приложении «Команды» (Shortcuts) можно выгрузить плейлист в текст — вставьте его сюда.".to_string(),
        "yandex" => "Яндекс Музыка не даёт открытого доступа к плейлистам. Скопируйте треклист из приложения/сайта (или JSON-выгрузку) и вставьте сюда.".to_string(),
        "vk" => "VK Музыка не имеет открытого API для чтения чужих плейлистов — вставьте список «Исполнитель — Название».".to_string(),
        "youtube" => "Для YouTube Music скопируйте список треков из описания плейлиста — сопоставим автоматически.".to_string(),
        _ => "Скопируйте треклист текстом или загрузите CSV/JSON-выгрузку — XLMusic подберёт треки в открытых каталогах.".to_string(),
    }
}

fn name_from_filename(filename: &str) -> Option<String> {
    if filename.is_empty() {
        return None;
    }
    let base = filename.rsplit('/').next().unwrap_or(filename);
    let stem = match base.rfind('.') {
        Some(index) => &base[..index],
        None => base,
    };
    if stem.trim().is_empty() {
        None
    } else {
        Some(stem.trim().to_string())
    }
}

fn looks_like_csv(text: &str) -> bool {
    let first_line = text.lines().next().unwrap_or("");
    let lowered = first_line.to_lowercase();
    let has_separator = first_line.contains('\t') || first_line.contains(';') || first_line.contains(',');
    let has_keyword = ["track", "artist", "title", "name", "название", "исполнитель", "album", "song"]
        .iter()
        .any(|keyword| lowered.contains(keyword));
    has_separator && has_keyword
}

// ------------------------------------------------------------------- JSON

fn parse_json(text: &str) -> Option<Vec<ParsedTrack>> {
    let value = crate::json::parse(text)?;
    let mut out: Vec<ParsedTrack> = Vec::new();
    collect_json_tracks(&value, &mut out, 0);
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn collect_json_tracks(value: &Value, out: &mut Vec<ParsedTrack>, depth: usize) {
    if depth > 6 {
        return;
    }
    match value {
        Value::Arr(items) => {
            for item in items {
                collect_json_tracks(item, out, depth + 1);
            }
        }
        Value::Obj(_) => {
            // Сначала проверяем, не контейнер ли это (плейлист/выгрузка целиком):
            // у него тоже есть поле `name`, но треком он не является.
            let mut recursed = false;
            for key in ["tracks", "items", "songs", "list", "entries", "data"] {
                if let Some(inner) = value.get(key) {
                    let has_items = match inner {
                        Value::Arr(items) => !items.is_empty(),
                        Value::Obj(_) => true,
                        _ => false,
                    };
                    if has_items {
                        collect_json_tracks(inner, out, depth + 1);
                        recursed = true;
                    }
                }
            }
            if recursed {
                return;
            }
            if let Some(track) = json_object_to_track(value) {
                out.push(track);
            }
        }
        _ => {}
    }
}

fn pick(value: &Value, keys: &[&str]) -> String {
    for key in keys {
        if let Some(found) = value.get(key) {
            if let Some(text) = found.as_str() {
                if !text.trim().is_empty() {
                    return text.trim().to_string();
                }
            }
        }
    }
    String::new()
}

fn pick_artist(value: &Value) -> String {
    for key in [
        "artist",
        "artists",
        "artistName",
        "performer",
        "Artist",
        "Artists",
        "Исполнитель",
        "executor",
    ] {
        if let Some(found) = value.get(key) {
            if let Some(text) = found.as_str() {
                if !text.trim().is_empty() {
                    return text.trim().to_string();
                }
            }
            let mut names: Vec<String> = Vec::new();
            for item in found.as_arr() {
                if let Some(name) = item.as_str() {
                    names.push(name.to_string());
                } else if let Some(name) = item.get("name").and_then(|v| v.as_str()) {
                    names.push(name.to_string());
                }
            }
            if !names.is_empty() {
                return names.join(", ");
            }
        }
    }
    String::new()
}

fn json_object_to_track(value: &Value) -> Option<ParsedTrack> {
    let title = pick(
        value,
        &[
            "title",
            "track",
            "name",
            "song",
            "trackName",
            "Track Name",
            "Title",
            "название",
            "Название",
        ],
    );
    let artist = pick_artist(value);
    if title.is_empty() {
        return None;
    }
    let album = pick(value, &["album", "albumName", "Album Name", "альбом", "Альбом"]);
    let mut duration_ms = value
        .get("durationMs")
        .or_else(|| value.get("duration_ms"))
        .or_else(|| value.get("duration"))
        .map(|v| v.int_or(0))
        .unwrap_or(0);
    if duration_ms == 0 {
        if let Some(text) = value.get("Duration").and_then(|v| v.as_str()) {
            duration_ms = parse_duration_ms(text);
        }
    }
    Some(ParsedTrack {
        artist,
        title,
        album,
        duration_ms,
    })
}

// --------------------------------------------------------------------- M3U

fn parse_m3u(text: &str) -> Vec<ParsedTrack> {
    let mut out: Vec<ParsedTrack> = Vec::new();
    // Метаданные (#EXTINF) уже содержат исполнителя и название — пути файлов
    // в этом случае лишь ссылки на аудио и дубликатами не являются.
    let has_metadata = text.contains("#EXTINF");
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(rest) = line.strip_prefix("#EXTINF:") {
            // #EXTINF:225,Кино - Группа крови
            let mut parts = rest.splitn(2, ',');
            let duration = parts.next().unwrap_or("0");
            let title_part = parts.next().unwrap_or("").trim();
            let duration_ms = parse_duration_ms(duration);
            if title_part.is_empty() {
                continue;
            }
            let (artist, title) = split_artist_title(title_part);
            out.push(ParsedTrack {
                artist,
                title,
                album: String::new(),
                duration_ms,
            });
            continue;
        }
        if line.starts_with('#') || has_metadata {
            continue;
        }
        // Обычная строка пути: /music/Kino - Gruppa krovi.mp3
        let file_name = line.rsplit('/').next().unwrap_or(line);
        let stem = match file_name.rfind('.') {
            Some(index) => &file_name[..index],
            None => file_name,
        };
        let cleaned = stem.replace('_', " ");
        let (artist, title) = split_artist_title(&cleaned);
        if !title.is_empty() {
            out.push(ParsedTrack {
                artist,
                title,
                album: String::new(),
                duration_ms: 0,
            });
        }
    }
    out
}

// --------------------------------------------------------------------- CSV

fn parse_csv(text: &str) -> Vec<ParsedTrack> {
    let mut out: Vec<ParsedTrack> = Vec::new();
    let lines: Vec<&str> = text.lines().filter(|line| !line.trim().is_empty()).collect();
    if lines.is_empty() {
        return out;
    }
    let delimiter = detect_delimiter(lines[0]);
    let header = split_csv_line(lines[0], delimiter);
    let header_lower: Vec<String> = header
        .iter()
        .map(|cell| cell.trim().trim_matches('"').to_lowercase())
        .collect();

    let mut title_idx: Option<usize> = None;
    let mut artist_idx: Option<usize> = None;
    let mut album_idx: Option<usize> = None;
    let mut duration_idx: Option<usize> = None;

    for (index, cell) in header_lower.iter().enumerate() {
        let is_title = matches!(
            cell.as_str(),
            "track name" | "title" | "name" | "track" | "song" | "название" | "трек"
        ) || (cell.contains("title") && !cell.contains("album"));
        let is_artist = cell.contains("artist") || cell.contains("исполн") || cell == "performer" || cell == "author";
        let is_album = cell.contains("album") || cell.contains("альбом");
        let is_duration = cell.contains("duration") || cell.contains("длительн") || cell == "length";
        if is_title && title_idx.is_none() {
            title_idx = Some(index);
        } else if is_artist && artist_idx.is_none() {
            artist_idx = Some(index);
        } else if is_album && album_idx.is_none() {
            album_idx = Some(index);
        } else if is_duration && duration_idx.is_none() {
            duration_idx = Some(index);
        }
    }

    // Если заголовков нет — считаем первые две колонки за artist/title.
    let has_header = title_idx.is_some() || artist_idx.is_some();
    if !has_header {
        for (index, line) in lines.iter().enumerate() {
            if index == 0 {
                continue;
            }
            let cells = split_csv_line(line, delimiter);
            if cells.len() < 2 {
                continue;
            }
            out.push(ParsedTrack {
                artist: clean_cell(&cells[0]),
                title: clean_cell(&cells[1]),
                album: cells.get(2).map(|c| clean_cell(c)).unwrap_or_default(),
                duration_ms: cells
                    .get(3)
                    .map(|c| parse_duration_ms(&clean_cell(c)))
                    .unwrap_or(0),
            });
        }
        return out;
    }

    for line in lines.iter().skip(1) {
        let cells = split_csv_line(line, delimiter);
        let title = title_idx
            .and_then(|index| cells.get(index))
            .map(|cell| clean_cell(cell))
            .unwrap_or_default();
        if title.is_empty() {
            continue;
        }
        let artist = artist_idx
            .and_then(|index| cells.get(index))
            .map(|cell| clean_cell(cell))
            .unwrap_or_default();
        let album = album_idx
            .and_then(|index| cells.get(index))
            .map(|cell| clean_cell(cell))
            .unwrap_or_default();
        let duration_ms = duration_idx
            .and_then(|index| cells.get(index))
            .map(|cell| parse_duration_ms(&clean_cell(cell)))
            .unwrap_or(0);
        out.push(ParsedTrack {
            artist,
            title,
            album,
            duration_ms,
        });
    }
    out
}

fn detect_delimiter(line: &str) -> char {
    let tabs = line.matches('\t').count();
    let semicolons = line.matches(';').count();
    let commas = line.matches(',').count();
    if tabs >= semicolons && tabs >= commas && tabs > 0 {
        '\t'
    } else if semicolons > commas {
        ';'
    } else {
        ','
    }
}

fn split_csv_line(line: &str, delimiter: char) -> Vec<String> {
    let mut cells: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    current.push('"');
                    chars.next();
                } else {
                    in_quotes = false;
                }
            } else {
                current.push(ch);
            }
        } else if ch == '"' {
            in_quotes = true;
        } else if ch == delimiter {
            cells.push(current.clone());
            current.clear();
        } else {
            current.push(ch);
        }
    }
    cells.push(current);
    cells
}

fn clean_cell(cell: &str) -> String {
    cell.trim().trim_matches('"').trim().to_string()
}

// -------------------------------------------------------------------- TEXT

fn parse_text(text: &str) -> Vec<ParsedTrack> {
    let mut out: Vec<ParsedTrack> = Vec::new();
    for raw_line in text.lines() {
        let mut line = raw_line.trim().to_string();
        if line.is_empty() {
            continue;
        }
        let lowered = line.to_lowercase();
        if lowered.starts_with("плейлист")
            || lowered.starts_with("playlist")
            || lowered == "треки"
            || lowered == "tracks"
            || lowered.starts_with('#')
        {
            continue;
        }
        line = strip_list_prefix(&line);
        let mut duration_ms = 0i64;
        if let Some((rest, duration)) = take_trailing_duration(&line) {
            line = rest;
            duration_ms = duration;
        }
        let (artist, title) = split_artist_title(&line);
        if title.trim().is_empty() {
            continue;
        }
        out.push(ParsedTrack {
            artist,
            title,
            album: String::new(),
            duration_ms,
        });
    }
    out
}

fn strip_list_prefix(line: &str) -> String {
    let mut rest = line.trim_start();
    // "1." / "1)" / "01 -"
    let mut digits = 0usize;
    for ch in rest.chars() {
        if ch.is_ascii_digit() {
            digits += 1;
        } else {
            break;
        }
    }
    if digits > 0 && digits <= 3 {
        let candidate = &rest[digits..];
        let trimmed = candidate.trim_start();
        if trimmed.starts_with('.') || trimmed.starts_with(')') {
            rest = trimmed[1..].trim_start();
        } else if trimmed.starts_with('-') {
            rest = trimmed[1..].trim_start();
        }
    }
    if rest.starts_with('•') || rest.starts_with('-') || rest.starts_with('*') {
        rest = rest[1..].trim_start();
    }
    rest.to_string()
}

fn take_trailing_duration(line: &str) -> Option<(String, i64)> {
    let trimmed = line.trim_end();
    let closers = [('(', ')'), ('[', ']')];
    for (open, close) in closers {
        if trimmed.ends_with(close) {
            if let Some(position) = trimmed.rfind(open) {
                let inner = &trimmed[position + 1..trimmed.len() - 1];
                if inner.contains(':') && inner.chars().all(|c| c.is_ascii_digit() || c == ':') {
                    let duration = parse_duration_ms(inner);
                    if duration > 0 {
                        return Some((trimmed[..position].trim().to_string(), duration));
                    }
                }
            }
        }
    }
    None
}

fn split_artist_title(line: &str) -> (String, String) {
    let separators = [" — ", " – ", " - ", " | ", "\t", " —", " –"];
    for separator in separators {
        if let Some(position) = line.find(separator) {
            let left = line[..position].trim();
            let right = line[position + separator.len()..].trim();
            if left.is_empty() || right.is_empty() {
                continue;
            }
            return classify(left.to_string(), right.to_string());
        }
    }
    ("".to_string(), line.trim().to_string())
}

/// Решает, где исполнитель, а где название: подсказки — «feat»/«ft» и цифры.
fn classify(left: String, right: String) -> (String, String) {
    let left_lower = left.to_lowercase();
    let right_lower = right.to_lowercase();
    if (right_lower.contains(" feat") || right_lower.contains(" ft.")) && !left_lower.contains("feat") {
        return (left, right);
    }
    let left_is_artist_like = left.split_whitespace().count() <= 4 && !left.contains(':');
    if left_is_artist_like {
        (left, right)
    } else {
        (right, left)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_links() {
        let parsed = parse_input("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc", "");
        assert_eq!(parsed.mode, "link");
        assert_eq!(parsed.source, "spotify");
        assert_eq!(parsed.source_id, "37i9dQZF1DXcBWIGoYBM5M");
    }

    #[test]
    fn parses_text_list() {
        let text = "1. Кино - Группа крови (4:45)\n2. Nirvana – Smells Like Teen Spirit\n\n3) Zemfira — Искала";
        let parsed = parse_input(text, "");
        assert_eq!(parsed.mode, "text");
        assert_eq!(parsed.tracks.len(), 3);
        assert_eq!(parsed.tracks[0].artist, "Кино");
        assert_eq!(parsed.tracks[0].title, "Группа крови");
        assert_eq!(parsed.tracks[0].duration_ms, 285_000);
        assert_eq!(parsed.tracks[1].artist, "Nirvana");
        assert_eq!(parsed.tracks[2].artist, "Zemfira");
    }

    #[test]
    fn parses_csv_exportify() {
        let csv = "Track URI,Track Name,Artist Name(s),Album Name,Duration (ms)\nspotify:track:1,Blinding Lights,The Weeknd,After Hours,200040\n";
        let parsed = parse_input(csv, "Exportify.csv");
        assert_eq!(parsed.mode, "csv");
        assert_eq!(parsed.tracks.len(), 1);
        assert_eq!(parsed.tracks[0].title, "Blinding Lights");
        assert_eq!(parsed.tracks[0].artist, "The Weeknd");
        assert_eq!(parsed.tracks[0].duration_ms, 200_040);
    }

    #[test]
    fn parses_json_export() {
        let json = r#"{"name":"Мой плейлист","tracks":[{"title":"Only Time","artist":"Enya"},{"Title":"Ночь","Artists":[{"name":"Мельница"}]}]}"#;
        let parsed = parse_input(json, "");
        assert_eq!(parsed.mode, "json");
        assert_eq!(parsed.tracks.len(), 2);
        assert_eq!(parsed.tracks[1].artist, "Мельница");
    }

    #[test]
    fn parses_m3u() {
        let m3u = "#EXTM3U\n#EXTINF:225,Кино - Группа крови\n/music/kino.mp3\n#EXTINF:301,Enya - Only Time\n/music/enya.mp3\n";
        let parsed = parse_input(m3u, "list.m3u8");
        assert_eq!(parsed.mode, "m3u");
        assert_eq!(parsed.tracks.len(), 2);
        assert_eq!(parsed.tracks[1].title, "Only Time");
    }

    #[test]
    fn dedupes_inside_file() {
        let text = "A - B\nA - B\nC - D";
        let parsed = parse_input(text, "");
        assert_eq!(parsed.tracks.len(), 2);
    }
}
