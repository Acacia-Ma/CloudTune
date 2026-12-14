import io
import re
import sqlite3
import warnings
from contextlib import closing
from types import SimpleNamespace

import pytest

from backend import reset_admin as cli
from conftest import initialize_owner


OLD = 'original test passphrase'
NEW = 'replacement test passphrase'


@pytest.fixture
def terminal(monkeypatch):
    monkeypatch.setattr(cli, 'sys', SimpleNamespace(
        argv=['reset_admin'], stdin=SimpleNamespace(isatty=lambda: True), stderr=io.StringIO()))
    replies = iter([NEW, NEW])
    monkeypatch.setattr(cli.getpass, 'getpass', lambda _: next(replies))


def login(client, password):
    page = client.get('/access/login')
    csrf = re.search(rb'name="csrf" value="([^"]+)"', page.data)[1].decode()
    return client.post('/access/login', data=dict(csrf=csrf, email='owner@example.org', password=password))


def test_terminal_recovery(terminal, capsys):
    app = initialize_owner(OLD)
    client = app.test_client()
    assert login(client, OLD).status_code == 302
    with closing(sqlite3.connect(cli.existing_database())) as db:
        with db:
            db.execute("INSERT INTO accounts(username,password_hash,admin) VALUES ('listener','unchanged',0)")
            db.execute("INSERT INTO web_sessions SELECT 'other',id,9999999999 FROM accounts WHERE admin=0")
            db.execute("INSERT OR REPLACE INTO login_limits VALUES ('user:owner@example.org',5,9999999999)")
        before = db.execute('SELECT id,email,verified,history_key,version FROM accounts WHERE admin=1').fetchone()
        capsys.readouterr()
        assert cli.main() == 0
        output = capsys.readouterr().out + cli.sys.stderr.getvalue()
        assert 'o***@example.org' in output
        assert not any(value in output for value in ('owner@example.org', NEW, OLD))
        after = db.execute('SELECT id,email,verified,history_key,version FROM accounts WHERE admin=1').fetchone()
        assert after == (*before[:-1], before[-1] + 1)
        assert db.execute('SELECT fingerprint FROM web_sessions').fetchall() == [('other',)]
        assert db.execute('SELECT password_hash FROM accounts WHERE admin=0').fetchone() == ('unchanged',)
        assert db.execute("SELECT actor,target,result FROM admin_events WHERE action='重置密码'").fetchall() == [
            ('服务器终端', 'test_owner', '成功')]
    assert client.get('/stats').status_code == 401
    assert login(client, OLD).status_code == 401
    assert login(client, NEW).status_code == 302


@pytest.mark.parametrize('case', ['short', 'mismatch', 'reuse', 'cancel', 'echo', 'concurrent', 'audit'])
def test_no_partial_reset(terminal, monkeypatch, case):
    initialize_owner(OLD)
    with closing(sqlite3.connect(cli.existing_database())) as db:
        before = db.execute('SELECT password_hash FROM accounts').fetchone()
        sessions = db.execute('SELECT * FROM web_sessions').fetchall()
        if case == 'audit':
            db.execute('DROP TABLE admin_events')
        replies = iter([OLD, OLD] if case == 'reuse' else [NEW, OLD if case == 'mismatch' else NEW])

        def prompt(_):
            if case == 'cancel':
                raise KeyboardInterrupt
            if case == 'echo':
                warnings.warn('echo', cli.getpass.GetPassWarning)
            if case == 'concurrent':
                with db:
                    db.execute('UPDATE accounts SET version=version+1')
            return 'short' if case == 'short' else next(replies)

        monkeypatch.setattr(cli.getpass, 'getpass', prompt)
        assert cli.main() == 1
        assert db.execute('SELECT password_hash FROM accounts').fetchone() == before
        assert db.execute('SELECT * FROM web_sessions').fetchall() == sessions


def test_requires_terminal_and_existing_data(terminal, monkeypatch, tmp_path):
    monkeypatch.delenv('USAGE_DATABASE')
    monkeypatch.setenv('DATA_DIR', str(tmp_path))
    assert cli.main() == 1
    assert not (tmp_path / '.usage.sqlite3').exists()
    cli.sys.argv.append('unexpected')
    assert cli.main() == 2
    cli.sys.argv.pop()
    cli.sys.stdin.isatty = lambda: False
    assert cli.main() == 2
