import re
import sqlite3
from contextlib import closing

from werkzeug.security import generate_password_hash

from backend import account_mail as mail
from backend.app import create_app
from backend import mail_settings as smtp
from backend.usage import connect
from conftest import initialize_owner

PASSWORD = 'original test passphrase'
NEW = 'different test passphrase'


def csrf(client, url):
    response = client.get(url)
    assert response.status_code == 200
    return re.search(rb'name="csrf" value="([^"]+)"', response.data)[1].decode()


def login(client, email, password=PASSWORD):
    return client.post('/access/login', data=dict(email=email, password=password, csrf=csrf(client, '/access/login')))


def test_upgrade_retains_history_and_disables_old_name(tmp_path):
    with closing(sqlite3.connect(tmp_path / 'usage.sqlite3')) as db, db:
        db.execute('CREATE TABLE accounts(id INTEGER PRIMARY KEY,username TEXT UNIQUE,admin INTEGER,password_hash TEXT,history_key TEXT)')
        db.execute('INSERT INTO accounts VALUES(9,?,1,?,?)', ('legacy', generate_password_hash(PASSWORD), 'history-9'))
    app = create_app()
    c = app.test_client()
    assert login(c, 'legacy').location.endswith('?tab=account')
    assert c.get('/access/state').json['login_required']
    assert c.get('/stats').status_code == 403
    token = csrf(c, '/access/?tab=account')
    data = dict(email='Me@Example.org', current='wrong', csrf=token)
    c.post('/access/email', data=data)
    assert c.get('/access/state').json['login_required']
    c.post('/access/email', data=dict(data, current=PASSWORD))
    account = c.get('/access/state').json['account']
    assert account['historyKey'] == 'history-9' and account['admin']
    assert 'email' not in account
    assert c.get('/access/recover').status_code == 404
    assert c.post('/access/nickname', data=dict(csrf=account['csrf'], username='彩云')).status_code == 303
    assert c.get('/access/state').json['account']['username'] == '彩云'
    assert login(app.test_client(), 'legacy').status_code == 401
    assert login(app.test_client(), '彩云').status_code == 401
    assert login(app.test_client(), 'ME@example.org').status_code == 302


def enable(app):
    with app.app_context(), closing(connect()) as db, db:
        smtp.save(db, dict(smtp.saved()[0], enabled=True, host='mail.example.org', sender='studio@example.org',
                           username='studio@example.org', password='dummy-secret'), 0)


def mailbox(monkeypatch):
    sent = []
    monkeypatch.setattr(mail, 'deliver', lambda config, email, subject, text: sent.append((email, subject, text)))
    monkeypatch.setattr(mail._pool, 'submit', lambda fn: fn())
    return sent


def otp(sent):
    return re.search('[0-9A-F]{12}', sent[-1][2])[0]


def test_setup_invite_reset_and_revoke(tmp_path, monkeypatch, caplog):
    sent = mailbox(monkeypatch)
    app = create_app()
    admin, member, guest = (app.test_client() for _ in range(3))
    owner = 'owner@example.org'
    email = 'listener@example.org'
    data = dict(code=(tmp_path/'setup-code').read_text().strip(), email=owner, purpose='setup',
                csrf=csrf(admin, '/access/setup'))
    assert admin.post('/access/email-code', data=data).status_code == 404
    assert not sent
    payload = dict(data, username='演示', password=PASSWORD, confirm=PASSWORD)
    assert admin.post('/access/setup', data=payload).status_code == 303
    enable(app)
    token = csrf(admin, '/access/?tab=users')
    invite = dict(action='add', email=email, username='听众', csrf=token)
    assert admin.post('/access/users', data=invite).status_code == 303
    assert sent[-1][0] == email
    invitation = otp(sent)
    assert email.encode() not in admin.get('/access/?tab=users').data
    assert login(guest, email).status_code == 401
    url = '/access/recover?invite=1'
    accept = dict(email=email, otp=invitation, password=PASSWORD, confirm=PASSWORD, csrf=csrf(member, url))
    assert member.post('/access/recover', data=accept).status_code == 400
    assert member.post(url, data=accept).status_code == 303
    assert member.post(url, data=accept).status_code == 400
    assert login(member, email).status_code == 302
    now = mail.time.time()
    monkeypatch.setattr(mail.time, 'time', lambda: now+61)
    request = dict(email=email, purpose='recover', csrf=csrf(guest, '/access/recover'))
    unknown = guest.post('/access/email-code', data=dict(request, email='unknown@example.org'))
    count = len(sent)
    assert guest.post('/access/email-code', data=request).json == unknown.json
    assert guest.post('/access/email-code', data=request).json == unknown.json
    assert len(sent) == count+1
    reset = dict(request, otp=otp(sent), password=NEW, confirm=NEW)
    assert guest.post('/access/recover', data=reset).status_code == 303
    assert guest.post('/access/recover', data=reset).status_code == 400
    assert member.get('/access/state').json['login_required']
    assert login(member, email, NEW).status_code == 302
    assert all(x not in caplog.text for x in [email, owner, invitation, reset['otp'], NEW])


