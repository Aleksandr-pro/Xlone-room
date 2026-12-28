//! Минимальный JSON: парсер и сериализатор без внешних зависимостей.
//!
//! Ядро приложения общается с интерфейсом только через JSON, поэтому
//! здесь нет ничего лишнего: разбор, вывод и несколько удобных хелперов.

use std::fmt::Write as _;

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<Value>),
    Obj(Vec<(String, Value)>),
}

impl Value {
    pub fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Value::Obj(pairs) => pairs.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    pub fn str_of(&self, key: &str) -> Option<&str> {
        self.get(key).and_then(|v| v.as_str())
    }

    pub fn num_of(&self, key: &str) -> Option<f64> {
        self.get(key).and_then(|v| v.as_f64())
    }

    pub fn int_of(&self, key: &str) -> Option<i64> {
        self.num_of(key).map(|n| n as i64)
    }

    pub fn bool_of(&self, key: &str) -> Option<bool> {
        self.get(key).and_then(|v| v.as_bool())
    }

    pub fn arr_of(&self, key: &str) -> Vec<Value> {
        self.get(key).and_then(|v| v.as_arr()).map(|a| a.to_vec()).unwrap_or_default()
    }

    pub fn str_list(&self, key: &str) -> Vec<String> {
        self.arr_of(key).iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect()
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::Str(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Value::Num(n) => Some(*n),
            _ => None,
        }
    }

    pub fn as_bool(&self) -> Option<bool> {
        match self {
            Value::Bool(b) => Some(*b),
            _ => None,
        }
    }

    pub fn as_arr(&self) -> Option<&Vec<Value>> {
        match self {
            Value::Arr(a) => Some(a),
            _ => None,
        }
    }

    pub fn is_null(&self) -> bool {
        matches!(self, Value::Null)
    }

    pub fn to_json(&self) -> String {
        let mut out = String::new();
        self.write_json(&mut out);
        out
    }

    fn write_json(&self, out: &mut String) {
        match self {
            Value::Null => out.push_str("null"),
            Value::Bool(true) => out.push_str("true"),
            Value::Bool(false) => out.push_str("false"),
            Value::Num(n) => out.push_str(&format_num(*n)),
            Value::Str(s) => write_string(s, out),
            Value::Arr(items) => {
                out.push('[');
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    item.write_json(out);
                }
                out.push(']');
            }
            Value::Obj(pairs) => {
                out.push('{');
                for (i, (k, v)) in pairs.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    write_string(k, out);
                    out.push(':');
                    v.write_json(out);
                }
                out.push('}');
            }
        }
    }

    pub fn parse(text: &str) -> Result<Value, String> {
        let mut parser = Parser { bytes: text.as_bytes(), pos: 0 };
        parser.skip_ws();
        let value = parser.parse_value(0)?;
        parser.skip_ws();
        if parser.pos != parser.bytes.len() {
            return Err(format!("лишние данные в JSON на позиции {}", parser.pos));
        }
        Ok(value)
    }
}

fn format_num(n: f64) -> String {
    if !n.is_finite() {
        return "0".to_string();
    }
    if n.fract() == 0.0 && n.abs() < 1e15 {
        return format!("{}", n as i64);
    }
    let mut s = String::new();
    let _ = write!(s, "{}", n);
    s
}

fn write_string(s: &str, out: &mut String) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

struct Parser<'a> {
    bytes: &'a [u8],
    pos: usize,
}

const MAX_DEPTH: usize = 64;

impl<'a> Parser<'a> {
    fn skip_ws(&mut self) {
        while self.pos < self.bytes.len() {
            match self.bytes[self.pos] {
                b' ' | b'\n' | b'\r' | b'\t' => self.pos += 1,
                _ => break,
            }
        }
    }

    fn parse_value(&mut self, depth: usize) -> Result<Value, String> {
        if depth > MAX_DEPTH {
            return Err("слишком глубокая вложенность JSON".to_string());
        }
        self.skip_ws();
        let byte = *self.bytes.get(self.pos).ok_or("неожиданный конец JSON")?;
        match byte {
            b'{' => self.parse_object(depth),
            b'[' => self.parse_array(depth),
            b'"' => Ok(Value::Str(self.parse_string()?)),
            b't' => self.parse_literal("true", Value::Bool(true)),
            b'f' => self.parse_literal("false", Value::Bool(false)),
            b'n' => self.parse_literal("null", Value::Null),
            _ => self.parse_number(),
        }
    }

