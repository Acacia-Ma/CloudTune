# CloudTune · 云音

[简体中文](./README.md) | **English**

CloudTune is a self-hosted music player with animated vinyl records, a real-time audio spectrum and word-by-word lyrics. The player, account dashboard and music API share one port. The interface is in Chinese.

[Quick start](#quick-start) · [Playback](#play-your-first-track) · [Downloads](#audio-quality-and-downloads) · [Permissions](#accounts-and-activity) · [Blog integration](#music-api-and-blog-integration) · [Gallery](./docs/screenshots/README.md)

![Changing tracks in immersive mode slides one record in and the next one out](./docs/screenshots/playback.webp)

[Still image](./docs/screenshots/immersive.jpg) · [Theme ripple](#appearance) · [Lyric and download demos](./docs/screenshots/README.md#动态演示) · Recorded with demo data and sample lyrics.

| Feature | What you can do |
| --- | --- |
| Playback | Start from [search, a playlist or an album](./docs/screenshots/workbench.jpg), continue with the same artist and use [keyboard shortcuts](#keyboard-shortcuts). |
| Lyrics and themes | Adjust timing, pick one of six themes, customize motion and switch between artwork and lyrics on [mobile](./docs/screenshots/README.md#手机端). |
| Downloads | Administrators grant access per account. Track progress, retry failed items and resume active jobs after a refresh. |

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

### Image selection and administrator recovery

For local builds, keep `NETEASE_IMAGE=cloudtune:local` in your deployment's `.env` file. The default image `docker.cnb.cool/acacia_ma/cloudtune:latest` requires registry access. If you lack access, use the local build above. For your own published image, set `NETEASE_IMAGE` to its address and use `docker compose pull` instead of building.

**Administrator recovery.** Try **忘记密码？** on the login page first. If you cannot receive a recovery code, run the following command in a trusted server terminal. Check the nickname and masked email, then enter your new password twice. No restart is required. See [recovery details](./DEPLOY.md#管理员应急重置).

```bash
docker exec -it -u 10001:10001 cloudtune python -m backend.reset_admin
```

### Configuration and backups

| Setting or path | Purpose |
| --- | --- |
| `NETEASE_IMAGE` | Image used by [Compose](./docker-compose.yml). Defaults to the CNB registry address. |
| `./data/setup-code` | First-run setup code for the server administrator |
| `ACCESS_COOKIE_SECURE` | Use `false` for local HTTP and `true` for a public HTTPS deployment |
| `./cookie.txt` | Server-side music cookie. Restart the container after replacing it. |
| `./data/` | Account, session and usage database. Stop the service and back up the entire directory, including hidden files, before upgrading. |
| `./downloads/` | Working directory for downloads |

Copy [.env.example](./.env.example) to `.env` if needed. Create `cookie.txt` before startup. Compose will not create that file. The default host binding is `127.0.0.1:5000`. For public access, use an HTTPS reverse proxy that preserves the original Host header. The container adjusts mount permissions during startup and then runs as an unprivileged user. See [DEPLOY.md](./DEPLOY.md) for migrations, upgrades and permission troubleshooting.

## Play your first track

In the workbench, press `Ctrl + K` (`⌘ + K` on Mac) and enter a song title, artist, NetEase Cloud Music share link or ID. You can also start with a playlist, album, artist or chart. In the [search results](./docs/screenshots/search.jpg), click Play to listen immediately. Click a title to open [track details](./docs/screenshots/detail.jpg), choose audio quality and read the lyrics.

While a search runs, placeholder rows show where the results will appear. If a track takes a moment to load after you click its title, a vinyl sleeve appears alongside the artist, album and requested audio quality. Fast responses take you straight to the track details. When you return to the list, CloudTune restores your scroll position and briefly highlights the track you selected.

- **Recent tracks and searches.** After you play a track, switch between sample songs and recently played tracks on the desktop home screen. In the search box, use the arrow keys to select a recent query, Enter to search and Esc to dismiss. History stays in the current browser.
- **Filters and selection.** Filter results by version or artist. Select 去重 to group tracks with the same title and artist. On desktop, open 批量下载 and Shift-click a second checkbox to select a range. Use 反选 to invert the selection or 加入队列 to queue it. Click a check mark to locate a queued track.

In **immersive mode**, the record slides out of its sleeve during playback and slips back in when paused. Press `Q` to browse the queue alongside the lyrics. With full motion enabled, switching tracks swaps the sleeve and record even when the artwork stays the same. If the cover fails to load, the player tries alternate artwork URLs before displaying a default sleeve.

![Immersive player with the Crimson Vinyl theme and the queue open](./docs/screenshots/queue.jpg)

### Manage the queue

The **queue source** determines which songs come next. The **playback mode** determines their order. For example, select the same artist as the source, then turn on shuffle to mix that artist's songs.

| Task | How it works |
| --- | --- |
| Change the source | Click the [source name](./docs/screenshots/continuation.jpg) at the top of the queue. A single track defaults to popular songs by the same artist. You can also follow the search results when available or play only the current queue. Playlists and albums keep their original order by default. |
| Change playback mode | The same button in the track view, immersive player and mini player cycles through repeat all, repeat one and shuffle. |
| Find or reorder songs | Drag to reorder, or use a track's menu to play it next. Search by song, artist or album. Use the locate button to return to the current track. |
| Edit multiple tracks | Open **⋯ → 批量管理** ([batch management](./docs/screenshots/queue-manage.jpg)). Select songs to play next or remove. The current song is protected. You have five seconds to undo a removal. |
| Check the duration | The queue shows the remaining time or, in repeat-one mode, the total duration. Hover on desktop for details. If some durations are missing, look for a remaining track count or a known subtotal. |

### Player and lyrics

![Mini player with track details, playback controls, buffered progress, volume and queue](./docs/screenshots/player-bar.jpg)

- **Real-time spectrum.** With full motion active, the bars in [track details](./docs/screenshots/detail.jpg) respond to the music. The browser analyzes audio locally using the Web Audio API and falls back to a preset animation if the browser or source cannot provide audio data. Analysis stops when playback pauses, the tab is hidden or the bars scroll out of view.
- **Keep listening while browsing.** Playback continues as you navigate inside the app. The progress bar distinguishes played, buffered and unloaded sections. Hover to preview a timestamp and lyric. Click the time on the right to switch between total and remaining time.
- **[Floating player](./docs/screenshots/mini-player.jpg).** On wide screens, collapse the bottom bar and drag the left handle to reposition it. The player snaps to nearby edges. Hover for the title and progress, scroll to adjust volume, or right-click to open the queue or reset the position. Your browser remembers the position and playback session.
- **[Picture-in-picture](./docs/screenshots/picture-player.jpg).** Press `F` to toggle full screen in supported browsers. Desktop browsers with Document Picture-in-Picture support can also open a separate window with synced lyrics, track controls and a seek bar.
- **[Lyric timing](./docs/screenshots/sync.jpg).** Click a lyric to jump to that line. Use **同步** to shift lyrics in half-second steps or reset the offset.
- **[Mobile](./docs/screenshots/mobile-player.jpg).** Switch between lyrics and the [queue](./docs/screenshots/mobile-queue.jpg) below the playback controls. In immersive mode, tap the cover to switch between the record and lyrics.

### Keyboard shortcuts

Press `?` with the player open to see the [shortcut panel](./docs/screenshots/shortcuts.jpg). Playback shortcuts are inactive while typing.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `Space` | Play or pause | `Q` | Show the queue |
| `←` / `→` | Seek back or forward five seconds | `I` | Toggle immersive mode |
| `Shift + ←` / `Shift + →` | Previous or next track | `F` | Toggle full screen |
| `↑` / `↓` | Adjust volume by 5% | `M` | Mute or unmute |
| `S` | Toggle shuffle | `L` | Switch between repeat all and repeat one |
| `H` | Toggle minimal controls in immersive mode. Moving the pointer reveals only the exit button. | `Shift + click` | Select a range of tracks |
| `?` | Show shortcuts | `Esc` | Close the current overlay |

With focus in the queue, press `Ctrl + F` (`⌘ + F` on Mac) to search it. Use `↑` / `↓` to select a track and `Enter` to play it.

### Audio quality and downloads

**Audio quality.** Choose Standard, High, Lossless, Hi-Res, HD Surround, Immersive Surround, Ultra HD Master, Spatial Audio or Dolby Atmos. Actual quality and preview length depend on the track, music account and source. On desktop, hover over the quality badge to see available details such as format, size and duration.

**Audio downloads.** Administrators and [members with download access](#accounts-and-activity) can save audio. By default, single tracks download as audio files and batches as ZIP archives.

- **One track.** Choose a quality on the [track page](./docs/screenshots/detail.jpg) and click 下载音频 or 下载 ZIP. On mobile, tap 下载 first, then choose a format.
- **Multiple tracks.** Click [批量下载](./docs/screenshots/batch.jpg) in the track list, select songs and click 下载所选. To change filenames or ZIP preferences, open 偏好设置 → [下载配置](./docs/screenshots/download-settings.jpg). On mobile, choose 下载与文件.
- **Progress and retries.** Open [下载任务](./docs/screenshots/tasks.jpg) in the upper right or under 更多 on mobile. Check progress or retry failed items there. If you refresh the same tab while signed in to the same account, you can resume valid tasks that the browser remembers. [Watch the download demo](./docs/screenshots/tasks.webp)

**Lyrics.** Signed-in users can export available lyrics without audio download access. Choose LRC or SRT under 偏好设置 → 歌词与渐变. Lyrics without timestamps are saved as TXT.

### Appearance

[Choose a theme](./docs/screenshots/appearance.jpg) or follow your system settings. The six themes are Mist White, Obsidian Black, Midnight Blue, Turquoise, [Classic Cloud Red](./docs/screenshots/cloud-red.jpg) and Crimson Vinyl. Pick a preset accent or choose a custom color.

[Lyric settings (歌词与渐变)](./docs/screenshots/lyrics-settings.jpg) let you show translations on a separate line and preview the karaoke gradient. Select the start and end colors or limit the gradient to the current line. The spectrum bars in the track view use the same gradient.

**[Interface motion (界面动效)](./docs/screenshots/motion-desktop.png)** sits below the six theme cards and above the accent colors. On desktop, click the gear in the upper right and find 外观 in 偏好设置. On [mobile](./docs/screenshots/motion-mobile.png), open 更多 → 偏好设置 → 外观与主题.

The default, 跟随系统, follows your device’s reduced motion preference. The separate switch above the cards controls light and dark colors. You can also select 完整动效 (full), 简约动效 (reduced) or 关闭动效 (off). With full motion, a ripple spreads from the point where you click a theme card. Colors change immediately with reduced or disabled motion, or when the browser lacks the required transition features.

![Switching between Classic Cloud Red and Crimson Vinyl](./docs/screenshots/themes.webp)

Under 偏好设置 → 播放偏好, you can preload the next track’s URL, try standard quality on failure or skip unavailable tracks. For 沉浸播放背景, choose a soft glow (default), static cover colors, the interface theme or a solid color. With full motion, the glow stops moving when you pause playback or hide the tab. Preferences stay in the current browser.

### Accounts and activity

- **Sign-in.** Use an email address and password. The account menu shows your nickname and role. Public registration is disabled. Administrators can add or remove users and reset a regular user's password. A temporary password works once within 30 minutes.
- **Account settings.** Change your nickname, login email or password. Optional [SMTP settings](./DEPLOY.md#邮件服务) enable verification, invitations, password recovery and change notifications.
- **Administration.** Review [seven days of API activity](./docs/screenshots/dashboard.jpg), [manage users](./docs/screenshots/email-users.jpg) and [filter the audit log](./docs/screenshots/audit.jpg). SQLite stores accounts and daily totals. Days follow UTC+8.

| Feature | Guest | Member | Member with download access | Admin |
| --- | :---: | :---: | :---: | :---: |
| Playlist, metadata, lyrics, standard and exhigh APIs | ✓ | ✓ | ✓ | ✓ |
| Web app, search, albums, artists, charts and higher quality | — | ✓ | ✓ | ✓ |
| Single audio files, batch downloads and ZIPs | — | — | ✓ | ✓ |
| User management and statistics | — | — | — | ✓ |

**Grant download access.** Members lack audio download access by default. In 设置中心 → [用户管理](./docs/screenshots/permissions.jpg), open the account’s ••• menu and select 开通歌曲下载 to grant access or 关闭歌曲下载 to revoke it. Refresh the app to update controls and settings. Even administrators cannot retrieve files from another user’s tasks.

[Sign-in](./docs/screenshots/email-login.jpg) · [Account menu](./docs/screenshots/email-menu.jpg) · [Profile](./docs/screenshots/email-profile.jpg) · [Security](./docs/screenshots/email-account.jpg) · [Recovery](./docs/screenshots/email-recover.jpg) · [Mail settings](./docs/screenshots/mail-settings.jpg) · [Mobile mail settings](./docs/screenshots/mail-settings-mobile.jpg)

Under **设置中心 → 邮件服务**, administrators can select a provider, send a test message and save settings without restarting. Verify your email under **账号安全**. The sign-in page shows the recovery link only when recovery is enabled. Invited users follow the email link, enter the invited address and verification code, and set a password.

## Music API and blog integration

Blog players can call `/playlist` (also `/Playlist`) and `/song` (also `/Song_V1`) without signing in. Use GET, form POST or JSON. Choose `standard` (default) or `exhigh`. Public responses can contain playable audio URLs. Download permissions apply to CloudTune’s audio download service.

```bash
curl 'http://127.0.0.1:5000/playlist?id=PLAYLIST_ID'
curl -d 'url=SONG_ID&level=exhigh&type=json' http://127.0.0.1:5000/song
```

Replace `PLAYLIST_ID` with a playlist ID and use a track `id` from `data.playlist.tracks` for `SONG_ID`. With `type=json`, the response includes both `data.url` and `data.lyric`. Skip tracks with an empty URL. A true `data.is_trial` indicates a preview. See the [deployment and upgrade guide](./DEPLOY.md).

## Local development

The frontend uses Vue 3 and TypeScript. Flask serves the app and API, and FFmpeg handles audio processing. You can deploy the app with Docker Compose.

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
