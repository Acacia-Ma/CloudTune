import os
import sqlite3
from pathlib import Path

import pytest

from backend import app as web
from backend import runtime_storage as storage


def test_missing_storage_pages_and_music_api(tmp_path, monkeypatch, caplog):
    app = web.create_app()
    client = app.test_client()
    missing = tmp_path / 'missing.sqlite3'
    monkeypatch.setitem(app.config, 'USAGE_DATABASE', str(missing))
    for path in ('/', '/access/login', '/access/'):
        response = client.get(path)
        assert response.status_code == 503
        assert response.headers['Retry-After'] == '30'
        assert response.headers['CDN-Cache-Control'] == 'no-store'
        html = response.get_data(as_text=True)
        assert '服务暂时不可用' in html and 'missing.sqlite3' not in html
        assert html.split('<code>')[1].split('</code>')[0] in caplog.text
    state = client.get('/access/state')
    assert state.status_code == 500 and state.json['error_code'] == 'service_error'
    assert state.json['request_id'] in caplog.text
    assert client.get('/live').status_code == 204
    assert client.get('/Search?q=song').status_code == 401
    monkeypatch.setattr(web, 'name_v1', lambda *_: {'songs': [{'name': 'sample'}]})
    monkeypatch.setattr(web.api_service, '_get_cookies', lambda: {})
    result = client.get('/Song_V1?id=7&type=name')
    assert result.status_code == 200 and result.json['data']['songs'][0]['name'] == 'sample'
    assert result.headers['Cache-Control'] == 'private, no-store'
    assert not missing.exists()


def test_cache_policy(tmp_path, monkeypatch):
    app = web.create_app()
    monkeypatch.setitem(app.config, 'FRONTEND_DIST', str(tmp_path))
    assets = tmp_path / 'assets'
    assets.mkdir()
    for name in ('index-AbCd12_x.js', 'logo.svg'):
        (assets / name).write_bytes(b'asset')
    client = app.test_client()
    with client.session_transaction() as session:
        session['sid'] = 'test'
    monkeypatch.setitem(app.config, 'USAGE_DATABASE', str(tmp_path / 'missing.db'))
    static = client.get('/assets/index-AbCd12_x.js')
    assert static.status_code == 200 and 'immutable' in static.headers['Cache-Control']
    assert 'Cookie' not in static.vary
    static.close()
    for path in ('/assets/logo.svg', '/assets/missing-12345678.js', '/live'):
        with client.get(path) as response:
            assert 'no-store' in response.headers['Cache-Control']
            assert response.headers['CDN-Cache-Control'] == 'no-store'


def test_health_checks_real_schema_and_never_creates(tmp_path):
    path = tmp_path / 'absent.db'
    with pytest.raises(OSError):
        storage.check_database(path)
    assert not path.exists()
    path.touch()
    with pytest.raises(sqlite3.Error):
        storage.check_database(path)
    app = web.create_app()
    storage.check_database(Path(app.config['USAGE_DATABASE']))


def test_probe_requires_live_and_database(monkeypatch, tmp_path):
    from unittest.mock import MagicMock

    app = web.create_app()
    connection = MagicMock()
    monkeypatch.setattr(storage, 'HTTPConnection', lambda *a, **kw: connection)
    connection.getresponse.return_value.status = 503
    assert storage.main('health') == 1
    connection.getresponse.return_value.status = 204
    assert storage.main('health') == 0
    connection.request.assert_called_with('GET', '/live')
    monkeypatch.delenv('USAGE_DATABASE')
    monkeypatch.delenv('DATA_DIR', raising=False)
    monkeypatch.setenv('DOWNLOADS_DIR', str(tmp_path))
    assert storage.main('health') == 1
    legacy = tmp_path / storage.DB_NAME
    assert not legacy.exists()
    Path(app.config['USAGE_DATABASE']).replace(legacy)
    assert storage.main('health') == 0


def test_prepare_targets_only_owned_files(tmp_path, monkeypatch):
    data, downloads, cookie = (tmp_path / name for name in ('data', 'downloads', 'cookie.txt'))
    downloads.mkdir()
    (downloads / '1-standard-22-raw.mp3').touch()
    (downloads / 'notes.txt').touch()
    seen = {}
    def record(path, owner, mode, **kwargs):
        seen[path] = (owner, mode)
    monkeypatch.setattr(storage, 'fix', record)
    storage.prepare(data, downloads, cookie)
    assert seen[data] == seen[downloads] == (10001, 0o700)
    for name in ('.usage.sqlite3', '.usage.sqlite3-wal', '.setup-complete', '.mail.key', 'setup-code'):
        assert seen[data / name] == (10001, 0o600)
    assert seen[cookie] == (0, 0o440)
    assert seen[downloads / '1-standard-22-raw.mp3'] == (10001, 0o600)
    assert downloads / 'notes.txt' not in seen


@pytest.mark.skipif(os.name != 'posix', reason='Linux container permissions')
def test_repair_on_disk(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, 'APP_ID', os.getgid())
    owner = os.getuid()
    path = tmp_path / 'data'
    path.mkdir()
    path.chmod(0o600)
    storage.fix(path, owner, 0o700, directory=True)
    assert path.stat().st_mode & 0o777 == 0o700
    db = path / storage.DB_NAME
    db.touch(mode=0o400)
    storage.fix(db, owner, 0o600)
    assert db.stat().st_mode & 0o777 == 0o600
    link = path / 'alias'
    link.symlink_to(db)
    with pytest.raises(OSError):
        storage.fix(link, owner, 0o400)
    os.link(db, path / 'copy')
    with pytest.raises(OSError):
        storage.fix(db, owner, 0o400)
    assert db.stat().st_mode & 0o777 == 0o600
