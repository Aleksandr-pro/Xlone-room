//! Окна просмотра: ссылки из чатов открываются внутри Prism.
//!
//! Раньше `target=_blank` и ссылки на чужие домены уходили в системный браузер
//! — то есть из приложения пользователь выпадал во вкладку. Теперь для них
//! поднимается отдельное окно Prism: своё, без вкладок, на том же профиле
//! WebView2, поэтому сессии мессенджеров работают и в нём (аватарки, вложения,
//! страницы входа).
//!
//! Окна персистентны: закрытое окно пропадает из реестра, открытые переживают
//! сворачивание Prism в трей. Список ведёт `AppState` (счётчик + метки), потому
//! что label должны быть уникальны в рамках запуска.

use crate::app_state::AppState;
use crate::commands::MAIN_WINDOW;
use crate::services::{PERF_ARGS, USER_AGENT};
use serde::Serialize;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, Manager, Theme, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

/// Префикс label: по нему окна отличают от главного и от чужих окон.
pub const PREFIX: &str = "view";
/// Разумный предел: дальше память WebView2 начинает съедать сессии мессенджеров.
const MAX_WINDOWS: usize = 8;
/// Размер нового окна: почти все страницы мессенджеров на таких выглядят целиком.
const WIDTH: f64 = 1120.0;
const HEIGHT: f64 = 780.0;

/// Окно просмотра для интерфейса.
#[derive(Debug, Clone, Serialize)]
pub struct ViewerInfo {
    pub label: String,
    pub title: String,
    pub url: String,
}

/// Событие `prism:viewer`: окно открылось или закрылось.
#[derive(Debug, Clone, Serialize)]
pub struct ViewerUpdate {
    pub label: String,
    pub title: String,
    pub url: String,
    /// False при закрытии: интерфейс убирает элемент из списка.
    pub open: bool,
}

/// Открывает ссылку окном Prism. Возвращает label созданного окна.
///
/// Все три webview приложения (интерфейс, два мессенджера) и окна просмотра
/// обязаны использовать одинаковые `user_agent`, `data_directory` и
/// `additional_browser_args`: WebView2 создаёт браузерную среду по первому
/// вызову, и расхождение silently игнорируется либо роняет создание окна.
pub fn open(app: &AppHandle, url: Url, title: &str) -> Result<ViewerInfo, String> {
    let state = app.state::<AppState>();
    let known = state.windows();
    if known.len() >= MAX_WINDOWS {
        // Не плодим процессы: вместо девятого окна показываем последнее.
        if let Some(last) = known.last() {
            focus(app, last)?;
        }
        return Err(format!(
            "Открыто уже {} окон — закройте часть, чтобы открыть новое",
            known.len()
        ));
    }

    let id = state.next_window_id();
    let label = format!("{PREFIX}-{id}");
    let heading = if title.is_empty() {
        host_label(&url)
    } else {
        title.to_string()
    };

    let shown_app = app.clone();
    let shown_label = label.clone();
    let child_app = app.clone();
    let closed_app = app.clone();
    let closed_label = label.clone();
    let tracked_app = app.clone();
    let data_dir = state.data_dir();

    let window = WebviewWindowBuilder::new(app, label.clone(), WebviewUrl::External(url.clone()))
        .title(heading.clone())
        .inner_size(WIDTH, HEIGHT)
        .min_inner_size(560.0, 380.0)
        .resizable(true)
        // Системные рамки: кнопки свернуть/развернуть/закрыть работают всегда,
        // даже если страница перехватит клавиатуру.
        .decorations(true)
        .theme(Some(Theme::Dark))
        // Показываем после первой отрисовки — без белого прямоугольника.
        .visible(false)
        .focused(true)
        .data_directory(data_dir)
        .user_agent(USER_AGENT)
        .additional_browser_args(PERF_ARGS)
        // Файлы в поля загрузки на сайтах перетаскиваются жестом.
        .disable_drag_drop_handler()
        // Внутри окна просмотра разрешена любая навигация: из приложения всё
        // равно не выйти — новые окна тоже создаёт Prism.
        .on_navigation(|_| true)
        .on_new_window(move |next, _features| {
            let app = child_app.clone();
            let url = next.clone();
            // Обработчик живёт на нити WebView2: создание окна уводим с неё,
            // иначе вложенное `window.open` блокирует страницу.
            tauri::async_runtime::spawn(async move {
                if let Err(error) = open(&app, url, "") {
                    eprintln!("[prism] {error}");
                }
            });
            NewWindowResponse::Deny
        })
        .on_page_load(move |window, payload| {
            if !matches!(payload.event(), PageLoadEvent::Finished) {
                return;
            }
            let _ = window.show();
            let _ = window.set_focus();
            let title = window.title().unwrap_or_default();
            let url = window
                .url()
                .map(|current| current.to_string())
                .unwrap_or_default();
            notify(&shown_app, &shown_label, &title, &url, true);
        })
        .on_document_title_changed(move |window, title| {
            let _ = window.set_title(&title);
        })
        .build()
        .map_err(|error| error.to_string())?;

    // Закрыли окно — убираем его из реестра и из списка в интерфейсе.
    window.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            tracked_app
                .state::<AppState>()
                .untrack_window(&closed_label);
            notify(&closed_app, &closed_label, "", "", false);
        }
    });

    // `on_page_load(Finished)` приходит не всегда (например, на ошибке сети),
    // поэтому регистрируем окно сразу: интерфейс увидит его и покажет пустое.
    state.track_window(label.clone());
    notify(app, &label, &heading, &url.to_string(), true);
    Ok(ViewerInfo {
        label,
        title: heading,
        url: url.to_string(),
    })
}

