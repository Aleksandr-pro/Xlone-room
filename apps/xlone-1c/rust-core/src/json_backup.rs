//! JSON-бэкап Xlone 1C: свой сериализатор и парсер на чистом std
//! (без serde, чтобы крейт собирался офлайн и весил минимум).
//! Формат совместим с TypeScript-слоем экспорта.

use crate::inventory::Inventory;
use crate::model::{
    Category, Client, FieldDef, FieldType, FieldValue, Item, Movement, MovementType, Settings,
    SortKey,
};
use std::collections::BTreeMap;

fn esc_str(s: &str) -> String {
    let mut out = String::from("\"");
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn num_str(n: f64) -> String {
    if !n.is_finite() {
        return "0".to_string();
    }
    if n.fract() == 0.0 && n.abs() < 9.0e15 {
        format!("{}", n as i64)
    } else {
        format!("{}", n)
    }
}

fn field_value_json(v: &FieldValue) -> String {
    match v {
        FieldValue::Text(s) => esc_str(s),
        FieldValue::Number(n) => num_str(*n),
        FieldValue::Bool(b) => {
            if *b {
                "true".to_string()
            } else {
                "false".to_string()
            }
        }
    }
}

pub fn to_json(inv: &Inventory) -> String {
    let mut s = String::new();
    s.push_str("{\"app\":\"xlone-1c\",\"version\":1,\"categories\":[");
    let cats: Vec<String> = inv
        .categories
        .iter()
        .map(|c| {
            format!(
                "{{\"id\":{},\"name\":{},\"icon\":{},\"color\":{}}}",
                esc_str(&c.id),
                esc_str(&c.name),
                esc_str(&c.icon),
                esc_str(&c.color)
            )
        })
        .collect();
    s.push_str(&cats.join(","));
    s.push_str("],\"fields\":[");
    let fields: Vec<String> = inv
        .fields
        .iter()
        .map(|f| {
            let opts: Vec<String> = f.options.iter().map(|o| esc_str(o)).collect();
            let cat = match &f.category_id {
                Some(id) => esc_str(id),
                None => "null".to_string(),
            };
            format!(
                "{{\"id\":{},\"label\":{},\"type\":{},\"unit\":{},\"options\":[{}],\"required\":{},\"inList\":{},\"placeholder\":{},\"defaultValue\":{},\"categoryId\":{},\"group\":{}}}",
                esc_str(&f.id),
                esc_str(&f.label),
                esc_str(f.field_type.as_str()),
                esc_str(&f.unit),
                opts.join(","),
                f.required,
                f.in_list,
                esc_str(&f.placeholder),
                esc_str(&f.default_value),
                cat,
                esc_str(&f.group)
            )
        })
        .collect();
    s.push_str(&fields.join(","));
    s.push_str("],\"items\":[");
    let items: Vec<String> = inv
        .items
        .iter()
        .map(|it| {
            let mut field_parts: Vec<String> = Vec::new();
            let mut keys: Vec<&String> = it.fields.keys().collect();
            keys.sort();
            for k in keys {
                field_parts.push(format!(
                    "{}:{}",
                    esc_str(k),
                    field_value_json(&it.fields[k])
                ));
            }
            format!(
                "{{\"id\":{},\"name\":{},\"sku\":{},\"barcode\":{},\"brand\":{},\"categoryId\":{},\"qty\":{},\"unit\":{},\"perPack\":{},\"priceBuy\":{},\"priceSell\":{},\"minQty\":{},\"location\":{},\"supplier\":{},\"note\":{},\"photo\":{},\"photos\":{},\"favorite\":{},\"archived\":{},\"fields\":{{{}}},\"createdAt\":{},\"updatedAt\":{}}}",
                esc_str(&it.id),
                esc_str(&it.name),
                esc_str(&it.sku),
                esc_str(&it.barcode),
                esc_str(&it.brand),
                esc_str(&it.category_id),
                num_str(it.qty),
                esc_str(&it.unit),
                num_str(it.per_pack),
                num_str(it.price_buy),
                num_str(it.price_sell),
                num_str(it.min_qty),
                esc_str(&it.location),
                esc_str(&it.supplier),
                esc_str(&it.note),
                esc_str(&it.photo),
                format!("[{}]", it.photos.iter().map(|p| esc_str(p)).collect::<Vec<_>>().join(",")),
                it.favorite,
                it.archived,
                field_parts.join(","),
                it.created_ms,
                it.updated_ms
            )
        })
        .collect();
    s.push_str(&items.join(","));
    s.push_str("],\"movements\":[");
    let movs: Vec<String> = inv
        .movements
        .iter()
        .map(|m| {
            format!(
                "{{\"id\":{},\"itemId\":{},\"itemName\":{},\"type\":{},\"qtyDelta\":{},\"qtyAfter\":{},\"unit\":{},\"reason\":{},\"note\":{},\"date\":{},\"priceSell\":{},\"discountPct\":{},\"discountAmount\":{},\"clientId\":{},\"clientName\":{}}}",
                esc_str(&m.id),
                esc_str(&m.item_id),
                esc_str(&m.item_name),
                esc_str(m.movement_type.as_str()),
                num_str(m.qty_delta),
                num_str(m.qty_after),
                esc_str(&m.unit),
                esc_str(&m.reason),
                esc_str(&m.note),
                m.date_ms,
                num_str(m.price_sell),
                num_str(m.discount_pct),
                num_str(m.discount_amount),
                esc_str(&m.client_id),
                esc_str(&m.client_name)
            )
        })
        .collect();
    s.push_str(&movs.join(","));
    let clients_json: Vec<String> = inv
        .clients
        .iter()
        .map(|c| {
            format!(
                "{{\"id\":{},\"name\":{},\"phone\":{},\"discountPct\":{},\"note\":{},\"createdAt\":{}}}",
                esc_str(&c.id),
                esc_str(&c.name),
                esc_str(&c.phone),
                num_str(c.discount_pct),
                esc_str(&c.note),
                c.created_at_ms
            )
        })
        .collect();
    let clients_joined = clients_json.join(",");
    let st = &inv.settings;
    s.push_str(&format!(
        "],\"clients\":[{}],\"settings\":{{\"orgName\":{},\"currency\":{},\"defaultMarkupPct\":{},\"hidePrices\":{},\"confirmDelete\":{},\"showArchived\":{},\"catalogView\":{},\"showStock\":{},\"barcodeScanner\":{},\"packsEnabled\":{},\"photosEnabled\":{},\"movementsTab\":{},\"favoritesEnabled\":{},\"autoBarcode\":{},\"allowNegativeStock\":{},\"autoCheckUpdates\":{},\"discountsEnabled\":{},\"defaultSort\":{}}}}}",
        clients_joined,
        esc_str(&st.org_name),
        esc_str(&st.currency),
        num_str(st.default_markup_pct),
        st.hide_prices,
        st.confirm_delete,
        st.show_archived,
        esc_str(&st.catalog_view),
        st.show_stock,
        st.barcode_scanner,
        st.packs_enabled,
        st.photos_enabled,
        st.movements_tab,
        st.favorites_enabled,
        st.auto_barcode,
        st.allow_negative_stock,
        st.auto_check_updates,
        st.discounts_enabled,
        esc_str(SortKey::Name.as_str())
    ));
    s
}

// ---------------- Парсер JSON ----------------

#[derive(Debug, Clone, PartialEq)]
enum Json {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<Json>),
    Obj(Vec<(String, Json)>),
}

