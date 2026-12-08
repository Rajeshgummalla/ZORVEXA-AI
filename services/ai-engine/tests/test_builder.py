from fastapi.testclient import TestClient
from app.agents.project_builder import sanitize_relative_path
from app.config.llm_factory import resolve_llm_config
from app.config.settings import Settings, get_settings
from app.main import create_app
from app.schemas.builder import GeneratedFileSchema
from app.tools.project_verifier import validate_generated_project, verify_project_in_sandbox


def test_sanitize_relative_path_blocks_traversal():
    assert sanitize_relative_path("../etc/passwd") is None
    assert sanitize_relative_path("src/../../secret.txt") is None
    assert sanitize_relative_path("C:\\Windows\\System32\\cmd.exe") is None
    assert sanitize_relative_path("/src/app.py") == "src/app.py"
    assert sanitize_relative_path("src\\main.js") == "src/main.js"


def test_internal_builder_generate_returns_multi_file_project():
    test_settings = Settings(
        _env_file=None,
        AI_ENGINE_ENV="test",
        INTERNAL_SERVICE_SECRET="builder-secret-12345",
        OPENAI_API_KEY="",
        LLM_API_KEY="",
    )
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)

    res = client.post(
        "/internal/builder/generate",
        headers={"X-Internal-Service-Token": "builder-secret-12345"},
        json={
            "build_id": "bld-001",
            "prompt": "Build a FastAPI service for inventory tracking",
            "project_name": "Inventory Service",
            "stack": "fastapi",
        },
    )

    assert res.status_code == 200
    payload = res.json()
    assert payload["title"] == "Inventory Service"
    assert payload["stack"] == "fastapi"
    assert payload["generation_mode"] == "deterministic_template_scaffold"
    paths = [f["path"] for f in payload["files"]]
    assert "app/main.py" in paths
    assert "requirements.txt" in paths


def test_resolve_llm_config_auto_detects_free_providers():
    groq_cfg = resolve_llm_config(Settings(_env_file=None, LLM_API_KEY="gsk_test123"))
    assert groq_cfg["provider"] == "groq"
    assert groq_cfg["configured"] is True
    assert "api.groq.com" in groq_cfg["base_url"]

    gemini_cfg = resolve_llm_config(Settings(_env_file=None, LLM_API_KEY="AIzaTest123"))
    assert gemini_cfg["provider"] == "gemini"
    assert gemini_cfg["configured"] is True
    assert "generativelanguage.googleapis.com" in gemini_cfg["base_url"]
    assert gemini_cfg["model"] == "gemini-flash-lite-latest"

    aq_cfg = resolve_llm_config(Settings(_env_file=None, LLM_API_KEY="AQ.TestKey123"))
    assert aq_cfg["provider"] == "gemini"
    assert aq_cfg["configured"] is True
    assert aq_cfg["model"] == "gemini-flash-lite-latest"

    ollama_cfg = resolve_llm_config(Settings(_env_file=None, LLM_PROVIDER="ollama"))
    assert ollama_cfg["provider"] == "ollama"
    assert ollama_cfg["configured"] is True


def test_internal_builder_iterate_updates_existing_project():
    test_settings = Settings(
        _env_file=None,
        AI_ENGINE_ENV="test",
        INTERNAL_SERVICE_SECRET="builder-secret-12345",
        OPENAI_API_KEY="",
        LLM_API_KEY="",
    )
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)

    res = client.post(
        "/internal/builder/iterate",
        headers={"X-Internal-Service-Token": "builder-secret-12345"},
        json={
            "build_id": "bld-002",
            "instruction": "Add a Dockerfile for deployment",
            "current_title": "Demo App",
            "current_stack": "node_api",
            "current_files": [
                {"path": "src/app.js", "language": "javascript", "content": "console.log('hi');", "summary": "Entry"}
            ],
            "chat_history": [],
        },
    )

    assert res.status_code == 200
    payload = res.json()
    assert "Dockerfile" in payload["changed_files"]
    paths = [f["path"] for f in payload["files"]]
    assert "src/app.js" in paths
    assert "Dockerfile" in paths


def test_deterministic_iterate_does_not_create_fake_notes_stub_for_code_edits():
    test_settings = Settings(
        _env_file=None,
        AI_ENGINE_ENV="test",
        INTERNAL_SERVICE_SECRET="builder-secret-12345",
        OPENAI_API_KEY="",
        LLM_API_KEY="",
    )
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)

    res = client.post(
        "/internal/builder/iterate",
        headers={"X-Internal-Service-Token": "builder-secret-12345"},
        json={
            "build_id": "bld-003",
            "instruction": "Fix authentication bug in service layer",
            "current_title": "Demo App",
            "current_stack": "python_cli",
            "current_files": [
                {"path": "src/cli.py", "language": "python", "content": "print('ok')\n", "summary": "CLI"}
            ],
            "chat_history": [],
        },
    )

    assert res.status_code == 200
    payload = res.json()
    assert payload["changed_files"] == []
    assert [f["path"] for f in payload["files"]] == ["src/cli.py"]
    assert len(payload["warnings"]) >= 1


