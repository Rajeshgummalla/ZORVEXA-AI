import hmac
import os
from fastapi import Depends, FastAPI, Header, HTTPException, status
from app.sandbox_exec import (
    SandboxVerifyRequest,
    SandboxVerifyResponse,
    execute_in_isolated_sandbox,
)


def _expected_token() -> str:
    return (os.environ.get("INTERNAL_SANDBOX_TOKEN") or os.environ.get("INTERNAL_SERVICE_SECRET") or "").strip()


def verify_sandbox_token(x_internal_sandbox_token: str | None = Header(default=None)) -> None:
    expected = _expected_token()
    if not expected:
        if os.environ.get("SANDBOX_ENV", "production") not in {"development", "test"}:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Sandbox authentication token is not configured",
            )
        return
    if not x_internal_sandbox_token or not hmac.compare_digest(x_internal_sandbox_token, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid internal sandbox token",
        )


app = FastAPI(title="ZORVEXA Isolated Sandbox Runner", docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def public_health() -> dict[str, str]:
    """Minimal unauthenticated liveness probe for container orchestrators and Render."""
    return {"status": "healthy", "service": "devcrew-sandbox-runner"}


@app.get("/internal/sandbox/health", dependencies=[Depends(verify_sandbox_token)])
def sandbox_health() -> dict:
    return {"status": "healthy", "service": "devcrew-sandbox-runner", "uid": os.getuid() if hasattr(os, "getuid") else None}


@app.post(
    "/internal/sandbox/verify",
    response_model=SandboxVerifyResponse,
    dependencies=[Depends(verify_sandbox_token)],
)
def verify_in_sandbox(payload: SandboxVerifyRequest) -> SandboxVerifyResponse:
    return execute_in_isolated_sandbox(payload)