/// Список открытых окон просмотра в порядке открытия.
pub fn list(app: &AppHandle) -> Vec<ViewerInfo> {
    let state = app.state::<AppState>();
    let mut out = Vec::new();
    for label in state.windows() {
        let Some(window) = app.get_webview_window(&label) else {
            // Окно могло быть закрыто напрямую: чистим реестр заодно.
            state.untrack_window(&label);
            continue;
        };
        out.push(info(&window, &label));
    }
    out
}

/// Показывает окно и передаёт ему фокус.
pub fn focus(app: &AppHandle, label: &str) -> Result<(), String> {
    let window = find(app, label)?;
    window.unminimize().map_err(|error| error.to_string())?;
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

/// Закрывает одно окно.
pub fn close(app: &AppHandle, label: &str) -> Result<(), String> {
    let window = find(app, label)?;
    window.close().map_err(|error| error.to_string())
}

/// Закрывает все окна просмотра; возвращает число закрытых.
pub fn close_all(app: &AppHandle) -> usize {
    let labels = app.state::<AppState>().windows();
    let mut closed = 0;
    for label in labels {
        if let Some(window) = app.get_webview_window(&label) {
            if window.close().is_ok() {
                closed += 1;
            }
        }
        app.state::<AppState>().untrack_window(&label);
    }
    closed
}

fn find(app: &AppHandle, label: &str) -> Result<WebviewWindow, String> {
    if !label.starts_with(&format!("{PREFIX}-")) {
        return Err("Не окно просмотра".to_string());
    }
    app.get_webview_window(label)
        .ok_or_else(|| "Окно уже закрыто".to_string())
}

fn info(window: &WebviewWindow, label: &str) -> ViewerInfo {
    ViewerInfo {
        label: label.to_string(),
        title: window.title().unwrap_or_else(|_| "Страница".to_string()),
        url: window
            .url()
            .map(|current| current.to_string())
            .unwrap_or_default(),
    }
}

/// Подпись для заголовка: хост без «www.».
fn host_label(url: &Url) -> String {
    let host = url.host_str().unwrap_or("Страница");
    host.strip_prefix("www.").unwrap_or(host).to_string()
}

fn notify(app: &AppHandle, label: &str, title: &str, url: &str, open: bool) {
    let Some(window) = app.get_window(MAIN_WINDOW) else {
        return;
    };
    let _ = window.emit(
        "prism:viewer",
        ViewerUpdate {
            label: label.to_string(),
            title: title.to_string(),
            url: url.to_string(),
            open,
        },
    );
}
