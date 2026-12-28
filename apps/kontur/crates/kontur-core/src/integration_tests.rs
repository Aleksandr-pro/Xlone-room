//! Сквозные проверки: два устройства (учитель и ученик) обмениваются
//! заданиями и работами так же, как люди в мессенджере.

use crate::json::{arr, n, obj, s, Value};
use crate::store::App;

const NOW: &str = "2026-02-01T09:00:00.000Z";

fn call(app: &mut App, cmd: &str, pairs: Vec<(&str, Value)>) -> Value {
    let mut all: Vec<(&str, Value)> = vec![("cmd", s(cmd)), ("now", s(NOW))];
    all.extend(pairs);
    app.dispatch(&obj(all))
}

fn ok(resp: &Value) -> &Value {
    match (resp.bool_of("ok"), resp.get("data")) {
        (Some(true), Some(data)) => data,
        _ => panic!("ожидался успех, получено: {}", resp.to_json()),
    }
}

fn field(resp: &Value, key: &str) -> String {
    ok(resp)
        .str_of(key)
        .unwrap_or_else(|| panic!("нет поля {} в {}", key, resp.to_json()))
        .to_string()
}

fn flag(resp: &Value, key: &str) -> Option<bool> {
    ok(resp).bool_of(key)
}

fn expect_error(resp: &Value, code: &str) {
    assert_eq!(resp.bool_of("ok"), Some(false), "ожидалась ошибка {}: {}", code, resp.to_json());
    assert_eq!(resp.str_of("error"), Some(code), "ответ: {}", resp.to_json());
}

fn mark(id: &str, x: f64, y: f64, label: &str) -> Value {
    obj(vec![
        ("id", s(id)),
        ("kind", s("point")),
        ("symbol", s("peak")),
        ("points", arr(vec![arr(vec![n(x), n(y)])])),
        ("label", s(label)),
    ])
}

fn line_mark(id: &str, points: Vec<(f64, f64)>, label: &str) -> Value {
    obj(vec![
        ("id", s(id)),
        ("kind", s("line")),
        ("symbol", s("river")),
        ("points", arr(points.into_iter().map(|(x, y)| arr(vec![n(x), n(y)])).collect())),
        ("label", s(label)),
    ])
}

fn marks_payload() -> Value {
    arr(vec![
        mark("m1", 0.72, 0.28, "Алтай"),
        mark("m2", 0.18, 0.62, "Алтай"),
        line_mark("m3", vec![(0.2, 0.3), (0.3, 0.45), (0.42, 0.5)], "Ертис"),
        mark("m4", 0.55, 0.55, "Астана"),
    ])
}

struct TeacherDevice {
    app: App,
    class_id: String,
}

