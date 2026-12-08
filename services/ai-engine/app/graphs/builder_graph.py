import json
import logging
from typing import Any, AsyncIterator, TypedDict
from langgraph.graph import END, START, StateGraph
from app.agents.intent_classifier import (
    IntentClassificationDecision,
    classify_builder_intent,
)
from app.agents.project_builder import (
    _extract_tokens,
    generate_project_codebase,
    iterate_project_codebase,
)
from app.config.llm_factory import (
    LLMProviderUnavailableError,
    invoke_llm_with_resilience,
    stream_llm_with_resilience,
)
from app.config.settings import Settings
from app.graphs.review_graph import review_workflow
from app.prompts.templates import UNTRUSTED_DATA_NOTICE, wrap_untrusted_context
from app.schemas.builder import (
    BuilderAction,
    BuilderChatMessageInput,
    BuilderConverseRequest,
    BuilderConverseResult,
    BuilderIntent,
    GeneratedFileSchema,
    ProjectBuildRequest,
    ProjectIterateRequest,
    ProjectValidationReportSchema,
)
from app.schemas.review import RepoFileInput, ReviewType, TokenUsageSchema
from app.tools.project_verifier import validate_generated_project
from app.tools.static_analyzers import analyze_bugs

logger = logging.getLogger("zorvexa.ai.builder_graph")


class BuilderGraphState(TypedDict):
    build_id: str
    message: str
    project_name: str
    stack: str
    has_active_project: bool
    current_title: str
    current_stack: str
    current_files: list[GeneratedFileSchema]
    chat_history: list[BuilderChatMessageInput]
    decision: IntentClassificationDecision | None
    classifier_mode: str
    route_key: str
    result: BuilderConverseResult | None


def _build_conversation_messages(
    *,
    system_prompt: str,
    history: list[BuilderChatMessageInput],
    user_message: str,
    workspace_context: str = "",
) -> list[tuple[str, str]]:
    msgs: list[tuple[str, str]] = [("system", system_prompt)]
    for item in history[-10:]:
        role = "assistant" if item.role == "assistant" else "human"
        msgs.append((role, item.content[:4000]))
    body = user_message if not workspace_context else f"{workspace_context}\n\nUser Request:\n{user_message}"
    msgs.append(("human", body))
    return msgs


def _format_readonly_workspace_context(
    title: str,
    stack: str,
    files: list[GeneratedFileSchema],
    *,
    char_budget: int = 18000,
) -> str:
    if not files:
        return ""
    parts = [f"Active Project: {title or 'Workspace'} (stack: {stack}, files: {len(files)})"]
    used = 0
    for f in files[:16]:
        snippet = (f.content or "")[:3500]
        chunk = f"--- FILE: {f.path} ({f.language}) ---\n{snippet}"
        if used + len(chunk) > char_budget and len(parts) > 1:
            break
        parts.append(chunk)
        used += len(chunk)
    return wrap_untrusted_context("WORKSPACE_FILES", "\n\n".join(parts))


