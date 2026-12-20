// Windows release, remove the console window
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use futures::channel::oneshot;
use futures::future::{AbortHandle, Abortable};
use sha2::Digest;
use std::fs::OpenOptions;
use std::io;
use std::io::Write;
use std::process::Command;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, SystemTime};
use tauri::Emitter;
use tokio::time::sleep;

mod auth;

#[cfg(not(windows))]
use std::env;
#[cfg(not(windows))]
use std::path::PathBuf;

#[cfg(windows)]
use std::os::windows::fs::OpenOptionsExt;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

/// A bare file or folder name: no separators, no drive, not `.`/`..`.
fn is_plain_name(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains(['/', '\\', ':', '\0'])
}

/// `path` must lie strictly inside `base`: no `..`, no other root.
fn ensure_within(base: &std::path::Path, path: &str) -> io::Result<()> {
    use std::path::Component;
    let invalid = |msg: &str| io::Error::new(io::ErrorKind::InvalidInput, format!("{}: {}", msg, path));

    let base_is_folder = base.is_absolute()
        && base.components().any(|c| matches!(c, Component::Normal(_)))
        && !base.components().any(|c| matches!(c, Component::ParentDir));
    if !base_is_folder {
        return Err(invalid("Neplatná základní složka"));
    }
    let relative = std::path::Path::new(path)
        .strip_prefix(base)
        .map_err(|_| invalid("Cesta mimo povolenou složku"))?;
    let mut has_name = false;
    for component in relative.components() {
        match component {
            Component::Normal(_) => has_name = true,
            Component::CurDir => {}
            _ => return Err(invalid("Cesta mimo povolenou složku")),
        }
    }
    if !has_name {
        return Err(invalid("Cesta mimo povolenou složku"));
    }
    Ok(())
}

fn ensure_in_game(base: &str, path: &str) -> Result<(), String> {
    ensure_within(std::path::Path::new(base), path).map_err(|e| e.to_string())
}

fn ensure_in_temp(path: &str) -> Result<(), String> {
    ensure_within(&std::env::temp_dir(), path).map_err(|e| e.to_string())
}

#[cfg(windows)]
fn steam_install_path() -> Option<String> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    // 64-bit Windows, 32-bit Windows, then the per-user key Steam itself keeps
    [
        (HKEY_LOCAL_MACHINE, "SOFTWARE\\Wow6432Node\\Valve\\Steam", "InstallPath"),
        (HKEY_LOCAL_MACHINE, "SOFTWARE\\Valve\\Steam", "InstallPath"),
        (HKEY_CURRENT_USER, "SOFTWARE\\Valve\\Steam", "SteamPath"),
    ]
    .into_iter()
    .find_map(|(root, path, name)| {
        RegKey::predef(root)
            .open_subkey(path)
            .and_then(|key| key.get_value::<String, _>(name))
            .ok()
            .filter(|value| !value.is_empty())
    })
}

#[tauri::command]
async fn steam_is_installed() -> Result<String, String> {
    #[cfg(not(windows))]
    {
        // use which steam
        let check = std::process::Command::new("which").arg("steam").output();
        match check {
            Ok(output) => {
                if output.status.success() {
                    Ok("true".into())
                } else {
                    Err("Steam not installed".into())
                }
            }
            Err(_) => Err("Steam not installed".into()),
        }
    }
    #[cfg(windows)]
    {
        steam_install_path().ok_or_else(|| "Steam not found".into())
    }
}

#[tauri::command]
async fn get_steam_vdf() -> Result<String, String> {
    #[cfg(not(windows))]
    {
        let home = env::var("HOME").map_err(|_| "Could not find HOME directory".to_string())?;

        // Standard
        let mut vdf_path = PathBuf::from(&home);
        vdf_path.push(".local/share/Steam/steamapps/libraryfolders.vdf");

        // Flatpak
        if !vdf_path.exists() {
            vdf_path = PathBuf::from(&home);
            vdf_path.push(
                ".var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps/libraryfolders.vdf",
            );
        }

        if !vdf_path.exists() {
            return Err("Steam vdf file not found".into());
        }

        std::fs::read_to_string(vdf_path).map_err(|e| format!("Failed reading VDF: {}", e))
    }
    #[cfg(windows)]
    {
        let value = steam_install_path().ok_or("Steam not found")?;
        let steam_library = std::path::PathBuf::from(value)
            .join("steamapps")
            .join("libraryfolders.vdf");

        std::fs::read_to_string(steam_library)
            .map_err(|e| format!("Failed to read libraryfolders.vdf: {}", e))
    }
}

