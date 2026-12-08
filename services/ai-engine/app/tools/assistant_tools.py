import re
from typing import Any

from pydantic import BaseModel, Field

from app.graphs.review_graph import review_workflow
from app.prompts.templates import sanitize_untrusted_text
from app.schemas.assistant import AssistantContextFile, AssistantFindingSummary
from app.schemas.review import RepoFileInput, ReviewType


class _SafeFocusArgs(BaseModel):
    focus: str = Field(default="", max_length=240)
    target: str = Field(default="", max_length=240)
    module: str = Field(default="", max_length=240)
    symptom: str = Field(default="", max_length=240)
    area: str = Field(default="", max_length=240)
    format: str = Field(default="markdown", max_length=32)


def _clean_tool_arg(value: Any, *, max_len: int = 240, default: str = "") -> str:
    raw = str(value if value is not None else default)
    cleaned = re.sub(r"[\x00-\x1F\x7F]", " ", sanitize_untrusted_text(raw)).strip()
    return cleaned[:max_len]

TOOL_BY_INTENT = {
    "repository_analysis": "analyze_repository",
    "code_review": "review_code",
    "multi_agent_execution": "analyze_repository",
    "security_analysis": "find_security_issues",
    "code_debugging": "debug_code",
    "performance_optimization": "optimize_code",
    "documentation_generation": "generate_documentation",
}

OPENAI_REALTIME_TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "type": "function",
        "name": "analyze_repository",
        "description": "Run ZORVEXA's full LangGraph multi-agent analysis across the connected repository or uploaded workspace.",
        "parameters": {
            "type": "object",
            "properties": {
                "focus": {"type": "string", "description": "Module or topic to focus analysis on (e.g. authentication, api, database)."}
            },
        },
    },
    {
        "type": "function",
        "name": "review_code",
        "description": "Perform a multi-agent code review checking bugs, security, performance, and code quality.",
        "parameters": {
            "type": "object",
            "properties": {
                "target": {"type": "string", "description": "Optional filename or subsystem to review."}
            },
        },
    },
    {
        "type": "function",
        "name": "find_security_issues",
        "description": "Invoke ZORVEXA Security and Bug Detection agents to identify vulnerabilities, hardcoded secrets, injection risks, or auth flaws.",
        "parameters": {
            "type": "object",
            "properties": {
                "module": {"type": "string", "description": "Specific module such as auth, login, middleware."}
            },
        },
    },
    {
        "type": "function",
        "name": "debug_code",
        "description": "Invoke Bug Detection and Reviewer agents to diagnose runtime errors, exceptions, or broken logic.",
        "parameters": {
            "type": "object",
            "properties": {
                "symptom": {"type": "string", "description": "Observed bug or error symptom."}
            },
        },
    },
    {
        "type": "function",
        "name": "optimize_code",
        "description": "Run Performance Agent to find bottlenecks, N+1 loops, blocking I/O, and latency improvements.",
        "parameters": {
            "type": "object",
            "properties": {
                "area": {"type": "string", "description": "Target area to optimize."}
            },
        },
    },
    {
        "type": "function",
        "name": "generate_documentation",
        "description": "Extract structure and file summaries from source code to produce clear developer documentation.",
        "parameters": {
            "type": "object",
            "properties": {
                "format": {"type": "string", "description": "markdown, api, or overview"}
            },
        },
    },
    {
        "type": "function",
        "name": "get_project_status",
        "description": "Inspect connected project, repository, and recent code review status inside ZORVEXA AI.",
        "parameters": {"type": "object", "properties": {}},
    },
]


def detect_text_language(text: str, preferred: str = "auto") -> str:
    """Detect Telugu, Hindi, or English unless user manually pinned a language."""
    if preferred in {"en", "te", "hi"}:
        return preferred
    sample = text or ""
    if re.search(r"[\u0C00-\u0C7F]", sample):
        return "te"
    if re.search(r"[\u0900-\u097F]", sample):
        return "hi"
    return "en"