    fn parse_literal(&mut self, word: &str, value: Value) -> Result<Value, String> {
        if self.bytes.len() < self.pos + word.len() {
            return Err("обрезанный литерал JSON".to_string());
        }
        if &self.bytes[self.pos..self.pos + word.len()] != word.as_bytes() {
            return Err(format!("ожидалось {}", word));
        }
        self.pos += word.len();
        Ok(value)
    }

    fn parse_object(&mut self, depth: usize) -> Result<Value, String> {
        self.pos += 1; // {
        let mut pairs: Vec<(String, Value)> = Vec::new();
        self.skip_ws();
        if self.bytes.get(self.pos) == Some(&b'}') {
            self.pos += 1;
            return Ok(Value::Obj(pairs));
        }
        loop {
            self.skip_ws();
            let key = self.parse_string()?;
            self.skip_ws();
            if self.bytes.get(self.pos) != Some(&b':') {
                return Err("ожидалось ':' в объекте".to_string());
            }
            self.pos += 1;
            let value = self.parse_value(depth + 1)?;
            pairs.push((key, value));
            self.skip_ws();
            match self.bytes.get(self.pos) {
                Some(&b',') => {
                    self.pos += 1;
                }
                Some(&b'}') => {
                    self.pos += 1;
                    return Ok(Value::Obj(pairs));
                }
                _ => return Err("ожидалось ',' или '}' в объекте".to_string()),
            }
        }
    }

    fn parse_array(&mut self, depth: usize) -> Result<Value, String> {
        self.pos += 1; // [
        let mut items = Vec::new();
        self.skip_ws();
        if self.bytes.get(self.pos) == Some(&b']') {
            self.pos += 1;
            return Ok(Value::Arr(items));
        }
        loop {
            items.push(self.parse_value(depth + 1)?);
            self.skip_ws();
            match self.bytes.get(self.pos) {
                Some(&b',') => {
                    self.pos += 1;
                }
                Some(&b']') => {
                    self.pos += 1;
                    return Ok(Value::Arr(items));
                }
                _ => return Err("ожидалось ',' или ']' в массиве".to_string()),
            }
        }
    }

    fn parse_string(&mut self) -> Result<String, String> {
        if self.bytes.get(self.pos) != Some(&b'"') {
            return Err("ожидалась строка".to_string());
        }
        self.pos += 1;
        let mut out = String::new();
        loop {
            let byte = *self.bytes.get(self.pos).ok_or("незакрытая строка")?;
            match byte {
                b'"' => {
                    self.pos += 1;
                    return Ok(out);
                }
                b'\\' => {
                    self.pos += 1;
                    let esc = *self.bytes.get(self.pos).ok_or("обрезанный escape")?;
                    self.pos += 1;
                    match esc {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{8}'),
                        b'f' => out.push('\u{c}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let cp = self.parse_hex4()?;
                            if (0xD800..0xDC00).contains(&cp) {
                                if self.bytes.get(self.pos) == Some(&b'\\')
                                    && self.bytes.get(self.pos + 1) == Some(&b'u')
                                {
                                    self.pos += 2;
                                    let low = self.parse_hex4()?;
                                    if (0xDC00..0xE000).contains(&low) {
                                        let code = 0x10000 + ((cp - 0xD800) << 10) + (low - 0xDC00);
                                        out.push(char::from_u32(code).unwrap_or('\u{fffd}'));
                                    } else {
                                        out.push('\u{fffd}');
                                    }
                                } else {
                                    out.push('\u{fffd}');
                                }
                            } else {
                                out.push(char::from_u32(cp).unwrap_or('\u{fffd}'));
                            }
                        }
                        _ => return Err("неизвестный escape".to_string()),
                    }
                }
                _ => {
                    let rest = std::str::from_utf8(&self.bytes[self.pos..])
                        .map_err(|_| "некорректный UTF-8".to_string())?;
                    let ch = rest.chars().next().ok_or("пустая строка")?;
                    out.push(ch);
                    self.pos += ch.len_utf8();
                }
            }
        }
    }

    fn parse_hex4(&mut self) -> Result<u32, String> {
        if self.pos + 4 > self.bytes.len() {
            return Err("обрезанный \\u escape".to_string());
        }
        let chunk = std::str::from_utf8(&self.bytes[self.pos..self.pos + 4])
            .map_err(|_| "некорректный \\u escape".to_string())?;
        let value = u32::from_str_radix(chunk, 16).map_err(|_| "некорректный \\u escape".to_string())?;
        self.pos += 4;
        Ok(value)
    }

