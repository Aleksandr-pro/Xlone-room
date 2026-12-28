//! Контур — ядро приложения для работы с контурными картами.
//!
//! Ядро на чистом Rust без внешних зависимостей. Собирается в WebAssembly
//! (`wasm32-unknown-unknown`) и встраивается в нативное Android-приложение.
//! Интерфейс отправляет JSON-команды в [`kontur_call`] и рисует ответ.

pub mod basemap_data;
pub mod catalog;
pub mod json;
pub mod maps;
pub mod maps_data;
pub mod model;
pub mod sha256;
pub mod symbols;
pub mod store;

#[cfg(test)]
mod integration_tests;

use std::cell::RefCell;

thread_local! {
    static APP: RefCell<Option<store::App>> = const { RefCell::new(None) };
}

/// Разбирает одну команду и возвращает JSON-ответ.
///
/// Команды:
/// * `boot` — загрузить сохранённое состояние, вернуть карты и каталоги;
/// * дальше — любые команды из [`store::App::dispatch`].
pub fn call(request: &str) -> String {
    let parsed = json::Value::parse(request);
    let value = match parsed {
        Ok(value) => value,
        Err(error) => {
            return json::obj(vec![
                ("ok", json::b(false)),
                ("error", json::s("BAD_JSON")),
                ("message", json::s(error)),
            ])
            .to_json();
        }
    };

    let cmd = value.str_of("cmd").unwrap_or("");
    if cmd == "boot" {
        let saved = value.get("state").filter(|v| !v.is_null());
        let session = value.str_of("sessionUserId");
        let mut app = store::App::boot(saved, session);
        app.session = session.map(|s| s.to_string()).filter(|id| app.state.user(id).is_some());
        let boot = json::obj(vec![
            ("ok", json::b(true)),
            ("session", session_json(&app)),
            ("state", app.state_json()),
            ("maps", maps_payload()),
            ("designations", symbols::catalog_json()),
            ("palette", symbols::palette_json()),
            ("shapes", symbols::shapes_json()),
            ("catalogs", catalogs_payload()),
            ("mapTitles", catalog::map_titles()),
            ("version", json::s(env!("CARGO_PKG_VERSION"))),
        ]);
        let boot = with_status(&app, boot);
        APP.with(|slot| *slot.borrow_mut() = Some(app));
        return boot.to_json();
    }

    APP.with(|slot| {
        let mut guard = slot.borrow_mut();
        if guard.is_none() {
            *guard = Some(store::App::new());
        }
        let app = guard.as_mut().unwrap();
        app.dispatch(&value).to_json()
    })
}

fn session_json(app: &store::App) -> json::Value {
    match &app.session {
        Some(id) => match app.state.user(id) {
            Some(user) => json::obj(vec![
                ("userId", json::s(&user.id)),
                ("role", json::s(user.role.code())),
                ("name", json::s(&user.name)),
            ]),
            None => json::Value::Null,
        },
        None => json::Value::Null,
    }
}

fn with_status(app: &store::App, mut value: json::Value) -> json::Value {
    if let json::Value::Obj(pairs) = &mut value {
        pairs.push((
            "initialized".to_string(),
            json::b(app.state.admin().is_some()),
        ));
        pairs.push(("school".to_string(), json::s(&app.state.school)));
    }
    value
}

fn maps_payload() -> json::Value {
    let build = |map: catalog::MapKind| {
        let mut value = maps::map_json(map);
        let pairs = match &mut value {
            json::Value::Obj(pairs) => pairs,
            _ => unreachable!(),
        };
        pairs.push(("code".to_string(), json::s(map.code())));
        pairs.push(("title".to_string(), json::s(map.title())));
        pairs.push(("aspect".to_string(), json::n(map.aspect() as f64)));
        value
    };
    json::obj(vec![
        ("kz", build(catalog::MapKind::Kazakhstan)),
        ("world", build(catalog::MapKind::World)),
    ])
}

fn catalogs_payload() -> json::Value {
    json::obj(vec![
        ("kz", catalog::catalog_json(catalog::MapKind::Kazakhstan)),
        ("world", catalog::catalog_json(catalog::MapKind::World)),
    ])
}

// --- ABI для WebAssembly ----------------------------------------------------

/// Выделяет буфер в памяти ядра под входящее сообщение.
#[no_mangle]
pub extern "C" fn kontur_alloc(len: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len);
    let pointer = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    pointer
}

/// Освобождает буфер, выделенный [`kontur_alloc`] или возвращённый [`kontur_call`].
#[no_mangle]
pub extern "C" fn kontur_free(pointer: *mut u8, len: usize) {
    if pointer.is_null() {
        return;
    }
    unsafe {
        let _ = Vec::from_raw_parts(pointer, 0, len);
    }
}

/// Обрабатывает запрос. Возвращает указатель на буфер:
/// 4 байта длины (little-endian) + JSON-ответ.
#[no_mangle]
pub extern "C" fn kontur_call(pointer: *const u8, len: usize) -> *mut u8 {
    let request = if pointer.is_null() || len == 0 {
        String::new()
    } else {
        let bytes = unsafe { std::slice::from_raw_parts(pointer, len) };
        String::from_utf8_lossy(bytes).to_string()
    };
    let response = call(&request);
    let bytes = response.into_bytes();
    let mut buffer = Vec::with_capacity(bytes.len() + 4);
    buffer.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    buffer.extend_from_slice(&bytes);
    let pointer = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    pointer
}

/// Версия ядра — интерфейс показывает её в настройках.
#[no_mangle]
pub extern "C" fn kontur_version() -> u32 {
    1
}
