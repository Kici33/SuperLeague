use reqwest::{redirect::Policy, Client, Method, Url};
use serde_json::Value;
use std::sync::OnceLock;
use std::time::Duration;
use sysinfo::{ProcessRefreshKind, RefreshKind, System, UpdateKind};

static LCU_HTTP: OnceLock<Result<Client, reqwest::Error>> = OnceLock::new();

fn get_lcu_credentials() -> Option<(u16, String)> {
    let refresh = ProcessRefreshKind::nothing().with_cmd(UpdateKind::OnlyIfNotSet);
    let system = System::new_with_specifics(RefreshKind::nothing().with_processes(refresh));

    system.processes().values().find_map(|process| {
        let name = process.name().to_string_lossy();
        if name != "LeagueClientUx.exe" && name != "LeagueClientUx" {
            return None;
        }

        let mut port = None;
        let mut token = None;
        for arg in process.cmd() {
            let arg = arg.to_string_lossy();
            if let Some(value) = arg.strip_prefix("--app-port=") {
                port = value.parse::<u16>().ok().filter(|port| *port > 0);
            } else if let Some(value) = arg.strip_prefix("--remoting-auth-token=") {
                if !value.is_empty() {
                    token = Some(value.to_owned());
                }
            }
        }
        Some((port?, token?))
    })
}

fn lcu_url(port: u16, endpoint: &str) -> Option<Url> {
    if !endpoint.starts_with('/')
        || endpoint.starts_with("//")
        || endpoint.contains(['\\', '#'])
        || endpoint
            .chars()
            .any(|c| c.is_control() || c.is_whitespace())
    {
        return None;
    }

    let base = Url::parse(&format!("https://127.0.0.1:{port}")).ok()?;
    let url = base.join(endpoint).ok()?;
    let supplied_path = endpoint.split('?').next()?;
    (url.origin() == base.origin() && url.path() == supplied_path).then_some(url)
}

fn numeric_id(value: &str) -> bool {
    !value.is_empty() && value.len() <= 20 && value.bytes().all(|c| c.is_ascii_digit())
}

fn riot_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

fn production_request_allowed(method: &Method, url: &Url) -> bool {
    let path = url.path();
    if path == "/lol-summoner/v1/summoners" {
        let mut parameters = url.query_pairs();
        return method == Method::GET
            && parameters.next().is_some_and(|(key, value)| {
                key == "name" && !value.is_empty() && value.len() <= 128
            })
            && parameters.next().is_none();
    }
    if url.query().is_some() {
        return false;
    }

    match (method.as_str(), path) {
        (
            "GET",
            "/lol-summoner/v1/current-summoner"
            | "/lol-ranked/v1/current-ranked-stats"
            | "/lol-match-history/v1/products/lol/current-summoner/matches"
            | "/lol-challenges/v1/challenges/local-player"
            | "/lol-challenges/v1/challenges/local-player/"
            | "/lol-challenges/v1/summary-player-data/local-player"
            | "/lol-champion-mastery/v1/local-player/champion-mastery"
            | "/lol-lobby/v2/lobby/members"
            | "/lol-statstones/v1/vignette/local-player"
            | "/lol-statstones/v2/player-statstones-self"
            | "/lol-statstones/v2/player-summary-self"
            | "/lol-champions/v1/owned-champions-minimal"
            | "/lol-game-data/assets/v1/champion-summary.json"
            | "/lol-perks/v1/styles"
            | "/lol-perks/v1/pages",
        ) => true,
        ("POST", "/riotclient/get_region_locale" | "/lol-perks/v1/pages")
        | (
            "PUT",
            "/lol-summoner/v1/current-summoner/icon"
            | "/lol-chat/v1/me"
            | "/lol-ranked/v1/ranked-stats/local-player/preferred-queue",
        ) => true,
        _ => {
            let parts: Vec<_> = path.split('/').skip(1).collect();
            match (method.as_str(), parts.as_slice()) {
                (
                    "GET",
                    ["lol-champion-mastery", "v1", "local-player", "champion-mastery", "by-champion-id", id],
                )
                | ("GET", ["lol-statstones", "v1", "vignette", id])
                | ("GET", ["lol-statstones", "v2", "player-statstones-self", id])
                | ("GET", ["lol-champions", "v1", "inventories", id, "skins-minimal"])
                | ("PUT", ["lol-perks", "v1", "pages", id])
                | ("GET" | "POST", ["lol-item-sets", "v1", "item-sets", id, "sets"]) => {
                    numeric_id(id)
                }
                ("GET", ["lol-summoner", "v2", "summoners", "puuid", id])
                | ("GET", ["lol-ranked", "v1", "ranked-stats", id])
                | ("GET", ["lol-challenges", "v1", "summary-player-data", id])
                | ("GET", ["lol-challenges", "v1", "summary-player-data", "puuid", id]) => {
                    riot_id(id)
                }
                ("GET", ["lol-game-data", "assets", "v1", "champions", file]) => {
                    file.strip_suffix(".json").is_some_and(numeric_id)
                }
                ("GET", ["lol-champ-select" | "lol-champ-select-legacy", "v1", "session"]) => true,
                _ => false,
            }
        }
    }
}