def test_verify_and_change_email(monkeypatch):
    app = initialize_owner(PASSWORD)
    sent = mailbox(monkeypatch)
    enable(app)
    first, other = app.test_client(), app.test_client()
    owner = 'owner@example.org'
    assert login(first, owner).status_code == login(other, owner).status_code == 302
    token = csrf(first, '/access/?tab=account')
    data = dict(csrf=token, email='new@example.org', current=PASSWORD, purpose='bind')
    assert first.post('/access/email-code', data=dict(data, current='bad')).status_code == 403
    assert first.post('/access/email-code', data=data).status_code == 200
    first.post('/access/email', data=dict(data, otp='wrong'))
    assert not other.get('/access/state').json['login_required']
    first.post('/access/email', data=dict(data, otp=otp(sent)))
    assert other.get('/access/state').json['login_required']
    assert login(other, owner).status_code == 401
    assert login(other, data['email']).status_code == 302
    assert b'n***@example.org' in other.get('/access/?tab=account').data
    token = csrf(other, '/access/?tab=account')
    other.post('/access/password', data=dict(csrf=token, current=PASSWORD, new=NEW, confirm=NEW))
    assert sent[-1][1] == '密码已修改'


def test_expiry_and_attempts(monkeypatch):
    from backend.usage import connect
    app = create_app()
    email = 'listener@example.org'
    with app.app_context(), closing(connect()) as db, db:
        code = mail.issue(db, 'bind', email, '1:0')
        for _ in range(5):
            assert not mail.consume(db, 'bind', email, '1:0', 'wrong')
        assert not mail.consume(db, 'bind', email, '1:0', code)
        code = mail.issue(db, 'bind', email, '1:0')
        now = mail.time.time()
        monkeypatch.setattr(mail.time, 'time', lambda: now + 601)
        assert not mail.consume(db, 'bind', email, '1:0', code)


def test_smtp_failure_is_generic(monkeypatch, caplog):
    mailbox(monkeypatch)
    def failure(*args):
        raise OSError('sensitive sender, credential, code')
    monkeypatch.setattr(mail, 'deliver', failure)
    app = create_app()
    enable(app)
    with app.app_context():
        assert not mail.send('recipient@example.org', 'verification', 'secret-code')
    assert 'sensitive sender' not in caplog.text
    assert 'recipient@example.org' not in caplog.text
    assert 'secret-code' not in caplog.text


def admin_form(app):
    client = app.test_client()
    assert login(client, 'owner@example.org').status_code == 302
    return client, dict(csrf=csrf(client, '/access/?tab=mail'), current=PASSWORD, action='test',
                        recipient='demo@example.org', sender='sender@example.org', secret='mock-app-key',
                        revision='0', host='smtp.example.org', security='ssl', port='465', bind='on')


def test_mail_draft_and_persistence(monkeypatch, tmp_path):
    app = initialize_owner(PASSWORD)
    sent = mailbox(monkeypatch)
    monkeypatch.setattr(smtp, 'public_addresses', lambda *args: [])
    c, form = admin_form(app)
    url = '/access/mail'
    assert c.post(url, data=dict(form, csrf='invalid')).status_code == 403
    assert c.post(url, data=dict(form, current='wrong')).status_code == 403
    assert c.post(url, data=form).status_code == 200
    assert len(sent) == 1 and not (tmp_path / '.mail.key').exists()
    assert c.post(url, data=dict(form, action='save', enabled='on', recover='on')).status_code == 200
    assert (tmp_path / '.mail.key').exists()
    assert b'mock-app-key' not in (tmp_path / 'usage.sqlite3').read_bytes()
    assert b'mock-app-key' not in c.get('/access/?tab=mail').data
    assert c.post(url, data=form).status_code == 409
    with create_app().app_context():
        options, token, version = smtp.saved()
        assert version == 1 and smtp.credentials(options, token)['password'] == form['secret']
        assert smtp.active('bind') and not smtp.active('invite')
    assert c.get('/access/recover').status_code == 200
    assert c.get('/access/recover?invite=1').status_code == 404
    reuse = dict(form, revision='1', secret='')
    for key, value in [('host','other.example.org'), ('username','other'), ('security','starttls'), ('port','587')]:
        assert c.post(url, data={**reuse, key:value}).status_code == 400
    assert c.post(url, data=reuse).status_code == 200
    audit = c.get('/access/?tab=audit&kind=mail').get_data(as_text=True)
    assert '测试邮件' in audit and '保存邮件设置' in audit
    assert all(form[k] not in audit for k in ['sender','recipient','secret','current'])
    (tmp_path / '.mail.key').unlink()
    assert c.post(url, data=reuse).status_code == 400
    assert c.post(url, data=dict(reuse, action='disable')).status_code == 200
    assert c.get('/access/recover').status_code == 404


