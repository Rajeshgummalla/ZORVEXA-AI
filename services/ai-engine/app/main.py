from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse, Response, StreamingResponse
from app.config.llm_factory import LLMProviderUnavailableError
from app.config.security import verify_internal_service_token
from app.config.settings import Settings, get_settings
from app.schemas.health import InternalHealthResponse
from app.schemas.builder import (
    BuilderConverseRequest,
    BuilderConverseResult,
    ProjectBuildRequest,
    ProjectBuildResult,
    ProjectIterateRequest,
    ProjectVerifyRequest,
    ProjectVerifyResult,
)
from app.schemas.assistant import (
    AssistantOrchestrateRequest,
    AssistantOrchestrateResponse,
    AssistantToolCallRequest,
    AssistantToolCallResponse,
    RealtimeSessionRequest,
    RealtimeSessionResponse,
    SpeechSynthesizeRequest,
    SpeechTranscribeRequest,
    SpeechTranscribeResponse,
    SummarizeHistoryRequest,
    SummarizeHistoryResponse,
)
from app.schemas.review import ReviewExecuteRequest, ReviewStatusResponse
from app.agents.project_builder import generate_project_codebase, iterate_project_codebase
from app.graphs.builder_graph import execute_builder_conversation, stream_builder_conversation
from app.agents.assistant_orchestrator import (
    orchestrate_assistant_turn,
    stream_assistant_orchestration,
    summarize_conversation_history,
)
from app.services.health_service import build_internal_health
from app.services.speech_service import (
    create_realtime_voice_session,
    synthesize_speech_payload,
    transcribe_audio_payload,
)
from app.tools.assistant_tools import execute_controlled_tool
from app.tools.project_verifier import verify_project_in_sandbox
from app.services.review_service import (
    cancel_review,
    get_review_status,
    start_review_background,
)

internal_router = APIRouter(
    prefix="/internal",
    tags=["internal"],
    dependencies=[Depends(verify_internal_service_token)],
)


@internal_router.get("/health", response_model=InternalHealthResponse)
def get_internal_health(settings: Settings = Depends(get_settings)) -> InternalHealthResponse:
    return build_internal_health(settings)


@internal_router.post(
    "/reviews/execute",
    response_model=ReviewStatusResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def execute_review(payload: ReviewExecuteRequest) -> ReviewStatusResponse:
    return await start_review_background(payload)


@internal_router.get("/reviews/{review_id}/status", response_model=ReviewStatusResponse)
def fetch_review_status(review_id: str) -> ReviewStatusResponse:
    result = get_review_status(review_id)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Review {review_id} not found",
        )
    return result


@internal_router.post("/reviews/{review_id}/cancel", response_model=ReviewStatusResponse)
def cancel_review_execution(review_id: str) -> ReviewStatusResponse:
    result = cancel_review(review_id)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Review {review_id} not found",
        )
    return result


@internal_router.post("/builder/generate", response_model=ProjectBuildResult)
def generate_project(
    payload: ProjectBuildRequest,
    settings: Settings = Depends(get_settings),
) -> ProjectBuildResult:
    return generate_project_codebase(payload, settings)


@internal_router.post("/builder/iterate", response_model=ProjectBuildResult)
def iterate_project(
    payload: ProjectIterateRequest,
    settings: Settings = Depends(get_settings),
) -> ProjectBuildResult:
    return iterate_project_codebase(payload, settings)


@internal_router.post("/builder/verify", response_model=ProjectVerifyResult)
def verify_project(
    payload: ProjectVerifyRequest,
    settings: Settings = Depends(get_settings),
) -> ProjectVerifyResult:
    return verify_project_in_sandbox(
        build_id=payload.build_id,
        stack=payload.stack,
        files=payload.files,
        settings=settings,
    )


@internal_router.post("/builder/converse", response_model=BuilderConverseResult)
def converse_builder(
    payload: BuilderConverseRequest,
    settings: Settings = Depends(get_settings),
) -> BuilderConverseResult:
    return execute_builder_conversation(payload, settings)


@internal_router.post("/builder/stream")
async def stream_builder(
    payload: BuilderConverseRequest,
    settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    return StreamingResponse(
        stream_builder_conversation(payload, settings),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@internal_router.post("/assistant/chat", response_model=AssistantOrchestrateResponse)
def assistant_chat(
    payload: AssistantOrchestrateRequest,
    settings: Settings = Depends(get_settings),
) -> AssistantOrchestrateResponse:
    return orchestrate_assistant_turn(payload, settings)


@internal_router.post("/assistant/stream")
async def assistant_stream(
    payload: AssistantOrchestrateRequest,
    settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    return StreamingResponse(
        stream_assistant_orchestration(payload, settings),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@internal_router.post("/assistant/transcribe", response_model=SpeechTranscribeResponse)
async def assistant_transcribe(
    payload: SpeechTranscribeRequest,
    settings: Settings = Depends(get_settings),
) -> SpeechTranscribeResponse:
    return await transcribe_audio_payload(payload, settings)


@internal_router.post("/assistant/speech")
async def assistant_speech(
    payload: SpeechSynthesizeRequest,
    settings: Settings = Depends(get_settings),
) -> Response:
    return await synthesize_speech_payload(payload, settings)


@internal_router.post("/assistant/summarize", response_model=SummarizeHistoryResponse)
def assistant_summarize(
    payload: SummarizeHistoryRequest,
    settings: Settings = Depends(get_settings),
) -> SummarizeHistoryResponse:
    return summarize_conversation_history(payload, settings)


@internal_router.post("/assistant/realtime-session", response_model=RealtimeSessionResponse)
async def assistant_realtime_session(
    payload: RealtimeSessionRequest,
    settings: Settings = Depends(get_settings),
) -> RealtimeSessionResponse:
    return await create_realtime_voice_session(payload, settings)


@internal_router.post("/assistant/tool-call", response_model=AssistantToolCallResponse)
def assistant_tool_call(payload: AssistantToolCallRequest) -> AssistantToolCallResponse:
    result = execute_controlled_tool(
        payload.tool_name,
        payload.arguments,
        conversation_id=payload.conversation_id,
        repository_name=payload.repository_name,
        branch=payload.branch,
        files=payload.files,
        project_status=payload.project_status,
    )
    return AssistantToolCallResponse(**result)


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="ZORVEXA AI Engine",
        version=settings.app_version,
        docs_url=None if settings.ai_engine_env == "production" else "/internal/docs",
        redoc_url=None,
        openapi_url=None if settings.ai_engine_env == "production" else "/internal/openapi.json",
    )
    app.include_router(internal_router)

    @app.get("/health", tags=["health"])
    def public_health() -> dict[str, str]:
        """Minimal unauthenticated liveness check for cloud load balancers and Render health checks."""
        return {"status": "healthy", "service": "devcrew-ai-engine"}

    @app.exception_handler(LLMProviderUnavailableError)
    async def handle_llm_unavailable(_request: Request, exc: LLMProviderUnavailableError):
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "detail": str(exc),
                "code": "LLM_PROVIDER_UNAVAILABLE",
                "provider": exc.provider,
            },
        )

    return app


app = create_app()