struct Parser {
    chars: Vec<char>,
    pos: usize,
}

impl Parser {
    fn new(s: &str) -> Self {
        Parser {
            chars: s.chars().collect(),
            pos: 0,
        }
    }

    fn peek(&self) -> Option<char> {
        self.chars.get(self.pos).copied()
    }

    fn bump(&mut self) -> Option<char> {
        let c = self.peek();
        if c.is_some() {
            self.pos += 1;
        }
        c
    }

    fn skip_ws(&mut self) {
        while matches!(self.peek(), Some(' ') | Some('\n') | Some('\r') | Some('\t')) {
            self.pos += 1;
        }
    }

    fn expect(&mut self, want: char) -> Result<(), String> {
        self.skip_ws();
        match self.bump() {
            Some(c) if c == want => Ok(()),
            other => Err(format!("ожидался '{}', получено {:?}", want, other)),
        }
    }

    fn parse_value(&mut self) -> Result<Json, String> {
        self.skip_ws();
        match self.peek() {
            Some('{') => self.parse_object(),
            Some('[') => self.parse_array(),
            Some('"') => Ok(Json::Str(self.parse_string()?)),
            Some('t') => self.parse_lit("true", Json::Bool(true)),
            Some('f') => self.parse_lit("false", Json::Bool(false)),
            Some('n') => self.parse_lit("null", Json::Null),
            Some('-') | Some('0'..='9') => self.parse_number(),
            other => Err(format!("неожиданный символ {:?}", other)),
        }
    }

