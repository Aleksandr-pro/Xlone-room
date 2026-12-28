//! Логика приложения: команды, права доступа, проверки, обмен работами.
//!
//! Всё состояние живёт здесь, в ядре на Rust. Интерфейс лишь отправляет команды
//! и рисует то, что вернуло ядро. Сетевая часть не нужна: школа работает
//! локально, а работы и задания переносятся текстовыми кодами и файлами.

use crate::catalog::{self, MapKind};
use crate::json::{arr, b, n, obj, opt, s, strs, Value};
use crate::model::*;
use crate::sha256::{b64_decode, b64_encode, sha256_hex};

const MAX_MARKS: usize = 600;
const MAX_POINTS: usize = 6000;
const MAX_LEGEND: usize = 16;
const MAX_LABEL: usize = 60;

#[derive(Debug)]
pub struct ApiError {
    pub code: &'static str,
    pub message: String,
}

impl ApiError {
    fn new(code: &'static str, message: impl Into<String>) -> ApiError {
        ApiError { code, message: message.into() }
    }

    fn to_json(&self) -> Value {
        obj(vec![
            ("ok", b(false)),
            ("error", s(self.code)),
            ("message", s(&self.message)),
        ])
    }
}

fn invalid(message: impl Into<String>) -> ApiError {
    ApiError::new("VALIDATION", message)
}

fn forbidden() -> ApiError {
    ApiError::new("FORBIDDEN", "Недостаточно прав для этого действия")
}

fn not_found(what: &str) -> ApiError {
    ApiError::new("NOT_FOUND", format!("{} не найдено", what))
}

fn unauth() -> ApiError {
    ApiError::new("UNAUTHORIZED", "Сначала войдите в аккаунт")
}

#[derive(Clone, Debug)]
struct Actor {
    id: String,
    role: Role,
    name: String,
    class_id: Option<String>,
}

pub struct App {
    pub state: State,
    pub session: Option<String>,
    changed: bool,
}

impl Default for App {
    fn default() -> Self {
        App::new()
    }
}

impl App {
    pub fn new() -> App {
        App { state: State { version: 1, ..Default::default() }, session: None, changed: false }
    }

    pub fn boot(saved: Option<&Value>, session_user: Option<&str>) -> App {
        let state = saved.and_then(|v| State::from_json(v).ok()).unwrap_or(State { version: 1, ..Default::default() });
        let mut app = App { state, session: None, changed: false };
        if let Some(user) = session_user {
            if app.state.user(user).is_some() {
                app.session = Some(user.to_string());
            }
        }
        app
    }

    pub fn state_json(&self) -> Value {
        self.state.to_json()
    }

    fn actor(&self) -> Option<Actor> {
        let id = self.session.as_ref()?;
        let user = self.state.user(id)?;
        Some(Actor { id: user.id.clone(), role: user.role, name: user.name.clone(), class_id: user.class_id.clone() })
    }

    fn require(&self, roles: &[Role]) -> Result<Actor, ApiError> {
        let actor = self.actor().ok_or_else(unauth)?;
        if roles.contains(&actor.role) {
            Ok(actor)
        } else {
            Err(forbidden())
        }
    }

    fn session_json(&self) -> Value {
        match self.actor() {
            Some(actor) => {
                let class_name = actor
                    .class_id
                    .as_ref()
                    .and_then(|cid| self.state.class(cid))
                    .map(|c| c.name.clone());
                obj(vec![
                    ("userId", s(&actor.id)),
                    ("role", s(actor.role.code())),
                    ("name", s(&actor.name)),
                    ("className", opt(class_name.map(|c| s(c)))),
                ])
            }
            None => Value::Null,
        }
    }

    pub fn dispatch(&mut self, req: &Value) -> Value {
        self.changed = false;
        let cmd = req.str_of("cmd").unwrap_or("").to_string();
        let result = self.handle(&cmd, req);
        match result {
            Ok(data) => {
                let mut pairs = vec![
                    ("ok", b(true)),
                    ("session", self.session_json()),
                    ("initialized", b(self.state.admin().is_some())),
                    ("school", s(&self.state.school)),
                    ("data", data),
                ];
                if self.changed {
                    pairs.push(("state", self.state_json()));
                }
                obj(pairs)
            }
            Err(error) => error.to_json(),
        }
    }

    fn handle(&mut self, cmd: &str, req: &Value) -> Result<Value, ApiError> {
        match cmd {
            "status" => Ok(self.status()),
            "setup_admin" => self.setup_admin(req),
            "login" => self.login(req),
            "resume" => self.resume(req),
            "logout" => self.logout(),
            "change_password" => self.change_password(req),
            "student_join" => self.student_join(req),
            "admin_overview" => self.admin_overview(),
            "admin_add_teacher" => self.add_user(req, Role::Teacher),
            "admin_add_student" => self.add_user(req, Role::Student),
            "admin_reset_password" => self.reset_password(req),
            "admin_delete_user" => self.delete_user(req),
            "admin_add_class" => self.add_class(req),
            "admin_delete_class" => self.delete_class(req),
            "admin_set_school" => self.set_school(req),
            "teacher_add_class" => self.add_class(req),
            "teacher_add_student" => self.add_user(req, Role::Student),
            "teacher_overview" => self.teacher_overview(req),
            "student_overview" => self.student_overview(req),
            "assignment_create" => self.assignment_create(req),
            "assignment_update" => self.assignment_update(req),
            "assignment_delete" => self.assignment_delete(req),
            "assignment_export" => self.assignment_export(req),
            "assignment_import" => self.assignment_import(req),
            "assignment_detail" => self.assignment_detail(req),
            "draft_save" => self.draft_save(req),
            "submission_submit" => self.submission_submit(req),
            "submission_export" => self.submission_export(req),
            "submission_import" => self.submission_import(req),
            "submission_grade" => self.submission_grade(req),
            "submission_detail" => self.submission_detail(req),
            "submission_delete" => self.submission_delete(req),
            "grades_export" => self.grades_export(req),
            "grades_import" => self.grades_import(req),
            "catalog" => self.catalog_command(req),
            "map_geometry" => self.map_geometry(req),
            _ => Err(ApiError::new("UNKNOWN_COMMAND", format!("Неизвестная команда: {}", cmd))),
        }
    }

    // --- Служебное -----------------------------------------------------------

    fn now(req: &Value) -> String {
        req.str_of("now").unwrap_or("1970-01-01T00:00:00.000Z").to_string()
    }

    fn status(&self) -> Value {
        obj(vec![
            ("initialized", b(self.state.admin().is_some())),
            ("school", s(&self.state.school)),
            ("users", n(self.state.users.len())),
            ("hasSession", b(self.session.is_some())),
            ("version", n(self.state.version)),
        ])
    }

    fn maps_payload(&self) -> Value {
        let build = |map: MapKind| {
            obj(vec![
                ("code", s(map.code())),
                ("title", s(map.title())),
                ("aspect", n(map.aspect() as f64)),
                ("rings", crate::maps::geometry_json(map)),
            ])
        };
        obj(vec![
            ("kz", build(MapKind::Kazakhstan)),
            ("world", build(MapKind::World)),
        ])
    }

