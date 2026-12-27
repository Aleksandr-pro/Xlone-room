use crate::folder::{FolderEntry, FolderManager};
use eframe::egui::{self, Align2, Color32, FontId, RichText, Sense, Stroke};
use std::{
    io,
    path::{Path, PathBuf},
    process::Command,
};

const SIDEBAR_WIDTH: f32 = 292.0;
const CARD_WIDTH: f32 = 210.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NoticeKind {
    Success,
    Error,
    Info,
}

#[derive(Debug, Clone)]
struct Notice {
    kind: NoticeKind,
    text: String,
}

impl Notice {
    fn success(text: impl Into<String>) -> Self {
        Self {
            kind: NoticeKind::Success,
            text: text.into(),
        }
    }

    fn error(text: impl Into<String>) -> Self {
        Self {
            kind: NoticeKind::Error,
            text: text.into(),
        }
    }

    fn info(text: impl Into<String>) -> Self {
        Self {
            kind: NoticeKind::Info,
            text: text.into(),
        }
    }

    fn color(&self) -> Color32 {
        match self.kind {
            NoticeKind::Success => Color32::from_rgb(112, 220, 174),
            NoticeKind::Error => Color32::from_rgb(255, 137, 151),
            NoticeKind::Info => muted_text(),
        }
    }
}

/// Immediate-mode UI state. Filesystem operations live in `folder.rs`, so the
/// window code never has to manipulate paths directly.
pub struct HubApp {
    manager: FolderManager,
    folders: Vec<FolderEntry>,
    selected_path: Option<PathBuf>,
    root_input: String,
    new_folder_name: String,
    rename_input: String,
    search_input: String,
    notice: Option<Notice>,
}

impl HubApp {
    pub fn new() -> Self {
        let root = default_root();
        let root_input = root.display().to_string();
        let manager = FolderManager::new(root);
        let mut app = Self {
            manager,
            folders: Vec::new(),
            selected_path: None,
            root_input,
            new_folder_name: String::new(),
            rename_input: String::new(),
            search_input: String::new(),
            notice: None,
        };
        app.refresh();
        app
    }

    fn refresh(&mut self) -> bool {
        match self.manager.list_folders() {
            Ok(folders) => {
                self.folders = folders;
                let selection_is_stale = self.selected_path.as_ref().map_or(false, |selected| {
                    !self
                        .folders
                        .iter()
                        .any(|folder| folder.path.as_path() == selected.as_path())
                });
                if selection_is_stale {
                    self.selected_path = None;
                    self.rename_input.clear();
                }
                true
            }
            Err(error) => {
                self.notice = Some(Notice::error(error.to_string()));
                false
            }
        }
    }

    fn selected_folder(&self) -> Option<&FolderEntry> {
        let selected = self.selected_path.as_ref()?;
        self.folders
            .iter()
            .find(|folder| folder.path.as_path() == selected.as_path())
    }

    fn select_folder(&mut self, folder: &FolderEntry) {
        self.selected_path = Some(folder.path.clone());
        self.rename_input = folder.name.clone();
    }

