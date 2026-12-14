"""Persistent UTC+8 daily counts for the music dashboard."""
import os
import sqlite3
import tempfile
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import current_app

ZONE = timezone(timedelta(hours=8))


def today():
    return datetime.now(ZONE).date()


def connect(*, create=False):
    path = Path(current_app.config['USAGE_DATABASE']).absolute()
    mode = 'rwc' if create else 'rw'
    return sqlite3.connect(f'{path.as_uri()}?mode={mode}', uri=True, timeout=3)


def database_path(downloads):
    override = os.getenv('USAGE_DATABASE')
    if override:
        return override
    legacy = Path(downloads).resolve() / '.usage.sqlite3'
    directory = Path(os.getenv('DATA_DIR') or legacy.parent.parent / 'data')
    target = directory.resolve() / '.usage.sqlite3'
    if (directory / '.setup-complete').exists() and not target.is_file():
        raise RuntimeError('已初始化的账号数据库缺失，请检查数据卷或恢复备份')
    if target.exists() or not legacy.is_file() or legacy == target:
        return str(target)
    directory.mkdir(parents=True, exist_ok=True)
    # Snapshot includes committed WAL pages. Publish once, even with concurrent startups.
    with tempfile.TemporaryDirectory(dir=directory) as staging:
        snapshot = Path(staging) / 'migration.sqlite3'
        with closing(sqlite3.connect(legacy.as_uri() + '?mode=ro', uri=True)) as source:
            with closing(sqlite3.connect(snapshot)) as dest:
                source.backup(dest)
                if dest.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                    raise RuntimeError('账号数据库迁移校验失败')
        try:
            os.link(snapshot, target)
        except FileExistsError:
            pass
    return str(target)


def initialize(app):
    path = Path(app.config['USAGE_DATABASE'])
    path.parent.mkdir(parents=True, exist_ok=True)
    with app.app_context(), closing(connect(create=True)) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, calls INTEGER NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS tracking (started TEXT NOT NULL)')
        db.execute('INSERT INTO tracking SELECT ? WHERE NOT EXISTS (SELECT 1 FROM tracking)', (today().isoformat(),))


def record_call():
    with closing(connect()) as db, db:
        db.execute('INSERT INTO daily VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET calls = calls + 1',
                   (today().isoformat(),))


def last_week():
    end = today()
    days = [end - timedelta(days=i) for i in reversed(range(7))]
    with closing(connect()) as db:
        counts = dict(db.execute('SELECT day, calls FROM daily WHERE day BETWEEN ? AND ?',
                                 (days[0].isoformat(), end.isoformat())))
        started = db.execute('SELECT started FROM tracking').fetchone()[0]
    series = [{'date': d.isoformat(), 'label': d.strftime('%m/%d'),
               'calls': counts.get(d.isoformat(), 0) if d.isoformat() >= started else None} for d in days]
    peak = max(1, *(r['calls'] or 0 for r in series))
    return dict(days=series, total=sum(counts.values()), active=sum(n > 0 for n in counts.values()),
                peak=peak, started=started)
