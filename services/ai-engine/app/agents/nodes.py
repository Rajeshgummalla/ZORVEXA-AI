import time
from datetime import datetime, timezone
from app.agents.llm_client import invoke_specialist_llm
from app.agents.state import ReviewGraphState
from app.config.settings import get_settings
from app.schemas.review import (
    AgentMessageSchema,
    AgentRunSchema,
    FindingSchema,
    ReviewReportSchema,
    ReviewSummaryStats,
    TokenUsageSchema,
)
from app.tools.static_analyzers import (
    analyze_bugs,
    analyze_code_quality,
    analyze_performance,
    analyze_security,
    extract_code_evidence,
)

SPECIALISTS_BY_REVIEW_TYPE = {
    "full": ["bug_detection", "security", "performance", "code_quality"],
    "bug_detection": ["bug_detection"],
    "security": ["security"],
    "performance": ["performance"],
    "code_quality": ["code_quality"],
}

STATIC_ANALYZERS = {
    "bug_detection": analyze_bugs,
    "security": analyze_security,
    "performance": analyze_performance,
    "code_quality": analyze_code_quality,
}

SEVERITY_ORDER = {
    "critical": 0,
    "high": 1,
    "medium": 2,
    "low": 3,
    "informational": 4,
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def supervisor_node(state: ReviewGraphState) -> dict:
    started = time.perf_counter()
    selected = SPECIALISTS_BY_REVIEW_TYPE.get(state["review_type"], SPECIALISTS_BY_REVIEW_TYPE["full"])
    duration_ms = int((time.perf_counter() - started) * 1000)

    messages = [
        AgentMessageSchema(
            from_agent="supervisor",
            to_agent=agent_name,
            message_type="dispatch",
            content=f"Assigned {agent_name} audit for {state['repository_name']} ({state['branch']})",
            timestamp=_now(),
        ).model_dump(mode="json")
        for agent_name in selected
    ]

    run = AgentRunSchema(
        agent_name="supervisor",
        status="completed",
        current_task=f"Planned {state['review_type']} review across {len(selected)} specialist(s)",
        duration_ms=duration_ms,
        findings_count=0,
    ).model_dump(mode="json")

    return {
        "selected_agents": selected,
        "agent_runs": [run],
        "agent_messages": messages,
    }


def context_builder_node(state: ReviewGraphState) -> dict:
    file_index: dict[str, list[str]] = {}
    total_lines = 0

    for repo_file in state["files"]:
        lines = repo_file.content.splitlines()
        file_index[repo_file.path] = lines
        total_lines += len(lines)

    message = AgentMessageSchema(
        from_agent="supervisor",
        to_agent="specialists",
        message_type="dispatch",
        content=f"Built repository context: {len(file_index)} file(s), {total_lines} line(s)",
        timestamp=_now(),
    ).model_dump(mode="json")

    return {
        "file_index": file_index,
        "total_lines": total_lines,
        "agent_messages": [message],
    }


def execute_specialist_agent(agent_name: str, state: ReviewGraphState) -> dict:
    started = time.perf_counter()
    settings = get_settings()
    files = state["files"]

    try:
        static_fn = STATIC_ANALYZERS[agent_name]
        static_findings = static_fn(files)

        llm_findings, token_usage, llm_warning = invoke_specialist_llm(
            agent_name=agent_name,
            files=files,
            custom_instructions=state.get("custom_instructions", ""),
            settings=settings,
        )

        combined = [*static_findings, *llm_findings]
        duration_ms = int((time.perf_counter() - started) * 1000)

        run = AgentRunSchema(
            agent_name=agent_name,
            status="completed",
            current_task=f"Completed {agent_name.replace('_', ' ')} analysis",
            duration_ms=duration_ms,
            token_usage=token_usage,
            findings_count=len(combined),
            error=llm_warning,
        ).model_dump(mode="json")

        detail = f"Submitted {len(combined)} candidate finding(s) in {duration_ms} ms"
        if llm_warning:
            detail += f" ({llm_warning})"

        msg = AgentMessageSchema(
            from_agent=agent_name,
            to_agent="reviewer",
            message_type="finding_summary",
            content=detail,
            timestamp=_now(),
        ).model_dump(mode="json")

        return {
            "raw_findings": [item.model_dump(mode="json") for item in combined],
            "agent_runs": [run],
            "agent_messages": [msg],
        }
    except Exception as exc:
        duration_ms = int((time.perf_counter() - started) * 1000)
        run = AgentRunSchema(
            agent_name=agent_name,
            status="failed",
            current_task=f"{agent_name.replace('_', ' ')} encountered an error",
            duration_ms=duration_ms,
            findings_count=0,
            error=str(exc),
        ).model_dump(mode="json")
        msg = AgentMessageSchema(
            from_agent=agent_name,
            to_agent="reviewer",
            message_type="error",
            content=f"Specialist failed: {exc}",
            timestamp=_now(),
        ).model_dump(mode="json")
        return {
            "raw_findings": [],
            "agent_runs": [run],
            "agent_messages": [msg],
        }


def normalize_findings_node(state: ReviewGraphState) -> dict:
    file_index = state.get("file_index", {})
    verified: list[dict] = []

    for raw in state.get("raw_findings", []):
        file_path = raw.get("file_path", "")
        if file_path not in file_index:
            # Drop ungrounded findings referencing non-existent files
            continue

        lines = file_index[file_path]
        if not lines:
            continue

        start_line = int(raw.get("start_line", 1))
        end_line = int(raw.get("end_line", start_line))
        if start_line < 1 or start_line > len(lines):
            # Drop ungrounded line numbers
            continue

        clamped_end = max(start_line, min(end_line, len(lines)))
        evidence = extract_code_evidence(lines, start_line, clamped_end)
        if not evidence:
            continue

        finding = FindingSchema(
            **{
                **raw,
                "end_line": clamped_end,
                "code_evidence": evidence,
            }
        )
        verified.append(finding.model_dump(mode="json"))

    return {"verified_findings": verified}


def _title_tokens(title: str) -> set[str]:
    return {
        tok
        for tok in title.lower().replace("_", " ").replace("`", "").split()
        if len(tok) >= 4
    }


def _findings_overlap(a: dict, b: dict) -> bool:
    if a["file_path"] != b["file_path"] or a["category"] != b["category"]:
        return False
    a_start, a_end = int(a["start_line"]), int(a["end_line"])
    b_start, b_end = int(b["start_line"]), int(b["end_line"])
    lines_close = max(a_start, b_start) <= min(a_end, b_end) + 2
    if not lines_close:
        return False
    if a["title"].lower() == b["title"].lower():
        return True
    overlap = _title_tokens(a["title"]) & _title_tokens(b["title"])
    return len(overlap) >= 2


def reviewer_aggregator_node(state: ReviewGraphState) -> dict:
    started = time.perf_counter()
    settings = get_settings()

    deduped_list: list[dict] = []
    for item in state.get("verified_findings", []):
        matched_idx = next(
            (idx for idx, existing in enumerate(deduped_list) if _findings_overlap(existing, item)),
            None,
        )
        if matched_idx is None:
            deduped_list.append(item)
        elif item["confidence"] > deduped_list[matched_idx]["confidence"]:
            deduped_list[matched_idx] = item

    ordered = sorted(
        deduped_list,
        key=lambda f: (SEVERITY_ORDER.get(f["severity"], 99), -f["confidence"], f["file_path"], f["start_line"]),
    )

    counts = {sev: 0 for sev in SEVERITY_ORDER}
    for finding in ordered:
        sev = finding["severity"]
        if sev in counts:
            counts[sev] += 1

    runs = state.get("agent_runs", [])
    total_prompt = sum(r.get("token_usage", {}).get("prompt_tokens", 0) for r in runs)
    total_completion = sum(r.get("token_usage", {}).get("completion_tokens", 0) for r in runs)
    total_tokens = sum(r.get("token_usage", {}).get("total_tokens", 0) for r in runs)

    specialist_runs = [r for r in runs if r.get("agent_name") in STATIC_ANALYZERS]
    llm_fallback_runs = [r for r in specialist_runs if r.get("error")]
    any_llm_succeeded = any(
        r.get("status") == "completed" and not r.get("error") for r in specialist_runs
    ) and settings.openai_configured

    files_analyzed = len(state.get("file_index", {}))
    total_lines = state.get("total_lines", 0)
    analysis_mode = (
        "hybrid_llm_and_static"
        if (any_llm_succeeded or total_tokens > 0 or any(f.get("verification_source") == "llm_verified" for f in ordered))
        else "deterministic_static_analysis"
    )

    recommendations: list[str] = []
    if llm_fallback_runs:
        recommendations.append(
            f"{len(llm_fallback_runs)} specialist agent(s) fell back to deterministic static analysis due to LLM error/timeout."
        )
    if counts["critical"] > 0:
        recommendations.append(
            f"Address {counts['critical']} critical finding(s) immediately before merging or deploying."
        )
    if counts["high"] > 0:
        recommendations.append(
            f"Prioritize remediation of {counts['high']} high-severity bug or security issue(s)."
        )
    if counts["medium"] + counts["low"] > 0:
        recommendations.append(
            "Schedule refactoring tasks for medium/low maintainability and performance observations."
        )
    if not recommendations:
        recommendations.append("No critical or high-severity issues detected in the inspected snapshot.")

    executive_summary = (
        f"Completed {state['review_type']} multi-agent review of {state['repository_name']} "
        f"(branch `{state['branch']}`) across {files_analyzed} file(s) and {total_lines} line(s). "
        f"Verified {len(ordered)} evidence-backed finding(s): "
        f"{counts['critical']} critical, {counts['high']} high, {counts['medium']} medium, "
        f"{counts['low']} low, and {counts['informational']} informational."
    )

    repository_overview = (
        f"Repository `{state['repository_name']}` on branch `{state['branch']}` "
        f"({files_analyzed} source files inspected, mode: {analysis_mode})."
    )

    report = ReviewReportSchema(
        review_id=state["review_id"],
        repository_name=state["repository_name"],
        branch=state["branch"],
        commit_sha=state.get("commit_sha"),
        review_type=state["review_type"],
        analysis_mode=analysis_mode,
        executive_summary=executive_summary,
        repository_overview=repository_overview,
        recommendations=recommendations,
        stats=ReviewSummaryStats(
            files_analyzed=files_analyzed,
            total_lines=total_lines,
            total_findings=len(ordered),
            **counts,
        ),
        token_usage=TokenUsageSchema(
            prompt_tokens=total_prompt,
            completion_tokens=total_completion,
            total_tokens=total_tokens,
        ),
        findings=[FindingSchema(**f) for f in ordered],
    )

    duration_ms = int((time.perf_counter() - started) * 1000)
    reviewer_run = AgentRunSchema(
        agent_name="reviewer",
        status="completed",
        current_task="Deduplicated, verified evidence, and compiled final report",
        duration_ms=duration_ms,
        findings_count=len(ordered),
    ).model_dump(mode="json")

    reviewer_msg = AgentMessageSchema(
        from_agent="reviewer",
        to_agent="supervisor",
        message_type="report",
        content=f"Final report generated with {len(ordered)} verified finding(s)",
        timestamp=_now(),
    ).model_dump(mode="json")

    return {
        "report": report.model_dump(mode="json"),
        "agent_runs": [reviewer_run],
        "agent_messages": [reviewer_msg],
    }
