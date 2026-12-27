//! COM class factory, shell-extension object, and per-user registration.
#![allow(non_snake_case, non_camel_case_types, dead_code)]

use crate::{
    commands::{self, Command},
    win32::*,
};
use std::{
    ffi::{c_void, CStr},
    ptr,
    sync::{
        atomic::{AtomicI32, Ordering},
        Mutex,
    },
};

pub const CLSID_XLONE: GUID = GUID::new(0x7d4a2e10, 0x5c6b, 0x4f8a, [0x9e, 0x21, 0x3b, 0x7c, 0x0d, 0x64, 0xa8, 0x52]);
pub const CLSID_XLONE_STRING: &str = "{7D4A2E10-5C6B-4F8A-9E21-3B7C0D64A852}";
const IID_ICLASSFACTORY: GUID = GUID::new(0x00000001, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
const CLASS_E_CLASSNOTAVAILABLE: HRESULT = 0x80040111u32 as i32;
const CMF_DEFAULTONLY: u32 = 1;
const CMF_VERBSONLY: u32 = 0x0020;
const MF_BYPOSITION: u32 = 0x0400;
const MF_STRING: u32 = 0;
const GCS_VERBA: u32 = 0;
const GCS_HELPTEXTA: u32 = 1;
const GCS_VALIDATEA: u32 = 2;
const GCS_VERBW: u32 = 4;
const GCS_HELPTEXTW: u32 = 5;
const GCS_VALIDATEW: u32 = 6;
const GCS_UNICODE: u32 = 4;

static OBJECT_COUNT: AtomicI32 = AtomicI32::new(0);
static SERVER_LOCK: AtomicI32 = AtomicI32::new(0);

#[derive(Default)]
struct ExtensionState {
    folder: Option<std::path::PathBuf>,
    selected: Vec<std::path::PathBuf>,
    command_base: u32,
    commands: Vec<Command>,
}

struct ComState {
    refs: AtomicI32,
    state: Mutex<ExtensionState>,
    primary: *mut ShellExtInterface,
    secondary: *mut ContextMenuInterface,
}

#[repr(C)]
struct InterfaceHeader {
    vtbl: *const c_void,
    state: *mut ComState,
}

#[repr(C)]
struct ShellExtInterface {
    vtbl: *const ShellExtVtbl,
    state: *mut ComState,
}

#[repr(C)]
struct ContextMenuInterface {
    vtbl: *const ContextMenuVtbl,
    state: *mut ComState,
}

type QueryInterfaceFn = unsafe extern "system" fn(
    *mut c_void,
    *const GUID,
    *mut *mut c_void,
) -> HRESULT;
type AddRefFn = unsafe extern "system" fn(*mut c_void) -> i32;
type ReleaseFn = unsafe extern "system" fn(*mut c_void) -> i32;

#[repr(C)]
struct ShellExtVtbl {
    query_interface: QueryInterfaceFn,
    add_ref: AddRefFn,
    release: ReleaseFn,
    initialize: unsafe extern "system" fn(
        *mut c_void,
        *const c_void,
        *mut c_void,
        HKEY,
    ) -> HRESULT,
}

#[repr(C)]
struct ContextMenuVtbl {
    query_interface: QueryInterfaceFn,
    add_ref: AddRefFn,
    release: ReleaseFn,
    query_context_menu: unsafe extern "system" fn(
        *mut c_void,
        HMENU,
        u32,
        u32,
        u32,
        u32,
    ) -> HRESULT,
    invoke_command: unsafe extern "system" fn(
        *mut c_void,
        *const CMINVOKECOMMANDINFO,
    ) -> HRESULT,
    get_command_string: unsafe extern "system" fn(
        *mut c_void,
        usize,
        u32,
        *const u32,
        PSTR,
        u32,
    ) -> HRESULT,
}

static SHELL_EXT_VTBL: ShellExtVtbl = ShellExtVtbl {
    query_interface: extension_query_interface,
    add_ref: extension_add_ref,
    release: extension_release,
    initialize: extension_initialize,
};

static CONTEXT_MENU_VTBL: ContextMenuVtbl = ContextMenuVtbl {
    query_interface: extension_query_interface,
    add_ref: extension_add_ref,
    release: extension_release,
    query_context_menu: query_context_menu,
    invoke_command: invoke_command,
    get_command_string: get_command_string,
};

unsafe fn state_from_interface(this: *mut c_void) -> *mut ComState {
    (*(this as *mut InterfaceHeader)).state
}

unsafe fn add_ref_state(state: *mut ComState) -> i32 {
    (*state).refs.fetch_add(1, Ordering::Relaxed) + 1
}

unsafe fn destroy_state(state: *mut ComState) {
    let primary = (*state).primary;
    let secondary = (*state).secondary;
    if !primary.is_null() {
        drop(Box::from_raw(primary));
    }
    if !secondary.is_null() {
        drop(Box::from_raw(secondary));
    }
    drop(Box::from_raw(state));
    OBJECT_COUNT.fetch_sub(1, Ordering::AcqRel);
}

unsafe fn release_state(state: *mut ComState) -> i32 {
    let previous = (*state).refs.fetch_sub(1, Ordering::AcqRel);
    if previous == 1 {
        destroy_state(state);
        0
    } else {
        previous - 1
    }
}

unsafe extern "system" fn extension_query_interface(
    this: *mut c_void,
    iid: *const GUID,
    output: *mut *mut c_void,
) -> HRESULT {
    if output.is_null() {
        return E_POINTER;
    }
    *output = ptr::null_mut();
    if iid.is_null() {
        return E_INVALIDARG;
    }
    let state = state_from_interface(this);
    if state.is_null() {
        return E_POINTER;
    }
    let requested = *iid;
    let interface = if requested == IID_IUNKNOWN || requested == IID_IShellExtInit {
        (*state).primary as *mut c_void
    } else if requested == IID_IContextMenu {
        (*state).secondary as *mut c_void
    } else {
        return E_NOINTERFACE;
    };
    if interface.is_null() {
        return E_NOINTERFACE;
    }
    add_ref_state(state);
    *output = interface;
    S_OK
}

unsafe extern "system" fn extension_add_ref(this: *mut c_void) -> i32 {
    add_ref_state(state_from_interface(this))
}

unsafe extern "system" fn extension_release(this: *mut c_void) -> i32 {
    release_state(state_from_interface(this))
}

unsafe extern "system" fn extension_initialize(
    this: *mut c_void,
    pidl_folder: *const c_void,
    data_object: *mut c_void,
    _registry_key: HKEY,
) -> HRESULT {
    let state = state_from_interface(this);
    {
        let mut current = (*state).state.lock().unwrap_or_else(|error| error.into_inner());
        current.folder = None;
        current.selected.clear();
        current.command_base = 0;
        current.commands.clear();
    }
    let folder = path_from_pidl(pidl_folder);
    let selected = if data_object.is_null() {
        Vec::new()
    } else {
        match read_hdrop(data_object) {
            Ok(paths) => paths,
            Err(hr) => return hr,
        }
    };
    let mut current = (*state).state.lock().unwrap_or_else(|error| error.into_inner());
    current.folder = folder;
    current.selected = selected;
    S_OK
}

fn snapshot(state: &ComState) -> (Option<std::path::PathBuf>, Vec<std::path::PathBuf>, u32, Vec<Command>) {
    let state = state.state.lock().unwrap_or_else(|error| error.into_inner());
    (
        state.folder.clone(),
        state.selected.clone(),
        state.command_base,
        state.commands.clone(),
    )
}

unsafe extern "system" fn query_context_menu(
    this: *mut c_void,
    menu: HMENU,
    index_menu: u32,
    id_cmd_first: u32,
    id_cmd_last: u32,
    flags: u32,
) -> HRESULT {
    if flags & (CMF_DEFAULTONLY | CMF_VERBSONLY) != 0 {
        return S_OK;
    }
    let state = state_from_interface(this);
    let (folder, selected, _, _) = snapshot(&*state);
    let available = commands::commands_for(&folder, &selected);
    // idCmdLast is inclusive. QueryContextMenu returns the number of inserted
    // commands as a positive HRESULT code (not idCmdFirst plus that count).
    let capacity = if id_cmd_last >= id_cmd_first {
        (id_cmd_last as u64 - id_cmd_first as u64 + 1).min(usize::MAX as u64) as usize
    } else {
        0
    };
    let mut inserted = Vec::new();
    for (offset, command) in available.into_iter().enumerate().take(capacity) {
        let label = wide_from_str(&command.label());
        let id = match id_cmd_first.checked_add(offset as u32) {
            Some(id) => id,
            None => return E_FAIL,
        };
        let result = InsertMenuW(
            menu,
            index_menu.saturating_add(offset as u32),
            MF_BYPOSITION | MF_STRING,
            id as usize,
            label.as_ptr(),
        );
        if result == 0 {
            // Do not leave a partially populated menu after a failed insertion.
            for _ in 0..inserted.len() {
                delete_menu(menu, index_menu, MF_BYPOSITION);
            }
            let mut state = (*state).state.lock().unwrap_or_else(|error| error.into_inner());
            state.command_base = 0;
            state.commands.clear();
            return E_FAIL;
        }
        inserted.push(command);
    }
    let mut state = (*state).state.lock().unwrap_or_else(|error| error.into_inner());
    state.command_base = id_cmd_first;
    state.commands = inserted.clone();
    // IContextMenu returns the command-offset count, not idCmdFirst plus the
    // count. windows-rs's safe wrapper hides this positive HRESULT code.
    inserted.len() as HRESULT
}

unsafe fn command_from_invoke(
    info: &CMINVOKECOMMANDINFO,
    base: u32,
    commands: &[Command],
) -> Option<Command> {
    if info.lpVerb.is_null() {
        return None;
    }
    let address = info.lpVerb as usize;
    if address <= u16::MAX as usize {
        let offset = (address as u32).wrapping_sub(base) as usize;
        return commands.get(offset).copied();
    }
    let verb = CStr::from_ptr(info.lpVerb).to_string_lossy();
    commands
        .iter()
        .copied()
        .find(|command| command.verb().eq_ignore_ascii_case(&verb))
}

unsafe extern "system" fn invoke_command(
    this: *mut c_void,
    info: *const CMINVOKECOMMANDINFO,
) -> HRESULT {
    if info.is_null() {
        return E_POINTER;
    }
    if ((*info).cbSize as usize) < std::mem::size_of::<CMINVOKECOMMANDINFO>() {
        return E_INVALIDARG;
    }
    let state = state_from_interface(this);
    let (folder, selected, base, available) = snapshot(&*state);
    let command = match command_from_invoke(&*info, base, &available) {
        Some(command) => command,
        None => return E_INVALIDARG,
    };
    match commands::execute(command, &folder, &selected) {
        Ok(()) => S_OK,
        Err(message) => {
            show_error(&message);
            E_FAIL
        }
    }
}

unsafe fn copy_command_text(output: PSTR, capacity: u32, text: &str, unicode: bool) -> HRESULT {
    if output.is_null() || capacity == 0 {
        return E_INVALIDARG;
    }
    if unicode {
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        if wide.len() > capacity as usize {
            return E_INVALIDARG;
        }
        ptr::copy_nonoverlapping(wide.as_ptr(), output as *mut u16, wide.len());
    } else {
        let mut bytes = text.as_bytes().to_vec();
        bytes.push(0);
        if bytes.len() > capacity as usize {
            return E_INVALIDARG;
        }
        ptr::copy_nonoverlapping(bytes.as_ptr(), output as *mut u8, bytes.len());
    }
    S_OK
}

unsafe extern "system" fn get_command_string(
    this: *mut c_void,
    id_command: usize,
    kind: u32,
    _reserved: *const u32,
    output: PSTR,
    capacity: u32,
) -> HRESULT {
    let state = state_from_interface(this);
    let (_, _, _, available) = snapshot(&*state);
    let command = match available.get(id_command) {
        Some(command) => *command,
        None => return E_INVALIDARG,
    };
    if kind == GCS_VALIDATEA || kind == GCS_VALIDATEW {
        return S_OK;
    }
    let unicode = kind == GCS_VERBW
        || kind == GCS_HELPTEXTW
        || (kind & GCS_UNICODE != 0 && kind != GCS_VERBA && kind != GCS_HELPTEXTA);
    let text = if kind == GCS_VERBA || kind == GCS_VERBW {
        command.verb()
    } else {
        command.label()
    };
    copy_command_text(output, capacity, &text, unicode)
}

fn create_extension() -> *mut c_void {
    unsafe {
        let state = Box::new(ComState {
            refs: AtomicI32::new(1),
            state: Mutex::new(ExtensionState::default()),
            primary: ptr::null_mut(),
            secondary: ptr::null_mut(),
        });
        let state_ptr = Box::into_raw(state);
        let primary = Box::new(ShellExtInterface {
            vtbl: &SHELL_EXT_VTBL,
            state: state_ptr,
        });
        let secondary = Box::new(ContextMenuInterface {
            vtbl: &CONTEXT_MENU_VTBL,
            state: state_ptr,
        });
        let primary_ptr = Box::into_raw(primary);
        let secondary_ptr = Box::into_raw(secondary);
        (*state_ptr).primary = primary_ptr;
        (*state_ptr).secondary = secondary_ptr;
        OBJECT_COUNT.fetch_add(1, Ordering::AcqRel);
        primary_ptr as *mut c_void
    }
}

#[repr(C)]
struct ClassFactory {
    vtbl: *const ClassFactoryVtbl,
    refs: AtomicI32,
    class_id: GUID,
}

#[repr(C)]
struct ClassFactoryVtbl {
    query_interface: QueryInterfaceFn,
    add_ref: AddRefFn,
    release: ReleaseFn,
    create_instance: unsafe extern "system" fn(
        *mut c_void,
        *mut c_void,
        *const GUID,
        *mut *mut c_void,
    ) -> HRESULT,
    lock_server: unsafe extern "system" fn(*mut c_void, BOOL) -> HRESULT,
}

static CLASS_FACTORY_VTBL: ClassFactoryVtbl = ClassFactoryVtbl {
    query_interface: factory_query_interface,
    add_ref: factory_add_ref,
    release: factory_release,
    create_instance: factory_create_instance,
    lock_server: factory_lock_server,
};

unsafe extern "system" fn factory_query_interface(
    this: *mut c_void,
    iid: *const GUID,
    output: *mut *mut c_void,
) -> HRESULT {
    if output.is_null() {
        return E_POINTER;
    }
    *output = ptr::null_mut();
    if iid.is_null() {
        return E_INVALIDARG;
    }
    if *iid != IID_IUNKNOWN && *iid != IID_ICLASSFACTORY {
        return E_NOINTERFACE;
    }
    (*(this as *mut ClassFactory)).refs.fetch_add(1, Ordering::Relaxed);
    *output = this;
    S_OK
}

unsafe extern "system" fn factory_add_ref(this: *mut c_void) -> i32 {
    (*(this as *mut ClassFactory))
        .refs
        .fetch_add(1, Ordering::Relaxed)
        + 1
}

unsafe extern "system" fn factory_release(this: *mut c_void) -> i32 {
    let factory = this as *mut ClassFactory;
    let previous = (*factory).refs.fetch_sub(1, Ordering::AcqRel);
    if previous == 1 {
        drop(Box::from_raw(factory));
        OBJECT_COUNT.fetch_sub(1, Ordering::AcqRel);
        0
    } else {
        previous - 1
    }
}

unsafe extern "system" fn factory_create_instance(
    this: *mut c_void,
    outer: *mut c_void,
    iid: *const GUID,
    output: *mut *mut c_void,
) -> HRESULT {
    if !outer.is_null() {
        return CLASS_E_NOAGGREGATION;
    }
    if output.is_null() || iid.is_null() {
        return E_POINTER;
    }
    *output = ptr::null_mut();
    let class_id = (*(this as *mut ClassFactory)).class_id;
    if class_id == crate::icon::CLSID_XLONE_ICON {
        return crate::icon::create_instance(iid, output);
    }
    let extension = create_extension();
    let hr = query_interface(extension, iid, output);
    // create_extension owns the initial reference. QueryInterface returned a
    // new reference to the caller, so drop only that initial reference.
    release(extension);
    hr
}

unsafe extern "system" fn factory_lock_server(_this: *mut c_void, lock: BOOL) -> HRESULT {
    if lock != 0 {
        SERVER_LOCK.fetch_add(1, Ordering::AcqRel);
    } else {
        SERVER_LOCK.fetch_sub(1, Ordering::AcqRel);
    }
    S_OK
}

#[no_mangle]
pub unsafe extern "system" fn DllGetClassObject(
    class: *const GUID,
    iid: *const GUID,
    output: *mut *mut c_void,
) -> HRESULT {
    if class.is_null() || iid.is_null() || output.is_null() {
        return E_POINTER;
    }
    *output = ptr::null_mut();
    let class_id = *class;
    if class_id != CLSID_XLONE && class_id != crate::icon::CLSID_XLONE_ICON {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory = Box::new(ClassFactory {
        vtbl: &CLASS_FACTORY_VTBL,
        refs: AtomicI32::new(1),
        class_id,
    });
    let factory = Box::into_raw(factory);
    OBJECT_COUNT.fetch_add(1, Ordering::AcqRel);
    let hr = query_interface(factory as *mut c_void, iid, output);
    // As with the extension object, drop the factory's initial reference after
    // QueryInterface has transferred a new reference to the caller.
    release(factory as *mut c_void);
    hr
}

#[no_mangle]
pub extern "system" fn DllCanUnloadNow() -> HRESULT {
    if OBJECT_COUNT.load(Ordering::Acquire) == 0
        && crate::icon::object_count() == 0
        && SERVER_LOCK.load(Ordering::Acquire) == 0
    {
        S_OK
    } else {
        S_FALSE
    }
}

#[no_mangle]
pub unsafe extern "system" fn DllMain(
    instance: HINSTANCE,
    reason: u32,
    _reserved: *mut c_void,
) -> BOOL {
    if reason == 1 {
        DLL_INSTANCE.store(instance, Ordering::Relaxed);
    }
    1
}

fn win32_hr(error: i32) -> HRESULT {
    if error == 0 {
        S_OK
    } else {
        (0x80070000u32 | (error as u32 & 0x0000ffff)) as HRESULT
    }
}

fn create_registry_key(path: &str) -> Result<HKEY, i32> {
    let mut current = String::new();
    let components: Vec<&str> = path.split('\\').collect();
    for (index, component) in components.iter().enumerate() {
        if !current.is_empty() {
            current.push('\\');
        }
        current.push_str(component);
        let wide = wide_from_str(&current);
        let mut key: HKEY = ptr::null_mut();
        let error = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                wide.as_ptr(),
                0,
                ptr::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_WRITE,
                ptr::null_mut(),
                &mut key,
                ptr::null_mut(),
            )
        };
        if error != 0 {
            return Err(error);
        }
        if index + 1 != components.len() {
            unsafe {
                RegCloseKey(key);
            }
        } else {
            return Ok(key);
        }
    }
    Err(2)
}