    fn catalogs_payload(&self) -> Value {
        obj(vec![
            ("kz", catalog::catalog_json(MapKind::Kazakhstan)),
            ("world", catalog::catalog_json(MapKind::World)),
        ])
    }

    fn catalog_command(&self, req: &Value) -> Result<Value, ApiError> {
        let map = MapKind::from_code(req.str_of("map").unwrap_or("kz"))
            .ok_or_else(|| invalid("Неизвестный тип карты"))?;
        Ok(obj(vec![
            ("map", s(map.code())),
            ("groups", catalog::catalog_json(map)),
            ("maps", self.maps_payload()),
        ]))
    }

    fn map_geometry(&self, req: &Value) -> Result<Value, ApiError> {
        let map = MapKind::from_code(req.str_of("map").unwrap_or("kz"))
            .ok_or_else(|| invalid("Неизвестный тип карты"))?;
        Ok(obj(vec![
            ("map", s(map.code())),
            ("aspect", n(map.aspect() as f64)),
            ("rings", crate::maps::geometry_json(map)),
        ]))
    }

    // --- Аккаунты ------------------------------------------------------------

    fn setup_admin(&mut self, req: &Value) -> Result<Value, ApiError> {
        if self.state.admin().is_some() {
            return Err(ApiError::new("ALREADY_INITIALIZED", "Приложение уже настроено"));
        }
        let school = text(req.str_of("school").unwrap_or(""), "Название школы", 2, 80)?;
        let name = text(req.str_of("name").unwrap_or(""), "Имя", 2, 60)?;
        let login = normalize_login(req.str_of("login").unwrap_or(""))?;
        let password = check_password(req.str_of("password").unwrap_or(""))?;
        let salt = make_salt(&login, 1);
        let user = User {
            id: "u1".to_string(),
            role: Role::Admin,
            name,
            login,
            hash: hash_password(&salt, &password),
            salt,
            class_id: None,
            created_at: Self::now(req),
            password_changed: true,
        };
        let id = user.id.clone();
        self.state.users.push(user);
        self.state.seq = 1;
        self.state.school = school;
        self.state.version = 1;
        self.session = Some(id);
        self.changed = true;
        Ok(obj(vec![("status", self.status())]))
    }

    fn login(&mut self, req: &Value) -> Result<Value, ApiError> {
        let login = req.str_of("login").unwrap_or("").trim().to_lowercase();
        let password = req.str_of("password").unwrap_or("");
        if login.is_empty() || password.is_empty() {
            return Err(invalid("Введите логин и пароль"));
        }
        let user = match self.state.find_user_by_login(&login) {
            Some(user) => user,
            None => {
                // Удобство для учеников: можно войти по имени, если оно не повторяется.
                let needle = login.clone();
                let matches: Vec<&User> = self
                    .state
                    .users
                    .iter()
                    .filter(|u| u.name.to_lowercase() == needle)
                    .collect();
                if matches.len() != 1 {
                    return Err(ApiError::new("INVALID_CREDENTIALS", "Неверный логин или пароль"));
                }
                matches[0]
            }
        };
        if hash_password(&user.salt, password) != user.hash {
            return Err(ApiError::new("INVALID_CREDENTIALS", "Неверный логин или пароль"));
        }
        self.session = Some(user.id.clone());
        Ok(obj(vec![("status", self.status())]))
    }

    fn resume(&mut self, req: &Value) -> Result<Value, ApiError> {
        let user_id = req.str_of("userId").unwrap_or("");
        if self.state.user(user_id).is_none() {
            self.session = None;
            return Err(unauth());
        }
        self.session = Some(user_id.to_string());
        Ok(obj(vec![("status", self.status())]))
    }

    fn logout(&mut self) -> Result<Value, ApiError> {
        self.session = None;
        Ok(obj(vec![("status", self.status())]))
    }

