from threading import Event
from types import SimpleNamespace

import pytest

from conftest import owner_client, finished

from backend import download_tasks as jobs
from backend.app import create_app
from backend.music_downloader import DownloadResult


@pytest.fixture
def client(tmp_path):
    return owner_client(create_app({"TESTING": True, "DOWNLOADS_DIR": str(tmp_path)}))


def start(client):
    response = client.post("/download", data=dict(id="7", quality="jyeffect", format="task",
                                                 meta_fields="name,cover"))
    assert response.status_code == 202
    return response.json["data"]["task_id"]


def poll(client, token):
    return client.post("/download", data=dict(task_id=token, action="status"))


def test_async_transfer_and_cleanup(monkeypatch, client):
    entered, release = Event(), Event()
    paths = []

    def download(self, song_id, quality, fields, progress):
        assert (song_id, quality, fields) == ("7", "jyeffect", ["name", "cover"])
        paths.append(self.download_dir)
        progress("downloading", 3, 6)
        entered.set()
        assert release.wait(3)
        progress("tagging", 6, 6)
        path = self.download_dir / "audio.flac"
        path.write_bytes(b"tagged")
        return DownloadResult(True, str(path), music_info=SimpleNamespace(name="Song"))

    monkeypatch.setattr(jobs.MusicDownloader, "download_music_file", download)
    token = start(client)
    try:
        assert entered.wait(2)
        assert poll(client, token).json["data"] == dict(stage="downloading", received=3, total=6)
        assert client.post("/download", data=dict(task_id=token, action="file")).status_code == 409
    finally:
        release.set()
    assert finished(client, token).status_code == 200
    with client.post("/download", data=dict(task_id=token, action="file"), buffered=False) as response:
        assert paths[0].exists()
        assert response.data == b"tagged"
        assert "Song [jyeffect].flac" in response.headers["Content-Disposition"]
        assert poll(client, token).status_code == 410
    assert not paths[0].exists()

    abandoned = start(client)
    assert finished(client, abandoned).status_code == 200
    jobs._expire(abandoned)
    assert not paths[1].exists()
    assert poll(client, abandoned).status_code == 410


def test_task_failure_releases_files_and_allows_retry(monkeypatch, client):
    paths = []

    def fail(self, *args, **kwargs):
        paths.append(self.download_dir)
        raise ValueError("upstream private URL")

    monkeypatch.setattr(jobs.MusicDownloader, "download_music_file", fail)
    for _ in range(2):
        response = finished(client, start(client))
        assert response.status_code == 502
        assert "private" not in response.json["message"]
        assert not paths[-1].exists()
    assert len(paths) == 2


def test_flac_roundtrip_with_ffmpeg(monkeypatch, client):
    import shutil
    import subprocess
    from contextlib import nullcontext
    from backend.music_downloader import MusicInfo

    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        pytest.skip("requires ffmpeg and ffprobe")
    raw = subprocess.check_output(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                                   "sine=duration=0.25", "-f", "flac", "pipe:1"])
    info = MusicInfo(id=7, name="CloudTune Test", artists="Test", album="Sample", pic_url="",
                     duration=1, track_number=1, download_url="https://example.org/7.flac",
                     file_type="flac", file_size=len(raw), quality="jyeffect")
    monkeypatch.setattr(jobs.MusicDownloader, "get_music_info", lambda *args: info)
    audio = SimpleNamespace(raise_for_status=lambda: None, iter_content=lambda chunk_size: iter([raw]))
    monkeypatch.setattr("backend.music_downloader.requests.get", lambda *a, **kw: nullcontext(audio))
    token = start(client)
    assert finished(client, token).status_code == 200
    with client.post("/download", data=dict(task_id=token, action="file")) as response:
        assert response.content_length == len(response.data)
        title = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format_tags=title",
                                         "-of", "default=nk=1:nw=1", "pipe:0"], input=response.data)
        assert title.strip() == b"CloudTune Test"


def test_read_resume_and_receipt(monkeypatch, client):
    paths = []
    def download(self, *args, **kwargs):
        paths.append(self.download_dir)
        path = self.download_dir / "test.mp3"
        path.write_bytes(b"original-audio")
        return DownloadResult(True, str(path), music_info=SimpleNamespace(name="Test"))

    monkeypatch.setattr(jobs.MusicDownloader, "download_music_file", download)
    token = start(client)
    assert finished(client, token).status_code == 200

    def request(action, offset=0):
        return client.post("/download", data=dict(task_id=token, action=action, offset=offset), buffered=False)

    for offset in (-1, 14, "NaN", 999):
        assert request("read", offset).status_code == 416
    with request("read") as first:
        assert first.content_length == 14
        assert first.headers["X-File-Size"] == "14"
    assert paths[0].exists()
    assert poll(client, token).json["data"]["stage"] == "ready"
    with request("read", 9) as resumed:
        assert resumed.content_length == 5
        assert resumed.data == b"audio"
        assert request("complete").status_code == 200
        assert paths[0].exists()
        assert poll(client, token).status_code == 410
    assert not paths[0].exists()
    assert len(paths) == 1


def test_repeated_submission_after_interrupted_post_uses_one_job(client, monkeypatch):
    calls = []
    def download(self, *args, **kwargs):
        calls.append(1)
        path = self.download_dir / "test.mp3"
        path.write_bytes(b"sample")
        return DownloadResult(True, str(path), music_info=SimpleNamespace(name="Test"))

    monkeypatch.setattr(jobs.MusicDownloader, "download_music_file", download)
    payload = dict(id="7", format="task", request_key="b" * 64)
    first = client.post("/download", data=payload).json["data"]["task_id"]
    assert client.post("/download", data=payload).json["data"]["task_id"] == first
    assert finished(client, first).status_code == 200
    assert len(calls) == 1
    assert client.post("/download", data=dict(task_id=first, action="complete")).status_code == 200