    fn parse_lit(&mut self, lit: &str, value: Json) -> Result<Json, String> {
        for want in lit.chars() {
            if self.bump() != Some(want) {
                return Err(format!("битый литерал, ожидался {}", lit));
            }
        }
        Ok(value)
    }

    fn parse_number(&mut self) -> Result<Json, String> {
        let start = self.pos;
        while matches!(self.peek(), Some('-') | Some('+') | Some('.') | Some('e') | Some('E') | Some('0'..='9')) {
            self.pos += 1;
        }
        let text: String = self.chars[start..self.pos].iter().collect();
        text.parse::<f64>()
            .map(Json::Num)
            .map_err(|_| format!("битое число: {}", text))
    }

    fn parse_hex4(&mut self) -> Result<u32, String> {
        let mut v: u32 = 0;
        for _ in 0..4 {
            let c = self.bump().ok_or("обрыв \\u escape")?;
            let d = c.to_digit(16).ok_or("битый \\u escape")?;
            v = v * 16 + d;
        }
        Ok(v)
    }

    fn parse_string(&mut self) -> Result<String, String> {
        self.expect('"')?;
        let mut out = String::new();
        loop {
            match self.bump() {
                None => return Err("незакрытая строка".to_string()),
                Some('"') => return Ok(out),
                Some('\\') => match self.bump() {
                    Some('"') => out.push('"'),
                    Some('\\') => out.push('\\'),
                    Some('/') => out.push('/'),
                    Some('b') => out.push('\u{0008}'),
                    Some('f') => out.push('\u{000C}'),
                    Some('n') => out.push('\n'),
                    Some('r') => out.push('\r'),
                    Some('t') => out.push('\t'),
                    Some('u') => {
                        let hi = self.parse_hex4()?;
                        if (0xD800..0xDC00).contains(&hi)
                            && self.peek() == Some('\\')
                            && self.chars.get(self.pos + 1) == Some(&'u')
                        {
                            self.bump();
                            self.bump();
                            let lo = self.parse_hex4()?;
                            let cp = 0x10000 + ((hi - 0xD800) << 10) + (lo.saturating_sub(0xDC00));
                            out.push(char::from_u32(cp).unwrap_or('\u{FFFD}'));
                        } else {
                            out.push(char::from_u32(hi).unwrap_or('\u{FFFD}'));
                        }
                    }
                    other => return Err(format!("битый escape {:?}", other)),
                },
                Some(c) => out.push(c),
            }
        }
    }

