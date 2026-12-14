"""Account-only mail delivery and expiring, purpose-bound challenges."""
import hashlib
import hmac
import html
import socket
from email.utils import formataddr
import secrets
import smtplib
import ssl
import time
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage
from threading import BoundedSemaphore

from flask import current_app, request

from . import mail_settings as smtp
from .mail_settings import address

_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix='account-mail')
_slots = BoundedSemaphore(16)
TITLES = {'bind': '验证登录邮箱',
          'recover': '重设登录密码', 'invite': '接受账号邀请'}


def masked(value):
    if not value:
        return '未绑定'
    local, domain = value.split('@')
    return local[:1] + '***@' + domain


class PublicSMTP(smtplib.SMTP):
    def _get_socket(self, host, port, timeout):
        for family, kind, proto, _, endpoint in smtp.public_addresses(host, port):
            try:
                sock = socket.socket(family, kind, proto)
                try:
                    sock.settimeout(timeout)
                    sock.connect(endpoint)
                    return sock
                except OSError:
                    sock.close()
                    raise
            except OSError as exc:
                last = exc
        raise last


class PublicSSL(PublicSMTP):
    def _get_socket(self, host, port, timeout):
        raw = super()._get_socket(host, port, timeout)
        return ssl.create_default_context().wrap_socket(raw, server_hostname=host)


def deliver(config, recipient, subject, text):
    message = EmailMessage()
    message['From'] = formataddr((config['name'], config['sender']))
    message['To'] = recipient
    message['Subject'] = 'CloudTune · ' + subject
    message.set_content(text)
    body = html.escape(text).replace('\n', '<br>')
    if subject == TITLES['invite'] and text.startswith(('https://', 'http://')):
        link, _, body = body.partition('<br>')
        body = (f'<a href="{link}" style="display:inline-block;padding:10px 18px;border-radius:10px;'
                'color:white;background:#246951">接受邀请并设置密码</a>' + body)
    message.add_alternative(
        '<div style="max-width:500px;margin:auto;padding:28px;background:#f2f7f5;color:#19342c;'
        'border-radius:16px;line-height:1.8"><strong style="color:#246951">♫ CloudTune</strong>'
        f'<h2>{html.escape(subject)}</h2><p>{body}</p></div>', subtype='html')
    transport = PublicSSL if config['security'] == 'ssl' else PublicSMTP
    with transport(config['host'], config['port'], timeout=10) as client:
        if config['security'] == 'starttls':
            client.starttls(context=ssl.create_default_context())
        client.login(config['username'], config['password'])
        client.send_message(message)


def test_delivery(config, recipient):
    try:
        deliver(config, recipient, '邮件服务测试', '这是一封来自 CloudTune 设置中心的测试邮件。收到此邮件表示测试投递成功。')
    except smtp.ConfigError as exc:
        return str(exc)
    except smtplib.SMTPAuthenticationError:
        return '认证失败，请检查 SMTP 账号、授权码和服务商的认证要求。'
    except smtplib.SMTPRecipientsRefused:
        return '收件地址被拒绝，请检查测试邮箱。'
    except smtplib.SMTPSenderRefused:
        return '发件地址被拒绝，请确认该账号有权使用这个地址。'
    except ssl.SSLCertVerificationError:
        return '服务器证书验证失败，请检查 SMTP 域名和证书。'
    except (ssl.SSLError, smtplib.SMTPNotSupportedError):
        return '加密连接或认证方式不受支持，请核对端口和加密方式。'
    except socket.gaierror:
        return '无法解析 SMTP 域名。'
    except TimeoutError:
        return '连接超时，请检查端口和服务器出站规则。'
    except (smtplib.SMTPException, OSError, ValueError):
        return '发送失败，请核对 SMTP 服务状态、账号和端口。'


