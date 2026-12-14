"""Interactive, server-local recovery for the sole administrator."""
import getpass
import os
import sqlite3
import sys
import warnings
from contextlib import closing
from pathlib import Path

from werkzeug.security import check_password_hash, generate_password_hash

from .access import password_problem, record_admin_event
from .account_mail import masked


class ResetError(Exception):
    """A safe message to display to the operator."""


def existing_database():
    # Do not bootstrap, migrate or silently select a stale downloads backup.
    override = os.getenv('USAGE_DATABASE')
    if override:
        return Path(override).resolve()
    default = Path(os.getenv('DOWNLOADS_DIR', 'downloads')).resolve().parent / 'data'
    return (Path(os.getenv('DATA_DIR') or default) / '.usage.sqlite3').resolve()


def reset(db):
    db.row_factory = sqlite3.Row
    admins = db.execute(
        'SELECT id, username, email, version, password_hash FROM accounts WHERE admin=1 LIMIT 2'
    ).fetchall()
    if len(admins) != 1:
        raise ResetError('未找到唯一管理员，请检查初始化状态和数据卷。')
    owner = admins[0]
    print('CloudTune · 管理员密码重置')
    print('管理员：', owner['username'])
    print('登录邮箱：', masked(owner['email']))
    print('请输入 15–256 个字符的新密码。重置后该管理员的所有设备将退出登录。Ctrl+C 取消。')
    with warnings.catch_warnings():
        warnings.simplefilter('error', getpass.GetPassWarning)
        password = getpass.getpass('新密码：')
        problem = password_problem(password, owner['username'], owner['email'])
        if problem:
            raise ResetError(problem)
        if password != getpass.getpass('再次输入新密码：'):
            raise ResetError('两次输入的密码不一致。')
    if check_password_hash(owner['password_hash'], password):
        raise ResetError('新密码不能与原密码相同。')

    # Never hold the SQLite write lock while the operator types or hashes.
    digest = generate_password_hash(password)
    with db:
        db.execute('BEGIN IMMEDIATE')
        updated = db.execute(
            'UPDATE accounts SET password_hash=?, version=version+1, temporary_until=0 '
            'WHERE id=? AND admin=1 AND version=? AND username=? AND password_hash=? '
            'AND (SELECT count(*) FROM accounts WHERE admin=1)=1',
            (digest, owner['id'], owner['version'], owner['username'], owner['password_hash']))
        if updated.rowcount != 1:
            raise ResetError('管理员信息已变化，请重新运行命令。')
        db.execute('DELETE FROM web_sessions WHERE account_id=?', (owner['id'],))
        login = owner['email'] or owner['username']
        db.execute('DELETE FROM login_limits WHERE bucket=?', ('user:' + login.casefold(),))
        record_admin_event(db, {'username': '服务器终端'}, '重置密码', owner['username'], '成功')


def main():
    if len(sys.argv) != 1 or not sys.stdin.isatty():
        print('请在交互式终端中运行，不接受命令行参数或管道输入。', file=sys.stderr)
        return 2
    try:
        path = existing_database()
        with closing(sqlite3.connect(path.as_uri() + '?mode=rw', uri=True, timeout=3)) as db:
            reset(db)
    except (KeyboardInterrupt, EOFError):
        print('\n已取消。', file=sys.stderr)
        return 1
    except getpass.GetPassWarning:
        print('终端不支持隐藏密码输入，已取消。', file=sys.stderr)
        return 1
    except ResetError as exc:
        print(exc, file=sys.stderr)
        return 1
    except (sqlite3.Error, OSError):
        print('无法读取或更新账号数据库，请检查数据卷、权限、版本及数据库占用情况。', file=sys.stderr)
        return 1
    print('管理员密码已重置，旧会话已失效。请使用新密码登录。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
