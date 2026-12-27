//! Геометрия stage: правильное положение дочернего webview мессенджера.
//!
//! Дочерний webview позиционируется логическими координатами относительно
//! клиентской области родительского окна. Поэтому при любом изменении размера,
//! DPI или ширины боковой панели его нужно пересчитывать — здесь эта логика
//! собрана в одном месте.

use tauri::{LogicalPosition, LogicalSize, Webview, Window};

/// Высота кастомного тайтлбара (в логических пикселях).
pub const TITLEBAR_HEIGHT: f64 = 46.0;
/// Ширина боковой панели в обычном режиме.
pub const SIDEBAR_EXPANDED: f64 = 84.0;
/// Ширина боковой панели в компактном режиме.
pub const SIDEBAR_MINI: f64 = 54.0;

pub fn sidebar_width(mini: bool) -> f64 {
    if mini {
        SIDEBAR_MINI
    } else {
        SIDEBAR_EXPANDED
    }
}

/// Возвращает позицию и размер области контента в логических пикселях.
///
/// `dpi::LogicalPosition`/`LogicalSize` — структуры с параметром типа
/// (`<P: Pixel>`), в позиции типа его нужно указывать явно: в выражениях вроде
/// `LogicalPosition::new(..)` параметр выводится сам.
pub fn content_bounds(
    inner_width: f64,
    inner_height: f64,
    mini: bool,
) -> (LogicalPosition<f64>, LogicalSize<f64>) {
    let x = sidebar_width(mini);
    let y = TITLEBAR_HEIGHT;
    let width = (inner_width - x).max(64.0);
    let height = (inner_height - y).max(64.0);
    (LogicalPosition::new(x, y), LogicalSize::new(width, height))
}

/// Применяет актуальную геометрию к дочернему webview.
pub fn apply_webview_bounds(webview: &Webview, window: &Window, mini: bool) -> Result<(), String> {
    let size = window.inner_size().map_err(|error| error.to_string())?;
    let scale = window
        .scale_factor()
        .map_err(|error| error.to_string())?
        .max(f64::EPSILON);
    let (position, size) =
        content_bounds(size.width as f64 / scale, size.height as f64 / scale, mini);
    webview
        .set_position(position)
        .map_err(|error| error.to_string())?;
    webview.set_size(size).map_err(|error| error.to_string())?;
    Ok(())
}
