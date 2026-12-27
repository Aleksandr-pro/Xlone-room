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
mod browser;
mod commands;
mod layout;
mod services;
mod settings;
mod tray;
mod viewer;

use std::collections::HashMap;
use std::path::Path;
use std::str::FromStr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use app_state::AppState;
use services::{HotkeyUpdate, LoadUpdate, TitleUpdate, SERVICES};
// WindowEffect определяется в tauri-utils (не в подмодуле config), а
// WindowEffectsConfig — в config: пути импорта различаются.
use tauri::utils::config::WindowEffectsConfig;
use tauri::utils::WindowEffect;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Theme, WebviewBuilder, WebviewUrl,
    Window, WindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
#[cfg(desktop)]
use tauri_plugin_notification::NotificationExt;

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
        // Системные уведомления: страницы мессенджеров внутри WebView2 не могут
        // показывать их сами, а сообщения в фоне терять нельзя.
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_state,
            commands::get_browsers,
            commands::set_messenger_browser,
            commands::set_links_browser,
            commands::set_startup,
            commands::retry_browser,
            commands::get_viewers,
            commands::focus_viewer,
            commands::close_viewer,
            commands::close_viewers,
            commands::set_chats_only,
            commands::diag_chats,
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

            let startup = settings.startup_service().to_string();
            drop(settings);

            // Порядок запуска подчинён одному правилу: окно с интерфейсом должно
            // появиться до того, как начнётся тяжёлая работа. Поэтому сначала
            // стеклянная панель, её события и показ окна, и только потом
            // webview мессенджеров, трей и клавиши.
            let window = build_main_window(&handle, &state.read())?;
            create_ui_webview(&window, &data_dir)?;
            setup_window_events(&handle, &window);
            let _ = window.show();

            create_service_webviews(&window, &data_dir, &handle);

            if state.read().welcome_seen {
                commands::activate_service(&handle, &state, &startup)?;
            } else {
                // Первый запуск: экран знакомства рисуется в родительском окне и
                // должен быть виден, поэтому мессенджеры прячем до «Начать работу».
                hide_service_webviews(&window);
                let _ = window.emit("prism:welcome", ());
            }

            // Второй мессенджер грузится после первой отрисовки: старт быстрее,
            // а переключение всё равно остаётся мгновенным.
            defer_inactive_loads(&handle, &startup);

            tray::setup(&handle)?;

            // Клавиши регистрируем сами и по одной: отказ занятой комбинации не
            // должен мешать запуску, а пользователю показываем, что именно не
            // работает.
            let conflicts = register_hotkeys(&handle);
            state.set_hotkey_conflicts(conflicts);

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
        "get_browsers",
        "set_messenger_browser",
        "set_links_browser",
        "set_startup",
        "retry_browser",
        "get_viewers",
        "focus_viewer",
        "close_viewer",
        "close_viewers",
        "set_chats_only",
        "diag_chats",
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

/// Таблица клавиш: (акселератор для API, действие, человекочитаемая подсказка).
/// Единственный источник правды: отсюда строятся идентификаторы для диспатча,
/// здесь же берутся имена для сообщения о занятых комбинациях, а UI показывает
/// эти же комбинации в подсказках командной палитры.
const HOTKEYS: &[(&str, &str, &str)] = &[
    ("CmdOrControl+K", "palette", "Ctrl+K"),
    ("CmdOrControl+1", "whatsapp", "Ctrl+1"),
    ("CmdOrControl+2", "telegram", "Ctrl+2"),
    ("CmdOrControl+B", "mini", "Ctrl+B"),
    ("CmdOrControl+Shift+P", "top", "Ctrl+Shift+P"),
    ("CmdOrControl+R", "reload", "Ctrl+R"),
    ("CmdOrControl+Shift+R", "reset", "Ctrl+Shift+R"),
    ("CmdOrControl+Q", "quit", "Ctrl+Q"),
];

fn shortcut_id(accelerator: &str) -> u32 {
    Shortcut::from_str(accelerator)
        .expect("корректная горячая клавиша")
        .id()
}

/// Таблица `id -> действие`: `id` считается самим `global-hotkey`
/// (`(modifiers << 16) | key`), поэтому сопоставление точное.
fn hotkey_table() -> Vec<(u32, &'static str)> {
    HOTKEYS
        .iter()
        .map(|&(accelerator, action, _)| (shortcut_id(accelerator), action))
        .collect()
}

