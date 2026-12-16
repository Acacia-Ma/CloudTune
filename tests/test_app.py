from pathlib import Path

from backend.app import create_app
from conftest import owner_client

FIXTURES = Path(__file__).parent / "fixtures"


def make_app():
    return create_app({
        "TESTING": True,
        "COOKIE_FILE": str(FIXTURES / "missing-cookie.txt"),
        "DOWNLOADS_DIR": str(FIXTURES),
        "FRONTEND_DIST": str(FIXTURES / "spa"),
    })


def admin_client():
    import re
    app = make_app()
    client = app.test_client()
    from conftest import initialize_owner
    initialize_owner('local-test-password', app)
    page = client.get('/access/login')
    token = re.search(rb'name="csrf" value="([^"]+)"', page.data)[1].decode()
    assert client.post('/access/login', data=dict(csrf=token, email='owner@example.org',
                                                 password='local-test-password')).status_code == 302
    return client


def test_health_returns_standard_api_envelope():
    response = admin_client().get("/health")

    assert response.status_code == 200
    body = response.get_json()
    assert body["success"] is True
    assert body["data"]["service"] == "running"


def test_original_case_aliases_share_lowercase_handlers():
    app = make_app()
    rules_by_path = {}
    for rule in app.url_map.iter_rules():
        rules_by_path.setdefault(rule.rule, rule)

    aliases = {
        "/Song_V1": "/song",
        "/Search": "/search",
        "/Playlist": "/playlist",
        "/Album": "/album",
        "/Artist": "/artist",
        "/Toplist": "/toplist",
        "/Download": "/download",
    }

    for alias, canonical_path in aliases.items():
        assert alias in rules_by_path
        assert rules_by_path[alias].endpoint == rules_by_path[canonical_path].endpoint
        assert {"GET", "POST"}.issubset(rules_by_path[alias].methods)


def test_search_keeps_legacy_json_envelope(monkeypatch):
    from backend import app as backend_module

    monkeypatch.setattr(backend_module, "search_music", lambda keyword, cookies, limit: [
        {"id": 7, "name": keyword, "artists": "Artist"}
    ])
    app = make_app()

    response = owner_client(app).post("/search", data={"keyword": "sample", "limit": 10})

    assert response.status_code == 200
    body = response.get_json()
    assert body["success"] is True
    assert body["data"] == [{"id": 7, "name": "sample", "artists": "Artist", "artist_string": "Artist"}]


def test_song_parse_defaults_to_lossless_quality_and_keeps_extended_fields(monkeypatch):
    from backend import app as backend_module

    requested_levels = []
    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{"name": "Sample", "ar": [{"name": "Artist"}], "al": {"name": "Album", "picUrl": ""}}]
    })
    monkeypatch.setattr(backend_module, "url_v1", lambda music_id, level, cookies: (
        requested_levels.append(level) or {"data": [{"url": "https://audio.example/sample.mp3", "size": 1024}]}
    ))
    monkeypatch.setattr(backend_module, "lyric_v1", lambda music_id, cookies: {})

    response = owner_client(make_app()).post("/song", data={"id": "7", "type": "json"})

    assert response.status_code == 200
    assert requested_levels == ["lossless"]
    data = response.get_json()["data"]
    assert data["level"] == "lossless"
    assert "yrc" in data
    assert "is_trial" in data
    assert "trial_duration" in data


def test_song_parse_accepts_vivid_quality(monkeypatch):
    from backend import app as backend_module

    requested_levels = []
    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{"name": "Vivid", "ar": [{"name": "Artist"}], "al": {"name": "Album", "picUrl": ""}}]
    })
    monkeypatch.setattr(backend_module, "url_v1", lambda music_id, level, cookies: (
        requested_levels.append(level)
        or {"data": [{"id": music_id, "url": "https://audio.example/vivid.mp4", "level": level, "size": 2048, "type": "av3a"}]}
    ))
    monkeypatch.setattr(backend_module, "lyric_v1", lambda music_id, cookies: {})

    response = owner_client(make_app()).post(
        "/song", data={"id": "7", "type": "json", "level": "vivid"}
    )

    assert response.status_code == 200
    assert requested_levels == ["vivid"]
    assert response.get_json()["data"]["level"] == "vivid"
    assert response.get_json()["data"]["type"] == "av3a"


