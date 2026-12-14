"""Container startup and local health checks. Do not import the Flask app here."""
import os
import re
import sqlite3
import stat
import sys
from contextlib import closing, suppress
from http.client import HTTPConnection, HTTPException
from pathlib import Path

APP_ID = 10001
DB_NAME = '.usage.sqlite3'
PRIVATE_FILES = {DB_NAME + suffix for suffix in ('', '-journal', '-wal', '-shm')} | {
    '.setup-complete', 'setup-code', '.mail.key',
}
DB_HINT = '请检查数据卷挂载、磁盘空间及权限（目录 10001:10001/700，数据库 600）。备份后重启容器可修复权限，请勿删除数据库。'


def fix(path, owner, mode, *, directory=False):
    # Work on the opened inode. Never follow a symlink placed inside a writable mount.
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    if directory:
        flags |= os.O_DIRECTORY
    fd = os.open(path, flags)
    try:
        info = os.fstat(fd)
        if not directory and (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1):
            raise OSError(f'拒绝修改非普通文件或硬链接：{path}')
        if (info.st_uid, info.st_gid) != (owner, APP_ID):
            os.fchown(fd, owner, APP_ID)
        if stat.S_IMODE(info.st_mode) != mode:
            os.fchmod(fd, mode)
    finally:
        os.close(fd)


def prepare(data, downloads, cookie):
    for folder in dict.fromkeys((data, downloads)):
        if folder in (Path('/'), Path('/app')) or folder.resolve() != folder.absolute():
            raise OSError(f'无效的挂载目录：{folder}')
        folder.mkdir(parents=True, exist_ok=True)
        fix(folder, APP_ID, 0o700, directory=True)
        # The legacy downloads volume can contain the original account database.
        for name in PRIVATE_FILES:
            with suppress(FileNotFoundError):
                fix(folder / name, APP_ID, 0o600)
    # Existing music cache entries must remain readable after a host permission reset.
    for item in downloads.iterdir():
        if re.fullmatch(r'[0-9]+-.+-[0-9]+-raw\.[a-zA-Z0-9]+', item.name) and not item.is_symlink():
            with suppress(FileNotFoundError):
                fix(item, APP_ID, 0o600)
    if cookie.resolve() != cookie.absolute():
        raise OSError('Cookie 路径不能包含符号链接')
    try:
        fix(cookie, 0, 0o440)
    except FileNotFoundError:
        print('未挂载 Cookie 文件，依赖登录的音质可能不可用。', file=sys.stderr)


def check_access(data, downloads, cookie):
    for folder in (data, downloads):
        if not os.access(folder, os.R_OK | os.W_OK | os.X_OK):
            raise PermissionError(f'应用用户无法进入或写入目录 {folder}')
    try:
        with cookie.open('rb') as source:
            if not source.read(1):
                print('Cookie 文件为空，依赖登录的音质可能不可用。', file=sys.stderr)
    except FileNotFoundError:
        pass  # Optional for installations without a music account.


def check_database(path):
    # Never create an empty database when a mount disappears.
    if not os.access(path, os.R_OK | os.W_OK) or not os.access(path.parent, os.W_OK | os.X_OK):
        raise PermissionError(f'账号数据库或目录不可读写：{path}')
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=rw', uri=True, timeout=2)) as db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('SELECT id FROM accounts LIMIT 1').fetchone()
        db.execute('SELECT account_id FROM web_sessions LIMIT 1').fetchone()
        db.rollback()


def main(action):
    downloads = Path(os.getenv('DOWNLOADS_DIR') or '/app/downloads')
    data = Path(os.getenv('DATA_DIR') or downloads)
    cookie = Path(os.getenv('COOKIE_FILE') or '/app/cookie.txt')
    try:
        if action == 'prepare':
            prepare(data, downloads, cookie)
        elif action == 'check':
            check_access(data, downloads, cookie)
        elif action == 'health':
            with closing(HTTPConnection('127.0.0.1', 5000, timeout=4)) as connection:
                connection.request('GET', '/live')
                if connection.getresponse().status != 204:
                    raise HTTPException('应用存活检查未返回 204')
            check_database(Path(os.getenv('USAGE_DATABASE') or data / DB_NAME))
        else:
            return 2
    except (OSError, sqlite3.Error, HTTPException, RuntimeError) as exc:
        hint = DB_HINT
        if isinstance(exc, HTTPException) or isinstance(exc, ConnectionError):
            hint = '请检查 Gunicorn 是否已启动并监听 5000 端口。'
        elif getattr(exc, 'filename', None) == str(cookie):
            hint = '请确认 Cookie 文件存在，且挂载允许启动时设置权限。'
        print(f'CloudTune {action} 检查失败：{exc}。{hint}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
