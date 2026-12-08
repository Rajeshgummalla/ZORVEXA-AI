import asyncio
import logging
import random
import threading
import time
from typing import Any, AsyncIterator
from langchain_openai import ChatOpenAI
from app.config.settings import Settings

logger = logging.getLogger("zorvexa.ai.llm_factory")

DEFAULT_FALLBACK_MODELS = {
    "gemini": ["gemini-2.0-flash", "gemini-1.5-flash"],
    "openai": ["gpt-4o-mini", "gpt-4o"],
    "groq": ["llama-3.1-8b-instant", "llama-3.3-70b-versatile"],
    "openrouter": ["meta-llama/llama-3.3-70b-instruct:free"],
}

MAX_TRANSIENT_ATTEMPTS = 3
MAX_RETRY_AFTER_SEC = 12.0
CIRCUIT_OPEN_COOLDOWN_SEC = 45.0

MODEL_CAPABILITIES = {
    "openai": {"structured_method": "json_schema", "streaming": True},
    "gemini": {"structured_method": "function_calling", "streaming": True},
    "groq": {"structured_method": "function_calling", "streaming": True},
    "openrouter": {"structured_method": "function_calling", "streaming": True},
    "ollama": {"structured_method": "function_calling", "streaming": True},
    "custom": {"structured_method": "function_calling", "streaming": True},
}

_HEALTH_LOCK = threading.Lock()
_PROVIDER_HEALTH: dict[str, dict[str, Any]] = {}


def reset_provider_health() -> None:
    """Clear tracked provider health metrics (primarily for test isolation)."""
    with _HEALTH_LOCK:
        _PROVIDER_HEALTH.clear()


def _record_provider_success(provider: str, model: str, latency_ms: int) -> None:
    key = f"{provider}:{model}"
    with _HEALTH_LOCK:
        entry = _PROVIDER_HEALTH.setdefault(
            key,
            {
                "provider": provider,
                "model": model,
                "successes": 0,
                "failures": 0,
                "consecutive_failures": 0,
                "circuit_open_until": 0.0,
                "last_error": "",
                "last_status_code": None,
                "last_latency_ms": 0,
            },
        )
        entry["successes"] += 1
        entry["consecutive_failures"] = 0
        entry["circuit_open_until"] = 0.0
        entry["last_error"] = ""
        entry["last_status_code"] = 200
        entry["last_latency_ms"] = latency_ms


def _record_provider_failure(provider: str, model: str, status_code: int | None, err_msg: str) -> None:
    key = f"{provider}:{model}"
    now = time.monotonic()
    with _HEALTH_LOCK:
        entry = _PROVIDER_HEALTH.setdefault(
            key,
            {
                "provider": provider,
                "model": model,
                "successes": 0,
                "failures": 0,
                "consecutive_failures": 0,
                "circuit_open_until": 0.0,
                "last_error": "",
                "last_status_code": None,
                "last_latency_ms": 0,
            },
        )
        entry["failures"] += 1
        entry["consecutive_failures"] += 1
        entry["last_status_code"] = status_code
        entry["last_error"] = (err_msg or "")[:200]
        if entry["consecutive_failures"] >= MAX_TRANSIENT_ATTEMPTS:
            entry["circuit_open_until"] = now + CIRCUIT_OPEN_COOLDOWN_SEC


def _is_circuit_open(provider: str, model: str) -> bool:
    key = f"{provider}:{model}"
    now = time.monotonic()
    with _HEALTH_LOCK:
        entry = _PROVIDER_HEALTH.get(key)
        return bool(entry and entry.get("circuit_open_until", 0.0) > now)


def get_llm_health_snapshot() -> dict[str, dict[str, Any]]:
    now = time.monotonic()
    with _HEALTH_LOCK:
        return {
            key: {
                "provider": v["provider"],
                "model": v["model"],
                "successes": v["successes"],
                "failures": v["failures"],
                "consecutive_failures": v["consecutive_failures"],
                "circuit_open": v["circuit_open_until"] > now,
                "last_status_code": v["last_status_code"],
                "last_latency_ms": v["last_latency_ms"],
            }
            for key, v in _PROVIDER_HEALTH.items()
        }


def get_model_capabilities(provider: str, model: str = "") -> dict[str, Any]:
    caps = dict(MODEL_CAPABILITIES.get(provider, MODEL_CAPABILITIES["custom"]))
    caps["provider"] = provider
    caps["model"] = model
    return caps


