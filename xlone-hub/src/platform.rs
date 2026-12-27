use std::{io, path::{Path, PathBuf}};

/// Open a file, folder or Windows shortcut with the default shell.
#[cfg(windows)]
pub fn open_path(path: &Path) -> io::Result<()> {
    windows::open_path(path)
}

#[cfg(not(windows))]
pub fn open_path(path: &Path) -> io::Result<()> {
    std::process::Command::new("xdg-open").arg(path).spawn().map(|_| ())
}

/// Create a real Windows shortcut without moving the original program/file.
#[cfg(windows)]
pub fn create_shortcut(target: &Path, destination: &Path) -> io::Result<()> {
    windows::create_shortcut(target, destination)
}

#[cfg(not(windows))]
pub fn create_shortcut(target: &Path, destination: &Path) -> io::Result<()> {
    std::fs::copy(target, destination).map(|_| ())
}

/// Install the current executable and register the desktop context menu.
/// The returned path is the executable used by the registered commands.
pub fn install() -> io::Result<PathBuf> {
    #[cfg(windows)]
    {
        windows::install()
    }
    #[cfg(not(windows))]
    {
        std::env::current_exe()
    }
}

/// Whether the per-user desktop commands are already installed.
pub fn is_installed() -> bool {
    #[cfg(windows)]
    {
        windows::is_installed()
    }
    #[cfg(not(windows))]
    {
        true
    }
}

#[cfg(windows)]
mod windows {
    use std::{
        ffi::c_void,
        fs, io,
        path::{Path, PathBuf},
        ptr,
    };

    type Hkey = *mut c_void;
    const HKEY_CURRENT_USER: Hkey = 0x8000_0001usize as Hkey;
    const KEY_WRITE: u32 = 0x0002_0006;
    const KEY_READ: u32 = 0x0002_0019;
    const REG_OPTION_NON_VOLATILE: u32 = 0;
    const REG_SZ: u32 = 1;
    const COINIT_APARTMENTTHREADED: u32 = 2;
    const CLSCTX_INPROC_SERVER: u32 = 1;
    const SHCNE_ASSOCCHANGED: u32 = 0x0800_0000;
    const SHCNF_IDLIST: u32 = 0;

    const IID_IUNKNOWN: Guid = Guid::new(0x0000_0000, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
    const IID_IShellLinkW: Guid = Guid::new(0x0000_14f9, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
    const IID_IPersistFile: Guid = Guid::new(0x0000_010b, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
    const CLSID_ShellLink: Guid = Guid::new(0x0002_1401, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);

    #[derive(Clone, Copy)]
    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    impl Guid {
        const fn new(data1: u32, data2: u16, data3: u16, data4: [u8; 8]) -> Self {
            Self { data1, data2, data3, data4 }
        }
    }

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
        fn SHChangeNotify(event: u32, flags: u32, item1: *const c_void, item2: *const c_void);
    }

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, model: u32) -> i32;
        fn CoUninitialize();
        fn CoCreateInstance(
            class: *const Guid,
            outer: *mut c_void,
            context: u32,
            iid: *const Guid,
            output: *mut *mut c_void,
        ) -> i32;
    }

    #[link(name = "advapi32")]
    extern "system" {
        fn RegCreateKeyExW(
            key: Hkey,
            subkey: *const u16,
            reserved: u32,
            class: *const u16,
            options: u32,
            access: u32,
            security: *mut c_void,
            result: *mut Hkey,
            disposition: *mut u32,
        ) -> i32;
        fn RegOpenKeyExW(
            key: Hkey,
            subkey: *const u16,
            options: u32,
            access: u32,
            result: *mut Hkey,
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

    fn wide_path(path: &Path) -> Vec<u16> {
        wide(&path.to_string_lossy())
    }

    fn io_error(code: i32, context: &str) -> io::Error {
        io::Error::new(
            io::ErrorKind::Other,
            format!("{context} (код 0x{:08X})", code as u32),
        )
    }

    fn notify_shell() {
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, ptr::null(), ptr::null()) }
    }

