# Deployment

This repository builds one multi-platform image for `linux/amd64` and `linux/arm64`. Node is used only in the build stage; the runtime contains Python 3.13, Gunicorn, FFmpeg, and the Vite output. Flask listens on port 5000 and serves both the UI and API.

## CNB repository and publishing

1. Create a CNB repository for this project and push the branch to it. Use a credential helper or a prompt for the access token; do not put tokens in remote URLs, scripts, or repository files.
2. The repository's `.cnb.yml` uses CNB's Docker service and registry variables. A push to `main` publishes `main` and `latest`. Pushing a stable Git tag such as `v1.2.3` publishes `1.2.3` and the compatible minor tag `1.2`.
3. The image path is `docker.cnb.cool/${CNB_REPO_SLUG_LOWERCASE}`. Replace the example image in `docker-compose.yml` with the full path shown by the CNB artifact registry.
4. Check that the CNB repository allows builds for the intended push and tag events. The pipeline builds both supported architectures and pushes a multi-platform manifest.

## Server setup

Keep `docker-compose.yml` and `cookie.txt` in a deployment directory outside the source checkout. The image starts its entrypoint as root only long enough to normalize the bind-mount permissions, then runs Gunicorn as UID/GID `10001:10001`. Create the Cookie file and downloads directory before starting:

```sh
mkdir -p downloads data
touch cookie.txt
```

Put a Cookie you are authorized to use in `cookie.txt` using your server's text editor. On each container start, the entrypoint sets the Cookie file to owner `root`, group `10001`, and mode `0440`, then assigns the data and downloads directories and known application files to `10001:10001`. This allows the application to read the Cookie without being able to change it. The Cookie bind mount must be writable for the short root initialization step. After replacing the Cookie file, restart the container so the entrypoint reapplies its owner and mode.

Set `NETEASE_IMAGE` to the published image. Then start the service:

```sh
docker compose pull
docker compose up -d
docker compose ps
docker compose logs -f cloudtune
```

Compose mounts `cookie.txt` at `/app/cookie.txt` and mounts the download workspace from `./downloads` at `/app/downloads`. Both mounts survive container replacement. In-memory tasks do not. The server removes temporary files after receipt or expiry. If the registry requires authentication, sign in to `docker.cnb.cool` on the server with a CNB account and access token before pulling; do not store the token in this repository.

The service binds to host loopback at `127.0.0.1:5000` by default. Check `http://127.0.0.1:5000/live` from the server (HTTP 204). Detailed `/health` requires an administrator session. Direct access is local-only. For public use, put a TLS-terminating reverse proxy in front of the service and configure its upstream as `http://127.0.0.1:5000`; do not expose port 5000 directly to the internet. The workbench requires login; music API routes accept direct calls. To use another local host port, change the left host-port value while retaining the `127.0.0.1` bind address.

## 从旧版编排升级

已有宝塔编排可以保留原服务名、容器名、端口和数据卷，仅将 `image` 改为 `docker.cnb.cool/acacia_ma/cloudtune:latest`。若镜像为私有，请先用具有新制品拉取权限的账号登录。确认拉取成功后再重建容器。以下示例使用新部署的名称 `cloudtune`，旧部署执行命令时请替换为原名称 `netease-url-vue`。在原编排目录操作，先备份 `cookie.txt`、`data/` 和 `downloads/`（含隐藏文件）。不要让新旧容器同时写入同一数据库。

## Upgrades and rollback

To upgrade a deployment tracking `latest`, pull and recreate the service:

```sh
docker compose pull
docker compose up -d
```

For a controlled release, set the image to an immutable version tag such as `:1.2.3` before running those commands. To roll back, change the image to the previous known-good version tag and run `docker compose pull` followed by `docker compose up -d`. These operations preserve the `cookie.txt`, `data/` and `downloads/` bind mounts. Back up the deployment directory and downloads before host maintenance; do not remove these data paths when replacing the service.

Use `docker compose logs -f` to follow logs. Compose rotates container logs at 10 MB per file and retains three files.

## Local code-only checks

These checks run the application code and frontend toolchain without building or starting a container. From the repository root:

