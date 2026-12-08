from functools import lru_cache
from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_PARENTS = Path(__file__).resolve().parents
ROOT_ENV_FILE = (_PARENTS[4] if len(_PARENTS) > 4 else _PARENTS[-1]) / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(ROOT_ENV_FILE), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = Field(default="ZORVEXA AI Engine", alias="APP_NAME")
    app_version: str = Field(default="0.1.0", alias="APP_VERSION")
    ai_engine_host: str = Field(default="0.0.0.0", alias="AI_ENGINE_HOST")
    ai_engine_port: int = Field(default=8000, alias="AI_ENGINE_PORT")
    ai_engine_env: str = Field(default="development", alias="AI_ENGINE_ENV")
    ai_engine_log_level: str = Field(default="INFO", alias="AI_ENGINE_LOG_LEVEL")
    internal_service_secret: str = Field(default="", alias="INTERNAL_SERVICE_SECRET")
    openai_api_key: str = Field(default="", alias="OPENAI_API_KEY")
    openai_model: str = Field(default="gpt-4o-mini", alias="OPENAI_MODEL")
    openai_realtime_model: str = Field(default="gpt-realtime", alias="OPENAI_REALTIME_MODEL")
    openai_stt_model: str = Field(default="gpt-4o-mini-transcribe", alias="OPENAI_STT_MODEL")
    openai_tts_model: str = Field(default="gpt-4o-mini-tts", alias="OPENAI_TTS_MODEL")
    llm_provider: str = Field(default="auto", alias="LLM_PROVIDER")
    llm_api_key: str = Field(default="", alias="LLM_API_KEY")
    llm_base_url: str = Field(default="", alias="LLM_BASE_URL")
    llm_model: str = Field(default="", alias="LLM_MODEL")
    llm_fallback_models: str = Field(default="", alias="LLM_FALLBACK_MODELS")
    secondary_llm_provider: str = Field(default="", alias="SECONDARY_LLM_PROVIDER")
    secondary_llm_api_key: str = Field(default="", alias="SECONDARY_LLM_API_KEY")
    secondary_llm_base_url: str = Field(default="", alias="SECONDARY_LLM_BASE_URL")
    secondary_llm_model: str = Field(default="", alias="SECONDARY_LLM_MODEL")
    llm_request_timeout_sec: int = Field(default=30, alias="LLM_REQUEST_TIMEOUT_SEC")
    sandbox_runner_url: str = Field(default="", alias="SANDBOX_RUNNER_URL")
    sandbox_runner_token: str = Field(default="", alias="SANDBOX_RUNNER_TOKEN")
    sandbox_runner_required: bool = Field(default=False, alias="SANDBOX_RUNNER_REQUIRED")

    @property
    def openai_configured(self) -> bool:
        return bool(
            self.llm_api_key.strip()
            or self.openai_api_key.strip()
            or self.secondary_llm_api_key.strip()
            or self.llm_provider.strip().lower() == "ollama"
            or self.secondary_llm_provider.strip().lower() == "ollama"
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
