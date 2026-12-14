import re

from backend.app import create_app
from conftest import initialize_owner


def test_legacy_blog_configuration_no_longer_restricts_music(monkeypatch):
    from contextlib import closing
    from backend.usage import connect
    from backend import app as backend_app

    monkeypatch.setenv("API_ACCESS_TOKEN", "retired-test-token")
    monkeypatch.setenv("API_ALLOWED_ORIGINS", "https://old.example")
    app = initialize_owner("long-test-password")
    with app.app_context(), closing(connect()) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS origins (origin TEXT PRIMARY KEY)")
        db.execute("INSERT INTO origins VALUES ('https://old.example')")
    monkeypatch.setattr(backend_app, "search_music", lambda *args: [{"name": "sample"}])
    monkeypatch.setattr(backend_app.api_service, "_get_cookies", lambda: {})
    client = app.test_client()
    source = {"Origin": "https://music.example"}
    site = "https://music.example"
    try:
        assert client.get("/live").status_code == 204
        assert client.get("/", base_url=site).location.endswith("/access/login")
        assert client.get("/stats").status_code == 401
        for headers in ({}, source, {"Origin": "https://www.acacia-ma.com"}):
            result = client.get("/Search?q=song", headers=headers)
            assert result.status_code == 200 and result.json["data"][0]["name"] == "sample"
        assert client.options("/search", headers=source).headers["Access-Control-Allow-Origin"] == "*"
        assert client.get("/api/info", headers={"Authorization": "Bearer retired-test-token"}).status_code == 401
        page = client.get("/access/login", base_url=site)
        csrf = re.search(rb'name="csrf" value="([^"]+)"', page.data)[1].decode()
        assert client.post("/access/login", base_url=site, data={"password": "long-test-password"}).status_code == 403
        assert client.post("/access/login", base_url=site, data={"csrf": csrf, "email": "owner@example.org", "password": "long-test-password"}).status_code == 302
        assert client.get("/stats", base_url=site, headers={"Referer": site + "/"}).status_code == 200
        page = client.get("/access/", base_url=site)
        assert "允许来源" not in page.get_data(as_text=True)
        assert client.post("/access/origins").status_code == 404
        csrf = re.search(rb'name="csrf" value="([^"]+)"', page.data)[1].decode()
        assert client.post("/access/logout", base_url=site, data={"csrf": csrf}).status_code == 302
        assert client.get("/stats", base_url=site, headers=source).status_code == 401
    finally:
        create_app()


def test_blog_calls_and_daily_dashboard(monkeypatch):
    from datetime import date, timedelta
    from backend import usage

    start = date(2026, 12, 1)
    monkeypatch.setattr(usage, "today", lambda: start)
    app = initialize_owner("long-ui-password")
    client = app.test_client()
    blog = {"Origin": "https://blog.example"}
    try:
        assert client.get("/").status_code == 302
        assert client.get("/access/?tab=external").status_code == 302
        assert client.get("/stats", headers=blog).status_code == 401
        assert client.get("/search", headers=blog).status_code == 400  # handler received the request
        assert client.get("/Search", headers={"Origin": "https://other.example"}).status_code == 400
        monkeypatch.setattr(usage, "today", lambda: start + timedelta(days=2))
        create_app()
        assert client.get("/Song_V1", headers=blog).status_code == 400
        with app.app_context():
            assert [d["calls"] for d in usage.last_week()["days"]] == [None, None, None, None, 2, 0, 1]
        create_app()
        page = client.get("/access/login")
        csrf = re.search(rb'name="csrf" value="([^"]+)"', page.data)[1].decode()
        assert client.post("/access/login", data=dict(email="owner@example.org", password="long-ui-password", csrf=csrf)).status_code == 302
        for tab in ("dashboard", "access", "external"):
            page = client.get("/access/?tab=" + tab)
            assert page.status_code == 200 and page.data.count(b'aria-current="page"') == 1
        assert client.get("/search").status_code == 400
    finally:
        create_app()


def test_registration_and_account_roles():
    app = initialize_owner("long-test-password")
    admin, member, visitor = (app.test_client() for _ in range(3))

    def csrf(client, path):
        return re.search(rb'name="csrf" value="([^"]+)"', client.get(path).data)[1].decode()

    assert visitor.post("/access/register", data=dict(username="owner", password="long-test-password")).status_code == 405
    assert visitor.get("/access/register").location.endswith("/access/login")
    assert admin.post("/access/login", data=dict(email="owner@example.org", password="long-test-password", csrf=csrf(admin, "/access/login"))).status_code == 302
    create = dict(action="add", username="listener", email="listener@example.org", password="safe-long-test-password")
    assert visitor.post("/access/users", data=create).status_code == 403
    assert admin.post("/access/users", data=create).status_code == 403
    assert admin.post("/access/users", data=dict(create, csrf=csrf(admin, "/access/?tab=users"))).status_code == 303
    assert member.post("/access/login", data=dict(email="listener@example.org", password=create["password"], csrf=csrf(member, "/access/login"))).status_code == 302
    assert member.post("/access/users", data=dict(create, csrf=csrf(member, "/access/"))).status_code == 403
    token = csrf(admin, "/access/?tab=users")
    assert member.get("/").status_code == 200

    from backend.usage import connect
    from contextlib import closing
    with app.app_context(), closing(connect()) as db:
        uid, version = db.execute("SELECT id,version FROM accounts WHERE username='listener'").fetchone()
    assert admin.post("/access/users", data=dict(action="delete", id=uid, version=version, username="listener", csrf=token)).status_code == 303
    assert member.get("/").status_code == 302


