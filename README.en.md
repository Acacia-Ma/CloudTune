# CloudTune · 云音

[简体中文](./README.md) | **English**

CloudTune is a self-hosted music player built on [Suxiaoqinx/Netease_url](https://github.com/Suxiaoqinx/Netease_url), the engine that resolves NetEase Cloud Music links. Listen with an animated vinyl player, follow synced lyrics, keep the queue going with tracks by the same artist, or download songs in your preferred audio quality.

The web app uses **Vue 3, TypeScript and Flask**. The player, account management and music API share one port. The interface and screenshots are in Chinese.

[Quick start](#quick-start) · [Keyboard shortcuts](#keyboard-shortcuts) · [Screenshot gallery](./docs/screenshots/README.md) · [Local development](#local-development) · [Deployment guide](./DEPLOY.md)

![Midnight Blue home screen with the search box and six record sleeves](./docs/screenshots/workbench.jpg)

## Play your first track

Press `Ctrl + K` and enter a song title, artist, NetEase Cloud Music share link or ID. You can also start with a playlist, album, artist or chart. In the [search results](./docs/screenshots/search.jpg), click Play to listen immediately. Click a title to open [track details](./docs/screenshots/detail.jpg), choose audio quality and read the lyrics.

- **Recent tracks and searches.** After you play a track, switch between sample songs and recently played tracks on the desktop home screen. In the search box, use the arrow keys to select a recent query, Enter to search and Esc to dismiss. History stays in the current browser.
- **Filters and selection.** Filter by version or artist and group tracks with the same title and artist. In selection mode, Shift-click a second checkbox to select a range or invert the current selection. Add filtered results, selected tracks, a playlist or an album to the queue without duplicates. Click a check mark to locate a queued track.
- **Download tasks.** Open the task center in the upper right to review the last ten batch jobs on this device, retry failed items or continue with the next ZIP archive. Keep the page open while downloading. Once CloudTune hands a file to the browser, check the browser's download history to confirm it was saved.

In **immersive mode**, the record slides out of its sleeve during playback and slips back in when paused. Press `Q` to browse the queue alongside the lyrics.

![Immersive player with the Crimson Vinyl theme and the queue open](./docs/screenshots/queue.jpg)

> The player screenshots use sample lyrics, durations, queue entries and buffering data. [Browse the gallery with Chinese captions](./docs/screenshots/README.md).

### Manage the queue

The **queue source** determines which songs come next. The **playback mode** determines their order. For example, select the same artist as the source, then turn on shuffle to mix that artist's songs.

| Task | How it works |
| --- | --- |
| Change the source | Click the [source name](./docs/screenshots/continuation.jpg) at the top of the queue. A single track defaults to popular songs by the same artist. You can also follow the search results when available or play only the current queue. Playlists and albums keep their original order by default. |
| Change playback mode | The same button in the track view, immersive player and mini player cycles through repeat all, repeat one and shuffle. |
| Find or reorder songs | Drag to reorder, or use a track's menu to play it next. Search by song, artist or album. Use the locate button to return to the current track. |
| Edit multiple tracks | Open **⋯ → 批量管理** ([batch management](./docs/screenshots/queue-manage.jpg)). Select songs to play next or remove. The current song is protected. You have five seconds to undo a removal. |
| Check the duration | The header shows the total duration and time remaining in this pass. Hover for exact times. Repeat one shows only the total. If durations are missing, CloudTune shows the known subtotal and the number of tracks without duration data. |

### Player and lyrics

![Mini player with track details, playback controls, buffered progress, volume and queue](./docs/screenshots/player-bar.jpg)

- **Keep listening while browsing.** Playback continues as you navigate inside the app. The progress bar distinguishes played, buffered and unloaded sections. Hover to preview a timestamp and lyric. Click the time on the right to switch between total and remaining time.
- **[Floating player](./docs/screenshots/mini-player.jpg).** On wide screens, collapse the bottom bar and drag the left handle to reposition it. The player snaps to nearby edges. Hover for the title and progress, scroll to adjust volume, or right-click to open the queue or reset the position. Your browser remembers the position and playback session.
- **[Picture-in-picture](./docs/screenshots/picture-player.jpg).** Press `F` in immersive mode for full screen. Desktop browsers with Document Picture-in-Picture support can also open a separate window with synced lyrics, track controls and a seek bar.
- **[Lyric timing](./docs/screenshots/sync.jpg).** Click a lyric to jump to that line. Use **同步** to shift lyrics in half-second steps or reset the offset.
- **[Mobile](./docs/screenshots/mobile-player.jpg).** Switch between lyrics and the [queue](./docs/screenshots/mobile-queue.jpg) below the playback controls. Opening the queue scrolls to the current song.

### Keyboard shortcuts

Press `?` with the player open to see the [shortcut panel](./docs/screenshots/shortcuts.jpg). Playback shortcuts are inactive while typing.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `Space` | Play or pause | `Q` | Toggle the queue |
| `←` / `→` | Seek back or forward five seconds | `I` | Toggle immersive mode |
| `Shift + ←` / `Shift + →` | Previous or next track | `F` | Toggle full screen |
| `↑` / `↓` | Adjust volume by 5% | `M` | Mute or unmute |
| `S` | Toggle shuffle | `L` | Cycle repeat modes |
| `H` | Toggle minimal controls in immersive mode. Moving the pointer reveals only the exit button. | `Shift + click` | Select a range of tracks |
| `?` | Show shortcuts | `Esc` | Close the current overlay |

### Audio quality and downloads

| Feature | Options |
| --- | --- |
| Audio quality | Standard, high, lossless, Hi-Res, HD surround, immersive surround, ultra-HD master, spatial audio and Dolby Atmos |
| Playback | Resolve the next track in advance, fall back to standard quality on failure, or skip unavailable songs |
| Downloads | Save one track or [select several](./docs/screenshots/batch.jpg), download audio or ZIP archives, and retry failed items |
| Files | [Preview filenames](./docs/screenshots/download-settings.jpg) and optionally embed title, artist, album, cover art, lyrics and date |
| Lyrics | Export timed lyrics as LRC or SRT. Plain lyrics are saved as TXT. |

Hover over the quality badge for the actual quality, format, size and duration when available. Quality, preview length and download availability depend on the track, your music account's permissions and the source. Some formats require a compatible player.

### Appearance

[Choose a theme](./docs/screenshots/appearance.jpg) or follow your system settings. The six themes are Mist White, Obsidian Black, Midnight Blue, Turquoise, [Classic Cloud Red](./docs/screenshots/cloud-red.jpg) and Crimson Vinyl. Pick a preset accent or choose a custom color.

[Playback and lyric settings](./docs/screenshots/lyrics-settings.jpg) include dual-line lyrics and a live preview of your karaoke gradient. Select the start and end colors or limit the gradient to the current line. The waveform uses the same palette.

[Immersive mode](./docs/screenshots/immersive.jpg) uses a softly animated background by default. Motion stops when playback pauses or the tab moves into the background. You can also choose static cover colors, the interface theme or a solid color. Preferences stay in your browser.

### Accounts and activity

- **Sign-in.** Use an email address and password. The account menu shows your nickname and role. Public registration is disabled. Administrators can add or remove users and reset a regular user's password. A temporary password works once within 30 minutes.
- **Account settings.** Change your nickname, login email or password. Optional [SMTP settings](./DEPLOY.md#邮件服务) enable verification, invitations, password recovery and change notifications.
- **Administration.** Review [seven days of API activity](./docs/screenshots/dashboard.jpg), [manage users](./docs/screenshots/email-users.jpg) and [filter the audit log](./docs/screenshots/audit.jpg). SQLite stores accounts and daily totals. Days follow UTC+8.

**Public deployment** allows anonymous access to playlists (`/playlist`, `/Playlist`) and song details, lyrics and standard or exhigh audio (`/song`, `/Song_V1`). Higher quality levels, search, albums, artists, charts and downloads require login. Only the account that created a download can check its status, resume it, receive the file or confirm completion.

[Sign-in](./docs/screenshots/email-login.jpg) · [Account menu](./docs/screenshots/email-menu.jpg) · [Profile](./docs/screenshots/email-profile.jpg) · [Security](./docs/screenshots/email-account.jpg) · [Recovery](./docs/screenshots/email-recover.jpg) · [Mail settings](./docs/screenshots/mail-settings.jpg) · [Mobile mail settings](./docs/screenshots/mail-settings-mobile.jpg)

Under **设置中心 → 邮件服务**, administrators can choose a provider, send a test message and save settings without restarting. Verify your email under **账号安全** after enabling the service. The screenshots show demo accounts and an unconfigured mail service. The recovery link appears only when enabled. Invitation activation links are sent by email.

## Quick start

Use Docker Compose v2. The image includes the frontend, Python, Gunicorn and FFmpeg. Run the Bash commands below from the repository root. For an existing deployment, see the [upgrade notes](./DEPLOY.md#从旧版编排升级). You can keep the old service name and port. Adjust the commands below if your service has a different name.

### 1. Prepare local storage

```bash
mkdir -p data downloads
test -f cookie.txt || cp cookie.example.txt cookie.txt
```

Edit `cookie.txt` locally using [the example](./cookie.example.txt). Use only a NetEase Cloud Music cookie you are authorized to use. This cookie authenticates the server to the music service. Your CloudTune login is separate.

### 2. Build and start

```bash
export NETEASE_IMAGE=cloudtune:local
docker build -t "$NETEASE_IMAGE" .
docker compose up -d
docker compose ps
curl -i http://127.0.0.1:5000/live
```

HTTP `204` means the server is up. Open the [web app](http://127.0.0.1:5000/). On a fresh deployment, retrieve the one-time setup code from the server in your Compose directory.

```bash
docker compose logs cloudtune | grep '一次性初始化码'
```

The server prints the code only when it first creates it on a new data volume. Restarting does not print it again. Old logs may contain expired codes. Keep startup logs private because anyone with a valid code could create the first administrator. Read the current code directly inside the container if needed.

```bash
docker compose exec cloudtune cat /app/data/setup-code
```

Enter the code, login email, nickname and a password of 15–256 characters. CloudTune signs you in, removes the code and closes setup. When upgrading a legacy account, sign in with your existing username and password, then bind an email. Use that email for future logins. Your old username becomes an editable nickname.

The code expires after 30 minutes. Run `docker compose restart cloudtune` after expiry, wait for startup and read the file again. Keep setup codes out of chats, screenshots and repositories. Configure HTTPS before exposing the service to the internet.

For local builds, keep `NETEASE_IMAGE=cloudtune:local` in your deployment's `.env` file. The default image `docker.cnb.cool/acacia_ma/cloudtune:latest` requires registry access. If you lack access, use the local build above. For your own published image, set `NETEASE_IMAGE` to its address and use `docker compose pull` instead of building.

**Administrator recovery.** Try **忘记密码？** on the login page first. If you cannot receive a recovery code, run the following command in a trusted server terminal. Check the nickname and masked email, then enter your new password twice. No restart is required. See [recovery details](./DEPLOY.md#管理员应急重置).

```bash
docker exec -it -u 10001:10001 cloudtune python -m backend.reset_admin
```

### 3. Configuration and backups

| Setting or path | Purpose |
| --- | --- |
| `NETEASE_IMAGE` | Image used by [Compose](./docker-compose.yml). Defaults to the CNB registry address. |
| `./data/setup-code` | First-run setup code for the server administrator |
| `ACCESS_COOKIE_SECURE` | Use `false` for local HTTP and `true` for a public HTTPS deployment |
| `./cookie.txt` | Server-side music cookie. Restart the container after replacing it. |
| `./data/` | Account, session and usage database. Stop the service and back up the entire directory, including hidden files, before upgrading. |
| `./downloads/` | Working directory for downloads |

Copy [.env.example](./.env.example) to `.env` if needed. Create `cookie.txt` before startup. Compose will not create that file. The default host binding is `127.0.0.1:5000`. For public access, use an HTTPS reverse proxy that preserves the original Host header. The container adjusts mount permissions during startup and then runs as an unprivileged user. See [DEPLOY.md](./DEPLOY.md) for migrations, upgrades and permission troubleshooting.

## Local development

Use Python 3.13, [Node.js 24.16.0](./.nvmrc) and FFmpeg. Prepare `cookie.txt` as described above. For a single-port preview on Windows, run these commands from the repository root in PowerShell.

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
Push-Location frontend
npm ci
npm run build
Pop-Location
python -m flask --app backend.app:app run --host 127.0.0.1 --port 5109
```

On first launch, run `Get-Content .\data\setup-code` in another PowerShell window at the repository root. Open the [local preview](http://127.0.0.1:5109/). Flask serves `frontend/dist/`, so rebuild after changing Vue code. For hot reload, run Flask on port `5000` and run `npm run dev` inside `frontend/` in a second terminal. Open the URL printed by Vite.

### Tests and releases

```bash
python -m pytest -q
cd frontend
npm run test -- --run
npm run build
```

The [CNB pipeline](./.cnb.yml) builds `linux/amd64` and `linux/arm64` images. A push to `main` publishes the `main` and `latest` tags. A stable tag such as `v1.2.3` publishes `1.2.3` and `1.2`.

Keep [screenshots](./docs/screenshots/) in the repository so relative links work on GitHub, CNB and local checkouts. Review `git status --short` before committing. Never commit real cookies, passwords, `.env`, databases or downloaded files.

## Credits and usage

Acacia_Ma developed CloudTune using [Suxiaoqinx/Netease_url](https://github.com/Suxiaoqinx/Netease_url). Thank you to Suxiaoqinx for the core music resolution engine. The [upstream MIT license](./third_party/Netease_url/LICENSE) includes the original copyright notice.

Album artwork, songs and lyrics belong to their respective rights holders.

For personal study and research only. Please follow applicable laws and respect copyright.