def test_song_route_rejects_song_title_before_upstream_detail_lookup(monkeypatch):
    from backend import app as backend_module

    def unexpected_upstream_call(*_args, **_kwargs):
        raise AssertionError("song titles must be rejected before calling upstream")

    monkeypatch.setattr(backend_module, "name_v1", unexpected_upstream_call)
    monkeypatch.setattr(backend_module, "url_v1", unexpected_upstream_call)

    response = owner_client(make_app()).post(
        "/song", data={"url": "程艾影", "type": "json", "level": "vivid"}
    )

    assert response.status_code == 400
    assert response.get_json()["message"] == (
        "单曲解析仅支持数字歌曲 ID 或网易云歌曲链接，请在搜索功能按歌名查找"
    )


def test_song_parse_does_not_fallback_when_requested_quality_has_no_url(monkeypatch):
    from backend import app as backend_module

    requested_levels = []

    def get_url(music_id, level, cookies):
        requested_levels.append(level)
        if level == "lossless":
            return {"data": [{"url": None, "level": "lossless"}]}
        return {"data": [{"url": "https://audio.example/sample.mp3", "level": "standard", "size": 1024}]}

    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{"name": "Sample", "ar": [{"name": "Artist"}], "al": {"name": "Album", "picUrl": ""}}]
    })
    monkeypatch.setattr(backend_module, "url_v1", get_url)
    monkeypatch.setattr(backend_module, "lyric_v1", lambda music_id, cookies: {})

    response = owner_client(make_app()).post(
        "/song", data={"id": "7", "type": "json", "level": "lossless"}
    )

    assert response.status_code == 200
    assert requested_levels == ["lossless"]
    assert response.get_json()["data"]["url"] is None
    assert response.get_json()["data"]["size"] == "0B"
    assert response.get_json()["data"]["level"] == "lossless"


def test_song_parse_preserves_requested_quality_preview(monkeypatch):
    from backend import app as backend_module

    requested_levels = []

    def get_url(music_id, level, cookies):
        requested_levels.append(level)
        if level == "lossless":
            return {"data": [{"url": "https://audio.example/preview.mp3", "level": "lossless", "freeTrialInfo": {"start": 0, "end": 30}}]}
        return {"data": [{"url": "https://audio.example/full.mp3", "level": "standard", "size": 1024}]}

    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{"name": "Sample", "ar": [{"name": "Artist"}], "al": {"name": "Album", "picUrl": ""}}]
    })
    monkeypatch.setattr(backend_module, "url_v1", get_url)
    monkeypatch.setattr(backend_module, "lyric_v1", lambda music_id, cookies: {})

    response = owner_client(make_app()).post(
        "/song", data={"id": "7", "type": "json", "level": "lossless"}
    )

    data = response.get_json()["data"]
    assert requested_levels == ["lossless"]
    assert data["url"] == "https://audio.example/preview.mp3"
    assert data["level"] == "lossless"
    assert data["is_trial"] is True
    assert data["trial_duration"] == 30


def test_song_parse_marks_and_reports_preview_duration(monkeypatch):
    from backend import app as backend_module

    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{"name": "Preview", "ar": [{"name": "Artist"}], "al": {"name": "Album", "picUrl": ""}}]
    })
    monkeypatch.setattr(backend_module, "url_v1", lambda music_id, level, cookies: {
        "data": [{
            "url": "https://audio.example/preview.mp3",
            "level": "standard",
            "size": 481115,
            "freeTrialInfo": {"start": 0, "end": 30040},
        }]
    })
    monkeypatch.setattr(backend_module, "lyric_v1", lambda music_id, cookies: {})

    response = owner_client(make_app()).post(
        "/song", data={"id": "7", "type": "json", "level": "standard"}
    )

    data = response.get_json()["data"]
    assert data["is_trial"] is True
    assert data["trial_duration"] == 30.04


def test_song_parse_returns_error_when_upstream_rejects_quality(monkeypatch):
    from backend import app as backend_module

    requested_levels = []

    def get_url(music_id, level, cookies):
        requested_levels.append(level)
        if level == "hires":
            raise backend_module.APIException("quality is unavailable")
        return {"data": [{"url": "https://audio.example/sample.mp3", "level": "standard", "size": 1024}]}

    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{"name": "Sample", "ar": [{"name": "Artist"}], "al": {"name": "Album", "picUrl": ""}}]
    })
    monkeypatch.setattr(backend_module, "url_v1", get_url)
    monkeypatch.setattr(backend_module, "lyric_v1", lambda music_id, cookies: {})

    response = owner_client(make_app()).post(
        "/song", data={"id": "7", "type": "json", "level": "hires"}
    )

    assert response.status_code == 500
    assert requested_levels == ["hires"]
    assert response.get_json()["success"] is False