def test_login_cooldown_survives_restart(monkeypatch):
    from backend import access
    now = [1000]
    monkeypatch.setattr(access.time, "time", lambda: now[0])
    app = initialize_owner("long-test-password")
    client = app.test_client()
    csrf = re.search(rb'name="csrf" value="([^"]+)"', client.get("/access/login").data)[1].decode()
    data = dict(email="owner@example.org", password="incorrect", csrf=csrf)
    for _ in range(5):
        assert client.post("/access/login", data=data).status_code == 401
    create_app()
    data.update(password="long-test-password")
    locked = client.post("/access/login", data=data, environ_base={"REMOTE_ADDR":"192.0.2.2"})
    assert locked.status_code == 429 and locked.headers["Retry-After"] == "900"
    now[0] += 901
    assert client.post("/access/login", data=data).status_code == 302


def test_password_change_preserves_or_revokes_sessions_as_appropriate():
    original = "original test passphrase"
    updated = "updated test passphrase"
    app = initialize_owner(original)
    first, second = app.test_client(), app.test_client()

    def token(client, path):
        return re.search(rb'name="csrf" value="([^"]+)"', client.get(path).data)[1].decode()

    def login(client, password):
        return client.post("/access/login", data=dict(email="owner@example.org", password=password,
                                                       csrf=token(client, "/access/login")))

    assert login(first, original).status_code == login(second, original).status_code == 302
    csrf = token(first, "/access/?tab=account")
    for new, confirm in [(original, original), ("short", "short"), (updated, original)]:
        response = first.post("/access/password", data=dict(current=original, new=new, confirm=confirm,
                                                            csrf=csrf), follow_redirects=True)
        assert b'feedback-error" role="alert"' in response.data
        assert second.get("/access/state").json["login_required"] is False
    first.post("/access/password", data=dict(current=original, new=updated, confirm=updated, csrf=csrf))
    assert first.get("/access/state").json["login_required"] is False
    assert second.get("/access/state").json["login_required"] is True
    assert login(second, original).status_code == 401
    assert login(second, updated).status_code == 302


def test_wrong_current_password_is_rate_limited():
    app = initialize_owner("test-long-passphrase")
    client = app.test_client()
    def token(path):
        return re.search(rb'name="csrf" value="([^"]+)"', client.get(path).data)[1].decode()
    client.post("/access/login", data=dict(email="owner@example.org", password="test-long-passphrase",
                                          csrf=token("/access/login")))
    data = dict(current="wrong", new="updated long passphrase", confirm="updated long passphrase",
                csrf=token("/access/?tab=account"))
    for _ in range(5):
        assert client.post("/access/password", data=data).status_code == 303
    limited = client.post("/access/password", data=data)
    assert limited.status_code == 429 and int(limited.headers["Retry-After"]) > 0