    fn change_password(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Admin, Role::Teacher, Role::Student])?;
        let old = req.str_of("oldPassword").unwrap_or("");
        let new = check_password(req.str_of("newPassword").unwrap_or(""))?;
        let user = self.state.user(&actor.id).ok_or_else(unauth)?.clone();
        if hash_password(&user.salt, old) != user.hash {
            return Err(ApiError::new("INVALID_CREDENTIALS", "Старый пароль неверен"));
        }
        let salt = make_salt(&user.login, self.state.seq + 1);
        if let Some(target) = self.state.user_mut(&actor.id) {
            target.salt = salt.clone();
            target.hash = hash_password(&salt, &new);
            target.password_changed = true;
        }
        self.changed = true;
        Ok(obj(vec![("status", self.status())]))
    }

    /// Ученик ставит приложение сам: имя, пароль и класс — больше ничего не нужно.
    fn student_join(&mut self, req: &Value) -> Result<Value, ApiError> {
        if self.state.admin().is_none() && self.state.users.is_empty() {
            self.state.version = 1;
        }
        let name = text(req.str_of("name").unwrap_or(""), "Имя", 2, 60)?;
        let password = check_password(req.str_of("password").unwrap_or(""))?;
        let class_name = text(req.str_of("className").unwrap_or(""), "Класс", 1, 16)?;
        let grade = req.int_of("grade").unwrap_or_else(|| guess_grade(&class_name));
        if !(7..=11).contains(&grade) {
            return Err(invalid("Класс должен быть с 7 по 11"));
        }
        let class_id = match self.state.classes.iter().find(|c| c.name.eq_ignore_ascii_case(&class_name)) {
            Some(class) => class.id.clone(),
            None => {
                let id = self.state.next_id("c");
                self.state.classes.push(Class {
                    id: id.clone(),
                    name: class_name,
                    grade: grade as u8,
                    teacher_id: String::new(),
                    created_at: Self::now(req),
                });
                id
            }
        };
        let base_login = login_from_name(&name);
        let mut login = base_login.clone();
        let mut attempt = 1;
        while self.state.find_user_by_login(&login).is_some() {
            attempt += 1;
            login = format!("{}{}", base_login, attempt);
        }
        let id = self.state.next_id("u");
        let salt = make_salt(&login, self.state.seq);
        self.state.users.push(User {
            id: id.clone(),
            role: Role::Student,
            name,
            login: login.clone(),
            hash: hash_password(&salt, &password),
            salt,
            class_id: Some(class_id),
            created_at: Self::now(req),
            password_changed: true,
        });
        self.session = Some(id.clone());
        self.changed = true;
        Ok(obj(vec![("userId", s(&id)), ("login", s(&login))]))
    }

    fn add_user(&mut self, req: &Value, role: Role) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Admin, Role::Teacher])?;
        if role == Role::Teacher && actor.role != Role::Admin {
            return Err(forbidden());
        }
        let name = text(req.str_of("name").unwrap_or(""), "Имя", 2, 60)?;
        let login = normalize_login(req.str_of("login").unwrap_or(""))?;
        let password = check_password(req.str_of("password").unwrap_or(""))?;
        if self.state.find_user_by_login(&login).is_some() {
            return Err(ApiError::new("CONFLICT", format!("Логин {} уже занят", login)));
        }
        let class_id = req.str_of("classId").map(|c| c.to_string());
        if role == Role::Student {
            let cid = class_id.clone().ok_or_else(|| invalid("Выберите класс"))?;
            let class = self.state.class(&cid).ok_or_else(|| not_found("Класс"))?;
            if actor.role == Role::Teacher && class.teacher_id != actor.id {
                return Err(forbidden());
            }
        }
        let id = self.state.next_id("u");
        let salt = make_salt(&login, self.state.seq);
        let user = User {
            id: id.clone(),
            role,
            name,
            login,
            hash: hash_password(&salt, &password),
            salt,
            class_id: if role == Role::Student { class_id } else { None },
            created_at: Self::now(req),
            password_changed: false,
        };
        self.state.users.push(user);
        self.changed = true;
        Ok(obj(vec![("userId", s(&id))]))
    }

    fn reset_password(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Admin, Role::Teacher])?;
        let user_id = req.str_of("userId").ok_or_else(|| invalid("Не указан пользователь"))?;
        let target = self.state.user(user_id).ok_or_else(|| not_found("Пользователь"))?.clone();
        if actor.role == Role::Teacher {
            let allowed = target.role == Role::Student
                && target
                    .class_id
                    .as_ref()
                    .and_then(|cid| self.state.class(cid))
                    .map(|c| c.teacher_id == actor.id)
                    .unwrap_or(false);
            if !allowed {
                return Err(forbidden());
            }
        }
        let password = check_password(req.str_of("password").unwrap_or(""))?;
        let salt = make_salt(&target.login, self.state.seq + 1);
        if let Some(user) = self.state.user_mut(user_id) {
            user.salt = salt.clone();
            user.hash = hash_password(&salt, &password);
            user.password_changed = false;
        }
        self.changed = true;
        Ok(obj(vec![("ok", b(true))]))
    }

    fn delete_user(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Admin, Role::Teacher])?;
        let user_id = req.str_of("userId").ok_or_else(|| invalid("Не указан пользователь"))?;
        let target = self.state.user(user_id).ok_or_else(|| not_found("Пользователь"))?.clone();
        if target.role == Role::Admin {
            return Err(forbidden());
        }
        if actor.role == Role::Teacher {
            let allowed = target.role == Role::Student
                && target
                    .class_id
                    .as_ref()
                    .and_then(|cid| self.state.class(cid))
                    .map(|c| c.teacher_id == actor.id)
                    .unwrap_or(false);
            if !allowed {
                return Err(forbidden());
            }
        }
        self.state.users.retain(|u| u.id != user_id);
        self.state.submissions.retain(|s| s.student_id != user_id);
        if self.session.as_deref() == Some(user_id) {
            self.session = None;
        }
        self.changed = true;
        Ok(obj(vec![("ok", b(true))]))
    }

    fn add_class(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Admin, Role::Teacher])?;
        let name = text(req.str_of("name").unwrap_or(""), "Название класса", 1, 16)?;
        let grade = req.int_of("grade").unwrap_or(0);
        if !(7..=11).contains(&grade) {
            return Err(invalid("Класс должен быть с 7 по 11"));
        }
        let teacher_id = match actor.role {
            Role::Teacher => actor.id.clone(),
            _ => req.str_of("teacherId").unwrap_or(&actor.id).to_string(),
        };
        if self.state.user(&teacher_id).map(|u| u.role != Role::Teacher).unwrap_or(true) {
            return Err(not_found("Учитель"));
        }
        let duplicate = self
            .state
            .classes
            .iter()
            .any(|c| c.teacher_id == teacher_id && c.name.eq_ignore_ascii_case(&name));
        if duplicate {
            return Err(ApiError::new("CONFLICT", "Такой класс у учителя уже есть"));
        }
        let id = self.state.next_id("c");
        self.state.classes.push(Class {
            id: id.clone(),
            name,
            grade: grade as u8,
            teacher_id,
            created_at: Self::now(req),
        });
        self.changed = true;
        Ok(obj(vec![("classId", s(&id))]))
    }

    fn delete_class(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Admin, Role::Teacher])?;
        let class_id = req.str_of("classId").ok_or_else(|| invalid("Не указан класс"))?;
        let class = self.state.class(class_id).ok_or_else(|| not_found("Класс"))?.clone();
        if actor.role == Role::Teacher && class.teacher_id != actor.id {
            return Err(forbidden());
        }
        if !self.state.students_of_class(class_id).is_empty() {
            return Err(ApiError::new("CONFLICT", "В классе есть ученики — сначала переведите их"));
        }
        self.state.classes.retain(|c| c.id != class_id);
        self.changed = true;
        Ok(obj(vec![("ok", b(true))]))
    }

    fn set_school(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Admin])?;
        let school = text(req.str_of("school").unwrap_or(""), "Название школы", 2, 80)?;
        let _ = actor;
        self.state.school = school;
        self.changed = true;
        Ok(obj(vec![("ok", b(true))]))
    }

    // --- Обзоры --------------------------------------------------------------

    fn admin_overview(&mut self) -> Result<Value, ApiError> {
        let _actor = self.require(&[Role::Admin])?;
        let teachers: Vec<Value> = self
            .state
            .users
            .iter()
            .filter(|u| u.role == Role::Teacher)
            .map(|u| {
                let classes = self.state.classes_of_teacher(&u.id);
                let students: usize = classes.iter().map(|c| self.state.students_of_class(&c.id).len()).sum();
                obj(vec![
                    ("id", s(&u.id)),
                    ("name", s(&u.name)),
                    ("login", s(&u.login)),
                    ("classes", n(classes.len())),
                    ("students", n(students)),
                ])
            })
            .collect();
        let classes: Vec<Value> = self
            .state
            .classes
            .iter()
            .map(|c| {
                obj(vec![
                    ("id", s(&c.id)),
                    ("name", s(&c.name)),
                    ("grade", n(c.grade)),
                    ("teacherId", s(&c.teacher_id)),
                    ("teacherName", s(self.state.user(&c.teacher_id).map(|u| u.name.clone()).unwrap_or_default())),
                    ("students", n(self.state.students_of_class(&c.id).len())),
                ])
            })
            .collect();
        let students: Vec<Value> = self
            .state
            .users
            .iter()
            .filter(|u| u.role == Role::Student)
            .map(|u| {
                obj(vec![
                    ("id", s(&u.id)),
                    ("name", s(&u.name)),
                    ("login", s(&u.login)),
                    ("classId", opt(u.class_id.as_ref().map(|c| s(c)))),
                    (
                        "className",
                        opt(u.class_id
                            .as_ref()
                            .and_then(|cid| self.state.class(cid))
                            .map(|c| s(c.name.clone()))),
                    ),
                ])
            })
            .collect();
        Ok(obj(vec![
            ("school", s(&self.state.school)),
            ("teachers", arr(teachers)),
            ("classes", arr(classes)),
            ("students", arr(students)),
        ]))
    }

    fn teacher_overview(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher, Role::Admin])?;
        let teacher_id = if actor.role == Role::Admin {
            req.str_of("teacherId").unwrap_or(&actor.id).to_string()
        } else {
            actor.id.clone()
        };
        let classes = self.state.classes_of_teacher(&teacher_id);
        let mut class_values = Vec::new();
        for class in &classes {
            let students: Vec<Value> = self
                .state
                .students_of_class(&class.id)
                .iter()
                .map(|u| {
                    obj(vec![
                        ("id", s(&u.id)),
                        ("name", s(&u.name)),
                        ("login", s(&u.login)),
                        ("passwordChanged", b(u.password_changed)),
                    ])
                })
                .collect();
            class_values.push(obj(vec![
                ("id", s(&class.id)),
                ("name", s(&class.name)),
                ("grade", n(class.grade)),
                ("students", arr(students)),
            ]));
        }

        let mut assignment_values = Vec::new();
        let mut inbox = Vec::new();
        for assignment in self.state.assignments.iter().filter(|a| a.teacher_id == teacher_id) {
            let expected: usize = assignment
                .class_ids
                .iter()
                .map(|cid| self.state.students_of_class(cid).len())
                .sum();
            let subs: Vec<&Submission> = self
                .state
                .submissions
                .iter()
                .filter(|s| s.assignment_id == assignment.id && s.is_submitted())
                .collect();
            let graded = subs.iter().filter(|s| s.grade.is_some()).count();
            let class_names: Vec<String> = assignment
                .class_ids
                .iter()
                .filter_map(|cid| self.state.class(cid).map(|c| c.name.clone()))
                .collect();
            assignment_values.push(obj(vec![
                ("id", s(&assignment.id)),
                ("topic", s(&assignment.topic)),
                ("map", s(assignment.map.code())),
                ("publishAt", s(&assignment.publish_at)),
                ("dueAt", s(&assignment.due_at)),
                ("classNames", strs(&class_names)),
                ("submitted", n(subs.len())),
                ("expected", n(expected)),
                ("graded", n(graded)),
                ("objects", n(assignment.object_keys.len())),
            ]));
            for sub in subs {
                inbox.push(obj(vec![
                    ("submissionId", s(&sub.id)),
                    ("assignmentId", s(&assignment.id)),
                    ("topic", s(&assignment.topic)),
                    ("studentName", s(&sub.student_name)),
                    ("className", s(sub
                        .class_id
                        .as_ref()
                        .and_then(|cid| self.state.class(cid))
                        .map(|c| c.name.clone())
                        .or_else(|| sub.class_name.clone())
                        .unwrap_or_default())),
                    ("submittedAt", s(sub.submitted_at.clone().unwrap_or_default())),
                    ("grade", opt(sub.grade.map(|g| n(g)))),
                    ("marks", n(sub.marks.len())),
                    ("external", b(sub.student_id.starts_with("ext-"))),
                ]));
            }
        }
        inbox.sort_by(|a, b| {
            let ga = a.get("grade").map(|v| !v.is_null()).unwrap_or(false);
            let gb = b.get("grade").map(|v| !v.is_null()).unwrap_or(false);
            ga.cmp(&gb).then_with(|| {
                b.str_of("submittedAt").unwrap_or("").cmp(a.str_of("submittedAt").unwrap_or(""))
            })
        });
        Ok(obj(vec![
            ("classes", arr(class_values)),
            ("assignments", arr(assignment_values)),
            ("inbox", arr(inbox)),
        ]))
    }

    fn student_overview(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Student])?;
        let my_class = actor.class_id.clone();
        let mut items = Vec::new();
        for assignment in self.state.assignments.iter() {
            let visible = match &assignment.imported_by {
                Some(importer) => importer == &actor.id,
                None => match &my_class {
                    Some(cid) => assignment.class_ids.iter().any(|c| c == cid),
                    None => false,
                },
            };
            if !visible {
                continue;
            }
            let submission = self.state.submission_of(&assignment.id, &actor.id);
            let status = match submission {
                None => "new",
                Some(sub) if sub.is_submitted() => "submitted",
                Some(_) => "draft",
            };
            let graded = submission.and_then(|sub| sub.grade);
            items.push(obj(vec![
                ("id", s(&assignment.id)),
                ("topic", s(&assignment.topic)),
                ("map", s(assignment.map.code())),
                ("teacherName", s(&assignment.teacher_name)),
                ("instruction", s(&assignment.instruction)),
                ("publishAt", s(&assignment.publish_at)),
                ("dueAt", s(&assignment.due_at)),
                ("objectCount", n(assignment.object_keys.len())),
                ("objects", strs(&catalog::titles_of(assignment.map, &assignment.object_keys))),
                ("status", s(if graded.is_some() { "graded" } else { status })),
                ("grade", opt(graded.map(|g| n(g)))),
                ("comment", s(submission.map(|sub| sub.comment.clone()).unwrap_or_default())),
                ("external", b(assignment.external)),
            ]));
        }
        items.sort_by(|a, b| {
            let da = a.str_of("dueAt").unwrap_or("");
            let db = b.str_of("dueAt").unwrap_or("");
            db.cmp(da)
        });
        let class_value = my_class
            .as_ref()
            .and_then(|cid| self.state.class(cid))
            .map(|c| obj(vec![("id", s(&c.id)), ("name", s(&c.name)), ("grade", n(c.grade))]))
            .unwrap_or(Value::Null);
        let _ = req;
        Ok(obj(vec![("class", class_value), ("assignments", arr(items))]))
    }

    // --- Задания -------------------------------------------------------------

    fn assignment_fields(&self, req: &Value, actor: &Actor) -> Result<Assignment, ApiError> {
        let topic = text(req.str_of("topic").unwrap_or(""), "Тема", 3, 90)?;
        let map = MapKind::from_code(req.str_of("map").unwrap_or("kz"))
            .ok_or_else(|| invalid("Выберите тип карты"))?;
        let object_keys = req.str_list("objects");
        if object_keys.len() > 40 {
            return Err(invalid("Слишком много объектов: оставьте самое важное"));
        }
        if !catalog::key_list_is_valid(map, &object_keys) {
            return Err(invalid("Неизвестный объект в списке"));
        }
        let instruction = req.str_of("instruction").unwrap_or("").trim().to_string();
        if instruction.chars().count() > 400 {
            return Err(invalid("Пояснение слишком длинное"));
        }
        let publish_at = iso_or_now(req.str_of("publishAt"), req);
        let due_at = iso_or_now(req.str_of("dueAt"), req);
        if due_at < publish_at {
            return Err(invalid("Срок сдачи раньше даты выдачи"));
        }
        let class_ids = req.str_list("classIds");
        if class_ids.is_empty() {
            return Err(invalid("Выберите хотя бы один класс"));
        }
        for cid in &class_ids {
            let class = self.state.class(cid).ok_or_else(|| not_found("Класс"))?;
            if actor.role == Role::Teacher && class.teacher_id != actor.id {
                return Err(forbidden());
            }
        }
        Ok(Assignment {
            id: String::new(),
            teacher_id: actor.id.clone(),
            teacher_name: actor.name.clone(),
            topic,
            map,
            object_keys,
            instruction,
            class_ids,
            publish_at,
            due_at,
            created_at: Self::now(req),
            imported_by: None,
            external: false,
        })
    }

    fn assignment_create(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher])?;
        let mut assignment = self.assignment_fields(req, &actor)?;
        assignment.id = self.state.next_id("a");
        let id = assignment.id.clone();
        self.state.assignments.push(assignment);
        self.changed = true;
        Ok(obj(vec![("assignmentId", s(&id))]))
    }

    fn assignment_update(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher])?;
        let id = req.str_of("assignmentId").ok_or_else(|| invalid("Не указано задание"))?.to_string();
        let existing = self.state.assignment(&id).ok_or_else(|| not_found("Задание"))?.clone();
        if existing.teacher_id != actor.id {
            return Err(forbidden());
        }
        let mut updated = self.assignment_fields(req, &actor)?;
        updated.id = id;
        updated.created_at = existing.created_at;
        if let Some(slot) = self.state.assignments.iter_mut().find(|a| a.id == updated.id) {
            *slot = updated;
        }
        self.changed = true;
        Ok(obj(vec![("ok", b(true))]))
    }

    fn assignment_delete(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher])?;
        let id = req.str_of("assignmentId").ok_or_else(|| invalid("Не указано задание"))?;
        let existing = self.state.assignment(id).ok_or_else(|| not_found("Задание"))?.clone();
        if existing.teacher_id != actor.id {
            return Err(forbidden());
        }
        self.state.assignments.retain(|a| a.id != id);
        self.state.submissions.retain(|s| s.assignment_id != id);
        self.changed = true;
        Ok(obj(vec![("ok", b(true))]))
    }

    fn assignment_export(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher])?;
        let id = req.str_of("assignmentId").ok_or_else(|| invalid("Не указано задание"))?;
        let assignment = self.state.assignment(id).ok_or_else(|| not_found("Задание"))?;
        if assignment.teacher_id != actor.id {
            return Err(forbidden());
        }
        let payload = obj(vec![
            ("t", s("a")),
            ("v", n(1)),
            ("school", s(&self.state.school)),
            ("topic", s(&assignment.topic)),
            ("map", s(assignment.map.code())),
            ("objects", strs(&assignment.object_keys)),
            ("instruction", s(&assignment.instruction)),
            ("teacherName", s(&assignment.teacher_name)),
            ("publishAt", s(&assignment.publish_at)),
            ("dueAt", s(&assignment.due_at)),
        ]);
        let code = encode_packet("KNTA1", &payload);
        let file_name = format!(
            "Задание {}.kontur.txt",
            sanitize_file_part(&assignment.topic)
        );
        Ok(obj(vec![
            ("code", s(&code)),
            ("fileName", s(&file_name)),
            ("text", s(format!(
                "Задание по географии: {}\nКарта: {}\nСрок: {}\n\nКод задания (вставьте в приложении «Контур» → «Ввести код»):\n{}",
                assignment.topic,
                assignment.map.title(),
                assignment.due_at,
                code
            ))),
        ]))
    }

    fn assignment_import(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Student, Role::Teacher])?;
        let raw = req.str_of("code").unwrap_or("");
        let packet = decode_packet("KNTA1", raw)?;
        if packet.str_of("t") != Some("a") {
            return Err(invalid("Это не код задания"));
        }
        let map = MapKind::from_code(packet.str_of("map").unwrap_or(""))
            .ok_or_else(|| invalid("В коде задания неизвестная карта"))?;
        let topic = text(packet.str_of("topic").unwrap_or(""), "Тема", 3, 90)?;
        let object_keys = packet.str_list("objects");
        if !catalog::key_list_is_valid(map, &object_keys) {
            return Err(invalid("В коде задания неизвестные объекты"));
        }
        let existing = self.state.assignments.iter().find(|a| {
            a.external
                && a.imported_by.as_deref() == Some(&actor.id)
                && a.topic == topic
                && a.map == map
                && a.publish_at == packet.str_of("publishAt").unwrap_or("")
        });
        if let Some(found) = existing {
            return Ok(obj(vec![("assignmentId", s(&found.id)), ("duplicate", b(true))]));
        }
        let id = self.state.next_id("a");
        self.state.assignments.push(Assignment {
            id: id.clone(),
            teacher_id: String::new(),
            teacher_name: packet.str_of("teacherName").unwrap_or("Учитель").to_string(),
            topic,
            map,
            object_keys,
            instruction: packet.str_of("instruction").unwrap_or("").to_string(),
            class_ids: Vec::new(),
            publish_at: iso_or_now(packet.str_of("publishAt"), req),
            due_at: iso_or_now(packet.str_of("dueAt"), req),
            created_at: Self::now(req),
            imported_by: Some(actor.id.clone()),
            external: true,
        });
        self.changed = true;
        Ok(obj(vec![("assignmentId", s(&id)), ("duplicate", b(false)), ("map", s(map.code()))]))
    }

    fn assignment_detail(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher, Role::Student, Role::Admin])?;
        let id = req.str_of("assignmentId").ok_or_else(|| invalid("Не указано задание"))?;
        let assignment = self.state.assignment(id).ok_or_else(|| not_found("Задание"))?.clone();
        if actor.role == Role::Teacher && assignment.teacher_id != actor.id && assignment.imported_by.is_none() {
            return Err(forbidden());
        }
        let mut objects = Vec::new();
        for key in &assignment.object_keys {
            if let Some(object) = catalog::find(assignment.map, key) {
                let (x, y) = assignment.map.project(object.lon, object.lat);
                objects.push(obj(vec![
                    ("key", s(object.key)),
                    ("title", s(object.title)),
                    ("kind", s(object.kind)),
                    ("x", n(x as f64)),
                    ("y", n(y as f64)),
                ]));
            }
        }
        let submission = self.state.submission_of(&assignment.id, &actor.id);
        Ok(obj(vec![
            ("assignment", assignment.to_json()),
            ("objects", arr(objects)),
            ("mySubmission", submission.map(|s| s.to_json()).unwrap_or(Value::Null)),
        ]))
    }

    // --- Работы учеников -----------------------------------------------------

    fn draft_save(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Student])?;
        let assignment_id = req.str_of("assignmentId").ok_or_else(|| invalid("Не указано задание"))?.to_string();
        let assignment = self.state.assignment(&assignment_id).ok_or_else(|| not_found("Задание"))?.clone();
        let visible = match &assignment.imported_by {
            Some(importer) => importer == &actor.id,
            None => actor.class_id.as_ref().map(|cid| assignment.class_ids.contains(cid)).unwrap_or(false),
        };
        if !visible {
            return Err(forbidden());
        }
        let legend = parse_legend(req)?;
        let marks = parse_marks(req)?;
        let now = Self::now(req);
        let class_name = actor
            .class_id
            .as_ref()
            .and_then(|cid| self.state.class(cid))
            .map(|c| c.name.clone());
        let existing_id = self.state.submission_of(&assignment_id, &actor.id).map(|sub| sub.id.clone());
        let id = match existing_id {
            Some(existing_id) => {
                if let Some(existing) = self.state.submissions.iter_mut().find(|sub| sub.id == existing_id) {
                    existing.legend = legend;
                    existing.marks = marks;
                    existing.updated_at = now;
                }
                existing_id
            }
            None => {
                let new_id = self.state.next_id("s");
                self.state.submissions.push(Submission {
                    id: new_id.clone(),
                    assignment_id: assignment_id.clone(),
                    student_id: actor.id.clone(),
                    student_name: actor.name.clone(),
                    class_id: actor.class_id.clone(),
                    class_name,
                    map: assignment.map,
                    legend,
                    marks,
                    updated_at: now,
                    submitted_at: None,
                    grade: None,
                    comment: String::new(),
                    graded_at: None,
                });
                new_id
            }
        };
        self.changed = true;
        Ok(obj(vec![("submissionId", s(&id))]))
    }

    fn submission_submit(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Student])?;
        let assignment_id = req.str_of("assignmentId").ok_or_else(|| invalid("Не указано задание"))?.to_string();
        let assignment = self.state.assignment(&assignment_id).ok_or_else(|| not_found("Задание"))?.clone();
        let now = Self::now(req);

        // Если ученик ничего не сохранял, но прислал работу — сохраняем сразу.
        if self.state.submission_of(&assignment_id, &actor.id).is_none() {
            let legend = parse_legend(req)?;
            let marks = parse_marks(req)?;
            let class_name = actor
                .class_id
                .as_ref()
                .and_then(|cid| self.state.class(cid))
                .map(|c| c.name.clone());
            let new_id = self.state.next_id("s");
            self.state.submissions.push(Submission {
                id: new_id,
                assignment_id: assignment_id.clone(),
                student_id: actor.id.clone(),
                student_name: actor.name.clone(),
                class_id: actor.class_id.clone(),
                class_name,
                map: assignment.map,
                legend,
                marks,
                updated_at: now.clone(),
                submitted_at: None,
                grade: None,
                comment: String::new(),
                graded_at: None,
            });
        }
        let submission_id = self
            .state
            .submission_of(&assignment_id, &actor.id)
            .map(|sub| sub.id.clone())
            .ok_or_else(|| not_found("Работа"))?;
        let mut empty = false;
        if let Some(submission) = self.state.submissions.iter_mut().find(|sub| sub.id == submission_id) {
            if submission.marks.is_empty() {
                empty = true;
            } else {
                submission.submitted_at = Some(now.clone());
                submission.updated_at = now;
            }
        }
        if empty {
            return Err(invalid("На карте пока ничего нет"));
        }
        self.changed = true;
        Ok(obj(vec![("submitted", b(true))]))
    }

    fn submission_export(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Student])?;
        let assignment_id = req.str_of("assignmentId").ok_or_else(|| invalid("Не указано задание"))?;
        let assignment = self.state.assignment(assignment_id).ok_or_else(|| not_found("Задание"))?.clone();
        let submission = self
            .state
            .submission_of(assignment_id, &actor.id)
            .ok_or_else(|| not_found("Работа"))?
            .clone();
        if !submission.is_submitted() {
            return Err(invalid("Сначала сдайте работу"));
        }
        let class_name = submission
            .class_name
            .clone()
            .or_else(|| {
                submission
                    .class_id
                    .as_ref()
                    .and_then(|cid| self.state.class(cid))
                    .map(|c| c.name.clone())
            })
            .unwrap_or_default();
        let payload = obj(vec![
            ("t", s("s")),
            ("v", n(1)),
            ("school", s(&self.state.school)),
            ("assignment", obj(vec![
                ("topic", s(&assignment.topic)),
                ("map", s(assignment.map.code())),
                ("objects", strs(&assignment.object_keys)),
                ("instruction", s(&assignment.instruction)),
                ("teacherName", s(&assignment.teacher_name)),
                ("publishAt", s(&assignment.publish_at)),
                ("dueAt", s(&assignment.due_at)),
            ])),
            ("studentName", s(&actor.name)),
            ("className", s(&class_name)),
            ("legend", arr(submission.legend.iter().map(|l| l.to_json()).collect())),
            ("marks", arr(submission.marks.iter().map(|m| m.to_json()).collect())),
            ("submittedAt", s(submission.submitted_at.clone().unwrap_or_default())),
        ]);
        let code = encode_packet("KNTS1", &payload);
        let file_name = format!(
            "{} — {}.kontur.txt",
            sanitize_file_part(&actor.name),
            sanitize_file_part(&assignment.topic)
        );
        Ok(obj(vec![
            ("code", s(&code)),
            ("fileName", s(&file_name)),
            ("studentName", s(&actor.name)),
            ("topic", s(&assignment.topic)),
        ]))
    }

    fn submission_import(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher])?;
        let raw = req.str_of("code").unwrap_or("");
        let packet = decode_packet("KNTS1", raw)?;
        if packet.str_of("t") != Some("s") {
            return Err(invalid("Это не файл работы ученика"));
        }
        let brief = packet.get("assignment").ok_or_else(|| invalid("В файле нет данных задания"))?.clone();
        let map = MapKind::from_code(brief.str_of("map").unwrap_or(""))
            .ok_or_else(|| invalid("В файле неизвестная карта"))?;
        let topic = brief.str_of("topic").unwrap_or("Работа").to_string();
        let now = Self::now(req);

        // Ищем своё задание с такой же темой и картой, иначе создаём копию.
        let assignment_id = match self
            .state
            .assignments
            .iter()
            .find(|a| a.teacher_id == actor.id && a.topic == topic && a.map == map)
            .map(|a| a.id.clone())
        {
            Some(id) => id,
            None => {
                let id = self.state.next_id("a");
                self.state.assignments.push(Assignment {
                    id: id.clone(),
                    teacher_id: actor.id.clone(),
                    teacher_name: actor.name.clone(),
                    topic: topic.clone(),
                    map,
                    object_keys: brief.str_list("objects"),
                    instruction: brief.str_of("instruction").unwrap_or("").to_string(),
                    class_ids: Vec::new(),
                    publish_at: iso_or_now(brief.str_of("publishAt"), req),
                    due_at: iso_or_now(brief.str_of("dueAt"), req),
                    created_at: now.clone(),
                    imported_by: None,
                    external: false,
                });
                id
            }
        };

        let legend = parse_legend(&packet)?;
        let marks = parse_marks(&packet)?;
        if marks.is_empty() {
            return Err(invalid("В работе нет ни одной отметки"));
        }
        let student_name = packet.str_of("studentName").unwrap_or("Ученик").to_string();
        let class_name = packet.str_of("className").map(|c| c.to_string()).filter(|c| !c.is_empty());
        let student_key = format!("ext-{}", &sha256_hex(format!("{}|{}", student_name, topic).as_bytes())[..10]);

        let existing_id = self
            .state
            .submissions
            .iter()
            .find(|s| s.assignment_id == assignment_id && s.student_id == student_key)
            .map(|s| s.id.clone());
        let updated = match existing_id {
            Some(existing_id) => {
                if let Some(existing) = self.state.submissions.iter_mut().find(|s| s.id == existing_id) {
                    existing.legend = legend;
                    existing.marks = marks;
                    existing.submitted_at = Some(now.clone());
                    existing.updated_at = now.clone();
                    existing.class_name = class_name;
                    existing.grade = None;
                    existing.graded_at = None;
                }
                existing_id
            }
            None => {
                let id = self.state.next_id("s");
                self.state.submissions.push(Submission {
                    id: id.clone(),
                    assignment_id: assignment_id.clone(),
                    student_id: student_key,
                    student_name: student_name.clone(),
                    class_id: None,
                    class_name,
                    map,
                    legend,
                    marks,
                    updated_at: now.clone(),
                    submitted_at: Some(now),
                    grade: None,
                    comment: String::new(),
                    graded_at: None,
                });
                id
            }
        };
        self.changed = true;
        Ok(obj(vec![
            ("submissionId", s(&updated)),
            ("assignmentId", s(&assignment_id)),
            ("studentName", s(&student_name)),
        ]))
    }

    fn submission_grade(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher, Role::Admin])?;
        let submission_id = req.str_of("submissionId").ok_or_else(|| invalid("Не указана работа"))?.to_string();
        let grade = req.int_of("grade").ok_or_else(|| invalid("Поставьте оценку от 1 до 10"))?;
        if !(1..=10).contains(&grade) {
            return Err(invalid("Оценка должна быть от 1 до 10"));
        }
        let comment = req.str_of("comment").unwrap_or("").trim().to_string();
        if comment.chars().count() > 300 {
            return Err(invalid("Комментарий слишком длинный"));
        }
        let now = Self::now(req);
        let submission = self
            .state
            .submissions
            .iter()
            .find(|s| s.id == submission_id)
            .cloned()
            .ok_or_else(|| not_found("Работа"))?;
        if actor.role == Role::Teacher {
            let owns = self
                .state
                .assignment(&submission.assignment_id)
                .map(|a| a.teacher_id == actor.id)
                .unwrap_or(false);
            if !owns {
                return Err(forbidden());
            }
        }
        let target = self
            .state
            .submissions
            .iter_mut()
            .find(|s| s.id == submission_id)
            .ok_or_else(|| not_found("Работа"))?;
        let submission = target;
        submission.grade = Some(grade as u8);
        submission.comment = comment;
        submission.graded_at = Some(now);
        self.changed = true;
        Ok(obj(vec![("ok", b(true))]))
    }

    fn submission_detail(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher, Role::Student, Role::Admin])?;
        let id = req.str_of("submissionId").ok_or_else(|| invalid("Не указана работа"))?;
        let submission = self.state.submissions.iter().find(|s| s.id == id).ok_or_else(|| not_found("Работа"))?.clone();
        if actor.role == Role::Student && submission.student_id != actor.id {
            return Err(forbidden());
        }
        let assignment = self.state.assignment(&submission.assignment_id).cloned();
        if actor.role == Role::Teacher {
            let owns = assignment.as_ref().map(|a| a.teacher_id == actor.id).unwrap_or(false);
            if !owns {
                return Err(forbidden());
            }
        }
        Ok(obj(vec![
            ("submission", submission.to_json()),
            ("assignment", opt(assignment.as_ref().map(|a| a.to_json()))),
            ("objects", arr(assignment
                .map(|a| {
                    catalog::titles_of(a.map, &a.object_keys)
                        .into_iter()
                        .map(|t| s(t))
                        .collect::<Vec<Value>>()
                })
                .unwrap_or_default())),
        ]))
    }

    fn grades_export(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher])?;
        let assignment_id = req.str_of("assignmentId").ok_or_else(|| invalid("Не указано задание"))?;
        let assignment = self.state.assignment(assignment_id).ok_or_else(|| not_found("Задание"))?.clone();
        if assignment.teacher_id != actor.id {
            return Err(forbidden());
        }
        let mut rows = Vec::new();
        for submission in self
            .state
            .submissions
            .iter()
            .filter(|s| s.assignment_id == assignment_id && s.is_submitted() && s.grade.is_some())
        {
            rows.push(obj(vec![
                ("student", s(&submission.student_name)),
                ("grade", n(submission.grade.unwrap_or(0))),
                ("comment", s(&submission.comment)),
            ]));
        }
        if rows.is_empty() {
            return Err(invalid("Пока нет оценённых работ"));
        }
        let payload = obj(vec![
            ("t", s("r")),
            ("v", n(1)),
            ("topic", s(&assignment.topic)),
            ("map", s(assignment.map.code())),
            ("teacherName", s(&assignment.teacher_name)),
            ("rows", arr(rows)),
        ]);
        let code = encode_packet("KNTR1", &payload);
        Ok(obj(vec![("code", s(&code)), ("count", n(payload.arr_of("rows").len()))]))
    }

    fn grades_import(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Student])?;
        let raw = req.str_of("code").unwrap_or("");
        let packet = decode_packet("KNTR1", raw)?;
        if packet.str_of("t") != Some("r") {
            return Err(invalid("Это не код с оценками"));
        }
        let topic = packet.str_of("topic").unwrap_or("").to_string();
        let map = MapKind::from_code(packet.str_of("map").unwrap_or(""));
        let mut applied = 0;
        let mut grade_value: Option<u8> = None;
        let mut comment_value = String::new();
        for row in packet.arr_of("rows") {
            if row.str_of("student") != Some(actor.name.as_str()) {
                continue;
            }
            let grade = row.int_of("grade").unwrap_or(0);
            if !(1..=10).contains(&grade) {
                continue;
            }
            grade_value = Some(grade as u8);
            comment_value = row.str_of("comment").unwrap_or("").to_string();
        }
        let grade = match grade_value {
            Some(grade) => grade,
            None => return Err(invalid("В этом коде нет вашей оценки")),
        };
        let target = self
            .state
            .submissions
            .iter()
            .find(|s| {
                s.student_id == actor.id
                    && self
                        .state
                        .assignment(&s.assignment_id)
                        .map(|a| a.topic == topic && map.map(|m| m == a.map).unwrap_or(true))
                        .unwrap_or(false)
            })
            .map(|s| s.id.clone())
            .ok_or_else(|| not_found("Ваша работа по этой теме"))?;
        if let Some(submission) = self.state.submissions.iter_mut().find(|s| s.id == target) {
            submission.grade = Some(grade);
            submission.comment = comment_value;
            submission.graded_at = Some(Self::now(req));
            applied += 1;
        }
        self.changed = true;
        Ok(obj(vec![("applied", n(applied)), ("grade", n(grade))]))
    }

    fn submission_delete(&mut self, req: &Value) -> Result<Value, ApiError> {
        let actor = self.require(&[Role::Teacher])?;
        let id = req.str_of("submissionId").ok_or_else(|| invalid("Не указана работа"))?;
        let submission = self.state.submissions.iter().find(|s| s.id == id).ok_or_else(|| not_found("Работа"))?.clone();
        let assignment = self.state.assignment(&submission.assignment_id).ok_or_else(|| not_found("Задание"))?;
        if assignment.teacher_id != actor.id {
            return Err(forbidden());
        }
        self.state.submissions.retain(|s| s.id != id);
        self.changed = true;
        Ok(obj(vec![("ok", b(true))]))
    }
}

