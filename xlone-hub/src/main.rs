mod app;
mod folder;
mod platform;
mod theme;
mod views;

use app::HubApp;
use eframe::egui;

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1120.0, 720.0])
            .with_min_inner_size([900.0, 600.0]),
        ..Default::default()
    };

    eframe::run_native(
        "Xlone Hub — Desktop Folders",
        options,
        Box::new(|_creation_context| Box::new(HubApp::new())),
    )
}
