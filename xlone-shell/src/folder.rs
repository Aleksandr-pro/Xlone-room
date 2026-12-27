use std::{
    ffi::OsStr,
    fmt, fs, io,
    path::{Path, PathBuf},
};

pub const MAX_ITEMS: usize = 16;
pub const LABEL_FILE: &str = ".xlone-hub-label";
pub const ICON_FILE: &str = "xlone-folder.ico";
pub const DESKTOP_INI: &str = "desktop.ini";

/// The six color labels available for a managed folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FolderLabel {
    Violet,
    Blue,
    Green,
    Orange,
    Pink,
    Slate,
}

impl FolderLabel {
    pub const ALL: [Self; 6] = [
        Self::Violet,
        Self::Blue,
        Self::Green,
        Self::Orange,
        Self::Pink,
        Self::Slate,
    ];

    pub fn key(self) -> &'static str {
        match self {
            Self::Violet => "violet",
            Self::Blue => "blue",
            Self::Green => "green",
            Self::Orange => "orange",
            Self::Pink => "pink",
            Self::Slate => "slate",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::Violet => "Violet",
            Self::Blue => "Blue",
            Self::Green => "Green",
            Self::Orange => "Orange",
            Self::Pink => "Pink",
            Self::Slate => "Slate",
        }
    }

    pub fn from_key(key: &str) -> Self {
        match key {
            "blue" => Self::Blue,
            "green" => Self::Green,
            "orange" => Self::Orange,
            "pink" => Self::Pink,
            "slate" => Self::Slate,
            _ => Self::Violet,
        }
    }

    pub fn icon_bytes(self) -> &'static [u8] {
        match self {
            Self::Violet => include_bytes!("../assets/violet.ico"),
            Self::Blue => include_bytes!("../assets/blue.ico"),
            Self::Green => include_bytes!("../assets/green.ico"),
            Self::Orange => include_bytes!("../assets/orange.ico"),
            Self::Pink => include_bytes!("../assets/pink.ico"),
            Self::Slate => include_bytes!("../assets/slate.ico"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderEntry {
    pub name: String,
    pub path: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderItem {
    pub name: String,
    pub path: PathBuf,
}

impl FolderItem {
    fn from_path(path: PathBuf) -> Result<Self> {
        let name = path
            .file_stem()
            .or_else(|| path.file_name())
            .ok_or_else(|| FolderError::InvalidItem(path.clone()))?
            .to_string_lossy()
            .into_owned();
        Ok(Self { name, path })
    }
}

#[derive(Debug)]
pub enum FolderError {
    InvalidName(String),
    AlreadyExists(String),
    NotDirectory(PathBuf),
    NotManaged(PathBuf),
    FolderFull(PathBuf),
    InvalidItem(PathBuf),
    Io(io::Error),
}

impl fmt::Display for FolderError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidName(message) => write!(f, "{message}"),
            Self::AlreadyExists(name) => {
                write!(f, "A folder or file named '{name}' already exists.")
            }
            Self::NotDirectory(path) => {
                write!(f, "The folder is unavailable: {}", path.display())
            }
            Self::NotManaged(path) => write!(
                f,
                "This is not an Xlone Hub managed folder: {}",
                path.display()
            ),
            Self::FolderFull(path) => write!(
                f,
                "This folder already contains the maximum of {MAX_ITEMS} shortcuts: {}",
                path.display()
            ),
            Self::InvalidItem(path) => write!(
                f,
                "This item cannot be used: {}",
                path.display()
            ),
            Self::Io(error) => write!(f, "File system error: {error}"),
        }
    }
}

impl std::error::Error for FolderError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Io(error) => Some(error),
            _ => None,
        }
    }
}

impl From<io::Error> for FolderError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

pub type Result<T> = std::result::Result<T, FolderError>;

