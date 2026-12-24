// steam, epic games and gog

use serde_json::Value;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(serde::Serialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Store {
    Steam,
    Epic,
    Gog,
}

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct StoreGame {
    store: Store,
    steam_id: Option<String>,
    name: Option<String>,
    path: String,
}

fn read_text(path: &Path) -> String {
    std::fs::read(path)
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .unwrap_or_default()
}

fn text(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)?
        .as_str()
        .filter(|text| !text.is_empty())
        .map(String::from)
}

fn vdf_values(vdf: &str, key: &str) -> Vec<String> {
    vdf.lines()
        .filter_map(|line| {
            let (name, value) = line.trim().strip_prefix('"')?.split_once('"')?;
            let value = value.trim().strip_prefix('"')?.strip_suffix('"')?;

            name.eq_ignore_ascii_case(key)
                .then(|| value.replace("\\\\", "\\"))
        })
        .filter(|value| !value.is_empty())
        .collect()
}

fn steam_library_games(library: &Path) -> Vec<StoreGame> {
    let steamapps = library.join("steamapps");
    let Ok(entries) = std::fs::read_dir(&steamapps) else {
        return Vec::new();
    };

    entries
        .flatten()
        .filter_map(|entry| {
            let file = entry.file_name();
            let id = file
                .to_str()?
                .strip_prefix("appmanifest_")?
                .strip_suffix(".acf")?
                .to_string();
            let manifest = read_text(&entry.path());
            let folder = vdf_values(&manifest, "installdir").into_iter().next()?;

            Some(StoreGame {
                store: Store::Steam,
                steam_id: Some(id),
                name: vdf_values(&manifest, "name").into_iter().next(),
                path: steamapps
                    .join("common")
                    .join(folder)
                    .to_string_lossy()
                    .into_owned(),
            })
        })
        .collect()
}

fn steam_games(roots: Vec<PathBuf>) -> Vec<StoreGame> {
    let mut libraries = roots.clone();

    for root in &roots {
        for list in ["steamapps", "config"] {
            let vdf = read_text(&root.join(list).join("libraryfolders.vdf"));
            libraries.extend(vdf_values(&vdf, "path").into_iter().map(PathBuf::from));
        }
    }

    // the same library comes from both lists and through symlinks
    let mut seen = HashSet::new();

    libraries
        .iter()
        .filter(|library| {
            std::fs::canonicalize(library).is_ok_and(|real| seen.insert(real))
        })
        .flat_map(|library| steam_library_games(library))
        .collect()
}

#[cfg(any(windows, test))]
pub fn parse_epic_manifest(json: &str) -> Option<StoreGame> {
    let manifest: Value = serde_json::from_str(json).ok()?;

    if manifest.get("bIsIncompleteInstall").and_then(Value::as_bool) == Some(true) {
        return None;
    }

    Some(StoreGame {
        store: Store::Epic,
        steam_id: None,
        name: text(&manifest, "DisplayName"),
        path: text(&manifest, "InstallLocation")?,
    })
}

pub fn parse_epic_log(log: &str) -> Vec<StoreGame> {
    let mut latest: Vec<(String, Value)> = Vec::new();

    for record in log
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
    {
        let Some(id) = text(&record, "installationId") else {
            continue;
        };

        latest.retain(|(known, _)| *known != id);
        latest.push((id, record));
    }

    latest
        .iter()
        .filter_map(|(_, record)| {
            // only a pending version: the first download hasn't finished
            text(record, "version")?;

            Some(StoreGame {
                store: Store::Epic,
                steam_id: None,
                name: None,
                path: text(record, "dir")?,
            })
        })
        .collect()
}

#[cfg(any(not(windows), test))]
pub fn parse_legendary(json: &str) -> Vec<StoreGame> {
    let Ok(Value::Object(games)) = serde_json::from_str(json) else {
        return Vec::new();
    };

    games
        .values()
        .filter_map(|game| {
            Some(StoreGame {
                store: Store::Epic,
                steam_id: None,
                name: text(game, "title"),
                path: text(game, "install_path")?,
            })
        })
        .collect()
}

