//! Браузеры: что установлено и чем что открывать.
//!
//! Настраивается в панели настроек (шестерёнка) и меняется в любой момент:
//!
//! * `messenger_browser` — чем «заходить» в мессенджер. Значение `embedded`
//!   значит «внутри Prism»: webview в нашем окне (историческое поведение).
//!   Реальный браузер поднимает то же окно в приложенияльном режиме (`--app=`)
//!   на отдельном профиле: без вкладок, без адресной строки и без риска
//!   случайно разлогиниться в основном браузере.
//! * `links_browser` — чем открывать ссылки из чатов. `default` = система.
//!
//! Профили изолированы по паре (браузер, сервис):
//! `%LOCALAPPDATA%\app.prism.messenger\browser-profiles\<браузер>\<сервис>`.
//! Отдельный каталог — не прихоть: в режиме `--app=` Chromium и Edge не открывают
//! ссылку в уже запущенном окне, а требуют свой профиль. В нём живёт и вход,
//! поэтому логин переживает перезапуск.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

/// Встроенный просмотрщик: мессенджер живёт в окне Prism.
pub const EMBEDDED: &str = "embedded";
/// Системный браузер по умолчанию.
pub const SYSTEM_DEFAULT: &str = "default";
/// Ссылки остаются внутри Prism: новое окно приложения, а не вкладка браузера.
pub const IN_APP: &str = "in-app";

/// Каталог профилей браузеров внутри данных приложения.
const PROFILES_ROOT: &str = "browser-profiles";

/// Элемент списка браузеров для панели настроек.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserInfo {
    pub id: String,
    pub name: String,
    /// Пусто для `embedded`: своего исполняемого файла у него нет.
    pub path: Option<String>,
}

/// Известный браузер: стабильный id (для имени каталога профиля), имя для
/// интерфейса, исполняемые файлы и типовые пути установки.
struct Brand {
    id: &'static str,
    name: &'static str,
    exes: &'static [&'static str],
    paths: &'static [&'static str],
    /// Ключи, которыми браузер может называться в реестре.
    keys: &'static [&'static str],
}

const BRANDS: &[Brand] = &[
    Brand {
        id: "edge",
        name: "Microsoft Edge",
        exes: &["msedge.exe"],
        paths: &[
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        ],
        keys: &["MSEdge", "msedge", "edge"],
    },
    Brand {
        id: "chrome",
        name: "Chrome",
        exes: &["chrome.exe"],
        paths: &[
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe",
        ],
        keys: &["ChromeHTML", "chrome"],
    },
    Brand {
        id: "firefox",
        name: "Firefox",
        exes: &["firefox.exe"],
        paths: &[
            r"C:\Program Files\Mozilla Firefox\firefox.exe",
            r"C:\Program Files (x86)\Mozilla Firefox\firefox.exe",
        ],
        keys: &["FirefoxHTML", "firefox"],
    },
    Brand {
        id: "brave",
        name: "Brave",
        exes: &["brave.exe"],
        paths: &[
            r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
            r"C:\Program Files (x86)\BraveSoftware\Brave-Browser\Application\brave.exe",
            r"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe",
        ],
        keys: &["BraveHTML", "brave"],
    },
    Brand {
        id: "opera",
        name: "Opera",
        exes: &["opera.exe"],
        paths: &[
            r"C:\Program Files\Opera\opera.exe",
            r"C:\Program Files (x86)\Opera\opera.exe",
            r"%APPDATA%\Opera Software\Opera Stable\opera.exe",
        ],
        keys: &["OperaStable", "opera"],
    },
    Brand {
        id: "vivaldi",
        name: "Vivaldi",
        exes: &["vivaldi.exe"],
        paths: &[
            r"C:\Program Files\Vivaldi\Application\vivaldi.exe",
            r"C:\Program Files (x86)\Vivaldi\Application\vivaldi.exe",
        ],
        keys: &["VivaldiHTML", "vivaldi"],
    },
    Brand {
        id: "yandex",
        name: "Яндекс Браузер",
        exes: &["browser.exe", "yandexbrowser.exe"],
        paths: &[
            r"C:\Program Files (x86)\Yandex\YandexBrowser\Application\browser.exe",
            r"C:\Program Files\Yandex\YandexBrowser\Application\browser.exe",
            r"%LOCALAPPDATA%\Yandex\YandexBrowser\Application\browser.exe",
        ],
        keys: &["Yandex", "YandexBrowser", "yandex"],
    },
];

// ----------------------------- публичный API -----------------------------

/// Кэш определённых браузеров: `detect` запускает `reg.exe` несколько раз, а
/// имена нужны на каждое открытие ссылки. Обновляется при открытии настроек и
/// автоматически при неудаче (браузер удалвили или перенесли между запусками).
fn cache() -> &'static Mutex<Vec<BrowserInfo>> {
    static CACHE: OnceLock<Mutex<Vec<BrowserInfo>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(Vec::new()))
}