// --- Вспомогательные функции ------------------------------------------------

fn text(value: &str, field: &str, min: usize, max: usize) -> Result<String, ApiError> {
    let trimmed = value.trim();
    let len = trimmed.chars().count();
    if len < min {
        return Err(invalid(format!("{}: минимум {} символа", field, min)));
    }
    if len > max {
        return Err(invalid(format!("{}: максимум {} символов", field, max)));
    }
    Ok(trimmed.to_string())
}

fn normalize_login(value: &str) -> Result<String, ApiError> {
    let login = value.trim().to_lowercase();
    let valid = (3..=24).contains(&login.chars().count())
        && login.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
        && login.chars().next().map(|c| c.is_ascii_alphanumeric()).unwrap_or(false);
    if !valid {
        return Err(invalid("Логин: 3–24 символа, латиница, цифры, точка, дефис или подчёркивание"));
    }
    Ok(login)
}

fn check_password(value: &str) -> Result<String, ApiError> {
    if value.chars().count() < 4 {
        return Err(invalid("Пароль: минимум 4 символа"));
    }
    if value.chars().count() > 64 {
        return Err(invalid("Пароль: максимум 64 символа"));
    }
    Ok(value.to_string())
}

fn hash_password(salt: &str, password: &str) -> String {
    sha256_hex(format!("{}:{}", salt, password).as_bytes())
}

