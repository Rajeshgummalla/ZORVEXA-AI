from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field

ReviewType = Literal["full", "security", "performance", "bug_detection", "code_quality"]
SeverityLevel = Literal["critical", "high", "medium", "low", "informational"]
CategoryType = Literal["bug", "security", "performance", "code_quality"]
AgentStatusType = Literal["pending", "running", "completed", "failed", "cancelled", "skipped"]


class RepoFileInput(BaseModel):
    path: str = Field(min_length=1, max_length=500)
    content: str = Field(default="", max_length=200000)


class ReviewExecuteRequest(BaseModel):
    review_id: str = Field(min_length=1)
    repository_name: str = Field(min_length=1)
    branch: str = Field(default="main")
    commit_sha: str | None = Field(default=None)
    review_type: ReviewType = Field(default="full")
    custom_instructions: str = Field(default="", max_length=2000)
    files: list[RepoFileInput] = Field(default_factory=list, max_length=40)


class FindingSchema(BaseModel):
    title: str
    description: str
    category: CategoryType
    severity: SeverityLevel
    file_path: str
    start_line: int = Field(ge=1)
    end_line: int = Field(ge=1)
    code_evidence: str
    explanation: str
    suggested_fix: str
    confidence: float = Field(ge=0.0, le=1.0)
    agent_name: str
    verification_source: Literal["static_analysis", "llm_verified"] = "static_analysis"


class TokenUsageSchema(BaseModel):
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


class AgentRunSchema(BaseModel):
    agent_name: str
    status: AgentStatusType
    current_task: str = ""
    duration_ms: int = 0
    token_usage: TokenUsageSchema = Field(default_factory=TokenUsageSchema)
    findings_count: int = 0
    error: str | None = None


class AgentMessageSchema(BaseModel):
    from_agent: str
    to_agent: str
    message_type: Literal["dispatch", "finding_summary", "report", "error", "cancel"] = "dispatch"
    content: str
    timestamp: datetime


class ReviewSummaryStats(BaseModel):
    files_analyzed: int = 0
    total_lines: int = 0
    total_findings: int = 0
    critical: int = 0
    high: int = 0
    medium: int = 0
    low: int = 0
    informational: int = 0


class ReviewReportSchema(BaseModel):
    review_id: str
    repository_name: str
    branch: str
    commit_sha: str | None = None
    review_type: ReviewType
    analysis_mode: Literal["deterministic_static_analysis", "hybrid_llm_and_static"]
    executive_summary: str
    repository_overview: str
    recommendations: list[str] = Field(default_factory=list)
    stats: ReviewSummaryStats
    token_usage: TokenUsageSchema = Field(default_factory=TokenUsageSchema)
    findings: list[FindingSchema] = Field(default_factory=list)


class ReviewStatusResponse(BaseModel):
    review_id: str
    status: Literal["queued", "running", "completed", "failed", "cancelled"]
    progress: int = Field(ge=0, le=100)
    current_stage: str
    agent_runs: list[AgentRunSchema] = Field(default_factory=list)
    agent_messages: list[AgentMessageSchema] = Field(default_factory=list)
    report: ReviewReportSchema | None = None
    error: str | None = None
