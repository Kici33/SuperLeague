use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use tauri::State;

use crate::db;
use crate::lcu::{lcu_get, lcu_put, lcu_raw, LcuSession};
use crate::state::AppState;

// ── Connection ───────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct ClientState {
    connected: bool,
    summoner: Option<Value>,
}

#[tauri::command]
pub async fn get_client_state() -> ClientState {
    let summoner = get_current_summoner()
        .await
        .ok()
        .filter(|value| value["puuid"].as_str().is_some_and(|id| !id.is_empty()));
    ClientState {
        connected: summoner.is_some(),
        summoner,
    }
}

#[tauri::command]
pub async fn get_connection_status(state: State<'_, AppState>) -> Result<Value, String> {
    let ClientState {
        connected,
        summoner,
    } = get_client_state().await;
    *state.lcu_connected.lock().unwrap() = connected;
    if let Some(summoner) = summoner {
        let name = summoner
            .get("displayName")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        Ok(serde_json::json!({ "connected": true, "summonerName": name, "region": "" }))
    } else {
        Ok(serde_json::json!({ "connected": false }))
    }
}

#[tauri::command]
pub async fn refresh_connection(state: State<'_, AppState>) -> Result<Value, String> {
    get_connection_status(state).await
}

// ── Summoner ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_current_summoner() -> Result<Value, String> {
    lcu_get("/lol-summoner/v1/current-summoner").await
}

// ── Challenges ───────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_challenges() -> Result<Value, String> {
    lcu_get("/lol-challenges/v1/challenges/local-player/").await
}

#[tauri::command]
pub async fn get_challenges_summary() -> Result<Value, String> {
    lcu_get("/lol-challenges/v1/summary-player-data/local-player").await
}

// ── Mastery ──────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_champion_masteries() -> Result<Value, String> {
    lcu_get("/lol-champion-mastery/v1/local-player/champion-mastery").await
}

#[tauri::command]
pub async fn get_champion_mastery(champion_id: i64) -> Result<Value, String> {
    lcu_get(&format!(
        "/lol-champion-mastery/v1/local-player/champion-mastery/by-champion-id/{}",
        champion_id
    ))
    .await
}

// ── Lobby ────────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_lobby_members() -> Result<Value, String> {
    lcu_get("/lol-lobby/v2/lobby/members").await
}

// ── Eternals ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_eternals() -> Result<Value, String> {
    lcu_get("/lol-statstones/v2/player-summary-self").await
}

// ── Skins ────────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_owned_skins() -> Result<Value, String> {
    let lcu = LcuSession::discover().ok_or("League client not detected")?;
    let summoner = lcu.get("/lol-summoner/v1/current-summoner").await?;
    let summoner_id = summoner["summonerId"]
        .as_u64()
        .or_else(|| summoner["summonerId"].as_str()?.parse().ok())
        .ok_or("The League client has no signed-in summoner")?;
    lcu.get(&format!(
        "/lol-champions/v1/inventories/{summoner_id}/skins-minimal"
    ))
    .await
}

// ── Match History (DB) ───────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_match_history(state: State<'_, AppState>, count: i64) -> Result<Value, String> {
    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare(
            "SELECT id, account_id, match_id, champion_id, mastery_gained, result, timestamp, game_data
             FROM match_history
             WHERE account_id = (SELECT id FROM accounts WHERE is_active = 1 ORDER BY id DESC LIMIT 1)
             ORDER BY timestamp DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;

    let rows: Vec<Value> = stmt
        .query_map([count.clamp(0, 1000)], |row| {
            Ok(serde_json::json!({
                "id":            row.get::<_, i64>(0)?,
                "accountId":     row.get::<_, i64>(1)?,
                "matchId":       row.get::<_, String>(2)?,
                "championId":    row.get::<_, i64>(3)?,
                "masteryGained": row.get::<_, i64>(4)?,
                "result":        row.get::<_, String>(5)?,
                "timestamp":     row.get::<_, i64>(6)?,
                "gameData":      row.get::<_, Option<String>>(7)?.unwrap_or_default(),
            }))
        })
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

    Ok(Value::Array(rows))
}

