"""Regression contracts for the blog player, server-side cards and private music APIs."""
import re
from types import SimpleNamespace

import pytest

from backend import app as web
from backend.download_tasks import MusicDownloader
from conftest import owner_client, finished


@pytest.fixture
def app(tmp_path, monkeypatch):
    instance = web.create_app(dict(TESTING=True, DOWNLOADS_DIR=str(tmp_path)))
    monkeypatch.setattr(web.api_service, '_get_cookies', lambda: {})
    monkeypatch.setattr(web, 'name_v1', lambda sid: {'songs': [
        {'name': 'Test', 'ar': [{'name': 'Artist'}], 'al': {'name': 'Album', 'picUrl': 'cover'}}
    ]})
    monkeypatch.setattr(web, 'lyric_v1', lambda *_: {'lrc': {'lyric': '[00:01]Test'}})
    monkeypatch.setattr(web, 'playlist_detail', lambda sid, cookies: {
        'id': sid, 'name': 'Blog', 'tracks': [{'id': 7, 'name': 'Test', 'artists': 'Artist',
                                              'album': 'Album', 'picUrl': 'cover', 'durationMs': 12000}]})
    return instance


def csrf(client, path):
    return re.search(rb'name="csrf" value="([^"]+)"', client.get(path).data)[1].decode()


def login(app, email):
    client = app.test_client()
    result = client.post('/access/login', data=dict(csrf=csrf(client, '/access/login'),
                                                   email=email, password='local-test-password'))
    assert result.status_code == 302
    return client


@pytest.fixture
def accounts(app):
    admin = owner_client(app)
    result = admin.post('/access/users', data=dict(action='add', username='listener',
        email='listener@example.org', password='local-test-password', csrf=csrf(admin, '/access/?tab=users')))
    assert result.status_code == 303
    return admin, login(app, 'listener@example.org')


def check_login(response):
    assert response.status_code == 401
    assert response.headers['X-Music-Login'] == 'required'
    assert response.json['success'] is False
    assert 'no-store' in response.headers['Cache-Control']


@pytest.mark.parametrize('path', ['/Song_V1', '/song'])
@pytest.mark.parametrize('origin', [None, 'https://acacia-ma.com'])
def test_blog_player_and_article_fallback(app, monkeypatch, path, origin):
    levels = []

    def audio(sid, level, cookies):
        levels.append(level)
        return {'data': [{'id': sid, 'level': level, 'type': 'mp3', 'size': 1024,
                          'url': '' if level == 'exhigh' else 'https://cdn.example/test.mp3'}]}

    monkeypatch.setattr(web, 'url_v1', audio)
    client = app.test_client()
    headers = {'Origin': origin} if origin else {}
    preflight = client.options(path, headers={**headers, 'Access-Control-Request-Method': 'POST'})
    assert preflight.status_code == 200
    assert 'POST' in preflight.headers['Access-Control-Allow-Methods']
    for level in ('exhigh', 'standard'):
        r = client.post(path, data=dict(url='7', level=level, type='json'), headers=headers)
        assert r.status_code == r.json['status'] == 200 and r.json['success']
        assert r.headers['Access-Control-Allow-Origin'] == '*'
        data = r.json['data']
        assert data['level'] == level
        assert bool(data['url']) == (level == 'standard')
        assert data['lyric'] == '[00:01]Test'
        assert (data['name'], data['ar_name'], data['al_name'], data['pic']) == ('Test', 'Artist', 'Album', 'cover')
    assert client.get(path + '?ids=7').json['data']['level'] == 'standard'
    assert client.post(path, json=dict(id=7, type='url', level='standard')).status_code == 200
    for kind in ('name', 'lyric'):
        assert client.get(path, query_string=dict(id=7, type=kind)).status_code == 200
    assert levels == ['exhigh', 'standard', 'standard', 'standard']


