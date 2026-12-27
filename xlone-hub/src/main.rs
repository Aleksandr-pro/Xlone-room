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
    if arguments.iter().any(|argument| argument == "--install") {
        return Startup::Install;
    }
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
    // A normal, opaque modal window. There is no transparent always-on-top
    // desktop overlay and no background helper process.
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Xlone")
            .with_inner_size([760.0, 560.0])
            .with_min_inner_size([600.0, 440.0])
            .with_resizable(true)
            .with_decorations(true)
            .with_always_on_top()
            .with_taskbar(true)
            .with_active(true),
        ..Default::default()
    };

    eframe::run_native(
        "Xlone",
        options,
        Box::new(move |creation_context| {
            fonts::install(&creation_context.egui_ctx);
            Box::new(HubApp::new(startup))
        }),
    )
}