```sh
python -m pytest -q
cd frontend
npm ci
npm run test -- --run
npm run build
```

For a local Flask and Vite development session, see [README.md](README.md). Docker image builds and runtime checks are intentionally handled by the CNB pipeline and deployment host.

## 工作台登录与音乐接口

在 docker-compose.yml 同目录的本机 .env 设置访问控制，重新创建服务后生效。Compose 默认使用已发布的镜像，本次源码改动需要先构建包含改动的新镜像。

```dotenv
ACCESS_COOKIE_SECURE=true
```

### 首次初始化

首次启动后，在服务器的 Compose 目录执行以下命令查看初始化码。

```sh
docker compose logs cloudtune | grep '一次性初始化码'
```

只有全新数据卷首次生成初始化码时才会输出一次。重启不会重复打印，旧日志可能保留已失效的码。不要公开启动日志，能读取有效码的人可以抢先创建管理员。需要确认当前有效码时，直接读取服务器文件。

```sh
docker compose exec cloudtune cat /app/data/setup-code
```

- 打开工作台，粘贴初始化码，自行设置登录邮箱、管理员昵称和 15–256 个字符的密码。仅首次设置需要此码。成功后自动登录并关闭初始化入口，公开注册始终关闭。后续账号由管理员在「用户管理」添加和删除。
- 初始化码有效期 30 分钟。过期后运行 `docker compose restart cloudtune` 并重新读取。若需提前作废，删除宿主机 `./data/setup-code` 后重启。未过期且文件存在时重启不会更换。初始化提交每个来源地址每 15 分钟最多 5 次。
- 旧账号首次登录用原用户名和密码，在「账号安全」绑定邮箱。已有临时密码的用户先按提示改密。此后仅邮箱可登录，昵称可修改，账号 ID、角色和历史记录标识均保留。请从旧版配置移除 `ACCESS_PASSWORD`，它不再生效。完整备份 `data/`（包括隐藏文件）。若已有部署意外出现创建管理员页面，请先核对挂载并恢复正确的数据卷。全新空卷会被识别为新部署。
- 使用支持 `bind.create_host_path` 的 Docker Compose v2。必须先创建 `cookie.txt` 普通文件，缺失时 Compose 会拒绝启动。
- 登录与改密时校验当前密码的失败次数共享计数，按账号和连接来源地址分别限制，每 15 分钟最多 5 次和 20 次；冷却期间返回 HTTP 429 和 Retry-After。计数持久化到 SQLite。反向代理后使用服务直接看到的地址，不信任客户端自报 IP。
- 管理员可以为普通用户重置密码。原密码及所有旧会话立即失效，临时密码只展示在生成结果页，30 分钟内可登录一次。用户必须设置自己的密码才能进入工作台。如果首次登录后退出或关闭并丢失会话，请管理员重新生成。
- 会话在服务器端记录，有效期 12 小时。退出会注销当前会话，修改密码会注销该账号所有旧会话。公网 HTTPS 部署设置 ACCESS_COOKIE_SECURE=true，本地 HTTP 使用 false。
- 匿名播放保留 `/Song_V1` 和 `/song` 的歌曲信息、歌词、`standard`、`exhigh`，未指定音质时默认 `standard`。歌单可用 `/Playlist` 或 `/playlist`。保留 GET、POST、表单、JSON 和跨域预检，博客后端无需发送 Origin 或登录凭据。匿名解析仍会返回可播放的音源地址。
- 其他音乐业务接口包括新旧下载路径均要求工作台登录，未登录返回 HTTP 401 和 `X-Music-Login: required`。私有接口收到 Origin 时校验主机，反代请保留原始 Host（含非默认端口）。统计、详细健康信息和 API 服务信息仅管理员可访问。
- 单曲、批量、ZIP 和旧版同步音频下载默认仅管理员可用。新旧普通账号都需要管理员在「设置中心 → [用户管理](./docs/screenshots/permissions.jpg) → •••」中开通歌曲下载。撤销后，下次请求即重新校验权限，刷新工作台后隐藏相关入口。已登录但未授权返回 HTTP 403。
- 下载任务只属于创建账号。重新登录原账号并保有下载权限时，可在有效期内继续领取。已获授权的其他账号（含管理员）访问他人的任务与访问过期任务一样返回 HTTP 410。
- 设置中心的每日调用按 UTC+8 汇总在数据卷 ./data/.usage.sqlite3，服务重启后继续累计。首次启用前的日期显示「未采集」。
- 升级时请同时更新 Compose，挂载 ./data:/app/data 并设置 DATA_DIR=/app/data。停止旧服务再启动新版；首次启动会复制旧 downloads/.usage.sqlite3（包括账号及统计），已有目标数据库优先。确认账号和统计正常后将旧库移到私有备份位置，避免以后误恢复过期密码。迁移后请在停服时备份 data 目录及 cookie.txt；回滚旧版前应把最新数据库恢复到旧版使用的位置。
- 反向代理应保留对外 Host（含非默认端口）。生产版 Flask 同时提供页面和 API，容器健康检查同时验证 /live 和账号数据库。当前 Compose 为单 worker；默认会话签名密钥在进程重启时轮换。

