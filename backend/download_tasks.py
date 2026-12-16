"""Bounded download queue for the single-worker Docker service."""
from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from threading import Lock, Timer

from flask import jsonify, send_file

from .music_downloader import MusicDownloader

_log = logging.getLogger("music_api")


def _trace(token):
    return hashlib.sha256(token.encode()).hexdigest()[:12]


_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="audio")
_lock = Lock()
_secret = secrets.token_bytes(32)
MAX_TASKS = 12
RETENTION = 600


@dataclass
class Task:
    owner: tuple[int, str]
    stage: str = "queued"
    received: int = 0
    total: int = 0
    readers: int = 0
    filename: str = ""
    path: str = ""
    directory: tempfile.TemporaryDirectory | None = None
    timer: Timer | None = None

    def progress(self, stage, received, total):
        with _lock:
            self.stage, self.received, self.total = stage, received, total or 0


_tasks: dict[str, Task] = {}


def _error(message, status):
    return jsonify(success=False, message=message), status


def submit(owner, source, quality, fields, resolve, request_key=None):
    # A refresh can interrupt the initial POST before its response reaches the tab.
    if request_key:
        if not isinstance(request_key, str) or len(request_key) != 64:
            return _error("无效的下载请求标识", 400)
        payload = repr((owner, request_key, source, quality, fields)).encode()
        token = hmac.digest(_secret, payload, "sha256").hex()
    else:
        token = secrets.token_urlsafe(32)
    with _lock:
        if token in _tasks:
            return jsonify(success=True, data=dict(task_id=token)), 202
        if len(_tasks) >= MAX_TASKS:
            return _error("下载队列已满，请稍后重试", 429)
        task = _tasks[token] = Task(owner=owner)
        _log.info("download trace=%s stage=queued", _trace(token))
        try:
            _pool.submit(_prepare, token, task, source, quality, fields, resolve)
        except RuntimeError:
            del _tasks[token]
            return _error("下载服务暂不可用，请重试", 503)
    return jsonify(success=True, data=dict(task_id=token)), 202


def _arm(token, task):
    # Called under the registry lock. A cancelled timer may already be waiting for it.
    timer = Timer(RETENTION, lambda: _expire(token, timer))
    task.timer = timer
    timer.daemon = True
    timer.start()


def _expire(token, timer=None):
    with _lock:
        task = _tasks.get(token)
        if not task or task.readers or (timer and timer is not task.timer):
            return
        del _tasks[token]
        _log.info("download trace=%s stage=expired", _trace(token))
    if task and task.directory:
        task.directory.cleanup()


def _prepare(token, task, source, quality, fields, resolve):
    task.progress("resolving", 0, 0)
    try:
        music_id = resolve(source)
        if not music_id:
            raise ValueError("invalid song ID")
        task.directory = tempfile.TemporaryDirectory(prefix="netease-task-")
        downloader = MusicDownloader(download_dir=task.directory.name)
        result = downloader.download_music_file(music_id, quality, fields, progress=task.progress)
        if not result.success or not result.file_path:
            raise RuntimeError("audio transfer failed") from result.error
        task.path = result.file_path
        info = result.music_info
        name = "".join(c for c in info.name if c >= " " and c not in r'<>:"/\|?*')
        task.filename = f"{name} [{quality}]{Path(task.path).suffix}"
        final = "ready"
        _log.info("download trace=%s stage=ready bytes=%d", _trace(token), Path(task.path).stat().st_size)
    except Exception as exc:
        _log.warning("download trace=%s stage=failed error=%s", _trace(token), type(exc.__cause__ or exc).__name__)
        if task.directory:
            task.directory.cleanup()
            task.directory = None
        final = "failed"
    with _lock:
        task.stage = final
        _arm(token, task)


def _closed(token, task):
    with _lock:
        task.readers -= 1
        if task.readers:
            return
        if _tasks.get(token) is task:
            _arm(token, task)
            return
    task.directory.cleanup()


def retrieve(owner, token, action, offset="0"):
    with _lock:
        task = _tasks.get(token)
        if not task or task.owner != owner:
            return _error("下载任务已过期，请重试", 410)
        if task.stage == "failed":
            task.timer.cancel()
            del _tasks[token]
            return _error("音频准备失败，请检查音质或稍后重试", 502)
        if action == "status":
            return jsonify(success=True, data=dict(stage=task.stage, received=task.received,
                                                   total=task.total))
        if task.stage != "ready" or action not in ("file", "read", "complete"):
            return _error("文件尚未准备好", 409)
        size = Path(task.path).stat().st_size
        if not offset.isascii() or not offset.isdecimal() or len(offset) > 16 or int(offset) >= size:
            return _error("无效的文件偏移量", 416)
        task.timer.cancel()
        # Legacy file requests are single-use. Resumable reads require an explicit receipt.
        if action != "read":
            del _tasks[token]
        _log.info("download trace=%s stage=%s offset=%s", _trace(token), action, offset)
        if action == "complete":
            if not task.readers:
                task.directory.cleanup()
            return jsonify(success=True)
        task.readers += 1

    stream = None
    try:
        stream = open(task.path, "rb")
        stream.seek(int(offset))
        response = send_file(stream, as_attachment=True, download_name=task.filename,
                             conditional=False, etag=False)
        response.content_length = size - int(offset)
        response.headers["X-File-Size"] = str(size)
        response.cache_control.no_store = True
        response.direct_passthrough = False
        response.call_on_close(lambda: _closed(token, task))
        return response
    except Exception:
        if stream:
            stream.close()
        _closed(token, task)
        raise
