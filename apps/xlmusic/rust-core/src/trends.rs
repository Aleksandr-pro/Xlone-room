//! Тренды СНГ: стартовые запросы открытого каталога.
//!
//! Набор отражает то, что слушают в регионе: тикток-вирусные треки, российская
//! и казахстанская сцена, локальные хиты и «вайбовые» запросы для фонового
//! прослушивания. Список ротируется по дням, чтобы главная не выглядела
//! одинаково, но в рамках дня оставался стабильным.

pub struct Trend {
    pub query: &'static str,
    pub label: &'static str,
    pub kind: &'static str,
    pub tag: &'static str,
}

/// Пресеты по регионам СНГ. `query` уходит в каталоги, `label` — в интерфейс.
pub const CIS_TRENDS: &[Trend] = &[
    // тикток и вирусное
    Trend { query: "Мэддисон", label: "Мэддисон", kind: "artist", tag: "tiktok" },
    Trend { query: "Инстасамка", label: "Инстасамка", kind: "artist", tag: "tiktok" },
    Trend { query: "Xolidayboy", label: "Xolidayboy", kind: "artist", tag: "tiktok" },
    Trend { query: "Ваня Дмитриенко", label: "Ваня Дмитриенко", kind: "artist", tag: "tiktok" },
    Trend { query: "SQWOZ BAB", label: "SQWOZ BAB", kind: "artist", tag: "tiktok" },
    Trend { query: "Джарахов", label: "Джарахов", kind: "artist", tag: "tiktok" },
    Trend { query: "Три дня дождя", label: "Три дня дождя", kind: "artist", tag: "tiktok" },
    // хиты
    Trend { query: "Anna Asti", label: "Anna Asti", kind: "artist", tag: "hit" },
    Trend { query: "JONY", label: "JONY", kind: "artist", tag: "hit" },
    Trend { query: "Zivert", label: "Zivert", kind: "artist", tag: "hit" },
    Trend { query: "Niletto", label: "Niletto", kind: "artist", tag: "hit" },
    Trend { query: "Rauf & Faik", label: "Rauf & Faik", kind: "artist", tag: "hit" },
    Trend { query: "Мот", label: "Мот", kind: "artist", tag: "hit" },
    Trend { query: "Звонкий", label: "Звонкий", kind: "artist", tag: "hit" },
    // рэп
    Trend { query: "Скриптонит", label: "Скриптонит", kind: "artist", tag: "rap" },
    Trend { query: "Big Baby Tape", label: "Big Baby Tape", kind: "artist", tag: "rap" },
    Trend { query: "Aarne", label: "Aarne", kind: "artist", tag: "rap" },
    Trend { query: "Miyagi & Andy Panda", label: "Miyagi & Andy Panda", kind: "artist", tag: "rap" },
    Trend { query: "Пошлая Молли", label: "Пошлая Молли", kind: "artist", tag: "rap" },
    // Казахстан и соседи
    Trend { query: "Ирина Кайратовна", label: "Ирина Кайратовна", kind: "artist", tag: "kz" },
    Trend { query: "Димаш Кудайберген", label: "Димаш", kind: "artist", tag: "kz" },
    Trend { query: "q-pop", label: "q-pop · Казахстан", kind: "vibe", tag: "kz" },
    Trend { query: "кавказские хиты", label: "Кавказские хиты", kind: "vibe", tag: "kz" },
    // рок и классика
    Trend { query: "Кино", label: "Кино", kind: "artist", tag: "rock" },
    Trend { query: "Валентин Стрыкало", label: "Валентин Стрыкало", kind: "artist", tag: "rock" },
    Trend { query: "Сплин", label: "Сплин", kind: "artist", tag: "rock" },
    // фон
    Trend { query: "phonk", label: "Phonk", kind: "vibe", tag: "vibes" },
    Trend { query: "lofi", label: "Lo-fi", kind: "vibe", tag: "vibes" },
    Trend { query: "deep house", label: "Deep house", kind: "vibe", tag: "vibes" },
];

pub fn total() -> usize {
    CIS_TRENDS.len()
}

/// Смещение окна, стабильное в течение дня (и разное между днями).
pub fn daily_offset(now_ms: i64) -> usize {
    let total = CIS_TRENDS.len();
    if total == 0 {
        return 0;
    }
    let day = now_ms.div_euclid(86_400_000);
    day.rem_euclid(total as i64) as usize
}

/// Ротация: `count` записей, начиная с `offset` по кругу.
pub fn list(offset: usize, count: usize) -> Vec<&'static Trend> {
    if CIS_TRENDS.is_empty() || count == 0 {
        return Vec::new();
    }
    let total = CIS_TRENDS.len();
    let start = offset % total;
    (0..count.min(total))
        .map(|index| &CIS_TRENDS[(start + index) % total])
        .collect()
}

/// То же, но только для одного тега (tiktok, hit, rap, rock, kz, vibes).
pub fn by_tag(tag: &str, offset: usize, count: usize) -> Vec<&'static Trend> {
    let filtered: Vec<&'static Trend> = CIS_TRENDS
        .iter()
        .filter(|trend| trend.tag.eq_ignore_ascii_case(tag))
        .collect();
    if filtered.is_empty() || count == 0 {
        return filtered;
    }
    let total = filtered.len();
    let start = offset % total;
    (0..count.min(total))
        .map(|index| filtered[(start + index) % total])
        .collect()
}

pub fn tags() -> Vec<&'static str> {
    vec!["tiktok", "hit", "rap", "kz", "rock", "vibes"]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rotation_wraps_and_keeps_unique() {
        let window = list(total() - 2, 6);
        assert_eq!(window.len(), 6);
        let mut queries: Vec<&str> = window.iter().map(|trend| trend.query).collect();
        queries.sort_unstable();
        queries.dedup();
        assert_eq!(queries.len(), 6);
    }

    #[test]
    fn tag_filter_returns_only_that_tag() {
        let tiktok = by_tag("tiktok", 0, 10);
        assert!(!tiktok.is_empty());
        assert!(tiktok.iter().all(|trend| trend.tag == "tiktok"));
        assert!(tiktok.iter().any(|trend| trend.query == "Мэддисон"));
    }

    #[test]
    fn daily_offset_is_stable_within_a_day() {
        let morning = 1_766_000_000_000;
        assert_eq!(daily_offset(morning), daily_offset(morning + 3_600_000));
        assert!(daily_offset(morning) < total());
    }

    #[test]
    fn has_regional_and_kazakh_entries() {
        assert!(CIS_TRENDS.iter().any(|trend| trend.tag == "kz"));
        assert!(CIS_TRENDS.iter().any(|trend| trend.query == "Скриптонит"));
        assert!(CIS_TRENDS.iter().any(|trend| trend.query == "q-pop"));
    }
}
