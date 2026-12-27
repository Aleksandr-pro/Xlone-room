//! Команды Tauri — мост между стеклянным интерфейсом и оконным менеджером.
//!
//! Соглашение об именах: Tauri v2 по умолчанию использует snake_case для имени
//! команды и camelCase для ключей аргументов, поэтому из JS они вызываются как
//! `invoke('switch_service', { service: 'telegram' })`.

use crate::app_state::AppState;
use crate::browser;
use crate::layout;
use crate::services::{self, BoolUpdate, ExternalUpdate, ServiceUpdate, StatusUpdate};
use crate::settings::{self, Settings};
use crate::viewer;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, Window};

/// Label главного окна — он же label webview интерфейса (см. `create_ui_webview`).
pub const MAIN_WINDOW: &str = "main";

/// Возвращает главное окно.
///
/// Важная деталь: используется `Manager::get_window`, а не
/// `get_webview_window`. Второе возвращает окно только пока в нём состоит
/// единственный webview с тем же label, а у Prism в окне «main» живут ещё
/// дочерние webview мессенджеров — такое окно помечается как «не webview-окно»
/// и вернуть его через `get_webview_window` нельзя.
pub fn main_window(app: &AppHandle) -> Result<Window, String> {
    app.get_window(MAIN_WINDOW)
        .ok_or_else(|| "Главное окно не найдено".to_string())
}

/// True, если label принадлежит одному из сервисов.
///
/// Нужно, чтобы операции «спрятать всё лишнее» не задевали webview самого
/// интерфейса: он создаётся с label, равным label окна («main»), и обязан
/// оставаться видимым всегда — иначе на экране осталось бы пустое окно.
pub fn is_service_webview(label: &str) -> bool {
    services::by_id(label).is_some()
}

/// Ищет дочерний webview по label сервиса.
///
/// Webview интерфейса намеренно недоступен: его label совпадает с label окна,
/// и команды должны управлять только мессенджерами.
pub fn find_webview(window: &Window, label: &str) -> Option<tauri::Webview> {
    if !is_service_webview(label) {
        return None;
    }
    window
        .webviews()
        .into_iter()
        .find(|webview| webview.label() == label)
}

/// Делает сервис активным.
///
/// Два режима (настройка «Где открывать мессенджер»):
///
/// * встроенный — webview сервиса показывается, остальные прячутся; переключение
///   не перезагружает страницу, поэтому черновики и прокрутка остаются;
/// * в браузере — webview прячутся все, а мессенджер поднимается окном
///   выбранного браузера на отдельном профиле (`browser::open_service`).
pub fn activate_service(app: &AppHandle, state: &AppState, service_id: &str) -> Result<(), String> {
    let service =
        services::by_id(service_id).ok_or_else(|| format!("Неизвестный сервис: {service_id}"))?;
    let window = main_window(app)?;
    let (mini, in_browser) = {
        let settings = state.read();
        (settings.mini, settings.opens_in_browser())
    };

    // Выбор запоминаем в любом режиме: в браузерном своего webview может и не быть.
    state.update(|settings| settings.active_service = service.id.to_string());
    let _ = window.emit(
        "prism:service",
        ServiceUpdate {
            service: service.id.to_string(),
        },
    );

    if in_browser {
        for webview in window.webviews() {
            if is_service_webview(webview.label()) {
                let _ = webview.hide();
            }
        }
        return open_in_browser(app, state, &window, service);
    }

    let mut found = false;
    for webview in window.webviews() {
        // Webview интерфейса (label совпадает с label окна) не трогаем.
        if !is_service_webview(webview.label()) {
            continue;
        }
        if webview.label() == service.id {
            ensure_loaded(&webview, service);
            layout::apply_webview_bounds(&webview, &window, mini)?;
            webview.show().map_err(|error| error.to_string())?;
            // Фокус сразу уходит в страницу: можно печатать без первого клика.
            let _ = webview.set_focus();
            found = true;
        } else {
            let _ = webview.hide();
        }
    }
    if !found {
        return Err(format!(
            "Webview сервиса «{}» не найден — перезапустите Prism",
            service.name
        ));
    }
    Ok(())
}