fn make_salt(login: &str, seq: u64) -> String {
    let seed = format!("kontur|{}|{}|{}", login, seq, "salt");
    sha256_hex(seed.as_bytes())[..16].to_string()
}

fn guess_grade(class_name: &str) -> i64 {
    let digits: String = class_name.chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse::<i64>().unwrap_or(7)
}

/// Кириллица → латиница для логинов.
fn translit(ch: char) -> Option<&'static str> {
    Some(match ch {
        'а' => "a", 'б' => "b", 'в' => "v", 'г' => "g", 'д' => "d", 'е' | 'ё' => "e",
        'ж' => "zh", 'з' => "z", 'и' | 'й' => "i", 'к' => "k", 'л' => "l", 'м' => "m",
        'н' => "n", 'о' => "o", 'п' => "p", 'р' => "r", 'с' => "s", 'т' => "t",
        'у' => "u", 'ф' => "f", 'х' => "h", 'ц' => "c", 'ч' => "ch", 'ш' => "sh",
        'щ' => "sch", 'ъ' | 'ь' => "", 'ы' => "y", 'э' => "e", 'ю' => "yu", 'я' => "ya",
        'ә' => "a", 'ғ' => "g", 'қ' => "k", 'ң' => "n", 'ө' => "o", 'ұ' => "u", 'ү' => "u", 'һ' => "h", 'і' => "i",
        _ => return None,
    })
}