def test_validate_generated_project_catches_taskmatrix_style_defects():
    broken_files = [
        GeneratedFileSchema(
            path="package.json",
            language="json",
            content='{"name": "taskmatrix-core"}',
        ),
        GeneratedFileSchema(
            path="requirements.txt",
            language="text",
            content="pytest>=7.4.0\npython-dotenv>=1.0.0\n",
        ),
        GeneratedFileSchema(path=".env.example", language="env", content="DATABASE_PATH=tasks.db\n"),
        GeneratedFileSchema(path="taskmatrix/__init__.py", language="python", content=""),
        GeneratedFileSchema(
            path="taskmatrix/cli.py",
            language="python",
            content=(
                "from taskmatrix.missing_mod import nope\n"
                "def complete(ok):\n"
                "    if not ok:\n"
                "        print('missing')\n"
                "    else:\n"
                "    ...\n"
                "        print('done')\n"
            ),
        ),
    ]

    report = validate_generated_project(broken_files, stack="Python")
    assert report.valid is False
    codes = {i.code for i in report.issues}
    assert "PYTHON_SYNTAX_ERROR" in codes
    assert "SPURIOUS_NODE_MANIFEST" in codes
    assert "UNUSED_DOTENV" in codes


def test_validate_generated_project_catches_ellipsis_and_missing_imports():
    files = [
        GeneratedFileSchema(path="requirements.txt", language="text", content=""),
        GeneratedFileSchema(path="pkg/__init__.py", language="python", content=""),
        GeneratedFileSchema(path="pkg/db.py", language="python", content="def init_db():\n    return True\n"),
        GeneratedFileSchema(
            path="pkg/cli.py",
            language="python",
            content=(
                "import httpx\n"
                "from pkg.db import missing_fn\n"
                "def run():\n"
                "    ...\n"
            ),
        ),
    ]

    report = validate_generated_project(files, stack="python_cli")
    assert report.valid is False
    codes = {i.code for i in report.issues}
    assert "PLACEHOLDER_ELLIPSIS" in codes
    assert "MISSING_LOCAL_SYMBOL" in codes
    assert "MISSING_DEPENDENCY" in codes


def test_sandbox_verify_runs_generated_python_project_and_blocks_secrets_and_network():
    test_settings = Settings(
        _env_file=None,
        AI_ENGINE_ENV="test",
        INTERNAL_SERVICE_SECRET="builder-secret-12345",
        OPENAI_API_KEY="",
        LLM_API_KEY="",
    )
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)

    gen_res = client.post(
        "/internal/builder/generate",
        headers={"X-Internal-Service-Token": "builder-secret-12345"},
        json={
            "build_id": "bld-py-001",
            "prompt": "Build a Python CLI tool for greetings",
            "project_name": "Greeter CLI",
            "stack": "python_cli",
        },
    )
    assert gen_res.status_code == 200
    generated = gen_res.json()

    verify_res = client.post(
        "/internal/builder/verify",
        headers={"X-Internal-Service-Token": "builder-secret-12345"},
        json={
            "build_id": "bld-py-001",
            "stack": generated["stack"],
            "files": generated["files"],
        },
    )
    assert verify_res.status_code == 200
    v_payload = verify_res.json()
    assert v_payload["overall_status"] == "passed"
    check_map = {c["name"]: c["status"] for c in v_payload["checks"]}
    assert check_map["Static & Dependency Integrity"] == "passed"
    assert check_map["Python Bytecode Compile (compileall)"] == "passed"
    assert check_map["Pytest Unit Tests"] == "passed"
    assert check_map["CLI Smoke Check (src.cli --help)"] == "passed"

    # Ensure sandbox strips env secrets & blocks outbound INET sockets
    probe_files = [
        GeneratedFileSchema(path="requirements.txt", language="text", content="pytest>=8.0\n"),
        GeneratedFileSchema(
            path="tests/test_isolation.py",
            language="python",
            content=(
                "import os, socket, pytest\n"
                "def test_no_secret_env_and_no_inet():\n"
                "    assert 'INTERNAL_SERVICE_SECRET' not in os.environ\n"
                "    assert 'OPENAI_API_KEY' not in os.environ\n"
                "    with pytest.raises(PermissionError):\n"
                "        socket.socket(socket.AF_INET, socket.SOCK_STREAM)\n"
            ),
        ),
    ]
    iso_result = verify_project_in_sandbox("bld-iso-1", "python_cli", probe_files)
    assert iso_result.overall_status == "passed"


def test_sandbox_delegation_and_fail_closed_and_child_cleanup(monkeypatch):
    # 1. Fail-closed when SANDBOX_RUNNER_REQUIRED=True without URL
    req_settings = Settings(_env_file=None, SANDBOX_RUNNER_REQUIRED=True, SANDBOX_RUNNER_URL="")
    files = [
        GeneratedFileSchema(path="requirements.txt", language="text", content="pytest>=8.0\n"),
        GeneratedFileSchema(path="tests/test_x.py", language="python", content="def test_x():\n    assert True\n"),
    ]
    fail_closed = verify_project_in_sandbox("bld-fc", "python_cli", files, settings=req_settings)
    assert fail_closed.overall_status == "failed"
    assert fail_closed.isolation_mode == "fail_closed_sandbox_unconfigured"

    # 2. Delegates to external sandbox-runner when SANDBOX_RUNNER_URL is set
    monkeypatch.setattr(
        "app.tools.project_verifier._delegate_to_sandbox_service",
        lambda *_a, **_kw: ("container_internal_net_nonroot_ro_rlimit_killpg", []),
    )
    remote_settings = Settings(
        _env_file=None,
        SANDBOX_RUNNER_REQUIRED=True,
        SANDBOX_RUNNER_URL="http://sandbox-runner:8090",
    )
    delegated = verify_project_in_sandbox("bld-del", "python_cli", files, settings=remote_settings)
    assert delegated.overall_status == "passed"
    assert delegated.isolation_mode == "container_internal_net_nonroot_ro_rlimit_killpg"