fn set_registry_value(path: &str, name: Option<&str>, value: &str) -> Result<(), i32> {
    let key = create_registry_key(path)?;
    let name_wide = name.map(wide_from_str);
    let value_wide = wide_from_str(value);
    let result = unsafe {
        RegSetValueExW(
            key,
            name_wide
                .as_ref()
                .map(|name| name.as_ptr())
                .unwrap_or(ptr::null()),
            0,
            REG_SZ,
            value_wide.as_ptr() as *const u8,
            (value_wide.len() * 2) as u32,
        )
    };
    unsafe {
        RegCloseKey(key);
    }
    if result == 0 {
        Ok(())
    } else {
        Err(result)
    }
}

fn registration_error(result: Result<(), i32>) -> HRESULT {
    match result {
        Ok(()) => S_OK,
        Err(error) => win32_hr(error),
    }
}

fn register_keys(dll_path: &str) -> Result<(), i32> {
    let clsid_path = format!("Software\\Classes\\CLSID\\{CLSID_XLONE_STRING}");
    set_registry_value(&clsid_path, None, "Xlone Hub Shell Extension")?;
    set_registry_value(&format!("{clsid_path}\\InProcServer32"), None, dll_path)?;
    set_registry_value(
        &format!("{clsid_path}\\InProcServer32"),
        Some("ThreadingModel"),
        "Apartment",
    )?;
    set_registry_value(
        &format!("Software\\Classes\\XloneHub.ShellExtension\\CLSID"),
        None,
        CLSID_XLONE_STRING,
    )?;
    let icon_clsid_path = format!(
        "Software\\Classes\\CLSID\\{}",
        crate::icon::CLSID_XLONE_ICON_STRING
    );
    set_registry_value(&icon_clsid_path, None, "Xlone Hub Rounded Icon Handler")?;
    set_registry_value(
        &format!("{icon_clsid_path}\\InProcServer32"),
        None,
        dll_path,
    )?;
    set_registry_value(
        &format!("{icon_clsid_path}\\InProcServer32"),
        Some("ThreadingModel"),
        "Apartment",
    )?;
    for handler in [
        "Software\\Classes\\.lnk\\ShellEx\\IconHandler",
        "Software\\Classes\\lnkfile\\ShellEx\\IconHandler",
    ] {
        set_registry_value(handler, None, crate::icon::CLSID_XLONE_ICON_STRING)?;
    }
    for handler in [
        "Software\\Classes\\Directory\\Background\\ShellEx\\ContextMenuHandlers\\Xlone Hub",
        "Software\\Classes\\Directory\\ShellEx\\ContextMenuHandlers\\Xlone Hub",
        "Software\\Classes\\*\\ShellEx\\ContextMenuHandlers\\Xlone Hub",
        "Software\\Classes\\.lnk\\ShellEx\\ContextMenuHandlers\\Xlone Hub",
    ] {
        set_registry_value(handler, None, CLSID_XLONE_STRING)?;
    }
    Ok(())
}

