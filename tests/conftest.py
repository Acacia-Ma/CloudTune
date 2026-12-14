import pytest


@pytest.fixture(autouse=True)
def isolated_usage_database(tmp_path, monkeypatch):
    monkeypatch.setenv("USAGE_DATABASE", str(tmp_path / "usage.sqlite3"))


def initialize_owner(password, app=None):
    from backend.app import create_app
    from backend.access import setup_file
    import re

    app = app or create_app()
    client = app.test_client()
    page = client.get('/access/setup')
    token = re.search(rb'name="csrf" value="([^"]+)"', page.data)[1].decode()
    with app.app_context():
        code = setup_file().read_text().strip()
    response = client.post('/access/setup', data=dict(
        csrf=token, code=code, username='test_owner', email='owner@example.org', password=password, confirm=password))
    assert response.status_code == 303
    return app
