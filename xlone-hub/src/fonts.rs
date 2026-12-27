use eframe::egui;

/// Use the fonts already installed with Windows instead of embedding the
/// large fallback font set in the executable. Segoe UI includes Latin and
/// Cyrillic; the emoji and symbol fonts cover the decorative characters.
#[cfg(windows)]
pub fn install(ctx: &egui::Context) {
    let font_directory = std::env::var_os("WINDIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from(r"C:\Windows"))
        .join("Fonts");

    let mut definitions = egui::FontDefinitions::empty();
    let mut families = Vec::new();

    // The first font is the primary one. Later fonts are fallbacks for glyphs
    // that are not present in Segoe UI.
    for (file_name, font_name) in [
        ("segoeui.ttf", "Xlone UI"),
        ("arial.ttf", "Xlone UI Fallback"),
        ("seguiemj.ttf", "Xlone Emoji"),
        ("seguisym.ttf", "Xlone Symbols"),
    ] {
        if let Ok(data) = std::fs::read(font_directory.join(file_name)) {
            definitions.font_data.insert(
                font_name.to_owned(),
                egui::FontData::from_owned(data),
            );
            families.push(font_name.to_owned());
        }
    }

    if families.is_empty() {
        // Windows installations normally always provide segoeui.ttf. Keep the
        // application startable even on a heavily customized installation.
        return;
    }

    definitions
        .families
        .insert(egui::FontFamily::Proportional, families.clone());
    definitions
        .families
        .insert(egui::FontFamily::Monospace, families);
    ctx.set_fonts(definitions);
}

/// Non-Windows development builds enable egui's default fonts in Cargo.toml.
#[cfg(not(windows))]
pub fn install(_ctx: &egui::Context) {}