/// Validate one Windows path component before touching the file system.
pub fn validate_folder_name(input: &str) -> Result<String> {
    let name = input.trim();
    if name.is_empty() {
        return Err(FolderError::InvalidName(
            "Enter a folder name.".to_owned(),
        ));
    }
    if name == "." || name == ".." {
        return Err(FolderError::InvalidName(
            "This name is reserved by Windows.".to_owned(),
        ));
    }
    if name.chars().any(|character| {
        character.is_control()
            || matches!(
                character,
                '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'
            )
    }) {
        return Err(FolderError::InvalidName(
            "The name contains characters Windows does not allow.".to_owned(),
        ));
    }
    if name.ends_with(' ') || name.ends_with('.') {
        return Err(FolderError::InvalidName(
            "Windows does not allow a name ending in a space or period.".to_owned(),
        ));
    }
    if name.encode_utf16().count() > 255 {
        return Err(FolderError::InvalidName(
            "The folder name is too long.".to_owned(),
        ));
    }
    if is_reserved_windows_name(name) {
        return Err(FolderError::InvalidName(
            "This name is reserved by Windows.".to_owned(),
        ));
    }
    Ok(name.to_owned())
}

fn is_reserved_windows_name(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || matches!(
            stem.as_str(),
            "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
        )
        || matches!(
            stem.as_str(),
            "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
        )
}

/// Filesystem operations for folders below one selected root directory.
#[derive(Debug, Clone)]
pub struct FolderManager {
    root: PathBuf,
}

impl FolderManager {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn set_root(&mut self, root: PathBuf) -> Result<()> {
        if !root.is_dir() {
            return Err(FolderError::NotDirectory(root));
        }
        self.root = root;
        Ok(())
    }

    /// Only folders created by Xlone Hub are returned. Ordinary folders are
    /// deliberately left alone.
    pub fn list_folders(&self) -> Result<Vec<FolderEntry>> {
        self.ensure_root()?;
        let mut folders = Vec::new();
        for item in fs::read_dir(&self.root)? {
            let path = item?.path();
            if path.is_dir() && path.join(LABEL_FILE).is_file() {
                if let Some(name) = path.file_name() {
                    folders.push(FolderEntry {
                        name: name.to_string_lossy().into_owned(),
                        path,
                    });
                }
            }
        }
        folders.sort_by(|left, right| {
            left.name
                .to_lowercase()
                .cmp(&right.name.to_lowercase())
                .then_with(|| left.name.cmp(&right.name))
        });
        Ok(folders)
    }

