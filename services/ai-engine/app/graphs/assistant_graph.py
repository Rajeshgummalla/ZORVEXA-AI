import operator
from typing import Annotated, Any, TypedDict
from app.schemas.assistant import (
    AssistantContextFile,
    AssistantHistoryMessage,
    AssistantIntent,
)
from app.schemas.review import ReviewType


class AssistantGraphState(TypedDict):
    conversation_id: str
    message: str
    history: list[AssistantHistoryMessage]
    conversation_summary: str
    repository_name: str
    branch: str
    files: list[AssistantContextFile]
    confirm_action: bool
    voice_mode: bool
    language: str
    project_status: dict[str, Any]
    detected_language: str
    intent: AssistantIntent
    use_multi_agent: bool
    recommended_review_type: ReviewType
    selected_agents: list[str]
    tools_executed: list[str]
    requires_confirmation: bool
    confirmation_prompt: str
    scoped_files: list[AssistantContextFile]
    context_text: str
    agent_activities: Annotated[list[dict[str, Any]], operator.add]
    findings: list[dict[str, Any]]
    summary_stats: dict[str, int]
    assistant_reply: str
    provider_mode: str
    token_usage: dict[str, int]
    updated_summary: str
