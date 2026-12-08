from typing import Any, Literal
from pydantic import BaseModel, Field
from app.schemas.review import TokenUsageSchema

StackChoice = Literal["auto", "mern", "fastapi", "react", "node_api", "python_cli"]

BuilderIntent = Literal[
    "GENERAL_CHAT",
    "GENERAL_QUESTION",
    "PROGRAMMING_QUESTION",
    "CODE_GENERATION",
    "PROJECT_CREATION",
    "WORKSPACE_EDIT",
    "CODE_DEBUGGING",
    "CODE_REVIEW",
    "MULTI_AGENT_AUDIT",
    "PROJECT_EXPLANATION",
]

BuilderAction = Literal[
    "chat_reply",
    "project_explanation",
    "project_created",
    "workspace_edited",
    "debug_analysis",
    "six_agent_audit",
    "clarification_needed",
]


class ProjectBuildRequest(BaseModel):
    build_id: str = Field(min_length=1)
    prompt: str = Field(min_length=3, max_length=4000)
    project_name: str = Field(default="", max_length=100)
    stack: StackChoice = Field(default="auto")


class GeneratedFileSchema(BaseModel):
    path: str = Field(min_length=1, max_length=300)
    language: str = Field(default="text")
    content: str = Field(default="")
    summary: str = Field(default="")


class BuilderChatMessageInput(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(default="", max_length=4000)


class ProjectIterateRequest(BaseModel):
    build_id: str = Field(min_length=1)
    instruction: str = Field(min_length=2, max_length=4000)
    current_title: str = Field(default="ZORVEXA Project")
    current_stack: str = Field(default="auto")
    current_files: list[GeneratedFileSchema] = Field(default_factory=list, max_length=30)
    chat_history: list[BuilderChatMessageInput] = Field(default_factory=list, max_length=20)


class ValidationIssueSchema(BaseModel):
    severity: Literal["error", "warning"]
    file_path: str
    line: int | None = None
    code: str
    message: str


class ProjectValidationReportSchema(BaseModel):
    valid: bool = True
    errors_count: int = 0
    warnings_count: int = 0
    issues: list[ValidationIssueSchema] = Field(default_factory=list)


class ProjectBuildResult(BaseModel):
    build_id: str
    title: str
    stack: str
    architecture_summary: str
    assistant_reply: str = ""
    steps: list[str] = Field(default_factory=list)
    changed_files: list[str] = Field(default_factory=list)
    setup_commands: list[str] = Field(default_factory=list)
    generation_mode: Literal["llm_project_architect", "deterministic_template_scaffold"]
    files: list[GeneratedFileSchema] = Field(default_factory=list)
    token_usage: TokenUsageSchema = Field(default_factory=TokenUsageSchema)
    warnings: list[str] = Field(default_factory=list)
    validation: ProjectValidationReportSchema | None = None


class ProjectVerifyRequest(BaseModel):
    build_id: str = Field(min_length=1)
    stack: str = Field(default="auto")
    files: list[GeneratedFileSchema] = Field(default_factory=list, max_length=60)


class VerificationCheckSchema(BaseModel):
    name: str
    status: Literal["passed", "failed", "skipped"]
    exit_code: int | None = None
    duration_ms: int = 0
    stdout: str = ""
    stderr: str = ""
    summary: str = ""


class ProjectVerifyResult(BaseModel):
    build_id: str
    overall_status: Literal["passed", "failed", "partial"]
    isolation_mode: str
    checks: list[VerificationCheckSchema] = Field(default_factory=list)
    validation: ProjectValidationReportSchema = Field(default_factory=ProjectValidationReportSchema)


class BuilderConverseRequest(BaseModel):
    build_id: str = Field(min_length=1)
    message: str = Field(min_length=1, max_length=6000)
    project_name: str = Field(default="", max_length=100)
    stack: str = Field(default="auto")
    has_active_project: bool = False
    current_title: str = Field(default="")
    current_stack: str = Field(default="auto")
    current_files: list[GeneratedFileSchema] = Field(default_factory=list, max_length=40)
    chat_history: list[BuilderChatMessageInput] = Field(default_factory=list, max_length=24)


class BuilderConverseResult(BaseModel):
    build_id: str
    intent: BuilderIntent
    action: BuilderAction
    intent_reason: str = ""
    title: str = ""
    stack: str = "auto"
    architecture_summary: str = ""
    assistant_reply: str
    steps: list[str] = Field(default_factory=list)
    changed_files: list[str] = Field(default_factory=list)
    setup_commands: list[str] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)
    files: list[GeneratedFileSchema] = Field(default_factory=list)
    files_modified: bool = False
    generation_mode: str = "conversational"
    provider_mode: str = "conversational"
    token_usage: TokenUsageSchema = Field(default_factory=TokenUsageSchema)
    warnings: list[str] = Field(default_factory=list)
    validation: ProjectValidationReportSchema | None = None
    agent_activities: list[dict[str, Any]] = Field(default_factory=list)
    audit_findings: list[dict[str, Any]] = Field(default_factory=list)
    audit_summary: dict[str, Any] = Field(default_factory=dict)