#[tauri::command]
async fn file_exists(path: String) -> Result<String, String> {
    let path = std::path::Path::new(&path);
    if path.exists() {
        Ok("true".into())
    } else {
        Ok("false".into())
    }
}

static DOWNLOAD_ABORT: Mutex<Option<AbortHandle>> = Mutex::new(None);

const DOWNLOAD_STALL_TIMEOUT: Duration = Duration::from_secs(30);

fn download_error(prefix: &str, e: reqwest::Error) -> String {
    if e.is_timeout() {
        format!(
            "{}: server {} sekund neposlal žádná data",
            prefix,
            DOWNLOAD_STALL_TIMEOUT.as_secs()
        )
    } else {
        format!("{}: {}", prefix, e)
    }
}

#[tauri::command]
async fn download(url: String, filename: String, window: tauri::Window) -> Result<String, String> {
    if !is_plain_name(&filename) {
        return Err(format!("Neplatný název souboru: {}", filename));
    }
    let path = std::env::temp_dir().join(&filename);
    let (handle, registration) = AbortHandle::new_pair();
    *DOWNLOAD_ABORT.lock().unwrap() = Some(handle);

    let result = Abortable::new(download_file(url, filename, window), registration)
        .await
        .unwrap_or_else(|_| Err("Stahování bylo zrušeno".into()));

    *DOWNLOAD_ABORT.lock().unwrap() = None;

    if result.is_err() {
        // don't leave a partial file behind
        let _ = std::fs::remove_file(&path);
    }

    result
}

#[tauri::command]
fn cancel_download() {
    if let Some(handle) = DOWNLOAD_ABORT.lock().unwrap().as_ref() {
        handle.abort();
    }
}

async fn download_file(
    url: String,
    filename: String,
    window: tauri::Window,
) -> Result<String, String> {
    if !is_plain_name(&filename) {
        return Err(format!("Neplatný název souboru: {}", filename));
    }
    // get temp path
    let path = std::env::temp_dir().join(filename.clone());
    println!("Saving downloaded file to: {:?}", path);

    static APP_USER_AGENT: &str = concat!(env!("CARGO_PKG_NAME"), "/", env!("CARGO_PKG_VERSION"));
    println!("Using User-Agent: {}", APP_USER_AGENT);
    // Use reqwest's async client instead of blocking
    let client = reqwest::Client::builder()
        .user_agent(APP_USER_AGENT)
        .connect_timeout(DOWNLOAD_STALL_TIMEOUT)
        .read_timeout(DOWNLOAD_STALL_TIMEOUT)
        .build()
        .map_err(|e| format!("Nepodařilo se vytvořit HTTP klienta: {}", e))?;

    // get the response
    let response = match client.get(&url).send().await {
        Ok(resp) => resp,
        Err(e) => {
            return Err(download_error("Nepodařilo se stáhnout soubor", e));
        }
    };

    // check resp status code
    if !response.status().is_success() {
        let status = response.status();
        let error_msg = format!(
            "Server vrátil chybu {} při stahování: {}",
            status.as_u16(),
            url
        );
        return Err(error_msg);
    }

    // Check content type (without parameters like "; charset=utf-8")
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .map(|v| v.to_str().unwrap_or(""))
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();

    // Expected content types for EXE and ZIP files
    let valid_exe_types = [
        "application/vnd.microsoft.portable-executable",
        "application/x-msdownload",
        "application/octet-stream",
        "binary/octet-stream",
    ];
    let valid_zip_types = [
        "application/zip",
        "application/x-zip-compressed",
        "application/x-zip",
        "application/octet-stream",
        "binary/octet-stream",
    ];

    let extension = std::path::Path::new(&filename)
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("")
        .to_lowercase();

    // content type == expected file extension
    let is_valid = match extension.as_str() {
        "exe" => valid_exe_types.contains(&content_type.as_str()),
        "zip" => valid_zip_types.contains(&content_type.as_str()),
        _ => content_type == "binary/octet-stream" || content_type.starts_with("application/"),
    };

    // check if the content type is valid
    if !is_valid {
        return Err(format!(
            "Neplatný typ souboru: {}. Očekávaný typ pro {}: {}",
            content_type,
            if extension == "exe" {
                "EXE"
            } else if extension == "zip" {
                "ZIP"
            } else {
                "binární soubor"
            },
            if extension == "exe" {
                "application/x-msdownload"
            } else {
                "application/zip"
            }
        ));
    }

    // Get content length for progress calculation
    let total_size = response.content_length().unwrap_or(0);

    // Create the file
    let mut file = match std::fs::File::create(&path) {
        Ok(f) => f,
        Err(e) => {
            return Err(format!("Nepodařilo se vytvořit soubor: {}", e));
        }
    };

    // Use proper byte stream handling
    use futures_util::StreamExt;
    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;
    let start_time = std::time::Instant::now();
    let mut last_update = std::time::Instant::now();

    // Process the stream in chunks
    while let Some(chunk_result) = stream.next().await {
        let chunk = match chunk_result {
            Ok(chunk) => chunk,
            Err(e) => return Err(download_error("Chyba při stahování", e)),
        };

        // Write the chunk to the file
        if let Err(e) = file.write_all(&chunk) {
            return Err(format!("Nepodařilo se zapsat do souboru: {}", e));
        }

        // Update progress
        downloaded += chunk.len() as u64;

        // Send progress update every 100ms
        if last_update.elapsed().as_millis() > 100 {
            let elapsed = start_time.elapsed().as_secs_f64();
            let speed = if elapsed > 0.0 {
                downloaded as f64 / elapsed / 1024.0 / 1024.0
            } else {
                0.0
            };

            let percentage = if total_size > 0 {
                (downloaded as f64 / total_size as f64) * 100.0
            } else {
                0.0
            };

            // Emit progress event
            let _ = window.emit(
                "download:progress",
                Some(serde_json::json!({
                    "downloaded": downloaded,
                    "total": total_size,
                    "percentage": percentage,
                    "speed": speed
                })),
            );

            last_update = std::time::Instant::now();
        }
    }

    // Emit final progress
    let elapsed = start_time.elapsed().as_secs_f64();
    let speed = if elapsed > 0.0 {
        downloaded as f64 / elapsed / 1024.0 / 1024.0
    } else {
        0.0
    };
    let _ = window.emit(
        "download:progress",
        Some(serde_json::json!({
            "downloaded": downloaded,
            "total": total_size,
            "percentage": 100.0,
            "speed": speed
        })),
    );

    Ok("true".into())
}

