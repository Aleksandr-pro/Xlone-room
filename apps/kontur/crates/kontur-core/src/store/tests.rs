use super::*;

#[test]
fn login_normalization() {
    assert_eq!(normalize_login("  Aigul.7 ").unwrap(), "aigul.7");
    assert!(normalize_login("a").is_err());
    assert!(normalize_login("ученик").is_err());
    assert!(normalize_login("-abc").is_err());
    assert!(normalize_login("a".repeat(30).as_str()).is_err());
}

#[test]
fn password_limits() {
    assert!(check_password("123").is_err());
    assert!(check_password("1234").is_ok());
    assert!(check_password(&"x".repeat(80)).is_err());
}

#[test]
fn colors_validation() {
    assert!(is_color("#1f2933"));
    assert!(is_color("#FFFFFF"));
    assert!(!is_color("1f2933"));
    assert!(!is_color("#12345"));
    assert!(!is_color("#gggggg"));
}

#[test]
fn packet_roundtrip_and_tamper() {
    let payload = obj(vec![("t", s("a")), ("topic", s("Рельеф Казахстана"))]);
    let code = encode_packet("KNTA1", &payload);
    assert!(code.starts_with("KNTA1."));
    let decoded = decode_packet("KNTA1", &code).unwrap();
    assert_eq!(decoded.str_of("topic"), Some("Рельеф Казахстана"));

    // Код можно вставить вместе с текстом сообщения и переносами строк.
    let wrapped = format!("Задание: Рельеф\n\nКод задания:\n{}\n", code);
    assert!(decode_packet("KNTA1", &wrapped).is_ok());

    let mut broken = code.clone();
    broken.pop();
    broken.push(if code.ends_with('A') { 'B' } else { 'A' });
    assert!(decode_packet("KNTA1", &broken).is_err());
}

#[test]
fn packet_rejects_other_type() {
    let payload = obj(vec![("t", s("s"))]);
    let code = encode_packet("KNTS1", &payload);
    let error = decode_packet("KNTA1", &code).err().unwrap();
    assert_eq!(error.code, "VALIDATION");
}

#[test]
fn file_names_are_safe() {
    assert_eq!(sanitize_file_part("Рельеф: горы/реки?"), "Рельеф горыреки");
    assert_eq!(sanitize_file_part("   "), "Работа");
    assert!(sanitize_file_part(&"а".repeat(100)).chars().count() <= 40);
}

#[test]
fn time_helpers() {
    let request = obj(vec![("now", s("2026-02-01T10:00:00.000Z"))]);
    assert_eq!(iso_or_now(Some("2026-03-01T00:00:00.000Z"), &request), "2026-03-01T00:00:00.000Z");
    assert_eq!(iso_or_now(Some("завтра"), &request), "2026-02-01T10:00:00.000Z");
    assert_eq!(iso_or_now(None, &request), "2026-02-01T10:00:00.000Z");
    assert!(looks_like_iso("2026-03-01"));
    assert!(!looks_like_iso("01.03.2026"));
}