    fn parse_number(&mut self) -> Result<Value, String> {
        let start = self.pos;
        while let Some(&b) = self.bytes.get(self.pos) {
            match b {
                b'-' | b'+' | b'.' | b'e' | b'E' | b'0'..=b'9' => self.pos += 1,
                _ => break,
            }
        }
        if start == self.pos {
            return Err("ожидалось значение".to_string());
        }
        let text = std::str::from_utf8(&self.bytes[start..self.pos]).map_err(|_| "плохое число".to_string())?;
        text.parse::<f64>().map(Value::Num).map_err(|_| format!("плохое число: {}", text))
    }
}

// --- Хелперы для сборки JSON -------------------------------------------------

pub fn s(text: impl Into<String>) -> Value {
    Value::Str(text.into())
}

pub trait ToF64 {
    fn to_f64(self) -> f64;
}

macro_rules! impl_to_f64 {
    ($($t:ty),*) => {
        $(impl ToF64 for $t {
            fn to_f64(self) -> f64 {
                self as f64
            }
        })*
    };
}

impl_to_f64!(f32, f64, i8, i16, i32, i64, u8, u16, u32, u64, usize);

pub fn n<T: ToF64>(value: T) -> Value {
    Value::Num(value.to_f64())
}

/// `None` превращается в `null` — удобно для необязательных полей JSON.
pub fn opt(value: Option<Value>) -> Value {
    value.unwrap_or(Value::Null)
}

pub fn b(value: bool) -> Value {
    Value::Bool(value)
}

pub fn arr(items: Vec<Value>) -> Value {
    Value::Arr(items)
}

pub fn obj(pairs: Vec<(&str, Value)>) -> Value {
    Value::Obj(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

pub fn obj_opt(pairs: Vec<(&str, Option<Value>)>) -> Value {
    Value::Obj(
        pairs
            .into_iter()
            .filter_map(|(k, v)| v.map(|v| (k.to_string(), v)))
            .collect(),
    )
}

pub fn strs(items: &[String]) -> Value {
    Value::Arr(items.iter().map(|s| Value::Str(s.clone())).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_simple() {
        let text = r#"{"a":1,"b":[true,false,null],"c":"привет"}"#;
        let value = Value::parse(text).unwrap();
        assert_eq!(value.to_json(), text);
    }

    #[test]
    fn parses_escapes_and_unicode() {
        let value = Value::parse(r#""тест \n \"кавычки\" \u0416""#).unwrap();
        assert_eq!(value.as_str().unwrap(), "тест \n \"кавычки\" Ж");
    }

    #[test]
    fn parses_surrogate_pair() {
        let value = Value::parse(r#""\ud83d\ude00""#).unwrap();
        assert_eq!(value.as_str().unwrap(), "😀");
    }

    #[test]
    fn serializes_control_chars() {
        let value = Value::Str("a\u{1}b\"c\\d\n".to_string());
        assert_eq!(value.to_json(), r#""a\u0001b\"c\\d\n""#);
        let back = Value::parse(&value.to_json()).unwrap();
        assert_eq!(back, value);
    }

    #[test]
    fn numbers_keep_integer_form() {
        assert_eq!(n(10).to_json(), "10");
        assert_eq!(n(0.5).to_json(), "0.5");
        assert_eq!(n(-3).to_json(), "-3");
    }

    #[test]
    fn rejects_garbage() {
        assert!(Value::parse("{").is_err());
        assert!(Value::parse("{} x").is_err());
        assert!(Value::parse("[1,]").is_err());
    }

    #[test]
    fn deep_nesting_is_limited() {
        let text = "[".repeat(200) + &"]".repeat(200);
        assert!(Value::parse(&text).is_err());
    }

    #[test]
    fn helpers_build_objects() {
        let value = obj(vec![
            ("name", s("Контур")),
            ("size", n(3)),
            ("ok", b(true)),
            ("list", strs(&["a".to_string()])),
            ("skip", Value::Null),
        ]);
        assert_eq!(value.str_of("name"), Some("Контур"));
        assert_eq!(value.int_of("size"), Some(3));
        assert_eq!(value.bool_of("ok"), Some(true));
        assert_eq!(value.str_list("list"), vec!["a".to_string()]);
        assert_eq!(value.to_json(), r#"{"name":"Контур","size":3,"ok":true,"list":["a"],"skip":null}"#);
    }
}
