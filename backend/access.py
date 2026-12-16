"""Access controls for the Flask UI and music API."""
import hashlib
import hmac
import os
import secrets
import time
import re
import json
import sqlite3
import tempfile
from pathlib import Path
from contextlib import closing
from . import account_mail as mail
from . import mail_settings as smtp
from .usage import connect, last_week, ZONE
from werkzeug.security import check_password_hash, generate_password_hash
from datetime import datetime, timedelta
from urllib.parse import urlsplit

from flask import Blueprint, flash, g, current_app, jsonify, redirect, render_template, request, session, url_for

access = Blueprint('access', __name__, url_prefix='/access')
process_key = secrets.token_bytes(32)
USERNAME_PATTERN = re.compile(r'[\w.-]{2,40}')
SETUP_LIFETIME = 30 * 60
LOGIN_WINDOW = 900
DUMMY_HASH = generate_password_hash(secrets.token_urlsafe(24))


def origin_of(value, *, allow_path=False):
    try:
        url = urlsplit(value)
        if (url.scheme not in ('http', 'https') or not url.hostname or url.username is not None
                or url.password is not None or '\\' in value or any(c.isspace() for c in value)):
            return None
        if not allow_path and (url.path not in ('', '/') or url.query or url.fragment):
            return None
        host = url.hostname.lower()
        if ':' in host:
            host = f'[{host}]'
        else:
            host = host.encode('idna').decode('ascii')
            if len(host) > 253 or any(not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label)
                                      for label in host.split('.')):
                return None
        port = url.port
        default = 443 if url.scheme == 'https' else 80
        return f'{url.scheme}://{host}' + (f':{port}' if port is not None and port != default else '')
    except (ValueError, UnicodeError):
        return None


def password_problem(password, username, email=None):
    if not 15 <= len(password) <= 256:
        return '密码长度需为 15–256 个字符，可以使用多个词组成的长密码。'
    if email and password.casefold() == email.casefold():
        return '密码不能与登录邮箱相同。'
    if password.casefold() == username.casefold() or len(set(password.strip())) < 2:
        return '请选择与昵称不同、且包含多种字符的密码。'
    return None


def setup_file():
    return Path(current_app.config['USAGE_DATABASE']).parent / 'setup-code'


def setup_digest(code):
    return hashlib.sha256(code.encode()).hexdigest()


def seal_setup(db):
    db.execute('INSERT OR REPLACE INTO initial_setup VALUES (1,NULL,0)')
    db.execute("DELETE FROM login_limits WHERE bucket LIKE 'setup:%'")


def cleanup_setup():
    path = setup_file()
    try:
        path.with_name('.setup-complete').touch(exist_ok=True)
        path.unlink(missing_ok=True)
    except OSError:
        current_app.logger.warning('初始化已关闭，请检查数据目录权限并移除残留的 setup-code 文件')


def prepare_setup(db):
    # The caller holds BEGIN IMMEDIATE. Never enable setup for an existing account.
    path = setup_file()
    state = db.execute('SELECT digest,expires FROM initial_setup WHERE id=1').fetchone()
    if db.execute('SELECT 1 FROM accounts LIMIT 1').fetchone():
        seal_setup(db)
        db.commit()
        cleanup_setup()
        return
    if (state and state[0] is None) or path.with_name('.setup-complete').exists():
        raise RuntimeError('已初始化的账号数据异常，请恢复备份')
    now = int(time.time())
    if state and state[1] > now and path.is_file() and not path.is_symlink():
        if hmac.compare_digest(setup_digest(path.read_text().strip()), state[0]):
            return
    code = secrets.token_urlsafe(24)
    # NamedTemporaryFile creates a private file (0600 on Linux).
    with tempfile.NamedTemporaryFile('w', dir=path.parent, prefix='.setup-code-', delete=False) as out:
        tmp = Path(out.name)
        out.write(code + '\n')
    try:
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)
    db.execute('INSERT OR REPLACE INTO initial_setup VALUES (1,?,?)',
               (setup_digest(code), now + SETUP_LIFETIME))
    # Only the transaction creating the first setup row may announce the code.
    return code if state is None else None


def pending_setup(db):
    return db.execute('SELECT digest,expires FROM initial_setup WHERE id=1 AND digest IS NOT NULL '
                      'AND NOT EXISTS (SELECT 1 FROM accounts)').fetchone()


@access.context_processor
def mail_context():
    return dict(features={key: smtp.active(key) for key in smtp.FEATURES}, masked=mail.masked)


