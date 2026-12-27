//! CSV: экспорт для Excel/1С (разделитель «;», BOM) и импорт обратно.
//! Зеркало TypeScript-слоя (src/core/store.ts).

use crate::inventory::Inventory;
use crate::model::{fmt_num, FieldValue, Item};

fn csv_escape(v: &str) -> String {
    if v.contains('"') || v.contains(';') || v.contains('\n') {
        format!("\"{}\"", v.replace('"', "\"\""))
    } else {
        v.to_string()
    }
}

pub fn export_csv(inv: &Inventory) -> String {
    let list_fields: Vec<&crate::model::FieldDef> = inv
        .fields
        .iter()
        .filter(|f| f.in_list)
        .collect();
    let mut headers: Vec<String> = [
        "Название",
        "Артикул",
        "Штрихкод",
        "Бренд",
        "Категория",
        "Остаток",
        "Ед.",
        "Шт в упаковке",
        "Цена закупки",
        "Цена продажи",
        "Мин. остаток",
        "Место",
        "Поставщик",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    for f in &list_fields {
        headers.push(f.label.clone());
    }
    let mut lines: Vec<String> = vec![headers.iter().map(|h| csv_escape(h)).collect::<Vec<_>>().join(";")];

    let mut sorted: Vec<&Item> = inv.items.iter().collect();
    sorted.sort_by(|a, b| a.name.cmp(&b.name));
    for item in sorted {
        let cat_name = inv
            .category_by_id(&item.category_id)
            .map(|c| c.name.clone())
            .unwrap_or_default();
        let mut row: Vec<String> = vec![
            csv_escape(&item.name),
            csv_escape(&item.sku),
            csv_escape(&item.barcode),
            csv_escape(&item.brand),
            csv_escape(&cat_name),
            fmt_num(item.qty),
            csv_escape(&item.unit),
            if item.per_pack == 0.0 {
                String::new()
            } else {
                fmt_num(item.per_pack)
            },
            if item.price_buy == 0.0 {
                String::new()
            } else {
                fmt_num(item.price_buy)
            },
            if item.price_sell == 0.0 {
                String::new()
            } else {
                fmt_num(item.price_sell)
            },
            if item.min_qty == 0.0 {
                String::new()
            } else {
                fmt_num(item.min_qty)
            },
            csv_escape(&item.location),
            csv_escape(&item.supplier),
        ];
        for f in &list_fields {
            let v = item
                .fields
                .get(&f.id)
                .map(|v| v.to_csv_string())
                .unwrap_or_default();
            row.push(csv_escape(&v));
        }
        lines.push(row.join(";"));
    }
    let mut out = String::from("\u{FEFF}");
    out.push_str(&lines.join("\r\n"));
    out
}

/// Парсер CSV: разделитель определяется по заголовку (; или ,), кавычки и "" поддерживаются.
/// Возвращает строки как карты заголовок -> значение.
pub fn parse_csv(text: &str) -> Vec<Vec<(String, String)>> {
    let clean = text.trim_start_matches('\u{FEFF}');
    let delim = {
        let first = clean.lines().next().unwrap_or("");
        let semis = first.matches(';').count();
        let commas = first.matches(',').count();
        if semis >= commas {
            ';'
        } else {
            ','
        }
    };
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut cell = String::new();
    let mut in_quotes = false;
    let mut chars = clean.chars().peekable();
    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    cell.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                cell.push(ch);
            }
        } else if ch == '"' {
            in_quotes = true;
        } else if ch == delim {
            row.push(std::mem::take(&mut cell));
        } else if ch == '\n' || ch == '\r' {
            if ch == '\r' && chars.peek() == Some(&'\n') {
                chars.next();
            }
            row.push(std::mem::take(&mut cell));
            if row.iter().any(|c| !c.trim().is_empty()) {
                rows.push(std::mem::take(&mut row));
            } else {
                row.clear();
            }
        } else {
            cell.push(ch);
        }
    }
    row.push(cell);
    if row.iter().any(|c| !c.trim().is_empty()) {
        rows.push(row);
    }
    if rows.len() < 2 {
        return Vec::new();
    }
    let headers: Vec<String> = rows[0].iter().map(|h| h.trim().to_string()).collect();
    let mut out = Vec::new();
    for r in &rows[1..] {
        let mut pairs = Vec::new();
        for (idx, h) in headers.iter().enumerate() {
            pairs.push((h.clone(), r.get(idx).map(|s| s.trim().to_string()).unwrap_or_default()));
        }
        out.push(pairs);
    }
    out
}

