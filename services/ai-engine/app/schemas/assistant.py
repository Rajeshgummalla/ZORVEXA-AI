from typing import Any, Literal
from pydantic import BaseModel, Field
from app.schemas.review import CategoryType, ReviewType, SeverityLevel, TokenUsageSchema

SupportedLanguage = Literal["auto", "en", "te", "hi"]
InteractionMode = Literal["text", "voice", "realtime"]

AssistantIntent = Literal[
    "general_explanation",
    "code_generation",
    "code_debugging",
    "code_review",
    "security_analysis",
    "performance_optimization",
    "repository_analysis",
    "architecture_recommendation",
    "documentation_generation",
    "multi_agent_execution",
]


class AssistantHistoryMessage(BaseModel):
    role: Literal["user", "assistant", "system"]
    content: str = Field(min_length=1, max_length=12000)
    input_type: Literal["text", "voice", "attachment"] = "text"


class AssistantContextFile(BaseModel):
    path: str = Field(min_length=1, max_length=320)
    content: str = Field(default="", max_length=250000)
    language: str = Field(default="text", max_length=40)
    source: Literal["repository", "attachment"] = "repository"


class AssistantOrchestrateRequest(BaseModel):
    conversation_id: str = Field(min_length=1, max_length=120)
    message: str = Field(min_length=1, max_length=8000)
    history: list[AssistantHistoryMessage] = Field(default_factory=list, max_length=30)
    conversation_summary: str = Field(default="", max_length=4000)
    repository_name: str = Field(default="", max_length=200)
    branch: str = Field(default="main", max_length=120)
    files: list[AssistantContextFile] = Field(default_factory=list, max_length=60)
    confirm_action: bool = False
    voice_mode: bool = False
    language: SupportedLanguage = "auto"
    project_status: dict[str, Any] = Field(default_factory=dict)


class AgentActivityItem(BaseModel):
    agent: str
    status: Literal["completed", "running", "skipped", "failed"] = "completed"
    detail: str


class AssistantFindingSummary(BaseModel):
    title: str
    severity: SeverityLevel
    category: CategoryType
    file_path: str
    start_line: int = Field(ge=1)
    end_line: int = Field(ge=1)
    explanation: str
    suggested_fix: str
    agent_name: str


class AssistantOrchestrateResponse(BaseModel):
    intent: AssistantIntent
    requires_confirmation: bool = False
    confirmation_prompt: str = ""
    recommended_review_type: ReviewType = "full"
    assistant_reply: str
    detected_language: str = "en"
    tools_executed: list[str] = Field(default_factory=list)
    agents_involved: list[str] = Field(default_factory=list)
    agent_activities: list[AgentActivityItem] = Field(default_factory=list)
    findings: list[AssistantFindingSummary] = Field(default_factory=list)
    summary_stats: dict[str, int] = Field(default_factory=dict)
    token_usage: TokenUsageSchema = Field(default_factory=TokenUsageSchema)
    latency_ms: int = 0
    provider_mode: str = "deterministic"
    updated_summary: str = ""


class SpeechTranscribeRequest(BaseModel):
    audio_base64: str = Field(min_length=8, max_length=18_000_000)
    filename: str = Field(default="recording.webm", max_length=160)
    mime_type: str = Field(default="audio/webm", max_length=100)
    language: str = Field(default="", max_length=24)


class SpeechTranscribeResponse(BaseModel):
    text: str
    language: str = "en"
    provider: str
    model: str
    confidence: float = 0.95


class SpeechSynthesizeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    voice: str = Field(default="alloy", max_length=40)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    language: SupportedLanguage = "auto"


class SummarizeHistoryRequest(BaseModel):
    previous_summary: str = Field(default="", max_length=4000)
    messages: list[AssistantHistoryMessage] = Field(default_factory=list, max_length=40)


class SummarizeHistoryResponse(BaseModel):
    summary: str
    token_usage: TokenUsageSchema = Field(default_factory=TokenUsageSchema)


class RealtimeSessionRequest(BaseModel):
    conversation_id: str = Field(default="", max_length=120)
    voice: str = Field(default="alloy", max_length=40)
    language: SupportedLanguage = "auto"
    repository_name: str = Field(default="", max_length=200)


class RealtimeSessionResponse(BaseModel):
    mode: Literal["webrtc_realtime", "voice_vad_fallback"]
    model: str
    voice: str
    language: str
    client_secret: str = ""
    expires_at: int | None = None
    webrtc_url: str = "https://api.openai.com/v1/realtime"
    instructions: str = ""
    tools: list[dict[str, Any]] = Field(default_factory=list)
    reason: str = ""


class AssistantToolCallRequest(BaseModel):
    tool_name: Literal[
        "analyze_repository",
        "review_code",
        "find_security_issues",
        "debug_code",
        "optimize_code",
        "generate_documentation",
        "get_project_status",
    ]
    arguments: dict[str, Any] = Field(default_factory=dict)
    conversation_id: str = Field(default="tool-exec", max_length=120)
    repository_name: str = Field(default="", max_length=200)
    branch: str = Field(default="main", max_length=120)
    files: list[AssistantContextFile] = Field(default_factory=list, max_length=60)
    project_status: dict[str, Any] = Field(default_factory=dict)
    language: SupportedLanguage = "auto"


class AssistantToolCallResponse(BaseModel):
    tool_name: str
    status: Literal["completed", "no_context"] = "completed"
    summary: str
    agents_involved: list[str] = Field(default_factory=list)
    findings: list[AssistantFindingSummary] = Field(default_factory=list)
    data: dict[str, Any] = Field(default_factory=dict)