def _offline_conversational_reply(
    intent: BuilderIntent,
    message: str,
    *,
    current_title: str,
    current_stack: str,
    current_files: list[GeneratedFileSchema],
) -> tuple[str, list[str]]:
    lower = (message or "").strip().lower()
    if intent == "GENERAL_CHAT":
        if any(w in lower for w in ("thank", "thanks")):
            return "You're welcome! Let me know if you want to build something, explain code, or run an audit.", []
        return (
            "Hey! How can I help you today? Are you working on a project or do you need help with something?",
            [
                "Create a Python task management project",
                "What is Node.js?",
                "Explain event loop in JavaScript",
            ],
        )

    if intent == "PROJECT_EXPLANATION":
        file_list = "\n".join(
            f"- `{f.path}` ({f.language}): {f.summary or str(len((f.content or '').splitlines())) + ' lines'}"
            for f in current_files[:12]
        )
        return (
            f"### Project Overview: {current_title or 'Active Workspace'} (`{current_stack}`)\n\n"
            f"This workspace contains **{len(current_files)}** file(s):\n{file_list}\n\n"
            "Ask about a specific module or feature if you want a deeper walkthrough—no files were modified.",
            ["Run audit with 6 agents", "Add unit tests", "Explain main entrypoint"],
        )

    if "node" in lower:
        return (
            "**Node.js** is an open-source, cross-platform JavaScript runtime built on Chrome's V8 engine. "
            "It uses an event-driven, non-blocking I/O model, making it fast and well suited for REST APIs, real-time services, and CLI tools.\n\n"
            "```javascript\nimport http from 'node:http';\n\nhttp.createServer((_req, res) => {\n  res.writeHead(200, { 'Content-Type': 'application/json' });\n  res.end(JSON.stringify({ status: 'ok' }));\n}).listen(3000);\n```",
            ["Explain event loop in JavaScript", "Create a Node.js REST API"],
        )

    if "react" in lower:
        return (
            "**React** is a declarative JavaScript library for building component-based user interfaces. "
            "Components manage local/shared state and re-render efficiently via React's reconciliation engine.\n\n"
            "```jsx\nimport { useState } from 'react';\n\nexport function Counter() {\n  const [count, setCount] = useState(0);\n  return <button onClick={() => setCount((c) => c + 1)}>Count: {count}</button>;\n}\n```",
            ["Create a React + Vite app", "Explain React hooks"],
        )

    return (
        f"I understood your **{intent.replace('_', ' ').lower()}** request (`{message[:140]}`). "
        "Note: No LLM API key is configured in this offline environment; configure `OPENAI_API_KEY` or `LLM_API_KEY` for full free-form generative answers.",
        ["Create a Python FastAPI service", "Create a Node.js REST API"],
    )


def _suggest_followups(intent: BuilderIntent, has_files: bool, stack: str) -> list[str]:
    if intent in {"PROJECT_CREATION", "WORKSPACE_EDIT"} and has_files:
        return [
            "Explain how this project works",
            "Run audit with 6 agents",
            "Add comprehensive unit tests",
        ]
    if intent in {"MULTI_AGENT_AUDIT", "CODE_REVIEW"}:
        return [
            "Fix the top issue found",
            "Explain the security findings",
            "Verify & run project checks",
        ]
    if intent == "PROJECT_EXPLANATION" and has_files:
        return [
            "Add authentication" if "fastapi" in stack.lower() or "node" in stack.lower() else "Add unit tests",
            "Run audit with 6 agents",
        ]
    return [
        "Create a Python task management project",
        "Explain event loop in JavaScript",
    ]


