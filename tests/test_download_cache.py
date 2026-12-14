from pathlib import Path
from dataclasses import replace
from contextlib import nullcontext

import pytest

from backend.music_downloader import MusicDownloader, MusicInfo


def test_cache_identity_metadata_and_incomplete_download(tmp_path, monkeypatch):
    downloader = MusicDownloader(download_dir=str(tmp_path))
    music_info = MusicInfo(
        id=7,
        name="Blue Bird",
        artists="Ikimono-gakari",
        album="My song",
        pic_url="",
        duration=225,
        track_number=1,
        download_url="https://audio.example/7.mp3",
        file_type="mp3",
        file_size=100,
        quality="lossless",
    )
    monkeypatch.setattr(downloader, "get_music_info",
                        lambda song_id, quality: replace(music_info, id=song_id, quality=quality))
    payload = b"x" * 100
    transfers = []
    class Response:
        def raise_for_status(self):
            pass

        def iter_content(self, chunk_size):
            transfers.append(True)
            yield payload

    monkeypatch.setattr("backend.music_downloader.requests.get", lambda *a, **k: nullcontext(Response()))

    def tag(path, info, fields):
        path.write_bytes(path.read_bytes() + ",".join(fields).encode())
        return True

    monkeypatch.setattr(downloader, "_write_metadata_with_ffmpeg", tag)
    def fetch(song_id, quality, fields):
        result = downloader.download_music_file(song_id, quality, fields)
        assert result.success, result.error_message
        return Path(result.file_path)

    raw = fetch(7, "standard", ["none"])
    tagged = fetch(7, "standard", ["artist"])
    assert raw.read_bytes() == payload
    assert tagged.read_bytes() == payload + b"artist"
    assert fetch(7, "standard", ["artist"]) == tagged
    assert len(transfers) == 1
    assert fetch(7, "lossless", ["none"]) != raw
    assert fetch(8, "standard", ["none"]) != raw

    payload = b"partial"
    before = set(tmp_path.iterdir())
    from backend.music_downloader import DownloadException
    with pytest.raises(DownloadException, match="不完整"):
        fetch(9, "standard", ["none"])
    assert set(tmp_path.iterdir()) == before
    payload = b"x" * 100
    assert fetch(9, "standard", ["none"]).read_bytes() == payload
