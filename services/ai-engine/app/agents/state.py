import operator
from typing import Annotated, Any, TypedDict
from app.schemas.review import RepoFileInput, ReviewType


class ReviewGraphState(TypedDict):
    review_id: str
    repository_name: str
    branch: str
    commit_sha: str | None
    review_type: ReviewType
    custom_instructions: str
    files: list[RepoFileInput]
    selected_agents: list[str]
    file_index: dict[str, list[str]]
    total_lines: int
    cancelled: bool
    raw_findings: Annotated[list[dict[str, Any]], operator.add]
    agent_runs: Annotated[list[dict[str, Any]], operator.add]
    agent_messages: Annotated[list[dict[str, Any]], operator.add]
    verified_findings: list[dict[str, Any]]
    report: dict[str, Any] | None