/// Открывает активный мессенджер в выбранном браузере и сообщает результат.
///
/// Ошибку не возвращаем: окно Prism при этом живёт дальше, а причину интерфейс
/// показывает из события `prism:external` (там же подсказка «выбрать другой
/// браузер»). Иначе переключение на недоступный браузер выглядело бы зависанием.
fn open_in_browser(
    app: &AppHandle,
    state: &AppState,
    window: &Window,
    service: &'static services::Service,
) -> Result<(), String> {
    let browser_id = state.read().messenger_browser.clone();
    let name = browser::label(app, &browser_id);
    let result = browser::open_service(app, &browser_id, service.url, service.id);
    let error = match &result {
        Ok(()) => None,
        Err(error) => Some(error.clone()),
    };
    state.update(|settings| settings.browser_error = error.clone());

    if error.is_none() {
        let _ = window.set_title(&format!("Prism — {} · {name}", service.name));
    }

    let _ = window.emit(
        "prism:external",
        ExternalUpdate {
            service: service.id.to_string(),
            browser: name,
            opened: error.is_none(),
            error,
        },
    );
    Ok(())
}

/// Грузит сервис, если webview ещё стоит на служебной странице.
///
/// Неактивные мессенджеры стартуют локальной `blank.html` и уходят на сайт
/// позже (см. `defer_inactive_loads` в `main.rs`), но переключиться или
/// перезагрузить сервис можно и до этого момента.
fn ensure_loaded(webview: &tauri::Webview, service: &'static services::Service) {
    let loaded = webview
        .url()
        .map(|current| current.scheme() == "https")
        .unwrap_or(false);
    if loaded {
        return;
    }
    if let Ok(url) = service.url.parse::<tauri::Url>() {
        let _ = webview.navigate(url);
    }
}

/// Реальный браузер из списка найденных (без служебных значений).
fn real_browser(app: &AppHandle, id: &str) -> bool {
    browser::list(app)
        .iter()
        .any(|info| info.id == id && info.path.is_some())
}

/// Чем можно открывать мессенджер: webview внутри Prism или реальный браузер.
fn messenger_available(app: &AppHandle, id: &str) -> bool {
    id == browser::EMBEDDED || real_browser(app, id)
}

/// Чем можно открывать ссылки: окно приложения, системный браузер или реальный.
fn links_available(app: &AppHandle, id: &str) -> bool {
    id == browser::IN_APP || id == browser::SYSTEM_DEFAULT || real_browser(app, id)
}

// ---------------- Команды, доступные из интерфейса ----------------

/// Ответ команды `get_state`.
///
/// Настройки лежат в файле, а `hotkey_conflicts` — диагноз текущего запуска,
/// поэтому в `Settings` он помечен `serde(skip)` и на диск не попадает. Здесь
/// поля объединяются в один плоский объект: интерфейс читает всё из одного
/// вызова (`settings.active_service`, `settings.hotkey_conflicts`, …).
#[derive(Serialize)]
pub struct StateView {
    #[serde(flatten)]
    pub settings: Settings,
    pub hotkey_conflicts: Vec<String>,
    pub browser_error: Option<String>,
    /// Версия сборки: по ней видно, какой именно Prism установлен. Без неё
    /// «ничего не поменялось» невозможно отличить от «не тот билд».
    pub version: &'static str,
}

/// Текущее состояние приложения — читается при загрузке UI.
#[tauri::command]
pub fn get_state(state: State<'_, AppState>) -> StateView {
    let settings = state.read();
    StateView {
        hotkey_conflicts: settings.hotkey_conflicts.clone(),
        browser_error: settings.browser_error.clone(),
        version: env!("CARGO_PKG_VERSION"),
        settings,
    }
}