class LLMProviderUnavailableError(RuntimeError):
    """Raised when configured LLM provider(s) fail due to 429/502/503/504 or timeout."""

    def __init__(self, message: str, *, status_code: int = 503, provider: str = "unknown"):
        super().__init__(message)
        self.status_code = status_code
        self.provider = provider

PROVIDER_PRESETS = {
    "openai": {
        "base_url": None,
        "default_model": "gpt-4o-mini",
    },
    "groq": {
        "base_url": "https://api.groq.com/openai/v1",
        "default_model": "llama-3.3-70b-versatile",
    },
    "gemini": {
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        "default_model": "gemini-flash-lite-latest",
    },
    "openrouter": {
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "meta-llama/llama-3.3-70b-instruct:free",
    },
    "ollama": {
        "base_url": "http://host.docker.internal:11434/v1",
        "default_model": "qwen2.5-coder:7b",
    },
}


def _infer_provider(raw_provider: str, raw_key: str, raw_base_url: str) -> str:
    provider = (raw_provider or "auto").strip().lower()
    if provider == "auto":
        if raw_key.startswith("gsk_"):
            return "groq"
        if raw_key.startswith(("AIza", "AQ.")):
            return "gemini"
        if raw_key.startswith("sk-or-"):
            return "openrouter"
        if raw_base_url.strip():
            return "custom"
        if raw_key:
            return "openai"
        return "none"
    return provider


def resolve_llm_config(settings: Settings) -> dict:
    """Resolve primary provider, API key, base URL, and model (supports free providers)."""
    raw_key = (settings.llm_api_key or settings.openai_api_key or "").strip()
    base_url_override = (settings.llm_base_url or "").strip()
    provider = _infer_provider(settings.llm_provider, raw_key, base_url_override)

    preset = PROVIDER_PRESETS.get(provider, {})
    base_url = base_url_override or preset.get("base_url")
    model = (settings.llm_model or "").strip() or preset.get("default_model") or settings.openai_model

    if provider == "ollama":
        effective_key = raw_key or "ollama"
        configured = bool(base_url)
    else:
        effective_key = raw_key
        configured = bool(raw_key) and provider != "none"

    return {
        "provider": provider,
        "configured": configured,
        "api_key": effective_key,
        "base_url": base_url,
        "model": model,
    }


def resolve_secondary_llm_config(settings: Settings) -> dict | None:
    """Resolve optional secondary fallback LLM provider when configured."""
    raw_key = (settings.secondary_llm_api_key or "").strip()
    raw_provider = (settings.secondary_llm_provider or "").strip()
    raw_base = (settings.secondary_llm_base_url or "").strip()
    if not raw_key and raw_provider.lower() != "ollama":
        return None

    provider = _infer_provider(raw_provider or "auto", raw_key, raw_base)
    if provider == "none":
        return None

    preset = PROVIDER_PRESETS.get(provider, {})
    base_url = raw_base or preset.get("base_url")
    model = (settings.secondary_llm_model or "").strip() or preset.get("default_model") or settings.openai_model
    effective_key = (raw_key or "ollama") if provider == "ollama" else raw_key

    return {
        "provider": provider,
        "configured": bool(effective_key) and (provider != "ollama" or bool(base_url)),
        "api_key": effective_key,
        "base_url": base_url,
        "model": model,
    }


def create_chat_llm(
    settings: Settings,
    *,
    temperature: float = 0,
    timeout: int = 30,
    max_retries: int = 0,
    max_tokens: int | None = None,
    model_override: str | None = None,
    provider_cfg: dict | None = None,
) -> ChatOpenAI | None:
    cfg = provider_cfg or resolve_llm_config(settings)
    if not cfg or not cfg["configured"]:
        return None

    kwargs = {
        "model": (model_override or cfg["model"]),
        "api_key": cfg["api_key"],
        "temperature": temperature,
        "timeout": timeout,
        "max_retries": max_retries,
    }
    if max_tokens is not None:
        kwargs["max_tokens"] = max_tokens
    if cfg["base_url"]:
        kwargs["base_url"] = cfg["base_url"]

    return ChatOpenAI(**kwargs)


def get_candidate_models(settings: Settings) -> list[str]:
    cfg = resolve_llm_config(settings)
    primary = cfg["model"]
    custom = [m.strip() for m in (settings.llm_fallback_models or "").split(",") if m.strip()]
    defaults = DEFAULT_FALLBACK_MODELS.get(cfg["provider"], [])
    ordered: list[str] = []
    for m in [primary, *custom, *defaults]:
        if m and m not in ordered:
            ordered.append(m)
    return ordered[:4]


