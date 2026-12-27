//! Расчёты Xlone 1C: упаковки, цены, диаметры DN <-> дюймы, статус остатка.
//! Зеркало TypeScript-слоя (src/core/calc.ts), тесты с обеих сторон.

use crate::model::fmt_num;

pub fn round_money(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 100.0).round() / 100.0
}

pub fn round2(n: f64) -> f64 {
    round_money(n)
}

/// Полные упаковки и остаток сверх них: 137 шт при 25/кор = 5 кор. + 12 шт.
pub fn pack_breakdown(qty: f64, per_pack: f64) -> (f64, f64) {
    let pcs = qty.max(0.0);
    if per_pack <= 0.0 {
        return (0.0, pcs);
    }
    let packs = (pcs / per_pack).floor();
    let remainder = ((pcs - packs * per_pack) * 1000.0).round() / 1000.0;
    (packs, remainder)
}

/// Калькулятор упаковок: коробки × шт/коробка (+ россыпь) = итого.
pub fn from_packs(packs: f64, per_pack: f64, loose: f64) -> f64 {
    let total = packs.max(0.0) * per_pack.max(0.0) + loose.max(0.0);
    ((total * 1000.0).round() / 1000.0).max(0.0)
}

/// Человеческая подпись: "5 кор. × 50", "+ 12 шт", "2 кор. × 25 + 3 шт".
pub fn pack_label(qty: f64, per_pack: f64, unit: &str) -> String {
    if per_pack <= 0.0 {
        return String::new();
    }
    let (packs, remainder) = pack_breakdown(qty, per_pack);
    let mut parts: Vec<String> = Vec::new();
    if packs > 0.0 {
        parts.push(format!("{} кор. × {}", fmt_num(packs), fmt_num(per_pack)));
    }
    if remainder > 0.0 {
        parts.push(format!("+ {} {}", fmt_num(remainder), unit));
    }
    if parts.is_empty() {
        parts.push(format!("кор. × {}", fmt_num(per_pack)));
    }
    parts.join(" ")
}

pub fn stock_value(qty: f64, price: f64) -> f64 {
    qty.max(0.0) * price.max(0.0)
}

/// Цена продажи из наценки % от закупочной.
pub fn sell_from_markup(buy: f64, markup_pct: f64) -> f64 {
    if buy <= 0.0 {
        return 0.0;
    }
    round_money(buy * (1.0 + markup_pct.max(0.0) / 100.0))
}

/// Маржа % от продажной цены.
pub fn margin_pct(buy: f64, sell: f64) -> f64 {
    if sell <= 0.0 {
        return 0.0;
    }
    round2((sell - buy) / sell * 100.0)
}

/// Наценка % от закупочной цены.
pub fn markup_pct(buy: f64, sell: f64) -> f64 {
    if buy <= 0.0 {
        return 0.0;
    }
    round2((sell - buy) / buy * 100.0)
}

pub fn profit_per_unit(buy: f64, sell: f64) -> f64 {
    round_money(sell - buy)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StockLevel {
    Out,
    Low,
    Ok,
}

impl StockLevel {
    pub fn label(&self) -> &'static str {
        match self {
            StockLevel::Out => "Нет в наличии",
            StockLevel::Low => "Заканчивается",
            StockLevel::Ok => "В наличии",
        }
    }
}

pub fn stock_status(qty: f64, min_qty: f64) -> StockLevel {
    if qty <= 0.0 {
        StockLevel::Out
    } else if min_qty > 0.0 && qty <= min_qty {
        StockLevel::Low
    } else {
        StockLevel::Ok
    }
}

// --- Диаметры: DN (мм) <-> дюймы трубной резьбы ---
// 1/2"=DN15, 3/4"=DN20, 1"=DN25, 1-1/4"=DN32, 1-1/2"=DN40, 2"=DN50 и т.д.

pub const DN_TABLE: &[(f64, f64, &str)] = &[
    (8.0, 0.25, "1/4\""),
    (10.0, 0.375, "3/8\""),
    (15.0, 0.5, "1/2\""),
    (20.0, 0.75, "3/4\""),
    (25.0, 1.0, "1\""),
    (32.0, 1.25, "1-1/4\""),
    (40.0, 1.5, "1-1/2\""),
    (50.0, 2.0, "2\""),
    (65.0, 2.5, "2-1/2\""),
    (80.0, 3.0, "3\""),
    (100.0, 4.0, "4\""),
];

/// Ближайшее DN (мм) к дюймам.
pub fn inch_to_dn(inch: f64) -> f64 {
    let mut best_dn = DN_TABLE[0].0;
    let mut best_diff = f64::INFINITY;
    for &(dn, ins, _) in DN_TABLE {
        let d = (ins - inch).abs();
        if d < best_diff {
            best_diff = d;
            best_dn = dn;
        }
    }
    best_dn
}

/// Дюймы по DN: точное табличное значение или dn/25.4 для нестандартных.
pub fn dn_to_inch(dn: f64) -> f64 {
    for &(d, ins, _) in DN_TABLE {
        if d == dn {
            return ins;
        }
    }
    dn / 25.4
}

/// Подпись: DN20 -> `3/4" (DN20)`, нестандартный -> `DN33`.
pub fn dn_to_inch_label(dn: f64) -> String {
    let mut best = DN_TABLE[0];
    let mut best_diff = f64::INFINITY;
    for &row in DN_TABLE {
        let d = (row.0 - dn).abs();
        if d < best_diff {
            best_diff = d;
            best = row;
        }
    }
    if best.0 == dn.round() {
        format!("{} (DN{})", best.2, fmt_num(dn))
    } else {
        format!("DN{}", fmt_num(dn))
    }
}

fn parse_fraction(s: &str) -> Option<f64> {
    let slash = s.find('/')?;
    let (left, right) = s.split_at(slash);
    let den: f64 = right[1..].parse().ok()?;
    if den == 0.0 {
        return None;
    }
    match left.find('-') {
        Some(dash) => {
            let whole: f64 = left[..dash].parse().ok()?;
            let num: f64 = left[dash + 1..].parse().ok()?;
            Some(whole + num / den)
        }
        None => {
            let num: f64 = left.parse().ok()?;
            Some(num / den)
        }
    }
}

/// Парсит ввод диаметра: "1/2", `3/4"`, "1-1/2", "DN50", "20", "2" (дюймы при <= 6).
/// Возвращает (DN мм, дюймы).
pub fn parse_diameter(input: &str) -> Option<(f64, f64)> {
    let mut raw = input.trim().to_lowercase();
    raw = raw.replace("дюйма", "").replace("дюйм", "");
    raw = raw.replace("dn", "").replace('"', "");
    let raw: String = raw.trim().chars().filter(|c| !c.is_whitespace()).collect();
    if raw.is_empty() {
        return None;
    }
    if let Some(inch) = parse_fraction(&raw) {
        if inch > 0.0 {
            return Some((inch_to_dn(inch), inch));
        }
        return None;
    }
    let n: f64 = raw.replace(',', ".").parse().ok()?;
    if n <= 0.0 || !n.is_finite() {
        return None;
    }
    if n <= 6.0 {
        Some((inch_to_dn(n), n))
    } else {
        let dn = n.round();
        Some((dn, dn_to_inch(dn)))
    }
}
