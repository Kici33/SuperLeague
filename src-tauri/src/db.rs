use rusqlite::{params, Connection, Result};

pub fn init_db(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "
        PRAGMA journal_mode=WAL;

        CREATE TABLE IF NOT EXISTS accounts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            puuid TEXT NOT NULL UNIQUE,
            summoner_name TEXT NOT NULL,
            region TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS match_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            account_id INTEGER NOT NULL,
            match_id TEXT NOT NULL,
            champion_id INTEGER NOT NULL,
            mastery_gained INTEGER NOT NULL DEFAULT 0,
            result TEXT NOT NULL,
            timestamp INTEGER NOT NULL,
            game_data TEXT,
            FOREIGN KEY (account_id) REFERENCES accounts(id)
        );

        CREATE TABLE IF NOT EXISTS mastery_snapshots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            account_id INTEGER NOT NULL,
            champion_id INTEGER NOT NULL,
            mastery_level INTEGER NOT NULL,
            mastery_points INTEGER NOT NULL,
            snapshot_date TEXT NOT NULL,
            FOREIGN KEY (account_id) REFERENCES accounts(id)
        );

        CREATE TABLE IF NOT EXISTS daily_mastery (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            account_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            total_gained INTEGER NOT NULL DEFAULT 0,
            details TEXT,
            FOREIGN KEY (account_id) REFERENCES accounts(id)
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS teams (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            region TEXT NOT NULL,
            members TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL
        );
        ",
    )?;
    Ok(())
}

pub fn switch_account(conn: &Connection, account_id: i64) -> Result<bool> {
    let changed = conn.execute(
        "UPDATE accounts SET is_active = (id = ?1)
         WHERE (is_active = 1 OR id = ?1) AND EXISTS (SELECT 1 FROM accounts WHERE id = ?1)",
        [account_id],
    )?;
    Ok(changed != 0)
}

pub fn upsert_account(
    conn: &mut Connection,
    puuid: &str,
    summoner_name: &str,
    region: &str,
    activate: bool,
) -> Result<()> {
    let transaction = conn.transaction()?;
    transaction.execute(
        "INSERT INTO accounts (puuid, summoner_name, region) VALUES (?1, ?2, ?3)
         ON CONFLICT(puuid) DO UPDATE SET summoner_name = excluded.summoner_name, region = excluded.region",
        params![puuid, summoner_name, region],
    )?;
    if activate {
        let account_id =
            transaction.query_row("SELECT id FROM accounts WHERE puuid = ?1", [puuid], |row| {
                row.get(0)
            })?;
        switch_account(&transaction, account_id)?;
    }
    transaction.commit()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_refresh_preserves_history_and_missing_switch_preserves_selection() -> Result<()> {
        let mut conn = Connection::open_in_memory()?;
        init_db(&conn)?;
        upsert_account(&mut conn, "player-a", "Old Name", "EUW1", true)?;
        conn.execute(
            "INSERT INTO match_history (account_id, match_id, champion_id, result, timestamp)
             SELECT id, 'match-1', 17, 'win', 1 FROM accounts WHERE puuid = 'player-a'",
            [],
        )?;

        upsert_account(&mut conn, "player-a", "New Name", "EUW1", false)?;
        upsert_account(&mut conn, "player-b", "Second Account", "NA1", false)?;
        assert!(!switch_account(&conn, 1000)?);

        let player_with_history: String = conn.query_row(
            "SELECT summoner_name FROM accounts JOIN match_history ON accounts.id = match_history.account_id
             WHERE is_active = 1",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(player_with_history, "New Name");

        upsert_account(&mut conn, "player-b", "Second Account", "NA1", true)?;
        let active_accounts: Vec<String> = conn
            .prepare("SELECT puuid FROM accounts WHERE is_active = 1")?
            .query_map([], |row| row.get(0))?
            .collect::<Result<_>>()?;
        assert_eq!(active_accounts, ["player-b"]);
        Ok(())
    }
}