    pub fn create(&self, input_name: &str) -> Result<FolderEntry> {
        self.ensure_root()?;
        let name = validate_folder_name(input_name)?;
        let path = self.root.join(&name);
        match fs::create_dir(&path) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                return Err(FolderError::AlreadyExists(name));
            }
            Err(error) => return Err(FolderError::Io(error)),
        }

        let result = (|| -> Result<()> {
            fs::write(path.join(LABEL_FILE), FolderLabel::Violet.key())?;
            crate::platform::customize_folder(&path, FolderLabel::Violet)?;
            Ok(())
        })();
        if let Err(error) = result {
            let _ = fs::remove_file(path.join(LABEL_FILE));
            let _ = fs::remove_file(path.join(ICON_FILE));
            let _ = fs::remove_file(path.join(DESKTOP_INI));
            let _ = fs::remove_dir(&path);
            return Err(error);
        }
        Ok(FolderEntry { name, path })
    }

    /// Create a folder without overwriting an existing name.
    pub fn create_unique(&self, input_name: &str) -> Result<FolderEntry> {
        let base = validate_folder_name(input_name)?;
        match self.create(&base) {
            Ok(entry) => return Ok(entry),
            Err(FolderError::AlreadyExists(_)) => {}
            Err(error) => return Err(error),
        }
        for index in 2u32.. {
            let candidate = format!("{base} ({index})");
            match self.create(&candidate) {
                Ok(entry) => return Ok(entry),
                Err(FolderError::AlreadyExists(_)) => continue,
                Err(error) => return Err(error),
            }
        }
        unreachable!()
    }

    pub fn label(&self, folder: &FolderEntry) -> Result<FolderLabel> {
        self.ensure_folder(folder)?;
        let value = fs::read_to_string(folder.path.join(LABEL_FILE))
            .unwrap_or_else(|_| FolderLabel::Violet.key().to_owned());
        Ok(FolderLabel::from_key(value.trim()))
    }

    pub fn set_label(&self, folder: &FolderEntry, label: FolderLabel) -> Result<()> {
        self.ensure_folder(folder)?;
        crate::platform::customize_folder(&folder.path, label)?;
        fs::write(folder.path.join(LABEL_FILE), label.key())?;
        Ok(())
    }

    /// Return the shortcuts in a folder, sorted for the four-column grid.
    pub fn list_items(&self, folder: &FolderEntry) -> Result<Vec<FolderItem>> {
        self.ensure_folder(folder)?;
        let mut items = Vec::new();
        for item in fs::read_dir(&folder.path)? {
            let path = item?.path();
            if path.is_file() && is_shortcut(&path) {
                items.push(FolderItem::from_path(path)?);
            }
        }
        items.sort_by(|left, right| {
            left.name
                .to_lowercase()
                .cmp(&right.name.to_lowercase())
                .then_with(|| left.name.cmp(&right.name))
        });
        Ok(items)
    }

    /// Add a file, folder, or existing shortcut without moving the original.
    pub fn add_item(&self, folder: &FolderEntry, source: &Path) -> Result<FolderItem> {
        self.add_item_with(folder, source, crate::platform::create_shortcut)
    }

    fn add_item_with<F>(
        &self,
        folder: &FolderEntry,
        source: &Path,
        mut create: F,
    ) -> Result<FolderItem>
    where
        F: FnMut(&Path, &Path) -> io::Result<()>,
    {
        self.ensure_folder(folder)?;
        let is_own_metadata = source.parent() == Some(folder.path.as_path())
            && source
                .file_name()
                .map(|name| {
                    name == LABEL_FILE || name == ICON_FILE || name == DESKTOP_INI
                })
                .unwrap_or(false);
        let same_as_folder = source == folder.path
            || match (source.canonicalize(), folder.path.canonicalize()) {
                (Ok(source), Ok(folder)) => source == folder,
                _ => false,
            };
        if !source.exists() || same_as_folder || is_own_metadata {
            return Err(FolderError::InvalidItem(source.to_path_buf()));
        }
        if self.list_items(folder)?.len() >= MAX_ITEMS {
            return Err(FolderError::FolderFull(folder.path.clone()));
        }

        let source_name = source
            .file_name()
            .ok_or_else(|| FolderError::InvalidItem(source.to_path_buf()))?
            .to_string_lossy();
        let desired_name = if is_shortcut(source) {
            source_name.to_string()
        } else {
            format!("{source_name}.lnk")
        };
        let destination = unique_destination(&folder.path, &desired_name);
        // On Windows the native implementation creates a new link to an
        // existing .lnk instead of copying its bytes. That preserves relative
        // targets in the original link and leaves the original untouched.
        // Other platforms use the supplied fallback copier for model tests.
        create(source, &destination)?;
        FolderItem::from_path(destination)
    }

    /// Remove only the shortcut. The original program, file, or folder stays
    /// exactly where it was.
    pub fn remove_item(&self, folder: &FolderEntry, item: &FolderItem) -> Result<()> {
        self.ensure_folder(folder)?;
        if item.path.parent() != Some(folder.path.as_path()) || !is_shortcut(&item.path) {
            return Err(FolderError::InvalidItem(item.path.clone()));
        }
        fs::remove_file(&item.path)?;
        Ok(())
    }

    pub fn rename(&self, entry: &FolderEntry, input_name: &str) -> Result<FolderEntry> {
        self.ensure_folder(entry)?;
        let name = validate_folder_name(input_name)?;
        let old_name = entry
            .path
            .file_name()
            .ok_or_else(|| FolderError::NotDirectory(entry.path.clone()))?;
        let parent = entry
            .path
            .parent()
            .ok_or_else(|| FolderError::NotDirectory(entry.path.clone()))?;
        let new_path = parent.join(&name);
        if new_path.as_path() == entry.path.as_path() {
            return Ok(entry.clone());
        }
        let case_only_rename = file_names_equal(old_name, OsStr::new(name.as_str()));
        if new_path.exists() && !case_only_rename {
            return Err(FolderError::AlreadyExists(name));
        }
        fs::rename(&entry.path, &new_path)?;
        Ok(FolderEntry { name, path: new_path })
    }

    fn ensure_root(&self) -> Result<()> {
        if self.root.is_dir() {
            Ok(())
        } else {
            Err(FolderError::NotDirectory(self.root.clone()))
        }
    }

    fn ensure_folder(&self, folder: &FolderEntry) -> Result<()> {
        if folder.path.is_dir()
            && folder.path.parent() == Some(self.root.as_path())
            && folder.path.join(LABEL_FILE).is_file()
        {
            Ok(())
        } else {
            Err(FolderError::NotManaged(folder.path.clone()))
        }
    }
}