fn cached(app: &AppHandle) -> Vec<BrowserInfo> {
    let stored = cache().lock().unwrap().clone();
    if !stored.is_empty() {
        return stored;
    }
    refresh(app)
}

/// Заново сканирует систему и обновляет кэш.
pub fn refresh(app: &AppHandle) -> Vec<BrowserInfo> {
    let found = detect(app);
    *cache().lock().unwrap() = found.clone();
    found
}

/// Список браузеров для интерфейса: встроенный просмотрщик + найденные.
/// Всегда свежий — панель настроек открывается не на каждой клавише.
pub fn list(app: &AppHandle) -> Vec<BrowserInfo> {
    let mut browsers = vec![
        BrowserInfo {
            id: EMBEDDED.to_string(),
            name: "Встроенный просмотрщик Prism".to_string(),
            path: None,
        },
        BrowserInfo {
            id: IN_APP.to_string(),
            name: "Новое окно Prism (без браузера)".to_string(),
            path: None,
        },
    ];
    browsers.extend(refresh(app));
    browsers
}

/// Человекочитаемое имя браузера по id.
pub fn label(app: &AppHandle, browser_id: &str) -> String {
    if browser_id == EMBEDDED {
        return "встроенный просмотрщик".to_string();
    }
    if browser_id == IN_APP {
        return "окно Prism".to_string();
    }
    if browser_id == SYSTEM_DEFAULT {
        return "системный браузер".to_string();
    }
    cached(app)
        .into_iter()
        .find(|browser| browser.id == browser_id)
        .map(|browser| browser.name)
        .unwrap_or_else(|| browser_id.to_string())
}

/// Открывает мессенджер: `embedded` — ничего (окно рисует webview), иначе —
/// приложенияльное окно выбранного браузера.
pub fn open_service(
    app: &AppHandle,
    browser_id: &str,
    url: &str,
    service_id: &str,
) -> Result<(), String> {
    if browser_id == EMBEDDED {
        return Ok(());
    }
    if browser_id == SYSTEM_DEFAULT {
        // Системный браузер не умеет `--app=` без знания своего exe — открываем
        // через ассоциации протоколов Windows.
        return open_with_os(url);
    }
    let profile = profile_dir(app, browser_id, service_id)?;
    let path = resolve(app, browser_id)?;

    if is_firefox(&path) {
        // У Firefox нет режима приложения: `-new-window` + отдельный профиль —
        // ближайшее, что не добавляет вкладку в основное окно.
        return spawn(
            &path,
            &[
                "-new-window".to_string(),
                "-profile".to_string(),
                profile.to_string_lossy().into_owned(),
                url.to_string(),
            ],
        );
    }

    spawn(
        &path,
        &[
            format!("--app={url}"),
            format!("--user-data-dir={}", profile.to_string_lossy()),
            // Первый запуск нового профиля не должен показывать мастер
            // приветствия и просьбу сделать браузер основным.
            "--no-first-run".to_string(),
            "--no-default-browser-check".to_string(),
        ],
    )
}

/// Открывает ссылку: `default` — системный браузер, иначе выбранный.
pub fn open_url(app: &AppHandle, browser_id: &str, url: &str) -> Result<(), String> {
    if browser_id == SYSTEM_DEFAULT || browser_id == EMBEDDED {
        return open_with_os(url);
    }
    let path = resolve(app, browser_id)?;
    spawn(&path, &[url.to_string()])
}

/// Каталог браузера: id из `list()`, `default` или `embedded`.
fn resolve(app: &AppHandle, browser_id: &str) -> Result<PathBuf, String> {
    if browser_id == EMBEDDED || browser_id == SYSTEM_DEFAULT || browser_id == IN_APP {
        return Err("служебный режим: путь к браузеру неизвестен".to_string());
    }
    let lookup = |list: Vec<BrowserInfo>| {
        list.into_iter()
            .find(|browser| browser.id == browser_id)
            .and_then(|browser| browser.path.map(PathBuf::from))
    };
    if let Some(path) = lookup(cached(app)) {
        return Ok(path);
    }
    // Кэш мог устареть: браузер установили или перенесли уже после запуска.
    let path = lookup(refresh(app))
        .ok_or_else(|| format!("браузер «{}» не найден", label(app, browser_id)))?;
    if path.is_file() {
        Ok(path)
    } else {
        Err(format!("браузер «{}» недоступен", label(app, browser_id)))
    }
}

/// Каталог профиля браузера для пары (браузер, сервис).
pub fn profile_dir(app: &AppHandle, browser_id: &str, service_id: &str) -> Result<PathBuf, String> {
    let base = app.state::<crate::app_state::AppState>().data_dir();
    let dir = base.join(PROFILES_ROOT).join(browser_id).join(service_id);
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("не удалось создать профиль: {error}"))?;
    Ok(dir)
}

