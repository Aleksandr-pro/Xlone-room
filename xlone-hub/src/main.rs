mod app;
mod folder;
mod fonts;
mod platform;
mod theme;
mod views;

use app::{HubApp, Startup};
use eframe::egui;
use std::path::PathBuf;

fn startup() -> Startup {
    let arguments: Vec<std::ffi::OsString> = std::env::args_os().skip(1).collect();
    if arguments.iter().any(|argument| argument == "--create-area") {
        return Startup::CreateArea;
    }
    if arguments.iter().any(|argument| argument == "--open-areas") {
        return Startup::OpenAreas;
    }
    if let Some(index) = arguments
        .iter()
        .position(|argument| argument == "--open-area")
    {
        if let Some(path) = arguments.get(index + 1) {
            return Startup::OpenArea(PathBuf::from(path));
        }
    }
    Startup::Auto
}

fn main() -> eframe::Result<()> {
    let startup = startup();
    // The only window is the floating island itself. It is borderless,
    // transparent outside its rounded surface, always on top, and has no
    // taskbar entry. Areas open inside it instead of opening dialogs.
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Xlone Island")
            .with_inner_size([780.0, 260.0])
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
        "Xlone Island",
        options,
        Box::new(move |creation_context| {
            fonts::install(&creation_context.egui_ctx);
            Box::new(HubApp::new(startup))
        }),
    )
}