#[tauri::command]
async fn unzip_file(path: String) -> Result<Vec<String>, String> {
    if !is_plain_name(&path) {
        return Err(format!("Neplatný název souboru: {}", path));
    }
    //make the path %temp% + path
    let path = std::env::temp_dir().join(path);
    let fname = std::path::Path::new(&path);
    if !fname.exists() {
        return Err("Soubor neexistuje".into());
    }
    println!("Unzipping file: {:?}", fname);

    let file = match std::fs::File::open(fname) {
        Ok(f) => f,
        Err(e) => return Err(format!("Nepodařilo se otevřít zip soubor: {}", e)),
    };

    let mut archive = match zip::ZipArchive::new(file) {
        Ok(a) => a,
        Err(e) => return Err(format!("Nepodařilo se rozbalit zip soubor: {}", e)),
    };

    let mut extracted_files = vec![];

    let zip_name = std::path::Path::new(fname)
        .file_stem()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("");
    if !is_plain_name(zip_name) {
        return Err(format!("Neplatný název zipu: {:?}", fname));
    }
    // temp + hash
    let output_dir = std::env::temp_dir().join(zip_name);

    for i in 0..archive.len() {
        let mut file = match archive.by_index(i) {
            Ok(f) => f,
            Err(e) => return Err(format!("Nepodařilo se přečíst soubor z archivu: {}", e)),
        };

        let filepath = match file.enclosed_name() {
            Some(path) => path.to_owned(),
            None => continue,
        };

        let outpath = output_dir.join(&filepath);

        let name = match file.name() {
            Ok(name) => name.into_owned(),
            Err(e) => return Err(format!("Nepodařilo se přečíst název souboru: {}", e)),
        };

        if name.ends_with('/') {
            //folder
            println!("Folder {} extracted to \"{}\"", name, outpath.display());
            if let Err(e) = std::fs::create_dir_all(&outpath) {
                return Err(format!("Nepodařilo se vytvořit složku: {}", e));
            }
        } else {
            //file
            if let Some(p) = outpath.parent() {
                if !p.exists() {
                    if let Err(e) = std::fs::create_dir_all(&p) {
                        return Err(format!("Nepodařilo se vytvořit nadřazenou složku: {}", e));
                    }
                }
            }

            let mut outfile = match std::fs::File::create(&outpath) {
                Ok(f) => f,
                Err(e) => return Err(format!("Nepodařilo se vytvořit soubor: {}", e)),
            };

            if let Err(e) = io::copy(&mut file, &mut outfile) {
                return Err(format!("Nepodařilo se rozbalit soubor: {}", e));
            }
            if let Some(outpath_str) = outpath.to_str() {
                #[cfg(windows)]
                extracted_files.push(outpath_str.replace("/", "\\"));
                #[cfg(not(windows))]
                extracted_files.push(outpath_str.to_string());
            }
        }
        println!("Extracted {:?} to {:?}", name, outpath);
    }

    // remove the zip file
    if let Err(e) = std::fs::remove_file(fname) {
        return Err(format!("Nepodařilo se odstranit zip soubor: {}", e));
    }

    //check if is removed
    if fname.exists() {
        return Err("Nepodařilo se odstranit zip".into());
    }

    // return array of extracted files
    Ok(extracted_files)
}