def test_song_url_response_keeps_legacy_fields_for_missing_url(monkeypatch):
    from backend import app as backend_module

    requested_levels = []

    def get_url(music_id, level, cookies):
        requested_levels.append(level)
        return {"data": [{"url": None, "level": level}]}

    monkeypatch.setattr(backend_module, "url_v1", get_url)

    response = owner_client(make_app()).post(
        "/song", data={"id": "7", "type": "url", "level": "lossless"}
    )

    assert response.status_code == 200
    assert requested_levels == ["lossless"]
    assert response.get_json()["data"]["url"] is None
    assert response.get_json()["data"]["size_formatted"] == "0B"


def test_download_does_not_fallback_when_requested_quality_has_no_url(monkeypatch):
    from types import SimpleNamespace

    from backend import app as backend_module

    requested_levels = []
    download_qualities = []

    def get_url(music_id, level, cookies):
        requested_levels.append(level)
        if level == "lossless":
            return {"data": [{"url": None, "level": "lossless"}]}
        return {"data": [{"url": "https://audio.example/sample.mp3", "level": "standard", "type": "mp3", "size": 1024}]}

    monkeypatch.setattr(backend_module, "url_v1", get_url)
    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{
            "name": "Sample", "ar": [{"name": "Artist"}],
            "al": {"name": "Album", "picUrl": ""}, "dt": 1000,
        }]
    })
    monkeypatch.setattr(
        backend_module.api_service.downloader,
        "download_music_file",
        lambda music_id, quality, meta_fields=None: (
            download_qualities.append(quality)
            or SimpleNamespace(success=True, file_path=str(FIXTURES / "sample.mp3"))
        ),
    )

    response = owner_client(make_app()).post(
        "/download", data={"id": "7", "quality": "lossless", "format": "json"}
    )

    assert response.status_code == 404
    assert requested_levels == ["lossless"]
    assert download_qualities == []


def test_download_defaults_to_lossless_quality(monkeypatch):
    from types import SimpleNamespace

    from backend import app as backend_module

    requested_levels = []
    download_qualities = []
    monkeypatch.setattr(backend_module, "url_v1", lambda music_id, level, cookies: (
        requested_levels.append(level)
        or {"data": [{"url": "https://audio.example/sample.mp3", "level": level, "type": "mp3", "size": 1024}]}
    ))
    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{
            "name": "Sample", "ar": [{"name": "Artist"}],
            "al": {"name": "Album", "picUrl": ""}, "dt": 1000,
        }]
    })
    monkeypatch.setattr(
        backend_module.api_service.downloader,
        "download_music_file",
        lambda music_id, quality, meta_fields=None: (
            download_qualities.append(quality)
            or SimpleNamespace(success=True, file_path=str(FIXTURES / "sample.mp3"))
        ),
    )

    response = owner_client(make_app()).post("/download", data={"id": "7", "format": "json"})

    assert response.status_code == 200
    assert requested_levels == ["lossless"]
    assert download_qualities == ["lossless"]
    assert response.get_json()["data"]["quality"] == "lossless"


def test_file_download_uses_temporary_storage_and_cleans_up_after_response_close(monkeypatch):
    from types import SimpleNamespace

    from backend import app as backend_module

    persistent_downloads = FIXTURES / "download-response-test"
    temporary_root = FIXTURES / "download-response-temporary-test"
    temporary_path = temporary_root / "request-download"
    persistent_downloads.mkdir(exist_ok=True)
    temporary_root.mkdir(exist_ok=True)
    temporary_path.mkdir()
    cleanup_called = False

    def cleanup_temporary_download():
        nonlocal cleanup_called
        cleanup_called = True
        for path in temporary_path.iterdir():
            path.unlink()
        temporary_path.rmdir()

    temporary_directory = SimpleNamespace(
        name=str(temporary_path),
        cleanup=cleanup_temporary_download,
    )
    monkeypatch.setattr(
        backend_module.tempfile,
        "TemporaryDirectory",
        lambda prefix: temporary_directory,
    )

    def write_download(download_dir, music_id, quality, meta_fields=None):
        file_path = Path(download_dir) / "Artist - Sample.mp3"
        file_path.write_bytes(b"sample audio")
        return SimpleNamespace(success=True, file_path=str(file_path), file_size=12)

    def make_downloader(download_dir):
        path = Path(download_dir)
        return SimpleNamespace(
            download_dir=path,
            download_music_file=lambda music_id, quality, meta_fields=None: write_download(
                path, music_id, quality, meta_fields
            ),
        )

    monkeypatch.setattr(backend_module, "MusicDownloader", make_downloader)
    monkeypatch.setattr(
        backend_module.api_service.downloader,
        "download_music_file",
        lambda music_id, quality, meta_fields=None: write_download(
            backend_module.api_service.downloader.download_dir,
            music_id,
            quality,
            meta_fields,
        ),
    )
    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{
            "name": "Sample", "ar": [{"name": "Artist"}],
            "al": {"name": "Album", "picUrl": ""}, "dt": 1000,
        }]
    })
    monkeypatch.setattr(backend_module, "url_v1", lambda music_id, quality, cookies: {
        "data": [{"url": "https://audio.example/sample.mp3", "type": "mp3", "size": 12}]
    })

    app = create_app({
        "TESTING": True,
        "COOKIE_FILE": str(FIXTURES / "missing-cookie.txt"),
        "DOWNLOADS_DIR": str(persistent_downloads),
        "FRONTEND_DIST": str(FIXTURES / "spa"),
    })
    try:
        with owner_client(app).post("/download", data={"id": "7"}, buffered=False) as response:
            assert response.status_code == 200
            assert response.data == b"sample audio"
            assert (temporary_path / "Artist - Sample.mp3").is_file()
            assert list(persistent_downloads.iterdir()) == []

        assert cleanup_called is True
        assert not temporary_path.exists()
        assert list(temporary_root.iterdir()) == []
    finally:
        for path in persistent_downloads.iterdir():
            path.unlink()
        persistent_downloads.rmdir()
        if temporary_path.exists():
            for path in temporary_path.iterdir():
                path.unlink()
            temporary_path.rmdir()
        for path in temporary_root.iterdir():
            path.rmdir() if path.is_dir() else path.unlink()
        temporary_root.rmdir()


