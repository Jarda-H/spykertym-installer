const KEYRING_SERVICE: &str = "spykertym-installer";

fn keyring_entry(key: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, key)
}

#[tauri::command]
pub async fn token_get(key: String) -> Option<String> {
    tokio::task::spawn_blocking(move || keyring_entry(&key)?.get_password())
        .await
        .ok()?
        .ok()
}

#[tauri::command]
pub async fn token_set(key: String, token: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || keyring_entry(&key)?.set_password(&token))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn token_delete(key: String) {
    let _ = tokio::task::spawn_blocking(move || keyring_entry(&key)?.delete_credential()).await;
}
