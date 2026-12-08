import base64
from fastapi.testclient import TestClient

from app.agents.assistant_orchestrator import classify_user_intent, score_and_select_files
from app.config.settings import get_settings
from app.main import app
from app.schemas.assistant import AssistantContextFile

client = TestClient(app)


def _auth_headers() -> dict[str, str]:
    settings = get_settings()
    secret = settings.internal_service_secret or "test-secret"
    return {"X-Internal-Service-Token": secret}


def test_intent_router_distinguishes_general_chat_vs_security_audit():
    intent, use_multi, rec_type, agents, req_confirm, _ = classify_user_intent(
        "What is the difference between JWT and opaque session tokens?",
        has_files=True,
        has_repo=True,
    )
    assert intent == "general_explanation"
    assert use_multi is False
    assert agents == []
    assert req_confirm is False

    intent2, use_multi2, rec_type2, agents2, req_confirm2, _ = classify_user_intent(
        "Analyze my authentication code and identify security vulnerabilities.",
        has_files=True,
        has_repo=True,
    )
    assert intent2 == "security_analysis"
    assert use_multi2 is True
    assert rec_type2 == "security"
    assert "security" in agents2
    assert "reviewer" in agents2
    assert req_confirm2 is False

    _, _, _, _, req_confirm3, msg3 = classify_user_intent(
        "Please overwrite repo auth.js and force push the fix",
        has_files=True,
        has_repo=True,
    )
    assert req_confirm3 is True
    assert "confirm" in msg3.lower()


def test_context_retriever_prioritizes_matching_and_attached_files():
    files = [
        AssistantContextFile(path="src/utils/date.js", content="export const now = () => Date.now();", language="javascript"),
        AssistantContextFile(path="src/auth/jwtMiddleware.js", content="const token = req.headers.authorization;", language="javascript"),
        AssistantContextFile(path="notes.md", content="# Notes", language="markdown", source="attachment"),
    ]
    selected, context_text = score_and_select_files("check jwt authentication middleware", files)
    assert selected[0].path in {"notes.md", "src/auth/jwtMiddleware.js"}
    assert "<UNTRUSTED_CODE_CONTEXT>" in context_text


def test_internal_assistant_chat_executes_langgraph_multi_agent_on_vulnerable_code():
    headers = _auth_headers()
    payload = {
        "conversation_id": "conv-sec-1",
        "message": "Analyze my authentication code and identify security vulnerabilities.",
        "repository_name": "acme/auth-service",
        "branch": "main",
        "files": [
            {
                "path": "src/auth/login.js",
                "language": "javascript",
                "source": "repository",
                "content": (
                    "const JWT_SECRET = 'hardcoded-secret-12345';\n"
                    "export function runLogin(cmd) {\n"
                    "  return eval(cmd);\n"
                    "}\n"
                ),
            }
        ],
    }
    res = client.post("/internal/assistant/chat", json=payload, headers=headers)
    assert res.status_code == 200
    body = res.json()
    assert body["intent"] == "security_analysis"
    assert body["requires_confirmation"] is False
    assert len(body["findings"]) >= 1
    assert "security" in body["agents_involved"]
    assert "assistant_reply" in body and len(body["assistant_reply"]) > 20


def test_internal_assistant_stream_emits_sse_events():
    headers = _auth_headers()
    payload = {
        "conversation_id": "conv-stream-1",
        "message": "Explain dependency injection concisely.",
        "files": [],
    }
    with client.stream("POST", "/internal/assistant/stream", json=payload, headers=headers) as res:
        assert res.status_code == 200
        raw_text = "".join(chunk for chunk in res.iter_text())
    assert "event: intent" in raw_text
    assert "event: delta" in raw_text
    assert "event: done" in raw_text


def test_internal_assistant_transcribe_validation_and_speech_synthesis():
    headers = _auth_headers()
    bad_mime = client.post(
        "/internal/assistant/transcribe",
        json={
            "audio_base64": base64.b64encode(b"x" * 128).decode("ascii"),
            "mime_type": "text/plain",
        },
        headers=headers,
    )
    assert bad_mime.status_code == 415

    too_short = client.post(
        "/internal/assistant/transcribe",
        json={
            "audio_base64": base64.b64encode(b"123456").decode("ascii"),
            "mime_type": "audio/webm",
        },
        headers=headers,
    )
    assert too_short.status_code == 400

    tts = client.post(
        "/internal/assistant/speech",
        json={"text": "Hello from ZORVEXA AI. ```js\nconsole.log(1)\n```", "voice": "alloy", "speed": 1.1},
        headers=headers,
    )
    assert tts.status_code == 200


def test_internal_assistant_summarize():
    headers = _auth_headers()
    res = client.post(
        "/internal/assistant/summarize",
        json={
            "previous_summary": "Reviewed auth middleware.",
            "messages": [
                {"role": "user", "content": "How should I rotate JWT secrets?"},
                {"role": "assistant", "content": "Use dual-key verification with kid headers."},
            ],
        },
        headers=headers,
    )
    assert res.status_code == 200
    assert res.json()["summary"]


def test_multilingual_telugu_intent_and_controlled_tools():
    headers = _auth_headers()
    telugu_res = client.post(
        "/internal/assistant/chat",
        json={
            "conversation_id": "conv-te-1",
            "message": "నా ప్రాజెక్ట్లో ఉన్న బగ్స్ చెక్ చేయి.",
            "language": "auto",
            "files": [
                {
                    "path": "src/auth.js",
                    "language": "javascript",
                    "source": "repository",
                    "content": "const x = eval(userInput);\n",
                }
            ],
        },
        headers=headers,
    )
    assert telugu_res.status_code == 200
    body = telugu_res.json()
    assert body["detected_language"] == "te"
    assert body["intent"] == "code_debugging"
    assert "debug_code" in body["tools_executed"]

    tool_res = client.post(
        "/internal/assistant/tool-call",
        json={
            "tool_name": "find_security_issues",
            "arguments": {"module": "auth"},
            "repository_name": "acme/web",
            "files": [
                {
                    "path": "src/auth.js",
                    "language": "javascript",
                    "content": "const API_KEY = 'sk-secret-value-123456';\n",
                }
            ],
        },
        headers=headers,
    )
    assert tool_res.status_code == 200
    assert tool_res.json()["status"] == "completed"
    assert len(tool_res.json()["findings"]) >= 1

    status_tool = client.post(
        "/internal/assistant/tool-call",
        json={
            "tool_name": "get_project_status",
            "project_status": {"projectCount": 2, "repositoryCount": 4, "reviewCount": 7},
        },
        headers=headers,
    )
    assert status_tool.status_code == 200
    assert "Projects: 2" in status_tool.json()["summary"]


def test_realtime_session_initialization_returns_configurable_tools():
    headers = _auth_headers()
    res = client.post(
        "/internal/assistant/realtime-session",
        json={
            "conversation_id": "conv-rt-1",
            "voice": "nova",
            "language": "te",
            "repository_name": "acme/backend",
        },
        headers=headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["voice"] == "nova"
    assert body["language"] == "te"
    tool_names = [t["name"] for t in body["tools"]]
    for expected in [
        "analyze_repository",
        "review_code",
        "find_security_issues",
        "debug_code",
        "optimize_code",
        "generate_documentation",
        "get_project_status",
    ]:
        assert expected in tool_names