#[tauri::command]
async fn patch_file(mut path: String, patch: String, base: String) -> Result<String, String> {
    ensure_in_game(&base, &path)?;
    ensure_in_temp(&patch)?;
    const NO_WINDOW_FLAG: u32 = 0x08000000;
    let temp_path = {
        #[cfg(windows)]
        {
            let mut temp_path = std::env::temp_dir();
            let xdelta3 = include_bytes!("./xdelta.exe");

            // spawn xdelta in temp
            temp_path.push("xdelta3.exe");
            // if xdelta3.exe doesn't exist, create it
            if !temp_path.exists() {
                std::fs::write(&temp_path, xdelta3)
                    .map_err(|e| format!("Nepodařilo se vytvořit xdelta3.exe: {}", e))?;
            }
            temp_path
        }
        #[cfg(not(windows))]
        {
            // check if xdelta3 is installed
            let check = std::process::Command::new("which").arg("xdelta3").output();
            match check {
                Ok(output) => {
                    if !output.status.success() {
                        return Err("Package xdelta3 není nainstalován. Prosím nainstalujte jej a zkuste to znovu.".into());
                    }
                    std::path::PathBuf::from(
                        String::from_utf8_lossy(&output.stdout).trim().to_string(),
                    )
                }
                Err(_) => {
                    return Err(
                        "Package xdelta3 není nainstalován. Prosím nainstalujte jej a zkuste to znovu."
                            .into(),
                    );
                }
            }
        }
    };

    //if the path ends with .backup, rename it to be without the .backup
    if path.ends_with(".backup") {
        let old_path = std::path::Path::new(&path);
        let new_path = old_path.with_extension("");
        tokio::fs::rename(old_path, &new_path)
            .await
            .map_err(|e| format!("Chyba při přejmenování zálohy: {}", e))?;
        path = new_path.to_str().unwrap_or(&path).to_string();
    }
    // let output be path + ".patched"
    let output = format!("{}.patched", path);

    // Clone values for the thread
    let temp_path_clone = temp_path.clone();
    let path_clone = path.clone();
    let output_clone = output.clone();
    let patch_clone = patch.clone();

    // Create a oneshot channel for communicating the result
    let (sender, receiver) = oneshot::channel();

    // wait for xdelta (av checks etc.)
    #[cfg(windows)]
    {
        let mut retries = 0;
        const MAX_RETRIES: u32 = 10;
        loop {
            let mut command = Command::new(&temp_path);
            command.arg("--help");
            #[cfg(windows)]
            {
                command.creation_flags(NO_WINDOW_FLAG);
            }
            match command.output() {
                Ok(_) => break,
                Err(e) => {
                    if retries >= MAX_RETRIES {
                        return Err(format!("Nepodařilo se spustit xdelta3. {}", e));
                    }
                    if !temp_path.exists() {
                        return Err("Soubor xdelta3 byl smazán.".into());
                    }
                    sleep(Duration::from_millis(500)).await;
                    retries += 1;
                }
            }
        }
    }

    // Spawn a thread to execute the command
    thread::spawn(move || {
        let mut command = Command::new(temp_path_clone);
        command.arg("-d");
        command.arg("-f");
        command.arg("-s");
        command.arg(path_clone);
        command.arg(patch_clone);
        command.arg(output_clone);
        #[cfg(windows)]
        {
            command.creation_flags(NO_WINDOW_FLAG);
        }

        println!("Running command: {:?}", command);
        let out = command.output();
        let _ = sender.send(out);
    });

    // Await the result from the thread
    let out = receiver
        .await
        .map_err(|_| "Thread communication failed".to_string())?;

    match out {
        Ok(out) => {
            let output_xdelta = String::from_utf8_lossy(&out.stderr).to_string();
            if output_xdelta.is_empty() {
                // backup the original file
                let backup = format!("{}.backup", path);
                retry_if_locked(|| std::fs::copy(&path, &backup))
                    .map_err(|e| format!("Nepodařilo se vytvořit zálohu: {}", e))?;
                // rename the patched file to the original file
                let path = std::path::Path::new(&path);
                // set patch path, its path + .patched
                let output_path = std::path::Path::new(&output);
                println!("try to rename {:?} to {:?}", output_path, path);
                match retry_if_locked(|| std::fs::rename(output_path, &path)) {
                    Ok(_) => {
                        if !path.exists() {
                            println!("Rename wasn't successful");
                            return Err("Nepodařilo se přejmenovat soubor".into());
                        }
                        Ok("ok".into())
                    }
                    Err(e) => {
                        println!("An error occurred: {}", e);
                        Err("Failed to rename file".into())
                    }
                }
            } else {
                Err(output_xdelta)
            }
        }
        Err(e) => Err(e.to_string()),
    }
}