def test_download_accepts_vivid_quality(monkeypatch):
    from types import SimpleNamespace

    from backend import app as backend_module

    requested_levels = []
    monkeypatch.setattr(backend_module, "url_v1", lambda music_id, level, cookies: (
        requested_levels.append(level)
        or {"data": [{"url": "https://audio.example/vivid.mp4", "level": level, "type": "mp4", "size": 2048}]}
    ))
    monkeypatch.setattr(backend_module, "name_v1", lambda music_id: {
        "songs": [{
            "name": "Vivid", "ar": [{"name": "Artist"}],
            "al": {"name": "Album", "picUrl": ""}, "dt": 1000,
        }]
    })
    monkeypatch.setattr(
        backend_module.api_service.downloader,
        "download_music_file",
        lambda music_id, quality, meta_fields=None: (
            SimpleNamespace(success=True, file_path=str(FIXTURES / "sample.mp4"))
        ),
    )

    response = owner_client(make_app()).post(
        "/download", data={"id": "7", "quality": "vivid", "format": "json"}
    )

    assert response.status_code == 200
    assert requested_levels == ["vivid"]
    assert response.get_json()["data"]["quality"] == "vivid"
    assert response.get_json()["data"]["quality_name"] == "臻音全景声"


def test_default_cors_matches_legacy_wildcard():
    response = make_app().test_client().get("/health", headers={"Origin": "https://client.example"})

    assert response.headers["Access-Control-Allow-Origin"] == "*"
    assert response.headers["Access-Control-Allow-Headers"] == "Content-Type,Authorization"
    assert response.headers["Access-Control-Allow-Methods"] == "GET,POST,OPTIONS"


def test_root_serves_built_spa_entry():
    response = admin_client().get("/")

    assert response.status_code == 200
    assert b"Vue app" in response.data


def test_api_routes_use_lowercase_paths_and_keep_methods():
    app = make_app()
    paths = ['/song', '/search', '/playlist', '/album', '/artist', '/toplist', '/download']
    registered = {(rule.rule, method) for rule in app.url_map.iter_rules() for method in rule.methods}

    assert {(path, method) for path in paths for method in ('GET', 'POST')} <= registered
    assert {('/health', 'GET'), ('/api/info', 'GET')} <= registered
    assert ('/stats', 'GET') in registered
    assert ('/stats', 'POST') not in registered


def test_stats_counts_only_api_requests():
    client = admin_client()
    before = client.get('/stats').get_json()['data']
    for path in ('/', '/assets/index.js', '/assets/index.css', '/assets/cover.jpg', '/unknown'):
        client.get(path)
    client.options('/search')
    client.get('/api/info')
    after = client.get('/stats').get_json()['data']
    assert after['total'] == before['total'] + 1
    assert after['recent'][0]['path'] == '/api/info'
    assert all(row['path'] not in ('/', '/unknown') and not row['path'].startswith('/assets/')
               for row in after['endpoints'])