### 下载任务与带宽

- 保持单个 Gunicorn 工作进程。最多同时处理 2 首，含排队、处理和待领取在内最多 12 个任务。升级前先等传输结束，重启会清空内存任务，即使挂载了 `./downloads/` 也要重新提交。
- 浏览器确认收齐后通知服务端清理成品。未确认时，准备完成或最后一次传输结束后保留 10 分钟。批量 ZIP 在浏览器中组装。
- 「服务器下载音频」显示音源到服务器的速度。「接收文件」显示浏览器收取成品的速度。排查后者时，对照同一时段的服务器出口流量、反向代理和 CDN 限速配置。多位用户共享出口，单次读数无法确定瓶颈。
- 反代需保留 `POST /download` 的请求体和会话 Cookie，避免缓存任务响应。给大文件传输预留足够时间。

### 宝塔权限与健康检查

使用独立的 `data` 和 `downloads` 目录。启动时容器将这两个目录设置为 `10001:10001`、`0700`，数据库及其日志、初始化标记、初始化码、邮件密钥和匹配命名规则的音频缓存设置为 `0600`。不会递归修改其他目录。Cookie 文件由 root 持有，应用组只读，权限为 `0440`。请勿在宝塔里统一将目录改为 `600`，目录需要执行权限才能进入。

以下示例适用于旧容器名和宿主机端口 14359。新部署请按实际名称和端口替换。

```sh
docker inspect --format '{{.State.Health.Status}}' netease-url-vue
docker exec -u 10001:10001 netease-url-vue python -I /app/backend/runtime_storage.py health
curl -I http://127.0.0.1:14359/
```

- `/live` 返回 204 只说明进程能应答。容器还会用应用账号打开已有数据库，检查账号及会话表，尝试取得写锁后立即回滚。未登录访问首页通常返回 302 并跳转登录。
- 运行中账号库不可用时，网页返回 503。可用页面编号在容器日志中查找原因。启动时数据库无法初始化会阻止应用启动，此时请查看容器日志。
- 若宝塔再次改变权限，确认挂载正确并备份后，执行 `docker restart netease-url-vue` 重新应用权限。健康状态异常本身不会触发此修复。若数据库缺失或损坏，请恢复备份，保留 `.setup-complete`。
- CDN 仅对带构建哈希的 `/assets/` 静态资源使用长期缓存。首页、账号页面、接口、下载、重定向和错误响应应跳过缓存。检查 CDN 是否强制覆盖源站响应头，按需清除旧缓存。建议使用 HTTPS 回源并校验证书。

### 管理员应急重置

仅在无法通过邮箱找回管理员密码时使用。请使用包含此命令的新版镜像，在宝塔的服务器终端执行以下命令。默认容器名为 `cloudtune`，自定义过名称时请替换。

```bash
docker exec -it -u 10001:10001 cloudtune python -m backend.reset_admin
```

如果已进入容器终端，在 `/app` 目录执行 `python -m backend.reset_admin` 即可。

