use crate::folder::FolderLabel;
use eframe::egui::{self, Color32, Stroke};

pub fn accent() -> Color32 {
    Color32::from_rgb(139, 126, 255)
}

pub fn background() -> Color32 {
    Color32::from_rgb(14, 18, 29)
}

pub fn panel_fill() -> Color32 {
    Color32::from_rgb(27, 32, 48)
}

/// Opaque modal surface with a subtle animated highlight. This is a normal
/// window, not a permanent transparent desktop overlay.
pub fn modal_fill(opacity: f32) -> Color32 {
    let opacity = opacity.clamp(0.0, 1.0);
    Color32::from_rgba_unmultiplied(
        20,
        25,
        40,
        (225.0 + 30.0 * opacity).round() as u8,
    )
}

pub fn modal_border(opacity: f32) -> Color32 {
    let opacity = opacity.clamp(0.0, 1.0);
    Color32::from_rgba_unmultiplied(
        139,
        126,
        255,
        (80.0 + 70.0 * opacity).round() as u8,
    )
}

pub fn empty_slot_fill() -> Color32 {
    Color32::from_rgb(20, 25, 39)
}

pub fn border_color() -> Color32 {
    Color32::from_rgb(48, 54, 76)
}

pub fn primary_text() -> Color32 {
    Color32::from_rgb(239, 241, 248)
}

pub fn muted_text() -> Color32 {
    Color32::from_rgb(145, 153, 177)
}

pub fn success_text() -> Color32 {
    Color32::from_rgb(112, 220, 174)
}

pub fn error_text() -> Color32 {
    Color32::from_rgb(255, 137, 151)
}

pub fn label_color(label: FolderLabel) -> Color32 {
    match label {
        FolderLabel::Violet => Color32::from_rgb(139, 126, 255),
        FolderLabel::Blue => Color32::from_rgb(96, 165, 250),
        FolderLabel::Green => Color32::from_rgb(52, 211, 153),
        FolderLabel::Orange => Color32::from_rgb(251, 146, 60),
        FolderLabel::Pink => Color32::from_rgb(244, 114, 182),
        FolderLabel::Slate => Color32::from_rgb(148, 163, 184),
    }
}

pub fn label_name(label: FolderLabel) -> &'static str {
    match label {
        FolderLabel::Violet => "Фиолетовая",
        FolderLabel::Blue => "Синяя",
        FolderLabel::Green => "Зелёная",
        FolderLabel::Orange => "Оранжевая",
        FolderLabel::Pink => "Розовая",
        FolderLabel::Slate => "Серая",
    }
}

pub fn apply_style(ctx: &egui::Context) {
    let mut style = (*ctx.style()).clone();
    style.visuals = egui::Visuals::dark();
    let visuals = &mut style.visuals;
    visuals.panel_fill = background();
    visuals.window_fill = panel_fill();
    visuals.faint_bg_color = panel_fill();
    visuals.extreme_bg_color = background();
    visuals.widgets.noninteractive.bg_fill = panel_fill();
    visuals.widgets.inactive.bg_fill = Color32::from_rgb(36, 40, 58);
    visuals.widgets.hovered.bg_fill = Color32::from_rgb(48, 53, 76);
    visuals.widgets.active.bg_fill = Color32::from_rgb(62, 65, 92);
    visuals.selection.bg_fill = accent();
    visuals.selection.stroke = Stroke::new(1.0_f32, accent());
    style.spacing.item_spacing = egui::vec2(10.0, 10.0);
    style.spacing.button_padding = egui::vec2(12.0, 8.0);
    ctx.set_style(style);
}
