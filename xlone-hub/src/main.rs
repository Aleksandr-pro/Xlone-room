mod app;
mod folder;
mod fonts;
mod platform;
mod theme;
mod views;

use app::HubApp;
use eframe::egui;

fn main() -> eframe::Result<()> {
    // The Windows Desktop context menu starts the same overlay with an
    // internal argument. The user only right-clicks; no terminal is needed.
    let create_area = std::env::args().any(|argument| argument == "--create-area");

    // This is a desktop widget, not a separate catalog window: a borderless,
    // transparent, always-on-top overlay with a draggable header.
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Xlone Desktop")
            .with_inner_size([820.0, 560.0])
            .with_position([24.0, 24.0])
            .with_decorations(false)
            .with_resizable(false)
            .with_transparent(true)
            .with_always_on_top()
            .with_taskbar(false)
            .with_active(true),
        ..Default::default()
    };

    eframe::run_native(
        "Xlone Desktop — Widget",
        options,
        Box::new(move |creation_context| {
            fonts::install(&creation_context.egui_ctx);
            Box::new(HubApp::new_with_create_area(create_area))
        }),
    )
}
