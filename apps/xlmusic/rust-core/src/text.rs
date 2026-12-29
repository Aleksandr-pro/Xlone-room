//! Нормализация текста, транслитерация RU<->LAT и метрики похожести.
//!
//! Именно этот модуль позволяет находить «тот самый» трек, когда плейлист
//! переносят с другой платформы: там он `Enya — Only Time (Remastered 2001)`,
//! а в открытом каталоге — `Enya - Only Time`.

const NOISE_WORDS: &[&str] = &[
    "remaster", "remastered", "remasterizado", "remix", "rmx", "version", "edit", "radio",
    "extended", "live", "official", "video", "audio", "lyrics", "lyric", "hd", "hq", "mv",
    "clip", "feat", "ft", "prod", "instrumental", "cover", "slowed", "reverb", "speed", "up",
    "sped", "nightcore", "bonus", "track", "deluxe", "mono", "stereo", "explicit", "clean",
    "original", "mix", "demo", "acoustic", "album", "single", "хит", "минус", "минусовка",
    "кавер", "ремикс", "версия", "лайв", "живой", "концерт", "клип", "премьера", "премьера.",
];

/// Приводит строку к сравнимому виду: нижний регистр, ё→е, без пунктуации,
/// без «шумовых» пометок вроде (Remastered 2011) или [Official Video].
pub fn normalize(input: &str) -> String {
    let mut cleaned = String::with_capacity(input.len());
    let mut depth: i32 = 0;
    for ch in input.chars() {
        match ch {
            '(' | '[' | '{' => {
                depth += 1;
                cleaned.push(' ');
                continue;
            }
            ')' | ']' | '}' => {
                depth = (depth - 1).max(0);
                cleaned.push(' ');
                continue;
            }
            _ => {}
        }
        if depth > 0 {
            // Внутри скобок оставляем только текст: отфильтруем позже по словам.
            cleaned.push(ch);
        } else {
            cleaned.push(ch);
        }
    }

    let lowered = cleaned.to_lowercase().replace('ё', "е").replace('Ё', "е");
    let mut words: Vec<String> = Vec::new();
    for raw in lowered.split(|c: char| !c.is_alphanumeric()) {
        if raw.is_empty() {
            continue;
        }
        if NOISE_WORDS.contains(&raw) {
            continue;
        }
        // Отбрасываем годы и номера версий: 2001, 2011, remaster 2011.
        if raw.len() == 4 && raw.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        words.push(raw.to_string());
    }
    words.join(" ")
}

/// Транслитерация: кириллица → латиница (для сопоставления RU-треков с
/// международными каталогами) и снятие диакритики с латиницы.
pub fn transliterate(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let mapped: &str = match ch {
            'а' => "a",
            'б' => "b",
            'в' => "v",
            'г' => "g",
            'д' => "d",
            'е' | 'ё' => "e",
            'ж' => "zh",
            'з' => "z",
            'и' => "i",
            'й' => "y",
            'к' => "k",
            'л' => "l",
            'м' => "m",
            'н' => "n",
            'о' => "o",
            'п' => "p",
            'р' => "r",
            'с' => "s",
            'т' => "t",
            'у' => "u",
            'ф' => "f",
            'х' => "kh",
            'ц' => "ts",
            'ч' => "ch",
            'ш' => "sh",
            'щ' => "sch",
            'ъ' | 'ь' => "",
            'ы' => "y",
            'э' => "e",
            'ю' => "yu",
            'я' => "ya",
            'і' => "i",
            'ї' => "yi",
            'є' => "ye",
            'ґ' => "g",
            'ў' => "u",
            'ә' => "a",
            'ғ' => "g",
            'қ' => "q",
            'ң' => "n",
            'ө' => "o",
            'ұ' => "u",
            'ү' => "u",
            'һ' => "h",
            'А' => "A",
            'Б' => "B",
            'В' => "V",
            'Г' => "G",
            'Д' => "D",
            'Е' | 'Ё' => "E",
            'Ж' => "Zh",
            'З' => "Z",
            'И' => "I",
            'Й' => "Y",
            'К' => "K",
            'Л' => "L",
            'М' => "M",
            'Н' => "N",
            'О' => "O",
            'П' => "P",
            'Р' => "R",
            'С' => "S",
            'Т' => "T",
            'У' => "U",
            'Ф' => "F",
            'Х' => "Kh",
            'Ц' => "Ts",
            'Ч' => "Ch",
            'Ш' => "Sh",
            'Щ' => "Sch",
            'Ъ' | 'Ь' => "",
            'Ы' => "Y",
            'Э' => "E",
            'Ю' => "Yu",
            'Я' => "Ya",
            'ä' | 'å' | 'ą' | 'á' | 'à' | 'â' => "a",
            'é' | 'è' | 'ê' | 'ë' | 'ę' => "e",
            'í' | 'ì' | 'î' | 'ï' => "i",
            'ó' | 'ò' | 'ô' | 'ö' | 'ø' | 'ő' => "o",
            'ú' | 'ù' | 'û' | 'ü' | 'ű' => "u",
            'ñ' | 'ń' => "n",
            'ç' | 'ć' | 'č' => "c",
            'š' | 'ś' => "s",
            'ž' | 'ź' | 'ż' => "z",
            'ý' | 'ÿ' => "y",
            'ğ' => "g",
            'ş' => "s",
            'ı' => "i",
            other => {
                out.push(other);
                continue;
            }
        };
        out.push_str(mapped);
    }
    out
}