def configure_access(app):
    with app.app_context(), closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, admin INTEGER NOT NULL)')
        if 'can_download' not in {r[1] for r in db.execute('PRAGMA table_info(accounts)')}:
            db.execute('ALTER TABLE accounts ADD COLUMN can_download INTEGER NOT NULL DEFAULT 0')
        if 'version' not in {r[1] for r in db.execute('PRAGMA table_info(accounts)')}:
            db.execute('ALTER TABLE accounts ADD COLUMN version INTEGER NOT NULL DEFAULT 0')
        if 'temporary_until' not in {r[1] for r in db.execute('PRAGMA table_info(accounts)')}:
            db.execute('ALTER TABLE accounts ADD COLUMN temporary_until INTEGER NOT NULL DEFAULT 0')
        if 'history_key' not in {r[1] for r in db.execute('PRAGMA table_info(accounts)')}:
            db.execute('ALTER TABLE accounts ADD COLUMN history_key TEXT')
            db.execute('UPDATE accounts SET history_key=hex(randomblob(16))')
        db.execute('CREATE TRIGGER IF NOT EXISTS account_history_key AFTER INSERT ON accounts '
                   'WHEN NEW.history_key IS NULL BEGIN UPDATE accounts SET history_key=hex(randomblob(16)) '
                   'WHERE id=NEW.id; END')
        db.execute('CREATE TABLE IF NOT EXISTS login_limits (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL)')
        db.execute('CREATE INDEX IF NOT EXISTS login_expiry ON login_limits(expires)')
        db.execute('CREATE TABLE IF NOT EXISTS admin_events (id INTEGER PRIMARY KEY, created INTEGER NOT NULL, '
                   'actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, result TEXT NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS web_sessions (fingerprint TEXT PRIMARY KEY, account_id INTEGER NOT NULL, expires INTEGER NOT NULL)')
        db.execute('CREATE INDEX IF NOT EXISTS session_owner ON web_sessions(account_id)')
        db.execute('CREATE TABLE IF NOT EXISTS initial_setup (id INTEGER PRIMARY KEY CHECK(id=1), digest TEXT, expires INTEGER NOT NULL)')
        mail.install(db)
        first_code = prepare_setup(db)
    if first_code:
        # Emit once to the startup console after commit, outside application log handlers.
        print(f'[CloudTune] 一次性初始化码（{SETUP_LIFETIME // 60} 分钟内有效，请勿分享）：{first_code}', flush=True)
    app.config.update(SECRET_KEY=os.getenv('ACCESS_SESSION_SECRET') or process_key,
                      SESSION_COOKIE_NAME='music_access', SESSION_COOKIE_HTTPONLY=True,
                      SESSION_COOKIE_SAMESITE='Strict', SESSION_REFRESH_EACH_REQUEST=False,
                      SESSION_COOKIE_SECURE=os.getenv('ACCESS_COOKIE_SECURE', '').lower() in ('1', 'true'),
                      PERMANENT_SESSION_LIFETIME=timedelta(hours=12))


def credential_matches(candidate, expected):
    return bool(expected and candidate and hmac.compare_digest(candidate.encode(), expected.encode()))


def session_fingerprint():
    return hashlib.sha256(session.get('sid', '').encode()).hexdigest()


def start_session(db, account_id, version):
    now = int(time.time())
    db.execute('DELETE FROM web_sessions WHERE expires<=?', (now,))
    session.clear()
    session.permanent = True
    session.update(account_id=account_id, version=version, sid=secrets.token_urlsafe(32))
    expires = now + int(current_app.permanent_session_lifetime.total_seconds())
    db.execute('INSERT INTO web_sessions VALUES (?,?,?)', (session_fingerprint(), account_id, expires))


def current_user():
    if 'account' not in g:
        with closing(connect()) as db:
            db.row_factory = sqlite3.Row
            g.account = db.execute(
                'SELECT a.id,a.username,a.admin,a.can_download,a.temporary_until,a.history_key,a.email,a.verified FROM accounts a JOIN web_sessions s ON s.account_id=a.id '
                'WHERE a.id=? AND a.version=? AND s.fingerprint=? AND s.expires>?',
                (session.get('account_id'), session.get('version'), session_fingerprint(), int(time.time()))
            ).fetchone()
    return g.account


def can_download(user):
    return bool(user['admin'] or user['can_download'])


def deny(message, status):
    return jsonify(success=False, status=status, message=message), status


PUBLIC_MUSIC = frozenset({'get_song_info', 'get_playlist'})
ADMIN_APIS = frozenset({'request_stats', 'health_check', 'api_info'})


def login_required():
    response, status = deny('请先登录', 401)
    response.headers['X-Music-Login'] = 'required'
    return response, status


def guard_access():
    # The blog uses both browser CORS requests and server-side requests without Origin.
    if request.method == 'OPTIONS' or request.endpoint in ('frontend_asset', 'liveness'):
        return None
    if session.get('sid') and request.endpoint not in (
            'access.center', 'access.change_password', 'access.logout', 'access.access_state'):
        user = current_user()
        if user and not user['email'] and not user['temporary_until'] and request.endpoint not in (
                'access.bind_email', 'access.send_email_code'):
            if request.endpoint in ('index', 'access.login'):
                return redirect(url_for('access.center', tab='account'))
            if request.endpoint not in PUBLIC_MUSIC:
                return deny('请先绑定登录邮箱', 403)
        if user and user['temporary_until']:
            if request.endpoint in ('index', 'access.login', 'access.closed_registration'):
                return redirect(url_for('access.center', tab='account'))
            return deny('请先设置自己的新密码', 403)
    if not request.endpoint or request.blueprint == 'access':
        return None
    if request.endpoint == 'index':
        if not current_user():
            return redirect(url_for('access.login'))
        return None
    if request.endpoint in PUBLIC_MUSIC:
        # Song quality is checked after parsing the legacy form/JSON parameters.
        return None
    user = g.get('account')
    if not user:
        return login_required()
    if request.endpoint == 'download_music_api' and not can_download(user):
        return deny('未开通歌曲下载权限，请联系管理员', 403)
    if request.endpoint in ADMIN_APIS and not user['admin']:
        return deny('需要管理员权限', 403)
    source = request.headers.get('Origin')
    if source and (not origin_of(source) or urlsplit(source).netloc.lower() != request.host.lower()):
        return deny('网页登录仅用于本站调用', 403)
    return None