def build_language_instruction(lang_code: str) -> str:
    if lang_code == "te":
        return (
            "IMPORTANT LANGUAGE RULE: Respond fluently and naturally in Telugu (తెలుగు), "
            "keeping technical identifiers, file paths, and code snippets accurate."
        )
    if lang_code == "hi":
        return (
            "IMPORTANT LANGUAGE RULE: Respond fluently and naturally in Hindi (हिन्दी), "
            "keeping technical identifiers, file paths, and code snippets accurate."
        )
    return "Respond in clear, natural English matching the user's request."


def _run_langgraph_tool(
    *,
    tool_name: str,
    conversation_id: str,
    repository_name: str,
    branch: str,
    review_type: ReviewType,
    focus: str,
    files: list[AssistantContextFile],
) -> dict[str, Any]:
    if not files:
        return {
            "tool_name": tool_name,
            "status": "no_context",
            "summary": f"No repository or uploaded source files are currently loaded for `{tool_name}`.",
            "agents_involved": [],
            "findings": [],
            "data": {"files_analyzed": 0, "repository_name": repository_name},
        }

    repo_files = [RepoFileInput(path=f.path, content=f.content) for f in files]
    final_state = review_workflow.invoke(
        {
            "review_id": f"tool-{tool_name}-{conversation_id}",
            "repository_name": repository_name or "uploaded-workspace",
            "branch": branch or "main",
            "commit_sha": None,
            "review_type": review_type,
            "custom_instructions": focus or f"Execute controlled tool {tool_name}",
            "files": repo_files,
            "selected_agents": [],
            "file_index": {},
            "total_lines": 0,
            "cancelled": False,
            "raw_findings": [],
            "agent_runs": [],
            "agent_messages": [],
            "verified_findings": [],
            "report": None,
        },
        config={"configurable": {"thread_id": f"tool-{tool_name}-{conversation_id}"}},
    )

    raw_findings = final_state.get("verified_findings", []) or []
    report = final_state.get("report") or {}
    stats = report.get("stats") or {"files_analyzed": len(repo_files), "total_findings": len(raw_findings)}
    runs = final_state.get("agent_runs", []) or []
    agents = list(dict.fromkeys(r.get("agent_name", "reviewer") for r in runs))
    if "reviewer" not in agents:
        agents.append("reviewer")

    findings = [
        AssistantFindingSummary(
            title=f["title"],
            severity=f["severity"],
            category=f["category"],
            file_path=f["file_path"],
            start_line=f["start_line"],
            end_line=f["end_line"],
            explanation=f.get("explanation") or f.get("description", ""),
            suggested_fix=f.get("suggested_fix", ""),
            agent_name=f.get("agent_name", "reviewer"),
        ).model_dump()
        for f in raw_findings[:20]
    ]

    summary = (
        f"Tool `{tool_name}` analyzed {len(repo_files)} file(s) via {', '.join(agents)} "
        f"and verified {len(findings)} finding(s)."
    )
    return {
        "tool_name": tool_name,
        "status": "completed",
        "summary": summary,
        "agents_involved": agents,
        "findings": findings,
        "data": {"stats": stats, "repository_name": repository_name, "branch": branch},
    }


