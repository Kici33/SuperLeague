use reqwest::Url;
use semver::Version;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

const RELEASES_API: &str = "https://api.github.com/repos/Kici33/SuperLeague/releases";
const DOWNLOAD_BASE: &str = "https://github.com/Kici33/SuperLeague/releases/download/";
const CHECK_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReleaseChannel {
    Stable,
    Beta,
}

#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<(ReleaseChannel, Update)>>);

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    prerelease: bool,
    draft: bool,
}

#[derive(Serialize)]
pub struct UpdateInfo {
    version: String,
    notes: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    bytes: u64,
    total: Option<u64>,
    installing: bool,
}

fn beta_version(release: &GitHubRelease) -> Option<Version> {
    if release.draft || !release.prerelease {
        return None;
    }

    let version = Version::parse(release.tag_name.strip_prefix('v')?).ok()?;
    let pre = version.pre.as_str();
    if !version.build.is_empty() || !pre.starts_with("beta.") {
        return None;
    }
    let number = pre.strip_prefix("beta.")?.parse::<u64>().ok()?;
    (number > 0).then_some(version)
}

async fn find_beta(app: &AppHandle) -> Result<Option<Update>, String> {
    let releases: Vec<GitHubRelease> = reqwest::Client::builder()
        .https_only(true)
        .timeout(CHECK_TIMEOUT)
        .build()
        .map_err(|error| error.to_string())?
        .get(RELEASES_API)
        .query(&[("per_page", "100")])
        .header("User-Agent", "SuperLeague-Updater")
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| format!("Could not list beta releases: {error}"))?
        .json()
        .await
        .map_err(|error| format!("Could not read beta releases: {error}"))?;

    let Some((version, release)) = releases
        .iter()
        .filter_map(|release| Some((beta_version(release)?, release)))
        .max_by(|(left, _), (right, _)| left.cmp(right))
    else {
        return Ok(None);
    };
    if version.cmp(&app.package_info().version).is_le() {
        return Ok(None);
    }

    let url = Url::parse(&format!("{DOWNLOAD_BASE}{}/latest.json", release.tag_name))
        .map_err(|error| error.to_string())?;
    let updater = app
        .updater_builder()
        .configure_client(|client| client.https_only(true))
        .timeout(CHECK_TIMEOUT)
        .version_comparator(move |current, remote| {
            remote.version == version && remote.version > current
        })
        .endpoints(vec![url])
        .and_then(|builder| builder.build())
        .map_err(|error| error.to_string())?;
    updater.check().await.map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn check_app_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
    channel: ReleaseChannel,
) -> Result<Option<UpdateInfo>, String> {
    if cfg!(debug_assertions) {
        return Err("Updates are available in installed builds.".into());
    }

    let mut pending = pending.0.lock().await;
    *pending = None;
    let stable = app
        .updater_builder()
        .configure_client(|client| client.https_only(true))
        .timeout(CHECK_TIMEOUT)
        .version_comparator(|current, remote| {
            remote.version.pre.is_empty() && remote.version > current
        })
        .build()
        .map_err(|error| error.to_string())?;

    let stable_result = stable.check().await;
    let update = match channel {
        ReleaseChannel::Stable => stable_result.map_err(|error| error.to_string())?,
        ReleaseChannel::Beta => match (stable_result, find_beta(&app).await) {
            (Ok(stable), Ok(beta)) => stable
                .into_iter()
                .chain(beta)
                .max_by_key(|update| Version::parse(&update.version).ok()),
            (Ok(Some(stable)), Err(_)) => Some(stable),
            (_, Ok(Some(beta))) => Some(beta),
            (_, Err(error)) => return Err(error),
            (Err(error), Ok(None)) => return Err(error.to_string()),
        },
    };

    if let Some(update) = update {
        if !update.download_url.as_str().starts_with(DOWNLOAD_BASE) {
            return Err("The update package is outside the SuperLeague release repository.".into());
        }
        let info = UpdateInfo {
            version: update.version.clone(),
            notes: update.body.clone(),
        };
        *pending = Some((channel, update));
        Ok(Some(info))
    } else {
        Ok(None)
    }
}

#[tauri::command]
pub async fn install_app_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
    channel: ReleaseChannel,
    version: String,
    progress: Channel<DownloadProgress>,
) -> Result<(), String> {
    let mut pending = pending.0.lock().await;
    if !pending
        .as_ref()
        .is_some_and(|(selected, update)| *selected == channel && update.version == version)
    {
        return Err("Check for updates again before installing.".into());
    }
    let (_, mut update) = pending
        .take()
        .ok_or("Check for updates again before installing.")?;
    update.timeout = Some(Duration::from_secs(300));

    let mut bytes = 0u64;
    let mut reported = 0u64;
    update
        .download_and_install(
            |chunk, total| {
                bytes += chunk as u64;
                if reported == 0 || bytes - reported >= 256 * 1024 {
                    reported = bytes;
                    let _ = progress.send(DownloadProgress {
                        bytes,
                        total,
                        installing: false,
                    });
                }
            },
            || {
                let _ = progress.send(DownloadProgress {
                    bytes: 0,
                    total: None,
                    installing: true,
                });
            },
        )
        .await
        .map_err(|error| error.to_string())?;

    // On Windows, the installer exits and relaunches the app itself.
    if !cfg!(target_os = "windows") {
        app.request_restart();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn beta_selector_accepts_published_versioned_previews_only() {
        let version = |tag: &str, prerelease, draft| {
            beta_version(&GitHubRelease {
                tag_name: tag.into(),
                prerelease,
                draft,
            })
        };
        assert!(version("v2.1.0-beta.12", true, false) > version("v2.1.0-beta.9", true, false));
        assert!(version("v2.1.0-beta.1", true, true).is_none());
        assert!(version("v2.1.0-beta.1", false, false).is_none());
        assert!(version("v2.1.0-beta.0", true, false).is_none());
        assert!(version("v2.1.0-beta.01", true, false).is_none());
        assert!(version("v2.1.0-beta.1+local", true, false).is_none());
        assert!(version("v2.1.0-rc.1", true, false).is_none());
        assert!(version("v2.1.0", true, false).is_none());
    }
}
