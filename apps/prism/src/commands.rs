//! Команды Tauri — мост между стеклянным интерфейсом и оконным менеджером.
//!
//! Соглашение об именах: Tauri v2 по умолчанию использует snake_case для имени
//! команды и camelCase для ключей аргументов, поэтому из JS они вызываются как
//! `invoke('switch_service', { service: 'telegram' })`.

use crate::app_state::AppState;
use crate::layout;
use crate::services::{self, BoolUpdate, ServiceUpdate, StatusUpdate};
use crate::settings::Settings;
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

/// Делает сервис активным: прячет остальные webview, показывает и подгоняет
/// геометрию выбранного, запоминает выбор.
pub fn activate_service(app: &AppHandle, state: &AppState, service_id: &str) -> Result<(), String> {
    let service =
        services::by_id(service_id).ok_or_else(|| format!("Неизвестный сервис: {service_id}"))?;
    let window = main_window(app)?;
    let mini = state.read().mini;

    let mut found = false;
    for webview in window.webviews() {
        // Webview интерфейса (label совпадает с label окна) не трогаем.
        if !is_service_webview(webview.label()) {
            continue;
        }
        if webview.label() == service.id {
            layout::apply_webview_bounds(&webview, &window, mini)?;
            webview.show().map_err(|error| error.to_string())?;
            found = true;
        } else {
            let _ = webview.hide();
        }
    }
    if !found {
        return Err(format!("Webview сервиса «{}» не найден", service.name));
    }

    state.update(|settings| settings.active_service = service.id.to_string());
    let _ = window.emit(
        "prism:service",
        ServiceUpdate {
            service: service.id.to_string(),
        },
    );
    Ok(())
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
}

/// Текущее состояние приложения — читается при загрузке UI.
#[tauri::command]
pub fn get_state(state: State<'_, AppState>) -> StateView {
    let settings = state.read();
    StateView {
        hotkey_conflicts: settings.hotkey_conflicts.clone(),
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
    let active = state.read().active_service.clone();
    state.update(|settings| settings.mini = mini);
    if let Some(webview) = find_webview(&window, &active) {
        layout::apply_webview_bounds(&webview, &window, mini)?;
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
    let active = state.read().active_service.clone();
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
    let active = state.read().active_service.clone();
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