def send(recipient, subject, text, *, background=False):
    options, token, _ = smtp.saved()
    if not options['enabled'] or not recipient:
        return False
    try:
        config = smtp.credentials(options, token)
    except smtp.ConfigError:
        current_app.logger.warning('邮件密钥不可用')
        return False
    if not _slots.acquire(blocking=False):
        return False
    logger = current_app.logger

    def work():
        try:
            deliver(config, recipient, subject, text)
            return True
        except (OSError, smtplib.SMTPException, ValueError):
            logger.warning('账号邮件发送失败，请检查 SMTP 服务和配置')
            return False
        finally:
            _slots.release()

    if background:
        _pool.submit(work)
        return True
    return work()


def install(db):
    smtp.install(db)
    cols = {r[1] for r in db.execute('PRAGMA table_info(accounts)')}
    for name, kind in [('email', 'TEXT COLLATE NOCASE'), ('verified', 'INTEGER NOT NULL DEFAULT 0'),
                       ('invited', 'INTEGER NOT NULL DEFAULT 0'),
                       ('invite_until', 'INTEGER NOT NULL DEFAULT 0')]:
        if name not in cols:
            db.execute(f'ALTER TABLE accounts ADD COLUMN {name} {kind}')
    db.execute('CREATE UNIQUE INDEX IF NOT EXISTS account_email ON accounts(email COLLATE NOCASE)')
    db.execute('CREATE TABLE IF NOT EXISTS email_codes (scope TEXT PRIMARY KEY, digest TEXT NOT NULL, '
               'expires INTEGER NOT NULL, attempts INTEGER NOT NULL)')


def throttle(db, email):
    now = int(time.time())
    key = hashlib.sha256(email.encode()).hexdigest()
    buckets = [('mail:ip:' + (request.remote_addr or 'unknown'), 15, 900),
               ('mail:short:' + key, 1, 60), ('mail:hour:' + key, 6, 3600)]
    db.execute('DELETE FROM login_limits WHERE expires<=?', (now,))
    for bucket, limit, _ in buckets:
        if db.execute('SELECT 1 FROM login_limits WHERE bucket=? AND count>=?', (bucket, limit)).fetchone():
            return False
    for bucket, _, duration in buckets:
        db.execute('INSERT INTO login_limits VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1',
                   (bucket, now + duration))
    return True


def eligible(purpose, invited, verified, invite_until):
    if purpose == 'invite':
        return bool(invited and invite_until > time.time())
    return bool(purpose == 'recover' and verified and not invited)


def scope(purpose, email, version):
    return hashlib.sha256(f'{purpose}:{email}:{version}'.encode()).hexdigest()


def issue(db, purpose, email, version):
    code = secrets.token_hex(6).upper()
    now = int(time.time())
    db.execute('DELETE FROM email_codes WHERE expires<=?', (now,))
    db.execute('INSERT OR REPLACE INTO email_codes VALUES (?,?,?,0)',
               (scope(purpose, email, version), hashlib.sha256(code.encode()).hexdigest(), now + 600))
    return code


def send_code(email, purpose, code, *, background=False):
    action = '请在接受邀请页面输入邮箱和验证码，自行设置密码。' if purpose == 'invite' else ''
    return send(email, TITLES[purpose], f'{action}\n\n验证码：{code}\n\n10 分钟内有效，仅可使用一次。请勿转发。若非本人操作，请忽略。', background=background)


def consume(db, purpose, email, version, code):
    key = scope(purpose, email, version)
    row = db.execute('SELECT digest FROM email_codes WHERE scope=? AND expires>? AND attempts<5',
                     (key, int(time.time()))).fetchone()
    if not row:
        return False
    if not hmac.compare_digest(row[0], hashlib.sha256(code.strip().upper().encode()).hexdigest()):
        db.execute('UPDATE email_codes SET attempts=attempts+1 WHERE scope=?', (key,))
        return False
    db.execute('DELETE FROM email_codes WHERE scope=?', (key,))
    return True