    fn apply_root(&mut self) {
        let root = PathBuf::from(self.root_input.trim());
        match self.manager.set_root(root) {
            Ok(()) => {
                self.selected_path = None;
                self.rename_input.clear();
                if self.refresh() {
                    self.notice = Some(Notice::success("Рабочий каталог обновлён."));
                }
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    fn choose_root(&mut self) {
        let current = self.manager.root().to_path_buf();
        let picked = rfd::FileDialog::new()
            .set_title("Выберите каталог для папок")
            .set_directory(current)
            .pick_folder();

        if let Some(path) = picked {
            self.root_input = path.display().to_string();
            self.apply_root();
        }
    }

    fn create_folder(&mut self) {
        match self.manager.create(&self.new_folder_name) {
            Ok(entry) => {
                self.new_folder_name.clear();
                self.selected_path = Some(entry.path.clone());
                self.rename_input = entry.name.clone();
                if self.refresh() {
                    self.notice = Some(Notice::success(format!(
                        "Папка «{}» создана.",
                        entry.name
                    )));
                }
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    fn rename_selected(&mut self) {
        let Some(folder) = self.selected_folder().cloned() else {
            self.notice = Some(Notice::info("Сначала выберите папку в сетке."));
            return;
        };

        match self.manager.rename(&folder, &self.rename_input) {
            Ok(renamed) => {
                self.selected_path = Some(renamed.path.clone());
                self.rename_input = renamed.name.clone();
                if self.refresh() {
                    self.notice = Some(Notice::success(format!(
                        "Папка переименована в «{}».",
                        renamed.name
                    )));
                }
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    fn open_folder(&mut self, path: &Path) {
        match open_path(path) {
            Ok(()) => {
                self.notice = Some(Notice::info(format!("Открываем {}", path.display())));
            }
            Err(error) => {
                self.notice = Some(Notice::error(format!(
                    "Не удалось открыть каталог: {error}"
                )));
            }
        }
    }

    fn open_selected(&mut self) {
        let path = self
            .selected_folder()
            .map(|folder| folder.path.clone())
            .unwrap_or_else(|| self.manager.root().to_path_buf());
        self.open_folder(&path);
    }

    fn render_header(&self, ui: &mut egui::Ui) {
        ui.add_space(18.0);
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("xlone")
                    .size(27.0)
                    .strong()
                    .color(accent()),
            );
            ui.label(
                RichText::new("HUB")
                    .size(27.0)
                    .strong()
                    .color(primary_text()),
            );
            ui.separator();
            ui.label(
                RichText::new("FOLDER STUDIO")
                    .size(11.0)
                    .color(muted_text()),
            );
        });
        ui.add_space(5.0);
        ui.horizontal(|ui| {
            ui.add_space(2.0);
            ui.label(
                RichText::new("Порядок в папках. Красота в каждой детали.")
                    .size(12.0)
                    .color(muted_text()),
            );
        });
        ui.add_space(15.0);
    }

    fn render_sidebar(&mut self, ui: &mut egui::Ui) {
        egui::ScrollArea::vertical()
            .id_source("sidebar_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                ui.add_space(18.0);
                ui.label(section_label("РАБОЧИЙ КАТАЛОГ"));
                ui.add_space(8.0);
                let width = ui.available_width();
                ui.add(
                    egui::TextEdit::singleline(&mut self.root_input)
                        .desired_width(width)
                        .hint_text("C:\\Users\\...\\Documents"),
                );
                ui.add_space(8.0);
                if ui.button("Выбрать папку").clicked() {
                    self.choose_root();
                }
                if ui.button("Применить каталог").clicked() {
                    self.apply_root();
                }

                ui.add_space(20.0);
                ui.separator();
                ui.add_space(18.0);
                ui.label(section_label("НОВАЯ ПАПКА"));
                ui.add_space(8.0);
                ui.add(
                    egui::TextEdit::singleline(&mut self.new_folder_name)
                        .desired_width(width)
                        .hint_text("Например, Дизайн"),
                );
                ui.add_space(8.0);
                if ui
                    .add(
                        egui::Button::new("+  Создать папку")
                            .fill(accent())
                            .stroke(Stroke::new(0.0, Color32::TRANSPARENT)),
                    )
                    .clicked()
                {
                    self.create_folder();
                }

                ui.add_space(20.0);
                ui.separator();
                ui.add_space(18.0);
                ui.label(section_label("ПЕРЕИМЕНОВАТЬ"));
                ui.add_space(8.0);
                if self.selected_folder().is_some() {
                    ui.add(
                        egui::TextEdit::singleline(&mut self.rename_input)
                            .desired_width(width),
                    );
                    ui.add_space(8.0);
                    if ui.button("Сохранить название").clicked() {
                        self.rename_selected();
                    }
                } else {
                    ui.label(
                        RichText::new("Выберите папку в сетке, чтобы изменить её название.")
                            .size(11.0)
                            .color(muted_text()),
                    );
                }

                ui.add_space(20.0);
                ui.separator();
                ui.add_space(14.0);
                if ui.button("Открыть в Проводнике").clicked() {
                    self.open_selected();
                }
                if ui.button("Обновить список").clicked() {
                    if self.refresh() {
                        self.notice = Some(Notice::success("Список папок обновлён."));
                    }
                }
                ui.add_space(18.0);
            });
    }

    fn render_content(&mut self, ui: &mut egui::Ui) {
        ui.add_space(24.0);
        let folder_count = self.folders.len();
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("Мои папки")
                    .size(29.0)
                    .strong()
                    .color(primary_text()),
            );
            ui.label(
                RichText::new(format!("  {folder_count}"))
                    .size(15.0)
                    .strong()
                    .color(accent()),
            );
        });
        ui.add_space(6.0);
        ui.label(
            RichText::new("Соберите приложения в понятные группы — как на телефоне.")
                .size(13.0)
                .color(muted_text()),
        );
        ui.add_space(20.0);

        ui.horizontal(|ui| {
            ui.label(
                RichText::new("ПОИСК")
                    .size(10.0)
                    .strong()
                    .color(muted_text()),
            );
            ui.add(
                egui::TextEdit::singleline(&mut self.search_input)
                    .hint_text("Найти папку...")
                    .desired_width(290.0),
            );
        });
        ui.add_space(20.0);

        let query = self.search_input.trim().to_lowercase();
        let filtered: Vec<FolderEntry> = self
            .folders
            .iter()
            .filter(|folder| folder.name.to_lowercase().contains(&query))
            .cloned()
            .collect();

        if filtered.is_empty() {
            self.render_empty_state(ui, query.is_empty());
        } else {
            egui::ScrollArea::vertical()
                .id_source("folder_grid")
                .auto_shrink([false, false])
                .show(ui, |ui| {
                    ui.horizontal_wrapped(|ui| {
                        for folder in &filtered {
                            self.render_folder_card(ui, folder);
                        }
                    });
                });
        }
    }

    fn render_empty_state(&mut self, ui: &mut egui::Ui, no_folders: bool) {
        let mut frame = egui::Frame::none()
            .fill(panel_fill())
            .stroke(Stroke::new(1.0, border_color()))
            .rounding(18.0)
            .inner_margin(28.0);
        frame.show(ui, |ui| {
            ui.vertical_centered(|ui| {
                ui.add_space(52.0);
                ui.label(
                    RichText::new(if no_folders { "✦" } else { "⌕" })
                        .size(42.0)
                        .color(accent()),
                );
                ui.add_space(16.0);
                ui.label(
                    RichText::new(if no_folders {
                        "Здесь появятся ваши папки"
                    } else {
                        "Ничего не найдено"
                    })
                    .size(22.0)
                    .strong()
                    .color(primary_text()),
                );
                ui.add_space(8.0);
                ui.label(
                    RichText::new(if no_folders {
                        "Создайте первую папку слева — это займёт один шаг."
                    } else {
                        "Попробуйте другое название или очистите поиск."
                    })
                    .size(12.0)
                    .color(muted_text()),
                );
                ui.add_space(24.0);
            });
        });
    }

    fn render_folder_card(&mut self, ui: &mut egui::Ui, folder: &FolderEntry) {
        let is_selected = self.selected_path.as_ref() == Some(&folder.path);
        let fill = if is_selected {
            Color32::from_rgb(42, 39, 72)
        } else {
            panel_fill()
        };
        let stroke = if is_selected { accent() } else { border_color() };
        let mut frame = egui::Frame::none()
            .fill(fill)
            .stroke(Stroke::new(1.0, stroke))
            .rounding(15.0)
            .inner_margin(14.0);

        frame.show(ui, |ui| {
            ui.set_width(CARD_WIDTH);
            ui.vertical(|ui| {
                folder_badge(ui, &folder.name, is_selected);
                ui.add_space(13.0);
                let title = ui.selectable_label(
                    is_selected,
                    RichText::new(&folder.name)
                        .size(16.0)
                        .strong()
                        .color(primary_text()),
                );
                if title.clicked() {
                    self.select_folder(folder);
                }
                ui.add_space(5.0);
                ui.label(
                    RichText::new("Папка · Windows")
                        .size(11.0)
                        .color(muted_text()),
                );
                ui.add_space(15.0);
                ui.horizontal(|ui| {
                    if ui.small_button("Открыть").clicked() {
                        self.open_folder(&folder.path);
                    }
                    if ui.small_button("Изменить имя").clicked() {
                        self.select_folder(folder);
                    }
                });
            });
        });
        ui.add_space(16.0);
    }

    fn render_status(&self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.label(
                RichText::new(format!("{} папок в каталоге", self.folders.len()))
                    .size(11.0)
                    .color(muted_text()),
            );
            if let Some(notice) = &self.notice {
                ui.separator();
                ui.label(
                    RichText::new(&notice.text)
                        .size(11.0)
                        .color(notice.color()),
                );
            }
        });
    }
}

