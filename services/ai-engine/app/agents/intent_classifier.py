import logging
import re
from pydantic import BaseModel, Field
from app.config.llm_factory import LLMProviderUnavailableError, invoke_llm_with_resilience
from app.config.settings import Settings
from app.schemas.builder import BuilderChatMessageInput, BuilderIntent

logger = logging.getLogger("zorvexa.ai.intent")


class IntentClassificationDecision(BaseModel):
    intent: BuilderIntent
    confidence: float = Field(ge=0.0, le=1.0, default=0.9)
    reasoning: str = Field(default="")
    requires_file_modification: bool = False
    needs_clarification: bool = False
    clarification_question: str = ""
    follow_up_suggestions: list[str] = Field(default_factory=list, max_length=4)


_GREETING_PATTERN = re.compile(
    r"^\s*(hi+|hello+|hey+|good\s*(morning|afternoon|evening)|how\s+are\s+you|yo+|sup|thanks?|thank\s+you)\s*[!?.]*\s*$",
    re.IGNORECASE,
)


def _heuristic_classify(
    message: str,
    *,
    has_active_project: bool,
    file_paths: list[str],
    history: list[BuilderChatMessageInput],
) -> IntentClassificationDecision:
    text = (message or "").strip()
    lower = text.lower()

    if _GREETING_PATTERN.match(text):
        return IntentClassificationDecision(
            intent="GENERAL_CHAT",
            confidence=0.98,
            reasoning="Short conversational greeting detected.",
            requires_file_modification=False,
            follow_up_suggestions=[
                "Create a Python FastAPI service",
                "Explain event loop in JavaScript",
                "Build a React SaaS dashboard",
            ],
        )

    if re.search(
        r"\b(6[\s-]*agents?|six[\s-]*agents?|multi[\s-]*agent\s+audit|security\s+(vulnerab|audit|scan)|find\s+security)\b",
        lower,
    ):
        return IntentClassificationDecision(
            intent="MULTI_AGENT_AUDIT",
            confidence=0.96,
            reasoning="Explicit multi-agent audit or security vulnerability scan requested.",
            requires_file_modification=False,
        )

    if re.search(
        r"\b(code\s+review|review\s+(my|this|the)\s+(project|code|files?)|audit\s+(my|this|the)\s+(project|code|files?))\b",
        lower,
    ):
        return IntentClassificationDecision(
            intent="CODE_REVIEW",
            confidence=0.93,
            reasoning="Code review of project files requested.",
            requires_file_modification=False,
        )

    # Explanation questions about existing/generated project vs general concepts
    asks_explain = bool(
        re.search(
            r"\b(explain|how\s+does|walk\s+me\s+through|what\s+does|describe|summarize)\b",
            lower,
        )
    )
    mentions_project_or_code = bool(
        re.search(
            r"\b(my\s+project|this\s+project|generated\s+code|the\s+code|this\s+code|architecture|authentication|auth|service|cli|endpoint|files?)\b",
            lower,
        )
    )
    if has_active_project and asks_explain and (
        mentions_project_or_code
        or any(p.lower().split("/")[-1] in lower for p in file_paths)
    ):
        return IntentClassificationDecision(
            intent="PROJECT_EXPLANATION",
            confidence=0.94,
            reasoning="User is asking for an explanation of the existing workspace without modifying files.",
            requires_file_modification=False,
        )

    # Pure conceptual / general programming questions
    if re.match(
        r"^\s*(what\s+is|what\s+are|who\s+is|when\s+was|why\s+is|how\s+is|define|explain|compare|difference\s+between)\b",
        lower,
    ) and not re.search(r"\b(my\s+project|existing\s+project|create|build|add|fix)\b", lower):
        is_prog = bool(
            re.search(
                r"\b(node\.?js|react|python|javascript|typescript|fastapi|docker|redis|mongo|sql|api|jwt|event\s+loop|async|await|promise|hook|git|algorithm|class|function|oop|rest|graphql)\b",
                lower,
            )
        )
        return IntentClassificationDecision(
            intent="PROGRAMMING_QUESTION" if is_prog else "GENERAL_QUESTION",
            confidence=0.92,
            reasoning="Conceptual explanation question that does not require project files.",
            requires_file_modification=False,
        )

    # Debugging intent
    if re.search(
        r"\b(fix\s+(this|the|my)?\s*(error|bug|issue|crash|traceback|exception)|debug|traceback|stack\s*trace|not\s+working|failing|indentationerror|syntaxerror|typeerror)\b",
        lower,
    ):
        return IntentClassificationDecision(
            intent="CODE_DEBUGGING",
            confidence=0.93,
            reasoning="User reported an error or requested debugging.",
            requires_file_modification=has_active_project,
        )

    # Project creation vs workspace modification vs standalone snippet
    if re.search(
        r"\b(create|build|scaffold|generate|make|start)\s+(a|an|me\s+a|new)?\b.*\b(project|app|application|api|service|microservice|cli|website|dashboard|bot|backend|frontend|server)\b",
        lower,
    ) or (not has_active_project and re.search(r"\b(create|build)\s+(a|an)\s+(python|react|node|express|fastapi|mern)\b", lower)):
        return IntentClassificationDecision(
            intent="PROJECT_CREATION",
            confidence=0.95,
            reasoning="User requested creating a multi-file software project.",
            requires_file_modification=True,
        )

    if has_active_project and re.search(
        r"\b(add|implement|update|modify|refactor|edit|rename|remove|delete|integrate|connect|write\s+unit\s+tests|add\s+unit\s+tests|dockerfile)\b",
        lower,
    ):
        return IntentClassificationDecision(
            intent="WORKSPACE_EDIT",
            confidence=0.92,
            reasoning="Follow-up modification instruction for the active generated project.",
            requires_file_modification=True,
        )

    if re.search(r"\b(write|generate|show|give\s+me)\s+(a|an)?\s*(function|snippet|script|regex|query|middleware|component|class|example)\b", lower):
        return IntentClassificationDecision(
            intent="CODE_GENERATION",
            confidence=0.88,
            reasoning="Standalone code generation or example snippet.",
            requires_file_modification=False,
        )

    if has_active_project and len(text.split()) <= 10 and re.search(r"\b(tests?|auth|authentication|docker|readme|validation|logging)\b", lower):
        return IntentClassificationDecision(
            intent="WORKSPACE_EDIT",
            confidence=0.82,
            reasoning="Concise feature follow-up referencing the active project.",
            requires_file_modification=True,
        )

    if "?" in text:
        return IntentClassificationDecision(
            intent="PROGRAMMING_QUESTION" if re.search(r"\b(code|python|js|react|api|database|bug|test)\b", lower) else "GENERAL_QUESTION",
            confidence=0.78,
            reasoning="Open question treated conversationally without creating project files.",
            requires_file_modification=False,
        )

    return IntentClassificationDecision(
        intent="GENERAL_CHAT",
        confidence=0.75,
        reasoning="Defaulting ambiguous conversational message to natural dialogue.",
        requires_file_modification=False,
    )


