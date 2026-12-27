#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Prism — единое стеклянное окно для WhatsApp и Telegram.
//!
//! Идея: одно нативное окно на Tauri v2, внутри которого живут три дочерних
//! webview: интерфейс приложения (`main`) и два мессенджера (WhatsApp Web и
//! Telegram Web). Все webview встроены прямо в клиентскую область окна
//! (`Window::add_child`), поэтому получается по-настоящему единое приложение:
//! одно окно в панели задач, единые уведомления и единый вход, который
//! выполняется один раз и сохраняется в профиле WebView2.
//!
//! Окно создаётся кодом, а не конфигурацией — осознанно: только так все три
//! webview получают один и тот же явный `data_directory`, то есть вечный
//! профиль WebView2 в `%LOCALAPPDATA%\app.prism.messenger`. По умолчанию
//! WebView2 создаёт профиль рядом с `.exe`, и после переустановки или обновления
//! пришлось бы входить заново — именно то, чего Prism и избегает.

mod app_state;
mod commands;
mod layout;
mod services;
mod settings;
mod tray;

use std::path::Path;
use std::str::FromStr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use app_state::AppState;
use services::{HotkeyUpdate, LoadUpdate, TitleUpdate, SERVICES};
use tauri::utils::config::{WindowEffect, WindowEffectsConfig};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Theme, WebviewBuilder, WebviewUrl,
    Window, WindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{Shortcut, ShortcutState};

/// Заголовок окна — виден в предпросмотре Alt+Tab.
const WINDOW_TITLE: &str = "Prism — WhatsApp и Telegram в одном окне";
/// Дальше интерфейс становится неудобным: окно меньше не пускаем.
const MIN_WIDTH: f64 = 900.0;
const MIN_HEIGHT: f64 = 560.0;

fn main() {
    tauri::Builder::default()
        // Глобальные горячие клавиши: фокус живёт внутри дочернего webview,
        // поэтому подкладывать клавиши приходится на уровне ОС.
        .plugin(global_shortcuts())
        .invoke_handler(tauri::generate_handler![
            commands::get_state,
            commands::welcome_done,
            commands::switch_service,
            commands::set_mini,
            commands::set_always_on_top,
            commands::reload_service,
            commands::reset_session,
            commands::set_stage_enabled,
            commands::focus_stage,
            commands::minimize,
            commands::toggle_maximize,
            commands::close_app,
            commands::quit_app,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let state = AppState::load(&handle)?;
            app.manage(state.clone());
            let settings = state.read();

            // Единая вечная папка профиля WebView2 для всех webview окна.
            let data_dir = handle
                .path()
                .app_local_data_dir()
                .map_err(|error| error.to_string())?;

            let window = build_main_window(&handle, &settings)?;
            create_ui_webview(&window, &data_dir)?;
            create_service_webviews(&window, &data_dir);
            setup_window_events(&handle, &window);

            if settings.welcome_seen {
                commands::activate_service(&handle, &state, &settings.active_service)?;
            } else {
                // Первый запуск: мессенджеры уже грузятся в фоне, а экран
                // знакомства рисуется в родительском окне и должен быть виден.
                hide_service_webviews(&window);
                let _ = window.emit("prism:welcome", ());
            }

            tray::setup(&handle)?;

            // Окно показываем в последнюю очередь — без белой вспышки и без
            // промежуточных размеров при восстановлении геометрии.
            let _ = window.show();
            let _ = window.set_focus();

            Ok(())
        })
        .run(context())
        .expect("Не удалось запустить Prism");
}

/// Контекст Tauri с явными разрешениями IPC для локального интерфейса.
///
/// Разрешения выдаются программно — как в официальных примерах Tauri, —
/// и только для локального (лаунчерного) содержимого: страницы WhatsApp и
/// Telegram не могут вызывать команды приложения. `capabilities/default.json`
/// при этом даёт базовый набор прав ядра (`core:default`).
fn context() -> tauri::Context {
    let mut context = tauri::generate_context!();
    for command in [
        "get_state",
        "welcome_done",
        "switch_service",
        "set_mini",
        "set_always_on_top",
        "reload_service",
        "reset_session",
        "set_stage_enabled",
        "focus_stage",
        "minimize",
        "toggle_maximize",
        "close_app",
        "quit_app",
        "plugin:event|listen",
        "plugin:event|emit",
        "plugin:event|emit_to",
    ] {
        context.runtime_authority_mut().__allow_command(
            command.to_string(),
            tauri::utils::acl::ExecutionContext::Local,
        );
    }
    context
}

// ----------------------- Горячие клавиши -----------------------

fn shortcut_id(accelerator: &str) -> u32 {
    Shortcut::from_str(accelerator)
        .expect("корректная горячая клавиша")
        .id()
}