def resolve_all_provider_candidates(settings: Settings) -> list[tuple[dict, str]]:
    """Return ordered list of (provider_cfg, model_name) across primary and secondary providers."""
    candidates: list[tuple[dict, str]] = []
    primary_cfg = resolve_llm_config(settings)
    if primary_cfg["configured"]:
        for model_name in get_candidate_models(settings):
            candidates.append((primary_cfg, model_name))

    secondary_cfg = resolve_secondary_llm_config(settings)
    if secondary_cfg and secondary_cfg["configured"]:
        sec_models = [secondary_cfg["model"], *DEFAULT_FALLBACK_MODELS.get(secondary_cfg["provider"], [])]
        seen_sec: list[str] = []
        for m in sec_models:
            if m and m not in seen_sec:
                seen_sec.append(m)
                candidates.append((secondary_cfg, m))

    # Skip candidates with open circuit breaker unless every candidate has tripped
    healthy = [(cfg, m) for cfg, m in candidates if not _is_circuit_open(cfg["provider"], m)]
    return healthy or candidates


def _extract_transient_status(exc: Exception) -> int | None:
    status = getattr(exc, "status_code", None)
    if isinstance(status, int):
        if status in (429, 500, 502, 503, 504):
            return status
        if 400 <= status < 500:
            return None

    resp = getattr(exc, "response", None)
    resp_status = getattr(resp, "status_code", None)
    if isinstance(resp_status, int):
        if resp_status in (429, 500, 502, 503, 504):
            return resp_status
        if 400 <= resp_status < 500:
            return None

    cls_name = exc.__class__.__name__.lower()
    if any(k in cls_name for k in ("timeout", "connection", "ratelimit", "internalserver")):
        return 503 if "timeout" not in cls_name else 504

    msg = str(exc).lower()
    for code in (503, 429, 504, 502, 500):
        if f" {code}" in msg or f"status {code}" in msg or msg.startswith(str(code)):
            return code
    if any(k in msg for k in ("timed out", "timeout", "unavailable", "rate limit", "overloaded", "connection")):
        return 503
    return None


def _is_permanent_auth_or_config_error(exc: Exception) -> bool:
    status = getattr(exc, "status_code", None) or getattr(getattr(exc, "response", None), "status_code", None)
    return isinstance(status, int) and status in (401, 403, 404)


def _extract_retry_after(exc: Exception) -> float | None:
    resp = getattr(exc, "response", None)
    headers = getattr(resp, "headers", None) or {}
    raw = headers.get("Retry-After") or headers.get("retry-after")
    if not raw:
        return None
    try:
        delay = float(str(raw).strip())
        return max(0.1, min(delay, MAX_RETRY_AFTER_SEC))
    except (TypeError, ValueError):
        return None


def _compute_backoff_delay(exc: Exception, attempt: int) -> float:
    retry_after = _extract_retry_after(exc)
    if retry_after is not None:
        return retry_after
    base = 0.5 * (2**attempt)
    jitter = random.uniform(0.05, 0.35)
    return min(base + jitter, MAX_RETRY_AFTER_SEC)