fn md5_of_file(path: &str) -> io::Result<String> {
    use std::io::Read;
    let mut file = std::fs::File::open(path)?;
    let mut context = md5::Context::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        context.consume(&buffer[..read]);
    }
    Ok(format!("{:x}", context.finalize()))
}

#[tauri::command]
async fn get_md5(path: String) -> Result<String, String> {
    md5_of_file(&path).map_err(|_| "error".to_string())
}

#[tauri::command]
async fn get_last_modified(path: String) -> Result<String, String> {
    let metadata = std::fs::metadata(path);
    match metadata {
        Ok(metadata) => {
            let modified_time = metadata.modified();
            match modified_time {
                Ok(time) => {
                    let duration = time
                        .duration_since(SystemTime::UNIX_EPOCH)
                        .unwrap_or_default();
                    Ok(duration.as_secs().to_string())
                }
                Err(_) => Err("error".into()),
            }
        }
        Err(_) => Err("error".into()),
    }
}

#[tauri::command]
async fn backup_renew(path: String, base: String) -> Result<String, String> {
    ensure_in_game(&base, &path)?;
    //if the path ends with .backup, rename it to be without the .backup
    if path.ends_with(".backup") {
        let old_path = std::path::Path::new(&path);
        let new_path = old_path.with_extension("");

        match std::fs::rename(old_path, new_path) {
            Ok(_) => return Ok("Ok".into()),
            Err(e) => return Err(e.to_string()),
        }
    }
    return Err("doesnt exists".into());
}
#[tauri::command]
async fn create_sha256_hash_from_timestamp_with_salt(timestamp: &str) -> Result<String, String> {
    let mut hasher = sha2::Sha256::new();
    hasher.update(timestamp);
    let salt = env!("SALT");
    hasher.update(salt);
    let result = hasher.finalize();
    Ok(result.iter().map(|b| format!("{:02x}", b)).collect())
}

#[tauri::command]
async fn delete_temps(folder: String) -> Result<String, String> {
    // an empty or relative name would point at the whole temp dir or outside it
    if !is_plain_name(&folder) {
        return Err(format!("Neplatný název složky: {}", folder));
    }
    // also del the xdelta3.exe
    let mut temp_path = std::env::temp_dir();
    temp_path.push("xdelta3.exe");
    // av
    let _ = std::fs::remove_file(&temp_path);
    // delete the folder (temp folder + folder name)
    let mut folder_del = std::env::temp_dir();
    folder_del.push(folder);
    if folder_del.exists() {
        match std::fs::remove_dir_all(&folder_del) {
            Ok(_) => {}
            Err(e) => return Err(format!("Nepodařilo se odstranit složku: {}", e)),
        }
    }
    Ok("ok".into())
}