def validate_intent_decision(
    decision: IntentClassificationDecision,
    *,
    has_active_project: bool,
    file_count: int,
) -> IntentClassificationDecision:
    """Enforce tool & workspace permission rules against active session state."""
    out = decision.model_copy()

    # Read-only / conversational intents must never modify workspace files
    if out.intent in {
        "GENERAL_CHAT",
        "GENERAL_QUESTION",
        "PROGRAMMING_QUESTION",
        "PROJECT_EXPLANATION",
        "CODE_REVIEW",
        "MULTI_AGENT_AUDIT",
    }:
        out.requires_file_modification = False

    # Guard workspace-dependent intents when no project files exist yet
    if (not has_active_project or file_count == 0) and out.intent in {
        "PROJECT_EXPLANATION",
        "WORKSPACE_EDIT",
        "CODE_REVIEW",
        "MULTI_AGENT_AUDIT",
    }:
        out.needs_clarification = True
        if not out.clarification_question:
            if out.intent == "WORKSPACE_EDIT":
                out.clarification_question = (
                    "There is no generated project loaded in this session yet. "
                    "Would you like me to create a new project with those features first, or paste the existing code you want me to modify?"
                )
            else:
                out.clarification_question = (
                    "I don't see any project files in this workspace session yet. "
                    "Create or select a project first (or paste your code here) and I will inspect or audit it right away."
                )
        out.requires_file_modification = False

    return out