#[test]
fn marks_validation_rules() {
    fn marks(items: Vec<Value>) -> Value {
        obj(vec![("marks", arr(items))])
    }
    let point = |symbol: &str, color: &str, shape: &str| {
        obj(vec![
            ("id", s("m1")),
            ("kind", s("point")),
            ("symbol", s(symbol)),
            ("color", s(color)),
            ("shape", s(shape)),
            ("points", arr(vec![arr(vec![n(0.2), n(0.4)])])),
            ("label", s("Алтай")),
        ])
    };

    assert_eq!(parse_marks(&marks(vec![point("city", "#1f2933", "circle")])).unwrap().len(), 1);

    let outside = obj(vec![(
        "marks",
        arr(vec![obj(vec![
            ("id", s("m1")),
            ("kind", s("point")),
            ("symbol", s("city")),
            ("points", arr(vec![arr(vec![n(1.5), n(0.4)])])),
        ])]),
    )]);
    assert!(parse_marks(&outside).is_err());

    let long_label = obj(vec![(
        "marks",
        arr(vec![obj(vec![
            ("id", s("m1")),
            ("kind", s("point")),
            ("symbol", s("city")),
            ("points", arr(vec![arr(vec![n(0.2), n(0.4)])])),
            ("label", s("а".repeat(MAX_LABEL + 1))),
        ])]),
    )]);
    assert!(parse_marks(&long_label).is_err());

    // Неизвестные знаки и цвета не проходят.
    assert!(parse_marks(&marks(vec![point("nlo", "#1f2933", "circle")])).is_err());
    assert!(parse_marks(&marks(vec![point("city", "red", "circle")])).is_err());

    // Область с заливкой и толстой линией.
    let area = obj(vec![(
        "marks",
        arr(vec![obj(vec![
            ("id", s("m1")),
            ("kind", s("area")),
            ("symbol", s("plain")),
            ("shape", s("area")),
            ("dash", s("dashed")),
            ("weight", n(3)),
            ("points", arr(vec![
                arr(vec![n(0.2), n(0.2)]),
                arr(vec![n(0.5), n(0.2)]),
                arr(vec![n(0.4), n(0.5)]),
            ])),
            ("label", s("Прикаспийская низменность")),
        ])]),
    )]);
    let parsed = parse_marks(&area).unwrap();
    assert_eq!(parsed[0].shape, "area");
    assert_eq!(parsed[0].weight, 3);
    assert_eq!(parsed[0].dash, "dashed");

    // Толщина ограничена тремя ступенями.
    let heavy = parse_marks(&marks(vec![obj(vec![
        ("id", s("m1")),
        ("kind", s("line")),
        ("symbol", s("river")),
        ("weight", n(9)),
        ("points", arr(vec![arr(vec![n(0.2), n(0.2)]), arr(vec![n(0.4), n(0.4)])])),
    ])]))
    .unwrap();
    assert_eq!(heavy[0].weight, 3);

    // Линия без второй точки — не линия.
    let lonely_line = obj(vec![(
        "marks",
        arr(vec![obj(vec![
            ("id", s("m1")),
            ("kind", s("line")),
            ("symbol", s("river")),
            ("points", arr(vec![arr(vec![n(0.2), n(0.4)])])),
        ])]),
    )]);
    assert!(parse_marks(&lonely_line).is_err());
}

#[test]
fn legend_is_built_from_marks() {
    let marks = parse_marks(&obj(vec![(
        "marks",
        arr(vec![
            obj(vec![
                ("id", s("m1")),
                ("kind", s("point")),
                ("symbol", s("iron")),
                ("points", arr(vec![arr(vec![n(0.2), n(0.4)])])),
                ("label", s("Конырат")),
            ]),
            obj(vec![
                ("id", s("m2")),
                ("kind", s("point")),
                ("symbol", s("iron")),
                ("points", arr(vec![arr(vec![n(0.3), n(0.5)])])),
                ("label", s("Соколовское")),
            ]),
        ]),
    )]))
    .unwrap();
    let legend = crate::model::legend_from_marks(&marks);
    assert_eq!(legend.len(), 1);
    assert_eq!(legend[0].title, "Железная руда");
    assert_eq!(legend[0].count, 2);
    assert_eq!(legend[0].labels, vec!["Конырат".to_string(), "Соколовское".to_string()]);
    assert_eq!(legend[0].shape, "triangle");
}

#[test]
fn password_hash_is_salted() {
    let salt = make_salt("aigul", 3);
    assert_eq!(salt.len(), 16);
    assert_ne!(hash_password(&salt, "1234"), hash_password(&salt, "12345"));
    assert_ne!(make_salt("aigul", 3), make_salt("aigul", 4));
    assert_eq!(hash_password(&salt, "1234"), hash_password(&salt, "1234"));
}
