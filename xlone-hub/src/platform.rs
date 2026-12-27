use std::{io, path::Path, process::Command};

/// Open a folder, file or Windows shortcut with the default shell.
#[cfg(windows)]
pub fn open_path(path: &Path) -> io::Result<()> {
    use std::ffi::c_void;
    use std::ptr;

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            operation: *const u16,
            file: *const u16,
            parameters: *const u16,
            directory: *const u16,
            show_command: i32,
        ) -> isize;
    }

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(std::iter::once(0)).collect()
    }

    let path = wide(&path.to_string_lossy());
    let operation = wide("open");
    // SW_SHOWNORMAL. ShellExecuteW also understands .lnk files, so launching
    // an item does not require Explorer or a command-line interpreter.
    let result = unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            operation.as_ptr(),
            path.as_ptr(),
            ptr::null(),
            ptr::null(),
            1,
        )
    };
    if result > 32 {
        Ok(())
    } else {
        Err(io::Error::new(
            io::ErrorKind::Other,
            format!("Windows Shell не смог открыть объект (код {result})."),
        ))
    }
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
/// the system shortcut API through the script above.
#[cfg(not(windows))]
pub fn create_shortcut(target: &Path, destination: &Path) -> io::Result<()> {
    std::fs::copy(target, destination).map(|_| ())
}

/// Register the two per-user Desktop context-menu commands. This is done by
/// the widget itself; the user does not need to run reg.exe or a shell command.
#[cfg(windows)]
pub fn register_desktop_context_menu() -> io::Result<()> {
    windows_registry::register_desktop_context_menu()
}

#[cfg(not(windows))]
pub fn register_desktop_context_menu() -> io::Result<()> {
    Ok(())
}

#[cfg(windows)]
mod windows_registry {
    use std::{ffi::c_void, io, path::Path, ptr};

    type Hkey = *mut c_void;
    const HKEY_CURRENT_USER: Hkey = 0x8000_0001usize as Hkey;
    const KEY_WRITE: u32 = 0x0002_0006;
    const REG_OPTION_NON_VOLATILE: u32 = 0;
    const REG_SZ: u32 = 1;

    #[link(name = "advapi32")]
    extern "system" {
        fn RegCreateKeyExW(
            key: Hkey,
            subkey: *const u16,
            reserved: u32,
            class: *const u16,
            options: u32,
            access: u32,
            security: *const c_void,
            result: *mut Hkey,
            disposition: *mut u32,
        ) -> i32;
        fn RegSetValueExW(
            key: Hkey,
            name: *const u16,
            reserved: u32,
            kind: u32,
            data: *const u8,
            size: u32,
        ) -> i32;
        fn RegCloseKey(key: Hkey) -> i32;
    }

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn create_key(path: &str) -> io::Result<Hkey> {
        let mut current = String::new();
        let components: Vec<&str> = path.split('\\').collect();
        for (index, component) in components.iter().enumerate() {
            if !current.is_empty() {
                current.push('\\');
            }
            current.push_str(component);
            let wide_path = wide(&current);
            let mut key = ptr::null_mut();
            let result = unsafe {
                RegCreateKeyExW(
                    HKEY_CURRENT_USER,
                    wide_path.as_ptr(),
                    0,
                    ptr::null(),
                    REG_OPTION_NON_VOLATILE,
                    KEY_WRITE,
                    ptr::null(),
                    &mut key,
                    ptr::null_mut(),
                )
            };
            if result != 0 {
                return Err(io::Error::from_raw_os_error(result));
            }
            if index + 1 == components.len() {
                return Ok(key);
            }
            unsafe {
                RegCloseKey(key);
            }
        }
        Err(io::Error::new(io::ErrorKind::InvalidInput, "Пустой реестровый путь"))
    }

    fn set_default(path: &str, value: &str) -> io::Result<()> {
        let key = create_key(path)?;
        let value = wide(value);
        let result = unsafe {
            RegSetValueExW(
                key,
                ptr::null(),
                0,
                REG_SZ,
                value.as_ptr() as *const u8,
                (value.len() * 2) as u32,
            )
        };
        unsafe {
            RegCloseKey(key);
        }
        if result == 0 {
            Ok(())
        } else {
            Err(io::Error::from_raw_os_error(result))
        }
    }

    fn desktop_command(executable: &Path, action: &str) -> String {
        format!("\"{}\" {action}", executable.to_string_lossy())
    }

    pub fn register_desktop_context_menu() -> io::Result<()> {
        let executable = std::env::current_exe()?;
        let root = "Software\\Classes\\Directory\\Background\\shell";
        let create = format!("{root}\\XloneDesktopCreate");
        let open = format!("{root}\\XloneDesktopOpen");

        set_default(&create, "Xlone: новая область")?;
        set_default(
            &format!("{create}\\command"),
            &desktop_command(&executable, "--create-area"),
        )?;
        set_default(&open, "Xlone: открыть области")?;
        set_default(
            &format!("{open}\\command"),
            &desktop_command(&executable, "--open-panel"),
        )?;
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::desktop_command;
        use std::path::Path;

        #[test]
        fn command_quotes_the_executable_path() {
            let command = desktop_command(
                Path::new("C:\\Program Files\\Xlone\\xlone-desktop.exe"),
                "--create-area",
            );
            assert_eq!(
                command,
                "\"C:\\Program Files\\Xlone\\xlone-desktop.exe\" --create-area"
            );
        }
    }
}