    fn parse_array(&mut self) -> Result<Json, String> {
        self.expect('[')?;
        let mut items = Vec::new();
        self.skip_ws();
        if self.peek() == Some(']') {
            self.bump();
            return Ok(Json::Arr(items));
        }
        loop {
            items.push(self.parse_value()?);
            self.skip_ws();
            match self.bump() {
                Some(',') => continue,
                Some(']') => return Ok(Json::Arr(items)),
                other => return Err(format!("ожидалась ',' или ']', получено {:?}", other)),
            }
        }
    }

    fn parse_object(&mut self) -> Result<Json, String> {
        self.expect('{')?;
        let mut pairs = Vec::new();
        self.skip_ws();
        if self.peek() == Some('}') {
            self.bump();
            return Ok(Json::Obj(pairs));
        }
        loop {
            self.skip_ws();
            let key = self.parse_string()?;
            self.expect(':')?;
            let val = self.parse_value()?;
            pairs.push((key, val));
            self.skip_ws();
            match self.bump() {
                Some(',') => continue,
                Some('}') => return Ok(Json::Obj(pairs)),
                other => return Err(format!("ожидалась ',' или '}}', получено {:?}", other)),
            }
        }
    }
}

fn obj_get<'a>(obj: &'a [(String, Json)], key: &str) -> Option<&'a Json> {
    obj.iter().find(|(k, _)| k == key).map(|(_, v)| v)
}

fn as_str(v: Option<&Json>) -> String {
    match v {
        Some(Json::Str(s)) => s.clone(),
        Some(Json::Num(n)) => crate::model::fmt_num(*n),
        Some(Json::Bool(b)) => {
            if *b {
                "true".to_string()
            } else {
                "false".to_string()
            }
        }
        _ => String::new(),
    }
}

fn as_f64(v: Option<&Json>) -> f64 {
    match v {
        Some(Json::Num(n)) => *n,
        Some(Json::Str(s)) => s.replace(',', ".").parse::<f64>().unwrap_or(0.0),
        _ => 0.0,
    }
}

fn as_bool(v: Option<&Json>) -> bool {
    matches!(v, Some(Json::Bool(true)))
}

fn as_arr(v: Option<&Json>) -> Vec<Json> {
    match v {
        Some(Json::Arr(a)) => a.clone(),
        _ => Vec::new(),
    }
}

fn as_obj(v: Option<&Json>) -> Vec<(String, Json)> {
    match v {
        Some(Json::Obj(o)) => o.clone(),
        _ => Vec::new(),
    }
}