def invoke_llm_with_resilience(
    settings: Settings,
    messages: list[Any],
    *,
    temperature: float = 0.2,
    timeout: int | None = None,
    max_tokens: int | None = None,
    structured_schema: Any = None,
) -> tuple[Any, str]:
    """Invoke primary/secondary LLM providers with 3-attempt exponential backoff, jitter, Retry-After, and health tracking."""
    ordered = resolve_all_provider_candidates(settings)
    if not ordered:
        primary_cfg = resolve_llm_config(settings)
        raise LLMProviderUnavailableError("LLM API key is not configured.", status_code=503, provider=primary_cfg["provider"])

    effective_timeout = timeout or settings.llm_request_timeout_sec or 30
    last_exc: Exception | None = None
    last_status = 503
    last_provider = ordered[0][0]["provider"]

    for idx, (provider_cfg, model_name) in enumerate(ordered):
        provider_name = provider_cfg["provider"]
        last_provider = provider_name
        llm = create_chat_llm(
            settings,
            temperature=temperature,
            timeout=effective_timeout,
            max_retries=0,
            max_tokens=max_tokens,
            model_override=model_name,
            provider_cfg=provider_cfg,
        )
        runnable = llm
        if structured_schema is not None:
            caps = get_model_capabilities(provider_name, model_name)
            runnable = llm.with_structured_output(
                structured_schema,
                method=caps["structured_method"],
                include_raw=True,
            )

        attempts = MAX_TRANSIENT_ATTEMPTS if idx == 0 else 2
        for attempt in range(attempts):
            started = time.perf_counter()
            try:
                res = runnable.invoke(messages)
                _record_provider_success(
                    provider_name,
                    model_name,
                    int((time.perf_counter() - started) * 1000),
                )
                return res, f"{provider_name}:{model_name}"
            except Exception as exc:
                last_exc = exc
                transient = _extract_transient_status(exc)
                _record_provider_failure(provider_name, model_name, transient, str(exc))
                if transient:
                    last_status = transient
                    if attempt + 1 < attempts:
                        time.sleep(_compute_backoff_delay(exc, attempt))
                        continue
                    break
                # Permanent error: 400/422 non-structured requests must fail fast without retrying alternate models
                raw_status = getattr(exc, "status_code", None) or getattr(
                    getattr(exc, "response", None), "status_code", None
                )
                if isinstance(raw_status, int) and raw_status in (400, 422) and structured_schema is None:
                    raise LLMProviderUnavailableError(
                        f"Permanent request error from {provider_name}:{model_name}: {exc}",
                        status_code=raw_status,
                        provider=provider_name,
                    ) from exc
                if not _is_permanent_auth_or_config_error(exc) and isinstance(raw_status, int) and 400 <= raw_status < 500:
                    last_status = raw_status
                break

    tried = ", ".join(f"{c['provider']}:{m}" for c, m in ordered)
    raise LLMProviderUnavailableError(
        f"LLM unavailable across configured providers ({tried}): {last_exc}",
        status_code=last_status,
        provider=last_provider,
    )


async def stream_llm_with_resilience(
    settings: Settings,
    messages: list[Any],
    *,
    temperature: float = 0.3,
    timeout: int | None = None,
) -> AsyncIterator[tuple[Any, str]]:
    """Async stream across primary/secondary providers with exponential backoff, jitter & Retry-After."""
    ordered = resolve_all_provider_candidates(settings)
    if not ordered:
        primary_cfg = resolve_llm_config(settings)
        raise LLMProviderUnavailableError("LLM API key is not configured.", status_code=503, provider=primary_cfg["provider"])

    effective_timeout = timeout or settings.llm_request_timeout_sec or 35
    last_exc: Exception | None = None
    last_status = 503
    last_provider = ordered[0][0]["provider"]

    for idx, (provider_cfg, model_name) in enumerate(ordered):
        provider_name = provider_cfg["provider"]
        last_provider = provider_name
        llm = create_chat_llm(
            settings,
            temperature=temperature,
            timeout=effective_timeout,
            max_retries=0,
            model_override=model_name,
            provider_cfg=provider_cfg,
        )
        attempts = MAX_TRANSIENT_ATTEMPTS if idx == 0 else 2
        for attempt in range(attempts):
            emitted_any = False
            started = time.perf_counter()
            try:
                async for chunk in llm.astream(messages):
                    emitted_any = True
                    yield chunk, f"{provider_name}:{model_name}"
                _record_provider_success(
                    provider_name,
                    model_name,
                    int((time.perf_counter() - started) * 1000),
                )
                return
            except Exception as exc:
                last_exc = exc
                transient = _extract_transient_status(exc)
                _record_provider_failure(provider_name, model_name, transient, str(exc))
                if transient:
                    last_status = transient
                if emitted_any:
                    raise LLMProviderUnavailableError(
                        f"Stream interrupted mid-response: {exc}",
                        status_code=last_status,
                        provider=provider_name,
                    ) from exc
                if transient and attempt + 1 < attempts:
                    await asyncio.sleep(_compute_backoff_delay(exc, attempt))
                    continue
                raw_status = getattr(exc, "status_code", None) or getattr(
                    getattr(exc, "response", None), "status_code", None
                )
                if not transient and isinstance(raw_status, int) and raw_status in (400, 422):
                    raise LLMProviderUnavailableError(
                        f"Permanent stream request error from {provider_name}:{model_name}: {exc}",
                        status_code=raw_status,
                        provider=provider_name,
                    ) from exc
                break

    tried = ", ".join(f"{c['provider']}:{m}" for c, m in ordered)
    raise LLMProviderUnavailableError(
        f"LLM streaming unavailable across configured providers ({tried}): {last_exc}",
        status_code=last_status,
        provider=last_provider,
    )