def csrf_token():
    return session.setdefault('csrf', secrets.token_urlsafe(24))


def reserve_login(address, username, *, setup=False):
    now = int(time.time())
    buckets = [('setup:' + address, 5)] if setup else [
        ('ip:' + address, 20), ('user:' + username.casefold(), 5)]
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('DELETE FROM login_limits WHERE expires<=?', (now,))
        waits = []
        for key, limit in buckets:
            row = db.execute('SELECT count,expires FROM login_limits WHERE bucket=?', (key,)).fetchone()
            if row and row[0] >= limit:
                waits.append(row[1] - now)
        if waits:
            return max(waits), []
        reserved = []
        for key, _ in buckets:
            db.execute('INSERT INTO login_limits VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1',
                       (key, now + LOGIN_WINDOW))
            expires = db.execute('SELECT expires FROM login_limits WHERE bucket=?', (key,)).fetchone()[0]
            reserved.append((key, expires))
        return 0, reserved


@access.route('/setup', methods=['GET', 'POST'])
def setup():
    def page(error='', status=200):
        return render_template('access.html', login=True, setup=True, csrf=csrf_token(), error=error), status

    with closing(connect()) as db:
        state = pending_setup(db)
    if not state:
        return deny('初始化入口已关闭', 404)
    if request.method == 'GET':
        return page('初始化码已过期，请重启服务获取新码。' if state[1] <= time.time() else '')
    if not credential_matches(request.form.get('csrf'), session.get('csrf')):
        return deny('页面已过期，请刷新', 403)
    wait, _ = reserve_login(request.remote_addr or 'unknown', '', setup=True)
    if wait:
        return (*page(f'尝试过于频繁，请在 {(wait + 59) // 60} 分钟后重试。', 429), {'Retry-After': str(wait)})
    digest = setup_digest(request.form.get('code', '').strip())
    if not hmac.compare_digest(digest, state[0]) or state[1] <= time.time():
        return page('初始化码无效或已过期，请检查服务器上的初始化码。', 400)
    email = mail.address(request.form.get('email', ''))
    if not email:
        return page('请输入有效的登录邮箱。', 400)
    username = request.form.get('username', '').strip()
    password = request.form.get('password', '')
    if not USERNAME_PATTERN.fullmatch(username):
        return page('昵称需为 2–40 个字母、数字、汉字或 ._-。', 400)
    if problem := password_problem(password, username, email):
        return page(problem, 400)
    if password != request.form.get('confirm'):
        return page('两次输入的密码不一致。', 400)
    password_hash = generate_password_hash(password)
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        current = pending_setup(db)
        if not current or current != state or current[1] <= time.time():
            return deny('初始化已关闭或初始化码已过期', 409)
        verified = False
        account_id = db.execute('INSERT INTO accounts(username,password_hash,admin,email,verified) VALUES (?,?,1,?,?)',
                                (username, password_hash, email, verified)).lastrowid
        seal_setup(db)
        start_session(db, account_id, 0)
    cleanup_setup()
    return redirect('/', code=303)


def verified_current_password(user):
    wait, reserved = reserve_login(request.remote_addr or 'unknown', user['email'] or user['username'])
    if wait:
        return '尝试过于频繁，请稍后再试。'
    with closing(connect()) as db, db:
        row = db.execute('SELECT password_hash FROM accounts WHERE id=? AND version=?',
                         (user['id'], session['version'])).fetchone()
        password = request.form.get('current', '')
        if not row or len(password) > 256 or not check_password_hash(row[0], password):
            return '当前密码不正确。'
        db.executemany('UPDATE login_limits SET count=count-1 WHERE bucket=? AND expires=?', reserved)
    return None