/// Логин из имени: транслитерация, латиница и цифры.
fn login_from_name(name: &str) -> String {
    let mut latin = String::new();
    for ch in name.chars() {
        let lower = ch.to_lowercase().next().unwrap_or(ch);
        if let Some(mapped) = translit(lower) {
            latin.push_str(mapped);
        } else if lower.is_ascii_alphanumeric() {
            latin.push(lower);
        } else if ch == ' ' || ch == '-' || ch == '_' {
            latin.push('.');
        }
        if latin.len() >= 14 {
            break;
        }
    }
    let cleaned: String = latin.trim_matches('.').to_string();
    if cleaned.chars().filter(|c| c.is_ascii_alphabetic()).count() >= 3 {
        cleaned
    } else {
        "uchenik".to_string()
    }
}

fn iso_or_now(value: Option<&str>, req: &Value) -> String {
    match value {
        Some(v) if looks_like_iso(v) => v.to_string(),
        _ => req.str_of("now").unwrap_or("1970-01-01T00:00:00.000Z").to_string(),
    }
}

fn looks_like_iso(value: &str) -> bool {
    value.len() >= 10 && value.as_bytes().get(4) == Some(&b'-') && value.as_bytes().get(7) == Some(&b'-')
}

fn parse_legend(value: &Value) -> Result<Vec<LegendItem>, ApiError> {
    let raw = value.arr_of("legend");
    if raw.len() > MAX_LEGEND {
        return Err(invalid(format!("В легенде максимум {} обозначений", MAX_LEGEND)));
    }
    let mut legend = Vec::new();
    for item in raw {
        let name = item.str_of("name").unwrap_or("").trim().to_string();
        if name.is_empty() || name.chars().count() > 30 {
            return Err(invalid("Название обозначения: 1–30 символов"));
        }
        let color = item.str_of("color").unwrap_or("#1f2933").to_string();
        if !is_color(&color) {
            return Err(invalid("Неверный цвет обозначения"));
        }
        let shape = item.str_of("shape").unwrap_or("dot").to_string();
        if !matches!(shape.as_str(), "dot" | "triangle" | "square" | "cross" | "star" | "line" | "hatch") {
            return Err(invalid("Неверная форма обозначения"));
        }
        legend.push(LegendItem {
            id: item.str_of("id").unwrap_or("").to_string(),
            name,
            color,
            shape,
        });
    }
    Ok(legend)
}