impl eframe::App for HubApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        apply_style(ctx);

        egui::TopBottomPanel::top("header").show(ctx, |ui| {
            self.render_header(ui);
        });
        egui::TopBottomPanel::bottom("status").show(ctx, |ui| {
            ui.add_space(8.0);
            self.render_status(ui);
            ui.add_space(8.0);
        });
        egui::SidePanel::left("sidebar")
            .default_width(SIDEBAR_WIDTH)
            .min_width(250.0)
            .max_width(360.0)
            .show(ctx, |ui| {
                self.render_sidebar(ui);
            });
        egui::CentralPanel::default().show(ctx, |ui| {
            self.render_content(ui);
        });
    }
}

fn default_root() -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            let profile = PathBuf::from(profile);
            let documents = profile.join("Documents");
            return if documents.is_dir() { documents } else { profile };
        }
    }

    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home);
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

#[cfg(windows)]
fn open_path(path: &Path) -> io::Result<()> {
    Command::new("explorer.exe").arg(path).spawn().map(|_| ())
}

#[cfg(not(windows))]
fn open_path(path: &Path) -> io::Result<()> {
    Command::new("xdg-open").arg(path).spawn().map(|_| ())
}

fn folder_badge(ui: &mut egui::Ui, name: &str, selected: bool) {
    let (rect, _) = ui.allocate_exact_size(egui::vec2(46.0, 46.0), Sense::hover());
    let fill = if selected {
        accent()
    } else {
        Color32::from_rgb(52, 57, 82)
    };
    ui.painter().circle_filled(rect.center(), 23.0, fill);
    let initial = name
        .chars()
        .next()
        .unwrap_or('•')
        .to_uppercase()
        .to_string();
    ui.painter().text(
        rect.center(),
        Align2::CENTER_CENTER,
        initial,
        FontId::proportional(20.0),
        Color32::WHITE,
    );
}

fn apply_style(ctx: &egui::Context) {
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
    visuals.selection.stroke = Stroke::new(1.0, accent());
    style.spacing.item_spacing = egui::vec2(10.0, 10.0);
    style.spacing.button_padding = egui::vec2(12.0, 8.0);
    ctx.set_style(style);
}

fn section_label(text: &str) -> RichText {
    RichText::new(text)
        .size(10.0)
        .strong()
        .color(muted_text())
}

fn accent() -> Color32 {
    Color32::from_rgb(139, 126, 255)
}

fn background() -> Color32 {
    Color32::from_rgb(14, 17, 27)
}

fn panel_fill() -> Color32 {
    Color32::from_rgb(23, 27, 41)
}

fn border_color() -> Color32 {
    Color32::from_rgb(48, 54, 76)
}

fn primary_text() -> Color32 {
    Color32::from_rgb(239, 241, 248)
}

fn muted_text() -> Color32 {
    Color32::from_rgb(145, 153, 177)
}
