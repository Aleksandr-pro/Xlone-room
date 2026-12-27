use crate::{
    folder::{FolderEntry, FolderItem, FolderLabel, FolderManager, MAX_ITEMS},
    platform,
};
use std::{
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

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
        Self { kind: NoticeKind::Success, text: text.into() }
    }

    pub fn error(text: impl Into<String>) -> Self {
        Self { kind: NoticeKind::Error, text: text.into() }
    }

    pub fn info(text: impl Into<String>) -> Self {
        Self { kind: NoticeKind::Info, text: text.into() }
    }
}

/// The internal command used by the desktop context menu. These arguments are
/// never shown to the user; the installer is a normal double-clickable EXE.
pub enum Startup {
    Auto,
    Install,
    CreateArea,
    OpenAreas,
    OpenArea(PathBuf),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum View {
    Setup,
    Areas,
    NewArea,
    Folder,
}

#[derive(Debug, Clone)]
pub(crate) struct FolderCard {
    pub folder: FolderEntry,
    pub label: FolderLabel,
    pub items: Vec<FolderItem>,
}

/// State for the small, one-window modal experience. There is deliberately no
/// permanent transparent desktop overlay: each command opens a normal window.
pub struct HubApp {
    pub(crate) manager: FolderManager,
    pub(crate) folders: Vec<FolderCard>,
    pub(crate) selected_path: Option<PathBuf>,
    pub(crate) view: View,
    pub(crate) new_folder_name: String,
    pub(crate) rename_input: String,
    pub(crate) search_input: String,
    pub(crate) notice: Option<Notice>,
    pub(crate) installed: bool,
    pub(crate) panel_animation: f32,
    /// Native file pickers temporarily take focus. Do not interpret that as a
    /// click outside the modal window and close the panel underneath them.
    pub(crate) focus_loss_guard: Option<Instant>,
    pub(crate) had_focus: bool,
}

impl HubApp {
    pub fn new(startup: Startup) -> Self {
        let root = default_root();
        let mut app = Self {
            manager: FolderManager::new(root),
            folders: Vec::new(),
            selected_path: None,
            view: View::Areas,
            new_folder_name: String::new(),
            rename_input: String::new(),
            search_input: String::new(),
            notice: None,
            installed: platform::is_installed(),
            panel_animation: 0.0,
            focus_loss_guard: None,
            had_focus: false,
        };
        app.refresh();
        match startup {
            Startup::Auto => {
                if app.installed {
                    app.show_areas();
                } else {
                    app.view = View::Setup;
                }
            }
            Startup::Install => app.view = View::Setup,
            Startup::CreateArea => app.open_new_folder_dialog(),
            Startup::OpenAreas => app.show_areas(),
            Startup::OpenArea(path) => app.open_folder_path(&path),
        }
        app
    }

    pub(crate) fn install(&mut self) {
        match platform::install() {
            Ok(_) => {
                self.installed = true;
                self.show_areas();
                self.notice = Some(Notice::success(
                    "Готово. Правый клик по рабочему столу уже работает.",
                ));
            }
            Err(error) => {
                self.notice = Some(Notice::error(format!("Не удалось установить: {error}")));
            }
        }
    }

    pub(crate) fn refresh(&mut self) -> bool {
        let entries = match self.manager.list_folders() {
            Ok(entries) => entries,
            Err(error) => {
                self.notice = Some(Notice::error(error.to_string()));
                return false;
            }
        };

        let selected = self.selected_path.clone();
        let mut cards = Vec::new();
        for folder in entries {
            let label = self.manager.label(&folder).unwrap_or(FolderLabel::Violet);
            let items = self.manager.list_items(&folder).unwrap_or_default();
            cards.push(FolderCard { folder, label, items });
        }

        // A folder opened through its own context menu may be an ordinary
        // folder, not one of the managed cards. Keep it visible while it is open.
        if let Some(selected) = selected.as_ref() {
            let already_listed = cards.iter().any(|card| card.folder.path.as_path() == selected.as_path());
            if !already_listed
                && selected.is_dir()
                && selected.parent() == Some(self.manager.root().as_path())
            {
                let folder = FolderEntry {
                    name: selected
                        .file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                        .unwrap_or_else(|| "Область".to_owned()),
                    path: selected.clone(),
                };
                let label = self.manager.label(&folder).unwrap_or(FolderLabel::Violet);
                let items = self.manager.list_items(&folder).unwrap_or_default();
                cards.push(FolderCard { folder, label, items });
            }
        }
        self.folders = cards;

        let selection_is_stale = self.selected_path.as_ref().map_or(false, |selected| {
            !self.folders.iter().any(|card| card.folder.path.as_path() == selected.as_path())
        });
        if selection_is_stale {
            self.selected_path = None;
            self.view = View::Areas;
            self.rename_input.clear();
        }
        true
    }