pub fn from_json(text: &str) -> Result<Inventory, String> {
    let mut parser = Parser::new(text);
    let root = parser.parse_value()?;
    let root_obj = as_obj(Some(&root));
    if root_obj.is_empty() {
        return Err("корень JSON не объект".to_string());
    }
    // Совместимость: TS-экспорт оборачивает состояние в ключ "state".
    let body: Vec<(String, Json)> = match obj_get(&root_obj, "state") {
        Some(Json::Obj(inner)) => inner.clone(),
        _ => root_obj,
    };

    let mut inv = Inventory::new();

    if let Some(Json::Obj(st)) = obj_get(&body, "settings") {
        let mut settings = Settings::default();
        let org = as_str(obj_get(st, "orgName"));
        if !org.is_empty() {
            settings.org_name = org;
        }
        // Валюта только тенге: приложение для Казахстана, чужие валюты не поддерживаем.
        settings.currency = "₸".to_string();
        settings.default_markup_pct = as_f64(obj_get(st, "defaultMarkupPct"));
        settings.hide_prices = as_bool(obj_get(st, "hidePrices"));
        settings.confirm_delete = as_bool(obj_get(st, "confirmDelete"));
        settings.show_archived = as_bool(obj_get(st, "showArchived"));
        let cv = as_str(obj_get(st, "catalogView"));
        if !cv.is_empty() {
            settings.catalog_view = cv;
        }
        if obj_get(st, "showStock").is_some() {
            settings.show_stock = as_bool(obj_get(st, "showStock"));
        }
        if obj_get(st, "barcodeScanner").is_some() {
            settings.barcode_scanner = as_bool(obj_get(st, "barcodeScanner"));
        }
        if obj_get(st, "packsEnabled").is_some() {
            settings.packs_enabled = as_bool(obj_get(st, "packsEnabled"));
        }
        if obj_get(st, "photosEnabled").is_some() {
            settings.photos_enabled = as_bool(obj_get(st, "photosEnabled"));
        }
        if obj_get(st, "movementsTab").is_some() {
            settings.movements_tab = as_bool(obj_get(st, "movementsTab"));
        }
        if obj_get(st, "favoritesEnabled").is_some() {
            settings.favorites_enabled = as_bool(obj_get(st, "favoritesEnabled"));
        }
        if obj_get(st, "autoBarcode").is_some() {
            settings.auto_barcode = as_bool(obj_get(st, "autoBarcode"));
        }
        if obj_get(st, "allowNegativeStock").is_some() {
            settings.allow_negative_stock = as_bool(obj_get(st, "allowNegativeStock"));
        }
        if obj_get(st, "autoCheckUpdates").is_some() {
            settings.auto_check_updates = as_bool(obj_get(st, "autoCheckUpdates"));
        }
        if obj_get(st, "discountsEnabled").is_some() {
            settings.discounts_enabled = as_bool(obj_get(st, "discountsEnabled"));
        }
        inv.settings = settings;
    }

    for c in as_arr(obj_get(&body, "categories")) {
        let o = as_obj(Some(&c));
        inv.categories.push(Category {
            id: as_str(obj_get(&o, "id")),
            name: as_str(obj_get(&o, "name")),
            icon: as_str(obj_get(&o, "icon")),
            color: as_str(obj_get(&o, "color")),
        });
    }

    for f in as_arr(obj_get(&body, "fields")) {
        let o = as_obj(Some(&f));
        let options: Vec<String> = as_arr(obj_get(&o, "options")).iter().map(|v| as_str(Some(v))).collect();
        let cat_raw = obj_get(&o, "categoryId");
        let category_id = match cat_raw {
            Some(Json::Str(s)) if !s.is_empty() => Some(s.clone()),
            _ => None,
        };
        inv.fields.push(FieldDef {
            id: as_str(obj_get(&o, "id")),
            label: as_str(obj_get(&o, "label")),
            field_type: FieldType::parse(&as_str(obj_get(&o, "type"))),
            unit: as_str(obj_get(&o, "unit")),
            options,
            required: as_bool(obj_get(&o, "required")),
            in_list: !matches!(obj_get(&o, "inList"), Some(Json::Bool(false))),
            placeholder: as_str(obj_get(&o, "placeholder")),
            default_value: as_str(obj_get(&o, "defaultValue")),
            category_id,
            group: as_str(obj_get(&o, "group")),
        });
    }

    for it in as_arr(obj_get(&body, "items")) {
        let o = as_obj(Some(&it));
        let mut fields: BTreeMap<String, FieldValue> = BTreeMap::new();
        for (key, val) in as_obj(obj_get(&o, "fields")) {
            let ftype = inv
                .fields
                .iter()
                .find(|f| f.id == key)
                .map(|f| f.field_type.clone());
            let fv = match val {
                Json::Bool(b) => FieldValue::Bool(b),
                Json::Num(n) => FieldValue::Number(n),
                Json::Str(s) => {
                    // Строковое число у числового поля превращаем в число.
                    let is_num = matches!(
                        ftype,
                        Some(FieldType::Number)
                            | Some(FieldType::Integer)
                            | Some(FieldType::Price)
                            | Some(FieldType::Diameter)
                    );
                    if is_num {
                        if let Ok(n) = s.replace(',', ".").parse::<f64>() {
                            FieldValue::Number(n)
                        } else {
                            FieldValue::Text(s)
                        }
                    } else {
                        FieldValue::Text(s)
                    }
                }
                _ => continue,
            };
            fields.insert(key, fv);
        }
        inv.items.push(Item {
            id: as_str(obj_get(&o, "id")),
            name: as_str(obj_get(&o, "name")),
            sku: as_str(obj_get(&o, "sku")),
            barcode: as_str(obj_get(&o, "barcode")),
            brand: as_str(obj_get(&o, "brand")),
            category_id: as_str(obj_get(&o, "categoryId")),
            qty: as_f64(obj_get(&o, "qty")),
            unit: {
                let u = as_str(obj_get(&o, "unit"));
                if u.is_empty() {
                    "шт".to_string()
                } else {
                    u
                }
            },
            per_pack: as_f64(obj_get(&o, "perPack")),
            price_buy: as_f64(obj_get(&o, "priceBuy")),
            price_sell: as_f64(obj_get(&o, "priceSell")),
            min_qty: as_f64(obj_get(&o, "minQty")),
            location: as_str(obj_get(&o, "location")),
            supplier: as_str(obj_get(&o, "supplier")),
            note: as_str(obj_get(&o, "note")),
            photo: as_str(obj_get(&o, "photo")),
            photos: {
                let arr = as_arr(obj_get(&o, "photos"));
                if arr.is_empty() {
                    let single = as_str(obj_get(&o, "photo"));
                    if single.is_empty() {
                        Vec::new()
                    } else {
                        vec![single]
                    }
                } else {
                    arr.iter()
                        .filter_map(|v| {
                            let text = as_str(Some(v));
                            if text.is_empty() {
                                None
                            } else {
                                Some(text)
                            }
                        })
                        .collect()
                }
            },
            favorite: as_bool(obj_get(&o, "favorite")),
            archived: as_bool(obj_get(&o, "archived")),
            fields,
            created_ms: as_f64(obj_get(&o, "createdAt")) as i64,
            updated_ms: as_f64(obj_get(&o, "updatedAt")) as i64,
        });
    }

    for m in as_arr(obj_get(&body, "movements")) {
        let o = as_obj(Some(&m));
        inv.movements.push(Movement {
            id: as_str(obj_get(&o, "id")),
            item_id: as_str(obj_get(&o, "itemId")),
            item_name: as_str(obj_get(&o, "itemName")),
            movement_type: MovementType::parse(&as_str(obj_get(&o, "type"))),
            qty_delta: as_f64(obj_get(&o, "qtyDelta")),
            qty_after: as_f64(obj_get(&o, "qtyAfter")),
            unit: as_str(obj_get(&o, "unit")),
            reason: as_str(obj_get(&o, "reason")),
            note: as_str(obj_get(&o, "note")),
            date_ms: as_f64(obj_get(&o, "date")) as i64,
            price_sell: as_f64(obj_get(&o, "priceSell")),
            discount_pct: as_f64(obj_get(&o, "discountPct")),
            discount_amount: as_f64(obj_get(&o, "discountAmount")),
            client_id: as_str(obj_get(&o, "clientId")),
            client_name: as_str(obj_get(&o, "clientName")),
        });
    }

    for c in as_arr(obj_get(&body, "clients")) {
        let o = as_obj(Some(&c));
        inv.clients.push(Client {
            id: as_str(obj_get(&o, "id")),
            name: as_str(obj_get(&o, "name")),
            phone: as_str(obj_get(&o, "phone")),
            discount_pct: as_f64(obj_get(&o, "discountPct")),
            note: as_str(obj_get(&o, "note")),
            created_at_ms: as_f64(obj_get(&o, "createdAt")) as i64,
        });
    }

    if inv.items.is_empty() && inv.categories.is_empty() && inv.fields.is_empty() {
        return Err("это не файл бэкапа Xlone 1C".to_string());
    }
    // Новые id после импорта не должны пересекаться со старыми.
    inv.bump_id_counter(100_000);
    Ok(inv)
}
