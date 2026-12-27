//! Rounded icons for Xlone-managed folders and their shortcuts.
//!
//! The handler is deliberately conservative: it returns S_FALSE for ordinary
//! files and folders, allowing Explorer's normal icon selection to continue.
#![allow(non_snake_case, non_camel_case_types, dead_code)]

use crate::{
    folder::{FolderLabel, LABEL_FILE},
    win32::*,
};
use std::{
    ffi::c_void,
    fs,
    path::{Path, PathBuf},
    ptr,
    sync::{
        atomic::{AtomicI32, Ordering},
        Mutex,
    },
};

pub const CLSID_XLONE_ICON: GUID = GUID::new(
    0x7d4a2e11,
    0x5c6b,
    0x4f8a,
    [0x9e, 0x21, 0x3b, 0x7c, 0x0d, 0x64, 0xa8, 0x53],
);
pub const CLSID_XLONE_ICON_STRING: &str = "{7D4A2E11-5C6B-4F8A-9E21-3B7C0D64A853}";
const IID_IEXTRACTICONW: GUID = GUID::new(0x000214fa, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
const GIL_DONTCACHE: u32 = 16;

static OBJECT_COUNT: AtomicI32 = AtomicI32::new(0);

pub fn object_count() -> i32 {
    OBJECT_COUNT.load(Ordering::Acquire)
}

#[derive(Default)]
struct IconPaths {
    source: Option<PathBuf>,
    icon: Option<PathBuf>,
}

struct IconState {
    refs: AtomicI32,
    paths: Mutex<IconPaths>,
    persist: *mut IconPersistInterface,
    extract: *mut IconExtractInterface,
}

#[repr(C)]
struct InterfaceHeader {
    vtbl: *const c_void,
    state: *mut IconState,
}

#[repr(C)]
struct IconPersistInterface {
    vtbl: *const IconPersistVtbl,
    state: *mut IconState,
}

#[repr(C)]
struct IconExtractInterface {
    vtbl: *const IconExtractVtbl,
    state: *mut IconState,
}

#[repr(C)]
struct IconPersistVtbl {
    query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
    add_ref: unsafe extern "system" fn(*mut c_void) -> i32,
    release: unsafe extern "system" fn(*mut c_void) -> i32,
    get_class_id: unsafe extern "system" fn(*mut c_void, *mut GUID) -> HRESULT,
    is_dirty: unsafe extern "system" fn(*mut c_void) -> HRESULT,
    load: unsafe extern "system" fn(*mut c_void, PCWSTR, u32) -> HRESULT,
    save: unsafe extern "system" fn(*mut c_void, PCWSTR, BOOL) -> HRESULT,
    save_completed: unsafe extern "system" fn(*mut c_void, PCWSTR) -> HRESULT,
    get_cur_file: unsafe extern "system" fn(*mut c_void, *mut PWSTR) -> HRESULT,
}

#[repr(C)]
struct IconExtractVtbl {
    query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
    add_ref: unsafe extern "system" fn(*mut c_void) -> i32,
    release: unsafe extern "system" fn(*mut c_void) -> i32,
    get_icon_location: unsafe extern "system" fn(
        *mut c_void,
        u32,
        PWSTR,
        u32,
        *mut i32,
        *mut u32,
    ) -> HRESULT,
    extract: unsafe extern "system" fn(
        *mut c_void,
        PCWSTR,
        u32,
        *mut HICON,
        *mut HICON,
        u32,
    ) -> HRESULT,
}

static ICON_PERSIST_VTBL: IconPersistVtbl = IconPersistVtbl {
    query_interface: icon_query_interface,
    add_ref: icon_add_ref,
    release: icon_release,
    get_class_id: icon_get_class_id,
    is_dirty: icon_is_dirty,
    load: icon_load,
    save: icon_save,
    save_completed: icon_save_completed,
    get_cur_file: icon_get_cur_file,
};

static ICON_EXTRACT_VTBL: IconExtractVtbl = IconExtractVtbl {
    query_interface: icon_query_interface,
    add_ref: icon_add_ref,
    release: icon_release,
    get_icon_location: icon_get_icon_location,
    extract: icon_extract,
};

unsafe fn state_from_interface(this: *mut c_void) -> *mut IconState {
    (*(this as *mut InterfaceHeader)).state
}

unsafe fn add_ref_state(state: *mut IconState) -> i32 {
    (*state).refs.fetch_add(1, Ordering::Relaxed) + 1
}

unsafe fn release_state(state: *mut IconState) -> i32 {
    let previous = (*state).refs.fetch_sub(1, Ordering::AcqRel);
    if previous == 1 {
        let persist = (*state).persist;
        let extract = (*state).extract;
        if !persist.is_null() {
            drop(Box::from_raw(persist));
        }
        if !extract.is_null() {
            drop(Box::from_raw(extract));
        }
        drop(Box::from_raw(state));
        OBJECT_COUNT.fetch_sub(1, Ordering::AcqRel);
        0
    } else {
        previous - 1
    }
}

unsafe extern "system" fn icon_query_interface(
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
    let interface = if requested == IID_IUNKNOWN || requested == IID_IPersistFile {
        (*state).persist as *mut c_void
    } else if requested == IID_IEXTRACTICONW {
        (*state).extract as *mut c_void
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

unsafe extern "system" fn icon_add_ref(this: *mut c_void) -> i32 {
    add_ref_state(state_from_interface(this))
}

unsafe extern "system" fn icon_release(this: *mut c_void) -> i32 {
    release_state(state_from_interface(this))
}

unsafe extern "system" fn icon_get_class_id(_this: *mut c_void, output: *mut GUID) -> HRESULT {
    if output.is_null() {
        return E_POINTER;
    }
    *output = CLSID_XLONE_ICON;
    S_OK
}

unsafe extern "system" fn icon_is_dirty(_this: *mut c_void) -> HRESULT {
    S_FALSE
}

fn is_shortcut(path: &Path) -> bool {
    path.extension()
        .map(|extension| extension.to_string_lossy().eq_ignore_ascii_case("lnk"))
        .unwrap_or(false)
}

fn managed_label(path: &Path) -> Option<FolderLabel> {
    let folder = if path.is_dir() && path.join(LABEL_FILE).is_file() {
        Some(path)
    } else if is_shortcut(path) {
        path.parent().filter(|parent| parent.join(LABEL_FILE).is_file())
    } else {
        None
    }?;
    let value = fs::read_to_string(folder.join(LABEL_FILE)).unwrap_or_else(|_| "violet".to_owned());
    Some(FolderLabel::from_key(value.trim()))
}

fn rounded_icon_file(label: FolderLabel) -> std::io::Result<PathBuf> {
    let directory = std::env::temp_dir().join("Xlone Hub");
    fs::create_dir_all(&directory)?;
    let path = directory.join(format!("xlone-{}.ico", label.key()));
    let bytes = label.icon_bytes();
    let needs_write = match fs::metadata(&path) {
        Ok(metadata) => metadata.len() != bytes.len() as u64,
        Err(_) => true,
    };
    if needs_write {
        fs::write(&path, bytes)?;
    }
    Ok(path)
}

unsafe extern "system" fn icon_load(
    this: *mut c_void,
    filename: PCWSTR,
    _mode: u32,
) -> HRESULT {
    if filename.is_null() {
        return E_INVALIDARG;
    }
    let state = state_from_interface(this);
    {
        let mut paths = (*state).paths.lock().unwrap_or_else(|error| error.into_inner());
        paths.source = None;
        paths.icon = None;
    }
    let source = match path_from_wide(filename) {
        Some(path) => path,
        None => return E_INVALIDARG,
    };
    let icon = match managed_label(&source) {
        Some(label) => match rounded_icon_file(label) {
            Ok(path) => Some(path),
            Err(_) => return E_FAIL,
        },
        None => None,
    };
    let mut paths = (*state).paths.lock().unwrap_or_else(|error| error.into_inner());
    paths.source = Some(source);
    paths.icon = icon;
    S_OK
}

unsafe extern "system" fn icon_save(
    _this: *mut c_void,
    _filename: PCWSTR,
    _clear_dirty: BOOL,
) -> HRESULT {
    // Icon handlers are read-only from the Shell's perspective.
    E_FAIL
}

unsafe extern "system" fn icon_save_completed(
    _this: *mut c_void,
    _filename: PCWSTR,
) -> HRESULT {
    S_OK
}

unsafe extern "system" fn icon_get_cur_file(
    this: *mut c_void,
    output: *mut PWSTR,
) -> HRESULT {
    if output.is_null() {
        return E_POINTER;
    }
    *output = ptr::null_mut();
    let state = state_from_interface(this);
    let source = (*state)
        .paths
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .source
        .clone();
    let source = match source {
        Some(source) => source,
        None => return S_FALSE,
    };
    let wide = wide_from_path(&source);
    let allocation = CoTaskMemAlloc((wide.len() * std::mem::size_of::<u16>()) as usize);
    if allocation.is_null() {
        return E_OUTOFMEMORY;
    }
    ptr::copy_nonoverlapping(wide.as_ptr(), allocation as *mut u16, wide.len());
    *output = allocation as PWSTR;
    S_OK
}

unsafe extern "system" fn icon_get_icon_location(
    this: *mut c_void,
    _flags: u32,
    output: PWSTR,
    capacity: u32,
    index: *mut i32,
    output_flags: *mut u32,
) -> HRESULT {
    if output.is_null() || capacity == 0 || index.is_null() || output_flags.is_null() {
        return E_POINTER;
    }
    let state = state_from_interface(this);
    let icon = (*state)
        .paths
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .icon
        .clone();
    let icon = match icon {
        Some(icon) => icon,
        // S_FALSE tells Explorer to use its normal icon for this object.
        None => return S_FALSE,
    };
    let wide = wide_from_path(&icon);
    if wide.len() > capacity as usize {
        return E_INVALIDARG;
    }
    ptr::copy_nonoverlapping(wide.as_ptr(), output, wide.len());
    *index = 0;
    *output_flags = GIL_DONTCACHE;
    S_OK
}

unsafe extern "system" fn icon_extract(
    _this: *mut c_void,
    _file: PCWSTR,
    _index: u32,
    large: *mut HICON,
    small: *mut HICON,
    _size: u32,
) -> HRESULT {
    if !large.is_null() {
        *large = ptr::null_mut();
    }
    if !small.is_null() {
        *small = ptr::null_mut();
    }
    // GetIconLocation supplied a real ICO filename. S_FALSE asks the Shell to
    // perform the extraction, which also handles all requested icon sizes.
    S_FALSE
}

pub unsafe fn create_instance(iid: *const GUID, output: *mut *mut c_void) -> HRESULT {
    if iid.is_null() || output.is_null() {
        return E_POINTER;
    }
    *output = ptr::null_mut();
    let state = Box::new(IconState {
        refs: AtomicI32::new(1),
        paths: Mutex::new(IconPaths::default()),
        persist: ptr::null_mut(),
        extract: ptr::null_mut(),
    });
    let state_ptr = Box::into_raw(state);
    let persist = Box::new(IconPersistInterface {
        vtbl: &ICON_PERSIST_VTBL,
        state: state_ptr,
    });
    let extract = Box::new(IconExtractInterface {
        vtbl: &ICON_EXTRACT_VTBL,
        state: state_ptr,
    });
    let persist_ptr = Box::into_raw(persist);
    let extract_ptr = Box::into_raw(extract);
    (*state_ptr).persist = persist_ptr;
    (*state_ptr).extract = extract_ptr;
    OBJECT_COUNT.fetch_add(1, Ordering::AcqRel);
    let hr = query_interface(persist_ptr as *mut c_void, iid, output);
    // Drop the initial reference; QueryInterface transferred a new one.
    release(persist_ptr as *mut c_void);
    hr
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::win32::com_call;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn icon_handler_loads_managed_shortcut_and_falls_back() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory = std::env::temp_dir().join(format!(
            "xlone-icon-smoke-{}-{unique}",
            std::process::id()
        ));
        let managed = directory.join("managed");
        fs::create_dir_all(&managed).unwrap();
        fs::write(managed.join(LABEL_FILE), "blue").unwrap();
        let shortcut = managed.join("app.lnk");
        fs::write(&shortcut, b"test shortcut placeholder").unwrap();
        let ordinary = directory.join("ordinary.lnk");
        fs::write(&ordinary, b"ordinary").unwrap();

        unsafe {
            let mut persist: *mut c_void = ptr::null_mut();
            let hr = create_instance(&IID_IPersistFile, &mut persist);
            assert!(succeeded(hr) && !persist.is_null(), "icon creation failed: {hr:08X}");
            let source_wide = wide_from_path(&shortcut);
            let hr = com_call!(
                persist,
                5,
                unsafe extern "system" fn(*mut c_void, PCWSTR, u32) -> HRESULT,
                source_wide.as_ptr(),
                0
            );
            assert_eq!(hr, S_OK, "icon Load failed: {hr:08X}");

            let mut extract: *mut c_void = ptr::null_mut();
            let hr = query_interface(persist, &IID_IEXTRACTICONW, &mut extract);
            assert!(succeeded(hr) && !extract.is_null());
            let mut buffer = vec![0u16; 32_768];
            let mut index = -1;
            let mut flags = 0;
            let hr = com_call!(
                extract,
                3,
                unsafe extern "system" fn(
                    *mut c_void,
                    u32,
                    PWSTR,
                    u32,
                    *mut i32,
                    *mut u32
                ) -> HRESULT,
                0,
                buffer.as_mut_ptr(),
                buffer.len() as u32,
                &mut index,
                &mut flags
            );
            assert_eq!(hr, S_OK, "GetIconLocation failed: {hr:08X}");
            let icon = path_from_wide(buffer.as_ptr()).unwrap();
            assert!(icon.ends_with("xlone-blue.ico"), "unexpected icon {icon:?}");
            assert!(icon.is_file());
            assert_eq!(index, 0);
            assert_eq!(flags, GIL_DONTCACHE);

            let ordinary_wide = wide_from_path(&ordinary);
            let hr = com_call!(
                persist,
                5,
                unsafe extern "system" fn(*mut c_void, PCWSTR, u32) -> HRESULT,
                ordinary_wide.as_ptr(),
                0
            );
            assert_eq!(hr, S_OK);
            let hr = com_call!(
                extract,
                3,
                unsafe extern "system" fn(
                    *mut c_void,
                    u32,
                    PWSTR,
                    u32,
                    *mut i32,
                    *mut u32
                ) -> HRESULT,
                0,
                buffer.as_mut_ptr(),
                buffer.len() as u32,
                &mut index,
                &mut flags
            );
            assert_eq!(hr, S_FALSE, "ordinary item did not use Explorer fallback");
            release(extract);
            release(persist);
        }
        let _ = fs::remove_dir_all(directory);
    }
}