    pub fn open_path(path: &Path) -> io::Result<()> {
        let path = wide_path(path);
        let operation = wide("open");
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
                format!("Windows не смог открыть объект (код {result})."),
            ))
        }
    }

    /// Owns a COM interface pointer and releases it exactly once.
    struct ComPtr(*mut c_void);

    impl ComPtr {
        unsafe fn from_raw(pointer: *mut c_void) -> Self {
            Self(pointer)
        }

        fn as_ptr(&self) -> *mut c_void {
            self.0
        }
    }

    impl Drop for ComPtr {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    let vtbl = *(self.0 as *mut *const *const c_void);
                    let release: unsafe extern "system" fn(*mut c_void) -> i32 =
                        std::mem::transmute_copy(&*vtbl.add(2));
                    release(self.0);
                }
            }
        }
    }

    /// Call a method in an external COM vtable. Index zero is IUnknown's
    /// QueryInterface; the first three slots are the IUnknown methods.
    macro_rules! com_call {
        ($object:expr, $index:expr, $ty:ty $(, $arg:expr)* $(,)?) => {{
            let object = $object;
            let vtbl = *(object as *mut *const *const c_void);
            let function: $ty = std::mem::transmute_copy(&*vtbl.add($index));
            function(object $(, $arg)*)
        }};
    }

    unsafe fn query_interface(
        object: *mut c_void,
        iid: *const Guid,
        output: *mut *mut c_void,
    ) -> i32 {
        com_call!(
            object,
            0,
            unsafe extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32,
            iid,
            output
        )
    }

    struct ComInit {
        initialized: bool,
    }

    impl ComInit {
        fn new() -> io::Result<Self> {
            let result = unsafe { CoInitializeEx(ptr::null_mut(), COINIT_APARTMENTTHREADED) };
            const RPC_E_CHANGED_MODE: i32 = 0x8001_0106u32 as i32;
            if result >= 0 {
                Ok(Self { initialized: true })
            } else if result == RPC_E_CHANGED_MODE {
                // Another COM model is already active on this thread. COM
                // interfaces can still be used, but this call owns no init.
                Ok(Self { initialized: false })
            } else {
                Err(io_error(result, "Не удалось инициализировать Windows COM"))
            }
        }
    }

    impl Drop for ComInit {
        fn drop(&mut self) {
            if self.initialized {
                unsafe { CoUninitialize() }
            }
        }
    }

    pub fn create_shortcut(target: &Path, destination: &Path) -> io::Result<()> {
        let _com = ComInit::new()?;
        unsafe {
            let mut raw_link: *mut c_void = ptr::null_mut();
            let result = CoCreateInstance(
                &CLSID_ShellLink,
                ptr::null_mut(),
                CLSCTX_INPROC_SERVER,
                &IID_IShellLinkW,
                &mut raw_link,
            );
            if result < 0 || raw_link.is_null() {
                return Err(io_error(result, "Не удалось создать ярлык Windows"));
            }
            let link = ComPtr::from_raw(raw_link);
            let target_wide = wide_path(target);
            let result = com_call!(
                link.as_ptr(),
                20,
                unsafe extern "system" fn(*mut c_void, *const u16) -> i32,
                target_wide.as_ptr()
            );
            if result < 0 {
                return Err(io_error(result, "Не удалось указать программу для ярлыка"));
            }

            let working = target
                .parent()
                .filter(|path| !path.as_os_str().is_empty())
                .unwrap_or(target);
            let working_wide = wide_path(working);
            let result = com_call!(
                link.as_ptr(),
                9,
                unsafe extern "system" fn(*mut c_void, *const u16) -> i32,
                working_wide.as_ptr()
            );
            if result < 0 {
                return Err(io_error(result, "Не удалось указать каталог ярлыка"));
            }

            let mut raw_persist: *mut c_void = ptr::null_mut();
            let result = query_interface(link.as_ptr(), &IID_IPersistFile, &mut raw_persist);
            if result < 0 || raw_persist.is_null() {
                return Err(io_error(result, "Windows не поддерживает сохранение ярлыка"));
            }
            let persist = ComPtr::from_raw(raw_persist);
            let destination_wide = wide_path(destination);
            let result = com_call!(
                persist.as_ptr(),
                6,
                unsafe extern "system" fn(*mut c_void, *const u16, i32) -> i32,
                destination_wide.as_ptr(),
                1
            );
            if result < 0 {
                return Err(io_error(result, "Не удалось сохранить ярлык"));
            }
            Ok(())
        }
    }

    fn installed_executable() -> io::Result<PathBuf> {
        let local = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .or_else(|| {
                std::env::var_os("USERPROFILE")
                    .map(PathBuf::from)
                    .map(|profile| profile.join("AppData").join("Local"))
            })
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Не найден каталог пользователя"))?;
        Ok(local.join("Xlone").join("xlone-desktop.exe"))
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
                    ptr::null_mut(),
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
            unsafe { RegCloseKey(key) };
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
        unsafe { RegCloseKey(key) };
        if result == 0 {
            Ok(())
        } else {
            Err(io::Error::from_raw_os_error(result))
        }
    }

    fn command(executable: &Path, arguments: &str) -> String {
        format!("\"{}\" {arguments}", executable.to_string_lossy())
    }

    fn register(executable: &Path) -> io::Result<()> {
        let background = "Software\\Classes\\Directory\\Background\\shell";
        let create = format!("{background}\\XloneCreateArea");
        let open = format!("{background}\\XloneOpenAreas");
        set_default(&create, "Xlone: новая область")?;
        set_default(&format!("{create}\\command"), &command(executable, "--create-area"))?;
        set_default(&open, "Xlone: открыть области")?;
        set_default(&format!("{open}\\command"), &command(executable, "--open-areas"))?;

        // A folder can also be opened directly from its own right-click menu.
        let directory = "Software\\Classes\\Directory\\shell\\XloneOpenArea";
        set_default(directory, "Xlone: открыть область")?;
        set_default(
            &format!("{directory}\\command"),
            &command(executable, "--open-area \"%1\""),
        )?;
        notify_shell();
        Ok(())
    }

    pub fn install() -> io::Result<PathBuf> {
        let current = std::env::current_exe()?;
        let destination = installed_executable()?;
        if current != destination {
            if let Some(parent) = destination.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::copy(&current, &destination)?;
        }
        register(&destination)?;
        Ok(destination)
    }

    pub fn is_installed() -> bool {
        let Ok(executable) = installed_executable() else {
            return false;
        };
        if !executable.is_file() {
            return false;
        }
        let key_path = wide("Software\\Classes\\Directory\\Background\\shell\\XloneOpenAreas\\command");
        let mut key = ptr::null_mut();
        let result = unsafe {
            RegOpenKeyExW(HKEY_CURRENT_USER, key_path.as_ptr(), 0, KEY_READ, &mut key)
        };
        if result != 0 {
            return false;
        }
        unsafe { RegCloseKey(key) };
        true
    }

    #[cfg(test)]
    mod tests {
        use super::{command, create_shortcut};
        use std::{
            fs,
            path::Path,
            time::{SystemTime, UNIX_EPOCH},
        };

        #[test]
        fn command_quotes_the_executable_path() {
            assert_eq!(
                command(Path::new("C:\\Program Files\\Xlone\\xlone-desktop.exe"), "--create-area"),
                "\"C:\\Program Files\\Xlone\\xlone-desktop.exe\" --create-area"
            );
        }

        #[test]
        fn creates_a_real_windows_shortcut() {
            let nonce = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let root = std::env::temp_dir().join(format!(
                "xlone-shortcut-{}-{nonce}",
                std::process::id()
            ));
            fs::create_dir_all(&root).unwrap();
            let target = root.join("target.exe");
            let destination = root.join("program.lnk");
            fs::write(&target, b"test").unwrap();

            create_shortcut(&target, &destination).unwrap();
            assert!(destination.is_file());
            fs::remove_dir_all(root).unwrap();
        }
    }
}
