//! Xlone 1C — Rust-ядро (только std, ноль внешних зависимостей).
//!
//! Что умеет:
//! - динамические поля товара любого типа (диаметр DN/дюймы, число, список,
//!   цена, дата, ссылка...), глобальные и по категориям;
//! - склад: товары, категории, приходы/расходы/списания/инвентаризации, undo;
//! - расчёты: упаковки «коробки × штуки», наценка/маржа, диаметры DN<->дюймы,
//!   стоимость остатков, пороги «заканчивается»;
//! - поиск и фильтры (в т.ч. по значениям кастомных полей), статистика;
//! - CSV для Excel/1С и JSON-бэкап с собственным парсером.
//!
//! Ядро не знает про интерфейс: его можно подключить к нативной Android-обёртке
//! (JNI/UniFFI), к egui или к WASM — формат данных (JSON/CSV) уже стабилен
//! и совпадает с TypeScript-слоем приложения.

pub mod calc;
pub mod csv;
pub mod inventory;
pub mod json_backup;
pub mod model;

pub use calc::{
    dn_to_inch, dn_to_inch_label, from_packs, inch_to_dn, margin_pct, markup_pct, pack_breakdown,
    pack_label, parse_diameter, profit_per_unit, round_money, sell_from_markup, stock_status,
    stock_value, StockLevel,
};
pub use csv::{export_csv, import_csv, parse_csv};
pub use inventory::{CategoryStats, Inventory, ItemFilter, Stats, StockLevelFilter};
pub use json_backup::{from_json, to_json};
pub use model::{
    Category, Client, FieldDef, FieldType, FieldValue, Item, Movement, MovementType, Settings,
    SortKey,
};
