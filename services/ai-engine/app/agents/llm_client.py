import logging
from pydantic import BaseModel, Field
from app.config.llm_factory import LLMProviderUnavailableError, invoke_llm_with_resilience
from app.config.settings import Settings
from app.prompts.templates import SPECIALIST_SYSTEM_PROMPTS, wrap_untrusted_context
from app.schemas.review import CategoryType, FindingSchema, RepoFileInput, SeverityLevel, TokenUsageSchema

logger = logging.getLogger("devcrew.ai.llm")


class LLMFindingDraft(BaseModel):
    title: str
    description: str
    severity: SeverityLevel
    file_path: str
    start_line: int = Field(ge=1)
    end_line: int = Field(ge=1)
    explanation: str
    suggested_fix: str
    confidence: float = Field(ge=0.0, le=1.0)


class SpecialistLLMResponse(BaseModel):
    findings: list[LLMFindingDraft] = Field(default_factory=list, max_length=12)


CATEGORY_BY_AGENT: dict[str, CategoryType] = {
    "bug_detection": "bug",
    "security": "security",
    "performance": "performance",
    "code_quality": "code_quality",
}


def invoke_specialist_llm(
    *,
    agent_name: str,
    files: list[RepoFileInput],
    custom_instructions: str,
    settings: Settings,
) -> tuple[list[FindingSchema], TokenUsageSchema, str | None]:
    """Run bounded LLM analysis when OPENAI_API_KEY is configured."""
    if not settings.openai_configured or not files:
        return [], TokenUsageSchema(), None

    numbered_context_parts: list[str] = []
    char_budget = 18000
    used_chars = 0

    for repo_file in files:
        lines = repo_file.content.splitlines()
        numbered = "\n".join(f"{i}: {line}" for i, line in enumerate(lines[:250], start=1))
        chunk = f"--- FILE: {repo_file.path} ---\n{numbered}\n"
        if used_chars + len(chunk) > char_budget:
            break
        numbered_context_parts.append(chunk)
        used_chars += len(chunk)

    user_prompt = (
        f"Custom review focus: {custom_instructions or 'General specialist audit'}\n\n"
        "Analyze ONLY the numbered repository lines inside the untrusted block below. Return verified findings with exact "
        "`file_path`, `start_line`, and `end_line`:\n\n"
        + wrap_untrusted_context("REPO_CODE", "\n".join(numbered_context_parts))
    )

    try:
        result, _provider_used = invoke_llm_with_resilience(
            settings,
            [
                ("system", SPECIALIST_SYSTEM_PROMPTS[agent_name]),
                ("human", user_prompt),
            ],
            temperature=0,
            timeout=25,
            structured_schema=SpecialistLLMResponse,
        )

        parsed: SpecialistLLMResponse = result.get("parsed")
        raw_msg = result.get("raw")
        usage_meta = getattr(raw_msg, "usage_metadata", None) or {}

        tokens = TokenUsageSchema(
            prompt_tokens=int(usage_meta.get("input_tokens", 0) or 0),
            completion_tokens=int(usage_meta.get("output_tokens", 0) or 0),
            total_tokens=int(usage_meta.get("total_tokens", 0) or 0),
        )

        category = CATEGORY_BY_AGENT[agent_name]
        drafts = parsed.findings if parsed else []
        findings = [
            FindingSchema(
                title=item.title,
                description=item.description,
                category=category,
                severity=item.severity,
                file_path=item.file_path,
                start_line=item.start_line,
                end_line=max(item.start_line, item.end_line),
                code_evidence="",
                explanation=item.explanation,
                suggested_fix=item.suggested_fix,
                confidence=item.confidence,
                agent_name=agent_name,
                verification_source="llm_verified",
            )
            for item in drafts
        ]
        return findings, tokens, None
    except LLMProviderUnavailableError as exc:
        logger.warning("Specialist %s LLM providers unavailable: %s", agent_name, exc)
        return [], TokenUsageSchema(), f"LLM fallback to static analysis: {exc}"
    except Exception as exc:
        logger.warning("Specialist %s LLM invocation failed: %s", agent_name, exc)
        return [], TokenUsageSchema(), f"LLM fallback to static analysis: {exc}"
