//! Модель данных приложения: люди, классы, задания, работы, оценки.

use crate::catalog::MapKind;
use crate::json::{arr, b, n, obj, opt, s, strs, Value};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Role {
    Admin,
    Teacher,
    Student,
}

impl Role {
    pub fn code(self) -> &'static str {
        match self {
            Role::Admin => "admin",
            Role::Teacher => "teacher",
            Role::Student => "student",
        }
    }

    pub fn from_code(code: &str) -> Option<Role> {
        match code {
            "admin" => Some(Role::Admin),
            "teacher" => Some(Role::Teacher),
            "student" => Some(Role::Student),
            _ => None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct User {
    pub id: String,
    pub role: Role,
    pub name: String,
    pub login: String,
    pub salt: String,
    pub hash: String,
    pub class_id: Option<String>,
    pub created_at: String,
    pub password_changed: bool,
}

impl User {
    pub fn to_json(&self) -> Value {
        obj(vec![
            ("id", s(&self.id)),
            ("role", s(self.role.code())),
            ("name", s(&self.name)),
            ("login", s(&self.login)),
            ("salt", s(&self.salt)),
            ("hash", s(&self.hash)),
            ("classId", opt(self.class_id.as_ref().map(|c| s(c)))),
            ("createdAt", s(&self.created_at)),
            ("passwordChanged", b(self.password_changed)),
        ])
    }

    /// Версия без секретов — для передачи в интерфейс и в списки.
    pub fn public_json(&self) -> Value {
        obj(vec![
            ("id", s(&self.id)),
            ("role", s(self.role.code())),
            ("name", s(&self.name)),
            ("login", s(&self.login)),
            ("classId", opt(self.class_id.as_ref().map(|c| s(c)))),
            ("createdAt", s(&self.created_at)),
        ])
    }

    pub fn from_json(value: &Value) -> Option<User> {
        Some(User {
            id: value.str_of("id")?.to_string(),
            role: Role::from_code(value.str_of("role")?)?,
            name: value.str_of("name")?.to_string(),
            login: value.str_of("login")?.to_string(),
            salt: value.str_of("salt")?.to_string(),
            hash: value.str_of("hash")?.to_string(),
            class_id: value.str_of("classId").map(|c| c.to_string()),
            created_at: value.str_of("createdAt").unwrap_or("").to_string(),
            password_changed: value.bool_of("passwordChanged").unwrap_or(true),
        })
    }
}

#[derive(Clone, Debug)]
pub struct Class {
    pub id: String,
    pub name: String,
    pub grade: u8,
    pub teacher_id: String,
    pub created_at: String,
}

impl Class {
    pub fn to_json(&self) -> Value {
        obj(vec![
            ("id", s(&self.id)),
            ("name", s(&self.name)),
            ("grade", n(self.grade)),
            ("teacherId", s(&self.teacher_id)),
            ("createdAt", s(&self.created_at)),
        ])
    }

    pub fn from_json(value: &Value) -> Option<Class> {
        Some(Class {
            id: value.str_of("id")?.to_string(),
            name: value.str_of("name")?.to_string(),
            grade: value.int_of("grade")? as u8,
            teacher_id: value.str_of("teacherId").unwrap_or("").to_string(),
            created_at: value.str_of("createdAt").unwrap_or("").to_string(),
        })
    }
}

#[derive(Clone, Debug)]
pub struct Assignment {
    pub id: String,
    pub teacher_id: String,
    pub teacher_name: String,
    pub topic: String,
    pub map: MapKind,
    pub instruction: String,
    pub class_ids: Vec<String>,
    pub publish_at: String,
    pub due_at: String,
    pub created_at: String,
    /// Задание пришло кодом от другого учителя: видно только тому, кто ввёл код.
    pub imported_by: Option<String>,
    pub external: bool,
}

impl Assignment {
    pub fn to_json(&self) -> Value {
        obj(vec![
            ("id", s(&self.id)),
            ("teacherId", s(&self.teacher_id)),
            ("teacherName", s(&self.teacher_name)),
            ("topic", s(&self.topic)),
            ("map", s(self.map.code())),
            ("instruction", s(&self.instruction)),
            ("classIds", strs(&self.class_ids)),
            ("publishAt", s(&self.publish_at)),
            ("dueAt", s(&self.due_at)),
            ("createdAt", s(&self.created_at)),
            ("importedBy", opt(self.imported_by.as_ref().map(|v| s(v)))),
            ("external", b(self.external)),
        ])
    }

    pub fn from_json(value: &Value) -> Option<Assignment> {
        Some(Assignment {
            id: value.str_of("id")?.to_string(),
            teacher_id: value.str_of("teacherId").unwrap_or("").to_string(),
            teacher_name: value.str_of("teacherName").unwrap_or("").to_string(),
            topic: value.str_of("topic")?.to_string(),
            map: MapKind::from_code(value.str_of("map")?)?,
            instruction: value.str_of("instruction").unwrap_or("").to_string(),
            class_ids: value.str_list("classIds"),
            publish_at: value.str_of("publishAt").unwrap_or("").to_string(),
            due_at: value.str_of("dueAt").unwrap_or("").to_string(),
            created_at: value.str_of("createdAt").unwrap_or("").to_string(),
            imported_by: value.str_of("importedBy").map(|v| v.to_string()),
            external: value.bool_of("external").unwrap_or(false),
        })
    }
}

/// Строка легенды: один использованный знак и подписи, которые им сделаны.
#[derive(Clone, Debug)]
pub struct LegendItem {
    pub symbol: String,
    pub title: String,
    pub kind: String,
    pub shape: String,
    pub letter: String,
    pub dash: String,
    pub color: String,
    /// Толщина линии: 1 — тонкая, 2 — обычная, 3 — толстая.
    pub weight: u8,
    pub labels: Vec<String>,
    pub count: usize,
}

impl LegendItem {
    pub fn to_json(&self) -> Value {
        obj(vec![
            ("symbol", s(&self.symbol)),
            ("title", s(&self.title)),
            ("kind", s(&self.kind)),
            ("shape", s(&self.shape)),
            ("letter", s(&self.letter)),
            ("dash", s(&self.dash)),
            ("color", s(&self.color)),
            ("weight", n(self.weight as f64)),
            ("labels", strs(&self.labels)),
            ("count", n(self.count)),
        ])
    }

    pub fn from_json(value: &Value) -> Option<LegendItem> {
        Some(LegendItem {
            symbol: value.str_of("symbol")?.to_string(),
            title: value.str_of("title").unwrap_or_default().to_string(),
            kind: value.str_of("kind").unwrap_or("point").to_string(),
            shape: value.str_of("shape").unwrap_or("circle").to_string(),
            letter: value.str_of("letter").unwrap_or_default().to_string(),
            dash: value.str_of("dash").unwrap_or("solid").to_string(),
            color: value.str_of("color").unwrap_or("#1f2933").to_string(),
            weight: value.int_of("weight").unwrap_or(2).clamp(1, 3) as u8,
            labels: value.str_list("labels"),
            count: value.int_of("count").unwrap_or(0) as usize,
        })
    }
}

/// Собирает легенду из меток: порядок — как знаки появились на карте.
pub fn legend_from_marks(marks: &[Mark]) -> Vec<LegendItem> {
    let mut items: Vec<LegendItem> = Vec::new();
    for mark in marks {
        let position = items.iter().position(|item| {
            item.symbol == mark.symbol
                && item.color == mark.color
                && item.shape == mark.shape
                && item.dash == mark.dash
                && item.weight == mark.weight
        });
        match position {
            Some(index) => {
                let item = &mut items[index];
                item.count += 1;
                let label = mark.label.trim().to_string();
                if !label.is_empty() && !item.labels.contains(&label) && item.labels.len() < 20 {
                    item.labels.push(label);
                }
            }
            None => {
                let label = mark.label.trim().to_string();
                items.push(LegendItem {
                    symbol: mark.symbol.clone(),
                    title: mark.title.clone(),
                    kind: mark.kind.clone(),
                    shape: mark.shape.clone(),
                    letter: mark.letter.clone(),
                    dash: mark.dash.clone(),
                    color: mark.color.clone(),
                    weight: mark.weight,
                    labels: if label.is_empty() { Vec::new() } else { vec![label] },
                    count: 1,
                });
            }
        }
    }
    items
}

/// Одна метка на карте: знак, цвет, геометрия и подпись.
#[derive(Clone, Debug)]
pub struct Mark {
    pub id: String,
    /// point | line | area
    pub kind: String,
    pub symbol: String,
    pub title: String,
    pub shape: String,
    pub letter: String,
    pub dash: String,
    pub color: String,
    /// Толщина линии: 1 — тонкая, 2 — обычная, 3 — толстая.
    pub weight: u8,
    pub points: Vec<(f32, f32)>,
    pub label: String,
    pub created_at: String,
}

impl Mark {
    pub fn to_json(&self) -> Value {
        let points: Vec<Value> = self
            .points
            .iter()
            .map(|(x, y)| arr(vec![n(*x as f64), n(*y as f64)]))
            .collect();
        obj(vec![
            ("id", s(&self.id)),
            ("kind", s(&self.kind)),
            ("symbol", s(&self.symbol)),
            ("title", s(&self.title)),
            ("shape", s(&self.shape)),
            ("letter", s(&self.letter)),
            ("dash", s(&self.dash)),
            ("color", s(&self.color)),
            ("weight", n(self.weight as f64)),
            ("points", arr(points)),
            ("label", s(&self.label)),
            ("createdAt", s(&self.created_at)),
        ])
    }

    pub fn from_json(value: &Value) -> Option<Mark> {
        let kind = value.str_of("kind").unwrap_or("point").to_string();
        if !crate::symbols::is_kind(&kind) {
            return None;
        }
        let symbol = value.str_of("symbol").unwrap_or("custom").to_string();
        let base = crate::symbols::find(&symbol);
        let shape = value
            .str_of("shape")
            .map(|v| v.to_string())
            .or_else(|| base.map(|b| b.shape.to_string()))
            .unwrap_or_else(|| "circle".to_string());
        if !crate::symbols::is_shape(&shape) {
            return None;
        }
        let dash = value
            .str_of("dash")
            .map(|v| v.to_string())
            .or_else(|| base.map(|b| b.dash.to_string()))
            .unwrap_or_else(|| "solid".to_string());
        if !crate::symbols::is_dash(&dash) {
            return None;
        }
        let color = value
            .str_of("color")
            .map(|v| v.to_string())
            .or_else(|| base.map(|b| b.color.to_string()))
            .unwrap_or_else(|| "#1f2933".to_string());
        if !crate::store::is_color(&color) {
            return None;
        }
        let title = value
            .str_of("title")
            .map(|v| v.to_string())
            .or_else(|| base.map(|b| b.title.to_string()))
            .unwrap_or_else(|| "Свой знак".to_string());
        let weight = value.int_of("weight").unwrap_or(2).clamp(1, 3) as u8;
        if title.chars().count() > 30 {
            return None;
        }
        let letter = value
            .str_of("letter")
            .map(|v| v.to_string())
            .or_else(|| base.map(|b| b.letter.to_string()))
            .unwrap_or_default();
        if letter.chars().count() > 2 {
            return None;
        }
        if symbol != "custom" && base.is_none() {
            return None;
        }
        let mut points = Vec::new();
        for pair in value.arr_of("points") {
            let coords = pair.as_arr()?;
            if coords.len() != 2 {
                return None;
            }
            let x = coords[0].as_f64()? as f32;
            let y = coords[1].as_f64()? as f32;
            if !(0.0..=1.0).contains(&x) || !(0.0..=1.0).contains(&y) {
                return None;
            }
            points.push((x, y));
        }
        if points.is_empty() {
            return None;
        }
        if kind != "point" && points.len() < 2 {
            return None;
        }
        Some(Mark {
            id: value.str_of("id")?.to_string(),
            kind,
            symbol,
            title,
            shape,
            letter,
            dash,
            color,
            weight,
            points,
            label: value.str_of("label").unwrap_or("").to_string(),
            created_at: value.str_of("createdAt").unwrap_or("").to_string(),
        })
    }
}

#[derive(Clone, Debug)]
pub struct Submission {
    pub id: String,
    pub assignment_id: String,
    pub student_id: String,
    pub student_name: String,
    pub class_id: Option<String>,
    pub class_name: Option<String>,
    pub map: MapKind,
    pub marks: Vec<Mark>,
    pub updated_at: String,
    pub submitted_at: Option<String>,
    pub grade: Option<u8>,
    pub comment: String,
    pub graded_at: Option<String>,
}

impl Submission {
    pub fn to_json(&self) -> Value {
        obj(vec![
            ("id", s(&self.id)),
            ("assignmentId", s(&self.assignment_id)),
            ("studentId", s(&self.student_id)),
            ("studentName", s(&self.student_name)),
            ("classId", opt(self.class_id.as_ref().map(|v| s(v)))),
            ("className", opt(self.class_name.as_ref().map(|v| s(v)))),
            ("map", s(self.map.code())),
            ("legend", arr(legend_from_marks(&self.marks).iter().map(|l| l.to_json()).collect())),
            ("marks", arr(self.marks.iter().map(|m| m.to_json()).collect())),
            ("updatedAt", s(&self.updated_at)),
            ("submittedAt", opt(self.submitted_at.as_ref().map(|v| s(v)))),
            ("grade", opt(self.grade.map(|g| n(g)))),
            ("comment", s(&self.comment)),
            ("gradedAt", opt(self.graded_at.as_ref().map(|v| s(v)))),
        ])
    }

    pub fn from_json(value: &Value) -> Option<Submission> {
        let mut marks = Vec::new();
        for item in value.arr_of("marks") {
            marks.push(Mark::from_json(&item)?);
        }
        Some(Submission {
            id: value.str_of("id")?.to_string(),
            assignment_id: value.str_of("assignmentId")?.to_string(),
            student_id: value.str_of("studentId")?.to_string(),
            student_name: value.str_of("studentName").unwrap_or("").to_string(),
            class_id: value.str_of("classId").map(|v| v.to_string()),
            class_name: value.str_of("className").map(|v| v.to_string()),
            map: MapKind::from_code(value.str_of("map")?)?,
            marks,
            updated_at: value.str_of("updatedAt").unwrap_or("").to_string(),
            submitted_at: value.str_of("submittedAt").map(|v| v.to_string()),
            grade: value.int_of("grade").map(|g| g.clamp(1, 10) as u8),
            comment: value.str_of("comment").unwrap_or("").to_string(),
            graded_at: value.str_of("gradedAt").map(|v| v.to_string()),
        })
    }

    pub fn is_submitted(&self) -> bool {
        self.submitted_at.is_some()
    }
}

#[derive(Clone, Debug, Default)]
pub struct State {
    pub version: u32,
    pub school: String,
    pub seq: u64,
    pub users: Vec<User>,
    pub classes: Vec<Class>,
    pub assignments: Vec<Assignment>,
    pub submissions: Vec<Submission>,
}

impl State {
    pub fn to_json(&self) -> Value {
        obj(vec![
            ("version", n(self.version)),
            ("school", s(&self.school)),
            ("seq", n(self.seq)),
            ("users", arr(self.users.iter().map(|u| u.to_json()).collect())),
            ("classes", arr(self.classes.iter().map(|c| c.to_json()).collect())),
            ("assignments", arr(self.assignments.iter().map(|a| a.to_json()).collect())),
            ("submissions", arr(self.submissions.iter().map(|s| s.to_json()).collect())),
        ])
    }

    pub fn from_json(value: &Value) -> Result<State, String> {
        let mut state = State {
            version: value.int_of("version").unwrap_or(0) as u32,
            school: value.str_of("school").unwrap_or("").to_string(),
            seq: value.int_of("seq").unwrap_or(0) as u64,
            ..Default::default()
        };
        for item in value.arr_of("users") {
            state.users.push(User::from_json(&item).ok_or("повреждён список пользователей")?);
        }
        for item in value.arr_of("classes") {
            state.classes.push(Class::from_json(&item).ok_or("повреждён список классов")?);
        }
        for item in value.arr_of("assignments") {
            state.assignments.push(Assignment::from_json(&item).ok_or("повреждён список заданий")?);
        }
        for item in value.arr_of("submissions") {
            state.submissions.push(Submission::from_json(&item).ok_or("повреждён список работ")?);
        }
        Ok(state)
    }

    pub fn next_id(&mut self, prefix: &str) -> String {
        self.seq += 1;
        format!("{}{}", prefix, self.seq)
    }

    pub fn user(&self, id: &str) -> Option<&User> {
        self.users.iter().find(|u| u.id == id)
    }

    pub fn user_mut(&mut self, id: &str) -> Option<&mut User> {
        self.users.iter_mut().find(|u| u.id == id)
    }

    pub fn class(&self, id: &str) -> Option<&Class> {
        self.classes.iter().find(|c| c.id == id)
    }

    pub fn assignment(&self, id: &str) -> Option<&Assignment> {
        self.assignments.iter().find(|a| a.id == id)
    }

    pub fn admin(&self) -> Option<&User> {
        self.users.iter().find(|u| u.role == Role::Admin)
    }

    pub fn find_user_by_login(&self, login: &str) -> Option<&User> {
        let needle = login.trim().to_lowercase();
        self.users.iter().find(|u| u.login.to_lowercase() == needle)
    }

    pub fn submission_of(&self, assignment_id: &str, student_id: &str) -> Option<&Submission> {
        self.submissions.iter().find(|s| s.assignment_id == assignment_id && s.student_id == student_id)
    }

    pub fn submission_of_mut(&mut self, assignment_id: &str, student_id: &str) -> Option<&mut Submission> {
        self.submissions
            .iter_mut()
            .find(|s| s.assignment_id == assignment_id && s.student_id == student_id)
    }

    pub fn students_of_class(&self, class_id: &str) -> Vec<&User> {
        self.users
            .iter()
            .filter(|u| u.role == Role::Student && u.class_id.as_deref() == Some(class_id))
            .collect()
    }

    pub fn classes_of_teacher(&self, teacher_id: &str) -> Vec<&Class> {
        self.classes.iter().filter(|c| c.teacher_id == teacher_id).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json::Value;

    fn sample_state() -> State {
        let mut state = State { version: 1, school: "СШ №1".into(), ..Default::default() };
        state.users.push(User {
            id: "u1".into(),
            role: Role::Admin,
            name: "Айгуль".into(),
            login: "admin".into(),
            salt: "abc".into(),
            hash: "def".into(),
            class_id: None,
            created_at: "2026-01-01T00:00:00.000Z".into(),
            password_changed: true,
        });
        state.classes.push(Class {
            id: "c1".into(),
            name: "7А".into(),
            grade: 7,
            teacher_id: "u2".into(),
            created_at: "2026-01-01T00:00:00.000Z".into(),
        });
        state.assignments.push(Assignment {
            id: "a1".into(),
            teacher_id: "u2".into(),
            teacher_name: "Серик".into(),
            topic: "Рельеф Казахстана".into(),
            map: MapKind::Kazakhstan,
            instruction: "Отметьте горы и столицу".into(),
            class_ids: vec!["c1".into()],
            publish_at: "2026-02-01T00:00:00.000Z".into(),
            due_at: "2026-02-08T00:00:00.000Z".into(),
            created_at: "2026-02-01T00:00:00.000Z".into(),
            imported_by: None,
            external: false,
        });
        state.submissions.push(Submission {
            id: "s1".into(),
            assignment_id: "a1".into(),
            student_id: "u3".into(),
            student_name: "Дана".into(),
            class_id: Some("c1".into()),
            class_name: Some("7А".into()),
            map: MapKind::Kazakhstan,
            marks: vec![
                Mark {
                    id: "m1".into(),
                    kind: "point".into(),
                    symbol: "peak".into(),
                    title: "Вершина".into(),
                    shape: "up".into(),
                    letter: String::new(),
                    dash: "solid".into(),
                    color: "#4b5563".into(),
                    weight: 2,
                    points: vec![(0.5, 0.5)],
                    label: "Алтай".into(),
                    created_at: "2026-02-02T00:00:00.000Z".into(),
                },
                Mark {
                    id: "m2".into(),
                    kind: "line".into(),
                    symbol: "river".into(),
                    title: "Река".into(),
                    shape: "line".into(),
                    letter: String::new(),
                    dash: "solid".into(),
                    color: "#1d4ed8".into(),
                    weight: 2,
                    points: vec![(0.1, 0.2), (0.15, 0.3), (0.2, 0.33)],
                    label: "Ертис".into(),
                    created_at: "2026-02-02T00:00:00.000Z".into(),
                },
            ],
            updated_at: "2026-02-02T00:00:00.000Z".into(),
            submitted_at: Some("2026-02-02T00:00:00.000Z".into()),
            grade: Some(9),
            comment: "Хорошо".into(),
            graded_at: Some("2026-02-03T00:00:00.000Z".into()),
        });
        state
    }

    #[test]
    fn state_roundtrip() {
        let state = sample_state();
        let json = state.to_json();
        let text = json.to_json();
        let parsed = State::from_json(&Value::parse(&text).unwrap()).unwrap();
        assert_eq!(parsed.users.len(), 1);
        assert_eq!(parsed.users[0].login, "admin");
        assert_eq!(parsed.assignments[0].map, MapKind::Kazakhstan);
        assert_eq!(parsed.submissions[0].marks.len(), 2);
        assert_eq!(parsed.submissions[0].marks[1].points.len(), 3);
        assert_eq!(parsed.submissions[0].grade, Some(9));
        assert_eq!(parsed.to_json().to_json(), text);
    }

    #[test]
    fn rejects_broken_mark() {
        let broken = Value::parse(r#"{"id":"m1","kind":"point","symbol":"city","points":[[1.4,0.2]]}"#).unwrap();
        assert!(Mark::from_json(&broken).is_none());
        let unknown_kind = Value::parse(r#"{"id":"m1","kind":"brush","symbol":"city","points":[[0.1,0.2]]}"#).unwrap();
        assert!(Mark::from_json(&unknown_kind).is_none());
        let empty = Value::parse(r#"{"id":"m1","kind":"point","symbol":"city","points":[]}"#).unwrap();
        assert!(Mark::from_json(&empty).is_none());
        let unknown_symbol = Value::parse(r#"{"id":"m1","kind":"point","symbol":"ufo","points":[[0.1,0.2]]}"#).unwrap();
        assert!(Mark::from_json(&unknown_symbol).is_none());
    }

    #[test]
    fn grade_is_clamped() {
        let raw = Value::parse(
            r#"{"id":"s1","assignmentId":"a1","studentId":"u3","map":"kz","grade":15,"marks":[]}"#,
        )
        .unwrap();
        assert_eq!(Submission::from_json(&raw).unwrap().grade, Some(10));
    }

    #[test]
    fn public_json_hides_secrets() {
        let state = sample_state();
        let public = state.users[0].public_json();
        assert!(public.get("hash").is_none());
        assert!(public.get("salt").is_none());
    }

    #[test]
    fn next_id_increments() {
        let mut state = State::default();
        assert_eq!(state.next_id("u"), "u1");
        assert_eq!(state.next_id("a"), "a2");
        assert_eq!(state.seq, 2);
    }

    #[test]
    fn lookups_are_case_insensitive_for_login() {
        let state = sample_state();
        assert!(state.find_user_by_login("ADMIN").is_some());
        assert!(state.find_user_by_login("nobody").is_none());
    }
}
