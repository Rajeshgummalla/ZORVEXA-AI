from datetime import datetime
from pydantic import BaseModel


class HealthDetails(BaseModel):
    python_version: str
    environment: str
    openai_configured: bool
    openai_model: str
    llm_provider: str = "none"
    internal_auth_enforced: bool


class InternalHealthResponse(BaseModel):
    service: str
    version: str
    status: str
    timestamp: datetime
    details: HealthDetails