fn teacher_device() -> TeacherDevice {
    let mut app = App::new();
    ok(&call(
        &mut app,
        "setup_admin",
        vec![
            ("school", s("СШ №12, Актобе")),
            ("name", s("Айгуль Сериковна")),
            ("login", s("admin")),
            ("password", s("admin1234")),
        ],
    ));
    let teacher_id = field(
        &call(
            &mut app,
            "admin_add_teacher",
            vec![("name", s("Серик Жумабаевич")), ("login", s("serik")), ("password", s("teacher12"))],
        ),
        "userId",
    );
    ok(&call(
        &mut app,
        "admin_add_class",
        vec![("name", s("7А")), ("grade", n(7)), ("teacherId", s(&teacher_id))],
    ));
    ok(&call(&mut app, "login", vec![("login", s("serik")), ("password", s("teacher12"))]));
    let overview = ok(&call(&mut app, "teacher_overview", vec![])).to_json();
    let class_id = overview
        .split("\"id\":\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next())
        .unwrap()
        .to_string();
    TeacherDevice { app, class_id }
}

fn create_assignment(device: &mut TeacherDevice) -> (String, String) {
    let class_id = device.class_id.clone();
    let assignment_id = field(
        &call(
            &mut device.app,
            "assignment_create",
            vec![
                ("topic", s("Рельеф и реки Казахстана")),
                ("map", s("kz")),
                ("classIds", arr(vec![s(&class_id)])),
                ("instruction", s("Подпишите горы, реку и столицу")),
                ("publishAt", s("2026-02-01T00:00:00.000Z")),
                ("dueAt", s("2026-02-08T00:00:00.000Z")),
            ],
        ),
        "assignmentId",
    );
    let code = field(
        &call(&mut device.app, "assignment_export", vec![("assignmentId", s(&assignment_id))]),
        "code",
    );
    (assignment_id, code)
}

#[test]
fn setup_login_and_persistence() {
    let device = teacher_device();
    let snapshot = device.app.state_json();

    // Перезапуск приложения: состояние и сессия восстанавливаются.
    let restored_user = device
        .app
        .state
        .users
        .iter()
        .find(|u| u.login == "serik")
        .map(|u| u.id.clone())
        .unwrap();
    let mut restored = App::boot(Some(&snapshot), Some(&restored_user));
    let overview = ok(&call(&mut restored, "teacher_overview", vec![])).to_json();
    assert!(overview.contains("7А"));

    // Без сохранённой сессии — нужно входить заново.
    let mut fresh = App::boot(Some(&snapshot), None);
    expect_error(&call(&mut fresh, "teacher_overview", vec![]), "UNAUTHORIZED");
    ok(&call(&mut fresh, "login", vec![("login", s("serik")), ("password", s("teacher12"))]));
}

#[test]
fn duplicate_login_is_rejected() {
    let mut app = App::new();
    ok(&call(
        &mut app,
        "setup_admin",
        vec![("school", s("Школа")), ("name", s("Админ")), ("login", s("admin")), ("password", s("admin1234"))],
    ));
    ok(&call(&mut app, "admin_add_teacher", vec![("name", s("Серик")), ("login", s("serik")), ("password", s("teacher12"))]));
    expect_error(
        &call(&mut app, "admin_add_teacher", vec![("name", s("Другой")), ("login", s("SERIK")), ("password", s("teacher12"))]),
        "CONFLICT",
    );
}

#[test]
fn assignment_validation() {
    let mut device = teacher_device();
    let class_id = device.class_id.clone();
    let app = &mut device.app;

    fn base<'a>(class_id: &'a str, extra: Vec<(&'a str, Value)>) -> Vec<(&'a str, Value)> {
        let mut pairs: Vec<(&'a str, Value)> = vec![
            ("topic", s("Рельеф Казахстана")),
            ("map", s("kz")),
            ("classIds", arr(vec![s(class_id)])),
            ("instruction", s("Отметьте горы и столицу")),
            ("publishAt", s("2026-02-01T00:00:00.000Z")),
            ("dueAt", s("2026-02-08T00:00:00.000Z")),
        ];
        for (key, value) in extra {
            pairs.retain(|(existing, _)| *existing != key);
            pairs.push((key, value));
        }
        pairs
    }

    expect_error(&call(app, "assignment_create", base(&class_id, vec![("topic", s("Ре"))])), "VALIDATION");
    expect_error(&call(app, "assignment_create", base(&class_id, vec![("classIds", arr(vec![]))])), "VALIDATION");
    expect_error(
        &call(app, "assignment_create", base(&class_id, vec![("dueAt", s("2026-01-01T00:00:00.000Z"))])),
        "VALIDATION",
    );
    expect_error(
        &call(app, "assignment_create", base(&class_id, vec![("instruction", s("слово ".repeat(80)))])),
        "VALIDATION",
    );

    let created = field(&call(app, "assignment_create", base(&class_id, vec![])), "assignmentId");
    assert!(!created.is_empty());
    let overview = ok(&call(app, "teacher_overview", vec![])).to_json();
    assert!(overview.contains("Рельеф Казахстана"));
    assert!(overview.contains("\"expected\":0"));
}

#[test]
fn students_cannot_manage_school() {
    let mut app = App::new();
    let joined = call(
        &mut app,
        "student_join",
        vec![("name", s("Дана Кенжебай")), ("password", s("dana1234")), ("className", s("7А"))],
    );
    let login = field(&joined, "login");
    assert_eq!(login, "dana.kenzhebai");
    expect_error(
        &call(&mut app, "assignment_create", vec![("topic", s("Своё задание")), ("map", s("kz")), ("classIds", arr(vec![]))]),
        "FORBIDDEN",
    );
    expect_error(&call(&mut app, "admin_add_teacher", vec![("name", s("Второй")), ("login", s("x2")), ("password", s("1234"))]), "FORBIDDEN");
    expect_error(&call(&mut app, "teacher_overview", vec![]), "FORBIDDEN");
    ok(&call(&mut app, "student_overview", vec![]));
}

#[test]
fn student_joins_by_name_and_login() {
    let mut app = App::new();
    let joined = call(
        &mut app,
        "student_join",
        vec![("name", s("Аслан Нурланов")), ("password", s("aslan12")), ("className", s("8Б"))],
    );
    let login = field(&joined, "login");
    assert_eq!(login, "aslan.nurlanov");
    ok(&call(&mut app, "logout", vec![]));
    ok(&call(&mut app, "login", vec![("login", s("aslan.nurlanov")), ("password", s("aslan12"))]));
    ok(&call(&mut app, "logout", vec![]));
    ok(&call(&mut app, "login", vec![("login", s("Аслан Нурланов")), ("password", s("aslan12"))]));
}

/// Основной сценарий работы школы.
#[test]
fn full_round_trip_between_teacher_and_student() {
    let mut teacher = teacher_device();
    let (assignment_id, assignment_code) = create_assignment(&mut teacher);
    assert!(assignment_code.starts_with("KNTA1."));

    // Ученик ставит приложение у себя и вводит код задания.
    let mut student = App::new();
    ok(&call(
        &mut student,
        "student_join",
        vec![("name", s("Дана Кенжебай")), ("password", s("dana1234")), ("className", s("7А"))],
    ));
    let imported = call(&mut student, "assignment_import", vec![("code", s(&assignment_code))]);
    let student_assignment = field(&imported, "assignmentId");
    assert_eq!(flag(&imported, "duplicate"), Some(false));

    // Повторный ввод того же кода не создаёт дубликат.
    let again = call(&mut student, "assignment_import", vec![("code", s(&assignment_code))]);
    assert_eq!(flag(&again, "duplicate"), Some(true));

    let overview = ok(&call(&mut student, "student_overview", vec![])).to_json();
    assert!(overview.contains("Рельеф и реки Казахстана"));
    assert!(overview.contains("\"status\":\"new\""));

    // Черновик можно сохранять сколько угодно раз.
    ok(&call(
        &mut student,
        "draft_save",
        vec![("assignmentId", s(&student_assignment)), ("marks", marks_payload())],
    ));
    let overview = ok(&call(&mut student, "student_overview", vec![])).to_json();
    assert!(overview.contains("\"status\":\"draft\""));

    // Сдача и выгрузка файла работы.
    ok(&call(&mut student, "submission_submit", vec![("assignmentId", s(&student_assignment))]));
    let export = call(&mut student, "submission_export", vec![("assignmentId", s(&student_assignment))]);
    let work_code = field(&export, "code");
    let work_name = field(&export, "fileName");
    assert!(work_code.starts_with("KNTS1."));
    assert!(work_name.ends_with(".kontur.txt"));

    // Учитель вставляет код работы в свой кабинет.
    let import = call(&mut teacher.app, "submission_import", vec![("code", s(&work_code))]);
    let submission_id = field(&import, "submissionId");
    assert_eq!(field(&import, "studentName"), "Дана Кенжебай");

    // Повторный импорт обновляет ту же работу, а не создаёт вторую.
    let repeat = call(&mut teacher.app, "submission_import", vec![("code", s(&work_code))]);
    assert_eq!(field(&repeat, "submissionId"), submission_id);

    let inbox = ok(&call(&mut teacher.app, "teacher_overview", vec![])).to_json();
    assert!(inbox.contains("Дана Кенжебай"));
    assert!(inbox.contains("\"marks\":4"));

    let detail = ok(&call(&mut teacher.app, "submission_detail", vec![("submissionId", s(&submission_id))])).to_json();
    assert!(detail.contains("Алтай"));
    // Легенда собирается из меток: два объекта одним знаком — одна строка.
    assert!(detail.contains("\"legend\""));
    assert!(detail.contains("\"symbol\":\"peak\""));
    assert!(detail.contains("\"symbol\":\"river\""));
    assert!(detail.contains("\"count\":3"));

    // Оценка по 10-балльной шкале.
    expect_error(
        &call(&mut teacher.app, "submission_grade", vec![("submissionId", s(&submission_id)), ("grade", n(11))]),
        "VALIDATION",
    );
    ok(&call(
        &mut teacher.app,
        "submission_grade",
        vec![("submissionId", s(&submission_id)), ("grade", n(9)), ("comment", s("Хорошо, но подписи мелкие"))],
    ));

    // Учитель отправляет оценки обратно одним кодом.
    let grades = call(&mut teacher.app, "grades_export", vec![("assignmentId", s(&assignment_id))]);
    let grades_code = field(&grades, "code");
    assert!(grades_code.starts_with("KNTR1."));
    ok(&call(&mut student, "grades_import", vec![("code", s(&grades_code))]));

    let overview = ok(&call(&mut student, "student_overview", vec![])).to_json();
    assert!(overview.contains("\"status\":\"graded\""));
    assert!(overview.contains("\"grade\":9"));
    assert!(overview.contains("подписи мелкие"));
}

#[test]
fn teacher_cannot_grade_foreign_work() {
    let mut teacher = teacher_device();
    let (_, code) = create_assignment(&mut teacher);

    let mut other = App::new();
    ok(&call(
        &mut other,
        "student_join",
        vec![("name", s("Дана Кенжебай")), ("password", s("dana1234")), ("className", s("7А"))],
    ));
    let imported = field(&call(&mut other, "assignment_import", vec![("code", s(&code))]), "assignmentId");
    ok(&call(
        &mut other,
        "draft_save",
        vec![("assignmentId", s(&imported)), ("marks", marks_payload())],
    ));
    ok(&call(&mut other, "submission_submit", vec![("assignmentId", s(&imported))]));
    let work_code = field(&call(&mut other, "submission_export", vec![("assignmentId", s(&imported))]), "code");

    // Свой учитель принимает работу.
    let submission_id = field(&call(&mut teacher.app, "submission_import", vec![("code", s(&work_code))]), "submissionId");

    // Второй учитель школы не может оценивать чужую работу.
    let admin_id = teacher.app.state.admin().map(|u| u.id.clone()).unwrap();
    teacher.app.session = Some(admin_id);
    ok(&call(
        &mut teacher.app,
        "admin_add_teacher",
        vec![("name", s("Гульмира")), ("login", s("gulmira")), ("password", s("gulmira12"))],
    ));
    ok(&call(&mut teacher.app, "logout", vec![]));
    ok(&call(&mut teacher.app, "login", vec![("login", s("gulmira")), ("password", s("gulmira12"))]));
    expect_error(
        &call(&mut teacher.app, "submission_grade", vec![("submissionId", s(&submission_id)), ("grade", n(5))]),
        "FORBIDDEN",
    );

    // А свой учитель — может.
    ok(&call(&mut teacher.app, "logout", vec![]));
    ok(&call(&mut teacher.app, "login", vec![("login", s("serik")), ("password", s("teacher12"))]));
    ok(&call(&mut teacher.app, "submission_grade", vec![("submissionId", s(&submission_id)), ("grade", n(8))]));
}

#[test]
fn draft_validation() {
    let mut teacher = teacher_device();
    let (_, code) = create_assignment(&mut teacher);
    let mut student = App::new();
    ok(&call(
        &mut student,
        "student_join",
        vec![("name", s("Дана Кенжебай")), ("password", s("dana1234")), ("className", s("7А"))],
    ));
    let assignment_id = field(&call(&mut student, "assignment_import", vec![("code", s(&code))]), "assignmentId");

    // Отметка за пределами карты.
    expect_error(
        &call(
            &mut student,
            "draft_save",
            vec![
                ("assignmentId", s(&assignment_id)),
                ("marks", arr(vec![mark("m1", 1.4, 0.2, "Мимо")])),
            ],
        ),
        "VALIDATION",
    );
    // Неизвестный знак и цвет не проходят проверку.
    let bad_symbol = obj(vec![
        ("id", s("m1")),
        ("kind", s("point")),
        ("symbol", s("nlo")),
        ("points", arr(vec![arr(vec![n(0.3), n(0.3)])])),
    ]);
    expect_error(
        &call(
            &mut student,
            "draft_save",
            vec![("assignmentId", s(&assignment_id)), ("marks", arr(vec![bad_symbol]))],
        ),
        "VALIDATION",
    );
    let bad_color = obj(vec![
        ("id", s("m1")),
        ("kind", s("point")),
        ("symbol", s("city")),
        ("color", s("red")),
        ("points", arr(vec![arr(vec![n(0.3), n(0.3)])])),
    ]);
    expect_error(
        &call(
            &mut student,
            "draft_save",
            vec![("assignmentId", s(&assignment_id)), ("marks", arr(vec![bad_color]))],
        ),
        "VALIDATION",
    );
    // Пустую работу сдавать нельзя.
    ok(&call(
        &mut student,
        "draft_save",
        vec![("assignmentId", s(&assignment_id)), ("marks", arr(vec![]))],
    ));
    expect_error(&call(&mut student, "submission_submit", vec![("assignmentId", s(&assignment_id))]), "VALIDATION");
}

#[test]
fn admin_deletes_student_and_work() {
    let mut device = teacher_device();
    let class_id = device.class_id.clone();
    let student_id = field(
        &call(
            &mut device.app,
            "teacher_add_student",
            vec![
                ("name", s("Дана Кенжебай")),
                ("login", s("dana")),
                ("password", s("dana1234")),
                ("classId", s(&class_id)),
            ],
        ),
        "userId",
    );
    let (_, code) = create_assignment(&mut device);

    let mut other = App::new();
    ok(&call(
        &mut other,
        "student_join",
        vec![("name", s("Дана Кенжебай")), ("password", s("dana1234")), ("className", s("7А"))],
    ));
    let assignment_id = field(&call(&mut other, "assignment_import", vec![("code", s(&code))]), "assignmentId");
    ok(&call(
        &mut other,
        "draft_save",
        vec![("assignmentId", s(&assignment_id)), ("marks", marks_payload())],
    ));
    ok(&call(&mut other, "submission_submit", vec![("assignmentId", s(&assignment_id))]));
    let work = field(&call(&mut other, "submission_export", vec![("assignmentId", s(&assignment_id))]), "code");
    ok(&call(&mut device.app, "submission_import", vec![("code", s(&work))]));
    assert_eq!(device.app.state.submissions.len(), 1);

    // Удаление ученика убирает его работы.
    ok(&call(&mut device.app, "admin_delete_user", vec![("userId", s(&student_id))]));
    assert!(device.app.state.users.iter().all(|u| u.id != student_id));
    // Импортированные работы остаются: это отдельные записи без аккаунта.
    assert_eq!(device.app.state.submissions.len(), 1);
}

#[test]
fn catalog_and_maps_are_available() {
    let mut app = App::new();
    let catalog = ok(&call(&mut app, "catalog", vec![("map", s("kz"))])).to_json();
    assert!(catalog.contains("Казахский мелкосопочник"));
    assert!(catalog.contains("\"rings\""));
    let world = ok(&call(&mut app, "map_geometry", vec![("map", s("world"))])).to_json();
    assert!(world.contains("rings"));
    expect_error(&call(&mut app, "catalog", vec![("map", s("mars"))]), "VALIDATION");
    expect_error(&call(&mut app, "unknown_command", vec![]), "UNKNOWN_COMMAND");
}

#[test]
fn password_change() {
    let mut app = App::new();
    ok(&call(
        &mut app,
        "student_join",
        vec![("name", s("Аслан Нурланов")), ("password", s("aslan12")), ("className", s("8Б"))],
    ));
    expect_error(
        &call(&mut app, "change_password", vec![("oldPassword", s("wrong")), ("newPassword", s("newpass12"))]),
        "INVALID_CREDENTIALS",
    );
    ok(&call(&mut app, "change_password", vec![("oldPassword", s("aslan12")), ("newPassword", s("newpass12"))]));
    ok(&call(&mut app, "logout", vec![]));
    ok(&call(&mut app, "login", vec![("login", s("aslan.nurlanov")), ("password", s("newpass12"))]));
}

#[test]
fn legend_groups_marks_and_rejects_unknown_symbols() {
    let mut device = teacher_device();
    let (_assignment_id, code) = create_assignment(&mut device);

    let mut student = App::new();
    ok(&call(
        &mut student,
        "student_join",
        vec![("name", s("Дана Кенжебай")), ("password", s("dana1234")), ("className", s("7А"))],
    ));
    let imported = field(&call(&mut student, "assignment_import", vec![("code", s(&code))]), "assignmentId");

    // Ученик отмечает объекты своими знаками и разными цветами.
    let custom_red = obj(vec![
        ("id", s("m1")),
        ("kind", s("point")),
        ("symbol", s("custom")),
        ("title", s("Рудный район")),
        ("shape", s("square")),
        ("color", s("#b3261e")),
        ("points", arr(vec![arr(vec![n(0.3), n(0.3)])])),
        ("label", s("Конырат")),
    ]);
    let custom_blue = obj(vec![
        ("id", s("m2")),
        ("kind", s("point")),
        ("symbol", s("custom")),
        ("title", s("Рудный район")),
        ("shape", s("square")),
        ("color", s("#1d4ed8")),
        ("points", arr(vec![arr(vec![n(0.5), n(0.5)])])),
        ("label", s("Актоғай")),
    ]);
    let saved = call(
        &mut student,
        "draft_save",
        vec![("assignmentId", s(&imported)), ("marks", arr(vec![custom_red, custom_blue]))],
    );
    let submission_id = field(&saved, "submissionId");
    let detail = ok(&call(&mut student, "submission_detail", vec![("submissionId", s(&submission_id))])).to_json();
    assert!(detail.contains("Рудный район"));
    assert!(detail.contains("Конырат"));

    let submission = ok(&call(&mut student, "submission_detail", vec![("submissionId", s(&submission_id))]))
        .get("submission")
        .cloned()
        .unwrap();
    let legend = submission.arr_of("legend");
    assert_eq!(legend.len(), 2, "разные цвета — разные строки легенды");
    assert!(legend.iter().all(|item| item.str_of("title") == Some("Рудный район")));

    // Неизвестный знак отбивается.
    let bad = obj(vec![
        ("id", s("m3")),
        ("kind", s("point")),
        ("symbol", s("nlo")),
        ("points", arr(vec![arr(vec![n(0.1), n(0.1)])])),
    ]);
    expect_error(
        &call(&mut student, "draft_save", vec![("assignmentId", s(&imported)), ("marks", arr(vec![bad]))]),
        "VALIDATION",
    );
}