#[tauri::command]
pub async fn get_champion_match_history(
    state: State<'_, AppState>,
    champion_id: i64,
) -> Result<Value, String> {
    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare(
            "SELECT id, account_id, match_id, champion_id, mastery_gained, result, timestamp
             FROM match_history WHERE champion_id = ?1
             AND account_id = (SELECT id FROM accounts WHERE is_active = 1 ORDER BY id DESC LIMIT 1)
             ORDER BY timestamp DESC LIMIT 50",
        )
        .map_err(|e| e.to_string())?;

    let rows: Vec<Value> = stmt
        .query_map([champion_id], |row| {
            Ok(serde_json::json!({
                "id":            row.get::<_, i64>(0)?,
                "championId":    row.get::<_, i64>(3)?,
                "masteryGained": row.get::<_, i64>(4)?,
                "result":        row.get::<_, String>(5)?,
                "timestamp":     row.get::<_, i64>(6)?,
            }))
        })
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

    Ok(Value::Array(rows))
}

// ── Mastery Snapshots (DB) ───────────────────────────────────────────────────

#[tauri::command]
pub async fn get_mastery_snapshots(
    state: State<'_, AppState>,
    champion_id: Option<i64>,
) -> Result<Value, String> {
    let cid = match champion_id {
        Some(c) => c,
        None => return Ok(Value::Array(vec![])),
    };

    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare(
            "SELECT id, account_id, champion_id, mastery_level, mastery_points, snapshot_date
             FROM mastery_snapshots WHERE champion_id = ?1
             AND account_id = (SELECT id FROM accounts WHERE is_active = 1 ORDER BY id DESC LIMIT 1)
             ORDER BY snapshot_date DESC LIMIT 100",
        )
        .map_err(|e| e.to_string())?;

    let rows: Vec<Value> = stmt
        .query_map([cid], |row| {
            Ok(serde_json::json!({
                "id":            row.get::<_, i64>(0)?,
                "championId":    row.get::<_, i64>(2)?,
                "masteryLevel":  row.get::<_, i64>(3)?,
                "masteryPoints": row.get::<_, i64>(4)?,
                "snapshotDate":  row.get::<_, String>(5)?,
            }))
        })
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

    Ok(Value::Array(rows))
}

#[tauri::command]
pub async fn get_daily_mastery(state: State<'_, AppState>, days: i64) -> Result<Value, String> {
    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare(
            "SELECT id, account_id, date, total_gained, details
             FROM daily_mastery
             WHERE account_id = (SELECT id FROM accounts WHERE is_active = 1 ORDER BY id DESC LIMIT 1)
             ORDER BY date DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;

    let rows: Vec<Value> = stmt
        .query_map([days.clamp(0, 365)], |row| {
            Ok(serde_json::json!({
                "id":          row.get::<_, i64>(0)?,
                "accountId":   row.get::<_, i64>(1)?,
                "date":        row.get::<_, String>(2)?,
                "totalGained": row.get::<_, i64>(3)?,
                "details":     row.get::<_, Option<String>>(4)?.unwrap_or_default(),
            }))
        })
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

    Ok(Value::Array(rows))
}

// ── Profile ───────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn set_profile_icon(icon_id: i64) -> Result<bool, String> {
    let body = serde_json::json!({ "profileIconId": icon_id });
    lcu_put("/lol-summoner/v1/current-summoner/icon", &body).await
}

#[tauri::command]
pub async fn set_status(message: String) -> Result<bool, String> {
    let body = serde_json::json!({ "statusMessage": message });
    lcu_put("/lol-chat/v1/me", &body).await
}

#[tauri::command]
pub async fn set_ranked_display(queue: String) -> Result<bool, String> {
    let body = serde_json::json!({ "queueType": queue });
    lcu_put(
        "/lol-ranked/v1/ranked-stats/local-player/preferred-queue",
        &body,
    )
    .await
}

// ── Debug ─────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
pub struct LcuRequest {
    method: String,
    endpoint: String,
    body: Option<Value>,
    #[serde(default)]
    diagnostic: bool,
}

#[tauri::command]
pub async fn lcu_request(request: LcuRequest) -> Value {
    match lcu_raw(
        &request.method,
        &request.endpoint,
        request.body.as_ref(),
        request.diagnostic,
    )
    .await
    {
        Ok((status, v)) => serde_json::json!({
            "status": status,
            "body": serde_json::to_string_pretty(&v).unwrap_or_default(),
            "headers": {}
        }),
        Err((status, message)) => serde_json::json!({
            "status": status,
            "body": message,
            "headers": {}
        }),
    }
}

// ── Accounts ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_accounts(state: State<'_, AppState>) -> Result<Value, String> {
    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare("SELECT id, puuid, summoner_name, region, is_active FROM accounts")
        .map_err(|e| e.to_string())?;

    let rows: Vec<Value> = stmt
        .query_map([], |row| {
            Ok(serde_json::json!({
                "id":           row.get::<_, i64>(0)?,
                "puuid":        row.get::<_, String>(1)?,
                "summonerName": row.get::<_, String>(2)?,
                "region":       row.get::<_, String>(3)?,
                "isActive":     row.get::<_, bool>(4)?,
            }))
        })
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

    Ok(Value::Array(rows))
}