    pub(crate) fn selected_card(&self) -> Option<&FolderCard> {
        let selected = self.selected_path.as_ref()?;
        self.folders.iter().find(|card| card.folder.path.as_path() == selected.as_path())
    }

    pub(crate) fn show_areas(&mut self) {
        self.manager = FolderManager::new(default_root());
        self.selected_path = None;
        self.rename_input.clear();
        self.view = View::Areas;
        self.refresh();
    }

    pub(crate) fn open_folder_path(&mut self, path: &Path) {
        if !path.is_dir() {
            self.notice = Some(Notice::error(format!(
                "Папка не найдена: {}",
                path.display()
            )));
            self.show_areas();
            return;
        }
        let root = path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(default_root);
        self.manager = FolderManager::new(root);
        self.selected_path = Some(path.to_path_buf());
        self.rename_input = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        self.view = View::Folder;
        self.notice = None;
        self.refresh();
    }

    pub(crate) fn select_folder(&mut self, folder: &FolderEntry) {
        self.selected_path = Some(folder.path.clone());
        self.rename_input = folder.name.clone();
        self.view = View::Folder;
        self.panel_animation = 0.0;
        self.notice = None;
    }

    pub(crate) fn open_new_folder_dialog(&mut self) {
        self.new_folder_name.clear();
        self.view = View::NewArea;
        self.notice = None;
    }

    pub(crate) fn create_folder(&mut self) {
        match self.manager.create(&self.new_folder_name) {
            Ok(entry) => {
                self.new_folder_name.clear();
                self.selected_path = Some(entry.path.clone());
                self.rename_input = entry.name.clone();
                self.view = View::Folder;
                self.panel_animation = 0.0;
                self.refresh();
                self.notice = Some(Notice::success(format!(
                    "Область «{}» создана на рабочем столе.",
                    entry.name
                )));
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn rename_selected(&mut self) {
        let Some(card) = self.selected_card().cloned() else {
            self.notice = Some(Notice::info("Сначала откройте область."));
            return;
        };
        match self.manager.rename(&card.folder, &self.rename_input) {
            Ok(renamed) => {
                self.selected_path = Some(renamed.path.clone());
                self.rename_input = renamed.name.clone();
                self.refresh();
                self.notice = Some(Notice::success(format!(
                    "Область переименована в «{}».",
                    renamed.name
                )));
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
                self.refresh();
                self.notice = Some(Notice::success("Цвет области обновлён."));
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn add_items(&mut self) {
        let Some(card) = self.selected_card().cloned() else {
            self.notice = Some(Notice::info("Сначала откройте область."));
            return;
        };
        self.protect_from_focus_loss();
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
                "В области осталось свободных слотов: {remaining}. Вы выбрали {} файлов.",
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
                "Добавлено объектов: {added}. В области {}/16.",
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
                self.refresh();
                self.notice = Some(Notice::success(
                    "Ярлык убран. Исходный файл не удалён.",
                ));
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn open_item(&mut self, item: &FolderItem) {
        self.open_with_shell(&item.path);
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

    pub(crate) fn protect_from_focus_loss(&mut self) {
        self.focus_loss_guard = Some(Instant::now() + Duration::from_millis(1500));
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
