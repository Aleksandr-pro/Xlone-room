//! Базовые обозначения контурной карты.
//!
//! Набор намеренно небольшой: города, основные руды, рельеф, линии и климат.
//! Ученик выбирает знак, ставит его на карту и подписывает объект — легенда
//! собирается из этих меток сама.

use crate::json::{arr, obj, s, Value};

pub struct Designation {
    pub code: &'static str,
    pub title: &'static str,
    pub group: &'static str,
    pub kind: &'static str,
    pub shape: &'static str,
    pub letter: &'static str,
    pub color: &'static str,
    pub dash: &'static str,
    pub hint: &'static str,
}

const fn d(
    code: &'static str,
    title: &'static str,
    group: &'static str,
    kind: &'static str,
    shape: &'static str,
    letter: &'static str,
    color: &'static str,
    dash: &'static str,
    hint: &'static str,
) -> Designation {
    Designation { code, title, group, kind, shape, letter, color, dash, hint }
}

pub const CITY: &str = "Населённые пункты";
pub const ORE: &str = "Полезные ископаемые";
pub const RELIEF: &str = "Рельеф";
pub const LINES: &str = "Воды и линии";
pub const CLIMATE: &str = "Климат";
pub const OWN: &str = "Своё";

pub const ALL: &[Designation] = &[
    // Населённые пункты.
    d("city", "Город", CITY, "point", "circle", "", "#1f2933", "solid", "Крупный кружок"),
    d("town", "Посёлок", CITY, "point", "dot", "", "#1f2933", "solid", "Мелкий кружок"),
    d("village", "Село", CITY, "point", "ring", "", "#1f2933", "solid", "Пустой кружок"),
    d("capital", "Столица", CITY, "point", "star", "", "#b3261e", "solid", "Звезда"),
    // Полезные ископаемые: форма знака и буква внутри.
    d("iron", "Железная руда", ORE, "point", "triangle", "Ж", "#374151", "solid", "Треугольник"),
    d("copper", "Медная руда", ORE, "point", "square", "М", "#b45309", "solid", "Квадрат"),
    d("polymetal", "Полиметаллы", ORE, "point", "diamond", "П", "#6b7280", "solid", "Ромб"),
    d("coal", "Уголь", ORE, "point", "square", "У", "#111827", "solid", "Квадрат"),
    d("oil", "Нефть", ORE, "point", "circle", "Н", "#1f2933", "solid", "Кружок"),
    d("gas", "Газ", ORE, "point", "triangle", "Г", "#0e7490", "solid", "Треугольник"),
    d("gold", "Золото", ORE, "point", "star", "З", "#a16207", "solid", "Звезда"),
    d("phosphorite", "Фосфориты", ORE, "point", "diamond", "Ф", "#7c3aed", "solid", "Ромб"),
    d("bauxite", "Бокситы", ORE, "point", "hexagon", "Б", "#c2410c", "solid", "Шестиугольник"),
    d("manganese", "Марганец", ORE, "point", "triangle", "Мн", "#4b5563", "solid", "Треугольник"),
    d("salt", "Соль", ORE, "point", "ring", "С", "#0ea5e9", "solid", "Пустой кружок"),
    d("chromium", "Хромиты", ORE, "point", "hexagon", "Х", "#57534e", "solid", "Шестиугольник"),
    // Рельеф.
    d("peak", "Вершина", RELIEF, "point", "up", "", "#4b5563", "solid", "Открытый треугольник"),
    d("depression", "Впадина", RELIEF, "point", "down", "", "#4b5563", "solid", "Перевёрнутый треугольник"),
    d("ridge", "Хребет", RELIEF, "line", "line", "", "#4b5563", "solid", "Линия по гребню"),
    d("plain", "Равнина", RELIEF, "area", "line", "", "#1f5f4b", "solid", "Область с заливкой"),
    // Воды и линии.
    d("river", "Река", LINES, "line", "line", "", "#1d4ed8", "solid", "Сплошная синяя линия"),
    d("border", "Граница государства", LINES, "line", "line", "", "#111827", "dashdot", "Штрих-точка"),
    d("region", "Граница области", LINES, "line", "line", "", "#6b7280", "dotted", "Точки"),
    d("railway", "Железная дорога", LINES, "line", "line", "", "#111827", "dashed", "Штрихи"),
    d("road", "Автодорога", LINES, "line", "line", "", "#8a5a00", "solid", "Сплошная коричневая"),
    d("canal", "Канал", LINES, "line", "line", "", "#0e7490", "dotted", "Точки"),
    d("lake", "Озеро", LINES, "area", "line", "", "#0e7490", "solid", "Область с заливкой"),
    // Климат.
    d("isotherm_jan", "Изотерма января", CLIMATE, "line", "line", "", "#1d4ed8", "solid", "Синяя линия"),
    d("isotherm_jul", "Изотерма июля", CLIMATE, "line", "line", "", "#b3261e", "solid", "Красная линия"),
    d("wind", "Ветер", CLIMATE, "line", "line", "", "#374151", "dashed", "Линия со стрелкой"),
    // Своё обозначение: ученик сам выбирает форму, букву и цвет.
    d("custom", "Свой знак", OWN, "point", "circle", "", "#1f5f4b", "solid", "Своя форма и цвет"),
];