@access.post('/email-code')
def send_email_code():
    if not credential_matches(request.form.get('csrf'), session.get('csrf')):
        return deny('请刷新页面重试。', 403)
    purpose = request.form.get('purpose')
    email = mail.address(request.form.get('email', ''))
    if purpose not in ('bind', 'recover', 'invite') or not smtp.active(purpose):
        return deny('未启用此邮件功能', 404)
    if not email:
        return deny('请检查邮箱地址。', 400)
    if purpose == 'bind':
        user = current_user()
        if not user:
            return deny('请先登录。', 403)
        if problem := verified_current_password(user):
            return deny(problem, 403)
        version = str(user['id']) + ':' + str(session['version'])
    public = purpose in ('recover', 'invite')
    generic = '如邮箱符合条件，验证码将发送至该邮箱。请在 10 分钟内使用。'
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        if not mail.throttle(db, email):
            if public:
                return jsonify(message=generic)
            return deny('发送过于频繁，请稍后再试。', 429)
        if public:
            row = db.execute('SELECT version,invited,verified,invite_until FROM accounts WHERE email=?', (email,)).fetchone()
            if not row or not mail.eligible(purpose, row[1], row[2], row[3]):
                return jsonify(message=generic)
            version = row[0]
        code = mail.issue(db, purpose, email, version)
    sent = mail.send_code(email, purpose, code, background=public)
    if public:
        return jsonify(message=generic)
    if not sent:
        return deny('暂时无法发送，请联系管理员检查邮件配置。', 503)
    return jsonify(message='验证码已发送，10 分钟内有效。')


@access.route('/recover', methods=['GET', 'POST'])
def recover():
    purpose = 'invite' if request.args.get('invite') == '1' else 'recover'
    if not smtp.active(purpose):
        return deny('未启用此邮件功能', 404)

    def page(error=''):
        return render_template('access.html', login=True, recovery=purpose, error=error,
                               csrf=csrf_token()), 400 if error else 200

    if request.method == 'GET':
        return page()
    if not credential_matches(request.form.get('csrf'), session.get('csrf')):
        return deny('请刷新页面重试。', 403)
    email = mail.address(request.form.get('email', ''))
    password = request.form.get('password', '')
    if not email or password != request.form.get('confirm'):
        return page('请检查邮箱和两次密码输入。')
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        row = db.execute('SELECT id,version,username,password_hash,invited,verified,invite_until FROM accounts WHERE email=?',
                         (email,)).fetchone()
        if (not row or not mail.eligible(purpose, row[4], row[5], row[6])
                or not mail.consume(db, purpose, email, row[1], request.form.get('otp', ''))):
            return page('验证码无效或已过期，请重新获取。')
        if password_problem(password, row[2], email) or check_password_hash(row[3], password):
            db.rollback()
            return page('请选择与原密码及昵称不同的 15–256 位新密码。')
        db.execute('UPDATE accounts SET password_hash=?,verified=1,invited=0,invite_until=0,version=version+1,temporary_until=0 '
                   'WHERE id=?', (generate_password_hash(password), row[0]))
        db.execute('DELETE FROM web_sessions WHERE account_id=?', (row[0],))
        db.execute('DELETE FROM login_limits WHERE bucket=?', ('user:' + email,))
    if purpose == 'recover' and smtp.active('password_notice'):
        mail.send(email, '密码已重置', '登录密码已重置，所有设备已退出。如非本人操作，请联系管理员。', background=True)
    flash('密码已设置，请使用邮箱登录。', 'success')
    return redirect(url_for('access.login'), code=303)


@access.post('/nickname')
def nickname():
    user = current_user()
    if not user or not credential_matches(request.form.get('csrf'), session.get('csrf')):
        return deny('请刷新后重新登录。', 403)
    name = request.form.get('username', '').strip()
    if not USERNAME_PATTERN.fullmatch(name):
        flash('昵称需为 2–40 个字母、数字、汉字或 ._-。', 'error')
    else:
        with closing(connect()) as db, db:
            try:
                changed = db.execute('UPDATE accounts SET username=? WHERE id=? AND version=?',
                                     (name, user['id'], session['version']))
                if changed.rowcount:
                    flash('昵称已更新。', 'success')
            except sqlite3.IntegrityError:
                flash('该昵称已被使用。', 'error')
    return redirect(url_for('access.center', tab='profile'), code=303)


@access.post('/email')
def bind_email():
    user = current_user()
    if not user or not credential_matches(request.form.get('csrf'), session.get('csrf')):
        return deny('请刷新后重新登录。', 403)
    email = mail.address(request.form.get('email', ''))
    verified = smtp.active('bind')
    destination = url_for('access.center', tab='account')
    version = session['version']
    if not email:
        flash('请输入有效的邮箱地址。', 'error')
    elif email == request.form.get('current', '').casefold():
        flash('登录邮箱不能与当前密码相同。', 'error')
    elif user['email'] == email and (not verified or user['verified']):
        flash('请填写新的邮箱地址。', 'error')
    elif problem := verified_current_password(user):
        flash(problem, 'error')
    else:
        with closing(connect()) as db, db:
            db.execute('BEGIN IMMEDIATE')
            scope = str(user['id']) + ':' + str(version)
            if verified and not mail.consume(db, 'bind', email, scope, request.form.get('otp', '')):
                flash('验证码无效或已过期。', 'error')
                return redirect(destination, code=303)
            try:
                updated = db.execute('UPDATE accounts SET email=?,verified=?,version=version+1 WHERE id=? AND version=?',
                                     (email, verified, user['id'], version))
            except sqlite3.IntegrityError:
                flash('无法绑定此邮箱，请更换后重试。', 'error')
                return redirect(destination, code=303)
            if not updated.rowcount:
                return deny('账号已变更，请重新登录。', 409)
            db.execute('DELETE FROM web_sessions WHERE account_id=?', (user['id'],))
            start_session(db, user['id'], version + 1)
        if user['verified'] and smtp.active('email_notice'):
            mail.send(user['email'], '登录邮箱已更改', '账号已更换登录邮箱。如非本人操作，请联系管理员。', background=True)
        flash('登录邮箱已更新，下次请使用邮箱登录。', 'success')
        if not user['email']:
            destination = '/'
    return redirect(destination, code=303)


