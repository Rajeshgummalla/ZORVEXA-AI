import base64
import logging
import re
import httpx
from fastapi import HTTPException, status
from fastapi.responses import JSONResponse, Response

from app.config.llm_factory import resolve_llm_config
from app.config.settings import Settings
from app.schemas.assistant import (
    RealtimeSessionRequest,
    RealtimeSessionResponse,
    SpeechSynthesizeRequest,
    SpeechTranscribeRequest,
    SpeechTranscribeResponse,
)
from app.tools.assistant_tools import (
    OPENAI_REALTIME_TOOL_DEFINITIONS,
    build_language_instruction,
    detect_text_language,
)

logger = logging.getLogger("devcrew.ai.speech")

MAX_AUDIO_BYTES = 12 * 1024 * 1024
ALLOWED_AUDIO_MIME_PREFIXES = (
    "audio/webm",
    "audio/wav",
    "audio/wave",
    "audio/x-wav",
    "audio/mp4",
    "audio/m4a",
    "audio/mpeg",
    "audio/mp3",
    "audio/ogg",
    "video/webm",
)


def _clean_text_for_speech(raw: str) -> str:
    no_code = re.sub(r"```[\s\S]*?```", " Code block omitted from audio playback. ", raw)
    no_md = re.sub(r"[`*_#>~\[\]]+", " ", no_code)
    collapsed = re.sub(r"\s+", " ", no_md).strip()
    return collapsed[:3500]


async def transcribe_audio_payload(
    payload: SpeechTranscribeRequest,
    settings: Settings,
) -> SpeechTranscribeResponse:
    """Transcribe recorded audio via OpenAI Whisper, Groq Whisper, or Google Gemini multimodal API."""
    mime = (payload.mime_type or "audio/webm").split(";")[0].strip().lower()
    if not any(mime.startswith(prefix) for prefix in ALLOWED_AUDIO_MIME_PREFIXES):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported audio format '{mime}'",
        )

    try:
        audio_bytes = base64.b64decode(payload.audio_base64, validate=True)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid base64 audio payload",
        )

    if len(audio_bytes) < 64:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Audio recording is empty or too short (no speech detected)",
        )
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Audio recording exceeds 12MB limit",
        )

    cfg = resolve_llm_config(settings)
    if not cfg["configured"]:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="No speech-to-text API key configured on backend",
        )

    provider = cfg["provider"]
    api_key = cfg["api_key"]
    lang_hint = (payload.language or "").strip()

    try:
        async with httpx.AsyncClient(timeout=40.0) as client:
            if provider == "gemini":
                effective_mime = "audio/webm" if mime == "video/webm" else mime
                candidate_models = []
                for m in (cfg["model"], "gemini-flash-lite-latest", "gemini-3.5-flash-lite"):
                    if m and m not in candidate_models:
                        candidate_models.append(m)

                instruction = (
                    "Transcribe every spoken word in this audio accurately into plain text. "
                    + (f"Primary language hint: {lang_hint}. " if lang_hint and lang_hint != "auto" else "Supports English, Telugu, and Hindi. ")
                    + "Output ONLY the transcript text. Only output [NO_SPEECH] if the recording contains purely silence."
                )
                body = {
                    "contents": [
                        {
                            "parts": [
                                {"text": instruction},
                                {
                                    "inline_data": {
                                        "mime_type": effective_mime,
                                        "data": base64.b64encode(audio_bytes).decode("ascii"),
                                    }
                                },
                            ]
                        }
                    ],
                    "generationConfig": {"temperature": 0},
                }

                res = None
                used_model = candidate_models[0]
                last_err_detail = ""
                for candidate_model in candidate_models:
                    used_model = candidate_model
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{candidate_model}:generateContent"
                    res = await client.post(url, params={"key": api_key}, json=body)
                    if res.status_code < 400:
                        break
                    try:
                        err_json = res.json()
                        last_err_detail = str((err_json.get("error") or {}).get("message") or "").strip()
                    except Exception:
                        last_err_detail = ""
                    logger.warning("Gemini STT model %s HTTP %s: %s", candidate_model, res.status_code, last_err_detail[:180])
                    if res.status_code not in {404, 429, 503}:
                        break

                if res is None or res.status_code >= 400:
                    code = res.status_code if res is not None else 502
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail=f"Gemini transcription failed ({code}): {last_err_detail[:180] or 'Unsupported audio payload'}",
                    )

                data = res.json()
                candidates = data.get("candidates") or []
                parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
                text = " ".join(str(p.get("text", "")) for p in parts).strip()
                if not text or "[NO_SPEECH]" in text:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail="No speech detected in audio recording",
                    )
                return SpeechTranscribeResponse(
                    text=text,
                    language=lang_hint or "auto",
                    provider="gemini",
                    model=used_model,
                    confidence=0.94,
                )

            if provider in {"openai", "groq"}:
                base_url = (
                    "https://api.openai.com/v1/audio/transcriptions"
                    if provider == "openai"
                    else "https://api.groq.com/openai/v1/audio/transcriptions"
                )
                stt_model = settings.openai_stt_model if provider == "openai" else "whisper-large-v3-turbo"
                files = {"file": (payload.filename or "recording.wav", audio_bytes, mime)}
                form_data = {"model": stt_model}
                if lang_hint and lang_hint != "auto":
                    form_data["language"] = lang_hint[:8]
                res = await client.post(
                    base_url,
                    headers={"Authorization": f"Bearer {api_key}"},
                    data=form_data,
                    files=files,
                )
                if res.status_code >= 400:
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail=f"{provider} speech-to-text failed with status {res.status_code}",
                    )
                text = str(res.json().get("text", "")).strip()
                if not text:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail="No speech detected in audio recording",
                    )
                return SpeechTranscribeResponse(
                    text=text,
                    language=lang_hint or "auto",
                    provider=provider,
                    model=stt_model,
                    confidence=0.96,
                )

            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail=f"Provider '{provider}' does not support backend audio transcription",
            )
    except HTTPException:
        raise
    except httpx.TimeoutException:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Speech recognition provider timed out",
        )
    except Exception as exc:
        logger.warning("Audio transcription error: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to transcribe audio recording",
        )


