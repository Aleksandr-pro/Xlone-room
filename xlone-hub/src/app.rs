use crate::{
    folder::{FolderEntry, FolderItem, FolderLabel, FolderManager, MAX_ITEMS},
    platform,
};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NoticeKind {
    Success,
    Error,
    Info,
}

#[derive(Debug, Clone)]
pub(crate) struct Notice {
    pub kind: NoticeKind,
    pub text: String,
}

impl Notice {
    pub fn success(text: impl Into<String>) -> Self {
        Self {
            kind: NoticeKind::Success,
            text: text.into(),
        }
    }

    pub fn error(text: impl Into<String>) -> Self {
        Self {
            kind: NoticeKind::Error,
            text: text.into(),
        }
    }

    pub fn info(text: impl Into<String>) -> Self {
        Self {
            kind: NoticeKind::Info,
            text: text.into(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum View {
    Desktop,
    Folder,
}

#[derive(Debug, Clone)]
pub(crate) struct FolderCard {
    pub folder: FolderEntry,
    pub label: FolderLabel,
    pub items: Vec<FolderItem>,
}

/// Application state and actions. Rendering is split into `views.rs` so the
/// state machine stays readable and independent from layout code.
pub struct HubApp {
    pub(crate) manager: FolderManager,
    pub(crate) folders: Vec<FolderCard>,
    pub(crate) selected_path: Option<PathBuf>,
    pub(crate) view: View,
    pub(crate) root_input: String,
    pub(crate) new_folder_name: String,
    pub(crate) rename_input: String,
    pub(crate) search_input: String,
    pub(crate) show_new_folder: bool,
    pub(crate) show_settings: bool,
    pub(crate) notice: Option<Notice>,
    /// 0 = closed, 1 = fully open. Driven by egui's animation clock.
    pub(crate) panel_animation: f32,
}

impl HubApp {
    pub fn new() -> Self {
        Self::new_with_create_area(false)
    }

    pub fn new_with_create_area(create_area: bool) -> Self {
        let root = default_root();
        let root_input = root.display().to_string();
        let manager = FolderManager::new(root);
        let mut app = Self {
            manager,
            folders: Vec::new(),
            selected_path: None,
            view: View::Desktop,
            root_input,
            new_folder_name: String::new(),
            rename_input: String::new(),
            search_input: String::new(),
            show_new_folder: false,
            show_settings: false,
            notice: None,
            panel_animation: 0.0,
        };
        if let Err(error) = platform::register_desktop_context_menu() {
            app.notice = Some(Notice::error(format!(
                "Не удалось зарегистрировать правый клик: {error}"
            )));
        }
        app.refresh();
        if create_area {
            app.open_new_folder_dialog();
        }
        app
    }

    pub(crate) fn refresh(&mut self) -> bool {
        let entries = match self.manager.list_folders() {
            Ok(entries) => entries,
            Err(error) => {
                self.notice = Some(Notice::error(error.to_string()));
                return false;
            }
        };

        let mut cards = Vec::new();
        for folder in entries {
            let label = self.manager.label(&folder).unwrap_or(FolderLabel::Violet);
            let items = self.manager.list_items(&folder).unwrap_or_default();
            cards.push(FolderCard {
                folder,
                label,
                items,
            });
        }
        self.folders = cards;

        let selection_is_stale = self.selected_path.as_ref().map_or(false, |selected| {
            !self
                .folders
                .iter()
                .any(|card| card.folder.path.as_path() == selected.as_path())
        });
        if selection_is_stale {
            self.selected_path = None;
            self.view = View::Desktop;
            self.rename_input.clear();
        }
        true
    }

    pub(crate) fn selected_card(&self) -> Option<&FolderCard> {
        let selected = self.selected_path.as_ref()?;
        self.folders
            .iter()
            .find(|card| card.folder.path.as_path() == selected.as_path())
    }

    pub(crate) fn select_folder(&mut self, folder: &FolderEntry) {
        self.selected_path = Some(folder.path.clone());
        self.rename_input = folder.name.clone();
        self.view = View::Folder;
        self.panel_animation = 0.0;
        self.notice = None;
    }

    pub(crate) fn back_to_desktop(&mut self) {
        self.view = View::Desktop;
        self.selected_path = None;
        self.rename_input.clear();
        self.panel_animation = 0.0;
        self.notice = None;
    }

    pub(crate) fn apply_root(&mut self) {
        let root = PathBuf::from(self.root_input.trim());
        match self.manager.set_root(root) {
            Ok(()) => {
                self.show_settings = false;
                self.back_to_desktop();
                if self.refresh() {
                    self.notice = Some(Notice::success("Рабочий каталог обновлён."));
                }
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn choose_root(&mut self) {
        let current = self.manager.root().to_path_buf();
        let picked = rfd::FileDialog::new()
            .set_title("Выберите каталог рабочего стола")
            .set_directory(current)
            .pick_folder();

        if let Some(path) = picked {
            self.root_input = path.display().to_string();
            self.apply_root();
        }
    }

    pub(crate) fn open_new_folder_dialog(&mut self) {
        self.new_folder_name.clear();
        self.show_settings = false;
        self.show_new_folder = true;
        self.notice = None;
    }

    pub(crate) fn open_settings(&mut self) {
        self.root_input = self.manager.root().display().to_string();
        self.show_new_folder = false;
        self.show_settings = true;
        self.notice = None;
    }

    pub(crate) fn create_folder(&mut self) {
        match self.manager.create(&self.new_folder_name) {
            Ok(entry) => {
                self.new_folder_name.clear();
                self.show_new_folder = false;
                self.selected_path = Some(entry.path.clone());
                self.rename_input = entry.name.clone();
                self.view = View::Folder;
                self.panel_animation = 0.0;
                if self.refresh() {
                    self.notice = Some(Notice::success(format!(
                        "Область «{}» создана. Добавьте в неё программы.",
                        entry.name
                    )));
                }
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn rename_selected(&mut self) {
        let Some(card) = self.selected_card().cloned() else {
            self.notice = Some(Notice::info("Сначала откройте папку."));
            return;
        };

        match self.manager.rename(&card.folder, &self.rename_input) {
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

    pub(crate) fn set_label(&mut self, label: FolderLabel) {
        let Some(card) = self.selected_card().cloned() else {
            return;
        };
        match self.manager.set_label(&card.folder, label) {
            Ok(()) => {
                if self.refresh() {
                    self.notice = Some(Notice::success("Цветная метка обновлена."));
                }
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn add_items(&mut self) {
        let Some(card) = self.selected_card().cloned() else {
            self.notice = Some(Notice::info("Сначала откройте папку."));
            return;
        };
        let picked = rfd::FileDialog::new()
            .set_title("Добавьте программы или файлы")
            .pick_files();
        let Some(paths) = picked else {
            return;
        };
        if paths.is_empty() {
            return;
        }

        let remaining = MAX_ITEMS.saturating_sub(card.items.len());
        if paths.len() > remaining {
            self.notice = Some(Notice::error(format!(
                "В папке осталось свободных слотов: {remaining}. Вы выбрали {} файлов.",
                paths.len()
            )));
            return;
        }

        let mut added = 0;
        let mut failure = None;
        for path in paths {
            match self.manager.add_item(&card.folder, &path) {
                Ok(_) => added += 1,
                Err(error) => {
                    failure = Some(error.to_string());
                    break;
                }
            }
        }
        self.refresh();

        if let Some(error) = failure {
            self.notice = Some(Notice::error(format!(
                "Добавлено {added}, но возникла ошибка: {error}"
            )));
        } else if added > 0 {
            self.notice = Some(Notice::success(format!(
                "Добавлено объектов: {added}. В папке {}/16.",
                card.items.len() + added
            )));
        }
    }

    pub(crate) fn remove_item(&mut self, item: &FolderItem) {
        let Some(card) = self.selected_card().cloned() else {
            return;
        };
        match self.manager.remove_item(&card.folder, item) {
            Ok(()) => {
                if self.refresh() {
                    self.notice = Some(Notice::success(
                        "Ярлык убран. Исходный файл не удалён.",
                    ));
                }
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn open_item(&mut self, item: &FolderItem) {
        self.open_with_shell(&item.path);
    }

    pub(crate) fn open_folder_external(&mut self) {
        let path = self
            .selected_card()
            .map(|card| card.folder.path.clone())
            .unwrap_or_else(|| self.manager.root().to_path_buf());
        self.open_with_shell(&path);
    }

    fn open_with_shell(&mut self, path: &Path) {
        match platform::open_path(path) {
            Ok(()) => {
                self.notice = Some(Notice::info(format!("Открываем {}", path.display())));
            }
            Err(error) => {
                self.notice = Some(Notice::error(format!(
                    "Не удалось открыть: {error}"
                )));
            }
        }
    }
}

fn default_root() -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            let profile = PathBuf::from(profile);
            let desktop = profile.join("Desktop");
            if desktop.is_dir() {
                return desktop;
            }
            if let Some(one_drive) = std::env::var_os("OneDrive") {
                let one_drive_desktop = PathBuf::from(one_drive).join("Desktop");
                if one_drive_desktop.is_dir() {
                    return one_drive_desktop;
                }
            }
            return profile;
        }
    }

    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home);
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}
