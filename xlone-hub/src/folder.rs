use std::{
    ffi::OsStr,
    fmt, fs, io,
    path::{Path, PathBuf},
};

/// A directory shown in the folder grid.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderEntry {
    pub name: String,
    pub path: PathBuf,
}

/// Errors are kept separate from the UI so filesystem behavior can be tested
/// without starting a window.
#[derive(Debug)]
pub enum FolderError {
    InvalidName(String),
    AlreadyExists(String),
    NotDirectory(PathBuf),
    Io(io::Error),
}

impl fmt::Display for FolderError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidName(message) => write!(f, "{message}"),
            Self::AlreadyExists(name) => {
                write!(f, "Папка или файл с именем «{name}» уже существует.")
            }
            Self::NotDirectory(path) => {
                write!(f, "Каталог недоступен: {}", path.display())
            }
            Self::Io(error) => write!(f, "Ошибка файловой системы: {error}"),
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

/// Validate a single Windows path component.
///
/// Windows has a few rules that are useful to enforce before calling
/// `std::fs`: reserved device names, path separators, control characters and
/// trailing dots/spaces. The returned name is trimmed for a friendly UI.
pub fn validate_folder_name(input: &str) -> Result<String> {
    let name = input.trim();

    if name.is_empty() {
        return Err(FolderError::InvalidName(
            "Введите название папки.".to_owned(),
        ));
    }
    if name == "." || name == ".." {
        return Err(FolderError::InvalidName(
            "Это название зарезервировано Windows.".to_owned(),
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
            "Название содержит запрещённые символы: < > : \" / \\ | ? *"
                .to_owned(),
        ));
    }
    if name.ends_with(' ') || name.ends_with('.') {
        return Err(FolderError::InvalidName(
            "Windows не поддерживает пробел или точку в конце имени.".to_owned(),
        ));
    }
    if name.encode_utf16().count() > 255 {
        return Err(FolderError::InvalidName(
            "Название слишком длинное — максимум 255 символов.".to_owned(),
        ));
    }
    if is_reserved_windows_name(name) {
        return Err(FolderError::InvalidName(
            "Это имя зарезервировано Windows (CON, PRN, AUX, NUL, COM или LPT)."
                .to_owned(),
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

/// Filesystem operations for one selected root directory.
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

    /// Change the root only after checking that it is an existing directory.
    /// This prevents a typo in the path field from creating a new directory.
    pub fn set_root(&mut self, root: PathBuf) -> Result<()> {
        if !root.is_dir() {
            return Err(FolderError::NotDirectory(root));
        }
        self.root = root;
        Ok(())
    }

    /// List immediate child directories, sorted naturally for the UI.
    pub fn list_folders(&self) -> Result<Vec<FolderEntry>> {
        self.ensure_root()?;
        let mut folders = Vec::new();

        for item in fs::read_dir(&self.root)? {
            let item = item?;
            let path = item.path();
            if path.is_dir() {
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

    /// Create one child directory. Existing files and directories are never
    /// overwritten.
    pub fn create(&self, input_name: &str) -> Result<FolderEntry> {
        self.ensure_root()?;
        let name = validate_folder_name(input_name)?;
        let path = self.root.join(&name);

        match fs::create_dir(&path) {
            Ok(()) => Ok(FolderEntry { name, path }),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                Err(FolderError::AlreadyExists(name))
            }
            Err(error) => Err(FolderError::Io(error)),
        }
    }

    /// Rename a directory without replacing an existing destination.
    pub fn rename(&self, entry: &FolderEntry, input_name: &str) -> Result<FolderEntry> {
        self.ensure_root()?;
        if !entry.path.is_dir() {
            return Err(FolderError::NotDirectory(entry.path.clone()));
        }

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

        // On Windows, renaming only the letter case is a valid operation even
        // though the destination already resolves to the source directory.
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
                "xlone-hub-{label}-{}-{timestamp}-{id}",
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
    fn creates_and_renames_a_folder() {
        let directory = TestDir::new("rename");
        let manager = FolderManager::new(directory.path());

        let created = manager.create("  Мой проект  ").unwrap();
        assert_eq!(created.name, "Мой проект");
        assert!(created.path.is_dir());

        let renamed = manager.rename(&created, "Рабочее").unwrap();
        assert_eq!(renamed.name, "Рабочее");
        assert!(!created.path.exists());
        assert!(renamed.path.is_dir());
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
    fn lists_only_directories_in_sorted_order() {
        let directory = TestDir::new("list");
        let manager = FolderManager::new(directory.path());
        manager.create("zeta").unwrap();
        manager.create("Alpha").unwrap();
        fs::write(directory.path().join("notes.txt"), "not a folder").unwrap();

        let names: Vec<String> = manager
            .list_folders()
            .unwrap()
            .into_iter()
            .map(|entry| entry.name)
            .collect();
        assert_eq!(names, vec!["Alpha".to_owned(), "zeta".to_owned()]);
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
