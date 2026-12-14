"""Persistent, administrator-managed outbound mail settings."""
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
from contextlib import closing

from cryptography.fernet import Fernet, InvalidToken
from flask import current_app, g

from .usage import connect


PRESETS = {
    'QQ 邮箱': ('smtp.qq.com', 465, 'ssl'),
    '163 邮箱': ('smtp.163.com', 465, 'ssl'),
    '126 邮箱': ('smtp.126.com', 465, 'ssl'),
    'Gmail': ('smtp.gmail.com', 465, 'ssl'),
    'Outlook': ('smtp-mail.outlook.com', 587, 'starttls'),
    '腾讯企业邮箱': ('smtp.exmail.qq.com', 465, 'ssl'),
    '阿里企业邮箱': ('smtp.qiye.aliyun.com', 465, 'ssl'),
}
FEATURES = {
    'bind': '绑定与更换邮箱时验证',
    'invite': '管理员邮件邀请',
    'recover': '忘记密码找回',
    'password_notice': '密码变更通知',
    'email_notice': '登录邮箱变更通知',
}


class ConfigError(ValueError):
    pass


def address(raw):
    value = raw.strip().lower()
    if len(value) > 254 or value.count('@') != 1:
        return ''
    local, domain = value.split('@')
    if (not re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64}", local)
            or local.startswith('.') or local.endswith('.') or '..' in local
            or not domain_name(domain)):
        return ''
    return value


def domain_name(host):
    return len(host) <= 253 and '.' in host and all(
        re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', part)
        for part in host.split('.'))


def public_addresses(host, port):
    # Validate every returned address and connect to the validated sockaddr directly.
    rows = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    if not rows:
        raise socket.gaierror()
    for _, _, _, _, sockaddr in rows:
        ip = ipaddress.ip_address(sockaddr[0])
        if (not ip.is_global or ip.is_multicast or ip.is_reserved or ip.is_loopback
                or ip.is_link_local or ip.is_unspecified or str(ip) == '168.63.129.16'
                or (ip.version == 6 and (ip.ipv4_mapped or ip.sixtofour or ip.teredo
                                        or ip not in ipaddress.ip_network('2000::/3')))):
            raise ConfigError('SMTP 服务器必须解析到公网地址。')
    return rows


def install(db):
    db.execute('CREATE TABLE IF NOT EXISTS mail_settings (id INTEGER PRIMARY KEY CHECK(id=1), '
               'options TEXT NOT NULL, secret BLOB NOT NULL, revision INTEGER NOT NULL)')


def saved():
    if 'smtp_record' not in g:
        with closing(connect()) as db:
            row = db.execute('SELECT options,secret,revision FROM mail_settings WHERE id=1').fetchone()
        if row:
            g.smtp_record = (json.loads(row[0]), row[1], row[2])
        else:
            g.smtp_record = (dict(host=PRESETS['QQ 邮箱'][0], port=465, security='ssl',
                                  sender='', username='', name='CloudTune', enabled=False,
                                  features=list(FEATURES)), b'', 0)
    return g.smtp_record


def active(feature):
    options = saved()[0]
    return options['enabled'] and feature in options['features']


def cipher(create=False):
    path = Path(current_app.config['USAGE_DATABASE']).parent / '.mail.key'
    try:
        if create and not path.exists():
            with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as out:
                out.write(Fernet.generate_key())
        return Fernet(path.read_bytes())
    except (OSError, ValueError) as exc:
        raise ConfigError('无法读取邮件密钥，请检查数据目录权限或恢复 .mail.key。') from exc


def credentials(options, token):
    try:
        password = cipher().decrypt(token).decode()
    except InvalidToken as exc:
        raise ConfigError('邮件密钥不匹配，请恢复密钥或重新填写授权码。') from exc
    return dict(options, password=password)


def draft(form):
    old, token, revision = saved()
    if form.get('revision') != str(revision):
        raise ConfigError('配置已更新，请刷新后重试。')
    host = form.get('host', '').strip().lower()
    sender = address(form.get('sender', ''))
    username = form.get('username', '').strip() or sender
    name = form.get('name', '').strip() or 'CloudTune'
    port = form.get('port', '')
    security = form.get('security')
    if not domain_name(host) or not re.fullmatch('[0-9]{1,5}', port) or not 0 < int(port) <= 65535:
        raise ConfigError('请填写有效的 SMTP 域名和端口。')
    if not sender or len(username) > 254 or len(name) > 48 or not (name + username).isprintable():
        raise ConfigError('请检查发件邮箱、名称和登录账号。')
    if security not in ('ssl', 'starttls'):
        raise ConfigError('请选择 SSL/TLS 或 STARTTLS。')
    options = dict(host=host, port=int(port), security=security, sender=sender, username=username,
                   name=name, enabled='enabled' in form, features=[f for f in FEATURES if f in form])
    password = form.get('secret', '')
    if not password:
        if not token or any(old[k] != options[k] for k in ('host', 'port', 'security', 'username')):
            raise ConfigError('首次配置或更换服务器、端口、加密方式、登录账号时请填写授权码。')
        return credentials(options, token)
    if len(password) > 1024 or not password.isprintable() or not password.strip():
        raise ConfigError('授权码格式有误。')
    return dict(options, password=password)


def save(db, config, revision):
    row = db.execute('SELECT revision FROM mail_settings WHERE id=1').fetchone()
    if (row[0] if row else 0) != revision:
        raise ConfigError('配置已更新，请刷新后重试。')
    options = dict(config)
    token = cipher(create=True).encrypt(options.pop('password').encode())
    db.execute('INSERT OR REPLACE INTO mail_settings VALUES (1,?,?,?)',
               (json.dumps(options), token, revision + 1))
    db.execute('DELETE FROM email_codes')
    g.pop('smtp_record', None)