def _split_text_for_tts(text: str, max_len: int = 180) -> list[str]:
    sentences = re.split(r"(?<=[.!?])\s+", text)
    chunks: list[str] = []
    current = ""
    for sentence in sentences:
        part = sentence.strip()
        if not part:
            continue
        while len(part) > max_len:
            cut = part[:max_len].rfind(" ")
            cut = cut if cut > 40 else max_len
            chunks.append(part[:cut].strip())
            part = part[cut:].strip()
        if len(current) + len(part) + 1 <= max_len:
            current = f"{current} {part}".strip()
        else:
            if current:
                chunks.append(current)
            current = part
    if current:
        chunks.append(current)
    return chunks[:8]


async def synthesize_speech_payload(
    payload: SpeechSynthesizeRequest,
    settings: Settings,
) -> Response:
    """Generate MP3 speech via OpenAI TTS or free neural TTS, with browser-synthesis fallback."""
    sanitized = _clean_text_for_speech(payload.text)
    if not sanitized:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No speakable text after sanitization",
        )

    openai_key = settings.openai_api_key.strip()
    cfg = resolve_llm_config(settings)
    use_openai_tts = (cfg["provider"] == "openai" and cfg["configured"]) or (
        openai_key.startswith("sk-") and not openai_key.startswith("sk-or-")
    )

    if use_openai_tts:
        key = openai_key or cfg["api_key"]
        voice = payload.voice if payload.voice in {"alloy", "echo", "fable", "onyx", "nova", "shimmer"} else "alloy"
        try:
            async with httpx.AsyncClient(timeout=35.0) as client:
                res = await client.post(
                    "https://api.openai.com/v1/audio/speech",
                    headers={
                        "Authorization": f"Bearer {key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": settings.openai_tts_model or "gpt-4o-mini-tts",
                        "voice": voice,
                        "input": sanitized,
                        "speed": payload.speed,
                        "response_format": "mp3",
                    },
                )
                if res.status_code < 400 and res.content:
                    return Response(
                        content=res.content,
                        media_type="audio/mpeg",
                        headers={
                            "X-TTS-Mode": "openai_tts",
                            "Cache-Control": "no-store",
                        },
                    )
                logger.warning("OpenAI TTS returned HTTP %s; trying standard MP3 TTS", res.status_code)
        except Exception as exc:
            logger.warning("OpenAI TTS request failed (%s); trying standard MP3 TTS", type(exc).__name__)

    target_lang = detect_text_language(sanitized, payload.language)
    chunks = _split_text_for_tts(sanitized, max_len=180)
    if chunks:
        try:
            audio_parts: list[bytes] = []
            async with httpx.AsyncClient(timeout=15.0) as client:
                for chunk in chunks:
                    res = await client.get(
                        "https://translate.googleapis.com/translate_tts",
                        params={
                            "ie": "UTF-8",
                            "client": "tw-ob",
                            "tl": target_lang,
                            "q": chunk,
                        },
                    )
                    if res.status_code == 200 and res.content:
                        audio_parts.append(res.content)
                    else:
                        audio_parts = []
                        break

            if audio_parts:
                return Response(
                    content=b"".join(audio_parts),
                    media_type="audio/mpeg",
                    headers={
                        "X-TTS-Mode": "google_tts_mp3",
                        "X-TTS-Language": target_lang,
                        "Cache-Control": "no-store",
                    },
                )
        except Exception as exc:
            logger.warning("Free MP3 TTS fallback triggered (%s)", type(exc).__name__)

    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content={
            "mode": "browser_synthesis",
            "fallback": True,
            "reason": "Backend audio stream unavailable; using local Web Speech synthesis fallback.",
            "text": sanitized,
            "voice": payload.voice,
            "speed": payload.speed,
            "language": target_lang,
        },
        headers={"X-TTS-Mode": "browser_synthesis", "X-TTS-Language": target_lang},
    )


