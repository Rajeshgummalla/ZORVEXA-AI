import asyncio
import logging
from threading import Lock
from app.graphs.review_graph import review_workflow
from app.schemas.review import (
    AgentRunSchema,
    ReviewExecuteRequest,
    ReviewReportSchema,
    ReviewStatusResponse,
)

logger = logging.getLogger("devcrew.ai.reviews")

_STORE_LOCK = Lock()
_REVIEW_STORE: dict[str, dict] = {}
_CANCEL_FLAGS: set[str] = set()


def _initial_state(payload: ReviewExecuteRequest) -> dict:
    return {
        "review_id": payload.review_id,
        "repository_name": payload.repository_name,
        "branch": payload.branch,
        "commit_sha": payload.commit_sha,
        "review_type": payload.review_type,
        "custom_instructions": payload.custom_instructions,
        "files": payload.files,
        "selected_agents": [],
        "file_index": {},
        "total_lines": 0,
        "cancelled": False,
        "raw_findings": [],
        "agent_runs": [],
        "agent_messages": [],
        "verified_findings": [],
        "report": None,
    }


def run_review_sync(payload: ReviewExecuteRequest) -> ReviewStatusResponse:
    if payload.review_id in _CANCEL_FLAGS:
        resp = ReviewStatusResponse(
            review_id=payload.review_id,
            status="cancelled",
            progress=100,
            current_stage="cancelled",
        )
        with _STORE_LOCK:
            _REVIEW_STORE[payload.review_id] = resp.model_dump(mode="json")
        return resp

    with _STORE_LOCK:
        _REVIEW_STORE[payload.review_id] = ReviewStatusResponse(
            review_id=payload.review_id,
            status="running",
            progress=20,
            current_stage="executing_langgraph_workflow",
            agent_runs=[
                AgentRunSchema(
                    agent_name="supervisor",
                    status="running",
                    current_task="Coordinating specialist review workflow",
                )
            ],
        ).model_dump(mode="json")

    try:
        final_state = review_workflow.invoke(
            _initial_state(payload),
            config={"configurable": {"thread_id": payload.review_id}},
        )

        if payload.review_id in _CANCEL_FLAGS:
            resp = ReviewStatusResponse(
                review_id=payload.review_id,
                status="cancelled",
                progress=100,
                current_stage="cancelled",
                agent_runs=final_state.get("agent_runs", []),
                agent_messages=final_state.get("agent_messages", []),
            )
        else:
            report_dict = final_state.get("report")
            resp = ReviewStatusResponse(
                review_id=payload.review_id,
                status="completed",
                progress=100,
                current_stage="completed",
                agent_runs=final_state.get("agent_runs", []),
                agent_messages=final_state.get("agent_messages", []),
                report=ReviewReportSchema(**report_dict) if report_dict else None,
            )

        with _STORE_LOCK:
            _REVIEW_STORE[payload.review_id] = resp.model_dump(mode="json")
        return resp
    except Exception as exc:
        logger.exception("Review workflow failed for %s", payload.review_id)
        resp = ReviewStatusResponse(
            review_id=payload.review_id,
            status="failed",
            progress=100,
            current_stage="failed",
            error=str(exc),
        )
        with _STORE_LOCK:
            _REVIEW_STORE[payload.review_id] = resp.model_dump(mode="json")
        return resp


async def start_review_background(payload: ReviewExecuteRequest) -> ReviewStatusResponse:
    with _STORE_LOCK:
        _CANCEL_FLAGS.discard(payload.review_id)
        queued = ReviewStatusResponse(
            review_id=payload.review_id,
            status="queued",
            progress=5,
            current_stage="queued",
        )
        _REVIEW_STORE[payload.review_id] = queued.model_dump(mode="json")

    asyncio.create_task(asyncio.to_thread(run_review_sync, payload))
    return queued


def get_review_status(review_id: str) -> ReviewStatusResponse | None:
    with _STORE_LOCK:
        record = _REVIEW_STORE.get(review_id)
    if not record:
        return None
    return ReviewStatusResponse(**record)


def cancel_review(review_id: str) -> ReviewStatusResponse | None:
    with _STORE_LOCK:
        _CANCEL_FLAGS.add(review_id)
        record = _REVIEW_STORE.get(review_id)
        if not record:
            return None
        record["status"] = "cancelled"
        record["current_stage"] = "cancelled"
        record["progress"] = 100
        return ReviewStatusResponse(**record)
