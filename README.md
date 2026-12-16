# CloudTune · 云音

**简体中文** | [English](./README.en.md)

CloudTune · 云音是一款自托管音乐平台，以 [Suxiaoqinx/Netease_url](https://github.com/Suxiaoqinx/Netease_url) 为底层音乐解析引擎，支持沉浸式黑胶播放、动态歌词、智能续播和多音质下载。

输入歌名、歌手、网易云音乐分享链接或 ID 即可搜索和试听，也可以批量保存音频和歌词。项目采用 **Vue 3 + TypeScript + Flask** 构建，工作台、账号管理和音乐 API 共用一个端口。

[快速部署](#快速部署) · [桌面快捷键](#桌面快捷键) · [完整图集（27 张）](./docs/screenshots/README.md) · [本地开发](#本地开发) · [部署与升级指南](./DEPLOY.md)

![午夜蓝主题首页，智能输入框下方是六张黑胶唱片卡片](./docs/screenshots/workbench.jpg)

## 从一首歌开始

按 `Ctrl + K` 聚焦输入框，输入歌名、歌手、网易云音乐分享链接或 ID。也可以从歌单、专辑、歌手或榜单开始。点[搜索结果](./docs/screenshots/search.jpg)里的播放按钮直接试听，点歌名查看[歌曲详情](./docs/screenshots/detail.jpg)、音质和歌词。

- **最近播放与搜索**　实际播放后，桌面首页可在「示例歌曲」和「最近播放」之间切换。搜索框中可用方向键选择最近搜索，回车提交，Esc 收起。记录保存在当前浏览器。
- **筛选与选歌**　按版本、歌手筛选当前结果，合并同歌手的同名歌曲。批量选择时按住 `Shift` 点击另一首的复选框可选中连续区间，也可反选。筛选结果、勾选曲目、整张专辑或歌单均可去重加入当前队列。点击已入队的对勾可定位歌曲。
- **下载任务**　右上角可查看单曲与批量任务，重试失败项或继续分包。站内切页不会停止下载，刷新当前标签页后自动恢复有效任务。「已发起下载」表示已交给浏览器，请在浏览器下载记录中确认文件是否保存成功。

进入**沉浸播放**，黑胶会从封套里滑出，暂停时收回。按 `Q` 打开右侧队列，选歌时仍能看到同步歌词。

![黑胶绯红主题下的沉浸播放，右侧展开智能续播队列](./docs/screenshots/queue.jpg)

> 新版播放器截图使用本地演示数据，歌词、曲目时长和缓冲进度仅用于展示界面。[查看全部截图](./docs/screenshots/README.md)

### 管理播放队列

**队列来源决定接下来有哪些歌，播放模式决定按什么顺序听。** 例如，搜索一首歌后想接着听同一位歌手，可以选择「同歌手续播」。想打乱这些歌的顺序，再用播放模式按钮切到「随机播放」。

| 想做什么 | 如何操作 |
| --- | --- |
| 切换续播来源 | 打开队列，点顶部的[来源名称](./docs/screenshots/continuation.jpg)。单曲默认按同歌手热门歌曲续播，也可选择按搜索结果播放，或仅播放当前队列。歌单和专辑默认保留原顺序。 |
| 切换播放模式 | 在详情页、沉浸页或迷你播放器点同一个模式按钮，依次切换列表循环、单曲循环和随机播放。 |
| 调整顺序 | 拖动歌曲排序，或通过歌曲菜单指定下一首。点放大镜按歌名、歌手或专辑搜索，点定位按钮回到当前歌曲。 |
| 批量整理 | 打开队列右上角的「⋯ → [批量管理](./docs/screenshots/queue-manage.jpg)」，勾选后点「接下来播放」或「移除」。当前歌曲受保护，移除后有 5 秒可以撤销。 |
| 查看还要播多久 | 队列顶部显示总时长和本轮剩余时间，悬停查看精确秒数。单曲循环只显示总时长。数据不全时会标出已知时长和缺少时长的歌曲数。 |

### 播放器与歌词

![迷你播放器，左侧显示曲目，中间是播放控制和缓冲进度，右侧是音量和队列](./docs/screenshots/player-bar.jpg)

- **边听边浏览**　在工作台内切换页面时，底部播放器继续播放。进度条区分已播放、已缓冲和未加载的部分。悬停预览时间和对应歌词，点击右端时间切换总时长与剩余时间。
- **[悬浮播放器](./docs/screenshots/mini-player.jpg)**　在宽屏桌面收起底栏，拖动左侧手柄调整位置，靠近边缘自动吸附。悬停查看曲名和进度，滚轮调音量，右键打开队列或恢复默认位置。位置和播放现场保存在当前浏览器。
- **[全屏与画中画](./docs/screenshots/README.md#画中画)**　在沉浸页按 `F` 切换全屏。支持文档画中画的桌面浏览器还会显示画中画按钮，打开独立小窗后可查看同步歌词、切歌和拖动进度。
- **[歌词校准](./docs/screenshots/sync.jpg)**　点击歌词跳到对应位置。人声和字幕不同步时，点「同步」按 0.5 秒提前或延后，也可以一键重置。
- **[手机端](./docs/screenshots/README.md#手机端)**　在播放控件下切换歌词和队列，打开队列时自动定位当前歌曲。

### 桌面快捷键

播放器打开后按 `?` 查看[快捷键面板](./docs/screenshots/shortcuts.jpg)。输入文字时，播放快捷键不会触发。

| 按键 | 操作 | 按键 | 操作 |
| --- | --- | --- | --- |
| `空格` | 播放或暂停 | `Q` | 展开或收起队列 |
| `←` / `→` | 快退或快进 5 秒 | `I` | 进入或退出沉浸播放 |
| `Shift + ←` / `Shift + →` | 上一首或下一首 | `F` | 切换全屏 |
| `↑` / `↓` | 音量增减 5% | `M` | 静音或恢复 |
| `S` | 切换随机播放 | `L` | 切换循环模式 |
| `H` | 沉浸页切换纯净模式，移动鼠标仅显示退出纯净模式按钮 | `Shift + 点击` | 连续勾选曲目 |
| `?` | 查看快捷键 | `Esc` | 关闭当前浮层 |

### 音质与下载

| 功能 | 支持内容 |
| --- | --- |
| 音质选择 | 标准、极高、无损、Hi-Res、高清环绕声、沉浸环绕声、超清母带、臻音全景声、杜比全景声 |
| 播放策略 | 可选下一首地址预解析、播放失败时回退标准音质、跳过不可用歌曲 |
| 下载方式 | 单曲下载、[勾选多首批量下载](./docs/screenshots/batch.jpg)、音频或 ZIP 打包、失败项重试 |
| 文件管理 | [文件命名预览](./docs/screenshots/download-settings.jpg)，可选写入歌名、歌手、专辑、封面、歌词和日期等元数据 |
| 歌词导出 | 有时间轴时可选 LRC 或 SRT，纯文本歌词导出为 TXT |

Docker 版的单曲和批量音频下载均由服务器中转。关闭元数据只会跳过标签写入。网页通过 `POST /download` 提交 `format=task`，再用返回的 `task_id` 和 `action=status` 查询进度，准备好后用 `action=read` 和字节偏移 `offset` 续传，浏览器收齐后以 `action=complete` 通知服务器清理文件。未确认的成品在准备完成或最后一次传输结束后保留 10 分钟。临时网络错误会自动重试，单曲可手动继续有效任务。单曲 ZIP 默认关闭，已保存的设置优先。

刷新恢复限同一账号、同一标签页。任务标识保存在 sessionStorage，已接收的音频临时分块保存在 IndexedDB，正常结束时移除，遗留超过一天的分块会在下次打开缓存时清理。存储受限时可能需要从头接收文件或重新提交。关闭标签页后不会在后台自动保存。逐首下载会跳过已发起保存的歌曲，批量 ZIP 会从缓存重建尚未保存的压缩包。

任务保存在单个 Gunicorn 工作进程中，最多同时处理 2 首，排队和待领取等任务合计上限为 12 个。请保持默认单进程部署，服务重启后需重新提交。旧客户端仍可使用同步文件接口。

悬停在音质标签上，可查看实际播放音质、格式、文件大小和时长等可用信息。实际音质、试听时长和可下载内容取决于曲目、账号权限和音源可用性。部分高规格音频需要兼容的播放器。

### 个性化外观

[外观设置](./docs/screenshots/appearance.jpg)提供云雾白、曜石黑、午夜蓝、松石绿、[经典云红](./docs/screenshots/cloud-red.jpg)和黑胶绯红六套主题，也可跟随系统。强调色支持预设和自定义取色。

在[歌词与播放设置](./docs/screenshots/lyrics-settings.jpg)中，可选择双行歌词、自定义 KTV 渐变的起止色并实时预览。开启「聚焦歌词」后，只有当前句显示渐变。播放波形沿用歌词配色。

「偏好设置 → 外观 → 界面动效」默认跟随系统，也可选择完整、简约或关闭。完整动效下，点击主题按钮会从点击位置展开水波。浏览器不支持视图过渡时直接切换配色。下载速度和预计剩余时间按服务器准备、浏览器接收两个阶段分别估算。

[沉浸播放](./docs/screenshots/immersive.jpg)默认使用柔和流光，暂停或切到后台时停止流动。偏好设置还提供静态封面氛围、跟随界面主题和纯色背景。设置保存在当前浏览器。

### 账号与统计

- **工作台**使用邮箱和密码登录，右上角只展示昵称和角色。公开注册始终关闭。管理员可添加和删除用户、重置普通用户密码。临时密码有效期 30 分钟，仅可登录一次。
- **个人资料与账号安全**支持修改昵称、更换登录邮箱及修改密码。可选的 [SMTP 邮件服务](./DEPLOY.md#邮件服务) 提供邮箱验证、邀请、密码找回和改密通知。
- **设置中心**提供[近 7 天的接口调用趋势](./docs/screenshots/dashboard.jpg)、[用户管理](./docs/screenshots/email-users.jpg)和[可筛选的操作记录](./docs/screenshots/audit.jpg)。每日统计按 UTC+8 汇总，账号和每日统计保存在 SQLite 中。
- **音乐 API** 匿名访客可使用 `/song`、`/Song_V1` 获取标准或极高音质、歌曲信息和歌词，也可通过 `/playlist`、`/Playlist` 获取歌单。搜索、专辑、歌手、榜单、更高音质需要登录。歌曲下载默认仅管理员可用，新旧普通账号均需在「用户管理」中通过账号旁的「•••」开通歌曲下载，也可随时关闭。刷新工作台可更新按钮，服务端每次请求均校验权限。下载任务仅创建账号可查询、续传和领取，管理员也不能领取他人的文件。

[邮箱登录](./docs/screenshots/email-login.jpg) · [账号菜单](./docs/screenshots/email-menu.jpg) · [个人资料](./docs/screenshots/email-profile.jpg) · [账号安全](./docs/screenshots/email-account.jpg) · [找回密码](./docs/screenshots/email-recover.jpg) · [邮件服务](./docs/screenshots/mail-settings.jpg) · [手机端邮件服务](./docs/screenshots/mail-settings-mobile.jpg)

管理员可在「设置中心 → 邮件服务」选择服务商、发送测试邮件并保存配置，无需重启。首次启用后，请到「账号安全」验证自己的邮箱。

以上截图使用演示账号，邮件设置为首次配置状态。未启用时，登录页隐藏密码找回入口。邀请激活入口仅随邀请邮件提供。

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

后续使用本地镜像时，请保持 `NETEASE_IMAGE=cloudtune:local`，可将这项配置写入部署目录的 `.env`。默认镜像 `docker.cnb.cool/acacia_ma/cloudtune:latest` 需要相应的 CNB 制品读取权限。没有权限时，请按上面的步骤本地构建。使用自己的镜像时，将 `NETEASE_IMAGE` 改为对应地址并用 `docker compose pull` 替代本地构建。

**管理员忘记密码**时，优先使用登录页的「忘记密码？」。如果未验证邮箱或邮件服务不可用，可在服务器终端执行以下命令。请核对显示的昵称和脱敏邮箱，按提示输入两次新密码。无需重启容器。详见[管理员应急重置](./DEPLOY.md#管理员应急重置)。

```bash
docker exec -it -u 10001:10001 cloudtune python -m backend.reset_admin
```

### 3. 配置与备份

| 配置 | 用途 |
| --- | --- |
| `NETEASE_IMAGE` | [Compose](./docker-compose.yml) 加载的镜像，未设置时使用文件中的默认 CNB 地址 |
| `./data/setup-code` | 首次初始化时生成，仅供服务器管理员读取 |
| `ACCESS_COOKIE_SECURE` | 本地 HTTP 使用 `false`，通过 HTTPS 对外提供网页时设为 `true` |
| `./cookie.txt` | 服务端音乐 Cookie，替换后重启容器 |
| `./data/` | 账号、会话和统计数据库，升级前请停服备份 |
| `./downloads/` | 下载工作目录 |

可将 [.env.example](./.env.example) 复制为 `.env` 后按需修改。启动前必须准备好 `cookie.txt` 文件，Compose 不会自动创建该路径。默认仅绑定宿主机 `127.0.0.1:5000`。公网部署请使用 HTTPS 反向代理并保留原始 Host。容器启动时会调整挂载文件的权限，随后以非特权用户运行。迁移旧数据、更新镜像及排查权限问题请参阅 [DEPLOY.md](./DEPLOY.md)。

## 本地开发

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
