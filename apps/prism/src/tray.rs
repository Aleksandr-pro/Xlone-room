//! Системный трей: Prism всегда под рукой и не теряет сообщения,
//! когда окно закрыто (окно скрывается, процесс продолжает работать).

use crate::app_state::AppState;
use crate::commands::{activate_service, MAIN_WINDOW};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

pub fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let show_hide = MenuItem::with_id(app, "toggle", "Показать / Скрыть", true, None::<&str>)?;
    let whatsapp = MenuItem::with_id(app, "whatsapp", "WhatsApp", true, None::<&str>)?;
    let telegram = MenuItem::with_id(app, "telegram", "Telegram", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;

    let menu = Menu::new(app)?;
    menu.append(&show_hide)?;
    menu.append(&separator)?;
    menu.append(&whatsapp)?;
    menu.append(&telegram)?;
    menu.append(&separator)?;
    menu.append(&quit)?;

    let icon = Image::from_bytes(include_bytes!("../icons/32x32.png"))?;

    TrayIconBuilder::with_id("prism-tray")
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" => {
                if let Some(window) = app.get_window(MAIN_WINDOW) {
                    toggle_visible(&window);
                }
            }
            "whatsapp" | "telegram" => {
                let service = event.id().as_ref().to_string();
                if let Some(window) = app.get_window(MAIN_WINDOW) {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                let state = app.state::<AppState>();
                let _ = activate_service(app, &state, &service);
            }
            "quit" => {
                app.state::<AppState>().save();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // Левый клик по иконке в трее — показать/скрыть окно.
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if let Some(window) = tray.app_handle().get_window(MAIN_WINDOW) {
                    toggle_visible(&window);
                }
            }
        })
        .build(app)?;

    Ok(())
}

fn toggle_visible(window: &tauri::Window) {
    match window.is_visible() {
        Ok(true) => {
            let _ = window.hide();
        }
        _ => {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
}