fn global_shortcuts() -> impl tauri::plugin::Plugin<tauri::Wry> {
    let id_palette = shortcut_id("CmdOrControl+K");
    let id_whatsapp = shortcut_id("CmdOrControl+1");
    let id_telegram = shortcut_id("CmdOrControl+2");
    let id_mini = shortcut_id("CmdOrControl+B");
    let id_top = shortcut_id("CmdOrControl+Shift+P");
    let id_reload = shortcut_id("CmdOrControl+R");
    let id_reset = shortcut_id("CmdOrControl+Shift+R");
    let id_quit = shortcut_id("CmdOrControl+Q");

    tauri_plugin_global_shortcut::Builder::new()
        .with_shortcuts(vec![
            "CmdOrControl+K",
            "CmdOrControl+1",
            "CmdOrControl+2",
            "CmdOrControl+B",
            "CmdOrControl+Shift+P",
            "CmdOrControl+R",
            "CmdOrControl+Shift+R",
            "CmdOrControl+Q",
        ])
        .expect("горячие клавиши Prism корректны")
        .with_handler(move |app, shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            let action = if shortcut.id() == id_palette {
                "palette"
            } else if shortcut.id() == id_whatsapp {
                "whatsapp"
            } else if shortcut.id() == id_telegram {
                "telegram"
            } else if shortcut.id() == id_mini {
                "mini"
            } else if shortcut.id() == id_top {
                "top"
            } else if shortcut.id() == id_reload {
                "reload"
            } else if shortcut.id() == id_reset {
                "reset"
            } else if shortcut.id() == id_quit {
                "quit"
            } else {
                return;
            };

            // Если окно скрыто в трее — сначала возвращаем его на экран.
            if let Some(window) = app.get_window(commands::MAIN_WINDOW) {
                if !window.is_visible().unwrap_or(false) {
                    let _ = window.show();
                }
                let _ = window.set_focus();
            }

            let _ = app.emit(
                "prism:hotkey",
                HotkeyUpdate {
                    action: action.to_string(),
                },
            );
        })
        .build()
}

// ------------------------- Окно и webview -------------------------

/// Собирает главное окно из сохранённых настроек.
///
/// Окно без системных рамок (`decorations(false)`): рамку рисуем сами, поэтому
/// шапка целиком отдана стеклу. `acrylic` даёт настоящее размытие фона на
/// Windows 10/11, а интерфейс стилизован так, чтобы работать и без него.
fn build_main_window(app: &AppHandle, settings: &settings::Settings) -> Result<Window, String> {
    let width = f64::from(settings.window.width.max(MIN_WIDTH as u32));
    let height = f64::from(settings.window.height.max(MIN_HEIGHT as u32));

    let builder = WindowBuilder::new(app, commands::MAIN_WINDOW)
        .title(WINDOW_TITLE)
        .inner_size(width, height)
        .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
        .resizable(true)
        .maximizable(true)
        .minimizable(true)
        .closable(true)
        .decorations(false)
        .transparent(false)
        .shadow(true)
        .theme(Some(Theme::Dark))
        .drag_and_drop(false)
        .always_on_top(settings.always_on_top)
        // Пока webview не созданы, показывать окно смысла нет.
        .visible(false)
        .focused(true)
        .effects(WindowEffectsConfig {
            effects: vec![WindowEffect::Acrylic],
            ..Default::default()
        });

    let builder = if settings.window.maximized {
        builder.maximized(true)
    } else if settings.window.positioned {
        builder.position(f64::from(settings.window.x), f64::from(settings.window.y))
    } else {
        builder.center()
    };

    builder.build().map_err(|error| error.to_string())
}

/// Создаёт webview интерфейса: он занимает окно целиком и следует за размером.
fn create_ui_webview(window: &Window, data_dir: &Path) -> Result<(), String> {
    let builder = WebviewBuilder::new(commands::MAIN_WINDOW, WebviewUrl::App("index.html".into()))
        .data_directory(data_dir.to_path_buf())
        .auto_resize();

    let size = window.inner_size().map_err(|error| error.to_string())?;
    window
        .add_child(builder, LogicalPosition::new(0.0, 0.0), size)
        .map(|_| ())
        .map_err(|error| error.to_string())
}