@access.get('/register')
def closed_registration():
    return redirect(url_for('access.login'))


@access.route('/login', methods=['GET', 'POST'])
def login():
    with closing(connect()) as db:
        if pending_setup(db):
            return redirect(url_for('access.setup'), code=303)
        legacy = bool(db.execute('SELECT 1 FROM accounts WHERE email IS NULL LIMIT 1').fetchone())
    tab = request.args.get('tab')
    destination = url_for('access.center', tab=tab) if tab in ('dashboard','access','external','account','profile','users','audit','mail') else '/'
    if current_user():
        return redirect(destination)
    error, status, wait = '', 200, 0
    if request.method == 'POST':
        if not credential_matches(request.form.get('csrf'), session.get('csrf')):
            return deny('登录页面已过期，请刷新', 403)
        identifier = request.form.get('email', request.form.get('username', '')).strip()
        email = mail.address(identifier)
        username = email or identifier[:255]
        password = request.form.get('password', '')
        wait, reserved = reserve_login(request.remote_addr or 'unknown', username)
        if wait:
            error, status = f'尝试过于频繁，请在 {(wait + 59) // 60} 分钟后重试。', 429
        else:
            with closing(connect()) as db, db:
                row = db.execute('SELECT id,password_hash,version,temporary_until,email FROM accounts '
                                 'WHERE invited=0 AND (email=? OR (email IS NULL AND username=?))',
                                 (email or None, identifier)).fetchone()
                if row and not row[4]:
                    destination = url_for('access.center', tab='account')
                valid = len(password) <= 256 and check_password_hash(row[1] if row else DUMMY_HASH, password)
                if valid and row and row[3]:
                    # Consume the temporary login atomically, including simultaneous submissions.
                    valid = db.execute('UPDATE accounts SET temporary_until=-1 WHERE id=? AND version=? '
                                       'AND temporary_until>?', (row[0], row[2], int(time.time()))).rowcount == 1
                    destination = url_for('access.center', tab='account')
                if valid and row:
                    db.executemany('UPDATE login_limits SET count=count-1 WHERE bucket=? AND expires=?', reserved)
                    start_session(db, row[0], row[2])
                    return redirect(destination)
            error, status = '邮箱或密码不正确', 401
    return render_template('access.html', login=True, legacy=legacy, csrf=csrf_token(), error=error), status, (
        {'Retry-After': str(wait)} if wait else {})


@access.get('/state')
def access_state():
    user = current_user()
    account = None
    if user:
        account = dict(csrf=csrf_token(), username=user['username'], admin=bool(user['admin']),
                       canDownload=can_download(user), historyKey=user['history_key'])
    return jsonify(login_required=not user or bool(user['temporary_until'] or not user['email']), account=account)