/// Завершает первое знакомство: запоминает флаг и показывает мессенджеры.
#[tauri::command]
pub fn welcome_done(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let active = state.read().active_service.clone();
    state.update(|settings| settings.welcome_seen = true);
    activate_service(&app, &state, &active)
}

/// Переключает активный мессенджер.
#[tauri::command]
pub fn switch_service(
    app: AppHandle,
    state: State<'_, AppState>,
    service: String,
) -> Result<(), String> {
    if !state.read().welcome_seen {
        return Err("Сначала завершите знакомство".to_string());
    }
    activate_service(&app, &state, &service)
}

/// Компактная боковая панель.
#[tauri::command]
pub fn set_mini(app: AppHandle, state: State<'_, AppState>, mini: bool) -> Result<(), String> {
    let window = main_window(&app)?;
    let (active, in_browser) = {
        let settings = state.read();
        (settings.active_service.clone(), settings.opens_in_browser())
    };
    state.update(|settings| settings.mini = mini);
    if !in_browser {
        if let Some(webview) = find_webview(&window, &active) {
            layout::apply_webview_bounds(&webview, &window, mini)?;
        }
    }
    let _ = window.emit("prism:mini", BoolUpdate { value: mini });
    Ok(())
}

/// Режим «поверх всех окон».
#[tauri::command]
pub fn set_always_on_top(
    app: AppHandle,
    state: State<'_, AppState>,
    value: bool,
) -> Result<(), String> {
    let window = main_window(&app)?;
    window
        .set_always_on_top(value)
        .map_err(|error| error.to_string())?;
    state.update(|settings| settings.always_on_top = value);
    let _ = window.emit("prism:top", BoolUpdate { value });
    Ok(())
}

/// Перезагружает страницу сервиса (или активного, если сервис не передан).
#[tauri::command]
pub fn reload_service(
    app: AppHandle,
    state: State<'_, AppState>,
    service: Option<String>,
) -> Result<(), String> {
    let service_id = service.unwrap_or_else(|| state.read().active_service.clone());
    let window = main_window(&app)?;
    let webview = find_webview(&window, &service_id).ok_or("Сервис не найден")?;
    if let Some(service) = services::by_id(&service_id) {
        ensure_loaded(&webview, service);
    }
    webview.reload().map_err(|error| error.to_string())?;
    let _ = window.emit(
        "prism:status",
        StatusUpdate {
            message: "Страница перезагружена".to_string(),
        },
    );
    Ok(())
}

/// Полностью сбрасывает сессию сервиса: очищает хранилища и перезагружает
/// страницу, после чего нужно войти заново.
#[tauri::command]
pub fn reset_session(app: AppHandle, service: String) -> Result<(), String> {
    let window = main_window(&app)?;
    let webview = find_webview(&window, &service).ok_or("Сервис не найден")?;
    webview
        .eval(services::RESET_SCRIPT)
        .map_err(|error| error.to_string())?;
    let name = services::by_id(&service)
        .map(|service| service.name)
        .unwrap_or("сервиса");
    let _ = window.emit(
        "prism:status",
        StatusUpdate {
            message: format!("Сессия «{name}» сброшена"),
        },
    );
    Ok(())
}

