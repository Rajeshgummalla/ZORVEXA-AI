from fastapi.testclient import TestClient
from app.config.settings import Settings, get_settings
from app.main import create_app


def test_internal_health_succeeds_with_valid_token():
    test_settings = Settings(
        _env_file=None,
        AI_ENGINE_ENV="test",
        INTERNAL_SERVICE_SECRET="test-internal-secret-value-123456",
        OPENAI_API_KEY="",
        LLM_API_KEY="",
    )
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)

    response = client.get(
        "/internal/health",
        headers={"X-Internal-Service-Token": "test-internal-secret-value-123456"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["service"] == "devcrew-ai-engine"
    assert payload["status"] == "healthy"
    assert payload["details"]["internal_auth_enforced"] is True
    assert payload["details"]["openai_configured"] is False


def test_internal_health_rejects_missing_or_invalid_token():
    test_settings = Settings(
        _env_file=None,
        AI_ENGINE_ENV="test",
        INTERNAL_SERVICE_SECRET="test-internal-secret-value-123456",
    )
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)

    missing_res = client.get("/internal/health")
    invalid_res = client.get(
        "/internal/health",
        headers={"X-Internal-Service-Token": "wrong-token"},
    )

    assert missing_res.status_code == 401
    assert invalid_res.status_code == 401