#[tauri::command]
pub async fn switch_account(state: State<'_, AppState>, account_id: i64) -> Result<bool, String> {
    let conn = state.db.lock().unwrap();
    db::switch_account(&conn, account_id).map_err(|e| e.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountRegistration {
    puuid: String,
    summoner_name: String,
    region: String,
    #[serde(default)]
    is_active: bool,
}

#[tauri::command]
pub async fn add_account(
    state: State<'_, AppState>,
    account: AccountRegistration,
) -> Result<bool, String> {
    if account.puuid.trim().is_empty() {
        return Err("An account identifier is required".into());
    }
    let mut conn = state.db.lock().unwrap();
    db::upsert_account(
        &mut conn,
        account.puuid.trim(),
        &account.summoner_name,
        &account.region,
        account.is_active,
    )
    .map_err(|e| e.to_string())?;
    Ok(true)
}

// ── Discord Webhook ───────────────────────────────────────────────────────────

#[tauri::command]
pub async fn send_discord_webhook(webhook_url: String, content: String) -> Result<bool, String> {
    let url = discord_webhook_url(&webhook_url)
        .ok_or_else(|| "Enter a valid Discord webhook URL".to_string())?;
    let body = serde_json::json!({ "content": content, "allowed_mentions": { "parse": [] } });
    let res = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| "Could not initialize the Discord connection")?
        .post(url)
        .json(&body)
        .send()
        .await
        .map_err(|_| "Could not reach Discord")?;
    Ok(res.status().is_success())
}

fn discord_webhook_url(value: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(value.trim()).ok()?;
    if url.scheme() != "https"
        || !matches!(
            url.host_str(),
            Some("discord.com" | "canary.discord.com" | "ptb.discord.com")
        )
        || url.port_or_known_default() != Some(443)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let segments: Vec<_> = url.path_segments()?.collect();
    let (id, token) = match segments.as_slice() {
        ["api", "webhooks", id, token] => (id, token),
        ["api", version, "webhooks", id, token]
            if version.strip_prefix('v').is_some_and(|number| {
                !number.is_empty() && number.bytes().all(|c| c.is_ascii_digit())
            }) =>
        {
            (id, token)
        }
        _ => return None,
    };
    (!id.is_empty()
        && id.len() <= 20
        && id.bytes().all(|c| c.is_ascii_digit())
        && !token.is_empty()
        && token
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_'))
    .then_some(url)
}

// ── Ranked Stats (LP Tracker) ────────────────────────────────────────────────

#[tauri::command]
pub async fn get_ranked_stats() -> Result<Value, String> {
    lcu_get("/lol-ranked/v1/current-ranked-stats").await
}

#[tauri::command]
pub async fn get_recent_matches() -> Result<Value, String> {
    lcu_get("/lol-match-history/v1/products/lol/current-summoner/matches").await
}

// ── Champions & Builds ───────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_all_champions() -> Result<Value, String> {
    lcu_get("/lol-champions/v1/owned-champions-minimal").await
}

// ── Summoner Lookup (for Team Builder) ───────────────────────────────────────

#[tauri::command]
pub async fn get_summoner_by_name(name: String) -> Result<Value, String> {
    lcu_get(&format!(
        "/lol-summoner/v1/summoners?name={}",
        urlencoding::encode(&name)
    ))
    .await
}

#[tauri::command]
pub async fn get_summoner_challenges(puuid: String) -> Result<Value, String> {
    lcu_get(&format!("/lol-challenges/v1/summary-player-data/{}", puuid)).await
}

#[cfg(test)]
mod tests {
    use super::discord_webhook_url;

    #[test]
    fn discord_webhooks_require_https_and_the_exact_api_path() {
        assert!(
            discord_webhook_url("https://discord.com/api/webhooks/123/example_token").is_some()
        );
        assert!(discord_webhook_url(
            "https://discord.com/api/v10/webhooks/123/example-token?thread_id=1"
        )
        .is_some());
        for value in [
            "http://discord.com/api/webhooks/123/example_token",
            "https://discord.com.example.test/api/webhooks/123/example_token",
            "https://discord.com:444/api/webhooks/123/example_token",
            "https://account@discord.com/api/webhooks/123/example_token",
            "https://discord.com/api/webhooks/123/example_token/messages/123",
        ] {
            assert!(discord_webhook_url(value).is_none());
        }
    }
}
