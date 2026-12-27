use std::{io, path::Path, process::Command};

/// Open a folder, file or Windows shortcut with the default shell.
#[cfg(windows)]
pub fn open_path(path: &Path) -> io::Result<()> {
    Command::new("explorer.exe").arg(path).spawn().map(|_| ())
}

#[cfg(not(windows))]
pub fn open_path(path: &Path) -> io::Result<()> {
    Command::new("xdg-open").arg(path).spawn().map(|_| ())
}

/// Create a Windows `.lnk` shortcut without moving the original program/file.
///
/// The paths are passed through environment variables rather than interpolated
/// into PowerShell code, so spaces and special characters in paths are safe.
#[cfg(windows)]
pub fn create_shortcut(target: &Path, destination: &Path) -> io::Result<()> {
    const SCRIPT: &str = r#"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($env:XLONE_SHORTCUT_PATH)
$shortcut.TargetPath = $env:XLONE_SHORTCUT_TARGET
$shortcut.WorkingDirectory = $env:XLONE_SHORTCUT_WORKING
$shortcut.Save()
"#;
    let working_directory = target
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or(target);
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", SCRIPT])
        .env("XLONE_SHORTCUT_PATH", destination.as_os_str())
        .env("XLONE_SHORTCUT_TARGET", target.as_os_str())
        .env("XLONE_SHORTCUT_WORKING", working_directory.as_os_str())
        .output()?;

    if output.status.success() {
        Ok(())
    } else {
        let message = String::from_utf8_lossy(&output.stderr);
        Err(io::Error::new(
            io::ErrorKind::Other,
            format!("Не удалось создать ярлык: {}", message.trim()),
        ))
    }
}

/// Keep the model testable on non-Windows hosts. The real Windows build uses
/// the COM-based implementation above.
#[cfg(not(windows))]
pub fn create_shortcut(target: &Path, destination: &Path) -> io::Result<()> {
    std::fs::copy(target, destination).map(|_| ())
}
