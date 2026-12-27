//! Складские операции: категории, поля, товары, движения, поиск, статистика.
//! Зеркало TypeScript-слоя (src/core/store.ts).

use crate::calc::{round_money, stock_status, StockLevel};
use crate::model::{
    Category, Client, FieldDef, FieldType, FieldValue, Item, Movement, MovementType, Settings,
    SortKey,
};

#[derive(Debug, Clone, Default)]
pub struct Inventory {
    pub categories: Vec<Category>,
    pub fields: Vec<FieldDef>,
    pub items: Vec<Item>,
    pub movements: Vec<Movement>,
    pub clients: Vec<Client>,
    pub settings: Settings,
    next_id: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ItemFilter {
    pub query: String,
    /// None = все категории; Some("fav") = только избранное; иначе id категории.
    pub category_id: Option<String>,
    pub status: StockLevelFilter,
    pub min_price: Option<f64>,
    pub max_price: Option<f64>,
    pub brand: String,
    pub show_archived: bool,
    pub sort: SortKey,
}

impl Default for ItemFilter {
    fn default() -> Self {
        ItemFilter {
            query: String::new(),
            category_id: None,
            status: StockLevelFilter::All,
            min_price: None,
            max_price: None,
            brand: String::new(),
            show_archived: false,
            sort: SortKey::Name,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StockLevelFilter {
    All,
    In,
    Low,
    Out,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CategoryStats {
    pub category: Option<Category>,
    pub count: usize,
    pub units: f64,
    pub sell_total: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Stats {
    pub sku_count: usize,
    pub total_units: f64,
    pub buy_total: f64,
    pub sell_total: f64,
    pub profit_total: f64,
    pub low_count: usize,
    pub out_count: usize,
    pub fav_count: usize,
    pub by_category: Vec<CategoryStats>,
}

impl Inventory {
    pub fn new() -> Self {
        Inventory {
            categories: Vec::new(),
            fields: Vec::new(),
            items: Vec::new(),
            movements: Vec::new(),
            clients: Vec::new(),
            settings: Settings::default(),
            next_id: 1,
        }
    }

    fn fresh_id(&mut self, prefix: &str) -> String {
        let id = format!("{}_{}", prefix, self.next_id);
        self.next_id += 1;
        id
    }

    /// Пустой склад с сантехническими категориями и стартовыми полями.
    pub fn with_plumbing_presets() -> Self {
        let mut inv = Inventory::new();
        let cats: &[(&str, &str, &str)] = &[
            ("Трубы и фитинги", "spline", "#0B5FFF"),
            ("Смесители и душевые", "shower-head", "#16C784"),
            ("Запорная арматура", "gauge", "#FFB020"),
            ("Насосы и оборудование", "cog", "#8B5CF6"),
            ("Санфаянс", "bath", "#EC4899"),
            ("Крепёж и расходники", "hexagon", "#64748B"),
            ("Другое", "package", "#334155"),
        ];
        for &(name, icon, color) in cats {
            inv.add_category(name, icon, color);
        }
        // Стартовые поля (как defaultFields() в TS).
        let mut dn = FieldDef::new("Диаметр DN", FieldType::Diameter);
        dn.unit = "мм".to_string();
        dn.placeholder = "Например, 20 или 3/4".to_string();
        dn.group = "Размеры".to_string();
        inv.add_field(dn);

        let mut thread = FieldDef::new("Резьба", FieldType::Select);
        thread.options = vec![
            "Наружная".into(),
            "Внутренняя".into(),
            "Накидная гайка".into(),
            "Американка".into(),
            "Без резьбы".into(),
        ];
        thread.group = "Резьба и подключения".to_string();
        inv.add_field(thread);

        let mut mat = FieldDef::new("Материал", FieldType::Select);
        mat.options = vec![
            "Латунь".into(),
            "Нержавеющая сталь".into(),
            "Сталь".into(),
            "Чугун".into(),
            "Медь".into(),
            "PPR (полипропилен)".into(),
            "ПВХ".into(),
            "Металлопластик".into(),
            "Пластик".into(),
        ];
        mat.group = "Материал и свойства".to_string();
        inv.add_field(mat);

        let mut pn = FieldDef::new("Рабочее давление PN", FieldType::Number);
        pn.unit = "бар".to_string();
        pn.in_list = false;
        pn.group = "Материал и свойства".to_string();
        inv.add_field(pn);

        let mut pack = FieldDef::new("Штук в коробке", FieldType::Integer);
        pack.unit = "шт/кор".to_string();
        pack.group = "Упаковка".to_string();
        inv.add_field(pack);

        let mut country = FieldDef::new("Страна происхождения", FieldType::Text);
        country.in_list = false;
        inv.add_field(country);

        inv
    }

    // ---------- Категории ----------

    pub fn add_category(&mut self, name: &str, icon: &str, color: &str) -> Category {
        let cat = Category {
            id: self.fresh_id("cat"),
            name: if name.trim().is_empty() {
                "Без названия".to_string()
            } else {
                name.trim().to_string()
            },
            icon: icon.to_string(),
            color: color.to_string(),
        };
        self.categories.push(cat.clone());
        cat
    }

    pub fn category_by_id(&self, id: &str) -> Option<&Category> {
        self.categories.iter().find(|c| c.id == id)
    }

    pub fn delete_category(&mut self, id: &str) {
        self.categories.retain(|c| c.id != id);
        let fallback = self
            .categories
            .first()
            .map(|c| c.id.clone())
            .unwrap_or_default();
        for item in &mut self.items {
            if item.category_id == id {
                item.category_id = fallback.clone();
            }
        }
        for f in &mut self.fields {
            if f.category_id.as_deref() == Some(id) {
                f.category_id = None;
            }
        }
    }

    // ---------- Поля ----------

    pub fn add_field(&mut self, mut field: FieldDef) -> FieldDef {
        if field.id.is_empty() {
            field.id = self.fresh_id("fld");
        }
        self.fields.push(field.clone());
        field
    }

    pub fn delete_field(&mut self, id: &str) {
        self.fields.retain(|f| f.id != id);
        for item in &mut self.items {
            item.fields.remove(id);
        }
    }

    /// Поля товара: глобальные + поля его категории.
    pub fn fields_for(&self, category_id: &str) -> Vec<FieldDef> {
        self.fields
            .iter()
            .filter(|f| f.category_id.is_none() || f.category_id.as_deref() == Some(category_id))
            .cloned()
            .collect()
    }

    // ---------- Товары ----------

    pub fn add_item(&mut self, mut item: Item) -> Item {
        if item.id.is_empty() {
            item.id = self.fresh_id("itm");
        }
        item.name = item.name.trim().to_string();
        item.sku = item.sku.trim().to_string();
        item.barcode = item.barcode.trim().to_string();
        self.items.push(item.clone());
        item
    }

    pub fn item_by_id(&self, id: &str) -> Option<&Item> {
        self.items.iter().find(|i| i.id == id)
    }

    pub fn item_by_id_mut(&mut self, id: &str) -> Option<&mut Item> {
        self.items.iter_mut().find(|i| i.id == id)
    }

    pub fn delete_item(&mut self, id: &str) {
        self.items.retain(|i| i.id != id);
        self.movements.retain(|m| m.item_id != id);
    }

    pub fn duplicate_item(&mut self, id: &str) -> Option<Item> {
        let src = self.item_by_id(id)?.clone();
        let mut copy = src;
        copy.id = self.fresh_id("itm");
        copy.name = format!("{} (копия)", copy.name);
        if !copy.sku.is_empty() {
            copy.sku = format!("{}-2", copy.sku);
        }
        copy.barcode = String::new();
        self.items.push(copy.clone());
        Some(copy)
    }

    /// Валидация перед сохранением: возвращает человеческие ошибки.
    pub fn validate_item(&self, draft: &Item, self_id: Option<&str>) -> Vec<String> {
        let mut errors = Vec::new();
        if draft.name.trim().is_empty() {
            errors.push("Укажите название товара".to_string());
        }
        if draft.price_buy < 0.0 || draft.price_sell < 0.0 {
            errors.push("Цены не могут быть отрицательными".to_string());
        }
        if draft.qty < 0.0 {
            errors.push("Остаток не может быть отрицательным".to_string());
        }
        let sku = draft.sku.trim().to_lowercase();
        if !sku.is_empty() {
            for other in &self.items {
                if Some(other.id.as_str()) == self_id {
                    continue;
                }
                if other.sku.trim().to_lowercase() == sku {
                    errors.push(format!(
                        "Артикул «{}» уже есть у товара «{}»",
                        draft.sku.trim(),
                        other.name
                    ));
                    break;
                }
            }
        }
        for f in self.fields_for(&draft.category_id) {
            if !f.required {
                continue;
            }
            let empty = match draft.fields.get(&f.id) {
                None => true,
                Some(v) => v.is_empty(),
            };
            if empty {
                errors.push(format!("Заполните обязательное поле «{}»", f.label));
            }
        }
        errors
    }

    // ---------- Движения ----------

    /// Применяет движение. Для adjust qty — новый остаток; для остальных — положительное количество.
    pub fn apply_movement(
        &mut self,
        item_id: &str,
        movement_type: MovementType,
        qty: f64,
        reason: &str,
        note: &str,
        date_ms: i64,
    ) -> Option<Movement> {
        self.apply_movement_full(item_id, movement_type, qty, reason, note, date_ms, 0.0, None, "", "")
    }

    /// Движение со скидкой покупателю. Скидка применяется только к Out (продажам):
    /// сумма (если задана и > 0) приоритетнее процента, итог клампится к сумме продажи.
    pub fn apply_movement_full(
        &mut self,
        item_id: &str,
        movement_type: MovementType,
        qty: f64,
        reason: &str,
        note: &str,
        date_ms: i64,
        discount_pct: f64,
        discount_amount: Option<f64>,
        client_id: &str,
        client_name: &str,
    ) -> Option<Movement> {
        let (before, unit, item_name, price_sell) = {
            let item = self.item_by_id(item_id)?;
            (item.qty, item.unit.clone(), item.name.clone(), item.price_sell.max(0.0))
        };
        let allow_negative = self.settings.allow_negative_stock;
        let after = match movement_type {
            MovementType::In => before + qty.abs(),
            MovementType::Out | MovementType::WriteOff => {
                let v = before - qty.abs();
                if allow_negative { v } else { v.max(0.0) }
            }
            MovementType::Adjust => {
                if allow_negative { qty } else { qty.max(0.0) }
            }
        };
        let delta = ((after - before) * 1000.0).round() / 1000.0;
        if let Some(item) = self.item_by_id_mut(item_id) {
            item.qty = after;
            item.updated_ms = date_ms;
        }
        let mut disc_pct = 0.0f64;
        let mut disc_amount = 0.0f64;
        if movement_type == MovementType::Out {
            let base = delta.abs() * price_sell;
            let pct_in = discount_pct.clamp(0.0, 100.0);
            if let Some(amt) = discount_amount {
                if amt > 0.0 {
                    disc_amount = amt.min(base);
                }
            }
            if disc_amount <= 0.0 && pct_in > 0.0 && base > 0.0 {
                disc_amount = base * pct_in / 100.0;
            }
            disc_amount = (disc_amount * 100.0).round() / 100.0;
            disc_pct = if base > 0.0 && disc_amount > 0.0 {
                ((disc_amount / base) * 10000.0).round() / 100.0
            } else {
                pct_in
            };
        }
        let mv = Movement {
            id: self.fresh_id("mov"),
            item_id: item_id.to_string(),
            item_name,
            movement_type,
            qty_delta: delta,
            qty_after: after,
            unit,
            reason: reason.trim().to_string(),
            note: note.trim().to_string(),
            date_ms,
            price_sell,
            discount_pct: disc_pct,
            discount_amount: disc_amount,
            client_id: client_id.to_string(),
            client_name: client_name.to_string(),
        };
        self.movements.insert(0, mv.clone());
        Some(mv)
    }

    pub fn undo_last_movement(&mut self) -> Option<Movement> {
        if self.movements.is_empty() {
            return None;
        }
        let mv = self.movements.remove(0);
        if let Some(item) = self.item_by_id_mut(&mv.item_id) {
            item.qty = (item.qty - mv.qty_delta).max(0.0);
        }
        Some(mv)
    }

    // ---------- Поиск и фильтры ----------

    pub fn item_matches_query(&self, item: &Item, query: &str) -> bool {
        let q = query.trim().to_lowercase();
        if q.is_empty() {
            return true;
        }
        let mut hay: Vec<String> = vec![
            item.name.clone(),
            item.sku.clone(),
            item.barcode.clone(),
            item.brand.clone(),
            item.location.clone(),
            item.supplier.clone(),
            item.note.clone(),
        ];
        if let Some(cat) = self.category_by_id(&item.category_id) {
            hay.push(cat.name.clone());
        }
        for v in item.fields.values() {
            hay.push(v.to_csv_string());
        }
        hay.join(" ").to_lowercase().contains(&q)
    }

    pub fn filter_items(&self, filter: &ItemFilter) -> Vec<Item> {
        let mut list: Vec<Item> = self
            .items
            .iter()
            .filter(|item| {
                if !filter.show_archived && item.archived {
                    return false;
                }
                match &filter.category_id {
                    None => {}
                    Some(cat) if cat == "fav" => {
                        if !item.favorite {
                            return false;
                        }
                    }
                    Some(cat) => {
                        if &item.category_id != cat {
                            return false;
                        }
                    }
                }
                if !filter.brand.is_empty() && item.brand != filter.brand {
                    return false;
                }
                let level = stock_status(item.qty, item.min_qty);
                match filter.status {
                    StockLevelFilter::All => {}
                    StockLevelFilter::In => {
                        if level == StockLevel::Out {
                            return false;
                        }
                    }
                    StockLevelFilter::Low => {
                        if level != StockLevel::Low {
                            return false;
                        }
                    }
                    StockLevelFilter::Out => {
                        if level != StockLevel::Out {
                            return false;
                        }
                    }
                }
                if let Some(min_p) = filter.min_price {
                    if item.price_sell < min_p {
                        return false;
                    }
                }
                if let Some(max_p) = filter.max_price {
                    if item.price_sell > max_p {
                        return false;
                    }
                }
                self.item_matches_query(item, &filter.query)
            })
            .cloned()
            .collect();

        list.sort_by(|a, b| match filter.sort {
            SortKey::Name => a.name.cmp(&b.name),
            SortKey::PriceAsc => a
                .price_sell
                .partial_cmp(&b.price_sell)
                .unwrap_or(std::cmp::Ordering::Equal),
            SortKey::PriceDesc => b
                .price_sell
                .partial_cmp(&a.price_sell)
                .unwrap_or(std::cmp::Ordering::Equal),
            SortKey::QtyAsc => a
                .qty
                .partial_cmp(&b.qty)
                .unwrap_or(std::cmp::Ordering::Equal),
            SortKey::QtyDesc => b
                .qty
                .partial_cmp(&a.qty)
                .unwrap_or(std::cmp::Ordering::Equal),
            SortKey::Updated => b.updated_ms.cmp(&a.updated_ms),
            SortKey::Created => b.created_ms.cmp(&a.created_ms),
        });
        list
    }

    pub fn distinct_brands(&self) -> Vec<String> {
        let mut brands: Vec<String> = Vec::new();
        for item in &self.items {
            let b = item.brand.trim().to_string();
            if !b.is_empty() && !brands.contains(&b) {
                brands.push(b);
            }
        }
        brands.sort();
        brands
    }

    // ---------- Статистика ----------

    pub fn stats(&self) -> Stats {
        let active: Vec<&Item> = self.items.iter().filter(|i| !i.archived).collect();
        let mut total_units = 0.0;
        let mut buy_total = 0.0;
        let mut sell_total = 0.0;
        let mut low_count = 0usize;
        let mut out_count = 0usize;
        let mut fav_count = 0usize;
        let mut by_category: Vec<CategoryStats> = Vec::new();

        for item in &active {
            total_units += item.qty;
            buy_total += item.qty * item.price_buy;
            sell_total += item.qty * item.price_sell;
            match stock_status(item.qty, item.min_qty) {
                StockLevel::Low => low_count += 1,
                StockLevel::Out => out_count += 1,
                StockLevel::Ok => {}
            }
            if item.favorite {
                fav_count += 1;
            }
            let pos = by_category
                .iter()
                .position(|c| {
                    c.category
                        .as_ref()
                        .map(|cat| cat.id.as_str())
                        .unwrap_or_default()
                        == item.category_id.as_str()
                });
            match pos {
                Some(idx) => {
                    by_category[idx].count += 1;
                    by_category[idx].units += item.qty;
                    by_category[idx].sell_total += item.qty * item.price_sell;
                }
                None => {
                    by_category.push(CategoryStats {
                        category: self.category_by_id(&item.category_id).cloned(),
                        count: 1,
                        units: item.qty,
                        sell_total: item.qty * item.price_sell,
                    });
                }
            }
        }

        by_category.sort_by(|a, b| {
            b.sell_total
                .partial_cmp(&a.sell_total)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        Stats {
            sku_count: active.len(),
            total_units: (total_units * 1000.0).round() / 1000.0,
            buy_total: round_money(buy_total),
            sell_total: round_money(sell_total),
            profit_total: round_money(sell_total - buy_total),
            low_count,
            out_count,
            fav_count,
            by_category,
        }
    }

    /// Установить счётчик id (нужно импорту JSON, чтобы не было коллизий).
    pub fn bump_id_counter(&mut self, at_least: u64) {
        if self.next_id <= at_least {
            self.next_id = at_least + 1;
        }
    }
}

impl Default for FieldValue {
    fn default() -> Self {
        FieldValue::Text(String::new())
    }
}