#[derive(serde::Deserialize)]
struct InstallItem {
    from: String,
    to: String,
    own: bool,
}

#[derive(serde::Serialize, Debug)]
struct InstallError {
    from: String,
    to: String,
    error: String,
    rollback_failed: Vec<String>,
}

impl InstallError {
    fn new(item: &InstallItem, error: std::io::Error, rollback_failed: Vec<String>) -> Self {
        InstallError {
            from: item.from.clone(),
            to: item.to.clone(),
            error: error.to_string(),
            rollback_failed,
        }
    }
}

fn with_suffix(path: &str, suffix: &str) -> std::path::PathBuf {
    format!("{}{}", path, suffix).into()
}

fn staged_path(item: &InstallItem) -> std::path::PathBuf {
    with_suffix(&item.to, ".spyker-new")
}

fn retry_if_locked<T>(mut operation: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    const MAX_RETRIES: u32 = 5;
    const DELAY: Duration = Duration::from_millis(500);
    let mut retries = 0;
    loop {
        match operation() {
            // ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION
            Err(e) if retries < MAX_RETRIES && matches!(e.raw_os_error(), Some(32 | 33)) => {
                retries += 1;
                thread::sleep(DELAY);
            }
            result => return result,
        }
    }
}

fn validate_items(
    items: &[InstallItem],
    base: &std::path::Path,
    temp: &std::path::Path,
) -> Result<(), InstallError> {
    for item in items {
        ensure_within(base, &item.to)
            .and_then(|_| ensure_within(temp, &item.from))
            .map_err(|e| InstallError::new(item, e, vec![]))?;
    }
    Ok(())
}

fn previous_path(item: &InstallItem) -> std::path::PathBuf {
    with_suffix(&item.to, ".spyker-old")
}

fn remove_staged(items: &[InstallItem]) {
    for item in items {
        let _ = std::fs::remove_file(staged_path(item));
    }
}

fn stage_files(items: &[InstallItem]) -> Result<(), InstallError> {
    for item in items {
        let parent = std::path::Path::new(&item.to).parent();
        let result = parent
            .map_or(Ok(()), std::fs::create_dir_all)
            .and_then(|_| std::fs::copy(&item.from, staged_path(item)).map(|_| ()));
        if let Err(e) = result {
            remove_staged(items);
            return Err(InstallError::new(item, e, vec![]));
        }
    }
    Ok(())
}

fn swap_in_file(item: &InstallItem) -> std::io::Result<()> {
    let previous = previous_path(item);
    if std::path::Path::new(&item.to).exists() && !previous.exists() {
        retry_if_locked(|| std::fs::rename(&item.to, &previous))?;
    }
    retry_if_locked(|| std::fs::rename(staged_path(item), &item.to))
}