def test_admin_temporary_password_and_audit():
    from backend.usage import connect
    from contextlib import closing
    app = initialize_owner("test admin passphrase")
    admin, member, other = [app.test_client() for _ in range(3)]

    def csrf(client, path):
        return re.search(rb'name="csrf" value="([^"]+)"', client.get(path).data)[1].decode()

    def login(client, username, password):
        return client.post("/access/login", data=dict(email=username, password=password,
                                                       csrf=csrf(client, "/access/login")))

    assert login(admin, "owner@example.org", "test admin passphrase").status_code == 302
    token = csrf(admin, "/access/?tab=users")
    admin.post("/access/users", data=dict(action="add", username="listener", email="listener@example.org", password="original passphrase", csrf=token))
    assert login(member, "listener@example.org", "original passphrase").status_code == 302
    with app.app_context(), closing(connect()) as db:
        uid, version = db.execute("SELECT id,version FROM accounts WHERE username='listener'").fetchone()
    data = dict(action="reset", id=uid, version=version, username="listener", csrf=token)
    assert member.post("/access/users", data=data).status_code == 403
    result = admin.post("/access/users", data=data)
    temporary = re.search(rb'id="temporary-password">([^<]+)', result.data)[1].decode()
    def status(label):
        return label.encode() in admin.get("/access/?tab=users").data

    assert status("等待首次改密")
    with app.app_context(), closing(connect()) as db, db:
        until = db.execute("SELECT temporary_until FROM accounts WHERE id=?", (uid,)).fetchone()[0]
        db.execute("UPDATE accounts SET temporary_until=1 WHERE id=?", (uid,))
    assert status("临时密码已过期")
    with app.app_context(), closing(connect()) as db, db:
        db.execute("UPDATE accounts SET temporary_until=? WHERE id=?", (until, uid))
    assert result.headers["Cache-Control"] == "no-store"
    assert member.get("/access/state").json["login_required"]
    assert login(member, "listener@example.org", "original passphrase").status_code == 401
    assert login(member, "listener@example.org", temporary).location.endswith("?tab=account")
    assert status("等待完成改密")
    assert login(other, "listener@example.org", temporary).status_code == 401
    assert member.get("/").location.endswith("?tab=account")
    assert member.get("/search").status_code == 403
    profile = member.get("/access/?tab=account")
    assert profile.data.count(b'data-toggle="password-') == 3
    member.post("/access/password", data=dict(current=temporary, new="new private passphrase", confirm="new private passphrase",
                                              csrf=csrf(member, "/access/?tab=account")))
    assert not status("等待完成改密")
    assert not member.get("/access/state").json["login_required"]
    assert login(other, "listener@example.org", "new private passphrase").status_code == 302
    audit = admin.get("/access/?tab=audit").data.decode()
    assert "重置密码" in audit and "listener" in audit
    assert temporary not in audit and "original passphrase" not in audit and token not in audit.split("<tbody>")[1].split("</tbody>")[0]
    assert "重置密码" not in member.get("/access/?tab=audit").data.decode()
    with app.app_context(), closing(connect()) as db:
        assert db.execute("SELECT action,result FROM admin_events ORDER BY id").fetchall() == [
            ("添加用户", "成功"), ("重置密码", "成功")]


def test_filtered_historical_audit_pages():
    import html
    from contextlib import closing
    from backend.usage import connect

    app = initialize_owner("preview test passphrase")
    client = app.test_client()
    def csrf(path):
        return re.search(rb'name="csrf" value="([^"]+)"', client.get(path).data)[1].decode()
    client.post("/access/login", data=dict(email="owner@example.org", password="preview test passphrase", csrf=csrf("/access/login")))
    with app.app_context(), closing(connect()) as db, db:
        assert db.execute("SELECT count(*) FROM admin_events").fetchone()[0] == 0
        rows = [('owner', '添加来源', 'https://acacia-ma.com')] * 31
        rows += [('owner', '添加用户', 'acacia-member'), ('operator', '删除用户', 'tester')]
        db.executemany("INSERT INTO admin_events(created,actor,action,target,result) VALUES(0,?,?,?,'成功')", rows)
    def body(path):
        return client.get(path).get_data(as_text=True)
    filtered = body('/access/?tab=audit&kind=domain&q=ACACIA')
    table = filtered.split('<tbody>')[1].split('</tbody>')[0]
    assert table.count('<tr>') == 30 and 'acacia-member' not in table
    older = html.unescape(re.search(r'href="([^"]+)">查看更早记录', filtered)[1])
    assert 'kind=domain' in older and 'q=ACACIA' in older
    assert body(older).split('<tbody>')[1].split('</tbody>')[0].count('<tr>') == 1
    assert 'acacia-member' in body('/access/?tab=audit&kind=user&q=OWNER')
    assert '没有符合条件的记录' in body('/access/?tab=audit&kind=domain&q=operator')


def test_migrate_database_preserves_accounts_and_prefers_new_data(tmp_path, monkeypatch):
    from contextlib import closing
    import sqlite3
    from backend.usage import database_path

    monkeypatch.delenv("USAGE_DATABASE")
    downloads = tmp_path / "downloads"
    downloads.mkdir()
    data = tmp_path / "data"
    monkeypatch.setenv("DATA_DIR", str(data))
    old = downloads / ".usage.sqlite3"
    with closing(sqlite3.connect(old)) as source:
        source.execute("PRAGMA journal_mode=WAL")
        source.execute("CREATE TABLE accounts(username TEXT)")
        source.execute("INSERT INTO accounts VALUES ('existing-user')")
        source.commit()
        target = database_path(downloads)
        with closing(sqlite3.connect(target)) as migrated:
            assert migrated.execute("SELECT username FROM accounts").fetchone() == ("existing-user",)
            migrated.execute("UPDATE accounts SET username='updated-user'")
            migrated.commit()
        with closing(sqlite3.connect(database_path(downloads))) as again:
            assert again.execute("SELECT username FROM accounts").fetchone() == ("updated-user",)
    assert old.exists()
