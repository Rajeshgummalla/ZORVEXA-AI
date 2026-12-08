import hmac
from fastapi import Depends, Header, HTTPException, status
from app.config.settings import Settings, get_settings


def verify_internal_service_token(
    x_internal_service_token: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> None:
    """Validate internal service-to-service calls from the Node.js API."""
    expected_secret = settings.internal_service_secret.strip()

    if not expected_secret:
        if settings.ai_engine_env not in {"development", "test"}:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Internal service authentication is not configured",
            )
        return

    if not x_internal_service_token or not hmac.compare_digest(
        x_internal_service_token, expected_secret
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal service token",
        )