/// Создаёт дочерние webview для каждого мессенджера.
///
/// Оба webview живут в одном окне и переключаются простым show/hide, поэтому
/// страница не перезагружается при смене мессенджера: черновики, история
/// прокрутки и сессия остаются на месте.
fn create_service_webviews(window: &Window, data_dir: &Path) {
    for service in SERVICES {
        let allowed_hosts: Vec<String> = service
            .allowed_hosts
            .iter()
            .map(|host| (*host).to_string())
            .collect();

        let load_window = window.clone();
        let load_service = service.id.to_string();
        let title_window = window.clone();
        let title_service = service.id.to_string();
        let nav_hosts = allowed_hosts.clone();

        let builder = WebviewBuilder::new(
            service.id,
            WebviewUrl::External(service.url.parse().expect("валидный URL сервиса")),
        )
        .data_directory(data_dir.to_path_buf())
        .user_agent(service.user_agent)
        .on_page_load(move |_webview, payload| {
            let loading = matches!(payload.event(), PageLoadEvent::Started);
            let _ = load_window.emit(
                "prism:loading",
                LoadUpdate {
                    service: load_service.clone(),
                    loading,
                },
            );
        })
        .on_document_title_changed(move |_webview, title| {
            let unread = services::unread_from_title(&title);
            let _ = title_window.emit(
                "prism:title",
                TitleUpdate {
                    service: title_service.clone(),
                    title,
                    unread,
                },
            );
        })
        .on_navigation(move |url| host_allowed(url.host_str().unwrap_or(""), &nav_hosts))
        // Ссылки из чатов открываются в обычном браузере: приложение
        // остаётся чистым «оконным приёмником», а сессия не разлогинивается.
        .on_new_window(move |url, _features| {
            open_in_browser(url.as_str());
            NewWindowResponse::Deny
        });

        if let Err(error) = window.add_child(
            builder,
            LogicalPosition::new(0.0, 0.0),
            LogicalSize::new(320.0, 240.0),
        ) {
            eprintln!(
                "[prism] не удалось создать webview '{}': {error}",
                service.id
            );
        }
    }
}

/// Прячет webview мессенджеров, оставляя видимым интерфейс.
fn hide_service_webviews(window: &Window) {
    for webview in window.webviews() {
        if commands::is_service_webview(webview.label()) {
            let _ = webview.hide();
        }
    }
}

/// Разрешает навигацию только внутри сервиса; остальное — в браузер.
fn host_allowed(host: &str, allowed: &[String]) -> bool {
    if host.is_empty() {
        return true;
    }
    allowed
        .iter()
        .any(|allowed_host| host == allowed_host || host.ends_with(&format!(".{allowed_host}")))
}

/// Открывает ссылку в системном браузере.
#[cfg(target_os = "windows")]
fn open_in_browser(url: &str) {
    let _ = std::process::Command::new("cmd")
        .args(["/C", "start", "", url])
        .spawn();
}

#[cfg(not(target_os = "windows"))]
fn open_in_browser(url: &str) {
    let _ = std::process::Command::new("xdg-open").arg(url).spawn();
}

// ------------------------- События окна -------------------------

fn setup_window_events(app: &AppHandle, window: &Window) {
    let win = window.clone();
    let last_save = Arc::new(Mutex::new(Instant::now()));

    window.on_window_event(move |event| {
        let state = app.state::<AppState>();
        match event {
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                relayout(&win, &state);
                save_bounds(&win, &state, &last_save);
            }
            WindowEvent::Moved(_) => save_bounds(&win, &state, &last_save),
            // Закрытие окна не завершает приложение — прячем его в трей.
            WindowEvent::CloseRequested { api } => {
                api.prevent_close();
                let _ = win.hide();
            }
            WindowEvent::Destroyed => state.save(),
            _ => {}
        }
    });
}

/// Подгоняет геометрию активного webview под текущий размер окна.
fn relayout(window: &Window, state: &AppState) {
    let settings = state.read();
    if let Some(webview) = commands::find_webview(window, &settings.active_service) {
        let _ = layout::apply_webview_bounds(&webview, window, settings.mini);
    }
}

/// Запоминает геометрию окна (с небольшим дебаунсом, чтобы не пишать файл
/// на каждый пиксель при перетаскивании).
fn save_bounds(window: &Window, state: &AppState, last_save: &Arc<Mutex<Instant>>) {
    {
        let mut last = last_save.lock().unwrap();
        if last.elapsed() < Duration::from_millis(600) {
            return;
        }
        *last = Instant::now();
    }

    let position = match window.inner_position() {
        Ok(position) => position,
        Err(_) => return,
    };
    let size = match window.inner_size() {
        Ok(size) => size,
        Err(_) => return,
    };
    let scale = window.scale_factor().unwrap_or(1.0).max(f64::EPSILON);
    let maximized = window.is_maximized().unwrap_or(false);

    state.update(|settings| {
        settings.window.x = (position.x as f64 / scale) as i32;
        settings.window.y = (position.y as f64 / scale) as i32;
        settings.window.width = (size.width as f64 / scale) as u32;
        settings.window.height = (size.height as f64 / scale) as u32;
        settings.window.maximized = maximized;
        settings.window.positioned = true;
    });
}