/// Прячет или показывает активный webview.
///
/// Нужно для модальных слоёв интерфейса: командная палитра рисуется в
/// родительском окне, поэтому, пока она открыта, дочерний webview скрывают,
/// чтобы он не перекрывал палитру.
#[tauri::command]
pub fn set_stage_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), String> {
    let window = main_window(&app)?;
    let (active, in_browser) = {
        let settings = state.read();
        (settings.active_service.clone(), settings.opens_in_browser())
    };
    if in_browser {
        // Мессенджер живёт в браузере: webview скрыты всегда, иначе они закрыли бы
        // панель настроек и карточку режима.
        for webview in window.webviews() {
            if is_service_webview(webview.label()) {
                let _ = webview.hide();
            }
        }
        return Ok(());
    }
    let webview = find_webview(&window, &active).ok_or("Сервис не найден")?;
    if enabled {
        let mini = state.read().mini;
        layout::apply_webview_bounds(&webview, &window, mini)?;
        webview.show().map_err(|error| error.to_string())?;
        let _ = webview.set_focus();
    } else {
        webview.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// Возвращает фокус активному мессенджеру (после закрытия палитры).
#[tauri::command]
pub fn focus_stage(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let window = main_window(&app)?;
    let (active, in_browser) = {
        let settings = state.read();
        (settings.active_service.clone(), settings.opens_in_browser())
    };
    if in_browser {
        // Фокус отдаём окну Prism: переписка сейчас в браузере.
        return window.set_focus().map_err(|error| error.to_string());
    }
    let webview = find_webview(&window, &active).ok_or("Сервис не найден")?;
    webview.set_focus().map_err(|error| error.to_string())
}

/// Сворачивает окно.
#[tauri::command]
pub fn minimize(app: AppHandle) -> Result<(), String> {
    main_window(&app)?
        .minimize()
        .map_err(|error| error.to_string())
}

/// Разворачивает / сворачивает окно в максимальный размер.
#[tauri::command]
pub fn toggle_maximize(app: AppHandle) -> Result<(), String> {
    let window = main_window(&app)?;
    if window.is_maximized().map_err(|error| error.to_string())? {
        window.unmaximize().map_err(|error| error.to_string())
    } else {
        window.maximize().map_err(|error| error.to_string())
    }
}

/// Закрытие окна: Prism не выходит, а прячет окно в системный трей.
#[tauri::command]
pub fn close_app(app: AppHandle) -> Result<(), String> {
    if let Ok(window) = main_window(&app) {
        let _ = window.hide();
    }
    Ok(())
}

/// Полный выход из приложения.
#[tauri::command]
pub fn quit_app(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.save();
    app.exit(0);
    Ok(())
}

// ---------------- Команды настроек браузера ----------------

/// Список браузеров, найденных в системе (+ встроенный просмотрщик).
#[tauri::command]
pub fn get_browsers(app: AppHandle) -> Vec<browser::BrowserInfo> {
    browser::list(&app)
}

/// Чем открывать мессенджер: `embedded` или id браузера.
///
/// Применяется сразу: сервис переезжает в выбранный браузер (или обратно в окно
/// Prism) без перезапуска — webview никуда не деваются, а браузер получает своё
/// окно на своём профиле.
#[tauri::command]
pub fn set_messenger_browser(
    app: AppHandle,
    state: State<'_, AppState>,
    browser_id: String,
) -> Result<(), String> {
    if !messenger_available(&app, &browser_id) {
        return Err(format!("Браузер «{browser_id}» не найден"));
    }
    let (welcome_seen, active) = {
        let settings = state.read();
        (settings.welcome_seen, settings.active_service.clone())
    };
    state.update(|settings| settings.messenger_browser = browser_id.clone());

    if welcome_seen {
        // Переезд мгновенный: сервис открывается в новом месте, а результат
        // интерфейс узнаёт из `prism:external` / `prism:service`.
        activate_service(&app, &state, &active)?;
        return Ok(());
    }

    // Знакомство ещё не пройдено — просто подсказываем, что будет после.
    let message = format!(
        "Мессенджер будет открываться: {}",
        browser::label(&app, &browser_id)
    );
    let _ = main_window(&app)?.emit("prism:status", StatusUpdate { message });
    Ok(())
}

/// Чем открывать ссылки из чатов: `default` (системный) или id браузера.
#[tauri::command]
pub fn set_links_browser(
    app: AppHandle,
    state: State<'_, AppState>,
    browser_id: String,
) -> Result<(), String> {
    if !links_available(&app, &browser_id) {
        return Err(format!("Браузер «{browser_id}» не найден"));
    }
    state.update(|settings| settings.links_browser = browser_id.clone());
    let message = format!(
        "Ссылки будут открываться: {}",
        browser::label(&app, &browser_id)
    );
    let _ = app.emit("prism:status", StatusUpdate { message });
    Ok(())
}

/// Что открывать при запуске: `last` | `whatsapp` | `telegram`.
#[tauri::command]
pub fn set_startup(state: State<'_, AppState>, service: String) -> Result<(), String> {
    if !matches!(
        service.as_str(),
        settings::STARTUP_LAST | settings::STARTUP_WHATSAPP | settings::STARTUP_TELEGRAM
    ) {
        return Err(format!("Неизвестный вариант запуска: {service}"));
    }
    state.update(|settings| settings.startup = service);
    Ok(())
}

/// Повторяет попытку открыть браузер (кнопка в панели-подсказке).
#[tauri::command]
pub fn retry_browser(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if !state.read().welcome_seen {
        return Err("Сначала завершите знакомство".to_string());
    }
    let active = state.read().active_service.clone();
    activate_service(&app, &state, &active)
}

// ---------------- Команды окон просмотра ----------------

/// Открытые окна просмотра (ссылки, которые держит Prism).
#[tauri::command]
pub fn get_viewers(app: AppHandle) -> Vec<viewer::ViewerInfo> {
    viewer::list(&app)
}

/// Показывает окно и забирает фокус в него.
#[tauri::command]
pub fn focus_viewer(app: AppHandle, label: String) -> Result<(), String> {
    viewer::focus(&app, &label)
}

/// Закрывает одно окно.
#[tauri::command]
pub fn close_viewer(app: AppHandle, label: String) -> Result<(), String> {
    viewer::close(&app, &label)
}

/// Закрывает сразу все окна просмотра; возвращает число закрытых.
#[tauri::command]
pub fn close_viewers(app: AppHandle) -> usize {
    let closed = viewer::close_all(&app);
    if closed > 0 {
        let _ = app.emit(
            "prism:status",
            StatusUpdate {
                message: format!("Закрыто окон: {closed}"),
            },
        );
    }
    closed
}

// ---------------- Режим «только чаты» ----------------

/// Включает или выключает режим «только чаты» — без перезагрузки страниц.
///
/// Скрипт `services::CHATS_ONLY_JS` уже стоит на обеих страницах (он приходит
/// как initialization script), поэтому достаточно вызвать его переключатель:
/// выключение возвращает все скрытые элементы на место, включение пересканирует
/// навигацию заново.
#[tauri::command]
pub fn set_chats_only(
    app: AppHandle,
    state: State<'_, AppState>,
    value: bool,
) -> Result<(), String> {
    state.update(|settings| settings.chats_only = value);
    let window = main_window(&app)?;
    let script = services::chats_only_sync(value);
    for webview in window.webviews() {
        if is_service_webview(webview.label()) {
            let _ = webview.eval(&script);
        }
    }
    let _ = window.emit(
        "prism:status",
        StatusUpdate {
            message: if value {
                "Только чаты: включено".to_string()
            } else {
                "Только чаты: выключено".to_string()
            },
        },
    );
    Ok(())
}

/// Просит страницы мессенджеров отчитаться о режиме «только чаты».
///
/// Ответ приходит не возвращаемым значением (eval не отдаёт результат), а
/// навигацией на служебный хост, которую перехватывает `on_navigation` и
/// превращает в событие `prism:diag`. Если события нет — значит скрипт на
/// странице не выполнился, и это уже диагностика самой инъекции.
#[tauri::command]
pub fn diag_chats(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let window = main_window(&app)?;
    let enabled = state.read().chats_only;
    let sync = services::chats_only_sync(enabled);
    for webview in window.webviews() {
        if !is_service_webview(webview.label()) {
            continue;
        }
        // Сначала сверяем флаг (страница могла быть перезагружена), потом просим
        // отчёт — иначе счётчик скрытых элементов будет вчерашним.
        let _ = webview.eval(&sync);
        let _ = webview.eval("window.__prismChatsOnlyReport && window.__prismChatsOnlyReport();");
    }
    Ok(())
}
