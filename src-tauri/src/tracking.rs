use crate::{lcu::LcuSession, state::AppState};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::Serialize;
use serde_json::{Map, Value};
use std::{
    cmp::Reverse,
    collections::{BTreeMap, HashSet},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::State;
use tokio::sync::Mutex;

const SUMMONER: &str = "/lol-summoner/v1/current-summoner";
const MIN_SYNC_INTERVAL_MS: i64 = 90_000;
const MAX_SECTION_BYTES: usize = 2 * 1024 * 1024;
const MAX_TRACKED_MATCHES: usize = 100;
const DAY_MS: i64 = 86_400_000;
const MASTERY_DAYS: i64 = 90;
static SYNC_LOCK: Mutex<()> = Mutex::const_new(());

const ACCOUNT_SELECT: &str = "SELECT accounts.id, accounts.puuid, accounts.summoner_name,
    accounts.region, tracking_snapshots.synced_at, tracking_snapshots.payload
    FROM accounts LEFT JOIN tracking_snapshots
    ON accounts.id = tracking_snapshots.account_id AND tracking_snapshots.section = 'summoner'";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackedAccount {
    id: i64,
    puuid: String,
    riot_id: String,
    region: String,
    last_synced_at: Option<i64>,
    profile_icon_id: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MasteryObservation {
    observed_at: i64,
    points: i64,
    champions: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackingSnapshot {
    account: TrackedAccount,
    summoner: Value,
    ranked: Option<Value>,
    matches: Option<Value>,
    masteries: Option<Value>,
    challenges: Option<Value>,
    challenge_summary: Option<Value>,
    eternals: Option<Value>,
    skins: Option<Value>,
    mastery_trend: Vec<MasteryObservation>,
    synced_at: BTreeMap<String, i64>,
}

pub fn init(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS tracking_snapshots (
            account_id INTEGER NOT NULL REFERENCES accounts(id),
            section TEXT NOT NULL,
            payload TEXT NOT NULL,
            synced_at INTEGER NOT NULL,
            PRIMARY KEY (account_id, section)
        ) WITHOUT ROWID;

        CREATE TABLE IF NOT EXISTS tracking_mastery_daily (
            account_id INTEGER NOT NULL REFERENCES accounts(id),
            utc_day INTEGER NOT NULL,
            observed_at INTEGER NOT NULL,
            points INTEGER NOT NULL,
            champions INTEGER NOT NULL,
            PRIMARY KEY (account_id, utc_day)
        ) WITHOUT ROWID;",
    )
}

fn unix_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|duration| duration.as_millis().try_into().ok())
        .unwrap_or_default()
}

fn owned_text<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key)?.as_str().filter(|value| !value.is_empty())
}

fn verify_identity(summoner: &Value, expected_puuid: &str) -> Result<(), String> {
    if owned_text(summoner, "puuid") == Some(expected_puuid) {
        Ok(())
    } else {
        Err("The signed-in League account changed. Select the live account and try again.".into())
    }
}

fn account_from_row(row: &Row<'_>) -> rusqlite::Result<TrackedAccount> {
    let profile: Option<String> = row.get(5)?;
    let profile_icon_id = profile
        .and_then(|value| serde_json::from_str::<Value>(&value).ok())
        .and_then(|value| value.get("profileIconId")?.as_u64());
    Ok(TrackedAccount {
        id: row.get(0)?,
        puuid: row.get(1)?,
        riot_id: row.get(2)?,
        region: row.get(3)?,
        last_synced_at: row.get(4)?,
        profile_icon_id,
    })
}