fn is_color(value: &str) -> bool {
    value.len() == 7 && value.starts_with('#') && value[1..].chars().all(|c| c.is_ascii_hexdigit())
}

fn parse_marks(value: &Value) -> Result<Vec<Mark>, ApiError> {
    let raw = value.arr_of("marks");
    if raw.len() > MAX_MARKS {
        return Err(invalid("Слишком много отметок на карте"));
    }
    let mut marks = Vec::new();
    let mut total_points = 0usize;
    for item in raw {
        let mark = Mark::from_json(&item).ok_or_else(|| invalid("Повреждённая отметка на карте"))?;
        if mark.label.chars().count() > MAX_LABEL {
            return Err(invalid("Слишком длинная подпись"));
        }
        total_points += mark.points.len();
        if total_points > MAX_POINTS {
            return Err(invalid("Слишком сложный рисунок"));
        }
        marks.push(mark);
    }
    Ok(marks)
}

fn encode_packet(prefix: &str, payload: &Value) -> String {
    let text = payload.to_json();
    let checksum = &sha256_hex(text.as_bytes())[..8];
    format!("{}.{}.{}", prefix, b64_encode(text.as_bytes()), checksum)
}

fn decode_packet(prefix: &str, raw: &str) -> Result<Value, ApiError> {
    let cleaned: String = raw
        .lines()
        .map(|line| line.trim())
        .collect::<Vec<_>>()
        .join("");
    let body = cleaned
        .rsplit(prefix)
        .next()
        .map(|rest| rest.trim_start_matches('.'))
        .unwrap_or("");
    let mut parts = body.split('.');
    let encoded = parts.next().unwrap_or("");
    let checksum = parts.next().unwrap_or("");
    if encoded.is_empty() || checksum.is_empty() {
        return Err(invalid("Код повреждён: не хватает данных"));
    }
    let bytes = b64_decode(encoded).map_err(|_| invalid("Код повреждён: неверная кодировка"))?;
    let text = String::from_utf8(bytes).map_err(|_| invalid("Код повреждён: неверный текст"))?;
    if &sha256_hex(text.as_bytes())[..8] != checksum {
        return Err(invalid("Код повреждён: не совпала контрольная сумма"));
    }
    Value::parse(&text).map_err(|_| invalid("Код повреждён: неверный формат"))
}

fn sanitize_file_part(value: &str) -> String {
    let mut out = String::new();
    for ch in value.chars() {
        if ch.is_alphanumeric() || ch == ' ' || ch == '-' || ch == '_' {
            out.push(ch);
        }
    }
    let trimmed = out.trim().to_string();
    if trimmed.is_empty() {
        "Работа".to_string()
    } else if trimmed.chars().count() > 40 {
        trimmed.chars().take(40).collect()
    } else {
        trimmed
    }
}

#[cfg(test)]
mod tests;