fn unregister_keys() -> Result<(), i32> {
    for path in [
        format!("Software\\Classes\\CLSID\\{CLSID_XLONE_STRING}"),
        format!(
            "Software\\Classes\\CLSID\\{}",
            crate::icon::CLSID_XLONE_ICON_STRING
        ),
        "Software\\Classes\\XloneHub.ShellExtension".to_owned(),
        "Software\\Classes\\.lnk\\ShellEx\\IconHandler".to_owned(),
        "Software\\Classes\\lnkfile\\ShellEx\\IconHandler".to_owned(),
        "Software\\Classes\\Directory\\Background\\ShellEx\\ContextMenuHandlers\\Xlone Hub".to_owned(),
        "Software\\Classes\\Directory\\ShellEx\\ContextMenuHandlers\\Xlone Hub".to_owned(),
        "Software\\Classes\\*\\ShellEx\\ContextMenuHandlers\\Xlone Hub".to_owned(),
        "Software\\Classes\\.lnk\\ShellEx\\ContextMenuHandlers\\Xlone Hub".to_owned(),
    ] {
        let wide = wide_from_str(&path);
        unsafe {
            RegDeleteTreeW(HKEY_CURRENT_USER, wide.as_ptr());
        }
    }
    Ok(())
}

#[no_mangle]
pub extern "system" fn DllRegisterServer() -> HRESULT {
    let result = module_path()
        .map_err(|error| error.raw_os_error().unwrap_or(5))
        .and_then(|path| {
            let path = path.to_string_lossy().into_owned();
            register_keys(&path)
        });
    let hr = registration_error(result);
    if succeeded(hr) {
        notify_assoc_changed();
    }
    hr
}

