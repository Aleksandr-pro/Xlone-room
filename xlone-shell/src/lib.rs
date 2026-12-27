//! Xlone Hub's native Explorer integration.
//!
//! The folder model is platform independent so its safety rules can be tested
//! on any host. Win32 and COM code is confined to the Windows-only modules.

pub mod folder;

#[cfg(windows)]
pub mod platform;
#[cfg(not(windows))]
pub mod platform;

#[cfg(windows)]
pub mod win32;
#[cfg(windows)]
pub mod commands;
#[cfg(windows)]
pub mod icon;
#[cfg(windows)]
pub mod com;

pub use folder::{FolderEntry, FolderItem, FolderLabel, FolderManager, MAX_ITEMS};