def test_stats_does_not_reset_during_http_requests():
    client = admin_client()
    assert client.get('/health').status_code == 200
    before = client.get('/stats').get_json()['data']
    assert before['total'] > 0

    assert client.post('/stats', data={'reset': '1'}).status_code == 405
    after = client.get('/stats?reset=1').get_json()['data']
    assert after['total'] == before['total']
    assert after['endpoints'] == before['endpoints']
    assert after['recent'] == before['recent']


def test_api_info_reports_all_qualities_accepted_by_routes():
    response = admin_client().get("/api/info")
    qualities = response.get_json()["data"]["supported_qualities"]

    assert qualities == [
        "standard", "exhigh", "lossless", "hires", "sky", "jyeffect", "jymaster", "vivid", "dolby"
    ]

def test_music_id_inputs_and_redirect_budget(monkeypatch):
    import requests
    from backend.app import api_service

    calls = []
    targets = iter(["/next", "https://music.163.com/#/song?id=42"])

    def redirect(url, **options):
        assert options == dict(allow_redirects=False, stream=True, timeout=5)
        calls.append(url)
        result = requests.Response()
        result.status_code = 302
        result.headers["Location"] = next(targets)
        result._content_consumed = True
        return result

    monkeypatch.setattr(requests, "get", redirect)
    for value in [42, "42", "http://music.163.com/song?id=42", "https://y.music.163.com/m/song?id=42"]:
        assert api_service._extract_music_id(value) == "42"
    assert calls == []
    assert api_service._extract_music_id("https://163cn.tv/first") == "42"
    assert calls == ["https://163cn.tv/first", "https://163cn.tv/next"]
    targets = iter(["https://example.org/song?id=42"])
    assert not api_service._extract_music_id("https://163cn.tv/first")
    assert len(calls) == 3
    targets = iter(["/loop"] * 3)
    assert not api_service._extract_music_id("https://163cn.tv/loop")
    assert len(calls) == 6


def test_legacy_routes_reject_unrecognized_links_without_network(monkeypatch):
    import requests

    def unexpected(*args, **kwargs):
        raise AssertionError("unexpected outbound request")

    monkeypatch.setattr(requests.sessions.Session, "request", unexpected)
    client = owner_client(make_app())
    for path in ["/Song_V1", "/Download"]:
        for value in ["https://example.org/song?id=42", "http://163cn.tv/sample"]:
            response = client.post(path, json={"id": value})
            assert response.status_code == 400
            assert response.json["status"] == 400 and response.json["success"] is False


def test_legacy_error_envelope_has_safe_correlated_diagnostics(monkeypatch, caplog):
    import requests
    from backend import app as module

    def offline(*_args):
        try:
            raise requests.Timeout("private-diagnostic-marker")
        except requests.Timeout as error:
            raise module.APIException("private-diagnostic-marker") from error

    monkeypatch.setattr(module, "url_v1", offline)
    client = make_app().test_client()
    response = client.get("/Song_V1?ids=42&type=url")
    body = response.json
    assert response.status_code == body["status"] == 500 and body["success"] is False
    assert body["error_code"] == "upstream_connection"
    assert body["message"] == "暂时连不上网易云音乐，请稍后重试"
    assert body["request_id"] in caplog.text and "Timeout" in caplog.text
    assert "private-diagnostic-marker" not in response.get_data(as_text=True) + caplog.text

def test_queue_duration_metadata_is_opt_in(monkeypatch):
    from backend.music_api import duration_fields
    client = owner_client(make_app())
    monkeypatch.setattr("backend.app.search_music", lambda *_: [
        {"id": 9, "name": "A", **duration_fields({"dt": 203400})}])
    assert client.post('/search', data={"keyword": "A"}).json['data'] == [{"id": 9, "name": "A"}]
    assert client.post('/search', data={"keyword": "A", "with_duration": "1"}).json['data'][0]['durationMs'] == 203400


def test_saved_queue_durations_require_login_and_batch(monkeypatch):
    from backend.app import api_service
    import json
    path = '/access/queue-durations'
    assert make_app().test_client().post(path, json={'ids': [7]}).status_code == 401
    client = admin_client()
    assert client.post(path, json={'ids': [1] * 101}).status_code == 400
    def details(payload, cookies):
        assert [row['id'] for row in json.loads(payload)] == [7, 8]
        return {'songs': [{'id': 7, 'dt': 203100}, {'id': 8, 'dt': 0}, {'id': 9, 'dt': 100}]}
    monkeypatch.setattr(api_service.netease_api, '_song_detail_eapi', details)
    assert client.post(path, json={'ids': [7, 8, 7]}).json['data'] == {'7': 203100}