/// Строит плагин, но **не** регистрирует клавиши.
///
/// Это принципиально: если передать акселераторы через
/// `Builder::with_shortcuts`, регистрация произойдёт в `setup` самого плагина,
/// который инициализируется до закрытия `setup` приложения. `RegisterHotKey`
/// отказывает, когда комбинацию уже держит другая программа (Ctrl+1/Ctrl+R —
/// очень частые занятия), и ошибка плагина превращается в ошибку запуска:
/// приложение просто не стартовало бы. Поэтому регистрируем сами и по одной
/// клавише — см. [`register_hotkeys`].
fn global_shortcuts() -> impl tauri::plugin::Plugin<tauri::Wry> {
    let table = hotkey_table();

    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            let Some((_, action)) = table.iter().find(|(id, _)| *id == shortcut.id()) else {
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

/// Регистрирует клавиши по одной, возвращая те, которые не удалось занять.
///
/// Вызывается из `setup`, то есть с главной нити — именно там живёт
/// `GlobalHotKeyManager`.
fn register_hotkeys(app: &AppHandle) -> Vec<String> {
    let mut conflicts = Vec::new();
    for &(accelerator, _, label) in HOTKEYS {
        if let Err(error) = app.global_shortcut().register(accelerator) {
            eprintln!("[prism] {label} не зарегистрирована: {error}");
            conflicts.push(label.to_string());
        }
    }
    conflicts
}

// ------------------------- Окно и webview -------------------------

/// Собирает главное окно из сохранённых настроек.
///
/// Окно без системных рамок (`decorations(false)`): рамку рисуем сами, поэтому
/// шапка целиком отдана стеклу. `acrylic` даёт настоящее размытие фона на
/// Windows 10/11, а интерфейс стилизован так, чтобы работать и без него.
fn build_main_window(app: &AppHandle, saved: &settings::Settings) -> Result<Window, String> {
    let bounds = &saved.window;
    let width = f64::from(bounds.width.max(MIN_WIDTH as u32));
    let height = f64::from(bounds.height.max(MIN_HEIGHT as u32));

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
        .always_on_top(saved.always_on_top)
        // Пока webview не созданы, показывать окно смысла нет.
        .visible(false)
        .focused(true)
        .effects(WindowEffectsConfig {
            effects: vec![WindowEffect::Acrylic],
            ..Default::default()
        });

    let builder = if bounds.maximized {
        builder.maximized(true)
    } else if bounds.positioned {
        // Позицию восстанавливаем только если пользователь реально двигал окно,
        // иначе стартуем с центра.
        builder.position(f64::from(bounds.x), f64::from(bounds.y))
    } else {
        builder.center()
    };

    builder.build().map_err(|error| error.to_string())
}

/// Создаёт webview интерфейса: он занимает окно целиком и следует за размером.
fn create_ui_webview(window: &Window, data_dir: &Path) -> Result<(), String> {
    let builder = WebviewBuilder::new(commands::MAIN_WINDOW, WebviewUrl::App("index.html".into()))
        .data_directory(data_dir.to_path_buf())
        .additional_browser_args(services::PERF_ARGS)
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
fn create_service_webviews(window: &Window, data_dir: &Path, app: &AppHandle) {
    // Счётчики непрочитанного по сервисам: нужны, чтобы отличить «сообщения
    // пришли» от «страница просто перерисовала заголовок».
    let unread_counts: UnreadCounts = Default::default();

    for service in SERVICES {
        let allowed_hosts: Vec<String> = service
            .allowed_hosts
            .iter()
            .map(|host| (*host).to_string())
            .collect();

        let load_window = window.clone();
        let load_service = service.id.to_string();
        let flags_app = app.clone();
        let title_window = window.clone();
        let title_service = service.id.to_string();
        let title_app = app.clone();
        let title_counts = unread_counts.clone();
        let nav_hosts = allowed_hosts.clone();
        let link_app = app.clone();
        let nav_app = app.clone();
        let diag_service = service.id.to_string();
        let diag_window = window.clone();

        // Стартуем локальной тёмной страницей, а не сайтом. Два тяжёлых SPA,
        // загружающиеся до появления окна, — главная причина долгого старта;
        // адрес webview получают позже: активный — сразу в `activate_service`,
        // второй — из `defer_inactive_loads`. Плюс так нет вспышки светлого
        // прямоугольника, пока окно ещё не показало приветствие.
        let builder = WebviewBuilder::new(service.id, WebviewUrl::App("blank.html".into()))
            .data_directory(data_dir.to_path_buf())
            .user_agent(service.user_agent)
            .additional_browser_args(services::PERF_ARGS)
            // Не отбираем фокус у панели интерфейса: клавиши и поля поиска
            // работают сразу после старта, а не после клика по окну.
            .focused(false)
            // Без этого Windows перехватывает брос файла окном, и HTML5 drag&drop
            // в страницах не срабатывает: фотографии и документы нельзя перетащить
            // прямо в чат.
            .disable_drag_drop_handler()
            // Режим «только чаты» ставится до скриптов страницы: иначе лента
            // обновлений успевает нарисоваться и мигает при перерисовке.
            .initialization_script(services::CHATS_ONLY_JS)
            .on_page_load(move |webview, payload| {
                let loading = matches!(payload.event(), PageLoadEvent::Started);
                let _ = load_window.emit(
                    "prism:loading",
                    LoadUpdate {
                        service: load_service.clone(),
                        loading,
                    },
                );
                // После загрузки синхронизируем флаг с настройкой: страница
                // перезагружалась, а значение могли поменять из панели.
                if !loading {
                    let enabled = flags_app.state::<AppState>().read().chats_only;
                    let _ = webview.eval(&services::chats_only_sync(enabled));
                }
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
                handle_unread(&title_app, &title_counts, &title_service, unread);
            })
            .on_navigation(move |url| {
                let host = url.host_str().unwrap_or("");
                // Отчёт режима «только чаты». Скрипт не может вызвать команду из
                // чужого домена (ACL), поэтому отвечает навигацией на служебный
                // хост: мы читаем параметры и отменяем переход, сеть не трогая.
                if host == services::REPORT_HOST {
                    let mut diag = services::parse_chats_diag(&diag_service, url);
                    // Тот же отчёт — на диск: пусть пользователь пришлёт файл,
                    // а не пересказ слов из панели.
                    let dir = diag_window
                        .app_handle()
                        .path()
                        .app_config_dir()
                        .unwrap_or_default();
                    diag.path = services::save_chats_diag(&diag, &dir);
                    let _ = diag_window.emit("prism:diag", diag);
                    return false;
                }
                // Служебная страница приложения (blank.html) — не ссылка.
                if host == "localhost" || host.ends_with(".localhost") {
                    return true;
                }
                if host_allowed(host, &nav_hosts) {
                    return true;
                }
                // Чужой домен: не выбрасываем пользователя во вкладку браузера,
                // а открываем окно самого Prism.
                let app = nav_app.clone();
                let url = url.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(error) = viewer::open(&app, url, "") {
                        eprintln!("[prism] {error}");
                    }
                });
                false
            })
            // Ссылки из чатов открываются в обычном браузере: приложение
            // остаётся чистым «оконным приёмником», а сессия не разлогинивается.
            .on_new_window(move |url, _features| {
                open_in_browser(&link_app, url.as_str());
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

/// Непрочитанное по сервисам: `label -> счётчик из заголовка вкладки`.
type UnreadCounts = Arc<Mutex<HashMap<String, u32>>>;

/// Реакция на изменившийся счётчик непрочитанного.
///
/// Две задачи:
///
/// 1. Заголовок окна показывает суммарное непрочитанное — его видно в Alt+Tab и
///    в предпросмотре панели задач, когда Prism убран под другие окна.
/// 2. О сообщениях во **втором**, не активном сейчас мессенджере идёт системное
///    уведомление: у страниц внутри WebView2 нет права показывать свои, поэтому
///    без этого закрытое в трей окно означало бы потерянные сообщения.
///
/// Условие `unread > previous` отсекает ситуации, когда страница просто
/// перерисовала заголовок: уведомления не дублируются.
fn handle_unread(app: &AppHandle, counts: &UnreadCounts, service_id: &str, unread: u32) {
    let active_service = app.state::<AppState>().read().active_service;
    let (previous, total) = {
        let mut store = counts.lock().unwrap();
        let previous = store.insert(service_id.to_string(), unread).unwrap_or(0);
        (previous, store.values().copied().sum::<u32>())
    };

    let caption = if total == 0 {
        WINDOW_TITLE.to_string()
    } else {
        format!("Prism · {total} {}", plural_new(total))
    };
    if let Some(window) = app.get_window(commands::MAIN_WINDOW) {
        let _ = window.set_title(&caption);
    }

    if unread <= previous || service_id == active_service {
        return;
    }

    #[cfg(desktop)]
    {
        let name = services::by_id(service_id)
            .map(|service| service.name)
            .unwrap_or("Prism");
        let body = format!("{unread} {}", plural_new(unread));
        // Ошибка не фатальна: на некоторых конфигурациях Windows toast-сервер
        // недоступен, но бейдж и заголовок окна работают в любом случае.
        if let Err(error) = app.notification().builder().title(name).body(body).show() {
            eprintln!("[prism] уведомление не показано: {error}");
        }
    }
}

/// Согласование числительного: 1 «новое сообщение», 3 «новых сообщения»,
/// 5 и 11 «новых сообщений».
fn plural_new(count: u32) -> &'static str {
    match (count % 100, count % 10) {
        (11..=19, _) => "новых сообщений",
        (_, 1) => "новое сообщение",
        (_, 2..=4) => "новых сообщения",
        _ => "новых сообщений",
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

/// Открывает ссылку туда, что выбрано в `links_browser`.
///
/// Значение по умолчанию — `in-app`: окно самого Prism, чтобы из приложения не
/// приходилось выходить во вкладку. `default` — системный браузер (Windows
/// выбирает его сам через ассоциации протоколов), плюс можно указать любой
/// найденный браузер.
fn open_in_browser(app: &AppHandle, url: &str) {
    let links_browser = app.state::<AppState>().read().links_browser;
    if links_browser == browser::IN_APP {
        let Ok(parsed) = url.parse::<tauri::Url>() else {
            return;
        };
        // Создание окна из обработчика WebView2 на Windows блокирует приложение
        // (известная проблема wry/WebView2), поэтому уводим его в асинк-рантайм:
        // обработчик сразу возвращается, окно появляется на нитке рантайма.
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(error) = viewer::open(&app, parsed, "") {
                let _ = app.emit(
                    "prism:status",
                    services::StatusUpdate {
                        message: error.to_string(),
                    },
                );
            }
        });
        return;
    }
    if let Err(error) = browser::open_url(app, &links_browser, url) {
        // Причина видна не только в консоли: иначе клик по ссылке выглядел бы
        // как молчаливый отказ.
        let _ = app.emit(
            "prism:status",
            services::StatusUpdate {
                message: error.to_string(),
            },
        );
    }
}

/// Грузит второй мессенджер после первой отрисовки.
///
/// Нитка, а не `async`, потому что WebView2 сам разводит по потокам: `navigate`
/// уходит в событийный цикл окна. Задержка нужна, чтобы тяжёлый старт второго
/// SPA не встал в один момент с появлением окна.
fn defer_inactive_loads(app: &AppHandle, startup: &str) {
    let app = app.clone();
    let skip = startup.to_string();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(600));
        let Some(window) = app.get_window(commands::MAIN_WINDOW) else {
            return;
        };
        for service in SERVICES {
            if service.id == skip {
                continue;
            }
            let Some(webview) = window.get_webview(service.id) else {
                continue;
            };
            // Если страница уже ушла на https — трогать не нужно (например,
            // пользователь уже переключился на этот сервис).
            let loaded = webview
                .url()
                .map(|current| current.scheme() == "https")
                .unwrap_or(false);
            if loaded {
                continue;
            }
            let Ok(url) = service.url.parse::<tauri::Url>() else {
                continue;
            };
            if let Err(error) = webview.navigate(url) {
                eprintln!(
                    "[prism] не удалось отложенно загрузить '{}': {error}",
                    service.id
                );
            }
        }
    });
}

// ------------------------- События окна -------------------------

fn setup_window_events(app: &AppHandle, window: &Window) {
    // `on_window_event` требует замыкание `'static` (оно живёт вместе с окном),
    // поэтому внутрь уходит владелка AppHandle, а не ссылка на него.
    let app = app.clone();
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
            // variant помечен non_exhaustive — нужен `..`
            WindowEvent::CloseRequested { api, .. } => {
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
        if last.elapsed() < Duration::from_millis(250) {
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
