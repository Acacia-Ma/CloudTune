import json
from types import SimpleNamespace

import pytest

from backend import music_api
from backend.music_api import APIConstants, NeteaseAPI


def capture_http_request(monkeypatch, captured):
    def fake_post(url, headers, cookies, data, timeout):
        captured["url"] = url
        captured["headers"] = headers
        captured["cookies"] = cookies
        captured["data"] = data
        captured["timeout"] = timeout
        return SimpleNamespace(text='{"code":200,"data":[]}', raise_for_status=lambda: None)

    monkeypatch.setattr(music_api.requests, "post", fake_post)


@pytest.mark.parametrize(
    ("quality", "encode_type"),
    [
        ("hires", "flac"),
        ("sky", "flac"),
        ("jyeffect", "flac"),
        ("jymaster", "flac"),
        ("vivid", "mp3"),
        ("dolby", "mp4"),
    ],
)
def test_high_quality_requests_use_android_client_profile(monkeypatch, quality, encode_type):
    captured = {}
    api = NeteaseAPI()

    def capture_payload(url, payload):
        captured["url"] = url
        captured["payload"] = dict(payload)
        return "encrypted-params"

    monkeypatch.setattr(api.crypto_utils, "encrypt_params", capture_payload)
    capture_http_request(monkeypatch, captured)

    api.get_song_url(123, quality, {"MUSIC_U": "token"})

    payload = captured["payload"]
    client_config = json.loads(payload["header"])
    assert payload["encodeType"] == encode_type
    assert client_config["os"] == "android"
    assert client_config["appver"] == "9.5.61"
    assert captured["cookies"]["os"] == "android"
    assert captured["cookies"]["appver"] == "9.5.61"
    assert "Android" in captured["headers"]["User-Agent"]


def test_standard_quality_keeps_pc_client_profile(monkeypatch):
    captured = {}
    api = NeteaseAPI()

    def capture_payload(_url, payload):
        captured["payload"] = dict(payload)
        return "encrypted-params"

    monkeypatch.setattr(api.crypto_utils, "encrypt_params", capture_payload)
    capture_http_request(monkeypatch, captured)

    api.get_song_url(123, "standard", {"MUSIC_U": "token"})

    client_config = json.loads(captured["payload"]["header"])
    assert client_config["os"] == "pc"
    assert captured["payload"]["encodeType"] == "flac"
    assert captured["headers"]["User-Agent"] == APIConstants.USER_AGENT
    assert captured["cookies"]["os"] == "pc"
