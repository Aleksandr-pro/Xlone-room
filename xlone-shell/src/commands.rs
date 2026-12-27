use crate::{
    folder::{
        validate_folder_name, FolderEntry, FolderItem, FolderLabel, FolderManager, DESKTOP_INI,
        ICON_FILE, LABEL_FILE, MAX_ITEMS,
    },
    win32,
};
use std::{
    fs,
    path::{Path, PathBuf},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Command {
    CreateFolder,
    CreateWithShortcuts,
    AddToFolder,
    Arrange,
    Color(FolderLabel),
    RemoveShortcut,
}

impl Command {
    pub fn label(self) -> String {
        match self {
            Self::CreateFolder => "Xlone Hub: Create managed folder".to_owned(),
            Self::CreateWithShortcuts => {
                "Xlone Hub: Create folder with shortcuts".to_owned()
            }
            Self::AddToFolder => {
                "Xlone Hub: Add selected items to managed folder".to_owned()
            }
            Self::Arrange => "Xlone Hub: Arrange icons 4 x 4".to_owned(),
            Self::Color(label) => {
                format!("Xlone Hub: {} color", label.display_name())
            }
            Self::RemoveShortcut => {
                "Xlone Hub: Remove shortcut (keep original)".to_owned()
            }
        }
    }

    pub fn verb(self) -> String {
        match self {
            Self::CreateFolder => "xlone-create-folder".to_owned(),
            Self::CreateWithShortcuts => "xlone-create-with-shortcuts".to_owned(),
            Self::AddToFolder => "xlone-add-to-folder".to_owned(),
            Self::Arrange => "xlone-arrange-grid".to_owned(),
            Self::Color(label) => format!("xlone-color-{}", label.key()),
            Self::RemoveShortcut => "xlone-remove-shortcut".to_owned(),
        }
    }

    pub fn from_verb(verb: &str) -> Option<Self> {
        match verb {
            "xlone-create-folder" => Some(Self::CreateFolder),
            "xlone-create-with-shortcuts" => Some(Self::CreateWithShortcuts),
            "xlone-add-to-folder" => Some(Self::AddToFolder),
            "xlone-arrange-grid" => Some(Self::Arrange),
            "xlone-remove-shortcut" => Some(Self::RemoveShortcut),
            _ => FolderLabel::ALL
                .into_iter()
                .find(|label| verb == format!("xlone-color-{}", label.key()))
                .map(Self::Color),
        }
    }
}

fn is_shortcut(path: &Path) -> bool {
    path.extension()
        .map(|extension| extension.to_string_lossy().eq_ignore_ascii_case("lnk"))
        .unwrap_or(false)
}

fn managed_entry(path: &Path) -> Option<FolderEntry> {
    if !path.is_dir() || !path.join(LABEL_FILE).is_file() {
        return None;
    }
    let name = path.file_name()?.to_string_lossy().into_owned();
    Some(FolderEntry {
        name,
        path: path.to_path_buf(),
    })
}

fn manager_for(folder: &FolderEntry) -> Option<FolderManager> {
    folder.path.parent().map(|root| FolderManager::new(root.to_path_buf()))
}

/// Decide which commands are meaningful for the current Shell initialization.
/// Filesystem checks here are read-only; all mutations happen in `execute`.
pub fn commands_for(folder: &Option<PathBuf>, selected: &[PathBuf]) -> Vec<Command> {
    let mut commands = Vec::new();

    if selected.len() == 1 && is_shortcut(&selected[0]) {
        if let Some(parent) = selected[0].parent() {
            if managed_entry(parent).is_some() {
                commands.push(Command::RemoveShortcut);
                return commands;
            }
        }
    }

    if selected.iter().any(|path| managed_entry(path).is_some()) {
        if selected.len() == 1 {
            commands.extend(FolderLabel::ALL.into_iter().map(Command::Color));
            commands.push(Command::Arrange);
        } else {
            commands.push(Command::AddToFolder);
        }
        return commands;
    }

    if selected.is_empty() {
        if let Some(folder) = folder {
            if managed_entry(folder).is_some() {
                commands.extend(FolderLabel::ALL.into_iter().map(Command::Color));
            } else {
                commands.push(Command::CreateFolder);
            }
        } else {
            // Background-menu initialization can have a null folder PIDL. The
            // Desktop is the safe default for the commands offered there.
            commands.push(Command::CreateFolder);
        }
        commands.push(Command::Arrange);
        return commands;
    }

    commands.push(Command::CreateWithShortcuts);
    if folder.is_some() {
        commands.push(Command::Arrange);
    }
    commands
}

fn selected_managed_folder(selected: &[PathBuf], folder: &Option<PathBuf>) -> Option<FolderEntry> {
    selected
        .iter()
        .find_map(|path| managed_entry(path))
        .or_else(|| folder.as_ref().and_then(|path| managed_entry(path)))
}

fn add_sources(target: &FolderEntry, sources: &[PathBuf]) -> Result<(), String> {
    if sources.is_empty() {
        return Err("Select at least one item to add.".to_owned());
    }
    let manager = manager_for(target).ok_or_else(|| "The managed folder has no parent.".to_owned())?;
    let existing = manager
        .list_items(target)
        .map_err(|error| error.to_string())?
        .len();
    if existing > MAX_ITEMS || sources.len() > MAX_ITEMS - existing {
        return Err(format!(
            "A managed folder can contain at most {MAX_ITEMS} shortcuts."
        ));
    }
    let mut added = Vec::new();
    for source in sources {
        match manager.add_item(target, source) {
            Ok(item) => added.push(item),
            Err(error) => {
                for item in added.iter().rev() {
                    let _ = manager.remove_item(target, item);
                }
                return Err(format!("Could not add '{}': {error}", source.display()));
            }
        }
    }
    win32::notify_assoc_changed();
    Ok(())
}

fn create_folder_with_shortcuts(selected: &[PathBuf]) -> Result<(), String> {
    if selected.is_empty() {
        return Err("Select at least one file or folder.".to_owned());
    }
    if selected.len() > MAX_ITEMS {
        return Err(format!("Select at most {MAX_ITEMS} items."));
    }
    let first_parent = selected[0].parent().map(Path::to_path_buf);
    let same_parent = selected
        .iter()
        .all(|path| path.parent().map(Path::to_path_buf) == first_parent);
    let root = if same_parent {
        first_parent
    } else {
        Some(win32::desktop_path().map_err(|error| error.to_string())?)
    }
    .ok_or_else(|| "Could not choose a location for the new folder.".to_owned())?;
    let base = selected[0]
        .file_stem()
        .or_else(|| selected[0].file_name())
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Xlone Folder".to_owned());
    let base = validate_folder_name(&base).unwrap_or_else(|_| "Xlone Folder".to_owned());
    let manager = FolderManager::new(root);
    let folder = manager
        .create_unique(&base)
        .map_err(|error| error.to_string())?;
    let result = (|| -> Result<(), String> {
        for source in selected {
            manager
                .add_item(&folder, source)
                .map_err(|error| format!("Could not add '{}': {error}", source.display()))?;
        }
        Ok(())
    })();
    if let Err(error) = result {
        // This folder was just created and is unique, so every shortcut and
        // metadata file in it belongs to this failed operation. Never touch
        // the original selected files or folders.
        if let Ok(items) = manager.list_items(&folder) {
            for item in items {
                let _ = fs::remove_file(item.path);
            }
        }
        for name in [LABEL_FILE, ICON_FILE, DESKTOP_INI] {
            let _ = fs::remove_file(folder.path.join(name));
        }
        let _ = fs::remove_dir(&folder.path);
        return Err(error);
    }
    win32::notify_assoc_changed();
    Ok(())
}

fn arrange_target(selected: &[PathBuf], folder: &Option<PathBuf>) -> Result<PathBuf, String> {
    selected
        .iter()
        .find(|path| managed_entry(path).is_some())
        .cloned()
        .or_else(|| folder.clone())
        .or_else(|| win32::desktop_path().ok())
        .ok_or_else(|| "Open a folder or select a managed folder first.".to_owned())
}

pub fn execute(
    command: Command,
    folder: &Option<PathBuf>,
    selected: &[PathBuf],
) -> Result<(), String> {
    match command {
        Command::CreateFolder => {
            let root = folder
                .clone()
                .or_else(|| win32::desktop_path().ok())
                .ok_or_else(|| "Open a filesystem folder first.".to_owned())?;
            FolderManager::new(root)
                .create_unique("Xlone Folder")
                .map_err(|error| error.to_string())?;
            win32::notify_assoc_changed();
            Ok(())
        }
        Command::CreateWithShortcuts => create_folder_with_shortcuts(selected),
        Command::AddToFolder => {
            let target = selected
                .iter()
                .find_map(|path| managed_entry(path))
                .ok_or_else(|| "Select a managed folder to receive the items.".to_owned())?;
            let sources: Vec<PathBuf> = selected
                .iter()
                .filter(|path| !win32::paths_equal(path, &target.path))
                .cloned()
                .collect();
            add_sources(&target, &sources)
        }
        Command::Arrange => {
            let target = arrange_target(selected, folder)?;
            if let Ok(desktop) = win32::desktop_path() {
                if win32::paths_equal(&target, &desktop) {
                    return win32::arrange_desktop();
                }
            }
            win32::arrange_folder(&target)
        }
        Command::Color(label) => {
            let target = selected_managed_folder(selected, folder)
                .ok_or_else(|| "Select an Xlone managed folder first.".to_owned())?;
            let manager = manager_for(&target)
                .ok_or_else(|| "The managed folder has no parent.".to_owned())?;
            manager
                .set_label(&target, label)
                .map_err(|error| error.to_string())?;
            Ok(())
        }
        Command::RemoveShortcut => {
            let path = selected
                .first()
                .ok_or_else(|| "Select an Xlone shortcut first.".to_owned())?;
            let parent = path
                .parent()
                .and_then(managed_entry)
                .ok_or_else(|| "This shortcut is not inside a managed folder.".to_owned())?;
            let manager = manager_for(&parent)
                .ok_or_else(|| "The managed folder has no parent.".to_owned())?;
            let item = FolderItem {
                name: path
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned(),
                path: path.clone(),
            };
            manager
                .remove_item(&parent, &item)
                .map_err(|error| error.to_string())?;
            win32::notify_assoc_changed();
            Ok(())
        }
    }
}
