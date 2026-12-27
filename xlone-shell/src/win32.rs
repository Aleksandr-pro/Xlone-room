//! Minimal Win32 declarations used by the shell extension.
//!
//! Keeping these declarations local makes the COM ABI explicit. In particular,
//! `QueryContextMenu` returns its command-offset count as an HRESULT code.
#![allow(non_snake_case, non_camel_case_types, non_upper_case_globals, dead_code)]

use crate::folder::{DESKTOP_INI, ICON_FILE, LABEL_FILE};
use std::{
    ffi::{c_void, c_char},
    io,
    path::{Path, PathBuf},
    ptr,
    sync::atomic::{AtomicPtr, Ordering},
};

pub type HRESULT = i32;
pub type BOOL = i32;
pub type DWORD = u32;
pub type HWND = *mut c_void;
pub type HMENU = *mut c_void;
pub type HICON = *mut c_void;
pub type HKEY = *mut c_void;
pub type HGLOBAL = *mut c_void;
pub type HDROP = *mut c_void;
pub type HINSTANCE = *mut c_void;
pub type HMODULE = *mut c_void;
pub type PCWSTR = *const u16;
pub type PWSTR = *mut u16;
pub type PCSTR = *const c_char;
pub type PSTR = *mut c_char;

pub const S_OK: HRESULT = 0;
pub const S_FALSE: HRESULT = 1;
pub const E_NOINTERFACE: HRESULT = 0x80004002u32 as i32;
pub const E_POINTER: HRESULT = 0x80004003u32 as i32;
pub const E_FAIL: HRESULT = 0x80004005u32 as i32;
pub const E_INVALIDARG: HRESULT = 0x80070057u32 as i32;
pub const E_OUTOFMEMORY: HRESULT = 0x8007000Eu32 as i32;
pub const CLASS_E_NOAGGREGATION: HRESULT = 0x80040110u32 as i32;

