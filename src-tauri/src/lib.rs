mod commands;
mod db;
mod lcu;
mod state;
mod tracking;
mod updates;

use rusqlite::Connection;
use state::AppState;
use std::sync::Mutex;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::PendingUpdate::default())
        .setup(|app| {
            let legacy_path = std::env::var_os("APPDATA")
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|| ".".into())
                .join("SuperLeague")
                .join("superleague.db");
            let storage_path = if cfg!(target_os = "windows")
                && std::env::var_os("APPDATA").is_some()
                || legacy_path.is_file()
            {
                legacy_path
            } else {
                app.path().app_data_dir()?.join("superleague.db")
            };
            #[cfg(debug_assertions)]
            let storage_path = std::env::var_os("SUPERLEAGUE_DEV_DATA_DIR")
                .map(std::path::PathBuf::from)
                .map(|dir| dir.join("superleague.db"))
                .unwrap_or(storage_path);
            if let Some(parent) = storage_path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let conn = Connection::open(storage_path)?;
            db::init_db(&conn)?;
            tracking::init(&conn)?;
            app.manage(AppState {
                db: Mutex::new(conn),
                lcu_connected: Mutex::new(false),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            updates::check_app_update,
            updates::install_app_update,
            tracking::list_tracked_accounts,
            tracking::get_tracking_snapshot,
            tracking::sync_tracking_snapshot,
            // Connection
            commands::get_client_state,
            commands::get_connection_status,
            commands::refresh_connection,
            // Summoner
            commands::get_current_summoner,
            // Challenges
            commands::get_challenges,
            commands::get_challenges_summary,
            // Mastery
            commands::get_champion_masteries,
            commands::get_champion_mastery,
            // Lobby
            commands::get_lobby_members,
            // Eternals
            commands::get_eternals,
            // Skins
            commands::get_owned_skins,
            // Match History (DB)
            commands::get_match_history,
            commands::get_champion_match_history,
            // Mastery Snapshots (DB)
            commands::get_mastery_snapshots,
            commands::get_daily_mastery,
            // Profile
            commands::set_profile_icon,
            commands::set_status,
            commands::set_ranked_display,
            // Debug
            commands::lcu_request,
            // Accounts
            commands::get_accounts,
            commands::switch_account,
            commands::add_account,
            // Discord
            commands::send_discord_webhook,
            // Ranked / LP
            commands::get_ranked_stats,
            commands::get_recent_matches,
            // Champions & Builds
            commands::get_all_champions,
            // Summoner Lookup
            commands::get_summoner_by_name,
            commands::get_summoner_challenges,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
