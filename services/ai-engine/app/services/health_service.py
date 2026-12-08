import sys
from datetime import datetime, timezone
from app.config.llm_factory import resolve_llm_config
from app.config.settings import Settings
from app.schemas.health import HealthDetails, InternalHealthResponse


def build_internal_health(settings: Settings) -> InternalHealthResponse:
    llm_cfg = resolve_llm_config(settings)
    return InternalHealthResponse(
        service="devcrew-ai-engine",
        version=settings.app_version,
        status="healthy",
        timestamp=datetime.now(timezone.utc),
        details=HealthDetails(
            python_version=sys.version.split()[0],
            environment=settings.ai_engine_env,
            openai_configured=llm_cfg["configured"],
            openai_model=llm_cfg["model"],
            llm_provider=llm_cfg["provider"],
            internal_auth_enforced=bool(settings.internal_service_secret.strip()),
        ),
    )