#[inline]
pub const fn succeeded(hr: HRESULT) -> bool {
    hr >= 0
}
#[inline]
pub const fn failed(hr: HRESULT) -> bool {
    hr < 0
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GUID {
    pub data1: u32,
    pub data2: u16,
    pub data3: u16,
    pub data4: [u8; 8],
}

impl GUID {
    pub const fn new(data1: u32, data2: u16, data3: u16, data4: [u8; 8]) -> Self {
        Self {
            data1,
            data2,
            data3,
            data4,
        }
    }
}

macro_rules! guid {
    ($d1:expr, $d2:expr, $d3:expr, $d4:expr) => {
        GUID::new($d1, $d2, $d3, $d4)
    };
}

pub const IID_IUNKNOWN: GUID = guid!(0x00000000, 0x0000, 0x0000, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_IShellExtInit: GUID = guid!(0x000214e8, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_IContextMenu: GUID = guid!(0x000214e4, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_IShellLinkW: GUID = guid!(0x000214f9, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_IPersistFile: GUID = guid!(0x0000010b, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_IShellWindows: GUID = guid!(0x85cb6900, 0x4d95, 0x11cf, [0x96, 0x0c, 0x00, 0x80, 0xc7, 0xf4, 0xee, 0x85]);
pub const IID_IServiceProvider: GUID = guid!(0x6d5140c1, 0x7436, 0x11ce, [0x80, 0x34, 0x00, 0xaa, 0x00, 0x60, 0x09, 0xfa]);
pub const IID_IShellBrowser: GUID = guid!(0x000214e2, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_IShellView: GUID = guid!(0x000214e3, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_IShellFolder: GUID = guid!(0x000214e6, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_IFolderView: GUID = guid!(0xcde725b0, 0xccc9, 0x4519, [0x91, 0x7e, 0x32, 0x5d, 0x72, 0xfa, 0xb4, 0xce]);
pub const IID_IFolderView2: GUID = guid!(0x1af3a467, 0x214f, 0x4298, [0x90, 0x8e, 0x06, 0xb0, 0x3e, 0x0b, 0x39, 0xf9]);
pub const IID_IPersistFolder2: GUID = guid!(0x1ac3d9f0, 0x175c, 0x11d1, [0x95, 0xbe, 0x00, 0x60, 0x97, 0x97, 0xea, 0x4f]);
pub const SID_STopLevelBrowser: GUID = guid!(0x4c96be40, 0x915c, 0x11cf, [0x99, 0xd3, 0x00, 0xaa, 0x00, 0x4a, 0xe8, 0x37]);
pub const CLSID_ShellLink: GUID = guid!(0x00021401, 0, 0, [0xc0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const CLSID_ShellWindows: GUID = guid!(0x9ba05972, 0xf6a8, 0x11cf, [0xa4, 0x42, 0x00, 0xa0, 0xc9, 0x0a, 0x8f, 0x39]);
pub const FOLDERID_Desktop: GUID = guid!(0xb4bfcc3a, 0xdb2c, 0x424c, [0xb0, 0x29, 0x7f, 0xe9, 0x9a, 0x87, 0xc6, 0x41]);

pub const CLSCTX_INPROC_SERVER: u32 = 1;
pub const CLSCTX_LOCAL_SERVER: u32 = 4;
pub const CF_HDROP: u16 = 15;
pub const DVASPECT_CONTENT: u32 = 1;
pub const TYMED_HGLOBAL: u32 = 1;
pub const SIGDN_FILESYSPATH: u32 = 0x80058000;
pub const SVGIO_ALLVIEW: u32 = 2;
pub const SVSI_POSITIONITEM: u32 = 128;
pub const SWC_DESKTOP: u32 = 8;
pub const SWFO_NEEDDISPATCH: u32 = 1;
pub const FWF_AUTOARRANGE: u32 = 1;
pub const FWF_SNAPTOGRID: u32 = 4;
pub const FVM_ICON: u32 = 1;
pub const SHCNE_ASSOCCHANGED: u32 = 0x08000000;
pub const SHCNF_IDLIST: u32 = 0;
pub const FILE_ATTRIBUTE_READONLY: u32 = 1;
pub const FILE_ATTRIBUTE_HIDDEN: u32 = 2;
pub const FILE_ATTRIBUTE_SYSTEM: u32 = 4;
pub const REG_SZ: u32 = 1;
pub const KEY_WRITE: u32 = 0x20006;
pub const REG_OPTION_NON_VOLATILE: u32 = 0;
pub const HKEY_CURRENT_USER: HKEY = 0x80000001usize as HKEY;
pub const MB_OK: u32 = 0;
pub const MB_ICONERROR: u32 = 0x10;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct POINT {
    pub x: i32,
    pub y: i32,
}

#[repr(C)]
pub struct FORMATETC {
    pub cfFormat: u16,
    pub ptd: *mut c_void,
    pub dwAspect: u32,
    pub lindex: i32,
    pub tymed: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub union STGMEDIUM_UNION {
    pub hGlobal: HGLOBAL,
}

#[repr(C)]
pub struct STGMEDIUM {
    pub tymed: u32,
    pub u: STGMEDIUM_UNION,
    pub pUnkForRelease: *mut c_void,
}

#[repr(C)]
pub struct CMINVOKECOMMANDINFO {
    pub cbSize: u32,
    pub fMask: u32,
    pub hwnd: HWND,
    pub lpVerb: PCSTR,
    pub lpParameters: PCSTR,
    pub lpDirectory: PCSTR,
    pub nShow: i32,
    pub dwHotKey: u32,
    pub hIcon: *mut c_void,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct DECIMAL_0 {
    pub scale: u8,
    pub sign: u8,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub union DECIMAL_1 {
    pub Lo64: u64,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct DECIMAL {
    pub wReserved: u16,
    pub Anonymous1: DECIMAL_0,
    pub Hi32: u32,
    pub Anonymous2: DECIMAL_1,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct VARIANT_RECORD {
    pub pvRecord: *mut c_void,
    pub pRecInfo: *mut c_void,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub union VARIANT_DATA {
    pub lVal: i32,
    pub llVal: i64,
    pub record: VARIANT_RECORD,
    pub decVal: DECIMAL,
}

/// Layout-compatible with the Windows VARIANT union. IShellWindows::Item
/// passes this value by value, rather than passing a pointer to it.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct VARIANT {
    pub vt: u16,
    pub reserved: [u16; 3],
    pub data: VARIANT_DATA,
}

impl VARIANT {
    pub fn empty() -> Self {
        unsafe { std::mem::zeroed() }
    }

    pub fn i4(value: i32) -> Self {
        let mut result: Self = unsafe { std::mem::zeroed() };
        result.vt = 3; // VT_I4
        result.data.lVal = value;
        result
    }
}

pub static DLL_INSTANCE: AtomicPtr<c_void> = AtomicPtr::new(ptr::null_mut());

#[link(name = "ole32")]
extern "system" {
    pub fn CoCreateInstance(
        rclsid: *const GUID,
        punkouter: *mut c_void,
        dwclscontext: u32,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT;
    pub fn CoInitializeEx(reserved: *mut c_void, coinit: u32) -> HRESULT;
    pub fn CoUninitialize();
    pub fn CoTaskMemAlloc(size: usize) -> *mut c_void;
    pub fn CoTaskMemFree(pv: *mut c_void);
    pub fn ReleaseStgMedium(pmedium: *mut STGMEDIUM);
}

#[link(name = "shell32")]
extern "system" {
    pub fn SHGetPathFromIDListW(pidl: *const c_void, pszpath: PWSTR) -> BOOL;
    pub fn SHGetNameFromIDList(
        pidl: *const c_void,
        sigdn: u32,
        ppszname: *mut PWSTR,
    ) -> HRESULT;
    pub fn DragQueryFileW(hdrop: HDROP, index: u32, lpszfile: PWSTR, cch: u32) -> u32;
    pub fn SHChangeNotify(
        wEventId: u32,
        uFlags: u32,
        dwItem1: *const c_void,
        dwItem2: *const c_void,
    );
    pub fn SHGetKnownFolderPath(
        rfid: *const GUID,
        dwflags: u32,
        htoken: *mut c_void,
        ppszpath: *mut PWSTR,
    ) -> HRESULT;
}

#[link(name = "kernel32")]
extern "system" {
    pub fn GlobalLock(hmem: HGLOBAL) -> *mut c_void;
    pub fn GlobalUnlock(hmem: HGLOBAL) -> BOOL;
    pub fn GetModuleFileNameW(hmodule: HMODULE, filename: PWSTR, size: u32) -> u32;
    pub fn GetModuleHandleW(module: PCWSTR) -> HMODULE;
    pub fn GetFileAttributesW(path: PCWSTR) -> u32;
    pub fn SetFileAttributesW(path: PCWSTR, attributes: u32) -> BOOL;
}

#[link(name = "user32")]
extern "system" {
    pub fn InsertMenuW(
        hmenu: HMENU,
        index: u32,
        flags: u32,
        idnewitem: usize,
        lpnewitem: PCWSTR,
    ) -> BOOL;
    #[link_name = "DeleteMenu"]
    pub fn delete_menu(hmenu: HMENU, index: u32, flags: u32) -> BOOL;
    pub fn CreateMenu() -> HMENU;
    pub fn DestroyMenu(hmenu: HMENU) -> BOOL;
    pub fn MessageBoxW(
        hwnd: HWND,
        lptext: PCWSTR,
        lpcaption: PCWSTR,
        utype: u32,
    ) -> i32;
}

#[link(name = "advapi32")]
extern "system" {
    pub fn RegCreateKeyExW(
        hkey: HKEY,
        lpsubkey: PCWSTR,
        reserved: u32,
        lpclass: PCWSTR,
        dwoptions: u32,
        samdesired: u32,
        lpsecurity: *mut c_void,
        phkresult: *mut HKEY,
        lpdwdisposition: *mut u32,
    ) -> i32;
    pub fn RegSetValueExW(
        hkey: HKEY,
        lpvaluename: PCWSTR,
        reserved: u32,
        dwtype: u32,
        lpdata: *const u8,
        cbdata: u32,
    ) -> i32;
    pub fn RegCloseKey(hkey: HKEY) -> i32;
    pub fn RegDeleteTreeW(hkey: HKEY, lpsubkey: PCWSTR) -> i32;
}

/// Call a method in an external COM vtable. `index` is the zero-based slot,
/// including the three IUnknown slots.
macro_rules! com_call {
    ($object:expr, $index:expr, $ty:ty $(, $arg:expr)* $(,)?) => {{
        let object = $object;
        let vtbl = *(object as *mut *const *const c_void);
        let function: $ty = std::mem::transmute_copy(&*vtbl.add($index));
        function(object $(, $arg)*)
    }};
}

pub(crate) use com_call;

pub unsafe fn query_interface(
    object: *mut c_void,
    iid: *const GUID,
    output: *mut *mut c_void,
) -> HRESULT {
    com_call!(
        object,
        0,
        unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
        iid,
        output
    )
}

pub unsafe fn release(object: *mut c_void) {
    if !object.is_null() {
        com_call!(
            object,
            2,
            unsafe extern "system" fn(*mut c_void) -> i32
        );
    }
}

/// Owns one COM interface pointer and releases it on drop.
pub struct ComPtr(*mut c_void);

impl ComPtr {
    pub unsafe fn from_raw(pointer: *mut c_void) -> Self {
        Self(pointer)
    }

    pub fn as_ptr(&self) -> *mut c_void {
        self.0
    }
}

impl Drop for ComPtr {
    fn drop(&mut self) {
        unsafe { release(self.0) }
    }
}

pub fn wide_from_str(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

pub fn wide_from_path(path: &Path) -> Vec<u16> {
    wide_from_str(&path.as_os_str().to_string_lossy())
}

pub fn path_from_wide(value: *const u16) -> Option<PathBuf> {
    if value.is_null() {
        return None;
    }
    let mut length = 0usize;
    while unsafe { *value.add(length) } != 0 {
        length += 1;
    }
    let wide = unsafe { std::slice::from_raw_parts(value, length) };
    Some(PathBuf::from(String::from_utf16_lossy(wide)))
}

pub fn paths_equal(left: &Path, right: &Path) -> bool {
    fn normalized(path: &Path) -> String {
        path.as_os_str()
            .to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    }
    if normalized(left) == normalized(right) {
        return true;
    }
    // GetPath and shell PIDL APIs can return short names or extended-path
    // prefixes for the same file. Canonicalization handles those Windows
    // representations without weakening comparisons for missing paths.
    match (left.canonicalize(), right.canonicalize()) {
        (Ok(left), Ok(right)) => normalized(&left) == normalized(&right),
        _ => false,
    }
}

pub unsafe fn path_from_pidl(pidl: *const c_void) -> Option<PathBuf> {
    if pidl.is_null() {
        return None;
    }
    let mut name: PWSTR = ptr::null_mut();
    let hr = SHGetNameFromIDList(pidl, SIGDN_FILESYSPATH, &mut name);
    let path = if succeeded(hr) && !name.is_null() {
        path_from_wide(name)
    } else {
        None
    };
    if !name.is_null() {
        CoTaskMemFree(name as *mut c_void);
    }
    if path.is_some() {
        return path;
    }
    let mut buffer = vec![0u16; 32_768];
    if SHGetPathFromIDListW(pidl, buffer.as_mut_ptr()) != 0 {
        return path_from_wide(buffer.as_ptr());
    }
    None
}

pub fn desktop_path() -> io::Result<PathBuf> {
    unsafe {
        let mut path: PWSTR = ptr::null_mut();
        let hr = SHGetKnownFolderPath(&FOLDERID_Desktop, 0, ptr::null_mut(), &mut path);
        if failed(hr) || path.is_null() {
            return Err(io_error(hr, "Could not locate the Desktop folder"));
        }
        let result = path_from_wide(path)
            .ok_or_else(|| io::Error::new(io::ErrorKind::Other, "Invalid Desktop path"));
        CoTaskMemFree(path as *mut c_void);
        result
    }
}

pub fn io_error(hr: HRESULT, context: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::Other,
        format!("{context} (HRESULT 0x{:08X})", hr as u32),
    )
}

pub unsafe fn read_hdrop(data_object: *mut c_void) -> Result<Vec<PathBuf>, HRESULT> {
    if data_object.is_null() {
        return Ok(Vec::new());
    }
    let format = FORMATETC {
        cfFormat: CF_HDROP,
        ptd: ptr::null_mut(),
        dwAspect: DVASPECT_CONTENT,
        lindex: -1,
        tymed: TYMED_HGLOBAL,
    };
    let mut medium: STGMEDIUM = std::mem::zeroed();
    let hr = com_call!(
        data_object,
        3,
        unsafe extern "system" fn(*mut c_void, *const FORMATETC, *mut STGMEDIUM) -> HRESULT,
        &format,
        &mut medium
    );
    if failed(hr) {
        return Err(hr);
    }
    let result = (|| -> Result<Vec<PathBuf>, HRESULT> {
        let global = medium.u.hGlobal;
        if global.is_null() {
            return Err(E_FAIL);
        }
        let drop = GlobalLock(global);
        if drop.is_null() {
            return Err(E_OUTOFMEMORY);
        }
        let paths = (|| -> Result<Vec<PathBuf>, HRESULT> {
            let count = DragQueryFileW(drop, u32::MAX, ptr::null_mut(), 0);
            let mut result = Vec::with_capacity(count as usize);
            for index in 0..count {
                let mut buffer = vec![0u16; 32_768];
                let length = DragQueryFileW(drop, index, buffer.as_mut_ptr(), buffer.len() as u32);
                if length == 0 {
                    return Err(E_INVALIDARG);
                }
                buffer.truncate(length as usize);
                result.push(PathBuf::from(String::from_utf16_lossy(&buffer)));
            }
            Ok(result)
        })();
        GlobalUnlock(global);
        paths
    })();
    ReleaseStgMedium(&mut medium);
    result
}

pub fn create_shortcut(target: &Path, destination: &Path) -> io::Result<()> {
    unsafe {
        let mut raw_link: *mut c_void = ptr::null_mut();
        let hr = CoCreateInstance(
            &CLSID_ShellLink,
            ptr::null_mut(),
            CLSCTX_INPROC_SERVER,
            &IID_IShellLinkW,
            &mut raw_link,
        );
        if failed(hr) || raw_link.is_null() {
            return Err(io_error(hr, "Could not create a shell link"));
        }
        let link = ComPtr::from_raw(raw_link);
        let target_wide = wide_from_path(target);
        let hr = com_call!(
            link.as_ptr(),
            20,
            unsafe extern "system" fn(*mut c_void, PCWSTR) -> HRESULT,
            target_wide.as_ptr()
        );
        if failed(hr) {
            return Err(io_error(hr, "Could not set the shortcut target"));
        }
        let working = target.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(target);
        let working_wide = wide_from_path(working);
        let hr = com_call!(
            link.as_ptr(),
            9,
            unsafe extern "system" fn(*mut c_void, PCWSTR) -> HRESULT,
            working_wide.as_ptr()
        );
        if failed(hr) {
            return Err(io_error(hr, "Could not set the shortcut working directory"));
        }
        let mut raw_persist: *mut c_void = ptr::null_mut();
        let hr = query_interface(link.as_ptr(), &IID_IPersistFile, &mut raw_persist);
        if failed(hr) || raw_persist.is_null() {
            return Err(io_error(hr, "The shell link does not support IPersistFile"));
        }
        let persist = ComPtr::from_raw(raw_persist);
        let destination_wide = wide_from_path(destination);
        let hr = com_call!(
            persist.as_ptr(),
            6,
            unsafe extern "system" fn(*mut c_void, PCWSTR, BOOL) -> HRESULT,
            destination_wide.as_ptr(),
            1
        );
        if failed(hr) {
            return Err(io_error(hr, "Could not save the shortcut"));
        }
        Ok(())
    }
}

fn set_attributes(path: &Path, mask: u32) -> io::Result<()> {
    unsafe {
        let wide = wide_from_path(path);
        let current = GetFileAttributesW(wide.as_ptr());
        if current == u32::MAX {
            return Err(io::Error::last_os_error());
        }
        if SetFileAttributesW(wide.as_ptr(), current | mask) == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

pub fn apply_folder_attributes(folder: &Path) -> io::Result<()> {
    // Do not mark the folder itself read-only/system. Explorer uses that
    // attribute for folder behavior and it can impede shortcut management.
    // desktop.ini and the private metadata files carry the shell attributes.
    set_attributes(&folder.join(ICON_FILE), FILE_ATTRIBUTE_HIDDEN)?;
    set_attributes(&folder.join(LABEL_FILE), FILE_ATTRIBUTE_HIDDEN)?;
    set_attributes(
        &folder.join(DESKTOP_INI),
        FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM,
    )?;
    notify_assoc_changed();
    Ok(())
}

pub fn notify_assoc_changed() {
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, ptr::null(), ptr::null()) }
}

pub fn show_error(message: &str) {
    unsafe {
        let message = wide_from_str(message);
        let caption = wide_from_str("Xlone Hub");
        MessageBoxW(ptr::null_mut(), message.as_ptr(), caption.as_ptr(), MB_OK | MB_ICONERROR);
    }
}

pub fn module_path() -> io::Result<PathBuf> {
    unsafe {
        let mut buffer = vec![0u16; 32_768];
        let length = GetModuleFileNameW(DLL_INSTANCE.load(Ordering::Relaxed), buffer.as_mut_ptr(), buffer.len() as u32);
        if length == 0 {
            return Err(io::Error::last_os_error());
        }
        buffer.truncate(length as usize);
        Ok(PathBuf::from(String::from_utf16_lossy(&buffer)))
    }
}

unsafe fn folder_view_for_dispatch(
    dispatch: *mut c_void,
) -> Option<(ComPtr, PathBuf)> {
    let mut provider_raw: *mut c_void = ptr::null_mut();
    if failed(query_interface(dispatch, &IID_IServiceProvider, &mut provider_raw))
        || provider_raw.is_null()
    {
        return None;
    }
    let provider = ComPtr::from_raw(provider_raw);
    let mut browser_raw: *mut c_void = ptr::null_mut();
    let hr = com_call!(
        provider.as_ptr(),
        3,
        unsafe extern "system" fn(
            *mut c_void,
            *const GUID,
            *const GUID,
            *mut *mut c_void
        ) -> HRESULT,
        &SID_STopLevelBrowser,
        &IID_IShellBrowser,
        &mut browser_raw
    );
    if failed(hr) || browser_raw.is_null() {
        return None;
    }
    let browser = ComPtr::from_raw(browser_raw);
    let mut shell_view_raw: *mut c_void = ptr::null_mut();
    let hr = com_call!(
        browser.as_ptr(),
        15,
        unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT,
        &mut shell_view_raw
    );
    if failed(hr) || shell_view_raw.is_null() {
        return None;
    }
    let shell_view = ComPtr::from_raw(shell_view_raw);
    let mut folder_view_raw: *mut c_void = ptr::null_mut();
    if failed(query_interface(
        shell_view.as_ptr(),
        &IID_IFolderView,
        &mut folder_view_raw,
    )) || folder_view_raw.is_null()
    {
        return None;
    }
    let folder_view = ComPtr::from_raw(folder_view_raw);
    let mut shell_folder_raw: *mut c_void = ptr::null_mut();
    let hr = com_call!(
        folder_view.as_ptr(),
        5,
        unsafe extern "system" fn(
            *mut c_void,
            *const GUID,
            *mut *mut c_void
        ) -> HRESULT,
        &IID_IShellFolder,
        &mut shell_folder_raw
    );
    if failed(hr) || shell_folder_raw.is_null() {
        return None;
    }
    let shell_folder = ComPtr::from_raw(shell_folder_raw);
    let mut persist_raw: *mut c_void = ptr::null_mut();
    if failed(query_interface(
        shell_folder.as_ptr(),
        &IID_IPersistFolder2,
        &mut persist_raw,
    )) || persist_raw.is_null()
    {
        return None;
    }
    let persist = ComPtr::from_raw(persist_raw);
    let mut pidl: *mut c_void = ptr::null_mut();
    let hr = com_call!(
        persist.as_ptr(),
        5,
        unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT,
        &mut pidl
    );
    if failed(hr) || pidl.is_null() {
        return None;
    }
    let path = path_from_pidl(pidl);
    CoTaskMemFree(pidl);
    path.map(|path| (folder_view, path))
}

unsafe fn desktop_dispatch(windows: &ComPtr) -> Option<ComPtr> {
    // The desktop is a special ShellWindows window and is not consistently
    // returned by Item. FindWindowSW(SWC_DESKTOP) is the supported route.
    let mut dispatch_raw: *mut c_void = ptr::null_mut();
    let mut hwnd: i32 = 0;
    let location = VARIANT::i4(0); // CSIDL_DESKTOP
    let empty = VARIANT::empty();
    let hr = com_call!(
        windows.as_ptr(),
        15,
        unsafe extern "system" fn(
            *mut c_void,
            *const VARIANT,
            *const VARIANT,
            u32,
            *mut i32,
            u32,
            *mut *mut c_void
        ) -> HRESULT,
        &location,
        &empty,
        SWC_DESKTOP,
        &mut hwnd,
        SWFO_NEEDDISPATCH,
        &mut dispatch_raw
    );
    if failed(hr) || dispatch_raw.is_null() {
        None
    } else {
        Some(ComPtr::from_raw(dispatch_raw))
    }
}

/// Find the open Explorer view for a filesystem folder. The returned interface
/// owns its reference; all temporary browser objects are released.
pub unsafe fn find_folder_view(folder: &Path) -> Option<ComPtr> {
    let mut windows_raw: *mut c_void = ptr::null_mut();
    let hr = CoCreateInstance(
        &CLSID_ShellWindows,
        ptr::null_mut(),
        CLSCTX_INPROC_SERVER | CLSCTX_LOCAL_SERVER,
        &IID_IShellWindows,
        &mut windows_raw,
    );
    if failed(hr) || windows_raw.is_null() {
        return None;
    }
    let windows = ComPtr::from_raw(windows_raw);
    let is_desktop = desktop_path()
        .map(|desktop| paths_equal(&desktop, folder))
        .unwrap_or(false);
    if is_desktop {
        if let Some(dispatch) = desktop_dispatch(&windows) {
            if let Some((view, path)) = folder_view_for_dispatch(dispatch.as_ptr()) {
                if paths_equal(&path, folder) {
                    return Some(view);
                }
            }
        }
    }
    for index in 0..1024i32 {
        let variant = VARIANT::i4(index);
        let mut dispatch_raw: *mut c_void = ptr::null_mut();
        let hr = com_call!(
            windows.as_ptr(),
            8,
            unsafe extern "system" fn(
                *mut c_void,
                VARIANT,
                *mut *mut c_void
            ) -> HRESULT,
            variant,
            &mut dispatch_raw
        );
        if failed(hr) || dispatch_raw.is_null() {
            break;
        }
        let dispatch = ComPtr::from_raw(dispatch_raw);
        if let Some((view, path)) = folder_view_for_dispatch(dispatch.as_ptr()) {
            if paths_equal(&path, folder) {
                return Some(view);
            }
        }
    }
    None
}

/// Arrange the items in an already open folder view using the supported
/// IFolderView API. No undocumented ListView messages are sent.
pub unsafe fn arrange_view(view: &ComPtr) -> Result<(), String> {
    // Large-icon mode gives the grid predictable item spacing.
    let hr = com_call!(
        view.as_ptr(),
        4,
        unsafe extern "system" fn(*mut c_void, u32) -> HRESULT,
        FVM_ICON
    );
    if failed(hr) {
        return Err("Explorer could not switch this folder to large icons.".to_owned());
    }
    // SetCurrentFolderFlags takes a mask first and new flags second. Turning
    // both flags off is necessary for explicit positions to survive.
    let mut view2_raw: *mut c_void = ptr::null_mut();
    if succeeded(query_interface(
        view.as_ptr(),
        &IID_IFolderView2,
        &mut view2_raw,
    )) && !view2_raw.is_null()
    {
        let view2 = ComPtr::from_raw(view2_raw);
        let hr = com_call!(
            view2.as_ptr(),
            24,
            unsafe extern "system" fn(*mut c_void, u32, u32) -> HRESULT,
            FWF_AUTOARRANGE | FWF_SNAPTOGRID,
            0
        );
        if failed(hr) {
            return Err(format!(
                "Explorer could not disable auto-arrange/grid alignment (HRESULT 0x{:08X}).",
                hr as u32
            ));
        }
    }
    let mut count: i32 = 0;
    let hr = com_call!(
        view.as_ptr(),
        7,
        unsafe extern "system" fn(*mut c_void, u32, *mut i32) -> HRESULT,
        SVGIO_ALLVIEW,
        &mut count
    );
    if failed(hr) {
        return Err("Explorer could not enumerate this folder.".to_owned());
    }
    if count <= 0 {
        return Ok(());
    }

    // Collect PIDLs before moving anything. Moving an item can change the
    // view's ordering, so looking up items again by index would be unstable.
    let mut items: Vec<(*mut c_void, POINT)> = Vec::new();
    for index in 0..count {
        let mut pidl: *mut c_void = ptr::null_mut();
        let hr = com_call!(
            view.as_ptr(),
            6,
            unsafe extern "system" fn(*mut c_void, i32, *mut *mut c_void) -> HRESULT,
            index,
            &mut pidl
        );
        if failed(hr) || pidl.is_null() {
            continue;
        }
        let mut position = POINT { x: 0, y: 0 };
        let hr = com_call!(
            view.as_ptr(),
            11,
            unsafe extern "system" fn(*mut c_void, *const c_void, *mut POINT) -> HRESULT,
            pidl,
            &mut position
        );
        if failed(hr) {
            CoTaskMemFree(pidl);
            continue;
        }
        items.push((pidl, position));
    }
    if items.is_empty() {
        return Ok(());
    }

    let mut spacing = POINT { x: 96, y: 96 };
    let hr = com_call!(
        view.as_ptr(),
        12,
        unsafe extern "system" fn(*mut c_void, *mut POINT) -> HRESULT,
        &mut spacing
    );
    if failed(hr) || spacing.x <= 0 || spacing.y <= 0 {
        spacing = POINT { x: 96, y: 96 };
        com_call!(
            view.as_ptr(),
            13,
            unsafe extern "system" fn(*mut c_void, *mut POINT) -> HRESULT,
            &mut spacing
        );
    }
    if spacing.x <= 0 || spacing.y <= 0 {
        spacing = POINT { x: 96, y: 96 };
    }
    let origin = POINT {
        x: items.iter().map(|(_, point)| point.x).min().unwrap_or(0),
        y: items.iter().map(|(_, point)| point.y).min().unwrap_or(0),
    };
    let points = crate::folder::grid_positions(
        items.len(),
        crate::folder::GridPoint {
            x: spacing.x,
            y: spacing.y,
        },
        crate::folder::GridPoint {
            x: origin.x,
            y: origin.y,
        },
    );
    let mut first_error = None;
    for ((pidl, _), point) in items.iter().zip(points.iter()) {
        let point = POINT {
            x: point.x,
            y: point.y,
        };
        let pidl_pointer = *pidl;
        let apidl = &pidl_pointer as *const *mut c_void as *const *const c_void;
        let hr = com_call!(
            view.as_ptr(),
            16,
            unsafe extern "system" fn(
                *mut c_void,
                u32,
                *const *const c_void,
                *const POINT,
                u32
            ) -> HRESULT,
            1,
            apidl,
            &point,
            SVSI_POSITIONITEM
        );
        if failed(hr) && first_error.is_none() {
            first_error = Some(format!(
                "Explorer rejected an icon position (HRESULT 0x{:08X}).",
                hr as u32
            ));
        }
    }
    for (pidl, _) in items {
        CoTaskMemFree(pidl);
    }
    match first_error {
        Some(error) => Err(error),
        None => Ok(()),
    }
}

pub fn arrange_folder(folder: &Path) -> Result<(), String> {
    unsafe {
        let view = find_folder_view(folder).ok_or_else(|| {
            format!(
                "Open '{}' in Explorer first, then choose Arrange 4 × 4 again. Explorer did not expose an open view for this folder.",
                folder.display()
            )
        })?;
        arrange_view(&view)
    }
}

pub fn arrange_desktop() -> Result<(), String> {
    let desktop = desktop_path().map_err(|error| error.to_string())?;
    arrange_folder(&desktop)
}


#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        path::{Path, PathBuf},
        time::{SystemTime, UNIX_EPOCH},
    };

    struct ComInit {
        initialized: bool,
    }

    impl ComInit {
        fn new() -> Self {
            const COINIT_APARTMENTTHREADED: u32 = 2;
            const RPC_E_CHANGED_MODE: HRESULT = 0x80010106u32 as i32;
            let hr = unsafe { CoInitializeEx(ptr::null_mut(), COINIT_APARTMENTTHREADED) };
            let initialized = succeeded(hr);
            assert!(
                initialized || hr == RPC_E_CHANGED_MODE,
                "COM initialization failed: {hr:08X}"
            );
            Self { initialized }
        }
    }

    impl Drop for ComInit {
        fn drop(&mut self) {
            if self.initialized {
                unsafe { CoUninitialize() }
            }
        }
    }

    struct Fixture {
        _com: ComInit,
        directory: PathBuf,
        source: PathBuf,
        destination: PathBuf,
    }

    impl Fixture {
        fn new() -> Self {
            let com = ComInit::new();
            let unique = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let directory = std::env::temp_dir().join(format!(
                "xlone-native-shortcut-{}-{unique}",
                std::process::id()
            ));
            fs::create_dir_all(&directory).unwrap();
            let source = directory.join("source.txt");
            let destination = directory.join("shortcut.lnk");
            fs::write(&source, b"original").unwrap();
            create_shortcut(&source, &destination).unwrap();
            Self {
                _com: com,
                directory,
                source,
                destination,
            }
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.directory);
        }
    }

    unsafe fn load_link(shortcut: &Path) -> (ComPtr, ComPtr) {
        let mut raw_link: *mut c_void = ptr::null_mut();
        let hr = CoCreateInstance(
            &CLSID_ShellLink,
            ptr::null_mut(),
            CLSCTX_INPROC_SERVER,
            &IID_IShellLinkW,
            &mut raw_link,
        );
        assert!(succeeded(hr) && !raw_link.is_null(), "shell link creation failed: {hr:08X}");
        let link = ComPtr::from_raw(raw_link);
        let mut raw_persist: *mut c_void = ptr::null_mut();
        let hr = query_interface(link.as_ptr(), &IID_IPersistFile, &mut raw_persist);
        assert!(succeeded(hr) && !raw_persist.is_null());
        let persist = ComPtr::from_raw(raw_persist);
        let shortcut_wide = wide_from_path(shortcut);
        let hr = com_call!(
            persist.as_ptr(),
            5,
            unsafe extern "system" fn(*mut c_void, PCWSTR, u32) -> HRESULT,
            shortcut_wide.as_ptr(),
            0
        );
        assert!(succeeded(hr), "loading shortcut failed: {hr:08X}");
        (link, persist)
    }

    #[test]
    fn native_shortcut_file_is_created() {
        let fixture = Fixture::new();
        assert!(fixture.destination.is_file());
        assert_eq!(fs::read(&fixture.source).unwrap(), b"original");
    }

    #[test]
    fn native_shortcut_loads() {
        let fixture = Fixture::new();
        unsafe {
            let (_link, _persist) = load_link(&fixture.destination);
        }
    }

    unsafe fn read_target(link: &ComPtr) -> (HRESULT, Option<PathBuf>) {
        let mut buffer = [0u16; 260]; // MAX_PATH, as documented for GetPath
        let hr = com_call!(
            link.as_ptr(),
            3,
            unsafe extern "system" fn(
                *mut c_void,
                PWSTR,
                i32,
                *mut c_void,
                u32
            ) -> HRESULT,
            buffer.as_mut_ptr(),
            buffer.len() as i32,
            ptr::null_mut(),
            4 // SLGP_RAWPATH
        );
        (hr, path_from_wide(buffer.as_ptr()))
    }

    #[test]
    fn native_shortcut_target_is_readable() {
        let fixture = Fixture::new();
        unsafe {
            let (link, _persist) = load_link(&fixture.destination);
            let (hr, target) = read_target(&link);
            assert!(succeeded(hr), "reading shortcut target failed: {hr:08X}");
            assert!(target.is_some(), "GetPath returned an empty target");
        }
    }

    #[test]
    fn native_shortcut_target_round_trip() {
        let fixture = Fixture::new();
        unsafe {
            let (link, _persist) = load_link(&fixture.destination);
            let (hr, target) = read_target(&link);
            assert!(succeeded(hr), "reading shortcut target failed: {hr:08X}");
            let loaded = target.unwrap();
            assert!(
                paths_equal(&loaded, &fixture.source),
                "loaded {loaded:?} instead of {:?}",
                fixture.source
            );
        }
    }
}