fn load_snapshot(conn: &Connection, puuid: &str) -> rusqlite::Result<Option<TrackingSnapshot>> {
    let account = conn
        .query_row(
            &format!("{ACCOUNT_SELECT} WHERE accounts.puuid = ?1"),
            [puuid],
            account_from_row,
        )
        .optional()?;
    let Some(account) = account.filter(|account| account.last_synced_at.is_some()) else {
        return Ok(None);
    };

    let mut data = BTreeMap::new();
    let mut synced_at = BTreeMap::new();
    let mut statement = conn.prepare(
        "SELECT section, payload, synced_at FROM tracking_snapshots WHERE account_id = ?1",
    )?;
    let rows = statement.query_map([account.id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
        ))
    })?;
    for row in rows {
        let (section, json, captured_at) = row?;
        if let Ok(value) = serde_json::from_str::<Value>(&json) {
            synced_at.insert(section.clone(), captured_at);
            data.insert(section, value);
        }
    }
    let Some(summoner) = data.remove("summoner") else {
        return Ok(None);
    };
    if verify_identity(&summoner, puuid).is_err() {
        return Ok(None);
    }

    let mut mastery_statement = conn.prepare(
        "SELECT observed_at, points, champions FROM tracking_mastery_daily
         WHERE account_id = ?1 ORDER BY utc_day",
    )?;
    let mastery_trend = mastery_statement
        .query_map([account.id], |row| {
            Ok(MasteryObservation {
                observed_at: row.get(0)?,
                points: row.get(1)?,
                champions: row.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;

    Ok(Some(TrackingSnapshot {
        account,
        summoner,
        ranked: data.remove("ranked"),
        matches: data.remove("matches"),
        masteries: data.remove("masteries"),
        challenges: data.remove("challenges"),
        challenge_summary: data.remove("challengeSummary"),
        eternals: data.remove("eternals"),
        skins: data.remove("skins"),
        mastery_trend,
        synced_at,
    }))
}

fn take_matches(data: Value) -> Option<Vec<Value>> {
    let platform = owned_text(&data, "platformId").map(str::to_owned);
    let rows = match data {
        Value::Array(rows) => return Some(rows),
        Value::Object(mut object) => object.remove("games")?,
        _ => return None,
    };
    let mut rows = match rows {
        Value::Array(rows) => rows,
        Value::Object(mut object) => match object.remove("games")? {
            Value::Array(rows) => rows,
            _ => return None,
        },
        _ => return None,
    };
    if let Some(platform) = platform {
        for game in rows.iter_mut().filter_map(Value::as_object_mut) {
            game.entry("platformId")
                .or_insert_with(|| Value::String(platform.clone()));
        }
    }
    Some(rows)
}

fn known_id(value: &Value) -> Option<String> {
    if let Some(text) = value.as_str() {
        (!matches!(text, "" | "0" | "-1")).then(|| text.to_owned())
    } else {
        value
            .as_u64()
            .filter(|id| *id != 0)
            .map(|id| id.to_string())
    }
}

fn positive_id(value: &Value) -> Option<u64> {
    value
        .as_u64()
        .or_else(|| value.as_str()?.parse().ok())
        .filter(|id| *id != 0)
}

fn match_key(game: &Value) -> Option<(Option<&str>, u64)> {
    Some((
        owned_text(game, "platformId"),
        positive_id(game.get("gameId")?)?,
    ))
}

fn current_match_envelope(payload: &Value, summoner: &Value) -> bool {
    if let (Some(match_puuid), Some(summoner_puuid)) =
        (owned_text(payload, "puuid"), owned_text(summoner, "puuid"))
    {
        return match_puuid == summoner_puuid;
    }
    let profile_id = summoner.get("accountId").and_then(known_id);
    let matches_id = payload.get("accountId").and_then(known_id);
    profile_id
        .zip(matches_id)
        .is_none_or(|(expected, found)| expected == found)
}

fn game_creation(game: &Value) -> Option<i64> {
    let timestamp = game.get("gameCreation")?;
    timestamp
        .as_i64()
        .or_else(|| timestamp.as_str()?.parse().ok())
}

fn merge_matches(fresh: Value, previous: Option<Value>) -> Option<String> {
    let current = take_matches(fresh)?;
    let old = previous.and_then(take_matches).unwrap_or_default();
    let mut seen = HashSet::new();
    let mut matches: Vec<&Value> = current
        .iter()
        .filter(|game| match_key(game).is_some_and(|key| seen.insert(key)))
        .collect();
    if matches.is_empty() && !current.is_empty() {
        return None;
    }
    matches.extend(
        old.iter()
            .filter(|game| match_key(game).is_some_and(|key| seen.insert(key))),
    );
    matches.sort_by_key(|game| Reverse(game_creation(game)));

    const PREFIX: &str = r#"{"games":{"games":["#;
    let mut json = String::from(PREFIX);
    for game in matches.into_iter().take(MAX_TRACKED_MATCHES) {
        let encoded = game.to_string();
        if json.len() + encoded.len() + 4 > MAX_SECTION_BYTES {
            break;
        }
        if json.len() > PREFIX.len() {
            json.push(',');
        }
        json.push_str(&encoded);
    }
    if json.len() == PREFIX.len() && !current.is_empty() {
        None
    } else {
        json.push_str("]}}");
        Some(json)
    }
}

fn limited_profile(summoner: &Value) -> Value {
    const FIELDS: &[&str] = &[
        "puuid",
        "accountId",
        "summonerId",
        "displayName",
        "gameName",
        "tagLine",
        "profileIconId",
        "summonerLevel",
        "unnamedRegion",
        "region",
        "xpSinceLastLevel",
        "xpUntilNextLevel",
        "percentCompleteForNextLevel",
        "rerollPoints",
    ];
    let mut profile = Map::new();
    for field in FIELDS {
        if let Some(value) = summoner.get(field) {
            profile.insert((*field).into(), value.clone());
        }
    }
    Value::Object(profile)
}

fn compact_skins(source: Value) -> Option<Vec<Value>> {
    const FIELDS: &[&str] = &["id", "skinId", "championId", "name", "skinName", "tilePath"];
    let records = match source {
        Value::Array(values) => values,
        Value::Object(records) => records.into_values().collect(),
        _ => return None,
    };
    let mut skins = Vec::with_capacity(records.len());
    let mut seen = HashSet::new();
    for record in records {
        let Value::Object(mut record) = record else {
            return None;
        };
        let id = record
            .get("id")
            .or_else(|| record.get("skinId"))?
            .as_u64()?;
        if id == 0 || !seen.insert(id) {
            return None;
        }
        if record.get("isBase").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let owned = record
            .get("ownership")
            .and_then(|value| value.get("owned"))
            .or_else(|| record.get("isOwned"))
            .and_then(Value::as_bool);
        record.retain(|field, _| FIELDS.contains(&field.as_str()));
        if let Some(owned) = owned {
            record.insert("isOwned".into(), Value::Bool(owned));
        }
        skins.push(Value::Object(record));
    }
    Some(skins)
}

fn compact_challenges(mut source: Value) -> Value {
    // Keep the token details and progress used by every offline challenge view.
    // The full LCU response can exceed the cache limit, mostly auxiliary data.
    const FIELDS: &[&str] = &[
        "id",
        "challengeId",
        "name",
        "description",
        "descriptionShort",
        "shortDescription",
        "category",
        "challengeCategory",
        "currentLevel",
        "level",
        "nextLevel",
        "currentValue",
        "value",
        "nextThreshold",
        "nextLevelValue",
        "currentThreshold",
        "previousLevelValue",
        "previousValue",
        "isReverseDirection",
        "thresholds",
        "currentLevelAchievedTime",
        "achievedTime",
        "position",
        "percentile",
        "isCapstone",
        "capstone",
        "parentName",
        "parentChallengeName",
        "capstoneGroupId",
        "capstoneGroupName",
        "parentId",
        "idListType",
        "availableIds",
        "completedIds",
        "gameModes",
        "queueIds",
        "tags",
        "source",
    ];
    let retain = |row: &mut Value| {
        if let Some(record) = row.as_object_mut() {
            record.retain(|field, _| FIELDS.contains(&field.as_str()));
        }
    };
    match &mut source {
        Value::Array(rows) => rows.iter_mut().for_each(retain),
        Value::Object(rows) => rows.values_mut().for_each(retain),
        _ => {}
    }
    source
}

fn record_count(source: &Value, mut validate: impl FnMut(&Value) -> bool) -> Option<usize> {
    match source {
        Value::Array(values) if values.iter().all(&mut validate) => Some(values.len()),
        Value::Object(values) if values.values().all(validate) => Some(values.len()),
        _ => None,
    }
}

fn section_count(section: &str, source: &Value) -> Option<usize> {
    match section {
        "ranked" => {
            let queues = source
                .get("queues")
                .and_then(Value::as_array)
                .and_then(|values| {
                    values
                        .iter()
                        .all(|row| owned_text(row, "queueType").is_some())
                        .then_some(values.len())
                });
            let queue_map = source
                .get("queueMap")
                .and_then(Value::as_object)
                .and_then(|values| {
                    values
                        .values()
                        .all(|row| owned_text(row, "tier").is_some())
                        .then_some(values.len())
                });
            queues.into_iter().chain(queue_map).max()
        }
        "challenges" => record_count(source, |row| {
            row.get("id")
                .or_else(|| row.get("challengeId"))
                .and_then(positive_id)
                .is_some()
                && (row.get("currentValue").is_some_and(Value::is_number)
                    || owned_text(row, "currentLevel").is_some())
        }),
        "challengeSummary" => (source
            .get("totalChallengeScore")
            .is_some_and(Value::is_number)
            || owned_text(source, "overallChallengeLevel").is_some()
            || source
                .get("categoryProgress")
                .is_some_and(|value| value.is_object() || value.is_array()))
        .then_some(1),
        "eternals" => record_count(source, |row| {
            row.get("championId").and_then(positive_id).is_some()
                && row
                    .get("sets")
                    .and_then(Value::as_array)
                    .is_some_and(|sets| sets.iter().all(Value::is_object))
        }),
        "matches" | "masteries" | "skins" => Some(1),
        _ => None,
    }
}

struct MasteryMeasurement {
    points: i64,
    champions: HashSet<u64>,
}

fn mastery_measurement(value: &Value) -> Option<MasteryMeasurement> {
    let mut measurement = MasteryMeasurement {
        points: 0,
        champions: HashSet::new(),
    };
    let mut observe = |champion: &Value| {
        let id = champion.get("championId")?.as_u64().filter(|id| *id > 0)?;
        let points = champion
            .get("championPoints")?
            .as_i64()
            .filter(|points| *points >= 0)?;
        if !measurement.champions.insert(id) {
            return None;
        }
        measurement.points = measurement.points.checked_add(points)?;
        Some(())
    };
    match value {
        Value::Array(champions) => champions.iter().try_for_each(&mut observe)?,
        Value::Object(champions) => champions.values().try_for_each(&mut observe)?,
        _ => return None,
    }
    // Both SQLite and the JavaScript view need to preserve the exact integer.
    (measurement.points <= (1 << 53) - 1).then_some(measurement)
}

fn save_mastery_observation(
    conn: &Connection,
    account_id: i64,
    captured_at: i64,
    measurement: &MasteryMeasurement,
) -> rusqlite::Result<()> {
    if captured_at <= 0 || measurement.champions.is_empty() {
        return Ok(());
    }
    let utc_day = captured_at.div_euclid(DAY_MS);
    let champions = i64::try_from(measurement.champions.len())
        .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?;
    conn.execute(
        "INSERT INTO tracking_mastery_daily (account_id, utc_day, observed_at, points, champions)
         VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(account_id, utc_day) DO UPDATE SET
           observed_at = excluded.observed_at, points = excluded.points, champions = excluded.champions
         WHERE excluded.observed_at >= tracking_mastery_daily.observed_at",
        params![account_id, utc_day, captured_at, measurement.points, champions],
    )?;
    conn.execute(
        "DELETE FROM tracking_mastery_daily
         WHERE account_id = ?1 AND utc_day < (
           SELECT MAX(utc_day) - ?2 + 1 FROM tracking_mastery_daily WHERE account_id = ?1
         )",
        params![account_id, MASTERY_DAYS],
    )?;
    Ok(())
}

fn save_snapshot(
    conn: &mut Connection,
    puuid: &str,
    summoner: &Value,
    sections: impl IntoIterator<Item = (&'static str, Option<Value>)>,
    captured_at: i64,
) -> rusqlite::Result<()> {
    let txn = conn.transaction()?;
    let game_name = owned_text(summoner, "gameName");
    let name = match (game_name, owned_text(summoner, "tagLine")) {
        (Some(name), Some(tag)) => format!("{name}#{tag}"),
        _ => game_name
            .or_else(|| owned_text(summoner, "displayName"))
            .unwrap_or_default()
            .to_owned(),
    };
    let region = owned_text(summoner, "region")
        .or_else(|| owned_text(summoner, "unnamedRegion"))
        .unwrap_or_default();
    txn.execute(
        "INSERT INTO accounts (puuid, summoner_name, region) VALUES (?1, ?2, ?3)
         ON CONFLICT(puuid) DO UPDATE SET
           summoner_name = COALESCE(NULLIF(excluded.summoner_name, ''), summoner_name),
           region = COALESCE(NULLIF(excluded.region, ''), region)",
        params![puuid, name, region],
    )?;
    let account_id: i64 =
        txn.query_row("SELECT id FROM accounts WHERE puuid = ?1", [puuid], |row| {
            row.get(0)
        })?;
    let mut upsert = txn.prepare_cached(
        "INSERT INTO tracking_snapshots (account_id, section, payload, synced_at)
         VALUES (?1, ?2, ?3, ?4) ON CONFLICT(account_id, section) DO UPDATE SET
           payload = excluded.payload, synced_at = excluded.synced_at",
    )?;
    upsert.execute(params![
        account_id,
        "summoner",
        limited_profile(summoner).to_string(),
        captured_at
    ])?;
    for (section, source) in sections {
        let Some(source) = source.filter(|value| value.is_object() || value.is_array()) else {
            continue;
        };
        let Some(count) = section_count(section, &source) else {
            continue;
        };
        let previous = if count == 0 || matches!(section, "matches" | "masteries" | "skins") {
            let json: Option<String> = txn
                .query_row(
                    "SELECT payload FROM tracking_snapshots WHERE account_id = ?1 AND section = ?2",
                    params![account_id, section],
                    |row| row.get(0),
                )
                .optional()?;
            json.and_then(|payload| serde_json::from_str::<Value>(&payload).ok())
        } else {
            None
        };
        if count == 0
            && previous
                .as_ref()
                .and_then(|known| section_count(section, known))
                .is_some_and(|count| count > 0)
        {
            continue;
        }
        let mastery = if section == "masteries" {
            let Some(fresh) = mastery_measurement(&source) else {
                continue;
            };
            if previous
                .as_ref()
                .and_then(mastery_measurement)
                .is_some_and(|known| {
                    !known.champions.is_subset(&fresh.champions)
                        || (known.points > 0 && fresh.points == 0)
                })
            {
                continue;
            }
            Some(fresh)
        } else {
            None
        };
        let payload = match section {
            "matches" => merge_matches(source, previous),
            "challenges" => Some(compact_challenges(source).to_string()),
            "skins" => {
                let expected = previous
                    .and_then(compact_skins)
                    .map_or(0, |skins| skins.len());
                compact_skins(source)
                    .filter(|skins| skins.len() >= expected)
                    .map(|skins| Value::Array(skins).to_string())
            }
            _ => Some(source.to_string()),
        };
        if let Some(payload) = payload.filter(|data| data.len() <= MAX_SECTION_BYTES) {
            upsert.execute(params![account_id, section, payload, captured_at])?;
            if let Some(mastery) = mastery {
                save_mastery_observation(&txn, account_id, captured_at, &mastery)?;
            }
        }
    }
    drop(upsert);
    txn.commit()
}

#[tauri::command]
pub async fn list_tracked_accounts(
    state: State<'_, AppState>,
) -> Result<Vec<TrackedAccount>, String> {
    let conn = state.db.lock().map_err(|error| error.to_string())?;
    let mut statement = conn
        .prepare(&format!(
            "{ACCOUNT_SELECT} ORDER BY tracking_snapshots.synced_at DESC, accounts.id DESC"
        ))
        .map_err(|error| error.to_string())?;
    let accounts = statement
        .query_map([], account_from_row)
        .map_err(|error| error.to_string())?;
    accounts
        .collect::<rusqlite::Result<_>>()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn get_tracking_snapshot(
    state: State<'_, AppState>,
    puuid: String,
) -> Result<Option<TrackingSnapshot>, String> {
    let conn = state.db.lock().map_err(|error| error.to_string())?;
    load_snapshot(&conn, &puuid).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn sync_tracking_snapshot(
    state: State<'_, AppState>,
    expected_puuid: String,
    force: Option<bool>,
) -> Result<(), String> {
    if expected_puuid.trim().is_empty() {
        return Err("The League client has not reported an account yet.".into());
    }
    let _sync = SYNC_LOCK.lock().await;
    let lcu = LcuSession::discover().ok_or("Open League of Legends to sync tracking data.")?;
    let initial_summoner = lcu.get(SUMMONER).await?;
    verify_identity(&initial_summoner, &expected_puuid)?;
    if !force.unwrap_or(false) {
        let conn = state.db.lock().map_err(|error| error.to_string())?;
        let last: Option<i64> = conn
            .query_row(
                "SELECT synced_at FROM tracking_snapshots JOIN accounts
                 ON account_id = accounts.id WHERE puuid = ?1 AND section = 'summoner'",
                [&expected_puuid],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        if last.is_some_and(|last| {
            (0..MIN_SYNC_INTERVAL_MS).contains(&unix_millis().saturating_sub(last))
        }) {
            return Ok(());
        }
    }

    let skins = async {
        let id = initial_summoner
            .get("summonerId")
            .and_then(|id| id.as_u64().or_else(|| id.as_str()?.parse().ok()))?;
        lcu.get(&format!("/lol-champions/v1/inventories/{id}/skins-minimal"))
            .await
            .ok()
    };
    let (ranked, matches, masteries, challenges, challenge_summary, eternals, skins) = tokio::join!(
        lcu.get("/lol-ranked/v1/current-ranked-stats"),
        lcu.get("/lol-match-history/v1/products/lol/current-summoner/matches"),
        lcu.get("/lol-champion-mastery/v1/local-player/champion-mastery"),
        lcu.get("/lol-challenges/v1/challenges/local-player/"),
        lcu.get("/lol-challenges/v1/summary-player-data/local-player"),
        lcu.get("/lol-statstones/v2/player-summary-self"),
        skins,
    );
    let mut summoner = lcu.get(SUMMONER).await?;
    verify_identity(&summoner, &expected_puuid)?;
    let matches = matches
        .ok()
        .filter(|value| current_match_envelope(value, &summoner));
    if let Some(region) = matches
        .as_ref()
        .and_then(|value| owned_text(value, "platformId"))
    {
        if let Some(summoner) = summoner.as_object_mut() {
            summoner
                .entry("region")
                .or_insert_with(|| Value::String(region.into()));
        }
    }

    let mut conn = state.db.lock().map_err(|error| error.to_string())?;
    save_snapshot(
        &mut conn,
        &expected_puuid,
        &summoner,
        [
            ("ranked", ranked.ok()),
            ("matches", matches),
            ("masteries", masteries.ok()),
            ("challenges", challenges.ok()),
            ("challengeSummary", challenge_summary.ok()),
            ("eternals", eternals.ok()),
            ("skins", skins),
        ],
        unix_millis(),
    )
    .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn snapshots_keep_account_history_and_last_good_sections_separate() -> rusqlite::Result<()> {
        let mut conn = Connection::open_in_memory()?;
        crate::db::init_db(&conn)?;
        init(&conn)?;
        let alice = json!({"puuid":"alice","gameName":"Alice","tagLine":"EUW","profileIconId":29,"token":"never store this"});
        let bob = json!({"puuid":"bob","displayName":"Bob"});
        let alice_rank = json!({"queues":[{"queueType":"RANKED_SOLO_5x5","tier":"SILVER"}]});
        let bob_rank = json!({"queues":[{"queueType":"RANKED_SOLO_5x5","tier":"GOLD"}]});
        assert!(verify_identity(&alice, "bob").is_err());
        assert!(load_snapshot(&conn, "alice")?.is_none());
        save_snapshot(
            &mut conn,
            "alice",
            &alice,
            [("ranked", Some(alice_rank.clone()))],
            10,
        )?;
        save_snapshot(
            &mut conn,
            "bob",
            &bob,
            [("ranked", Some(bob_rank.clone()))],
            90,
        )?;
        save_snapshot(&mut conn, "alice", &alice, [("ranked", None)], 100)?;
        let alice = load_snapshot(&conn, "alice")?.unwrap();
        let bob = load_snapshot(&conn, "bob")?.unwrap();

        assert_eq!(alice.account.riot_id, "Alice#EUW");
        assert_eq!(alice.account.profile_icon_id, Some(29));
        assert_eq!(alice.account.last_synced_at, Some(100));
        assert_eq!(alice.synced_at.get("ranked"), Some(&10));
        assert_eq!(alice.ranked, Some(alice_rank));
        assert_eq!(bob.ranked, Some(bob_rank));
        assert!(alice.summoner.get("token").is_none());
        Ok(())
    }

    #[test]
    fn rolling_match_history_prefers_latest_data_and_keeps_real_ids() {
        let current = json!({"games":{"games":[
            {"gameId":2,"gameCreation":20},
            {"gameId":3,"gameCreation":30},
            {"gameId":"bogus","gameCreation":100},
            {"gameCreation":101}
        ]}});
        let previous = json!({"games":[
            {"gameId":2,"gameCreation":1},
            {"gameId":"1","gameCreation":4},
            {"gameCreation":5}
        ]});
        let result: Value =
            serde_json::from_str(&merge_matches(current, Some(previous)).unwrap()).unwrap();

        assert_eq!(
            result,
            json!({"games":{"games":[
                {"gameId":3,"gameCreation":30},
                {"gameId":2,"gameCreation":20},
                {"gameId":"1","gameCreation":4}
            ]}})
        );
    }

    #[test]
    fn mastery_uses_one_real_observation_per_account_day() -> rusqlite::Result<()> {
        let mut conn = Connection::open_in_memory()?;
        crate::db::init_db(&conn)?;
        init(&conn)?;
        let alice = json!({"puuid":"alice"});
        let bob = json!({"puuid":"bob"});
        let complete = |points| {
            json!([
                {"championId":17, "championPoints":points},
                {"championId":20, "championPoints":5}
            ])
        };
        let save = |conn: &mut Connection, account: &Value, mastery: Value, time| {
            let puuid = owned_text(account, "puuid").unwrap();
            save_snapshot(conn, puuid, account, [("masteries", Some(mastery))], time)
        };
        save(&mut conn, &alice, complete(10), DAY_MS + 10)?;
        save(&mut conn, &alice, complete(25), DAY_MS + 20)?;
        save(&mut conn, &bob, complete(40), DAY_MS + 25)?;
        save(
            &mut conn,
            &alice,
            json!([{"championId":17,"championPoints":99}]),
            DAY_MS * 2,
        )?;
        save(&mut conn, &alice, json!([{"championId":20}]), DAY_MS * 3)?;
        let snapshot = load_snapshot(&conn, "alice")?.unwrap();
        assert_eq!(snapshot.masteries, Some(complete(25)));
        assert_eq!(snapshot.synced_at["masteries"], DAY_MS + 20);
        assert_eq!(snapshot.mastery_trend.len(), 1);
        assert_eq!(snapshot.mastery_trend[0].points, 30);
        assert_eq!(snapshot.mastery_trend[0].champions, 2);

        save(&mut conn, &alice, complete(30), DAY_MS * 4)?;
        let snapshot = load_snapshot(&conn, "alice")?.unwrap();
        assert_eq!(snapshot.mastery_trend[0].observed_at, DAY_MS + 20);
        assert_eq!(snapshot.mastery_trend[1].observed_at, DAY_MS * 4);
        assert_eq!(snapshot.mastery_trend[1].points, 35);

        save(&mut conn, &alice, complete(40), DAY_MS * 108)?;
        let snapshot = load_snapshot(&conn, "alice")?.unwrap();
        assert_eq!(snapshot.mastery_trend.len(), 1);
        assert_eq!(snapshot.mastery_trend[0].points, 45);
        let snapshot = load_snapshot(&conn, "bob")?.unwrap();
        assert_eq!(snapshot.mastery_trend.len(), 1);
        assert_eq!(snapshot.mastery_trend[0].observed_at, DAY_MS + 25);
        assert_eq!(snapshot.mastery_trend[0].points, 45);
        Ok(())
    }

    #[test]
    fn skin_cache_retains_owned_and_unowned_entries_without_the_full_catalog_payload() {
        let skins = compact_skins(json!([
            {"id":1000,"isBase":true,"ownership":{"owned":true}},
            {"id":1001,"name":"Owned","ownership":{"owned":true,"loyaltyReward":false},"unused":"discard"},
            {"id":1002,"name":"Unowned","ownership":{"owned":false}},
            {"id":1003,"name":"Unknown"}
        ]));
        assert_eq!(
            skins.map(Value::Array),
            Some(json!([
                {"id":1001,"name":"Owned","isOwned":true},
                {"id":1002,"name":"Unowned","isOwned":false},
                {"id":1003,"name":"Unknown"}
            ]))
        );
    }

    #[test]
    fn malformed_successes_preserve_valid_sections_and_their_timestamps() -> rusqlite::Result<()> {
        let mut conn = Connection::open_in_memory()?;
        crate::db::init_db(&conn)?;
        init(&conn)?;
        let alice = json!({"puuid":"alice"});
        let ranked = json!({"queues":[{"queueType":"RANKED_SOLO_5x5","tier":"SILVER"}]});
        let challenges = json!({"5":{"id":5,"currentValue":1}});
        let summary = json!({"overallChallengeLevel":"SILVER","totalChallengeScore":250});
        let eternals = json!([{"championId":17,"sets":[{"name":"Series 1"}]}]);
        let skins = json!([{"id":1001,"name":"First"},{"id":1002,"name":"Second"}]);
        let games = json!({"games":{"games":[{"gameId":1,"gameCreation":10}]}});
        save_snapshot(
            &mut conn,
            "alice",
            &alice,
            [
                ("ranked", Some(ranked.clone())),
                ("challenges", Some(challenges.clone())),
                ("challengeSummary", Some(summary.clone())),
                ("eternals", Some(eternals.clone())),
                ("skins", Some(skins.clone())),
                ("matches", Some(games.clone())),
            ],
            100,
        )?;
        save_snapshot(
            &mut conn,
            "alice",
            &alice,
            [
                ("ranked", Some(json!({"queues":[]}))),
                ("challenges", Some(json!({"errorCode":"ERR"}))),
                ("challengeSummary", Some(json!({"categoryProgress":null}))),
                ("eternals", Some(json!([{"championId":17,"sets":null}]))),
                ("skins", Some(json!([{"id":1001,"name":"First"}]))),
                (
                    "matches",
                    Some(json!({"games":[{"gameId":0,"gameCreation":20}]})),
                ),
            ],
            200,
        )?;
        save_snapshot(
            &mut conn,
            "alice",
            &alice,
            [(
                "skins",
                Some(json!([{"id":1001,"name":"First"},{"name":"Malformed"}])),
            )],
            300,
        )?;
        let snapshot = load_snapshot(&conn, "alice")?.unwrap();
        assert_eq!(snapshot.ranked, Some(ranked));
        assert_eq!(snapshot.challenges, Some(challenges));
        assert_eq!(snapshot.challenge_summary, Some(summary));
        assert_eq!(snapshot.eternals, Some(eternals));
        assert_eq!(snapshot.skins, Some(skins));
        assert_eq!(snapshot.matches, Some(games));
        for section in [
            "ranked",
            "challenges",
            "challengeSummary",
            "eternals",
            "skins",
            "matches",
        ] {
            assert_eq!(snapshot.synced_at[section], 100);
        }

        let bob = json!({"puuid":"bob"});
        save_snapshot(
            &mut conn,
            "bob",
            &bob,
            [
                ("ranked", Some(json!({"queues":[]}))),
                ("challenges", Some(json!({}))),
                ("eternals", Some(json!([]))),
                ("skins", Some(json!([]))),
            ],
            300,
        )?;
        let snapshot = load_snapshot(&conn, "bob")?.unwrap();
        assert_eq!(snapshot.ranked, Some(json!({"queues":[]})));
        assert_eq!(snapshot.challenges, Some(json!({})));
        assert_eq!(snapshot.eternals, Some(json!([])));
        assert_eq!(snapshot.skins, Some(json!([])));
        Ok(())
    }

    #[test]
    fn bulky_challenge_response_saves_exact_token_evidence() -> rusqlite::Result<()> {
        let mut conn = Connection::open_in_memory()?;
        crate::db::init_db(&conn)?;
        init(&conn)?;
        let expected = json!({
            "202303": {
                "id": 202303,
                "name": "Token",
                "currentLevel": "SILVER",
                "currentValue": 2,
                "currentThreshold": 2,
                "nextThreshold": 5,
                "thresholds": {"SILVER":{"value":2},"GOLD":{"value":5}},
                "idListType": "CHAMPION",
                "availableIds": [17,20,22],
                "completedIds": [17,22],
                "gameModes": ["CLASSIC"]
            }
        });
        let mut payload = expected.clone();
        payload["202303"]["friendsAtLevels"] = json!(["x".repeat(MAX_SECTION_BYTES)]);
        payload["202303"]["valueMapping"] = json!({"17":"unused"});
        assert!(payload.to_string().len() > MAX_SECTION_BYTES);
        save_snapshot(
            &mut conn,
            "alice",
            &json!({"puuid":"alice"}),
            [("challenges", Some(payload))],
            100,
        )?;
        let snapshot = load_snapshot(&conn, "alice")?.unwrap();
        assert_eq!(snapshot.challenges, Some(expected));
        assert_eq!(snapshot.synced_at["challenges"], 100);
        Ok(())
    }
}