#[no_mangle]
pub extern "system" fn DllUnregisterServer() -> HRESULT {
    let hr = registration_error(unregister_keys());
    notify_assoc_changed();
    hr
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::win32::com_call;
    use std::ffi::CStr;

    #[test]
    fn exported_registration_entry_points_round_trip() {
        unsafe {
            let instance = GetModuleHandleW(ptr::null());
            assert!(!instance.is_null());
            assert_eq!(DllMain(instance, 1, ptr::null_mut()), 1);
            assert!(module_path().is_ok(), "could not determine the DLL path");
            let hr = DllRegisterServer();
            assert_eq!(hr, S_OK, "DllRegisterServer returned {hr:08X}");
            let hr = DllUnregisterServer();
            assert_eq!(hr, S_OK, "DllUnregisterServer returned {hr:08X}");
        }
    }

    #[test]
    fn registry_keys_round_trip() {
        let result = register_keys("C:\\xlone-shell-smoke.dll");
        assert!(result.is_ok(), "registry registration failed: {result:?}");
        let result = unregister_keys();
        assert!(result.is_ok(), "registry unregistration failed: {result:?}");
    }

    #[test]
    fn context_menu_preserves_positive_count_and_verbs() {
        unsafe {
            let extension = create_extension();
            let hr = extension_initialize(extension, ptr::null(), ptr::null_mut(), ptr::null_mut());
            assert_eq!(hr, S_OK);
            let mut menu_extension: *mut c_void = ptr::null_mut();
            let hr = query_interface(extension, &IID_IContextMenu, &mut menu_extension);
            assert!(succeeded(hr) && !menu_extension.is_null());
            release(extension);

            let menu = CreateMenu();
            assert!(!menu.is_null());
            // idCmdLast is inclusive: 1..=2 has room for both fallback commands.
            let hr = com_call!(
                menu_extension,
                3,
                unsafe extern "system" fn(
                    *mut c_void,
                    HMENU,
                    u32,
                    u32,
                    u32,
                    u32
                ) -> HRESULT,
                menu,
                0,
                1,
                2,
                0
            );
            assert_eq!(hr, 2, "QueryContextMenu returned {hr:08X}");

            let mut verb = [0i8; 64];
            let hr = com_call!(
                menu_extension,
                5,
                unsafe extern "system" fn(
                    *mut c_void,
                    usize,
                    u32,
                    *const u32,
                    PSTR,
                    u32
                ) -> HRESULT,
                0,
                GCS_VERBA,
                ptr::null(),
                verb.as_mut_ptr(),
                verb.len() as u32
            );
            assert_eq!(hr, S_OK);
            assert_eq!(
                CStr::from_ptr(verb.as_ptr()).to_str().unwrap(),
                "xlone-create-folder"
            );
            release(menu_extension);
            DestroyMenu(menu);
        }
    }
}