fn get_col<'a>(row: &'a [(String, String)], names: &[&str]) -> String {
    for name in names {
        for (k, v) in row {
            if k == name {
                return v.clone();
            }
        }
    }
    String::new()
}

fn num(v: &str) -> f64 {
    let cleaned: String = v.chars().filter(|c| !c.is_whitespace()).collect();
    cleaned.replace(',', ".").parse::<f64>().unwrap_or(0.0)
}

/// Импорт CSV в существующий склад. Возвращает число добавленных товаров.
pub fn import_csv(inv: &mut Inventory, text: &str) -> usize {
    let rows = parse_csv(text);
    let base_headers = [
        "Название",
        "Артикул",
        "Штрихкод",
        "Бренд",
        "Категория",
        "Остаток",
        "Ед.",
        "Шт в упаковке",
        "Цена закупки",
        "Цена продажи",
        "Мин. остаток",
        "Место",
        "Поставщик",
    ];
    let mut added = 0usize;
    for row in &rows {
        let name = get_col(row, &["Название", "Товар", "Наименование"]);
        if name.trim().is_empty() {
            continue;
        }
        let cat_name = get_col(row, &["Категория"]);
        let category_id = if cat_name.is_empty() {
            inv.categories.first().map(|c| c.id.clone()).unwrap_or_default()
        } else {
            match inv
                .categories
                .iter()
                .find(|c| c.name.to_lowercase() == cat_name.to_lowercase())
            {
                Some(c) => c.id.clone(),
                None => {
                    let c = inv.add_category(&cat_name, "📦", "#0B5FFF");
                    c.id
                }
            }
        };

        let mut item = Item::new(&name);
        item.sku = get_col(row, &["Артикул"]);
        item.barcode = get_col(row, &["Штрихкод"]);
        item.brand = get_col(row, &["Бренд"]);
        item.category_id = category_id;
        item.qty = num(&get_col(row, &["Остаток"]));
        let unit = get_col(row, &["Ед.", "Единица"]);
        item.unit = if unit.is_empty() { "шт".to_string() } else { unit };
        item.per_pack = num(&get_col(row, &["Шт в упаковке"]));
        item.price_buy = num(&get_col(row, &["Цена закупки"]));
        item.price_sell = num(&get_col(row, &["Цена продажи"]));
        item.min_qty = num(&get_col(row, &["Мин. остаток"]));
        item.location = get_col(row, &["Место"]);
        item.supplier = get_col(row, &["Поставщик"]);

        // Остальные колонки — кастомные поля по совпадению названия.
        let field_defs = inv.fields.clone();
        for (key, value) in row {
            if base_headers.contains(&key.as_str()) || value.is_empty() {
                continue;
            }
            if let Some(f) = field_defs.iter().find(|x| x.label.to_lowercase() == key.to_lowercase()) {
                let fv = match f.field_type {
                    crate::model::FieldType::Number
                    | crate::model::FieldType::Integer
                    | crate::model::FieldType::Price
                    | crate::model::FieldType::Diameter => FieldValue::Number(num(value)),
                    crate::model::FieldType::Boolean => FieldValue::Bool(
                        value.to_lowercase() == "да" || value == "true",
                    ),
                    _ => FieldValue::Text(value.clone()),
                };
                item.fields.insert(f.id.clone(), fv);
            }
        }
        inv.add_item(item);
        added += 1;
    }
    added
}