def test_mail_permissions_and_limits(monkeypatch):
    app = initialize_owner(PASSWORD)
    c, form = admin_form(app)
    other = app.test_client()
    assert other.post('/access/mail', data=form).status_code == 403
    c.post('/access/users', data=dict(action='add', csrf=form['csrf'], email='other@example.org',
                                     username='other', password=PASSWORD))
    assert login(other, 'other@example.org').status_code == 302
    assert b'id="smtp"' not in other.get('/access/?tab=mail').data
    assert other.post('/access/mail', data=dict(form, csrf=csrf(other, '/access/?tab=account'))).status_code == 403

    def failure(*args):
        raise mail.smtplib.SMTPAuthenticationError(535, b'secret-info')
    monkeypatch.setattr(mail, 'deliver', failure)
    for _ in range(5):
        result = c.post('/access/mail', data=form)
        assert result.status_code == 502 and '认证失败' in result.json['message']
        assert b'secret-info' not in result.data
    assert c.post('/access/mail', data=form).status_code == 429


def test_mail_public_endpoint(monkeypatch):
    import pytest
    import socket
    from unittest.mock import Mock

    rows = [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('8.8.8.8', 465))]
    dns = Mock(return_value=rows)
    sock = Mock()
    monkeypatch.setattr(socket, 'getaddrinfo', dns)
    monkeypatch.setattr(socket, 'socket', Mock(return_value=sock))
    mail.PublicSMTP()._get_socket('smtp.example.org', 465, 10)
    dns.assert_called_once()
    sock.connect.assert_called_once_with(('8.8.8.8', 465))
    for ip in ['127.0.0.1', '169.254.169.254', '168.63.129.16', '192.168.0.1', '::1', '::ffff:127.0.0.1']:
        dns.return_value = rows + [(socket.AF_INET, socket.SOCK_STREAM, 6, '', (ip, 465))]
        with pytest.raises(smtp.ConfigError):
            mail.PublicSMTP()._get_socket('smtp.example.org', 465, 10)
    assert sock.connect.call_count == 1


def test_tls_before_authentication_and_html(monkeypatch):
    from unittest.mock import MagicMock

    for security, driver in [('ssl', 'PublicSSL'), ('starttls', 'PublicSMTP')]:
        transport = MagicMock()
        monkeypatch.setattr(mail, driver, transport)
        config = dict(host='mail.example.org', security=security, port=465 if security == 'ssl' else 587,
                      name='云音解析', sender='sender@example.org', username='sender', password='test-secret')
        mail.deliver(config, 'listener@example.org', '测试', 'hello <tag>')
        client = transport.return_value.__enter__.return_value
        expected = ['starttls'] if security == 'starttls' else []
        assert [call[0] for call in client.method_calls] == expected + ['login', 'send_message']
        message = client.send_message.call_args.args[0]
        assert 'hello <tag>' in message.get_body(('plain',)).get_content()
        assert 'hello &lt;tag&gt;' in message.get_body(('html',)).get_content()
        assert 'test-secret' not in str(message)


def test_invite_lifecycle(monkeypatch):
    app = initialize_owner(PASSWORD)
    enable(app)
    sent = mailbox(monkeypatch)
    c, form = admin_form(app)
    guest = app.test_client()
    assert '接受邀请' not in guest.get('/access/login').get_data(as_text=True)
    email = 'pending@example.org'
    change = dict(csrf=form['csrf'], username='pending')
    c.post('/access/users', data=dict(change, email=email, action='add'))
    assert sent[0][2].startswith('http://localhost/access/recover?invite=1')
    original = otp(sent)
    def pending():
        with app.app_context(), closing(connect()) as db:
            return db.execute('SELECT id,version FROM accounts WHERE invited=1').fetchone()
    uid, version = pending()
    data = dict(change, id=uid, version=str(version))
    assert '重新发送邀请' in c.get('/access/?tab=users').get_data(as_text=True)
    url = '/access/recover?invite=1'
    activate = dict(csrf=csrf(guest, url), email=email, password=PASSWORD, confirm=PASSWORD, otp=original)
    now = mail.time.time()
    monkeypatch.setattr(mail.time, 'time', lambda: now+61)
    c.post('/access/users', data=dict(data, action='resend'))
    assert len(sent) == 2 and pending()[1] != version
    assert guest.post(url, data=activate).status_code == 400
    c.post('/access/users', data=dict(data, action='revoke'))
    assert pending()
    with app.app_context(), closing(connect()) as db, db:
        db.execute('UPDATE accounts SET invite_until=1 WHERE invited=1')
    assert '邀请已过期' in c.get('/access/?tab=users').get_data(as_text=True)
    assert guest.post(url, data=dict(activate, otp=otp(sent))).status_code == 400
    guest.post('/access/email-code', data=dict(activate, purpose='invite'))
    assert len(sent) == 2
    c.post('/access/users', data=dict(data, version=str(pending()[1]), action='revoke'))
    assert not pending()