def analyze_repository(ctx: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    return _run_langgraph_tool(
        tool_name="analyze_repository",
        conversation_id=ctx["conversation_id"],
        repository_name=ctx["repository_name"],
        branch=ctx["branch"],
        review_type="full",
        focus=str(arguments.get("focus", "")),
        files=ctx["files"],
    )


def review_code(ctx: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    return _run_langgraph_tool(
        tool_name="review_code",
        conversation_id=ctx["conversation_id"],
        repository_name=ctx["repository_name"],
        branch=ctx["branch"],
        review_type="full",
        focus=str(arguments.get("target", "")),
        files=ctx["files"],
    )


def find_security_issues(ctx: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    return _run_langgraph_tool(
        tool_name="find_security_issues",
        conversation_id=ctx["conversation_id"],
        repository_name=ctx["repository_name"],
        branch=ctx["branch"],
        review_type="security",
        focus=str(arguments.get("module", "")),
        files=ctx["files"],
    )


def debug_code(ctx: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    return _run_langgraph_tool(
        tool_name="debug_code",
        conversation_id=ctx["conversation_id"],
        repository_name=ctx["repository_name"],
        branch=ctx["branch"],
        review_type="bug_detection",
        focus=str(arguments.get("symptom", "")),
        files=ctx["files"],
    )


def optimize_code(ctx: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    return _run_langgraph_tool(
        tool_name="optimize_code",
        conversation_id=ctx["conversation_id"],
        repository_name=ctx["repository_name"],
        branch=ctx["branch"],
        review_type="performance",
        focus=str(arguments.get("area", "")),
        files=ctx["files"],
    )


def generate_documentation(ctx: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    files: list[AssistantContextFile] = ctx["files"]
    if not files:
        return {
            "tool_name": "generate_documentation",
            "status": "no_context",
            "summary": "No files available to document.",
            "agents_involved": ["documentation_tool"],
            "findings": [],
            "data": {},
        }
    outline = [{"path": f.path, "language": f.language, "lines": len(f.content.splitlines())} for f in files[:25]]
    return {
        "tool_name": "generate_documentation",
        "status": "completed",
        "summary": f"Indexed {len(outline)} file(s) for structured documentation generation.",
        "agents_involved": ["documentation_tool"],
        "findings": [],
        "data": {"files": outline, "format": arguments.get("format", "markdown")},
    }


def get_project_status(ctx: dict[str, Any], _arguments: dict[str, Any]) -> dict[str, Any]:
    ps = ctx.get("project_status") or {}
    return {
        "tool_name": "get_project_status",
        "status": "completed",
        "summary": (
            f"Projects: {ps.get('projectCount', 0)}, Repositories: {ps.get('repositoryCount', 0)}, "
            f"Reviews: {ps.get('reviewCount', 0)} (Active repo: {ctx.get('repository_name') or 'None selected'})."
        ),
        "agents_involved": ["project_telemetry"],
        "findings": [],
        "data": ps,
    }


CONTROLLED_TOOLS = {
    "analyze_repository": analyze_repository,
    "review_code": review_code,
    "find_security_issues": find_security_issues,
    "debug_code": debug_code,
    "optimize_code": optimize_code,
    "generate_documentation": generate_documentation,
    "get_project_status": get_project_status,
}


def execute_controlled_tool(
    tool_name: str,
    arguments: dict[str, Any],
    *,
    conversation_id: str,
    repository_name: str,
    branch: str,
    files: list[AssistantContextFile],
    project_status: dict[str, Any] | None = None,
) -> dict[str, Any]:
    fn = CONTROLLED_TOOLS.get(tool_name)
    if not fn:
        raise ValueError(f"Unsupported backend tool '{tool_name}'")
    raw_args = arguments if isinstance(arguments, dict) else {}
    sanitized = _SafeFocusArgs(
        focus=_clean_tool_arg(raw_args.get("focus")),
        target=_clean_tool_arg(raw_args.get("target")),
        module=_clean_tool_arg(raw_args.get("module")),
        symptom=_clean_tool_arg(raw_args.get("symptom")),
        area=_clean_tool_arg(raw_args.get("area")),
        format=_clean_tool_arg(raw_args.get("format", "markdown"), max_len=32, default="markdown")
        if _clean_tool_arg(raw_args.get("format", "markdown"), max_len=32) in {"markdown", "api", "overview"}
        else "markdown",
    )
    return fn(
        {
            "conversation_id": _clean_tool_arg(conversation_id, max_len=120),
            "repository_name": _clean_tool_arg(repository_name, max_len=200),
            "branch": _clean_tool_arg(branch, max_len=120) or "main",
            "files": files,
            "project_status": project_status or {},
        },
        sanitized.model_dump(),
    )