@pytest.mark.parametrize('path', ['/Playlist', '/playlist'])
def test_blog_playlist_legacy_requests(app, path):
    client = app.test_client()
    for response in (client.get(path + '?id=12'), client.post(path, data={'id': '12'}),
                     client.post(path, json={'id': '12'}, headers={'Origin': 'https://acacia-ma.com'})):
        assert response.status_code == 200 and response.json['success']
        assert response.headers['Access-Control-Allow-Origin'] == '*'
        assert response.json['data']['playlist']['tracks'] == [
            dict(id=7, name='Test', artists='Artist', album='Album', picUrl='cover')]


def test_anonymous_private_routes_and_quality(app, monkeypatch):
    def unexpected(*args):
        pytest.fail('private request reached upstream')
    monkeypatch.setattr(web, 'url_v1', unexpected)
    visitor = app.test_client()
    for path in ('search', 'album', 'artist', 'toplist', 'download'):
        for name in (path, path.title()):
            check_login(visitor.get('/' + name + '?id=7'))
            check_login(visitor.post('/' + name, data=dict(id=7, format='task')))
            check_login(visitor.post('/' + name, json=dict(id=7, format='json')))
    for path in ('/song', '/Song_V1'):
        for level in ('lossless', 'hires', 'sky', 'jyeffect', 'jymaster', 'vivid', 'dolby'):
            check_login(visitor.get(path, query_string=dict(ids=7, level=level)))
            check_login(visitor.post(path, data=dict(url='7', level=level, type='json')))
            check_login(visitor.post(path, json=dict(id=7, level=level, type='url')))
    for path in ('/stats', '/health', '/api/info'):
        check_login(visitor.get(path))


def test_no_unexpected_upgrade(app, monkeypatch):
    monkeypatch.setattr(web, 'url_v1', lambda *_: {'data': [{'level': 'lossless', 'url': 'secret-audio'}]})
    for kind in ('json', 'url'):
        result = app.test_client().post('/Song_V1', data=dict(id=7, level='standard', type=kind))
        assert b'secret-audio' not in result.data


def test_member_permissions_and_admin_boundary(accounts, monkeypatch):
    admin, member = accounts
    monkeypatch.setattr(web, 'url_v1', lambda sid, level, _: {'data': [{'level': level, 'url': 'audio'}]})
    monkeypatch.setattr(web, 'album_detail', lambda *_: {'songs': []})
    monkeypatch.setattr(web, 'artist_songs', lambda *_: {'tracks': []})
    monkeypatch.setattr(web, 'toplist_detail', lambda *_: [])
    monkeypatch.setattr(web, 'search_music', lambda *_: [])
    for client in accounts:
        for level in ('standard','exhigh','lossless','hires','sky','jyeffect','jymaster','vivid','dolby'):
            response = client.post('/Song_V1', data=dict(id=7, type='json', level=level))
            assert response.json['data']['level'] == level
        for path in ('Search', 'Album', 'Artist', 'Toplist'):
            assert client.get('/' + path + '?id=7&q=abc').status_code == 200
    for path in ('/stats', '/health', '/api/info'):
        assert member.get(path).status_code == 403
        assert admin.get(path).status_code == 200


def set_download(admin, member, enabled=True):
    with member.session_transaction() as session:
        uid, version = session['account_id'], session['version']
    action = 'grant_download' if enabled else 'revoke_download'
    page = '/access/?tab=users'
    assert f'data-manage="{action}"' in admin.get(page).get_data(as_text=True)
    assert admin.post('/access/users', data=dict(action=action, id=uid, username='listener',
        version=version, csrf=csrf(admin, page))).status_code == 303
    assert member.get('/access/state').json['account']['canDownload'] is enabled