@access.get('/')
def center():
    if not current_user():
        return redirect(url_for('access.login', tab=request.args.get('tab', 'dashboard')))
    tab = request.args.get('tab', 'dashboard')
    if current_user()['temporary_until'] or not current_user()['email']:
        tab = 'account'
    elif not current_user()['admin'] and tab not in ('account', 'profile'):
        tab = 'account'
    elif tab not in ('dashboard', 'account', 'profile', 'users', 'audit', 'mail'):
        tab = 'dashboard'
    if tab == 'mail':
        options, token, revision = smtp.saved()
        with closing(connect()) as db:
            last_test = db.execute("SELECT datetime(created,'unixepoch','+8 hours'),result FROM admin_events "
                                   "WHERE action='测试邮件' ORDER BY id DESC LIMIT 1").fetchone()
        return render_template('access.html', tab=tab, user=current_user(), csrf=csrf_token(),
                               options=options, has_secret=bool(token), revision=revision,
                               presets=smtp.PRESETS, switches=smtp.FEATURES, last_test=last_test)
    groups = {'mail': ('测试邮件', '保存邮件设置'), 'user': ('添加用户', '删除用户', '重置密码', '邀请用户', '重新发送邀请', '撤销邀请', '开通歌曲下载', '关闭歌曲下载'), 'domain': ('添加来源', '移除来源')}
    kind = request.args.get('kind', '')
    kind = kind if kind in groups else ''
    query = request.args.get('q', '').strip()[:256]
    users, events, older = [], [], None
    if tab in ('users', 'audit'):
        with closing(connect()) as db:
            db.row_factory = sqlite3.Row
            if tab == 'users':
                now = int(time.time())
                users = db.execute(
                    "SELECT id,username,admin,can_download,version,email,verified,invited,invite_until, "
                    "datetime(invite_until,'unixepoch','+8 hours') AS deadline, "
                    "CASE WHEN invited=1 AND invite_until<=? THEN '邀请已过期' WHEN invited=1 THEN '等待接受邀请' WHEN temporary_until=0 THEN '正常' "
                    "WHEN temporary_until>? THEN '等待首次改密' "
                    "WHEN temporary_until=-1 AND EXISTS (SELECT 1 FROM web_sessions "
                    "WHERE account_id=accounts.id AND expires>?) THEN '等待完成改密' "
                    "WHEN temporary_until=-1 THEN '临时密码已使用' ELSE '临时密码已过期' END AS state "
                    "FROM accounts ORDER BY admin DESC, username", (now, now, now)).fetchall()
            else:
                before = request.args.get('before', type=int)
                before = before if before and 0 < before < 2**63 else 2**63-1
                clauses = ['id<?']
                params = [before]
                if kind:
                    actions = groups[kind]
                    clauses.append('action IN (' + ','.join('?' for _ in actions) + ')')
                    params.extend(actions)
                if query:
                    clauses.append('(instr(lower(actor),lower(?))>0 OR instr(lower(target),lower(?))>0)')
                    params.extend((query, query))
                events = db.execute(
                    "SELECT id,datetime(created,'unixepoch','+8 hours') AS stamp,actor,action,target,result "
                    "FROM admin_events WHERE " + ' AND '.join(clauses) + " ORDER BY id DESC LIMIT 31", params
                ).fetchall()
                if len(events) > 30:
                    events = events[:30]
                    older = events[-1]['id']
    return render_template('access.html', now=int(time.time()), kind=kind, query=query, users=users, events=events, older=older, tab=tab, week=last_week() if tab == 'dashboard' else None,
                           login=False, user=current_user(), csrf=csrf_token())


def record_admin_event(db, actor, action, target, result):
    db.execute('INSERT INTO admin_events(created,actor,action,target,result) VALUES (?,?,?,?,?)',
               (int(time.time()), actor['username'], action, target, result))


@access.post('/mail')
def configure_mail():
    actor = current_user()
    if not actor or not actor['admin'] or actor['temporary_until'] or not actor['email']:
        return deny('需要管理员权限', 403)
    form = request.form
    if not credential_matches(form.get('csrf'), session.get('csrf')):
        return deny('页面已过期，请刷新', 403)
    action = form.get('action')
    if action not in ('test', 'save', 'disable'):
        return deny('无效操作', 400)
    if problem := verified_current_password(actor):
        return deny(problem, 403)
    options, _, revision = smtp.saved()
    if form.get('revision') != str(revision):
        return deny('配置已更新，请刷新后重试。', 409)
    try:
        if action != 'disable':
            config = smtp.draft(form)
        if action == 'test':
            recipient = mail.address(form.get('recipient', ''))
            if not recipient:
                return deny('请填写有效的测试收件邮箱。', 400)
        elif action == 'save' and config['enabled']:
            smtp.public_addresses(config['host'], config['port'])
        with closing(connect()) as db, db:
            db.execute('BEGIN IMMEDIATE')
            if not db.execute('SELECT 1 FROM accounts WHERE id=? AND version=? AND admin=1',
                              (actor['id'], session['version'])).fetchone():
                return deny('需要管理员权限', 403)
            if action == 'test':
                now = int(time.time())
                bucket = 'mail-test:' + str(actor['id'])
                db.execute('DELETE FROM login_limits WHERE bucket=? AND expires<=?', (bucket, now))
                updated = db.execute('INSERT INTO login_limits VALUES (?,1,?) ON CONFLICT(bucket) '
                                     'DO UPDATE SET count=count+1 WHERE count<5', (bucket, now+900))
                if not updated.rowcount:
                    return deny('每 15 分钟最多测试 5 次，请稍后再试。', 429)
            else:
                if action == 'disable':
                    updated = db.execute('UPDATE mail_settings SET options=?, revision=revision+1 WHERE revision=?',
                                         (json.dumps(dict(options, enabled=False)), revision))
                    if not updated.rowcount:
                        return deny('请刷新后重试。', 409)
                    db.execute('DELETE FROM email_codes')
                else:
                    smtp.save(db, config, revision)
                record_admin_event(db, actor, '保存邮件设置', '邮件服务',
                                   '已启用' if action == 'save' and config['enabled'] else '已停用')
                flash('邮件服务设置已保存。', 'success')
                return jsonify(success=True)
        problem = mail.test_delivery(config, recipient)
        with closing(connect()) as db, db:
            record_admin_event(db, actor, '测试邮件', '邮件服务', '失败' if problem else '成功')
        if problem:
            return deny(problem, 502)
        return jsonify(success=True, message='发信服务器已接受测试邮件，请检查收件箱及垃圾邮件。设置尚未保存。')
    except smtp.ConfigError as exc:
        return deny(str(exc), 400)
    except (OSError, UnicodeError):
        return deny('无法解析 SMTP 域名，请检查地址和网络。', 400)


