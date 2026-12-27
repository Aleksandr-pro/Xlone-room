# Xlone Explorer shell extension

This crate is a native, per-user Windows shell extension. It does not start the
old transparent `egui` overlay and does not require the standalone desktop
executable.

## Build

On Windows with Rust stable installed:

```powershell
cd xlone-shell
cargo test
cargo build --release
```

The DLL is `target/release/xlone_shell.dll`. The GitHub Actions workflow builds
the same DLL on `windows-latest` and uploads it as an artifact; it does not
publish a release or register anything on a developer machine.

## Register for the current user

The DLL exports `DllRegisterServer`, `DllUnregisterServer`,
`DllGetClassObject`, `DllCanUnloadNow`, and `DllMain`. Registration writes only
under `HKCU\Software\Classes`; it does not intentionally require a machine-wide
registration. A standard way to invoke those exports is the matching
architecture's `regsvr32` (its own host/elevation checks can differ by Windows
configuration). When calling it from PowerShell, wait for the process explicitly:
`regsvr32.exe` is a GUI-subsystem program, so a bare PowerShell call can return
before registration finishes and leave `$LASTEXITCODE` unset.

```powershell
$dll = (Resolve-Path .\target\release\xlone_shell.dll).Path
$reg = Start-Process -FilePath "$env:SystemRoot\System32\regsvr32.exe" -ArgumentList "/s `"$dll`"" -Wait -NoNewWindow -PassThru
if ($reg.ExitCode -ne 0) { throw "regsvr32 failed with exit code $($reg.ExitCode)" }
```

To remove the per-user registration:

```powershell
$reg = Start-Process -FilePath "$env:SystemRoot\System32\regsvr32.exe" -ArgumentList "/u /s `"$dll`"" -Wait -NoNewWindow -PassThru
if ($reg.ExitCode -ne 0) { throw "regsvr32 failed with exit code $($reg.ExitCode)" }
```

Windows CI loads the release DLL and invokes `DllRegisterServer` and
`DllUnregisterServer` directly, checks the registered DLL path, and also runs
64-bit `regsvr32` registration and unregistration through `cmd` so the host
waits for the process. Restart Explorer after registration or unregistration if
Explorer does not pick up the new handlers immediately.

## Explorer commands

The context menu contains commands appropriate to the current selection:

- create a managed folder;
- create a managed folder containing shortcuts to the selected items;
- add selected items to a managed folder;
- choose one of six folder colors;
- remove a shortcut without deleting its original target;
- arrange the items in an open Explorer view in four columns.

A managed folder is marked by `.xlone-hub-label`. Ordinary folders are not
modified by the folder manager. A managed folder holds at most 16 shortcuts.
Folder names are checked against Windows reserved names and invalid path
characters. Existing files are never overwritten, and shortcut removal deletes
only the `.lnk` file.

`desktop.ini` and the embedded rounded ICO assets customize managed folder
icons. The icon handler supplies rounded color icons for shortcuts inside
managed folders and returns `S_FALSE` for ordinary items so Explorer can use
its normal icon. It does not composite the target application's artwork into
the rounded background.

## Explorer validation required

A successful compile, a DLL export list, or generated ICO files is not proof of
the visual behavior. On Windows, verify all of the following manually:

1. Register the DLL and restart Explorer.
2. Create a managed folder and confirm its rounded icon and color change.
3. Add files, folders, and shortcuts; confirm every original remains in place.
4. Confirm the 16-shortcut limit and that removing a shortcut preserves its
   target.
5. Open the folder in Explorer, choose **Arrange icons 4 x 4**, and confirm the
   positions remain after refresh/restart.
6. Repeat on the Desktop, including a redirected OneDrive Desktop if used.
7. Confirm ordinary folders and ordinary shortcuts keep their normal icons.

`IFolderView::SelectAndPositionItems` can position items in an open view, but
Windows does not expose a supported API for guaranteeing a permanent global
4x4 desktop arrangement. Auto-arrange, grid alignment, Explorer version, and
whether the view is open all affect the result. The command reports an error
when Explorer cannot provide the required view or position the items; it does
not claim a global restyle that Windows cannot perform.
