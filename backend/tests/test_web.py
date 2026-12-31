import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.web import SECURITY_HEADERS
from tests.helpers import FakeProvider, candidate, decision, extraction, review


@pytest.fixture
def client(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<title>BriefReady</title>")
    (tmp_path / "assets" / "app-1a2b.js").write_text("app()")
    (tmp_path.parent / "outside.txt").write_text("outside")
    provider = FakeProvider(extraction(candidate("a shop")), review(decision("REQ-001")))
    settings = Settings(_env_file=None, frontend_dir=tmp_path)
    return TestClient(create_app(settings, provider))


def test_page_and_assets_are_served_with_the_right_caching(client):
    page = client.get("/")
    assert "BriefReady" in page.text
    assert page.headers["cache-control"] == "no-cache"
    asset = client.get("/assets/app-1a2b.js")
    assert asset.text == "app()"
    assert "immutable" in asset.headers["cache-control"]
    assert "immutable" not in client.get("/assets/gone.js").headers["cache-control"]


@pytest.mark.parametrize("method", ["GET", "POST", "PUT", "DELETE"])
@pytest.mark.parametrize("path", ["/api", "/api/", "/api/nope", "/api/analyze/x"])
def test_unknown_api_paths_are_json_404s(client, method, path):
    response = client.request(method, path)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


@pytest.mark.parametrize(("method", "path"), [("GET", "/api/analyze"), ("POST", "/api/health")])
def test_wrong_method_is_still_a_json_405(client, method, path):
    response = client.request(method, path)
    assert response.status_code == 405
    assert response.json()["error"]["code"] == "METHOD_NOT_ALLOWED"


@pytest.mark.parametrize(
    "path",
    ["/nope", "/.env", "/docs", "/redoc", "/openapi.json", "/%2e%2e/outside.txt", "//api/x"],
)
def test_other_unknown_paths_serve_nothing(client, path):
    response = client.get(path)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_every_response_has_security_headers(client):
    analysis = client.post("/api/analyze", json={"original_text": "a shop"})
    assert analysis.status_code == 200
    assert analysis.headers["cache-control"] == "no-store"
    for response in (analysis, client.get("/"), client.get("/api/nope"), client.get("/nope")):
        for name, value in SECURITY_HEADERS.items():
            assert response.headers[name] == value


@pytest.mark.parametrize("content_type", ["text/plain", "application/x-www-form-urlencoded", None])
def test_other_websites_cannot_spend_a_visitors_allowance(client, content_type):
    # Browsers send these types across origins without asking. JSON needs CORS, which is off.
    headers = {"content-type": content_type} if content_type else {}
    response = client.post("/api/analyze", content=b'{"original_text": "a shop"}', headers=headers)
    assert response.status_code == 422
    preflight = client.options(
        "/api/analyze",
        headers={"origin": "https://evil.example", "access-control-request-method": "POST"},
    )
    assert "access-control-allow-origin" not in preflight.headers


def test_development_keeps_the_docs_and_serves_no_pages():
    client = TestClient(create_app(Settings(_env_file=None), None))
    assert client.get("/docs").status_code == 200
    assert client.get("/").status_code == 404