fn is_shortcut(path: &Path) -> bool {
    path.extension()
        .map(|extension| extension.to_string_lossy().eq_ignore_ascii_case("lnk"))
        .unwrap_or(false)
}

fn unique_destination(folder: &Path, desired_name: &str) -> PathBuf {
    let desired = folder.join(desired_name);
    if !desired.exists() {
        return desired;
    }
    let path = Path::new(desired_name);
    let stem = path
        .file_stem()
        .unwrap_or_else(|| OsStr::new("item"))
        .to_string_lossy();
    let extension = path
        .extension()
        .unwrap_or_else(|| OsStr::new("lnk"))
        .to_string_lossy();
    for index in 2u32.. {
        let name = if extension.is_empty() {
            format!("{stem} ({index})")
        } else {
            format!("{stem} ({index}).{extension}")
        };
        let candidate = folder.join(name);
        if !candidate.exists() {
            return candidate;
        }
    }
    unreachable!()
}

fn file_names_equal(left: &OsStr, right: &OsStr) -> bool {
    #[cfg(windows)]
    {
        left.to_string_lossy().to_lowercase() == right.to_string_lossy().to_lowercase()
    }
    #[cfg(not(windows))]
    {
        left == right
    }
}

/// A platform-independent grid coordinate used by the Windows layout code.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GridPoint {
    pub x: i32,
    pub y: i32,
}

