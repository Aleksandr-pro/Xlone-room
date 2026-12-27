use xlone1c_core::calc::*;
use xlone1c_core::csv::*;
use xlone1c_core::inventory::*;
use xlone1c_core::json_backup::*;
use xlone1c_core::model::*;

fn sample() -> (Inventory, Item) {
    let mut inv = Inventory::with_plumbing_presets();
    let cat = inv.categories[0].id.clone();
    let mut item = Item::new("Кран шаровой 3/4 латунный");
    item.sku = "KRAN-20".into();
    item.barcode = "4607001".into();
    item.brand = "Itap".into();
    item.category_id = cat;
    item.qty = 41.0;
    item.per_pack = 25.0;
    item.price_buy = 430.0;
    item.price_sell = 620.0;
    item.min_qty = 10.0;
    // Диаметр DN20 как кастомное поле.
    let dn_id = inv
        .fields
        .iter()
        .find(|f| f.label.contains("Диаметр"))
        .unwrap()
        .id
        .clone();
    item.fields.insert(dn_id, FieldValue::Number(20.0));
    let saved = inv.add_item(item);
    (inv, saved)
}

#[test]
fn packs_are_counted() {
    assert_eq!(pack_breakdown(137.0, 25.0), (5.0, 12.0));
    assert_eq!(pack_breakdown(48.0, 0.0), (0.0, 48.0));
    assert_eq!(from_packs(2.0, 25.0, 3.0), 53.0);
    assert_eq!(from_packs(5.0, 50.0, 0.0), 250.0);
    let label = pack_label(137.0, 25.0, "шт");
    assert!(label.contains("5 кор. × 25"), "label={}", label);
    assert!(label.contains("+ 12 шт"), "label={}", label);
}

#[test]
fn prices_markup_and_margin() {
    assert_eq!(sell_from_markup(430.0, 30.0), 559.0);
    assert_eq!(margin_pct(100.0, 200.0), 50.0);
    assert_eq!(markup_pct(100.0, 200.0), 100.0);
    assert_eq!(margin_pct(100.0, 0.0), 0.0);
    assert_eq!(profit_per_unit(430.0, 620.0), 190.0);
    assert_eq!(stock_value(10.0, 620.0), 6200.0);
}

#[test]
fn diameters_convert() {
    assert_eq!(inch_to_dn(0.5), 15.0);
    assert_eq!(inch_to_dn(0.75), 20.0);
    assert_eq!(inch_to_dn(1.0), 25.0);
    assert_eq!(inch_to_dn(1.5), 40.0);
    assert_eq!(inch_to_dn(2.0), 50.0);
    assert_eq!(parse_diameter("1/2").unwrap().0, 15.0);
    assert_eq!(parse_diameter("3/4\"").unwrap().0, 20.0);
    assert_eq!(parse_diameter("1-1/2").unwrap().0, 40.0);
    assert_eq!(parse_diameter("DN50").unwrap().0, 50.0);
    assert_eq!(parse_diameter("20").unwrap().0, 20.0);
    assert_eq!(parse_diameter("2").unwrap().0, 50.0);
    assert!(parse_diameter("").is_none());
    assert!(parse_diameter("abc").is_none());
    assert!(dn_to_inch_label(20.0).contains("3/4"));
    assert_eq!(dn_to_inch_label(33.0), "DN33");
}

#[test]
fn stock_levels() {
    assert_eq!(stock_status(0.0, 5.0), StockLevel::Out);
    assert_eq!(stock_status(5.0, 5.0), StockLevel::Low);
    assert_eq!(stock_status(6.0, 5.0), StockLevel::Ok);
    assert_eq!(stock_status(1.0, 0.0), StockLevel::Ok);
}

#[test]
fn movements_in_out_adjust_undo() {
    let (mut inv, item) = sample();
    let id = item.id.clone();
    let mv = inv
        .apply_movement(&id, MovementType::In, 9.0, "Поставка", "", 1000)
        .unwrap();
    assert_eq!(mv.qty_delta, 9.0);
    assert_eq!(inv.item_by_id(&id).unwrap().qty, 50.0);
    inv.apply_movement(&id, MovementType::Out, 8.0, "Продажа", "", 2000)
        .unwrap();
    assert_eq!(inv.item_by_id(&id).unwrap().qty, 42.0);
    inv.apply_movement(&id, MovementType::Adjust, 40.0, "Пересчёт", "", 3000)
        .unwrap();
    assert_eq!(inv.item_by_id(&id).unwrap().qty, 40.0);
    let undone = inv.undo_last_movement().unwrap();
    assert_eq!(undone.qty_delta, -2.0);
    assert_eq!(inv.item_by_id(&id).unwrap().qty, 42.0);
    // Списание больше остатка не уходит в минус.
    let w = inv
        .apply_movement(&id, MovementType::WriteOff, 999.0, "Брак", "", 4000)
        .unwrap();
    assert_eq!(w.qty_delta, -42.0);
    assert_eq!(inv.item_by_id(&id).unwrap().qty, 0.0);
}