1. 核对管理员昵称和脱敏邮箱。信息不符时按 Ctrl+C 取消，先检查数据卷。
2. 输入两次新密码（15–256 个字符）。输入时不会显示字符，请勿将密码写入命令、环境变量或脚本。
3. 提示成功后用新密码重新登录。仅该管理员的旧会话和旧验证码失效，账号限流计数清除，来源 IP 的限制保留。可在「操作记录」查看由「服务器终端」执行的「重置密码」。

命令仅操作已有的唯一管理员，无需 SMTP 或重启服务。普通用户请使用邮箱找回或由管理员在「用户管理」重置。命令不会创建数据库或自动迁移旧库。若提示数据库不可用，请核对 `DATA_DIR`（标准部署为 `/app/data`）和挂载权限。旧编排如果仍使用 `/app/downloads/.usage.sqlite3`，请先确认该文件是当前使用的数据库，再在 `docker exec` 的容器名前加上 `-e DATA_DIR=/app/downloads`。不要删除数据卷或重新初始化。

## 邮件服务

默认关闭。首次创建管理员无需 SMTP 或邮箱验证码。关闭时邮箱用作登录标识，管理员添加用户时直接设置初始密码。公开注册始终关闭。

### 首次配置与升级

旧版通过环境变量设置的发信参数不会自动导入。升级前请确认能登录管理员账号，保留授权码，升级后按以下步骤重新配置。确认投递正常后移除部署环境中的旧邮件变量。

1. 管理员登录，打开「设置中心 → 邮件服务」。公网部署请通过 HTTPS 操作。
2. 选择服务商或自定义公网 SMTP 域名。核对加密方式和端口，SSL/TLS 常用 465，STARTTLS 常用 587。填写发件邮箱、显示名称和授权码。登录账号留空时使用发件邮箱。预设只填连接参数，当前不支持 OAuth 登录。
3. 填写测试收件邮箱和管理员当前密码，点击「发送测试邮件」。可在未启用时测试草稿，不会覆盖已保存的设置。每位管理员每 15 分钟最多测试 5 次。服务器接受后请核对收件箱和垃圾邮件。
4. 打开「启用邮件服务」，选择需要的功能，重新输入管理员当前密码并保存。无需重启。保存或停用会使之前发出的验证码失效。
5. 开启绑定验证后，在「账号安全 → 验证或更换邮箱」填写当前登录邮箱和密码，获取验证码并完成验证。仅已验证的邮箱可以找回密码。

### 发信与备份

- 可分别控制绑定验证、用户邀请、密码找回、密码变更通知和登录邮箱变更通知。关闭绑定验证后，新绑定的地址会标记为未验证。关闭邀请后，管理员改用初始密码创建用户。
- 授权码加密保存在默认数据库 `data/.usage.sqlite3`，首次保存时自动在数据库同目录生成 `.mail.key`。备份和迁移请一并保留两个文件，限制访问权限，勿提交到仓库。两者同时泄露可能导致授权码被解密。
- 编辑时授权码留空可沿用原值。更换服务器、端口、加密方式或登录账号需重新输入。密钥丢失时可先停用服务，恢复密钥或重新填写授权码并保存。请勿在反馈中附带真实邮箱、验证码或授权码。
- 开启「管理员邮件邀请」后，请使用受邀者可访问的正式域名打开后台并发送邀请。反向代理需保留原 Host。受邀者点击邮件中的激活链接，在 24 小时内输入受邀邮箱、验证码和自选密码。验证码过期可在激活页重新获取。邀请过期或升级前未激活的账号需由管理员重新发送，原验证码失效。撤销邀请将删除未激活账号。登录页无邀请入口，公开注册始终关闭。
- 验证码有效期 10 分钟，限用一次，连续输错 5 次失效。同一邮箱至少间隔 60 秒，每小时最多 6 封验证码邮件。每个请求来源每 15 分钟最多 15 次。找回密码页面不会提示邮箱是否存在。
- 修改密码或邮箱后其他设备需重新登录，邮件找回密码会注销所有会话。启用密码变更通知后，用户自行修改或找回密码时会向已验证邮箱发送通知。邮件发送失败可检查服务器日志和服务商发信限制。请勿在问题反馈中附带验证码、真实邮箱或 SMTP 密码。