def classify_builder_intent(
    *,
    message: str,
    has_active_project: bool,
    current_title: str,
    current_stack: str,
    file_paths: list[str],
    history: list[BuilderChatMessageInput],
    settings: Settings,
) -> tuple[IntentClassificationDecision, str]:
    """Classify user intent semantically using LangGraph + LLM (when configured) and validate against workspace permissions."""
    # Ultra-clear single-turn greetings can avoid wasting an extra LLM round-trip while staying safe
    if _GREETING_PATTERN.match((message or "").strip()):
        decision = _heuristic_classify(
            message,
            has_active_project=has_active_project,
            file_paths=file_paths,
            history=history,
        )
        return (
            validate_intent_decision(
                decision, has_active_project=has_active_project, file_count=len(file_paths)
            ),
            "fast_greeting",
        )

    if settings.openai_configured:
        history_snippet = "\n".join(
            f"- {m.role.upper()}: {m.content[:300]}" for m in history[-6:]
        ) or "None"
        workspace_summary = (
            f"Active Project: '{current_title or 'Untitled'}' (stack: {current_stack}), {len(file_paths)} file(s): {', '.join(file_paths[:12])}"
            if has_active_project and file_paths
            else "Active Project: None (fresh conversational session, 0 files)"
        )
        sys_prompt = (
            "You are the Intent Router for ZORVEXA AI, a ChatGPT-like AI assistant & software engineering platform.\n"
            "Classify the user's LATEST message using conversation history and workspace state into EXACTLY one of:\n"
            "- GENERAL_CHAT: greetings, casual conversation, thanks.\n"
            "- GENERAL_QUESTION: non-coding general knowledge questions.\n"
            "- PROGRAMMING_QUESTION: conceptual programming/tech questions ('What is React?', 'Explain event loop in JS') — NO file edits.\n"
            "- CODE_GENERATION: asking for an inline code snippet/example/function in chat without creating a full workspace project.\n"
            "- PROJECT_CREATION: asking to create/build/scaffold a new multi-file software project.\n"
            "- WORKSPACE_EDIT: asking to modify, add a feature, refactor, or add unit tests to the active project.\n"
            "- CODE_DEBUGGING: pasting an error/traceback or asking to fix a bug in the project/snippet.\n"
            "- CODE_REVIEW: asking to review/inspect code quality or bugs in the project.\n"
            "- MULTI_AGENT_AUDIT: asking to scan for security vulnerabilities or run the 6-agent audit.\n"
            "- PROJECT_EXPLANATION: asking how the active/generated project or a feature in it works (READ-ONLY, NEVER edit files).\n\n"
            "CRITICAL RULE: Only choose PROJECT_CREATION or WORKSPACE_EDIT when the user explicitly wants files created or modified. "
            "Never confuse 'What is X?' or 'Explain how X works' with file creation/editing."
        )
        human_prompt = (
            f"{workspace_summary}\n"
            f"Recent Conversation:\n{history_snippet}\n\n"
            f"Latest User Message:\n{message}\n"
        )
        try:
            raw_res, provider_mode = invoke_llm_with_resilience(
                settings,
                [("system", sys_prompt), ("human", human_prompt)],
                temperature=0,
                timeout=15,
                structured_schema=IntentClassificationDecision,
            )
            parsed = raw_res.get("parsed") if isinstance(raw_res, dict) else None
            if parsed:
                validated = validate_intent_decision(
                    parsed,
                    has_active_project=has_active_project,
                    file_count=len(file_paths),
                )
                return validated, provider_mode
        except LLMProviderUnavailableError:
            # Propagate transient 503/429/timeout failures upward so user is never shown a fake AI response
            raise
        except Exception as exc:
            logger.warning("Structured intent classifier fell back to context rules: %s", exc)

    heuristic = _heuristic_classify(
        message,
        has_active_project=has_active_project,
        file_paths=file_paths,
        history=history,
    )
    return (
        validate_intent_decision(
            heuristic, has_active_project=has_active_project, file_count=len(file_paths)
        ),
        "heuristic_context",
    )
