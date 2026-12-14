import json
import os
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

PROJECT_ROOT = Path(__file__).resolve().parents[1]


def test_qr_login_module_imports_from_backend_package():
    result = subprocess.run(
        [sys.executable, "-c", "import backend.qr_login"],
        cwd=PROJECT_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr


def test_qr_login_uses_string_key_and_status_cookie_tuple(monkeypatch):
    from backend import qr_login as qr_module

    saved_cookies = []

    class FakeQRLoginManager:
        def __init__(self):
            self.statuses = iter([
                (801, {}),
                (802, {}),
                (803, {"MUSIC_U": "token", "NMTID": "device"}),
            ])

        def create_qr_login(self):
            return "qr-key"

        def check_qr_login(self, qr_key):
            assert qr_key == "qr-key"
            return next(self.statuses)

    monkeypatch.setattr(qr_module, "QRLoginManager", FakeQRLoginManager)
    monkeypatch.setattr(qr_module.time, "sleep", lambda _seconds: None)
    client = qr_module.QRLoginClient("unused-cookie.txt")
    monkeypatch.setattr(client, "check_existing_login", lambda: False)
    monkeypatch.setattr(client, "save_cookie", lambda cookie: saved_cookies.append(cookie) or True)

    assert client.interactive_login() == (True, None)
    assert saved_cookies == ["MUSIC_U=token; NMTID=device; os=pc; appver=8.9.70"]


def test_qr_login_accepts_json_string_wrapped_status(monkeypatch):
    from backend.music_api import QRLoginManager

    manager = QRLoginManager()
    response = SimpleNamespace(
        text=json.dumps(json.dumps({"code": 801})),
        headers={},
        cookies=SimpleNamespace(get_dict=lambda: {}),
    )
    monkeypatch.setattr(manager.http_client, "post_request_full", lambda *_args: response)

    assert manager.check_qr_login("qr-key") == (801, {})


def test_qr_login_collects_all_cookies_from_success_response(monkeypatch):
    from backend.music_api import QRLoginManager

    manager = QRLoginManager()
    response = SimpleNamespace(
        text=json.dumps({"code": 803}),
        headers={},
        cookies=SimpleNamespace(get_dict=lambda: {"MUSIC_U": "token", "NMTID": "device"}),
    )
    monkeypatch.setattr(manager.http_client, "post_request_full", lambda *_args: response)

    assert manager.check_qr_login("qr-key") == (803, {"MUSIC_U": "token", "NMTID": "device"})


def test_qr_cookie_serialization_adds_legacy_pc_profile():
    from backend.qr_login import QRLoginClient

    cookie = QRLoginClient._serialize_cookie_data({"MUSIC_U": "token", "NMTID": "device"})

    assert cookie == "MUSIC_U=token; NMTID=device; os=pc; appver=8.9.70"


def test_qr_login_reports_expired_status_code(monkeypatch):
    from backend import qr_login as qr_module

    class FakeQRLoginManager:
        def create_qr_login(self):
            return "qr-key"

        def check_qr_login(self, qr_key):
            return 800, {}

    monkeypatch.setattr(qr_module, "QRLoginManager", FakeQRLoginManager)
    client = qr_module.QRLoginClient("unused-cookie.txt")
    monkeypatch.setattr(client, "check_existing_login", lambda: False)

    success, message = client.interactive_login()

    assert success is False
    assert "二维码已过期" in message


def test_qr_login_uses_configured_cookie_file(monkeypatch):
    from backend import qr_login as qr_module

    cookie_path = Path("configured-cookie.txt")
    monkeypatch.setenv("COOKIE_FILE", os.fspath(cookie_path))

    client = qr_module.QRLoginClient()

    assert client.cookie_file == cookie_path