// ----------------------------- поиск браузеров -----------------------------

/// Ищет браузеры: реестр, типовые пути, PATH.
#[cfg(windows)]
pub fn detect(_app: &AppHandle) -> Vec<BrowserInfo> {
    let mut found: Vec<BrowserInfo> = Vec::new();

    // Реестр — самый надёжный источник: туда пишет установщик, включая
    // переносные сборки. HKCU ловит установки «для текущего пользователя».
    for key in [
        r"HKLM\SOFTWARE\Clients\StartMenuInternet",
        r"HKLM\SOFTWARE\WOW6432Node\Clients\StartMenuInternet",
        r"HKCU\SOFTWARE\Clients\StartMenuInternet",
    ] {
        for subkey in reg_subkeys(key) {
            let full = format!("{key}\\{subkey}");
            let name = reg_default(&full).unwrap_or_else(|| subkey.clone());
            let command = reg_default(&format!("{full}\\shell\\open\\command"))
                .or_else(|| reg_named(&format!("{full}\\InstallPath"), "CommandLineExe"));
            let Some(path) = command.as_deref().and_then(exe_from_command_line) else {
                continue;
            };
            let brand = brand_by_key(&subkey).or_else(|| brand_by_exe(&path));
            match brand {
                Some(brand) => push(&mut found, brand.id, brand.name, path),
                None => {
                    let id = id_from_path(&path);
                    push(&mut found, &id, &name, path);
                }
            }
        }
    }

    // Типовые пути установки.
    for brand in BRANDS {
        for path in brand.paths {
            let expanded = expand_path(path);
            if expanded.is_file() {
                push(&mut found, brand.id, brand.name, expanded);
            }
        }
    }

    // PATH — ловит браузеры, установленные не по типовому пути.
    for brand in BRANDS {
        for exe in brand.exes {
            if let Some(path) = which(exe) {
                push(&mut found, brand.id, brand.name, path);
            }
        }
    }

    found
}

/// Вне Windows список пуст: приложение собирается и тестируется на Windows.
#[cfg(not(windows))]
pub fn detect(_app: &AppHandle) -> Vec<BrowserInfo> {
    Vec::new()
}

fn brand_by_key(key: &str) -> Option<&'static Brand> {
    BRANDS.iter().find(|brand| {
        brand
            .keys
            .iter()
            .any(|candidate| candidate.eq_ignore_ascii_case(key))
    })
}

fn brand_by_exe(path: &Path) -> Option<&'static Brand> {
    let name = path.file_name()?.to_string_lossy().into_owned();
    BRANDS
        .iter()
        .find(|brand| brand.exes.iter().any(|exe| exe.eq_ignore_ascii_case(&name)))
}

/// Файл браузера -> id для имени каталога профиля.
fn id_from_path(path: &Path) -> String {
    path.file_stem()
        .map(|stem| stem.to_string_lossy().to_lowercase())
        .filter(|stem| !stem.is_empty())
        .unwrap_or_else(|| "browser".to_string())
}

/// Добавляет браузер, не повторяясь: один id — один путь (первый найденный).
fn push(found: &mut Vec<BrowserInfo>, id: &str, name: &str, path: PathBuf) {
    if found.iter().any(|browser| browser.id == id) {
        return;
    }
    found.push(BrowserInfo {
        id: id.to_string(),
        name: name.to_string(),
        path: Some(path.to_string_lossy().into_owned()),
    });
}

// ----------------------------- запуск -----------------------------

fn is_firefox(path: &Path) -> bool {
    path.file_name()
        .map(|name| name.to_string_lossy().to_lowercase())
        .is_some_and(|name| name == "firefox.exe" || name == "firefox")
}

fn spawn(path: &Path, args: &[String]) -> Result<(), String> {
    let mut command = std::process::Command::new(path);
    command.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: браузер — не консольная программа, но флаг страхует
        // от мелькающего чёрного окна у сборки-обёртки.
        command.creation_flags(0x0800_0000);
    }
    command
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("не удалось запустить {}: {error}", path.display()))
}