def _run_six_agent_audit(state: BuilderGraphState) -> tuple[list[dict], dict[str, Any], list[dict], TokenUsageSchema]:
    repo_files = [RepoFileInput(path=f.path, content=f.content or "") for f in state["current_files"][:40]]
    lower = state["message"].lower()
    review_type: ReviewType = "security" if any(k in lower for k in ("security", "vulnerab", "auth", "xss", "sql")) else "full"

    final_state = review_workflow.invoke(
        {
            "review_id": f"builder-{state['build_id']}",
            "repository_name": state["current_title"] or "builder-workspace",
            "branch": "main",
            "commit_sha": None,
            "review_type": review_type,
            "custom_instructions": state["message"][:500],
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
        config={"configurable": {"thread_id": f"builder-{state['build_id']}"}},
    )
    findings = final_state.get("verified_findings", []) or []
    report = final_state.get("report") or {}
    runs = final_state.get("agent_runs", []) or []
    activities = [
        {
            "agent": r.get("agent_name", "agent"),
            "status": r.get("status", "completed"),
            "detail": r.get("current_task", ""),
            "findingsCount": r.get("findings_count", 0),
            "error": r.get("error"),
        }
        for r in runs
    ]
    tu = report.get("token_usage") or {}
    tokens = TokenUsageSchema(
        prompt_tokens=int(tu.get("prompt_tokens", 0) or 0),
        completion_tokens=int(tu.get("completion_tokens", 0) or 0),
        total_tokens=int(tu.get("total_tokens", 0) or 0),
    )
    return findings, report, activities, tokens


def _conversational_prompt_for(intent: BuilderIntent, stack: str) -> str:
    base = (
        "You are ZORVEXA AI, an intelligent ChatGPT-like software engineering assistant.\n"
        "Respond naturally, concisely, and accurately using clean Markdown and language-tagged code blocks.\n"
        f"{UNTRUSTED_DATA_NOTICE}\n"
        "Strict honesty rules:\n"
        "- NEVER pretend you created or edited workspace files when you didn't.\n"
        "- NEVER fabricate command, execution, or test output.\n"
        "- Keep answers directly focused on what the user asked."
    )
    if intent == "GENERAL_CHAT":
        return (
            f"{base}\nThe user sent a casual greeting or conversational message. "
            "Respond warmly and naturally like ChatGPT, and ask how you can help."
        )
    if intent == "PROJECT_EXPLANATION":
        return (
            f"{base}\nThe user wants an explanation of their active project (stack: {stack}). "
            "Read the provided workspace files carefully and explain clearly without inventing missing files."
        )
    if intent == "CODE_DEBUGGING":
        return (
            f"{base}\nHelp diagnose the bug/error step by step, cite real lines if provided, and give an accurate fix."
        )
    return base


def _prepare_conversational_input(
    decision: IntentClassificationDecision,
    state: BuilderGraphState,
) -> tuple[str, list[tuple[str, str]], BuilderAction, list[str]]:
    intent = decision.intent
    if decision.needs_clarification:
        return "clarification", [], "clarification_needed", []

    ctx = ""
    if intent == "PROJECT_EXPLANATION" and state["current_files"]:
        ctx = _format_readonly_workspace_context(
            state["current_title"], state["current_stack"], state["current_files"]
        )
    elif state["has_active_project"] and state["current_files"] and intent in {"CODE_GENERATION", "CODE_DEBUGGING"}:
        ctx = _format_readonly_workspace_context(
            state["current_title"], state["current_stack"], state["current_files"], char_budget=9000
        )

    sys_prompt = _conversational_prompt_for(intent, state["current_stack"])
    msgs = _build_conversation_messages(
        system_prompt=sys_prompt,
        history=state["chat_history"],
        user_message=state["message"],
        workspace_context=ctx,
    )
    action: BuilderAction = "project_explanation" if intent == "PROJECT_EXPLANATION" else "chat_reply"
    steps = (
        [f"Classified intent: {intent}", f"Inspected {len(state['current_files'])} workspace file(s) read-only"]
        if intent == "PROJECT_EXPLANATION"
        else [f"Classified intent: {intent}"]
    )
    return "ready", msgs, action, steps


def _build_builder_langgraph(settings: Settings):
    def classify_intent_node(state: BuilderGraphState) -> dict:
        decision, clf_mode = classify_builder_intent(
            message=state["message"],
            has_active_project=state["has_active_project"],
            current_title=state["current_title"],
            current_stack=state["current_stack"],
            file_paths=[f.path for f in state["current_files"]],
            history=state["chat_history"],
            settings=settings,
        )
        intent = decision.intent
        if decision.needs_clarification:
            route = "conversational"
        elif intent == "PROJECT_CREATION":
            route = "create_project"
        elif intent == "WORKSPACE_EDIT":
            route = "edit_workspace"
        elif intent == "PROJECT_EXPLANATION":
            route = "explain_project"
        elif intent == "CODE_DEBUGGING":
            route = "debug_workspace"
        elif intent in {"MULTI_AGENT_AUDIT", "CODE_REVIEW"}:
            route = "audit_workspace"
        else:
            route = "conversational"

        return {
            "decision": decision,
            "classifier_mode": clf_mode,
            "route_key": route,
        }

    def route_after_intent(state: BuilderGraphState) -> str:
        return state["route_key"]

    def conversational_node(state: BuilderGraphState) -> dict:
        decision = state["decision"]
        mode_flag, msgs, action, steps = _prepare_conversational_input(decision, state)

        if mode_flag == "clarification":
            return {
                "result": BuilderConverseResult(
                    build_id=state["build_id"],
                    intent=decision.intent,
                    action="clarification_needed",
                    intent_reason=decision.reasoning,
                    title=state["current_title"],
                    stack=state["current_stack"] or state["stack"],
                    assistant_reply=decision.clarification_question,
                    steps=[f"Classified intent: {decision.intent}", "Requested workspace clarification"],
                    suggestions=[
                        "Create a Python task management project",
                        "Create a Node.js REST API",
                    ],
                    files=state["current_files"],
                    files_modified=False,
                    generation_mode="conversational",
                    provider_mode=state["classifier_mode"],
                )
            }

        tokens = TokenUsageSchema()
        provider_mode = "deterministic_chat"
        if settings.openai_configured:
            ai_msg, provider_mode = invoke_llm_with_resilience(
                settings, msgs, temperature=0.35, timeout=30
            )
            reply = str(getattr(ai_msg, "content", "") or "").strip()
            tokens = _extract_tokens(ai_msg)
        else:
            reply, _ = _offline_conversational_reply(
                decision.intent,
                state["message"],
                current_title=state["current_title"],
                current_stack=state["current_stack"],
                current_files=state["current_files"],
            )

        return {
            "result": BuilderConverseResult(
                build_id=state["build_id"],
                intent=decision.intent,
                action=action,
                intent_reason=decision.reasoning,
                title=state["current_title"],
                stack=state["current_stack"] or state["stack"],
                assistant_reply=reply,
                steps=steps,
                suggestions=decision.follow_up_suggestions
                or _suggest_followups(decision.intent, bool(state["current_files"]), state["current_stack"]),
                files=state["current_files"],
                files_modified=False,
                generation_mode="conversational",
                provider_mode=provider_mode,
                token_usage=tokens,
            )
        }

    def create_project_node(state: BuilderGraphState) -> dict:
        decision = state["decision"]
        build_res = generate_project_codebase(
            ProjectBuildRequest(
                build_id=state["build_id"],
                prompt=state["message"],
                project_name=state["project_name"],
                stack=state["stack"] if state["stack"] in {"auto", "mern", "fastapi", "react", "node_api", "python_cli"} else "auto",
            ),
            settings,
        )
        return {
            "result": BuilderConverseResult(
                build_id=state["build_id"],
                intent="PROJECT_CREATION",
                action="project_created",
                intent_reason=decision.reasoning,
                title=build_res.title,
                stack=build_res.stack,
                architecture_summary=build_res.architecture_summary,
                assistant_reply=build_res.assistant_reply,
                steps=[f"Classified intent: PROJECT_CREATION", *build_res.steps],
                changed_files=build_res.changed_files,
                setup_commands=build_res.setup_commands,
                suggestions=_suggest_followups("PROJECT_CREATION", True, build_res.stack),
                files=build_res.files,
                files_modified=True,
                generation_mode=build_res.generation_mode,
                provider_mode=build_res.generation_mode,
                token_usage=build_res.token_usage,
                warnings=build_res.warnings,
                validation=build_res.validation,
            )
        }

    def edit_workspace_node(state: BuilderGraphState) -> dict:
        decision = state["decision"]
        edit_res = iterate_project_codebase(
            ProjectIterateRequest(
                build_id=state["build_id"],
                instruction=state["message"],
                current_title=state["current_title"] or "ZORVEXA Project",
                current_stack=state["current_stack"] or state["stack"],
                current_files=state["current_files"],
                chat_history=state["chat_history"],
            ),
            settings,
        )
        return {
            "result": BuilderConverseResult(
                build_id=state["build_id"],
                intent="WORKSPACE_EDIT",
                action="workspace_edited",
                intent_reason=decision.reasoning,
                title=edit_res.title,
                stack=edit_res.stack,
                architecture_summary=edit_res.architecture_summary,
                assistant_reply=edit_res.assistant_reply,
                steps=[f"Classified intent: WORKSPACE_EDIT", *edit_res.steps],
                changed_files=edit_res.changed_files,
                setup_commands=edit_res.setup_commands,
                suggestions=_suggest_followups("WORKSPACE_EDIT", True, edit_res.stack),
                files=edit_res.files,
                files_modified=len(edit_res.changed_files) > 0,
                generation_mode=edit_res.generation_mode,
                provider_mode=edit_res.generation_mode,
                token_usage=edit_res.token_usage,
                warnings=edit_res.warnings,
                validation=edit_res.validation,
            )
        }

    def debug_node(state: BuilderGraphState) -> dict:
        decision = state["decision"]
        if state["has_active_project"] and state["current_files"] and decision.requires_file_modification:
            # Diagnose and apply fix cleanly via iterate_project_codebase
            validation = validate_generated_project(state["current_files"], stack=state["current_stack"])
            diag_lines = [
                f"- {i.file_path}{f':{i.line}' if i.line else ''} ({i.code}): {i.message}"
                for i in validation.issues[:8]
            ]
            augmented_instruction = state["message"]
            if diag_lines:
                augmented_instruction += "\n\nDetected static/syntax diagnostics:\n" + "\n".join(diag_lines)

            edit_res = iterate_project_codebase(
                ProjectIterateRequest(
                    build_id=state["build_id"],
                    instruction=augmented_instruction,
                    current_title=state["current_title"] or "ZORVEXA Project",
                    current_stack=state["current_stack"] or state["stack"],
                    current_files=state["current_files"],
                    chat_history=state["chat_history"],
                ),
                settings,
            )
            return {
                "result": BuilderConverseResult(
                    build_id=state["build_id"],
                    intent="CODE_DEBUGGING",
                    action="workspace_edited" if edit_res.changed_files else "debug_analysis",
                    intent_reason=decision.reasoning,
                    title=edit_res.title,
                    stack=edit_res.stack,
                    architecture_summary=edit_res.architecture_summary,
                    assistant_reply=edit_res.assistant_reply,
                    steps=[f"Classified intent: CODE_DEBUGGING", *edit_res.steps],
                    changed_files=edit_res.changed_files,
                    setup_commands=edit_res.setup_commands,
                    suggestions=_suggest_followups("CODE_DEBUGGING", True, edit_res.stack),
                    files=edit_res.files,
                    files_modified=len(edit_res.changed_files) > 0,
                    generation_mode=edit_res.generation_mode,
                    provider_mode=edit_res.generation_mode,
                    token_usage=edit_res.token_usage,
                    warnings=edit_res.warnings,
                    validation=edit_res.validation,
                )
            }

        # Conversational debugging (snippet or diagnostic without active project)
        static_notes = ""
        if state["current_files"]:
            bugs = analyze_bugs([RepoFileInput(path=f.path, content=f.content or "") for f in state["current_files"][:25]])
            if bugs:
                static_notes = "\nDetected Bugs:\n" + "\n".join(
                    f"- {b.file_path}:{b.start_line}: {b.title} ({b.description})" for b in bugs[:8]
                )

        if settings.openai_configured:
            ctx = _format_readonly_workspace_context(
                state["current_title"], state["current_stack"], state["current_files"], char_budget=10000
            )
            msgs = _build_conversation_messages(
                system_prompt=_conversational_prompt_for("CODE_DEBUGGING", state["current_stack"]),
                history=state["chat_history"],
                user_message=f"{state['message']}{static_notes}",
                workspace_context=ctx,
            )
            ai_msg, provider_mode = invoke_llm_with_resilience(settings, msgs, temperature=0.2, timeout=30)
            reply = str(getattr(ai_msg, "content", "") or "").strip()
            tokens = _extract_tokens(ai_msg)
        else:
            reply = (
                f"### Debugging Analysis\n\n{static_notes or 'No static syntax/bug errors detected in current files.'}\n\n"
                "Share the exact traceback or configure an LLM key for automated patch generation."
            )
            provider_mode = "deterministic_debugger"
            tokens = TokenUsageSchema()

        return {
            "result": BuilderConverseResult(
                build_id=state["build_id"],
                intent="CODE_DEBUGGING",
                action="debug_analysis",
                intent_reason=decision.reasoning,
                title=state["current_title"],
                stack=state["current_stack"] or state["stack"],
                assistant_reply=reply,
                steps=["Classified intent: CODE_DEBUGGING", "Analyzed error diagnostics"],
                suggestions=["Verify & run tests", "Run audit with 6 agents"],
                files=state["current_files"],
                files_modified=False,
                generation_mode="conversational",
                provider_mode=provider_mode,
                token_usage=tokens,
            )
        }

    def six_agent_audit_node(state: BuilderGraphState) -> dict:
        decision = state["decision"]
        findings, report, activities, tokens = _run_six_agent_audit(state)
        summary_stats = report.get("stats") or {}

        if findings:
            findings_md = "\n".join(
                f"{idx}. **[{f['severity'].upper()}] {f['title']}** — `{f['file_path']}:{f['start_line']}` *(via `{f['agent_name']}`)*\n"
                f"   - {f.get('explanation') or f.get('description')}\n"
                f"   - **Fix:** {f.get('suggested_fix')}"
                for idx, f in enumerate(findings[:8], start=1)
            )
        else:
            findings_md = "No verified security, bug, performance, or code-quality issues were found."

        reply = (
            f"### ZORVEXA 6-Agent Audit Results (`{report.get('analysis_mode', 'deterministic_static_analysis')}`)\n\n"
            f"{report.get('executive_summary', '')}\n\n"
            f"{findings_md}"
        )
        return {
            "result": BuilderConverseResult(
                build_id=state["build_id"],
                intent=decision.intent,
                action="six_agent_audit",
                intent_reason=decision.reasoning,
                title=state["current_title"],
                stack=state["current_stack"] or state["stack"],
                assistant_reply=reply,
                steps=[
                    f"Classified intent: {decision.intent}",
                    f"Executed 6-agent LangGraph audit across {len(state['current_files'])} file(s)",
                    f"Compiled {len(findings)} verified finding(s)",
                ],
                suggestions=_suggest_followups(decision.intent, True, state["current_stack"]),
                files=state["current_files"],
                files_modified=False,
                generation_mode="conversational",
                provider_mode=report.get("analysis_mode", "deterministic_static_analysis"),
                token_usage=tokens,
                agent_activities=activities,
                audit_findings=findings[:20],
                audit_summary=summary_stats,
            )
        }

    graph = StateGraph(BuilderGraphState)
    graph.add_node("classify_intent", classify_intent_node)
    graph.add_node("conversational", conversational_node)
    graph.add_node("explain_project", conversational_node)
    graph.add_node("create_project", create_project_node)
    graph.add_node("edit_workspace", edit_workspace_node)
    graph.add_node("debug_workspace", debug_node)
    graph.add_node("audit_workspace", six_agent_audit_node)

    graph.add_edge(START, "classify_intent")
    graph.add_conditional_edges(
        "classify_intent",
        route_after_intent,
        [
            "conversational",
            "explain_project",
            "create_project",
            "edit_workspace",
            "debug_workspace",
            "audit_workspace",
        ],
    )
    for node_name in [
        "conversational",
        "explain_project",
        "create_project",
        "edit_workspace",
        "debug_workspace",
        "audit_workspace",
    ]:
        graph.add_edge(node_name, END)

    return graph.compile()


def execute_builder_conversation(
    req: BuilderConverseRequest,
    settings: Settings,
) -> BuilderConverseResult:
    """Run ZORVEXA's LangGraph conversational coding agent workflow."""
    workflow = _build_builder_langgraph(settings)
    final_state = workflow.invoke(
        {
            "build_id": req.build_id,
            "message": req.message,
            "project_name": req.project_name,
            "stack": req.stack,
            "has_active_project": req.has_active_project and len(req.current_files) > 0,
            "current_title": req.current_title,
            "current_stack": req.current_stack,
            "current_files": req.current_files,
            "chat_history": req.chat_history,
            "decision": None,
            "classifier_mode": "unknown",
            "route_key": "conversational",
            "result": None,
        }
    )
    return final_state["result"]


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


async def stream_builder_conversation(
    req: BuilderConverseRequest,
    settings: Settings,
) -> AsyncIterator[str]:
    """Stream intent classification, ChatGPT-like token deltas, and workspace updates via SSE."""
    yield _sse("status", {"stage": "classifying", "detail": "Understanding your request..."})

    try:
        has_active = req.has_active_project and len(req.current_files) > 0
        decision, clf_mode = classify_builder_intent(
            message=req.message,
            has_active_project=has_active,
            current_title=req.current_title,
            current_stack=req.current_stack,
            file_paths=[f.path for f in req.current_files],
            history=req.chat_history,
            settings=settings,
        )
        yield _sse(
            "intent",
            {
                "intent": decision.intent,
                "reason": decision.reasoning,
                "requires_file_modification": decision.requires_file_modification,
            },
        )

        # For conversational / explanation turns, stream real LLM deltas directly!
        if (
            not decision.needs_clarification
            and decision.intent
            in {
                "GENERAL_CHAT",
                "GENERAL_QUESTION",
                "PROGRAMMING_QUESTION",
                "CODE_GENERATION",
                "PROJECT_EXPLANATION",
            }
        ):
            state: BuilderGraphState = {
                "build_id": req.build_id,
                "message": req.message,
                "project_name": req.project_name,
                "stack": req.stack,
                "has_active_project": has_active,
                "current_title": req.current_title,
                "current_stack": req.current_stack,
                "current_files": req.current_files,
                "chat_history": req.chat_history,
                "decision": decision,
                "classifier_mode": clf_mode,
                "route_key": "conversational",
                "result": None,
            }
            _flag, msgs, action, steps = _prepare_conversational_input(decision, state)
            yield _sse("status", {"stage": "thinking", "detail": "Streaming response..."})

            chunks: list[str] = []
            tokens = TokenUsageSchema()
            provider_mode = "deterministic_chat"

            if settings.openai_configured:
                async for chunk, used in stream_llm_with_resilience(
                    settings, msgs, temperature=0.35, timeout=30
                ):
                    provider_mode = used
                    text = getattr(chunk, "content", "") or ""
                    if isinstance(text, list):
                        text = "".join(
                            str(p.get("text", "")) if isinstance(p, dict) else str(p) for p in text
                        )
                    if text:
                        chunks.append(text)
                        yield _sse("delta", {"text": text})
                    usage_meta = getattr(chunk, "usage_metadata", None) or {}
                    if usage_meta:
                        tokens = TokenUsageSchema(
                            prompt_tokens=tokens.prompt_tokens + int(usage_meta.get("input_tokens", 0) or 0),
                            completion_tokens=tokens.completion_tokens + int(usage_meta.get("output_tokens", 0) or 0),
                            total_tokens=tokens.total_tokens + int(usage_meta.get("total_tokens", 0) or 0),
                        )
            else:
                offline_text, _ = _offline_conversational_reply(
                    decision.intent,
                    req.message,
                    current_title=req.current_title,
                    current_stack=req.current_stack,
                    current_files=req.current_files,
                )
                chunks.append(offline_text)
                yield _sse("delta", {"text": offline_text})

            full_reply = "".join(chunks).strip()
            done_result = BuilderConverseResult(
                build_id=req.build_id,
                intent=decision.intent,
                action=action,
                intent_reason=decision.reasoning,
                title=req.current_title,
                stack=req.current_stack or req.stack,
                assistant_reply=full_reply,
                steps=steps,
                suggestions=decision.follow_up_suggestions
                or _suggest_followups(decision.intent, has_active, req.current_stack),
                files=req.current_files,
                files_modified=False,
                generation_mode="conversational",
                provider_mode=provider_mode,
                token_usage=tokens,
            )
            yield _sse("done", done_result.model_dump())
            return

        # Workspace / Audit / Debug / Clarification turns execute via LangGraph nodes
        stage_label = {
            "PROJECT_CREATION": ("planning", "Planning architecture and generating verified project files..."),
            "WORKSPACE_EDIT": ("editing", "Inspecting workspace files and applying requested changes..."),
            "CODE_DEBUGGING": ("debugging", "Running diagnostics and analyzing error root cause..."),
            "MULTI_AGENT_AUDIT": ("auditing", "Running 6-agent LangGraph security and code review..."),
            "CODE_REVIEW": ("auditing", "Running multi-agent code review..."),
        }.get(decision.intent, ("thinking", "Processing request..."))
        yield _sse("status", {"stage": stage_label[0], "detail": stage_label[1]})

        result = execute_builder_conversation(req, settings)
        yield _sse("delta", {"text": result.assistant_reply})
        yield _sse("done", result.model_dump())
    except LLMProviderUnavailableError as exc:
        yield _sse(
            "error",
            {
                "status_code": exc.status_code,
                "code": "LLM_PROVIDER_UNAVAILABLE",
                "message": str(exc),
            },
        )
    except Exception as exc:
        logger.exception("Builder stream orchestration failed")
        yield _sse(
            "error",
            {
                "status_code": 500,
                "code": "BUILDER_STREAM_ERROR",
                "message": str(exc),
            },
        )
