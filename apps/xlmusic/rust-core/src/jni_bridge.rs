//! JNI-мост для нативной Android-оболочки.
//!
//! Kotlin вызывает `RustCore.nativeDispatch(requestJson): String` — ровно один
//! стабильный вход, поэтому обновлять ABI между версиями не приходится.

use jni::objects::{JClass, JString};
use jni::sys::jstring;
use jni::JNIEnv;

#[no_mangle]
pub extern "system" fn Java_com_xloneroom_xlmusic_core_RustCore_nativeDispatch<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    request: JString<'local>,
) -> jstring {
    let input: String = match env.get_string(&request) {
        Ok(value) => value.into(),
        Err(_) => return std::ptr::null_mut(),
    };

    let output = match std::panic::catch_unwind(|| crate::dispatch(&input)) {
        Ok(text) => text,
        Err(_) => "{\"ok\":false,\"error\":\"Паника в ядре XLMusic\"}".to_string(),
    };

    match env.new_string(output) {
        Ok(value) => value.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "system" fn Java_com_xloneroom_xlmusic_core_RustCore_nativeVersion<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
) -> jstring {
    match env.new_string(crate::VERSION) {
        Ok(value) => value.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}