#[cfg(windows)]
fn open_with_os(url: &str) -> Result<(), String> {
    // `start "" url`: пустая строка — заголовок окна, иначе cmd съест URL.
    std::process::Command::new("cmd")
        .args(["/C", "start", "", url])
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg(not(windows))]
fn open_with_os(url: &str) -> Result<(), String> {
    std::process::Command::new("xdg-open")
        .arg(url)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

// ----------------------------- реестр -----------------------------

/// Разворачивает переменные окружения в пути (`%LOCALAPPDATA%`).
#[cfg(windows)]
fn expand_path(raw: &str) -> PathBuf {
    let mut result = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(start) = rest.find('%') {
        result.push_str(&rest[..start]);
        match rest[start + 1..].find('%') {
            Some(end) => {
                let name = &rest[start + 1..start + 1 + end];
                result.push_str(&std::env::var(name).unwrap_or_default());
                rest = &rest[start + 2 + end..];
            }
            None => {
                result.push('%');
                rest = &rest[start + 1..];
            }
        }
    }
    result.push_str(rest);
    PathBuf::from(result)
}

#[cfg(not(windows))]
fn expand_path(raw: &str) -> PathBuf {
    PathBuf::from(raw)
}

/// Достаёт путь к `.exe` из строки команды: `"C:\...\chrome.exe" -- "%1"`
/// или `C:\...\firefox.exe -new-window "%1"`.
fn exe_from_command_line(line: &str) -> Option<PathBuf> {
    let line = line.trim();
    if line.is_empty() {
        return None;
    }
    let candidate = if let Some(rest) = line.strip_prefix('"') {
        rest.split('"').next().unwrap_or("")
    } else {
        line
    };
    // `.exe` ищем без регистра и без `to_lowercase()`: приведение может менять
    // длину строки на не-ASCII, а резать по байтам внутри символа нельзя.
    let bytes = candidate.as_bytes();
    if bytes.len() < 4 {
        return None;
    }
    let mut end = None;
    for start in 0..=(bytes.len() - 4) {
        if bytes[start..start + 4].eq_ignore_ascii_case(b".exe") {
            end = Some(start + 4);
            break;
        }
    }
    let path = PathBuf::from(&candidate[..end?]);
    path.is_file().then_some(path)
}

fn which(file: &str) -> Option<PathBuf> {
    std::env::var_os("PATH").and_then(|paths| {
        std::env::split_paths(&paths)
            .map(|dir| dir.join(file))
            .find(|candidate| candidate.is_file())
    })
}

/// Значение по умолчанию: `(Default    REG_SZ    Microsoft Edge)`.
#[cfg(windows)]
fn reg_default(key: &str) -> Option<String> {
    reg_query(&["query", key])?
        .into_iter()
        // Значение по умолчанию reg.exe печатает как `(Default REG_SZ ...)`.
        .find_map(|(name, value)| (name == "Default").then_some(value))
}

/// Именованное значение, например `CommandLineExe` из `InstallPath`.
#[cfg(windows)]
fn reg_named(key: &str, name: &str) -> Option<String> {
    reg_query(&["query", key, "/v", name])?
        .into_iter()
        .find(|(value_name, _)| value_name.eq_ignore_ascii_case(name))
        .map(|(_, value)| value)
}

/// Список подразделов ключа.
#[cfg(windows)]
fn reg_subkeys(key: &str) -> Vec<String> {
    let mut out = Vec::new();
    for line in reg_raw(&["query", key]).unwrap_or_default().lines() {
        let line = line.trim();
        // Строки подразделов — полные пути: `HKLM\...\StartMenuInternet\MSEdge`.
        if !line.starts_with("HKEY") {
            continue;
        }
        if let Some(tail) = line.rsplit('\\').next().filter(|tail| !tail.is_empty()) {
            out.push(tail.to_string());
        }
    }
    out
}

#[cfg(windows)]
fn reg_query(args: &[&str]) -> Option<Vec<(String, String)>> {
    let text = reg_raw(args)?;
    let mut values = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        // Пропускаем пустое и заголовок-путь ключа.
        if line.is_empty() || line.starts_with("HKEY") {
            continue;
        }
        let Some(index) = line.find("REG_") else {
            continue;
        };
        let name = line[..index]
            .trim()
            .trim_start_matches('(')
            .trim()
            .to_string();
        let Some((_, value)) = line[index..].split_once(char::is_whitespace) else {
            continue;
        };
        let value = value.trim().trim_end_matches(')').trim().to_string();
        values.push((name, value));
    }
    Some(values)
}

/// `reg.exe` при перенаправлении вывода пишет UTF-16LE с BOM — обычный
/// `from_utf8` на этом даёт мусор, поэтому декодируем сами.
#[cfg(windows)]
fn reg_raw(args: &[&str]) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("reg")
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    Some(decode(&output.stdout))
}

#[cfg(windows)]
fn decode(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let units: Vec<u16> = bytes[2..]
            .chunks(2)
            .filter_map(|pair| {
                let mut buffer = [0u8; 2];
                buffer[..pair.len()].copy_from_slice(pair);
                Some(u16::from_le_bytes(buffer))
            })
            .collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(bytes).into_owned()
}

#[cfg(not(windows))]
fn reg_default(_key: &str) -> Option<String> {
    None
}

#[cfg(not(windows))]
fn reg_named(_key: &str, _name: &str) -> Option<String> {
    None
}