@access.post('/users')
def manage_users():
    actor = current_user()
    if not actor or not actor['admin']:
        return deny('需要管理员权限', 403)
    if not credential_matches(request.form.get('csrf'), session.get('csrf')):
        return deny('页面已过期，请刷新', 403)
    action = request.form.get('action')
    invitation = None
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        if not db.execute('SELECT 1 FROM accounts WHERE id=? AND version=? AND admin=1',
                          (actor['id'], session.get('version', 0))).fetchone():
            return deny('需要管理员权限', 403)
        if action == 'add':
            username = request.form.get('username', '').strip()
            password = request.form.get('password', '')
            email = mail.address(request.form.get('email', ''))
            if not email:
                flash('请输入有效的登录邮箱。', 'error')
            elif not USERNAME_PATTERN.fullmatch(username):
                record_admin_event(db, actor, '添加用户', '—', '用户名格式有误')
                flash('昵称需为 2–40 个字母、数字、汉字或 ._-。', 'error')
            elif smtp.active('invite'):
                version = secrets.randbits(60)
                if not mail.throttle(db, email):
                    flash('邮件发送过于频繁，请稍后再试。', 'error')
                else:
                    try:
                        db.execute('INSERT INTO accounts(username,password_hash,admin,version,email,invited,invite_until) '
                                   'VALUES (?,?,0,?,?,1,?)', (username, DUMMY_HASH, version, email, int(time.time()) + 86400))
                        invitation = (email, mail.issue(db, 'invite', email, version))
                        record_admin_event(db, actor, '邀请用户', username, '已创建')
                    except sqlite3.IntegrityError:
                        flash('昵称或邮箱已被使用。', 'error')
            elif problem := password_problem(password, username, email):
                record_admin_event(db, actor, '添加用户', username, '密码不符合要求')
                flash(problem, 'error')
            else:
                try:
                    db.execute('INSERT INTO accounts(username,password_hash,admin,version,email) VALUES (?,?,0,?,?)',
                               (username, generate_password_hash(password), secrets.randbits(60), email))
                    record_admin_event(db, actor, '添加用户', username, '成功')
                    flash('用户已添加。', 'success')
                except sqlite3.IntegrityError:
                    record_admin_event(db, actor, '添加用户', username, '用户名已存在')
                    flash('昵称或邮箱已被使用。', 'error')
        elif action in ('resend', 'revoke'):
            target = request.form.get('username')
            row = db.execute('SELECT id,email FROM accounts WHERE id=? AND username=? AND version=? '
                             'AND admin=0 AND invited=1',
                             (request.form.get('id'), target, request.form.get('version'))).fetchone()
            if not row:
                flash('邀请已变更或已接受，请刷新后重试。', 'error')
            elif action == 'revoke':
                db.execute('DELETE FROM accounts WHERE id=?', (row[0],))
                record_admin_event(db, actor, '撤销邀请', target, '成功')
                flash('已撤销邀请并移除未激活账号。', 'success')
            elif not smtp.active('invite'):
                flash('请先启用管理员邮件邀请。', 'error')
            elif not mail.throttle(db, row[1]):
                flash('发送过于频繁，两次发送至少间隔 60 秒。', 'error')
            else:
                version = secrets.randbits(60)
                db.execute('UPDATE accounts SET version=?,invite_until=? WHERE id=?',
                           (version, int(time.time()) + 86400, row[0]))
                invitation = (row[1], mail.issue(db, 'invite', row[1], version))
                record_admin_event(db, actor, '重新发送邀请', target, '已更新')
        elif action == 'reset':
            temporary = secrets.token_urlsafe(20)
            target = request.form.get('username')
            expires = int(time.time()) + 1800
            updated = db.execute('UPDATE accounts SET password_hash=?,version=version+1,temporary_until=?,invited=0 '
                                 'WHERE id=? AND username=? AND version=? AND admin=0 AND invited=0',
                                 (generate_password_hash(temporary), expires,
                                  request.form.get('id'), target, request.form.get('version')))
            if updated.rowcount:
                db.execute('DELETE FROM web_sessions WHERE account_id=?', (request.form.get('id'),))
                db.execute('DELETE FROM login_limits WHERE bucket=?', ('user:' + db.execute(
                    'SELECT coalesce(email, username) FROM accounts WHERE id=?',
                    (request.form.get('id'),)).fetchone()[0].casefold(),))
                record_admin_event(db, actor, '重置密码', target, '成功')
                return render_template('access.html', tab='reset_result', user=actor, csrf=csrf_token(),
                                       target=target, temporary=temporary,
                                       expiry=datetime.fromtimestamp(expires, ZONE).strftime('%Y-%m-%d %H:%M:%S'))
            record_admin_event(db, actor, '重置密码', target if USERNAME_PATTERN.fullmatch(target or '') else '—', '账号已变更或受保护')
            flash('账号已变更或受保护，请刷新后重试。', 'error')
        elif action in ('grant_download', 'revoke_download'):
            enabled = int(action == 'grant_download')
            target = request.form.get('username', '')
            label = '开通歌曲下载' if enabled else '关闭歌曲下载'
            updated = db.execute(
                'UPDATE accounts SET can_download=? WHERE id=? AND username=? AND version=? '
                'AND admin=0 AND invited=0 AND can_download<>?',
                (enabled, request.form.get('id'), target, request.form.get('version'), enabled))
            if updated.rowcount:
                record_admin_event(db, actor, label, target, '成功')
                flash(f'{target} 的歌曲下载权限已{"开通" if enabled else "关闭"}。', 'success')
            else:
                flash('账号或权限已变更，请刷新后重试。', 'error')
        elif action == 'delete':
            deleted = db.execute('DELETE FROM accounts WHERE id=? AND username=? AND version=? AND admin=0 AND invited=0',
                                 (request.form.get('id'), request.form.get('username'), request.form.get('version')))
            if deleted.rowcount:
                db.execute('DELETE FROM web_sessions WHERE account_id=?', (request.form.get('id'),))
            target = request.form.get('username', '')
            record_admin_event(db, actor, '删除用户', target if USERNAME_PATTERN.fullmatch(target) else '—',
                               '成功' if deleted.rowcount else '账号已变更或受保护')
            flash('用户已删除。' if deleted.rowcount else '账号已变更或受保护，请刷新后重试。', 'success' if deleted.rowcount else 'error')
        else:
            return deny('无效操作', 400)
    if invitation:
        origin = origin_of(request.headers.get('Origin', ''))
        if not origin or urlsplit(origin).netloc != request.host.lower():
            origin = origin_of(request.host_url)
        link = origin + url_for('access.recover', invite=1)
        text = (f'{link}\n\n管理员邀请你加入 CloudTune。请打开链接，输入受邀邮箱和验证码，自行设置密码。'
                f'\n\n验证码：{invitation[1]}\n\n邀请有效期 24 小时。验证码 10 分钟内有效，仅限一次。'
                '验证码过期可在邀请页面重新获取。若不认识邀请人，请忽略此邮件。')
        if mail.send(invitation[0], mail.TITLES['invite'], text):
            flash('已发送邀请，用户可在 24 小时内通过邮件链接激活账号。', 'success')
        else:
            flash('邀请已创建，但发信失败。请检查 SMTP 后在用户管理中重新发送。', 'error')
    return redirect(url_for('access.center', tab='users'), code=303)


