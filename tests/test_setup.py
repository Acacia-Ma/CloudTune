import re
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from threading import Barrier

import pytest

from backend import access
from backend.app import create_app


def form(client, code, name='private_owner'):
    page = client.get('/access/setup')
    assert page.status_code == 200 and page.headers['Cache-Control'] == 'no-store'
    assert code.encode() not in page.data
    token = re.search(rb'name="csrf" value="([^"]+)"', page.data)[1].decode()
    return dict(csrf=token, code=code, email=name+"@example.org", username=name, password='long test passphrase',
                confirm='long test passphrase')


def test_first_run_and_restart(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv('ACCESS_PASSWORD', 'obsolete test password')
    client = create_app().test_client()
    path = tmp_path / 'setup-code'
    code = path.read_text().strip()
    assert capsys.readouterr().out.count(code) == 1
    create_app()
    assert code not in capsys.readouterr().out
    assert client.get('/', follow_redirects=True).request.path == '/access/setup'
    assert client.get('/live').status_code == 204
    assert client.get('/search').status_code == 400
    assert client.get('/stats').status_code == 401
    assert client.post('/access/register').status_code == 405
    data = form(client, code)
    assert client.post('/access/setup', data=dict(data, csrf='invalid')).status_code == 403
    for bad in [dict(username='!'), dict(confirm='oops'), dict(password='short')]:
        assert client.post('/access/setup', data=dict(data, **bad)).status_code == 400
    assert client.post('/access/setup', data=data).status_code == 303
    user = client.get('/access/state').json['account']
    assert user['admin'] and user['username'] == 'private_owner'
    assert not path.exists()
    assert (tmp_path / '.setup-complete').exists()
    assert client.post('/access/setup', data=data).status_code == 404
    other = create_app().test_client()
    assert '一次性初始化码' not in capsys.readouterr().out
    assert not path.exists()
    assert other.get('/access/setup').status_code == 404
    assert b'private_owner' not in other.get('/access/login').data
    assert other.get('/access/state').json['account'] is None


def test_setup_expiry_and_limits(tmp_path, monkeypatch, capsys):
    now = [10000]
    monkeypatch.setattr(access.time, 'time', lambda: now[0])
    client = create_app().test_client()
    path = tmp_path / 'setup-code'
    code = path.read_text().strip()
    data = form(client, code)
    for i in range(5):
        assert client.post('/access/setup', data=dict(data, username=str(i), code='wrong')).status_code == 400
    create_app()
    assert path.read_text().strip() == code
    assert client.post('/access/setup', data=data).status_code == 429
    now[0] += 1801
    assert client.post('/access/setup', data=data).status_code == 400
    create_app()
    new = path.read_text().strip()
    assert new != code
    output = capsys.readouterr().out
    assert output.count(code) == 1 and new not in output
    assert client.post('/access/setup', data=data).status_code == 400
    assert client.post('/access/setup', data=dict(data, code=new)).status_code == 303


def test_concurrent_setup(tmp_path, monkeypatch):
    app = create_app()
    code = (tmp_path / 'setup-code').read_text().strip()
    barrier = Barrier(2, timeout=10)
    hash_password = access.generate_password_hash

    def simultaneous_hash(password):
        barrier.wait()
        return hash_password(password)

    monkeypatch.setattr(access, 'generate_password_hash', simultaneous_hash)

    def setup(name):
        client = app.test_client()
        return client.post('/access/setup', data=form(client, code, name)).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(setup, ['first', 'second'])) == [303, 409]
    with closing(sqlite3.connect(tmp_path / 'usage.sqlite3')) as db:
        assert db.execute('SELECT count(*) FROM accounts WHERE admin=1').fetchone() == (1,)


def test_existing_database_does_not_reopen(tmp_path):
    with closing(sqlite3.connect(tmp_path / 'usage.sqlite3')) as db, db:
        db.execute('CREATE TABLE accounts(id INTEGER PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT, admin INTEGER)')
        db.execute("INSERT INTO accounts VALUES (1,'admin','existing_hash',1)")
    assert create_app().test_client().get('/access/setup').status_code == 404
    assert not (tmp_path / 'setup-code').exists()
    with closing(sqlite3.connect(tmp_path / 'usage.sqlite3')) as db, db:
        assert db.execute('SELECT username,password_hash FROM accounts').fetchone() == ('admin','existing_hash')
        db.execute('DELETE FROM accounts')
    with pytest.raises(RuntimeError):
        create_app()
    assert not (tmp_path / 'setup-code').exists()