fn restore_file(item: &InstallItem) -> std::io::Result<()> {
    let previous = previous_path(item);
    if previous.exists() {
        return retry_if_locked(|| std::fs::rename(&previous, &item.to));
    }

    match retry_if_locked(|| std::fs::remove_file(&item.to)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

fn commit_files(items: &[InstallItem]) -> Result<Vec<String>, InstallError> {
    for (index, item) in items.iter().enumerate() {
        let Err(error) = swap_in_file(item) else {
            continue;
        };
        let mut rollback_failed = Vec::new();
        if previous_path(item).exists() && restore_file(item).is_err() {
            rollback_failed.push(item.to.clone());
        }
        for done in items[..index].iter().rev() {
            if restore_file(done).is_err() {
                rollback_failed.push(done.to.clone());
            }
        }
        remove_staged(items);
        return Err(InstallError::new(item, error, rollback_failed));
    }

    let mut warnings = Vec::new();
    for item in items {
        let previous = previous_path(item);
        if !previous.exists() {
            continue;
        }
        let backup = with_suffix(&item.to, ".backup");
        let result = if item.own || backup.exists() {
            std::fs::remove_file(&previous)
        } else {
            retry_if_locked(|| std::fs::rename(&previous, &backup))
        };
        if let Err(e) = result {
            warnings.push(format!("{}: {}", item.to, e));
        }
    }
    Ok(warnings)
}

#[tauri::command]
async fn install_files(
    items: Vec<InstallItem>,
    base: String,
) -> Result<Vec<String>, InstallError> {
    validate_items(&items, std::path::Path::new(&base), &std::env::temp_dir())?;
    stage_files(&items)?;
    commit_files(&items)
}

#[tauri::command]
async fn get_temp_dir() -> Result<String, String> {
    Ok(std::env::temp_dir().to_str().unwrap().to_string())
}
#[tauri::command]
async fn delete_file(path: String, base: String) -> Result<String, String> {
    ensure_in_game(&base, &path)?;
    let path = std::path::Path::new(&path);
    if !path.exists() {
        return Err("soubor neexistuje".into());
    }
    match std::fs::remove_file(path) {
        Ok(_) => Ok("ok".into()),
        Err(e) => Err(e.to_string()),
    }
}

#[derive(serde::Serialize)]
struct FileCheckResult {
    file: String,
    reason: String,
}

#[tauri::command]
async fn check_files(
    files: Vec<String>,
    base_path: String,
    is_zip: bool,
) -> Result<Vec<FileCheckResult>, String> {
    let base_path = std::path::Path::new(&base_path);
    if is_zip {
        #[cfg(windows)]
        {
            const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x02000000; // to open dirs
                                                                // for zip patches, check if dir is writable
            let attempt = OpenOptions::new()
                .write(true)
                .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
                .open(&base_path);
            match attempt {
                Ok(_dir) => {}
                Err(error) => {
                    if let Some(code) = error.raw_os_error() {
                        let reason = match code {
                            32 | 33 => "Already in use",
                            5 => "No rw",
                            _ => "Other",
                        };
                        if reason != "Other" {
                            return Ok(vec![FileCheckResult {
                                file: base_path
                                    .file_name()
                                    .unwrap_or_else(|| std::ffi::OsStr::new("unknown"))
                                    .to_string_lossy()
                                    .to_string(),
                                reason: reason.to_string(),
                            }]);
                        }
                    }
                }
            }
        }
        #[cfg(not(windows))]
        {
            // for zip patches, check if dir is writable
            let is_writable_dir = base_path
                .metadata()
                .map(|m| m.is_dir() && !m.permissions().readonly())
                .unwrap_or(false);

            if !is_writable_dir {
                return Ok(vec![FileCheckResult {
                    file: base_path
                        .file_name()
                        .unwrap_or_else(|| std::ffi::OsStr::new("unknown"))
                        .to_string_lossy()
                        .to_string(),
                    reason: "No rw".into(),
                }]);
            } else {
                return Ok(vec![]);
            }
        }
    }

    let mut results = Vec::new();

    for file_path in files {
        let path = std::path::Path::new(&file_path);

        if !path.exists() {
            continue;
        }
        #[cfg(windows)]
        {
            let attempt = OpenOptions::new()
                .read(true)
                .write(true)
                .share_mode(0x0)
                .open(&path);

            match attempt {
                Ok(_file) => {}
                Err(error) => {
                    if let Some(code) = error.raw_os_error() {
                        let reason = match code {
                            32 | 33 => "Already in use",
                            5 => "No rw",
                            _ => "Other",
                        };
                        if reason != "Other" {
                            // only report targeted reasons
                            let file_name = path
                                .file_name()
                                .unwrap_or_else(|| std::ffi::OsStr::new("unknown"))
                                .to_string_lossy()
                                .to_string();
                            results.push(FileCheckResult {
                                file: file_name,
                                reason: reason.to_string(),
                            });
                        }
                    }
                }
            }
        }
        #[cfg(not(windows))]
        {
            if OpenOptions::new()
                .read(true)
                .write(true)
                .open(&path)
                .is_err()
            {
                let file_name = path
                    .file_name()
                    .unwrap_or_else(|| std::ffi::OsStr::new("unknown"))
                    .to_string_lossy()
                    .to_string();
                results.push(FileCheckResult {
                    file: file_name,
                    reason: "No rw".into(),
                });
            }
        }
    }

    Ok(results)
}

fn is_binary_for_this_os(path: &std::path::Path) -> Result<bool, String> {
    use std::io::Read;

    #[cfg(windows)]
    const MAGIC: &[u8] = b"MZ";
    #[cfg(not(windows))]
    const MAGIC: &[u8] = b"\x7fELF";

    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut header = [0u8; 4];
    let read = file.read(&mut header).map_err(|e| e.to_string())?;
    Ok(header[..read].starts_with(MAGIC))
}

fn with_exe_suffix(exe: &std::path::Path, suffix: &str) -> std::path::PathBuf {
    let mut path = exe.as_os_str().to_owned();
    path.push(suffix);
    std::path::PathBuf::from(path)
}

// Windows won't delete or overwrite a running exe, but it will rename one, so the
// running exe is moved aside to .old and the new one takes its place. The .old file
// is deleted by the new version once this process has exited.
fn replace_exe_and_restart(new_exe: &std::path::Path, exe: &std::path::Path) -> Result<(), String> {
    use std::process::Stdio;

    // the download is in the temp dir, which can be on another drive, so stage the
    // new exe next to the old one first: the swap is then just two renames
    let staged = with_exe_suffix(exe, ".new");
    std::fs::copy(new_exe, &staged)
        .map_err(|e| format!("Nepodařilo se zapsat novou verzi: {}", e))?;

    #[cfg(not(windows))]
    {
        use std::os::unix::fs::PermissionsExt;

        if let Err(e) = std::fs::set_permissions(&staged, std::fs::Permissions::from_mode(0o755)) {
            let _ = std::fs::remove_file(&staged);
            return Err(format!("Nepodařilo se nahradit aplikaci: {}", e));
        }
    }

    #[cfg(windows)]
    let old = with_exe_suffix(exe, ".old");
    #[cfg(windows)]
    {
        let _ = std::fs::remove_file(&old);
        if let Err(e) = retry_if_locked(|| std::fs::rename(exe, &old)) {
            let _ = std::fs::remove_file(&staged);
            return Err(format!("Nepodařilo se nahradit aplikaci: {}", e));
        }
    }

    if let Err(e) = retry_if_locked(|| std::fs::rename(&staged, exe)) {
        #[cfg(windows)]
        let _ = std::fs::rename(&old, exe);
        let _ = std::fs::remove_file(&staged);
        return Err(format!("Nepodařilo se nahradit aplikaci: {}", e));
    }
    let _ = std::fs::remove_file(new_exe);

    std::process::Command::new(exe)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| {
            format!(
                "Aplikace byla aktualizována, spusťte ji prosím znovu: {}",
                e
            )
        })?;
    Ok(())
}

// Removes the exe left behind by an update, waiting for the old process to exit.
#[cfg(windows)]
fn remove_old_exe() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let old = with_exe_suffix(&exe, ".old");
    if !old.exists() {
        return;
    }
    thread::spawn(move || {
        for _ in 0..20 {
            if std::fs::remove_file(&old).is_ok() || !old.exists() {
                return;
            }
            thread::sleep(Duration::from_millis(500));
        }
    });
}