#[test]
fn validation_duplicates_and_required() {
    let (mut inv, item) = sample();
    // Дубликат артикула у другого товара.
    let mut dup = Item::new("Другой кран");
    dup.sku = "KRAN-20".into();
    dup.category_id = item.category_id.clone();
    let errs = inv.validate_item(&dup, None);
    assert!(errs.iter().any(|e| e.contains("Артикул")), "{:?}", errs);
    // Тот же товар — дубля нет.
    assert!(inv.validate_item(&item, Some(&item.id)).is_empty());
    // Пустое имя.
    let mut noname = Item::new("");
    noname.category_id = item.category_id.clone();
    assert!(inv
        .validate_item(&noname, None)
        .iter()
        .any(|e| e.contains("название")));

    // Обязательное поле.
    let mut req = FieldDef::new("Серийный номер", FieldType::Text);
    req.required = true;
    let req = inv.add_field(req);
    let errs = inv.validate_item(&item, Some(&item.id));
    assert!(errs.iter().any(|e| e.contains("Серийный номер")), "{:?}", errs);
    let mut ok = item.clone();
    ok.fields.insert(req.id.clone(), FieldValue::Text("SN-1".into()));
    assert!(inv.validate_item(&ok, Some(&item.id)).is_empty());
}

#[test]
fn search_and_filters() {
    let (inv, _item) = sample();
    let by_sku = inv.filter_items(&ItemFilter {
        query: "kran-20".into(),
        ..Default::default()
    });
    assert_eq!(by_sku.len(), 1);
    let by_field = inv.filter_items(&ItemFilter {
        query: "20".into(),
        ..Default::default()
    });
    assert!(!by_field.is_empty(), "диаметр DN20 должен находиться поиском");
    let by_barcode = inv.filter_items(&ItemFilter {
        query: "4607001".into(),
        ..Default::default()
    });
    assert_eq!(by_barcode.len(), 1);
    let empty = inv.filter_items(&ItemFilter {
        query: "неттакого".into(),
        ..Default::default()
    });
    assert!(empty.is_empty());
}

#[test]
fn stats_totals() {
    let (inv, _item) = sample();
    let st = inv.stats();
    assert_eq!(st.sku_count, 1);
    assert_eq!(st.total_units, 41.0);
    assert_eq!(st.buy_total, 41.0 * 430.0);
    assert_eq!(st.sell_total, 41.0 * 620.0);
    assert_eq!(st.profit_total, st.sell_total - st.buy_total);
    assert_eq!(st.by_category.len(), 1);
}

#[test]
fn delete_field_purges_values() {
    let (mut inv, item) = sample();
    let dn_id = inv
        .fields
        .iter()
        .find(|f| f.label.contains("Диаметр"))
        .unwrap()
        .id
        .clone();
    inv.delete_field(&dn_id);
    assert!(inv.item_by_id(&item.id).unwrap().fields.get(&dn_id).is_none());
    assert!(inv.fields.iter().find(|f| f.id == dn_id).is_none());
}

#[test]
fn csv_roundtrip() {
    let (inv, _item) = sample();
    let csv = export_csv(&inv);
    assert!(csv.starts_with('\u{feff}'), "BOM для Excel");
    assert!(csv.contains("Название;Артикул"), "csv={}", csv.chars().take(80).collect::<String>());

    let mut fresh = Inventory::with_plumbing_presets();
    let added = import_csv(&mut fresh, &csv);
    assert_eq!(added, 1);
    let imported = &fresh.items[0];
    assert_eq!(imported.sku, "KRAN-20");
    assert_eq!(imported.qty, 41.0);
    assert_eq!(imported.per_pack, 25.0);
    assert_eq!(imported.price_sell, 620.0);
    // Кастомное поле диаметра перенеслось по заголовку.
    let dn_id = fresh
        .fields
        .iter()
        .find(|f| f.label.contains("Диаметр"))
        .unwrap()
        .id
        .clone();
    assert_eq!(
        imported.fields.get(&dn_id),
        Some(&FieldValue::Number(20.0))
    );
}

#[test]
fn csv_quotes_and_semicolons_in_values() {
    let mut inv = Inventory::with_plumbing_presets();
    let mut item = Item::new("Труба; 20 \"Pro\"");
    item.category_id = inv.categories[0].id.clone();
    item.qty = 5.0;
    inv.add_item(item);
    let csv = export_csv(&inv);
    assert!(csv.contains("\"Труба; 20 \"\"Pro\"\"\""), "csv escaped: {}", csv.lines().nth(1).unwrap_or(""));
    let mut fresh = Inventory::with_plumbing_presets();
    assert_eq!(import_csv(&mut fresh, &csv), 1);
    assert_eq!(fresh.items[0].name, "Труба; 20 \"Pro\"");
}

