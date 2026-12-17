# CloudTune · 云音

**简体中文** | [English](./README.en.md)

CloudTune 是一款自托管音乐播放器，支持黑胶换片动效、实时频谱和逐字歌词。工作台、账号管理和音乐 API 共用一个端口。

[快速部署](#快速部署) · [播放指南](#从一首歌开始) · [音质与下载](#音质与下载) · [账号权限](#账号与统计) · [博客接入](#音乐-api-与博客接入) · [完整图集](./docs/screenshots/README.md)

![沉浸播放中切换歌曲，旧唱片收回，新封面与唱片依次入场](./docs/screenshots/playback.webp)

[静态预览](./docs/screenshots/immersive.jpg) · [主题水波](#个性化外观) · [逐字歌词和下载任务动图](./docs/screenshots/README.md#动态演示) · 演示使用模拟数据与示例歌词。

| 功能 | 可以做什么 |
| --- | --- |
| 播放与队列 | 从[搜索、歌单或专辑](./docs/screenshots/workbench.jpg)开始，接着听同一位歌手的歌，用[桌面快捷键](#桌面快捷键)控制播放。 |
| 歌词与外观 | 调整歌词时间，选择六套主题、渐变色和动效强度，在[手机端](./docs/screenshots/README.md#手机端)切换封面和歌词。 |
| 下载与管理 | 管理员按账号授权。单曲和批量任务支持进度查看、失败重试和刷新恢复。 |

## 快速部署

推荐使用 Docker Compose。镜像内已包含前端构建产物、Python、Gunicorn 和 FFmpeg。以下命令在仓库根目录使用 Bash 执行。

已有宝塔部署请先阅读[升级说明](./DEPLOY.md#从旧版编排升级)。旧服务名和端口可以保留。

### 1. 准备运行数据

```bash
mkdir -p data downloads
test -f cookie.txt || cp cookie.example.txt cookie.txt
```

参照 [cookie.example.txt](./cookie.example.txt)，在本机编辑 `cookie.txt`，填写自己有权使用的网易云音乐 Cookie。它用于服务端访问音乐服务，和工作台的登录密码相互独立。

### 2. 构建并启动

```bash
export NETEASE_IMAGE=cloudtune:local
docker build -t "$NETEASE_IMAGE" .
docker compose up -d
docker compose ps
curl -i http://127.0.0.1:5000/live
```

返回 `204` 表示服务已启动。首次部署时，打开 [工作台](http://127.0.0.1:5000/)，在服务器的 Compose 目录执行以下命令查看一次性初始化码。

```bash
docker compose logs cloudtune | grep '一次性初始化码'
```

只有全新数据卷首次生成初始化码时才会输出一次。重启不会重复打印，旧日志可能保留已失效的码。不要公开启动日志，能读取有效码的人可以抢先创建管理员。需要确认当前有效码时，直接读取服务器文件。

```sh
docker compose exec cloudtune cat /app/data/setup-code
```

将初始化码填入首次设置页面，设置登录邮箱、昵称和 15–256 个字符的密码。提交成功后自动登录，初始化码失效并删除，初始化入口关闭。已有账号首次升级请用原用户名和密码登录，按提示绑定邮箱。绑定后仅用邮箱登录，原用户名成为可修改的昵称。

初始化码有效期 30 分钟，换码后只从文件读取新码。过期后执行 `docker compose restart cloudtune`，待服务启动后重新读取。不要将初始化码发到聊天、截图或仓库。公网访问前请先配置 HTTPS。

### 镜像选择与管理员密码重置

后续使用本地镜像时，请保持 `NETEASE_IMAGE=cloudtune:local`，可将这项配置写入部署目录的 `.env`。默认镜像 `docker.cnb.cool/acacia_ma/cloudtune:latest` 需要相应的 CNB 制品读取权限。没有权限时，请按上面的步骤本地构建。使用自己的镜像时，将 `NETEASE_IMAGE` 改为对应地址并用 `docker compose pull` 替代本地构建。

**管理员忘记密码**时，优先使用登录页的「忘记密码？」。如果未验证邮箱或邮件服务不可用，可在服务器终端执行以下命令。请核对显示的昵称和脱敏邮箱，按提示输入两次新密码。无需重启容器。详见[管理员应急重置](./DEPLOY.md#管理员应急重置)。

```bash
docker exec -it -u 10001:10001 cloudtune python -m backend.reset_admin
```

### 配置与备份

| 配置 | 用途 |
| --- | --- |
| `NETEASE_IMAGE` | [Compose](./docker-compose.yml) 加载的镜像，未设置时使用文件中的默认 CNB 地址 |
| `./data/setup-code` | 首次初始化时生成，仅供服务器管理员读取 |
| `ACCESS_COOKIE_SECURE` | 本地 HTTP 使用 `false`，通过 HTTPS 对外提供网页时设为 `true` |
| `./cookie.txt` | 服务端音乐 Cookie，替换后重启容器 |
| `./data/` | 账号、会话和统计数据库，升级前请停服备份 |
| `./downloads/` | 下载工作目录 |

可将 [.env.example](./.env.example) 复制为 `.env` 后按需修改。启动前必须准备好 `cookie.txt` 文件，Compose 不会自动创建该路径。默认仅绑定宿主机 `127.0.0.1:5000`。公网部署请使用 HTTPS 反向代理并保留原始 Host。容器启动时会调整挂载文件的权限，随后以非特权用户运行。迁移旧数据、更新镜像及排查权限问题请参阅 [DEPLOY.md](./DEPLOY.md)。

## 从一首歌开始

在工作台按 `Ctrl + K`（Mac 用 `⌘ + K`）聚焦输入框，输入歌名、歌手、网易云音乐分享链接或 ID。也可以从歌单、专辑、歌手或榜单开始。点[搜索结果](./docs/screenshots/search.jpg)里的播放按钮直接试听，点歌名查看[歌曲详情](./docs/screenshots/detail.jpg)、音质和歌词。

搜索时，列表会先显示占位行。点歌名后，如果音源还在解析，你会看到这首歌的黑胶封面、歌手、专辑和正在解析的音质。解析很快时会直接打开详情。返回列表后，页面会恢复原来的滚动位置，并短暂高亮刚才点过的歌曲。

- **最近播放与搜索**　实际播放后，桌面首页可在「示例歌曲」和「最近播放」之间切换。搜索框中可用方向键选择最近搜索，回车提交，Esc 收起。记录保存在当前浏览器。
- **筛选与选歌**　可按版本、歌手筛选搜索结果，点「去重」合并同歌手的同名歌曲。桌面端进入批量下载后，按住 `Shift` 点击第二个复选框可连续勾选，也可点「反选」或「加入队列」。点击已入队的对勾可定位歌曲。

进入**沉浸播放**，黑胶会从封套里滑出，暂停时收回。按 `Q` 打开右侧队列，选歌时仍能看到同步歌词。完整动效下，切歌会更换封套与唱片，即使两首歌共用封面也会触发。如果专辑封面加载失败，播放器会尝试备用图片地址，仍无法加载时显示默认封套。

![黑胶绯红主题下的沉浸播放，右侧展开智能续播队列](./docs/screenshots/queue.jpg)

### 管理播放队列

**队列来源决定接下来有哪些歌，播放模式决定按什么顺序听。** 例如，搜索一首歌后想接着听同一位歌手，可以选择「同歌手续播」。想打乱这些歌的顺序，再用播放模式按钮切到「随机播放」。

| 想做什么 | 如何操作 |
| --- | --- |
| 切换续播来源 | 打开队列，点顶部的[来源名称](./docs/screenshots/continuation.jpg)。单曲默认按同歌手热门歌曲续播。也可以选择「仅播放当前队列」，从搜索结果进入时还可选「按搜索结果播放」。歌单和专辑默认保留原顺序。 |
| 切换播放模式 | 在详情页、沉浸页或迷你播放器点同一个模式按钮，依次切换列表循环、单曲循环和随机播放。 |
| 调整顺序 | 拖动歌曲排序，或通过歌曲菜单指定下一首。点放大镜按歌名、歌手或专辑搜索，点定位按钮回到当前歌曲。 |
| 批量整理 | 打开队列右上角的「⋯ → [批量管理](./docs/screenshots/queue-manage.jpg)」，勾选后点「接下来播放」或「移除」。当前歌曲受保护，移除后有 5 秒可以撤销。 |
| 查看还要播多久 | 队列顶部显示本轮剩余时间，单曲循环时显示总时长。桌面端悬停可查看详情。时长数据不全时，可查看剩余首数或已知时长。 |

### 播放器与歌词

![迷你播放器，左侧显示曲目，中间是播放控制和缓冲进度，右侧是音量和队列](./docs/screenshots/player-bar.jpg)

- **实时频谱**　在完整动效下，[歌曲详情](./docs/screenshots/detail.jpg)中的频谱柱会随音乐变化。浏览器通过 Web Audio API 在本地分析音频。浏览器或音源不支持分析时，播放器会使用预设动画。暂停播放、切到后台或将频谱滚出屏幕时，实时分析会停止。
- **边听边浏览**　在工作台内切换页面时，底部播放器继续播放。进度条区分已播放、已缓冲和未加载的部分。悬停预览时间和对应歌词，点击右端时间切换总时长与剩余时间。
- **[悬浮播放器](./docs/screenshots/mini-player.jpg)**　在宽屏桌面收起底栏，拖动左侧手柄调整位置，靠近边缘自动吸附。悬停查看曲名和进度，滚轮调音量，右键打开队列或恢复默认位置。位置和播放现场保存在当前浏览器。
- **[全屏与画中画](./docs/screenshots/README.md#画中画)**　在支持全屏的浏览器中，按 `F` 切换全屏。支持文档画中画的桌面浏览器还会显示画中画按钮，打开独立小窗后可查看同步歌词、切歌和拖动进度。
- **[歌词校准](./docs/screenshots/sync.jpg)**　点击歌词跳到对应位置。人声和字幕不同步时，点「同步」按 0.5 秒提前或延后，也可以一键重置。
- **[手机端](./docs/screenshots/README.md#手机端)**　在播放控件下切换歌词和队列，在沉浸播放中轻点封面可切换唱片和歌词。

### 桌面快捷键

播放器打开后按 `?` 查看[快捷键面板](./docs/screenshots/shortcuts.jpg)。输入文字时，播放快捷键不会触发。

| 按键 | 操作 | 按键 | 操作 |
| --- | --- | --- | --- |
| `空格` | 播放或暂停 | `Q` | 查看播放队列 |
| `←` / `→` | 快退或快进 5 秒 | `I` | 进入或退出沉浸播放 |
| `Shift + ←` / `Shift + →` | 上一首或下一首 | `F` | 切换全屏 |
| `↑` / `↓` | 音量增减 5% | `M` | 静音或恢复 |
| `S` | 切换随机播放 | `L` | 切换列表循环与单曲循环 |
| `H` | 沉浸页切换纯净模式，移动鼠标仅显示退出纯净模式按钮 | `Shift + 点击` | 连续勾选曲目 |
| `?` | 查看快捷键 | `Esc` | 关闭当前浮层 |

焦点在播放队列中时，按 `Ctrl + F`（Mac 用 `⌘ + F`）搜索队列，用 `↑` / `↓` 选歌，按 `Enter` 播放。

### 音质与下载

**音质**　可选标准、极高、无损、Hi-Res、高清环绕声、沉浸环绕声、超清母带、臻音全景声和杜比全景声。实际音质和试听时长取决于曲目、音乐账号权限和音源。桌面端可将鼠标悬停在音质标签上查看格式、大小和时长等信息。

**下载音频**　管理员和[已获授权的账号](#账号与统计)可以下载音频。默认单曲保存为音频文件，批量下载打包为 ZIP。

- **单曲**　在[歌曲详情](./docs/screenshots/detail.jpg)选择音质，点击「下载音频」或「下载 ZIP」。手机端先点「下载」，再选格式。
- **批量**　在曲目列表点「[批量下载](./docs/screenshots/batch.jpg)」，勾选歌曲后点「下载所选」。文件名和打包方式可在「偏好设置 → [下载配置](./docs/screenshots/download-settings.jpg)」修改，手机端对应「下载与文件」。
- **进度与重试**　打开右上角的「[下载任务](./docs/screenshots/tasks.jpg)」查看进度或重试失败项。手机端从「更多」进入。用同一账号刷新原标签页时，如果浏览器保留了任务记录，就能恢复仍有效的任务。[查看下载演示](./docs/screenshots/tasks.webp)

**歌词**　歌曲有歌词时，登录用户可单独导出，无需音频下载权限。在「偏好设置 → 歌词与渐变」中选 LRC 或 SRT。没有时间轴的歌词保存为 TXT。

### 个性化外观

[外观设置](./docs/screenshots/appearance.jpg)提供云雾白、曜石黑、午夜蓝、松石绿、[经典云红](./docs/screenshots/cloud-red.jpg)和黑胶绯红六套主题，也可跟随系统。强调色支持预设和自定义取色。

在[歌词与渐变](./docs/screenshots/lyrics-settings.jpg)中，可让原文和翻译分两行显示，也可以自定义 KTV 渐变的起止色并实时预览。开启「聚焦歌词」后，只有当前句显示渐变。歌曲详情中的频谱柱也会使用这组渐变色。

**[界面动效](./docs/screenshots/motion-desktop.png)** 位于六张主题卡片下方、强调色上方。电脑端点右上角齿轮，进入「偏好设置 → 外观」。[手机端](./docs/screenshots/motion-mobile.png)点「更多 → 偏好设置 → 外观与主题」。

动效默认跟随系统的「减少动态效果」设置。主题区右上角的「跟随系统」开关只控制深浅配色。也可以手动选择「完整动效」「简约动效」或「关闭动效」。使用完整动效时，点击主题卡片会从点击位置展开水波。简约动效、关闭动效或浏览器不支持所需过渡效果时，配色直接切换。

![从经典云红切换到黑胶绯红，再切回浅色](./docs/screenshots/themes.webp)

在「偏好设置 → 播放偏好」中可开启下一首预解析、播放失败时尝试标准音质和跳过无法播放的歌曲。在「沉浸播放背景」中，可选柔和流光（默认）、静态封面氛围、跟随界面主题或纯色背景。完整动效下，流光会在暂停播放或切到后台后停止。偏好保存在当前浏览器。

### 账号与统计

- **工作台**使用邮箱和密码登录。点右上角账号菜单可查看昵称和角色。工作台不提供公开注册。管理员可添加或删除普通用户、重置普通用户密码。重置生成的临时密码有效期为 30 分钟，仅可登录一次。
- **个人资料与账号安全**支持修改昵称、更换登录邮箱及修改密码。可选的 [SMTP 邮件服务](./DEPLOY.md#邮件服务) 提供邮箱验证、邀请、密码找回和改密通知。
- **设置中心**为管理员提供[近 7 天的接口调用趋势](./docs/screenshots/dashboard.jpg)、[用户管理](./docs/screenshots/email-users.jpg)和[可筛选的操作记录](./docs/screenshots/audit.jpg)。每日统计按 UTC+8 汇总，账号和每日统计保存在 SQLite 中。

| 功能 | 匿名访客 | 普通账号 | 已获下载授权 | 管理员 |
| --- | :---: | :---: | :---: | :---: |
| 歌单、歌曲信息、歌词、标准与极高音质 API | ✓ | ✓ | ✓ | ✓ |
| 工作台、搜索、专辑、歌手、榜单和更高音质 | — | ✓ | ✓ | ✓ |
| 单曲音频、批量下载和 ZIP | — | — | ✓ | ✓ |
| 用户管理与统计 | — | — | — | ✓ |

**开通歌曲下载**　管理员进入「设置中心 → [用户管理](./docs/screenshots/permissions.jpg)」，点击账号旁的「•••」，选择「开通歌曲下载」或「关闭歌曲下载」。普通账号默认没有音频下载权限。刷新工作台后，下载入口和相关设置随权限显示或隐藏。只有任务创建者能领取文件，管理员也不能代领。

[邮箱登录](./docs/screenshots/email-login.jpg) · [账号菜单](./docs/screenshots/email-menu.jpg) · [个人资料](./docs/screenshots/email-profile.jpg) · [账号安全](./docs/screenshots/email-account.jpg) · [找回密码](./docs/screenshots/email-recover.jpg) · [邮件服务](./docs/screenshots/mail-settings.jpg) · [手机端邮件服务](./docs/screenshots/mail-settings-mobile.jpg)

管理员可在「设置中心 → 邮件服务」选择服务商、发送测试邮件并保存配置，无需重启。首次启用后，请到「账号安全」验证自己的邮箱。

登录页仅在启用密码找回功能后显示找回入口。启用邮件邀请后，受邀用户通过邮件链接打开激活页，输入受邀邮箱和验证码，自行设置密码。

## 音乐 API 与博客接入

博客播放器可以匿名调用 `/playlist`（兼容 `/Playlist`）和 `/song`（兼容 `/Song_V1`）。支持 GET、POST 表单和 JSON。歌曲音质可选 `standard`（默认）或 `exhigh`。匿名响应可能包含可播放的音源地址，下载授权只控制工作台的音频下载服务。

```bash
curl 'http://127.0.0.1:5000/playlist?id=PLAYLIST_ID'
curl -d 'url=SONG_ID&level=exhigh&type=json' http://127.0.0.1:5000/song
```

先把 `PLAYLIST_ID` 换成歌单 ID，再从 `data.playlist.tracks` 选择一首歌，把它的 `id` 填入 `SONG_ID`。示例中的 `type=json` 会同时返回音源地址 `data.url` 和歌词 `data.lyric`。地址为空时跳过该曲目，`data.is_trial` 为 `true` 时仅提供试听。详见[部署、升级与代理配置](./DEPLOY.md)。

## 本地开发

前端使用 Vue 3 和 TypeScript，后端使用 Flask。FFmpeg 负责音频处理，生产环境可用 Docker Compose 部署。

环境建议使用 Python 3.13、[Node.js 24.16.0](./.nvmrc) 和 FFmpeg。先按上文准备 `cookie.txt`。在 Windows PowerShell 中，从仓库根目录运行以下命令即可使用单端口预览。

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

首次启动时，另开 PowerShell，在项目根目录执行 `Get-Content .\data\setup-code` 查看初始化码。打开 [本地预览](http://127.0.0.1:5109/)。Flask 从 `frontend/dist/` 加载前端，修改 Vue 代码后需要重新构建。需要热更新时，将上面的 Flask 端口改为 `5000`，在另一个终端进入 `frontend/` 运行 `npm run dev`，访问 Vite 输出的地址。

### 测试与发布

```bash
python -m pytest -q
cd frontend
npm run test -- --run
npm run build
```

[CNB 流水线](./.cnb.yml) 构建 `linux/amd64` 和 `linux/arm64` 镜像。推送至 `main` 发布 `main` 和 `latest`，推送稳定版本标签（如 `v1.2.3`）发布 `1.2.3` 和 `1.2`。

文档截图位于 [docs/screenshots](./docs/screenshots/)，与 README 一起提交即可在 GitHub、CNB 或本地查看。提交前检查 `git status --short`，不要提交真实 Cookie、密码、`.env`、数据库或下载文件。

## 致谢与使用说明

CloudTune 由 Acacia_Ma 基于 [Suxiaoqinx/Netease_url](https://github.com/Suxiaoqinx/Netease_url) 二次开发。感谢原作者 Suxiaoqinx 提供核心音乐解析引擎。上游代码的版权声明和许可见 [Netease_url MIT 许可证](./third_party/Netease_url/LICENSE)。

截图中的专辑封面、歌曲及歌词归各自权利人所有。

仅供个人学习和研究使用，请遵守相关法律法规及版权规定。