#[tauri::command]
async fn update_the_app(url: String, window: tauri::Window) -> Result<String, String> {
    let current_exe_path = std::env::current_exe().map_err(|e| e.to_string())?;
    let current_exe_name = current_exe_path
        .file_name()
        .ok_or("Failed to get file name")?
        .to_string_lossy()
        .into_owned();

    match download(url, current_exe_name.clone(), window.clone()).await {
        Ok(_) => println!("Download ok"),
        Err(e) => {
            eprintln!("Download error: {}", e);
            return Err(e);
        }
    }

    let temp_file_path = std::env::temp_dir().join(&current_exe_name);

    if !is_binary_for_this_os(&temp_file_path)? {
        let _ = std::fs::remove_file(&temp_file_path);
        return Err("Stažený soubor není určen pro tento systém.".into());
    }

    replace_exe_and_restart(&temp_file_path, &current_exe_path)?;
    std::process::exit(0);
}

#[tauri::command]
fn check_xdelta() -> bool {
    #[cfg(windows)]
    {
        return true; // is bundled
    }
    #[cfg(not(windows))]
    {
        let check = std::process::Command::new("which").arg("xdelta3").output();
        match check {
            Ok(output) => output.status.success(),
            Err(_) => false,
        }
    }
}

fn main() {
    #[cfg(windows)]
    remove_old_exe();

    tauri::Builder::default()
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_oauth::init())
        .invoke_handler(tauri::generate_handler![
            steam_is_installed,
            get_steam_vdf,
            file_exists,
            download,
            cancel_download,
            unzip_file,
            patch_file,
            get_md5,
            get_last_modified,
            backup_renew,
            create_sha256_hash_from_timestamp_with_salt,
            delete_temps,
            install_files,
            get_temp_dir,
            delete_file,
            check_files,
            update_the_app,
            check_xdelta,
            auth::token_get,
            auth::token_set,
            auth::token_delete
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests;