@access.post('/password')
def change_password():
    user = current_user()
    if not user:
        return redirect(url_for('access.login', tab='account'))
    if not credential_matches(request.form.get('csrf'), session.get('csrf')):
        return deny('页面已过期，请刷新', 403)
    old = request.form.get('current', '')
    new = request.form.get('new', '')
    account_page = url_for('access.center', tab='account')
    wait, reserved = reserve_login(request.remote_addr or 'unknown', user['email'] or user['username'])
    if wait:
        return render_template('access.html', user=user, tab='account', csrf=csrf_token(),
                               password_error=f'尝试过于频繁，请在 {(wait+59)//60} 分钟后重试。'), 429, {'Retry-After': str(wait)}
    with closing(connect()) as db, db:
        version = session['version']
        row = db.execute('SELECT password_hash FROM accounts WHERE id=? AND version=?',
                         (user['id'], version)).fetchone()
        if not row:
            session.clear()
            return redirect(url_for('access.login', tab='account'))
        if len(old) > 256 or not check_password_hash(row[0], old):
            flash('当前密码不正确。', 'error')
            return redirect(account_page, code=303)
        db.executemany('UPDATE login_limits SET count=count-1 WHERE bucket=? AND expires=?', reserved)
        if credential_matches(old, new):
            flash('新密码与当前密码相同，请换一个新密码。', 'error')
        elif problem := password_problem(new, user['username'], user['email']):
            flash(problem, 'error')
        elif new != request.form.get('confirm'):
            flash('两次输入的新密码不一致。', 'error')
        elif db.execute('UPDATE accounts SET password_hash=?,temporary_until=0,version=version+1 WHERE id=? AND version=?',
                        (generate_password_hash(new), user['id'], version)).rowcount:
            db.execute('DELETE FROM web_sessions WHERE account_id=?', (user['id'],))
            start_session(db, user['id'], version + 1)
            flash('密码已更新，其他设备需要重新登录。', 'success')
        else:
            flash('账号已发生变更，请重新登录。', 'error')
    if user['verified'] and session.get('version') != version and smtp.active('password_notice'):
        mail.send(user['email'], '密码已修改', '你的登录密码已修改。如非本人操作，请立即联系管理员。', background=True)
    return redirect(url_for('access.center', tab='account'), code=303)


@access.post('/logout')
def logout():
    if not credential_matches(request.form.get('csrf'), session.get('csrf')):
        return deny('页面已过期，请刷新', 403)
    with closing(connect()) as db, db:
        db.execute('DELETE FROM web_sessions WHERE fingerprint=?', (session_fingerprint(),))
    session.clear()
    return redirect('/')


@access.before_request
def limit_access_form():
    request.max_content_length = 16 * 1024


@access.after_request
def private_page(response):
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Frame-Options'] = 'DENY'
    return response
