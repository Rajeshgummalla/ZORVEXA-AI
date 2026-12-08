import time
from fastapi.testclient import TestClient
from app.agents.nodes import normalize_findings_node, reviewer_aggregator_node
from app.config.settings import Settings, get_settings
from app.main import create_app
from app.schemas.review import RepoFileInput, ReviewExecuteRequest
from app.services.review_service import run_review_sync
from app.tools.static_analyzers import analyze_performance, analyze_security


def test_langgraph_full_review_executes_all_agents_with_real_evidence():
    payload = ReviewExecuteRequest(
        review_id="rev-test-001",
        repository_name="acme/payment-service",
        branch="main",
        review_type="full",
        files=[
            RepoFileInput(
                path="src/auth.py",
                content=(
                    "def check_user(items=[]):\n"
                    "    secret = 'super_secret_token_123456'\n"
                    "    try:\n"
                    "        return eval(items[0])\n"
                    "    except:\n"
                    "        return None\n"
                ),
            ),
            RepoFileInput(
                path="src/orders.js",
                content=(
                    "export async function loadOrders(ids, db) {\n"
                    "  for (const id of ids) {\n"
                    "    await db.findOne({ id });\n"
                    "  }\n"
                    "  console.log('loaded');\n"
                    "}\n"
                ),
            ),
        ],
    )

    result = run_review_sync(payload)

    assert result.status == "completed"
    assert result.report is not None
    assert result.report.stats.files_analyzed == 2
    assert result.report.stats.total_findings >= 5

    agent_names = {run.agent_name for run in result.agent_runs}
    assert agent_names == {
        "supervisor",
        "bug_detection",
        "security",
        "performance",
        "code_quality",
        "reviewer",
    }

    for finding in result.report.findings:
        assert finding.file_path in {"src/auth.py", "src/orders.js"}
        assert finding.code_evidence != ""


def test_normalize_findings_drops_hallucinated_paths_and_lines():
    state = {
        "file_index": {"src/app.py": ["print('hello')", "x = 1"]},
        "raw_findings": [
            {
                "title": "Valid finding",
                "description": "Valid",
                "category": "code_quality",
                "severity": "low",
                "file_path": "src/app.py",
                "start_line": 1,
                "end_line": 1,
                "code_evidence": "",
                "explanation": "Exp",
                "suggested_fix": "Fix",
                "confidence": 0.9,
                "agent_name": "code_quality",
            },
            {
                "title": "Hallucinated file",
                "description": "Fake",
                "category": "security",
                "severity": "critical",
                "file_path": "src/non_existent.py",
                "start_line": 1,
                "end_line": 1,
                "code_evidence": "",
                "explanation": "Exp",
                "suggested_fix": "Fix",
                "confidence": 0.9,
                "agent_name": "security",
            },
            {
                "title": "Out of bounds line",
                "description": "Fake line",
                "category": "bug",
                "severity": "high",
                "file_path": "src/app.py",
                "start_line": 999,
                "end_line": 999,
                "code_evidence": "",
                "explanation": "Exp",
                "suggested_fix": "Fix",
                "confidence": 0.9,
                "agent_name": "bug_detection",
            },
        ],
    }

    normalized = normalize_findings_node(state)
    verified = normalized["verified_findings"]
    assert len(verified) == 1
    assert verified[0]["title"] == "Valid finding"
    assert verified[0]["code_evidence"] == "print('hello')"


def test_internal_review_execute_and_status_endpoints():
    test_settings = Settings(
        _env_file=None,
        AI_ENGINE_ENV="test",
        INTERNAL_SERVICE_SECRET="test-secret-1234567890",
        OPENAI_API_KEY="",
        LLM_API_KEY="",
    )
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)
    headers = {"X-Internal-Service-Token": "test-secret-1234567890"}

    exec_res = client.post(
        "/internal/reviews/execute",
        headers=headers,
        json={
            "review_id": "rev-api-001",
            "repository_name": "acme/demo",
            "branch": "main",
            "review_type": "security",
            "files": [
                {"path": "index.js", "content": "const x = eval(userInput);\n"}
            ],
        },
    )
    assert exec_res.status_code == 202

    status_payload = None
    for _ in range(20):
        status_res = client.get("/internal/reviews/rev-api-001/status", headers=headers)
        assert status_res.status_code == 200
        status_payload = status_res.json()
        if status_payload["status"] == "completed":
            break
        time.sleep(0.1)

    assert status_payload["status"] == "completed"
    assert status_payload["report"]["stats"]["total_findings"] >= 1


def test_security_analyzer_avoids_ui_confirm_false_positives_and_catches_real_sqli():
    files = [
        RepoFileInput(
            path="client/src/pages/DashboardPage.jsx",
            content=(
                "export function confirmDelete(slot, regex, input) {\n"
                "  const match = regex.exec(input);\n"
                "  if (!window.confirm(`Are you sure you want to delete the ${slot} reading?`)) {\n"
                "    return null;\n"
                "  }\n"
                "  return match;\n"
                "}\n"
            ),
        ),
        RepoFileInput(
            path="server/users.js",
            content='const q = "DELETE FROM users WHERE id = " + userId;\n',
        ),
    ]
    findings = analyze_security(files)
    assert all(f.file_path == "server/users.js" for f in findings)
    assert len(findings) == 1
    assert findings[0].severity == "critical"


def test_performance_analyzer_resets_sequential_python_loop_depth():
    files = [
        RepoFileInput(
            path="app/worker.py",
            content=(
                "def process(items, extra):\n"
                "    for x in items:\n"
                "        print(x)\n"
                "    for y in extra:\n"
                "        print(y)\n"
            ),
        )
    ]
    findings = analyze_performance(files)
    assert findings == []


def test_reviewer_aggregator_deduplicates_overlapping_findings_and_reports_fallback_mode():
    state = {
        "review_id": "rev-agg-1",
        "repository_name": "acme/demo",
        "branch": "main",
        "commit_sha": None,
        "review_type": "full",
        "file_index": {"app/cli.py": ["x = 1", "except:", "    pass"]},
        "total_lines": 3,
        "agent_runs": [
            {
                "agent_name": "bug_detection",
                "status": "completed",
                "token_usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
                "error": "LLM fallback to static analysis: 503 UNAVAILABLE",
            }
        ],
        "verified_findings": [
            {
                "title": "Bare except clause catches system-exiting exceptions",
                "description": "Bare except",
                "category": "bug",
                "severity": "medium",
                "file_path": "app/cli.py",
                "start_line": 2,
                "end_line": 3,
                "code_evidence": "except:\n    pass",
                "explanation": "Catches BaseException",
                "suggested_fix": "Catch Exception",
                "confidence": 0.92,
                "agent_name": "bug_detection",
                "verification_source": "static_analysis",
            },
            {
                "title": "Bare except clause catches unexpected exceptions",
                "description": "Duplicate from LLM wording",
                "category": "bug",
                "severity": "medium",
                "file_path": "app/cli.py",
                "start_line": 2,
                "end_line": 2,
                "code_evidence": "except:",
                "explanation": "Duplicate wording",
                "suggested_fix": "Use Exception",
                "confidence": 0.78,
                "agent_name": "bug_detection",
                "verification_source": "llm_verified",
            },
        ],
    }

    aggregated = reviewer_aggregator_node(state)
    report = aggregated["report"]
    assert report["analysis_mode"] == "deterministic_static_analysis"
    assert len(report["findings"]) == 1
    assert report["findings"][0]["confidence"] == 0.92
    assert any("fell back to deterministic static analysis" in rec for rec in report["recommendations"])
