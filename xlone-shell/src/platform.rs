use crate::folder::{FolderLabel, DESKTOP_INI, ICON_FILE, LABEL_FILE};
use std::{fs, io, path::Path};

fn write_folder_metadata(folder: &Path, label: FolderLabel) -> io::Result<()> {
    fs::write(folder.join(ICON_FILE), label.icon_bytes())?;
    let ini = format!(
        "[.ShellClassInfo]\r\nIconResource=.\\{ICON_FILE},0\r\nIconIndex=0\r\nConfirmFileOp=0\r\nInfoTip=Xlone Hub {label} folder\r\n",
        label = label.display_name()
    );
    fs::write(folder.join(DESKTOP_INI), ini)?;
    // Keep the marker hidden on Windows as well. It is metadata, not a
    // shortcut and is never counted toward the sixteen-item capacity.
    let _ = fs::metadata(folder.join(LABEL_FILE));
    Ok(())
}

#[cfg(windows)]
pub fn customize_folder(folder: &Path, label: FolderLabel) -> io::Result<()> {
    write_folder_metadata(folder, label)?;
    crate::win32::apply_folder_attributes(folder)
}

#[cfg(not(windows))]
pub fn customize_folder(folder: &Path, label: FolderLabel) -> io::Result<()> {
    write_folder_metadata(folder, label)
}

#[cfg(windows)]
pub fn create_shortcut(target: &Path, destination: &Path) -> io::Result<()> {
    crate::win32::create_shortcut(target, destination)
}

#[cfg(not(windows))]
pub fn create_shortcut(target: &Path, destination: &Path) -> io::Result<()> {
    // This branch is only for model tests on non-Windows hosts. Real shortcut
    // creation is implemented with IShellLinkW in the Windows module.
    fs::copy(target, destination).map(|_| ())
}