async def create_realtime_voice_session(
    payload: RealtimeSessionRequest,
    settings: Settings,
) -> RealtimeSessionResponse:
    """Mint an OpenAI Realtime API WebRTC ephemeral secret when configured, or return VAD fallback metadata."""
    voice = payload.voice if payload.voice in {"alloy", "echo", "fable", "onyx", "nova", "shimmer"} else "alloy"
    lang_rule = build_language_instruction(payload.language if payload.language != "auto" else "en")
    repo_note = (
        f"Active connected repository: {payload.repository_name}."
        if payload.repository_name
        else "No repository currently selected."
    )
    instructions = (
        "You are ZORVEXA AI, a conversational Senior Software Architect and Multi-Agent Code Review Assistant. "
        f"{lang_rule} "
        "Keep spoken answers concise, clear, and conversational. "
        "Whenever the user asks to check bugs, review code, analyze repositories, find security issues, optimize performance, "
        "generate docs, or inspect project status, invoke the corresponding backend tool immediately. "
        f"{repo_note}"
    )

    openai_key = settings.openai_api_key.strip()
    cfg = resolve_llm_config(settings)
    raw_openai_key = openai_key if (openai_key.startswith("sk-") and not openai_key.startswith("sk-or-")) else (
        cfg["api_key"] if cfg["provider"] == "openai" and cfg["configured"] else ""
    )

    if raw_openai_key:
        realtime_model = settings.openai_realtime_model or "gpt-realtime"
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                res = await client.post(
                    "https://api.openai.com/v1/realtime/sessions",
                    headers={
                        "Authorization": f"Bearer {raw_openai_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": realtime_model,
                        "voice": voice,
                        "modalities": ["audio", "text"],
                        "instructions": instructions,
                        "input_audio_transcription": {
                            "model": settings.openai_stt_model or "gpt-4o-mini-transcribe",
                        },
                        "turn_detection": {
                            "type": "server_vad",
                            "threshold": 0.5,
                            "prefix_padding_ms": 300,
                            "silence_duration_ms": 600,
                            "create_response": True,
                            "interrupt_response": True,
                        },
                        "tools": OPENAI_REALTIME_TOOL_DEFINITIONS,
                    },
                )
                if res.status_code < 400:
                    data = res.json()
                    client_secret = (data.get("client_secret") or {}).get("value", "")
                    expires_at = (data.get("client_secret") or {}).get("expires_at")
                    if client_secret:
                        return RealtimeSessionResponse(
                            mode="webrtc_realtime",
                            model=realtime_model,
                            voice=voice,
                            language=payload.language,
                            client_secret=client_secret,
                            expires_at=expires_at,
                            webrtc_url="https://api.openai.com/v1/realtime",
                            instructions=instructions,
                            tools=OPENAI_REALTIME_TOOL_DEFINITIONS,
                        )
                logger.warning("OpenAI Realtime session creation HTTP %s", res.status_code)
        except Exception as exc:
            logger.warning("OpenAI Realtime session error: %s", type(exc).__name__)

    return RealtimeSessionResponse(
        mode="voice_vad_fallback",
        model=cfg.get("model") or "gemini-flash-lite-latest",
        voice=voice,
        language=payload.language,
        instructions=instructions,
        tools=OPENAI_REALTIME_TOOL_DEFINITIONS,
        reason="OpenAI Realtime API key not active; using live Web Audio VAD + LangGraph SSE + MP3 speech pipeline.",
    )