pub async fn lcu_raw(
    method: &str,
    endpoint: &str,
    body: Option<&Value>,
    diagnostic: bool,
) -> Result<(u16, Value), (u16, &'static str)> {
    let method = match method.to_ascii_uppercase().as_str() {
        "GET" => Method::GET,
        "POST" => Method::POST,
        "PUT" => Method::PUT,
        "PATCH" => Method::PATCH,
        "DELETE" => Method::DELETE,
        _ => return Err((405, "This League client method is unavailable")),
    };
    if diagnostic && !cfg!(debug_assertions) {
        return Err((403, "League client diagnostics require a development build"));
    }

    LcuSession::discover()
        .ok_or((503, "League client not detected"))?
        .request(method, endpoint, body, diagnostic)
        .await
}

pub(crate) struct LcuSession {
    port: u16,
    token: String,
}

impl LcuSession {
    pub(crate) fn discover() -> Option<Self> {
        let (port, token) = get_lcu_credentials()?;
        Some(Self { port, token })
    }

    pub(crate) async fn get(&self, endpoint: &str) -> Result<Value, String> {
        self.request(Method::GET, endpoint, None, false)
            .await
            .map(|(_, value)| value)
            .map_err(|(status, message)| format!("{message} ({status})"))
    }

    async fn request(
        &self,
        method: Method,
        endpoint: &str,
        body: Option<&Value>,
        diagnostic: bool,
    ) -> Result<(u16, Value), (u16, &'static str)> {
        let url = lcu_url(self.port, endpoint).ok_or((400, "Invalid League client path"))?;
        if !diagnostic && !production_request_allowed(&method, &url) {
            return Err((403, "This League client request is unavailable"));
        }

        let client = LCU_HTTP
            .get_or_init(|| {
                Client::builder()
                    .use_native_tls()
                    // League provides a local certificate. Keep this client confined to loopback.
                    .danger_accept_invalid_certs(true)
                    .no_proxy()
                    .redirect(Policy::none())
                    .connect_timeout(Duration::from_secs(2))
                    .timeout(Duration::from_secs(5))
                    .build()
            })
            .as_ref()
            .map_err(|_| (500, "Could not initialize the League client connection"))?;
        let is_get = method == Method::GET;
        let mut request = client
            .request(method, url)
            .basic_auth("riot", Some(&self.token))
            .header("Accept", "application/json");
        if let Some(body) = body.filter(|value| !is_get && !value.is_null()) {
            request = request.json(body);
        }
        let response = request.send().await.map_err(|error| {
            if error.is_timeout() {
                (504, "The League client did not respond in time")
            } else {
                (502, "Could not reach the League client")
            }
        })?;

        let status = response.status();
        if !status.is_success() {
            return Err((status.as_u16(), "The League client rejected the request"));
        }
        let text = response
            .text()
            .await
            .map_err(|_| (502, "Could not read the League client response"))?;
        let value = if text.trim().is_empty() {
            Value::Null
        } else {
            serde_json::from_str(&text).unwrap_or(Value::String(text))
        };
        Ok((status.as_u16(), value))
    }
}

pub async fn lcu_get(endpoint: &str) -> Result<Value, String> {
    lcu_raw("GET", endpoint, None, false)
        .await
        .map(|(_, value)| value)
        .map_err(|(status, message)| format!("{message} ({status})"))
}

pub async fn lcu_put(endpoint: &str, body: &Value) -> Result<bool, String> {
    lcu_raw("PUT", endpoint, Some(body), false)
        .await
        .map(|_| true)
        .map_err(|(status, message)| format!("{message} ({status})"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credentialed_urls_must_keep_the_exact_loopback_origin_and_path() {
        let url = lcu_url(4040, "/lol-summoner/v1/summoners?name=Two%20Words").unwrap();
        assert_eq!(url.origin().ascii_serialization(), "https://127.0.0.1:4040");
        for path in [
            "https://example.test/",
            "//example.test/",
            "/\\example.test/",
            "/lol-chat/../lol-login",
            "/v1/#fragment",
        ] {
            assert!(lcu_url(4040, path).is_none());
        }
    }

    #[test]
    fn production_requests_accept_only_feature_methods_and_paths() {
        let allowed =
            |method, path| production_request_allowed(&method, &lcu_url(4040, path).unwrap());
        assert!(allowed(
            Method::GET,
            "/lol-summoner/v1/summoners?name=Two%20Words"
        ));
        assert!(allowed(
            Method::GET,
            "/lol-game-data/assets/v1/champions/42.json"
        ));
        assert!(allowed(Method::GET, "/lol-ranked/v1/ranked-stats/A1_-"));
        assert!(!allowed(
            Method::PATCH,
            "/lol-champ-select-legacy/v1/session/actions/12"
        ));
        assert!(allowed(Method::GET, "/lol-champ-select-legacy/v1/session"));
        assert!(allowed(Method::POST, "/lol-item-sets/v1/item-sets/12/sets"));
        assert!(allowed(Method::POST, "/riotclient/get_region_locale"));
        assert!(!allowed(
            Method::GET,
            "/lol-summoner/v1/summoners?name=A&extra=B"
        ));
        assert!(!allowed(Method::GET, "/lol-rso-auth/v1/authorization"));
        assert!(!allowed(Method::DELETE, "/lol-perks/v1/pages/12"));
        assert!(!allowed(
            Method::GET,
            "/lol-game-data/assets/v1/champions/42%2F9.json"
        ));
    }
}
