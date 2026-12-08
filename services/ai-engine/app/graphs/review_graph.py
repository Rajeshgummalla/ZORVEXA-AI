from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Send
from app.agents.nodes import (
    context_builder_node,
    execute_specialist_agent,
    normalize_findings_node,
    reviewer_aggregator_node,
    supervisor_node,
)
from app.agents.state import ReviewGraphState


def _bug_node(state: ReviewGraphState) -> dict:
    return execute_specialist_agent("bug_detection", state)


def _security_node(state: ReviewGraphState) -> dict:
    return execute_specialist_agent("security", state)


def _performance_node(state: ReviewGraphState) -> dict:
    return execute_specialist_agent("performance", state)


def _quality_node(state: ReviewGraphState) -> dict:
    return execute_specialist_agent("code_quality", state)


def fan_out_specialists(state: ReviewGraphState) -> list[Send]:
    return [Send(agent_name, state) for agent_name in state.get("selected_agents", [])]


def build_review_graph():
    builder = StateGraph(ReviewGraphState)

    builder.add_node("supervisor", supervisor_node)
    builder.add_node("context_builder", context_builder_node)
    builder.add_node("bug_detection", _bug_node)
    builder.add_node("security", _security_node)
    builder.add_node("performance", _performance_node)
    builder.add_node("code_quality", _quality_node)
    builder.add_node("normalize_findings", normalize_findings_node)
    builder.add_node("reviewer_aggregator", reviewer_aggregator_node)

    builder.add_edge(START, "supervisor")
    builder.add_edge("supervisor", "context_builder")
    builder.add_conditional_edges(
        "context_builder",
        fan_out_specialists,
        ["bug_detection", "security", "performance", "code_quality"],
    )

    for specialist in ["bug_detection", "security", "performance", "code_quality"]:
        builder.add_edge(specialist, "normalize_findings")

    builder.add_edge("normalize_findings", "reviewer_aggregator")
    builder.add_edge("reviewer_aggregator", END)

    return builder.compile(checkpointer=MemorySaver())


review_workflow = build_review_graph()