// heroic's gog list has no game names
#[cfg(any(not(windows), test))]
pub fn parse_heroic_gog(json: &str) -> Vec<StoreGame> {
    let Ok(data) = serde_json::from_str::<Value>(json) else {
        return Vec::new();
    };

    data.get("installed")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|game| {
            Some(StoreGame {
                store: Store::Gog,
                steam_id: None,
                name: None,
                path: text(game, "install_path")?,
            })
        })
        .collect()
}

#[cfg(windows)]
fn epic_games() -> Vec<StoreGame> {
    let program_data = std::env::var("PROGRAMDATA").unwrap_or_else(|_| "C:\\ProgramData".into());
    let manifests =
        Path::new(&program_data).join("Epic\\EpicGamesLauncher\\Data\\Manifests");
    let Ok(entries) = std::fs::read_dir(manifests) else {
        return Vec::new();
    };

    entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "item"))
        .filter_map(|path| std::fs::read_to_string(path).ok())
        .filter_map(|json| parse_epic_manifest(&json))
        .collect()
}

#[cfg(windows)]
fn gog_games() -> Vec<StoreGame> {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    // 64-bit Windows, then 32-bit Windows
    let Some(games) = ["SOFTWARE\\Wow6432Node\\GOG.com\\Games", "SOFTWARE\\GOG.com\\Games"]
        .into_iter()
        .find_map(|path| RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(path).ok())
    else {
        return Vec::new();
    };

    games
        .enum_keys()
        .flatten()
        .filter_map(|id| games.open_subkey(id).ok())
        .filter_map(|game| {
            Some(StoreGame {
                store: Store::Gog,
                steam_id: None,
                name: game.get_value::<String, _>("gameName").ok(),
                path: game
                    .get_value::<String, _>("path")
                    .ok()
                    .filter(|path| !path.is_empty())?,
            })
        })
        .collect()
}

