//! Модель данных Xlone 1C.
//!
//! Ключевая идея: у товара нет фиксированного набора колонок. Любые
//! характеристики (диаметр DN, резьба, материал, штуки в коробке, давление и
//! всё что угодно) описываются пользователем как [`FieldDef`] и хранятся
//! в `Item.fields` по id поля. Так один склад одинаково удобно ведёт и
//! трубы в метрах, и краны в штуках, и прокладки коробками по 100 шт.

use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq)]
pub enum FieldType {
    Text,
    Number,
    Integer,
    Price,
    Select,
    Boolean,
    Date,
    Diameter,
    Url,
    Color,
}

impl FieldType {
    pub fn parse(s: &str) -> Self {
        match s {
            "number" => FieldType::Number,
            "integer" => FieldType::Integer,
            "price" => FieldType::Price,
            "select" => FieldType::Select,
            "boolean" => FieldType::Boolean,
            "date" => FieldType::Date,
            "diameter" => FieldType::Diameter,
            "url" => FieldType::Url,
            "color" => FieldType::Color,
            _ => FieldType::Text,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            FieldType::Text => "text",
            FieldType::Number => "number",
            FieldType::Integer => "integer",
            FieldType::Price => "price",
            FieldType::Select => "select",
            FieldType::Boolean => "boolean",
            FieldType::Date => "date",
            FieldType::Diameter => "diameter",
            FieldType::Url => "url",
            FieldType::Color => "color",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum FieldValue {
    Text(String),
    Number(f64),
    Bool(bool),
}

impl FieldValue {
    pub fn is_empty(&self) -> bool {
        match self {
            FieldValue::Text(s) => s.is_empty(),
            FieldValue::Number(n) => *n == 0.0,
            FieldValue::Bool(b) => !*b,
        }
    }

    pub fn to_csv_string(&self) -> String {
        match self {
            FieldValue::Text(s) => s.clone(),
            FieldValue::Number(n) => fmt_num(*n),
            FieldValue::Bool(b) => {
                if *b {
                    "Да".to_string()
                } else {
                    "Нет".to_string()
                }
            }
        }
    }
}

/// Число без лишних нулей: 25 -> "25", 2.8 -> "2.8", 0.35 -> "0.35".
pub fn fmt_num(n: f64) -> String {
    if n.fract() == 0.0 && n.abs() < 9.0e15 {
        format!("{}", n as i64)
    } else {
        let mut s = format!("{}", n);
        if s.contains('.') {
            while s.ends_with('0') {
                s.pop();
            }
            if s.ends_with('.') {
                s.pop();
            }
        }
        s
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct FieldDef {
    pub id: String,
    pub label: String,
    pub field_type: FieldType,
    pub unit: String,
    pub options: Vec<String>,
    pub required: bool,
    pub in_list: bool,
    pub placeholder: String,
    pub default_value: String,
    /// None = поле для всех товаров, Some(cat) = только для категории.
    pub category_id: Option<String>,
    pub group: String,
}

impl FieldDef {
    pub fn new(label: &str, field_type: FieldType) -> Self {
        FieldDef {
            id: String::new(),
            label: label.to_string(),
            field_type,
            unit: String::new(),
            options: Vec::new(),
            required: false,
            in_list: true,
            placeholder: String::new(),
            default_value: String::new(),
            category_id: None,
            group: String::new(),
        }
    }

    pub fn default_value_parsed(&self) -> FieldValue {
        if self.default_value.is_empty() {
            return match self.field_type {
                FieldType::Boolean => FieldValue::Bool(false),
                FieldType::Number
                | FieldType::Integer
                | FieldType::Price
                | FieldType::Diameter => FieldValue::Number(0.0),
                _ => FieldValue::Text(String::new()),
            };
        }
        match self.field_type {
            FieldType::Boolean => FieldValue::Bool(self.default_value == "true"),
            FieldType::Number
            | FieldType::Integer
            | FieldType::Price
            | FieldType::Diameter => {
                let n: f64 = self.default_value.replace(',', ".").parse().unwrap_or(0.0);
                FieldValue::Number(n)
            }
            _ => FieldValue::Text(self.default_value.clone()),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Category {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub color: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Item {
    pub id: String,
    pub name: String,
    pub sku: String,
    pub barcode: String,
    pub brand: String,
    pub category_id: String,
    /// Остаток в основных единицах (шт, м, кг...).
    pub qty: f64,
    pub unit: String,
    /// Сколько базовых единиц в упаковке/коробке, 0 = не задано.
    pub per_pack: f64,
    pub price_buy: f64,
    pub price_sell: f64,
    /// Порог «заканчивается».
    pub min_qty: f64,
    pub location: String,
    pub supplier: String,
    pub note: String,
    pub photo: String,
    pub photos: Vec<String>,
    pub favorite: bool,
    pub archived: bool,
    pub fields: BTreeMap<String, FieldValue>,
    pub created_ms: i64,
    pub updated_ms: i64,
}

impl Item {
    pub fn new(name: &str) -> Self {
        Item {
            id: String::new(),
            name: name.to_string(),
            sku: String::new(),
            barcode: String::new(),
            brand: String::new(),
            category_id: String::new(),
            qty: 0.0,
            unit: "шт".to_string(),
            per_pack: 0.0,
            price_buy: 0.0,
            price_sell: 0.0,
            min_qty: 0.0,
            location: String::new(),
            supplier: String::new(),
            note: String::new(),
            photo: String::new(),
            photos: Vec::new(),
            favorite: false,
            archived: false,
            fields: BTreeMap::new(),
            created_ms: 0,
            updated_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MovementType {
    In,
    Out,
    Adjust,
    WriteOff,
}

impl MovementType {
    pub fn parse(s: &str) -> Self {
        match s {
            "out" => MovementType::Out,
            "adjust" => MovementType::Adjust,
            "writeoff" => MovementType::WriteOff,
            _ => MovementType::In,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            MovementType::In => "in",
            MovementType::Out => "out",
            MovementType::Adjust => "adjust",
            MovementType::WriteOff => "writeoff",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Movement {
    pub id: String,
    pub item_id: String,
    pub item_name: String,
    pub movement_type: MovementType,
    pub qty_delta: f64,
    pub qty_after: f64,
    pub unit: String,
    pub reason: String,
    pub note: String,
    pub date_ms: i64,
    pub price_sell: f64,
    pub discount_pct: f64,
    pub discount_amount: f64,
    pub client_id: String,
    pub client_name: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Client {
    pub id: String,
    pub name: String,
    pub phone: String,
    pub discount_pct: f64,
    pub note: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Settings {
    pub org_name: String,
    pub currency: String,
    pub default_markup_pct: f64,
    pub hide_prices: bool,
    pub confirm_delete: bool,
    pub show_archived: bool,
    // Расширенные настройки интерфейса и модулей (зеркало TS Settings)
    pub catalog_view: String,
    pub show_stock: bool,
    pub barcode_scanner: bool,
    pub packs_enabled: bool,
    pub photos_enabled: bool,
    pub movements_tab: bool,
    pub favorites_enabled: bool,
    pub auto_barcode: bool,
    pub allow_negative_stock: bool,
    pub auto_check_updates: bool,
    pub discounts_enabled: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            org_name: "Мой склад".to_string(),
            currency: "₸".to_string(),
            default_markup_pct: 30.0,
            hide_prices: false,
            confirm_delete: true,
            show_archived: false,
            catalog_view: "cards".to_string(),
            show_stock: true,
            barcode_scanner: true,
            packs_enabled: true,
            photos_enabled: true,
            movements_tab: true,
            favorites_enabled: true,
            auto_barcode: false,
            allow_negative_stock: false,
            auto_check_updates: true,
            discounts_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortKey {
    Name,
    PriceAsc,
    PriceDesc,
    QtyAsc,
    QtyDesc,
    Updated,
    Created,
}

impl SortKey {
    pub fn parse(s: &str) -> Self {
        match s {
            "priceAsc" => SortKey::PriceAsc,
            "priceDesc" => SortKey::PriceDesc,
            "qtyAsc" => SortKey::QtyAsc,
            "qtyDesc" => SortKey::QtyDesc,
            "updated" => SortKey::Updated,
            "created" => SortKey::Created,
            _ => SortKey::Name,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            SortKey::Name => "name",
            SortKey::PriceAsc => "priceAsc",
            SortKey::PriceDesc => "priceDesc",
            SortKey::QtyAsc => "qtyAsc",
            SortKey::QtyDesc => "qtyDesc",
            SortKey::Updated => "updated",
            SortKey::Created => "created",
        }
    }
}
