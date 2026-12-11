# SuperLeague

SuperLeague is a desktop companion for League of Legends. It tracks match history, rank, champion mastery, challenges, Eternals, and skins for each League account you use. Open **Accounts** to switch between saved profiles or follow the account signed in to League.

## What you can track

- **Overview** shows your ranked queues, recent results, pinned champions, daily mastery observations, and nearby challenge milestones.
- **Match Activity** filters the last 100 saved matches by champion, result, and queue. Stats appear when League supplies them for your participant.
- **Challenges → Champion tokens** opens progress by token. For example, choose **Same Penta, Different Champ** to see your credited champions and search the remaining roster. Some tokens expose only an aggregate, and full-roster tokens can use the current champion catalog when League omits the eligible IDs.
- **Mastery, Eternals, Skins, and Champions** show the selected account's progression with the timestamp of the last successful sync.
- **Live Lobby, Builds, Randomizer, Region Builder, and Profile** provide tools for preparing and playing. Randomizer can import a loadout on request. You confirm your picks and bans in League.

## Local tracking

While SuperLeague is running and League is signed in, SuperLeague syncs about every two minutes. Choose **Sync now** for a fresh read. The app associates each batch with the signed-in account and keeps the previous successful snapshot for any unavailable section. It retains up to 100 matches and 90 UTC days of observed mastery totals per account. League currently exposes its latest 20 games per sync, so matches outside that window can be missed between syncs. Open a saved account while League is closed to keep browsing its last snapshot. Artwork and reference data can still require internet access.

The Windows app keeps using `%APPDATA%\SuperLeague\superleague.db`. New macOS installations store their database in the app's Application Support directory. SuperLeague keeps the existing app identifier and migrates the database by adding tables. League account passwords and the local client connection token are never written to the tracking database.

The League Client API runs locally. Riot documents it as unsupported for third-party products, so available fields and endpoints can change. If you distribute a Riot API or LCU-based product, follow the current League Developer API Policy and register its usage with Riot. [Riot's League developer documentation](https://developer.riotgames.com/docs/lol#league-client-api)

## Run locally

Use Node.js 22.12+ (CI uses 24), a stable Rust toolchain, and the Tauri prerequisites for Windows or macOS. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

```sh
npm ci
npm run tauri -- dev
```

`npm run dev` opens the web frontend for layout work. Live tracking and updates require the desktop app. On Windows, `pwsh -File test_lcu.ps1` checks the local client endpoints without printing response data or credentials.

Set `SUPERLEAGUE_DEV_DATA_DIR` in a development launch to use a separate SQLite directory for testing.

The challenge lookup service in Live Lobby defaults to `https://superleague.kcorporation.org`. If you change `VITE_SUPERLEAGUE_API_URL` for a packaged build, add that HTTPS origin to `app.security.csp` in `src-tauri/tauri.conf.json`.

## Checks and releases

```sh
npm ci
npm run build
npm test
npm audit --audit-level=high
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo audit --file src-tauri/Cargo.lock
```

GitHub Actions runs the checks on pull requests, branch pushes, and a weekly schedule. Dependabot tracks npm, Cargo, and workflow updates.

1. Update the version in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `package.json`, then refresh both lockfiles. Merge through the protected `release` branch, or use `beta` for a prerelease.
2. Push a tag that matches the app version. Use `v2.0.0` for stable releases and `v2.1.0-beta.1` for beta releases.
3. Actions builds signed Windows x64 MSI/NSIS bundles and macOS bundles for Apple Silicon and Intel. It verifies the complete updater manifest, each signature, and the signed version in a draft before publishing.

The workflow uses the GitHub secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep the existing key pair so installed copies can verify updates. These updater signatures are separate from operating system code signing. The current macOS workflow uses ad-hoc signing. [Tauri updater documentation](https://v2.tauri.app/plugin/updater/) [Tauri distribution workflow](https://v2.tauri.app/distribute/pipelines/github/)

Installed builds check for updates after launch and every six hours. **Settings → App updates** shows the installed version, lets you check manually, and installs an available signed update when you choose **Update and restart**. The beta channel includes eligible newer stable and beta releases.

The Overview illustration, [`public/dashboard-gateway.webp`](public/dashboard-gateway.webp), was made with the built-in ImageGen tool from an original prompt for a mint-lit stone gateway in a dark mountain landscape, with open space for text on the left.

## Support

Report bugs with your operating system, SuperLeague version, steps to reproduce, and the expected and actual behavior. [GitHub issues](https://github.com/Kici33/SuperLeague/issues)

## License

SuperLeague is licensed under the GNU General Public License v3.0. [GNU GPL v3](https://www.gnu.org/licenses/gpl-3.0.html)