def test_download_permission(accounts):
    admin, member = accounts
    assert admin.get('/access/state').json['account']['canDownload']
    assert not member.get('/access/state').json['account']['canDownload']
    assert member.post('/access/users', data=dict(action='grant_download',
        csrf=member.get('/access/state').json['account']['csrf'])).status_code == 403
    for path in ('/download', '/Download'):
        assert member.get(path + '?id=7').status_code == 403
        assert member.post(path, json=dict(id=7, format='json')).status_code == 403
        assert member.post(path, data=dict(id=7, format='task')).status_code == 403
    set_download(admin, member)
    set_download(admin, member, False)
    audit = admin.get('/access/?tab=audit&kind=user').get_data(as_text=True)
    assert '开通歌曲下载' in audit and '关闭歌曲下载' in audit


def test_task_owner_isolation_and_relogin(app, accounts, monkeypatch):
    admin, member = accounts
    visitor = app.test_client()

    def download(self, *args, **kwargs):
        path = self.download_dir / 'owned.flac'
        path.write_bytes(b'account audio')
        return SimpleNamespace(success=True, file_path=str(path), music_info=SimpleNamespace(name='Owned'))

    monkeypatch.setattr(MusicDownloader, 'download_music_file', download)
    set_download(admin, member)
    payload = dict(id=7, format='task', request_key='a' * 64)
    tokens = [client.post('/Download', data=payload).json['data']['task_id'] for client in accounts]
    assert tokens[0] != tokens[1]
    for owner, other, token in [(admin, member, tokens[0]), (member, admin, tokens[1])]:
        assert finished(owner, token).status_code == 200
        for action in ('status', 'file', 'read', 'complete'):
            data = dict(task_id=token, action=action, offset=1, account_id=1)
            check_login(visitor.post('/download', data=data))
            for path in ('/download', '/Download'):
                denied = other.post(path, data=data)
                assert denied.status_code == 410 and 'data' not in denied.json
        assert owner.post('/download', data=dict(task_id=token, action='status')).json['data']['stage'] == 'ready'

    member.post('/access/logout', data=dict(csrf=csrf(member, '/access/')))
    read = dict(task_id=tokens[1], action='read', offset=8)
    check_login(member.post('/download', data=read))
    again = login(app, 'listener@example.org')
    with again.post('/Download', data=read) as response:
        assert response.data == b'audio'
    for client, token in zip((admin, again), tokens):
        assert client.post('/download', data=dict(task_id=token, action='complete')).status_code == 200


def test_recreated_account_cannot_inherit_download(app, accounts, monkeypatch):
    from backend.download_tasks import _expire
    admin, member = accounts

    def download(self, *args, **kwargs):
        path = self.download_dir / 'private.mp3'
        path.write_bytes(b'private')
        return SimpleNamespace(success=True, file_path=str(path), music_info=SimpleNamespace(name='Private'))

    monkeypatch.setattr(MusicDownloader, 'download_music_file', download)
    set_download(admin, member)
    token = member.post('/download', data=dict(id=7, format='task')).json['data']['task_id']
    try:
        assert finished(member, token).status_code == 200
        set_download(admin, member, False)
        for action in ('status', 'read', 'file', 'complete'):
            assert member.post('/download', data=dict(task_id=token, action=action)).status_code == 403
        set_download(admin, member)
        with member.session_transaction() as session:
            uid, version = session['account_id'], session['version']
        assert admin.post('/access/users', data=dict(action='delete', id=uid, username='listener',
            version=version, csrf=csrf(admin, '/access/?tab=users'))).status_code == 303
        assert admin.post('/access/users', data=dict(action='add', username='listener',
            email='listener@example.org', password='local-test-password',
            csrf=csrf(admin, '/access/?tab=users'))).status_code == 303
        replacement = login(app, 'listener@example.org')
        with replacement.session_transaction() as session:
            assert session['account_id'] == uid
        read = dict(task_id=token, action='read')
        check_login(member.post('/download', data=read))
        assert replacement.post('/download', data=read).status_code == 403
        set_download(admin, replacement)
        assert replacement.post('/download', data=read).status_code == 410
    finally:
        _expire(token)