/// Produce four-column positions. Managed folders are capped at sixteen
/// shortcuts, so their normal result is exactly a 4 × 4 grid.
pub fn grid_positions(count: usize, spacing: GridPoint, origin: GridPoint) -> Vec<GridPoint> {
    let cell_width = spacing.x.max(1);
    let cell_height = spacing.y.max(1);
    (0..count)
        .map(|index| GridPoint {
            x: origin
                .x
                .saturating_add(((index % 4) as i32).saturating_mul(cell_width)),
            y: origin
                .y
                .saturating_add(((index / 4) as i32).saturating_mul(cell_height)),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        sync::atomic::{AtomicU64, Ordering},
        time::{SystemTime, UNIX_EPOCH},
    };

    static NEXT_TEST_DIR: AtomicU64 = AtomicU64::new(0);

    struct TestDir(PathBuf);

    impl TestDir {
        fn new(label: &str) -> Self {
            let timestamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let id = NEXT_TEST_DIR.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "xlone-shell-{label}-{}-{timestamp}-{id}",
                std::process::id()
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> PathBuf {
            self.0.clone()
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn copy_for_test(target: &Path, destination: &Path) -> io::Result<()> {
        fs::copy(target, destination).map(|_| ())
    }

    #[test]
    fn accepts_friendly_unicode_names() {
        assert_eq!(validate_folder_name("  Мой проект  ").unwrap(), "Мой проект");
        assert_eq!(validate_folder_name("Design & code").unwrap(), "Design & code");
    }

    #[test]
    fn rejects_names_that_windows_cannot_use() {
        for name in [
            "", ".", "..", "bad/name", "bad\\name", "bad:name", "bad*name",
            "name.", "CON", "con.txt", "LPT3.backup", "line\nbreak",
        ] {
            assert!(validate_folder_name(name).is_err(), "accepted {name:?}");
        }
    }

    #[test]
    fn creates_managed_folder_and_ignores_ordinary_directories() {
        let directory = TestDir::new("managed");
        let manager = FolderManager::new(directory.path());
        fs::create_dir(directory.path().join("ordinary")).unwrap();
        manager.create("Games").unwrap();
        let names: Vec<String> = manager
            .list_folders()
            .unwrap()
            .into_iter()
            .map(|entry| entry.name)
            .collect();
        assert_eq!(names, vec!["Games".to_owned()]);
        let created = manager.create_unique("Games").unwrap();
        assert_ne!(created.name, "Games");
        assert!(created.path.join(ICON_FILE).is_file());
        assert!(created.path.join(DESKTOP_INI).is_file());
    }

    #[test]
    fn creates_and_renames_a_folder() {
        let directory = TestDir::new("rename");
        let manager = FolderManager::new(directory.path());
        let created = manager.create("  Мой проект  ").unwrap();
        let renamed = manager.rename(&created, "Рабочее").unwrap();
        assert_eq!(renamed.name, "Рабочее");
        assert!(!created.path.exists());
        assert!(renamed.path.is_dir());
        assert!(renamed.path.join(ICON_FILE).is_file());
    }

    #[test]
    fn never_overwrites_an_existing_folder() {
        let directory = TestDir::new("duplicate");
        let manager = FolderManager::new(directory.path());
        let first = manager.create("First").unwrap();
        manager.create("Second").unwrap();
        assert!(manager.create("First").is_err());
        assert!(manager.rename(&first, "Second").is_err());
        assert!(first.path.is_dir());
        assert!(directory.path().join("Second").is_dir());
    }

    #[test]
    fn adds_shortcuts_and_enforces_sixteen_items() {
        let directory = TestDir::new("capacity");
        let manager = FolderManager::new(directory.path());
        let folder = manager.create("Games").unwrap();
        for index in 0..MAX_ITEMS {
            let source = directory.path().join(format!("app{index}.exe"));
            fs::write(&source, b"test").unwrap();
            manager
                .add_item_with(&folder, &source, copy_for_test)
                .unwrap();
        }
        assert_eq!(manager.list_items(&folder).unwrap().len(), MAX_ITEMS);
        let extra = directory.path().join("one-too-many.exe");
        fs::write(&extra, b"test").unwrap();
        assert!(matches!(
            manager.add_item_with(&folder, &extra, copy_for_test),
            Err(FolderError::FolderFull(_))
        ));
    }

    #[test]
    fn labels_and_shortcut_removal_preserve_original_files() {
        let directory = TestDir::new("label-remove");
        let manager = FolderManager::new(directory.path());
        let folder = manager.create("Work").unwrap();
        manager.set_label(&folder, FolderLabel::Blue).unwrap();
        assert_eq!(manager.label(&folder).unwrap(), FolderLabel::Blue);
        let source = directory.path().join("document.txt");
        fs::write(&source, b"keep me").unwrap();
        let item = manager
            .add_item_with(&folder, &source, copy_for_test)
            .unwrap();
        manager.remove_item(&folder, &item).unwrap();
        assert!(!item.path.exists());
        assert_eq!(fs::read(&source).unwrap(), b"keep me");
    }

    #[test]
    fn duplicate_names_get_unique_shortcut_files() {
        let directory = TestDir::new("unique");
        let manager = FolderManager::new(directory.path());
        let folder = manager.create("Files").unwrap();
        let source = directory.path().join("readme.txt");
        fs::write(&source, b"test").unwrap();
        let first = manager
            .add_item_with(&folder, &source, copy_for_test)
            .unwrap();
        let second = manager
            .add_item_with(&folder, &source, copy_for_test)
            .unwrap();
        assert_ne!(first.path, second.path);
        assert_eq!(manager.list_items(&folder).unwrap().len(), 2);
    }

    #[test]
    fn ordinary_directories_cannot_be_modified_through_manager() {
        let directory = TestDir::new("ordinary");
        let manager = FolderManager::new(directory.path());
        let ordinary = directory.path().join("ordinary");
        fs::create_dir(&ordinary).unwrap();
        let entry = FolderEntry {
            name: "ordinary".to_owned(),
            path: ordinary,
        };
        assert!(manager.set_label(&entry, FolderLabel::Pink).is_err());
        assert!(manager.list_items(&entry).is_err());
    }

    #[test]
    fn grid_is_four_columns_and_handles_sixteen_items() {
        let points = grid_positions(
            16,
            GridPoint { x: 100, y: 80 },
            GridPoint { x: 10, y: 20 },
        );
        assert_eq!(points.len(), 16);
        assert_eq!(points[0], GridPoint { x: 10, y: 20 });
        assert_eq!(points[3], GridPoint { x: 310, y: 20 });
        assert_eq!(points[4], GridPoint { x: 10, y: 100 });
        assert_eq!(points[15], GridPoint { x: 310, y: 260 });
    }

    #[test]
    fn rejects_a_root_that_is_not_a_directory() {
        let directory = TestDir::new("root");
        let file = directory.path().join("file.txt");
        fs::write(&file, "content").unwrap();
        let mut manager = FolderManager::new(directory.path());
        assert!(manager.set_root(file).is_err());
        assert_eq!(manager.root(), directory.path().as_path());
    }
}