#[tauri::command]
pub async fn get_store_games() -> Vec<StoreGame> {
    #[cfg(windows)]
    {
        let mut games = steam_games(
            crate::steam_install_path()
                .into_iter()
                .map(PathBuf::from)
                .collect(),
        );
        games.extend(epic_games());

        for variable in ["LOCALAPPDATA", "APPDATA"] {
            if let Ok(data) = std::env::var(variable) {
                let log = Path::new(&data)
                    .join("com.epicgames.eglv2")
                    .join("installations.jsonl");
                games.extend(parse_epic_log(&read_text(&log)));
            }
        }

        games.extend(gog_games());
        games
    }
    #[cfg(not(windows))]
    {
        let Ok(home) = std::env::var("HOME") else {
            return Vec::new();
        };
        let home = Path::new(&home);
        let read = |path: &str| read_text(&home.join(path));
        // package, older installs, Flatpak, Snap
        let mut games = steam_games(
            [
                ".local/share/Steam",
                ".steam/steam",
                ".var/app/com.valvesoftware.Steam/.local/share/Steam",
                "snap/steam/common/.local/share/Steam",
            ]
            .iter()
            .map(|root| home.join(root))
            .collect(),
        );
        games.extend(parse_epic_log(&read(
            ".local/share/com.epicgames.eglv2/installations.jsonl",
        )));
        games.extend(parse_legendary(&read(".config/legendary/installed.json")));

        // heroic: package, then Flatpak
        for heroic in [
            ".config/heroic",
            ".var/app/com.heroicgameslauncher.hgl/config/heroic",
        ] {
            games.extend(parse_legendary(&read(&format!(
                "{heroic}/legendaryConfig/legendary/installed.json"
            ))));
            games.extend(parse_heroic_gog(&read(&format!(
                "{heroic}/gog_store/installed.json"
            ))));
        }

        games
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(store: Store, name: Option<&str>, path: &str) -> StoreGame {
        StoreGame {
            store,
            steam_id: None,
            name: name.map(String::from),
            path: path.into(),
        }
    }

    #[test]
    fn epic_manifest_gives_name_and_path() {
        assert_eq!(
            parse_epic_manifest(
                r#"{"DisplayName":"Some Game","InstallLocation":"D:\\Epic\\SomeGame","bIsIncompleteInstall":false}"#
            ),
            Some(game(Store::Epic, Some("Some Game"), "D:\\Epic\\SomeGame"))
        );
    }

    #[test]
    fn unfinished_or_broken_epic_manifest_is_skipped() {
        for json in [
            r#"{"InstallLocation":"D:\\Game","bIsIncompleteInstall":true}"#,
            r#"{"DisplayName":"No path"}"#,
            "not json",
        ] {
            assert_eq!(parse_epic_manifest(json), None);
        }
    }

    #[test]
    fn last_record_of_epic_log_counts() {
        let log = r#"{"version":1,"entries":0}
{"installationId":"A","complete":false,"dir":"/games/Done","pendingVersion":"1"}
{"installationId":"B","complete":false,"dir":"/games/Downloading","pendingVersion":"1"}
{"installationId":"C","complete":true,"dir":"/games/Removed","version":"1"}
{"installationId":"A","complete":true,"dir":"/games/Done","version":"1"}
{"installationId":"C"}
{"installationId":"#;

        assert_eq!(parse_epic_log(log), [game(Store::Epic, None, "/games/Done")]);
    }

    #[test]
    fn linux_launchers_are_parsed() {
        assert_eq!(
            parse_legendary(r#"{"abc":{"title":"Some Game","install_path":"/games/SomeGame"}}"#),
            [game(Store::Epic, Some("Some Game"), "/games/SomeGame")]
        );
        assert_eq!(
            parse_heroic_gog(
                r#"{"installed":[{"appName":"1","install_path":"/games/Other"},{"appName":"2"}]}"#
            ),
            [game(Store::Gog, None, "/games/Other")]
        );
        assert!(parse_legendary("").is_empty());
        assert!(parse_heroic_gog("").is_empty());
    }

    #[test]
    fn steam_game_is_found_without_the_library_list() {
        let root = std::env::temp_dir().join(format!("spyker-steam-{}", std::process::id()));
        let library = root.join("library");
        std::fs::create_dir_all(root.join("steamapps")).unwrap();
        std::fs::create_dir_all(library.join("steamapps")).unwrap();
        // "apps" doesn't know the game yet
        std::fs::write(
            root.join("steamapps/libraryfolders.vdf"),
            format!(
                "\"libraryfolders\"\n{{\n\t\"1\"\n\t{{\n\t\t\"path\"\t\t\"{}\"\n\t\t\"apps\"\n\t\t{{\n\t\t}}\n\t}}\n}}",
                library.to_str().unwrap().replace('\\', "\\\\")
            ),
        )
        .unwrap();
        std::fs::write(
            library.join("steamapps/appmanifest_42.acf"),
            "\"AppState\"\n{\n\t\"name\"\t\t\"Some Game\"\n\t\"installdir\"\t\t\"SomeGame\"\n}",
        )
        .unwrap();

        let games = steam_games(vec![root.clone(), root.clone()]);
        std::fs::remove_dir_all(&root).unwrap();

        assert_eq!(
            games,
            [StoreGame {
                store: Store::Steam,
                steam_id: Some("42".into()),
                name: Some("Some Game".into()),
                path: library
                    .join("steamapps")
                    .join("common")
                    .join("SomeGame")
                    .to_string_lossy()
                    .into_owned(),
            }]
        );
    }

    #[test]
    fn vdf_paths_are_unescaped() {
        assert_eq!(
            vdf_values(r#"  "path"   "D:\\Steam Library""#, "path"),
            ["D:\\Steam Library"]
        );
    }
}