/// Токены нормализованной строки без однобуквенных «мусорных» кусков.
pub fn tokens(input: &str) -> Vec<String> {
    normalize(input)
        .split_whitespace()
        .filter(|w| w.len() > 1 || w.chars().all(|c| c.is_ascii_digit()))
        .map(|w| w.to_string())
        .collect()
}

/// Коэффициент Dice по биграммам — устойчив к опечаткам и разной пунктуации.
pub fn dice(a: &str, b: &str) -> f64 {
    let a_chars: Vec<char> = a.chars().filter(|c| !c.is_whitespace()).collect();
    let b_chars: Vec<char> = b.chars().filter(|c| !c.is_whitespace()).collect();
    if a_chars.is_empty() || b_chars.is_empty() {
        return 0.0;
    }
    if a_chars == b_chars {
        return 1.0;
    }
    if a_chars.len() < 2 || b_chars.len() < 2 {
        return if a_chars == b_chars { 1.0 } else { 0.0 };
    }
    let mut a_grams: Vec<String> = Vec::with_capacity(a_chars.len() - 1);
    for i in 0..a_chars.len() - 1 {
        a_grams.push(format!("{}{}", a_chars[i], a_chars[i + 1]));
    }
    let mut b_grams: Vec<String> = Vec::with_capacity(b_chars.len() - 1);
    for i in 0..b_chars.len() - 1 {
        b_grams.push(format!("{}{}", b_chars[i], b_chars[i + 1]));
    }
    let mut used = vec![false; b_grams.len()];
    let mut hits = 0usize;
    for gram in &a_grams {
        for (index, candidate) in b_grams.iter().enumerate() {
            if !used[index] && candidate == gram {
                used[index] = true;
                hits += 1;
                break;
            }
        }
    }
    (2.0 * hits as f64) / ((a_grams.len() + b_grams.len()) as f64)
}

/// Похожесть строк 0..1 с учётом транслитерации и вложенности токенов.
pub fn similarity(a: &str, b: &str) -> f64 {
    let na = normalize(a);
    let nb = normalize(b);
    if na.is_empty() || nb.is_empty() {
        return 0.0;
    }
    if na == nb {
        return 1.0;
    }

    let direct = dice(&na, &nb);
    let latin_a = normalize(&transliterate(&na));
    let latin_b = normalize(&transliterate(&nb));
    let latin = dice(&latin_a, &latin_b);

    let ta = tokens(&na);
    let tb = tokens(&nb);
    let containment = if ta.is_empty() || tb.is_empty() {
        0.0
    } else {
        let mut hits = 0usize;
        for token in &ta {
            if tb.iter().any(|other| other == token || dice(token, other) > 0.82) {
                hits += 1;
            }
        }
        hits as f64 / ta.len().max(tb.len()) as f64
    };

    let best = direct.max(latin).max(containment * 0.94);
    // Небольшой бонус за совпадающее начало — «Numb» vs «Numb (Live)».
    let prefix_bonus = if latin_a.starts_with(&latin_b) || latin_b.starts_with(&latin_a) {
        0.06
    } else {
        0.0
    };
    (best + prefix_bonus).min(1.0)
}

/// Разбирает длительность из строки вида `3:45`, `1:02:33`, `225` (секунды).
pub fn parse_duration_ms(raw: &str) -> i64 {
    let text = raw.trim();
    if text.is_empty() {
        return 0;
    }
    if text.contains(':') {
        let parts: Vec<&str> = text.split(':').collect();
        let mut total: f64 = 0.0;
        for part in &parts {
            let value: f64 = part.trim().parse().unwrap_or(0.0);
            total = total * 60.0 + value;
        }
        return (total * 1000.0) as i64;
    }
    if let Ok(seconds) = text.parse::<f64>() {
        // Значения < 10000 считаем секундами, большие — миллисекундами.
        if seconds < 10000.0 {
            return (seconds * 1000.0) as i64;
        }
        return seconds as i64;
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalization_strips_noise() {
        assert_eq!(normalize("Enya - Only Time (Remastered 2001)"), "enya only time");
        assert_eq!(normalize("Кино — Группа крови [Official Video]"), "кино группа крови");
        assert_eq!(normalize("Ёлка — Прованс"), "елка прованс");
    }

    #[test]
    fn transliteration_matches_latin() {
        let score = similarity("Кино - Группа крови", "Kino - Gruppa Krovi");
        assert!(score > 0.7, "score = {score}");
    }

    #[test]
    fn similarity_handles_typos() {
        assert!(similarity("The Weeknd - Blinding Lights", "Weeknd Blinding Light") > 0.8);
        assert!(similarity("Nirvana - Smells Like Teen Spirit", "Nirvana - Come As You Are") < 0.6);
    }

    #[test]
    fn durations() {
        assert_eq!(parse_duration_ms("3:45"), 225_000);
        assert_eq!(parse_duration_ms("1:02:33"), 3_753_000);
        assert_eq!(parse_duration_ms("225"), 225_000);
    }
}