#[test]
fn json_backup_roundtrip() {
    let (inv, item) = sample();
    let text = to_json(&inv);
    let mut restored = from_json(&text).expect("roundtrip");
    assert_eq!(restored.items.len(), 1);
    assert_eq!(restored.categories.len(), inv.categories.len());
    assert_eq!(restored.fields.len(), inv.fields.len());
    let r = &restored.items[0];
    assert_eq!(r.id, item.id);
    assert_eq!(r.name, item.name);
    assert_eq!(r.qty, 41.0);
    assert_eq!(r.per_pack, 25.0);
    assert_eq!(r.price_sell, 620.0);
    let dn_id = restored
        .fields
        .iter()
        .find(|f| f.label.contains("Диаметр"))
        .unwrap()
        .id
        .clone();
    assert_eq!(r.fields.get(&dn_id), Some(&FieldValue::Number(20.0)));
    let restored_item_id = r.id.clone();
    // После импорта новые категории не сталкиваются по id с товарами.
    assert_ne!(
        restored.add_category("Новая", "package", "#000000").id,
        restored_item_id
    );
}

#[test]
fn json_parser_errors_and_escapes() {
    assert!(from_json("{\"hello\":1}").is_err());
    assert!(from_json("не json").is_err());
    let mut inv = Inventory::new();
    let mut item = Item::new("Кран \"Pro\" \\ новый\nстрока");
    item.category_id = "cat_x".into();
    inv.add_item(item);
    let text = to_json(&inv);
    let restored = from_json(&text).unwrap();
    assert_eq!(restored.items[0].name, "Кран \"Pro\" \\ новый\nстрока");
}

#[test]
fn duplicate_item_gets_fresh_id_and_sku() {
    let (mut inv, item) = sample();
    let copy = inv.duplicate_item(&item.id).unwrap();
    assert_ne!(copy.id, item.id);
    assert_eq!(copy.sku, "KRAN-20-2");
    assert!(copy.name.contains("копия"));
    assert_eq!(copy.barcode, "");
}

#[test]
fn allow_negative_stock_setting() {
    let (mut inv, item) = sample();
    let id = item.id.clone();
    // По умолчанию списание сверх остатка клампится в ноль.
    inv.apply_movement(&id, MovementType::Out, 999.0, "Продажа", "", 4000)
        .unwrap();
    assert_eq!(inv.item_by_id(&id).unwrap().qty, 0.0);
    // С настройкой — уходит в минус (41 - 999 = -958).
    let (mut inv2, item2) = sample();
    let id2 = item2.id.clone();
    inv2.settings.allow_negative_stock = true;
    inv2.apply_movement(&id2, MovementType::Out, 999.0, "Продажа", "", 5000)
        .unwrap();
    assert_eq!(inv2.item_by_id(&id2).unwrap().qty, -958.0);
}

#[test]
fn movement_with_discount_and_client() {
    let (mut inv, item) = sample();
    let id = item.id.clone();
    // 2 шт × 620 ₸ × 10% = 124 ₸ скидки постоянному клиенту.
    let mv = inv
        .apply_movement_full(&id, MovementType::Out, 2.0, "Продажа", "", 7000, 10.0, None, "cli1", "Нурлан")
        .unwrap();
    assert_eq!(mv.discount_pct, 10.0);
    assert_eq!(mv.discount_amount, 124.0);
    assert_eq!(mv.price_sell, 620.0);
    assert_eq!(mv.client_id, "cli1");
    assert_eq!(mv.client_name, "Нурлан");
    assert_eq!(inv.item_by_id(&id).unwrap().qty, 39.0);
    // Скидка суммой приоритетнее процента и клампится к сумме продажи (1 × 620).
    let mv2 = inv
        .apply_movement_full(&id, MovementType::Out, 1.0, "Продажа", "", 8000, 50.0, Some(99999.0), "", "")
        .unwrap();
    assert_eq!(mv2.discount_amount, 620.0);
    // На приходе скидка игнорируется.
    let mv3 = inv
        .apply_movement_full(&id, MovementType::In, 5.0, "Поставка", "", 9000, 50.0, None, "", "")
        .unwrap();
    assert_eq!(mv3.discount_amount, 0.0);
}

#[test]
fn item_photos_roundtrip_and_legacy_fallback() {
    let (mut inv, item) = sample();
    let id = item.id.clone();
    let it = inv.item_by_id_mut(&id).unwrap();
    it.photos = vec![
        "data:image/jpeg;base64,AAA".to_string(),
        "data:image/jpeg;base64,BBB".to_string(),
    ];
    it.photo = it.photos[0].clone();
    let text = to_json(&inv);
    let restored = from_json(&text).expect("roundtrip photos");
    assert_eq!(restored.items[0].photos.len(), 2);
    assert_eq!(restored.items[0].photos[1], "data:image/jpeg;base64,BBB");
    assert_eq!(restored.items[0].photo, "data:image/jpeg;base64,AAA");
}