/// Палитра цветов для знаков.
pub const PALETTE: &[(&str, &str)] = &[
    ("#1f2933", "Чёрный"),
    ("#1d4ed8", "Синий"),
    ("#0e7490", "Бирюзовый"),
    ("#1f5f4b", "Зелёный"),
    ("#8a5a00", "Коричневый"),
    ("#b45309", "Оранжевый"),
    ("#b3261e", "Красный"),
    ("#6b21a8", "Фиолетовый"),
];

pub const SHAPES: &[(&str, &str)] = &[
    ("circle", "Кружок"),
    ("ring", "Кольцо"),
    ("square", "Квадрат"),
    ("triangle", "Треугольник"),
    ("diamond", "Ромб"),
    ("star", "Звезда"),
    ("hexagon", "Шестигранник"),
];

pub fn find(code: &str) -> Option<&'static Designation> {
    ALL.iter().find(|item| item.code == code)
}

pub fn title_of(code: &str) -> String {
    find(code).map(|item| item.title.to_string()).unwrap_or_else(|| code.to_string())
}

pub fn is_shape(value: &str) -> bool {
    matches!(
        value,
        "circle" | "ring" | "dot" | "square" | "triangle" | "up" | "down" | "diamond" | "star" | "hexagon" | "line" | "area"
    )
}

pub fn is_dash(value: &str) -> bool {
    matches!(value, "solid" | "dashed" | "dotted" | "dashdot")
}

pub fn is_kind(value: &str) -> bool {
    matches!(value, "point" | "line" | "area")
}

fn item_json(item: &Designation) -> Value {
    obj(vec![
        ("code", s(item.code)),
        ("title", s(item.title)),
        ("group", s(item.group)),
        ("kind", s(item.kind)),
        ("shape", s(item.shape)),
        ("letter", s(item.letter)),
        ("color", s(item.color)),
        ("dash", s(item.dash)),
        ("hint", s(item.hint)),
    ])
}

/// Обозначения, сгруппированные по разделам — в том порядке, в котором их видит ученик.
pub fn catalog_json() -> Value {
    let groups = [CITY, ORE, RELIEF, LINES, CLIMATE, OWN];
    let values: Vec<Value> = groups
        .iter()
        .map(|group| {
            let items: Vec<Value> = ALL
                .iter()
                .filter(|item| item.group == *group)
                .map(item_json)
                .collect();
            obj(vec![("title", s(*group)), ("items", arr(items))])
        })
        .collect();
    arr(values)
}

pub fn palette_json() -> Value {
    arr(PALETTE
        .iter()
        .map(|(hex, title)| obj(vec![("hex", s(*hex)), ("title", s(*title))]))
        .collect())
}

pub fn shapes_json() -> Value {
    arr(SHAPES
        .iter()
        .map(|(code, title)| obj(vec![("code", s(*code)), ("title", s(*title))]))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn has_basic_designations() {
        for code in ["city", "village", "iron", "coal", "oil", "river", "border", "custom"] {
            assert!(find(code).is_some(), "нет обозначения {code}");
        }
        assert!(ALL.len() < 40, "обозначений слишком много: {}", ALL.len());
    }

    #[test]
    fn codes_are_unique() {
        let mut seen = std::collections::HashSet::new();
        for item in ALL {
            assert!(seen.insert(item.code), "повтор обозначения {}", item.code);
            assert!(is_kind(item.kind), "неверный вид у {}", item.code);
            assert!(is_shape(item.shape), "неверная форма у {}", item.code);
            assert!(is_dash(item.dash), "неверный штрих у {}", item.code);
            assert!(item.color.starts_with('#') && item.color.len() == 7);
        }
    }

    #[test]
    fn catalog_groups_every_item() {
        let value = catalog_json();
        let groups = value.as_arr().unwrap();
        assert_eq!(groups.len(), 6);
        let total: usize = groups
            .iter()
            .map(|group| group.arr_of("items").len())
            .sum();
        assert_eq!(total, ALL.len());
    }
}
