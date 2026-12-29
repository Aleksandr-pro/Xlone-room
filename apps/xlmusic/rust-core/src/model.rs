//! Доменная модель XLMusic: треки, плейлисты, библиотека.

use crate::json::{arr, num, obj, s, Value};

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Track {
    pub id: String,
    pub source: String,
    pub source_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: i64,
    pub artwork_url: String,
    pub stream_url: String,
    /// Ссылка на трек в исходном сервисе (Spotify, Яндекс Музыка, VK):
    /// нужна, когда сервис отдаёт только каталог, без прямого аудиопотока.
    pub external_url: String,
    pub preview: bool,
    pub year: i64,
    pub genre: String,
    pub added_at: i64,
    pub play_count: i64,
}

impl Track {
    pub fn from_value(value: &Value) -> Track {
        Track {
            id: value.get("id").map(|v| v.str_or("")).unwrap_or_default(),
            source: value.get("source").map(|v| v.str_or("")).unwrap_or_default(),
            source_id: value
                .get("sourceId")
                .or_else(|| value.get("source_id"))
                .map(|v| v.str_or(""))
                .unwrap_or_default(),
            title: value.get("title").map(|v| v.str_or("")).unwrap_or_default(),
            artist: value.get("artist").map(|v| v.str_or("")).unwrap_or_default(),
            album: value.get("album").map(|v| v.str_or("")).unwrap_or_default(),
            duration_ms: value
                .get("durationMs")
                .or_else(|| value.get("duration_ms"))
                .map(|v| v.int_or(0))
                .unwrap_or(0),
            artwork_url: value
                .get("artworkUrl")
                .or_else(|| value.get("artwork_url"))
                .map(|v| v.str_or(""))
                .unwrap_or_default(),
            stream_url: value
                .get("streamUrl")
                .or_else(|| value.get("stream_url"))
                .map(|v| v.str_or(""))
                .unwrap_or_default(),
            external_url: value
                .get("externalUrl")
                .or_else(|| value.get("external_url"))
                .map(|v| v.str_or(""))
                .unwrap_or_default(),
            preview: value
                .get("preview")
                .map(|v| v.bool_or(false))
                .unwrap_or(false),
            year: value.get("year").map(|v| v.int_or(0)).unwrap_or(0),
            genre: value.get("genre").map(|v| v.str_or("")).unwrap_or_default(),
            added_at: value
                .get("addedAt")
                .or_else(|| value.get("added_at"))
                .map(|v| v.int_or(0))
                .unwrap_or(0),
            play_count: value
                .get("playCount")
                .or_else(|| value.get("play_count"))
                .map(|v| v.int_or(0))
                .unwrap_or(0),
        }
    }

    pub fn to_value(&self) -> Value {
        obj(vec![
            ("id", s(&self.id)),
            ("source", s(&self.source)),
            ("sourceId", s(&self.source_id)),
            ("title", s(&self.title)),
            ("artist", s(&self.artist)),
            ("album", s(&self.album)),
            ("durationMs", num(self.duration_ms as f64)),
            ("artworkUrl", s(&self.artwork_url)),
            ("streamUrl", s(&self.stream_url)),
            ("externalUrl", s(&self.external_url)),
            ("preview", Value::Bool(self.preview)),
            ("year", num(self.year as f64)),
            ("genre", s(&self.genre)),
            ("addedAt", num(self.added_at as f64)),
            ("playCount", num(self.play_count as f64)),
        ])
    }

    /// Ключ уникальности для дедупликации: источник + идентификатор,
    /// иначе нормализованные исполнитель/название.
    pub fn dedupe_key(&self) -> String {
        let title = crate::text::normalize(&self.title);
        let artist = crate::text::transliterate(&crate::text::normalize(&self.artist));
        format!("{}|{}", artist, crate::text::transliterate(&title))
    }

    pub fn display(&self) -> String {
        if self.artist.is_empty() {
            self.title.clone()
        } else {
            format!("{} — {}", self.artist, self.title)
        }
    }
}

pub fn tracks_from_value(items: &[Value]) -> Vec<Track> {
    items.iter().map(Track::from_value).collect()
}

pub fn tracks_to_value(tracks: &[Track]) -> Value {
    arr(tracks.iter().map(|track| track.to_value()).collect())
}

#[derive(Debug, Clone, Default)]
pub struct Playlist {
    pub id: String,
    pub name: String,
    pub description: String,
    pub cover: String,
    pub kind: String,
    pub source: String,
    pub track_ids: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Playlist {
    pub fn from_value(value: &Value) -> Playlist {
        let track_ids = value
            .get("trackIds")
            .or_else(|| value.get("track_ids"))
            .map(|v| {
                v.as_arr()
                    .iter()
                    .filter_map(|item| item.as_str().map(|text| text.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        Playlist {
            id: value.get("id").map(|v| v.str_or("")).unwrap_or_default(),
            name: value.get("name").map(|v| v.str_or("")).unwrap_or_default(),
            description: value.get("description").map(|v| v.str_or("")).unwrap_or_default(),
            cover: value.get("cover").map(|v| v.str_or("")).unwrap_or_default(),
            kind: value.get("kind").map(|v| v.str_or("manual")).unwrap_or_else(|| "manual".into()),
            source: value.get("source").map(|v| v.str_or("")).unwrap_or_default(),
            track_ids,
            created_at: value.get("createdAt").map(|v| v.int_or(0)).unwrap_or(0),
            updated_at: value.get("updatedAt").map(|v| v.int_or(0)).unwrap_or(0),
        }
    }

    pub fn to_value(&self) -> Value {
        obj(vec![
            ("id", s(&self.id)),
            ("name", s(&self.name)),
            ("description", s(&self.description)),
            ("cover", s(&self.cover)),
            ("kind", s(&self.kind)),
            ("source", s(&self.source)),
            (
                "trackIds",
                arr(self.track_ids.iter().map(|id| s(id)).collect()),
            ),
            ("createdAt", num(self.created_at as f64)),
            ("updatedAt", num(self.updated_at as f64)),
        ])
    }
}

pub fn playlists_from_value(items: &[Value]) -> Vec<Playlist> {
    items.iter().map(Playlist::from_value).collect()
}
