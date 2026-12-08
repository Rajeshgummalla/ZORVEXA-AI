import logging
import posixpath
import re
from pydantic import BaseModel, Field
from app.config.llm_factory import (
    LLMProviderUnavailableError,
    invoke_llm_with_resilience,
)
from app.config.settings import Settings
from app.prompts.templates import UNTRUSTED_DATA_NOTICE, wrap_untrusted_context
from app.schemas.builder import (
    GeneratedFileSchema,
    ProjectBuildRequest,
    ProjectBuildResult,
    ProjectIterateRequest,
)
from app.schemas.review import TokenUsageSchema
from app.tools.project_verifier import validate_generated_project

logger = logging.getLogger("zorvexa.ai.builder")


class LLMGeneratedFile(BaseModel):
    path: str
    language: str
    content: str
    summary: str


class LLMGeneratedProject(BaseModel):
    title: str
    stack: str
    architecture_summary: str
    assistant_reply: str = Field(
        default="Generated project files and architecture.",
        description="Concise engineering explanation of what was built or modified.",
    )
    changed_files: list[str] = Field(default_factory=list, max_length=18)
    deleted_files: list[str] = Field(default_factory=list, max_length=10)
    setup_commands: list[str] = Field(default_factory=list, max_length=8)
    files: list[LLMGeneratedFile] = Field(min_length=1, max_length=20)


def sanitize_relative_path(raw_path: str) -> str | None:
    """Ensure generated paths are strictly relative with no directory traversal."""
    normalized = posixpath.normpath(raw_path.replace("\\", "/").strip().lstrip("/"))
    if (
        not normalized
        or normalized == "."
        or normalized.startswith("..")
        or "/../" in normalized
        or ":" in normalized
    ):
        return None
    return normalized


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:40] or "zorvexa-generated-app"


def _infer_stack(prompt: str, requested_stack: str) -> str:
    if requested_stack != "auto":
        return requested_stack
    lower = prompt.lower()
    if any(k in lower for k in ["fastapi", "pydantic", "uvicorn", "python api"]):
        return "fastapi"
    if any(k in lower for k in ["mern", "mongo", "full-stack", "fullstack"]):
        return "mern"
    if any(k in lower for k in ["react", "vite", "tailwind", "dashboard", "landing", "frontend"]):
        return "react"
    if any(k in lower for k in ["python", "cli", "script"]):
        return "python_cli"
    return "node_api"


def _build_deterministic_project(
    req: ProjectBuildRequest,
    *,
    fallback_reason: str | None = None,
) -> ProjectBuildResult:
    stack = _infer_stack(req.prompt, req.stack)
    title = req.project_name.strip() or "Zorvexa Generated App"
    slug = _slugify(title)
    summary_line = req.prompt.strip().splitlines()[0][:180]

    if stack == "fastapi":
        files = [
            GeneratedFileSchema(
                path="requirements.txt",
                language="text",
                summary="Pinned FastAPI & Pydantic dependencies",
                content="fastapi==0.115.8\nuvicorn[standard]==0.34.0\npydantic==2.10.6\npytest==8.3.4\n",
            ),
            GeneratedFileSchema(
                path="app/__init__.py",
                language="python",
                summary="Package initializer",
                content="",
            ),
            GeneratedFileSchema(
                path="app/main.py",
                language="python",
                summary="FastAPI entrypoint with health and resource endpoints",
                content=(
                    'from fastapi import FastAPI, HTTPException\n'
                    'from pydantic import BaseModel, Field\n\n'
                    f'app = FastAPI(title="{title}", version="0.1.0")\n\n'
                    'class ItemCreate(BaseModel):\n'
                    '    name: str = Field(min_length=2, max_length=120)\n'
                    '    description: str = Field(default="", max_length=500)\n\n'
                    '_ITEMS: list[dict] = []\n\n'
                    '@app.get("/health")\n'
                    'def health():\n'
                    '    return {"status": "healthy", "service": "' + slug + '"}\n\n'
                    '@app.get("/items")\n'
                    'def list_items():\n'
                    '    return {"items": _ITEMS}\n\n'
                    '@app.post("/items", status_code=201)\n'
                    'def create_item(payload: ItemCreate):\n'
                    '    record = {"id": len(_ITEMS) + 1, **payload.model_dump()}\n'
                    '    _ITEMS.append(record)\n'
                    '    return record\n'
                ),
            ),
            GeneratedFileSchema(
                path="tests/test_main.py",
                language="python",
                summary="Pytest FastAPI TestClient verification",
                content=(
                    "from fastapi.testclient import TestClient\n"
                    "from app.main import app\n\n"
                    "client = TestClient(app)\n\n"
                    "def test_health_and_items():\n"
                    '    assert client.get("/health").status_code == 200\n'
                    '    res = client.post("/items", json={"name": "Sample", "description": "Test"})\n'
                    "    assert res.status_code == 201\n"
                    '    assert res.json()["name"] == "Sample"\n'
                ),
            ),
            GeneratedFileSchema(
                path="README.md",
                language="markdown",
                summary="Setup and run instructions",
                content=f"# {title}\n\nGenerated by ZORVEXA AI Builder for: {summary_line}\n\n```bash\npip install -r requirements.txt\nuvicorn app.main:app --reload\npytest\n```\n",
            ),
        ]
        setup = ["pip install -r requirements.txt", "uvicorn app.main:app --reload", "pytest"]
        arch = f"Modular Python FastAPI service with Pydantic validation and Pytest coverage ({summary_line})."
    elif stack == "react":
        files = [
            GeneratedFileSchema(
                path="package.json",
                language="json",
                summary="React + Vite + Tailwind configuration",
                content=(
                    "{\n"
                    f'  "name": "{slug}",\n'
                    '  "version": "0.1.0",\n'
                    '  "private": true,\n'
                    '  "type": "module",\n'
                    '  "scripts": { "dev": "vite", "build": "vite build" },\n'
                    '  "dependencies": { "react": "18.3.1", "react-dom": "18.3.1", "lucide-react": "0.475.0" },\n'
                    '  "devDependencies": { "@vitejs/plugin-react": "4.3.4", "vite": "6.1.0", "tailwindcss": "3.4.17" }\n'
                    "}\n"
                ),
            ),
            GeneratedFileSchema(
                path="index.html",
                language="html",
                summary="HTML entry document",
                content=f'<!doctype html>\n<html lang="en">\n  <head><meta charset="UTF-8" /><title>{title}</title></head>\n  <body class="bg-slate-950 text-slate-100"><div id="root"></div><script type="module" src="/src/main.jsx"></script></body>\n</html>\n',
            ),
            GeneratedFileSchema(
                path="src/App.jsx",
                language="javascript",
                summary="Primary React workspace component",
                content=(
                    "import { useState } from 'react';\n\n"
                    "export default function App() {\n"
                    "  const [items, setItems] = useState([]);\n"
                    "  const [title, setTitle] = useState('');\n\n"
                    "  const addItem = (e) => {\n"
                    "    e.preventDefault();\n"
                    "    if (!title.trim()) return;\n"
                    "    setItems((prev) => [...prev, { id: Date.now(), title: title.trim() }]);\n"
                    "    setTitle('');\n"
                    "  };\n\n"
                    "  return (\n"
                    '    <main className="mx-auto max-w-3xl p-8">\n'
                    f'      <h1 className="text-2xl font-bold">{title}</h1>\n'
                    f'      <p className="mt-1 text-sm text-slate-400">{summary_line}</p>\n'
                    '      <form onSubmit={addItem} className="mt-6 flex gap-2">\n'
                    '        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add item..." className="flex-1 rounded border border-slate-700 bg-slate-900 px-3 py-2 text-sm" />\n'
                    '        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white">Add</button>\n'
                    "      </form>\n"
                    '      <ul className="mt-6 space-y-2">\n'
                    "        {items.map((item) => (\n"
                    '          <li key={item.id} className="rounded border border-slate-800 bg-slate-900 px-4 py-2 text-sm">{item.title}</li>\n'
                    "        ))}\n"
                    "      </ul>\n"
                    "    </main>\n"
                    "  );\n"
                    "}\n"
                ),
            ),
            GeneratedFileSchema(
                path="src/main.jsx",
                language="javascript",
                summary="React DOM bootstrap",
                content="import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\n\ncreateRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);\n",
            ),
            GeneratedFileSchema(
                path="README.md",
                language="markdown",
                summary="Frontend setup guide",
                content=f"# {title}\n\nGenerated by ZORVEXA AI Builder for: {summary_line}\n\n```bash\nnpm install\nnpm run dev\n```\n",
            ),
        ]
        setup = ["npm install", "npm run dev", "npm run build"]
        arch = f"React + Vite + Tailwind CSS SPA scaffold ({summary_line})."
    elif stack == "python_cli":
        files = [
            GeneratedFileSchema(
                path="requirements.txt",
                language="text",
                summary="Pinned test dependency for Python CLI",
                content="pytest>=8.3.4\n",
            ),
            GeneratedFileSchema(
                path="pyproject.toml",
                language="toml",
                summary="Pytest path configuration",
                content='[tool.pytest.ini_options]\npythonpath = ["."]\ntestpaths = ["tests"]\n',
            ),
            GeneratedFileSchema(
                path="src/__init__.py",
                language="python",
                summary="Package root",
                content="",
            ),
            GeneratedFileSchema(
                path="src/cli.py",
                language="python",
                summary="Argparse CLI entrypoint",
                content=(
                    "import argparse\n"
                    "import os\n\n"
                    "def build_parser() -> argparse.ArgumentParser:\n"
                    f'    parser = argparse.ArgumentParser(description="{title}")\n'
                    '    parser.add_argument("--name", default=os.getenv("DEFAULT_NAME", "world"), help="Target name")\n'
                    "    return parser\n\n"
                    "def main(argv: list[str] | None = None) -> int:\n"
                    "    args = build_parser().parse_args(argv)\n"
                    '    print(f"Hello, {args.name}!")\n'
                    "    return 0\n\n"
                    'if __name__ == "__main__":\n'
                    "    raise SystemExit(main())\n"
                ),
            ),
            GeneratedFileSchema(
                path="tests/test_cli.py",
                language="python",
                summary="Pytest CLI parser and execution test",
                content=(
                    "from src.cli import build_parser, main\n\n"
                    "def test_parser_default():\n"
                    "    args = build_parser().parse_args([])\n"
                    "    assert args.name == 'world'\n\n"
                    "def test_main_prints_greeting(capsys):\n"
                    "    exit_code = main(['--name', 'Zorvexa'])\n"
                    "    assert exit_code == 0\n"
                    "    assert 'Hello, Zorvexa!' in capsys.readouterr().out\n"
                ),
            ),
            GeneratedFileSchema(
                path="README.md",
                language="markdown",
                summary="CLI documentation",
                content=f"# {title}\n\nGenerated by ZORVEXA AI Builder for: {summary_line}\n\n```bash\npip install -r requirements.txt\npython -m src.cli --name Zorvexa\npytest\n```\n",
            ),
        ]
        setup = ["pip install -r requirements.txt", "python -m src.cli --help", "pytest"]
        arch = f"Clean Python CLI module with unit tests ({summary_line})."
    else:
        # node_api or mern
        files = [
            GeneratedFileSchema(
                path="package.json",
                language="json",
                summary="Express API dependencies and scripts",
                content=(
                    "{\n"
                    f'  "name": "{slug}",\n'
                    '  "version": "0.1.0",\n'
                    '  "type": "module",\n'
                    '  "scripts": { "dev": "node --watch src/server.js", "start": "node src/server.js" },\n'
                    '  "dependencies": { "cors": "2.8.5", "dotenv": "16.4.7", "express": "4.21.2", "helmet": "8.0.0", "zod": "3.24.2" }\n'
                    "}\n"
                ),
            ),
            GeneratedFileSchema(
                path="src/app.js",
                language="javascript",
                summary="Express app with security headers, Zod validation, and CRUD routes",
                content=(
                    "import express from 'express';\n"
                    "import cors from 'cors';\n"
                    "import helmet from 'helmet';\n"
                    "import { z } from 'zod';\n\n"
                    "const itemSchema = z.object({\n"
                    "  title: z.string().trim().min(2).max(120),\n"
                    "  status: z.enum(['open', 'done']).default('open'),\n"
                    "});\n\n"
                    "export function createApp() {\n"
                    "  const app = express();\n"
                    "  const store = [];\n\n"
                    "  app.use(helmet());\n"
                    "  app.use(cors());\n"
                    "  app.use(express.json({ limit: '1mb' }));\n\n"
                    "  app.get('/health', (_req, res) => res.json({ status: 'healthy' }));\n\n"
                    "  app.get('/api/items', (_req, res) => res.json({ items: store }));\n\n"
                    "  app.post('/api/items', (req, res) => {\n"
                    "    const parsed = itemSchema.safeParse(req.body);\n"
                    "    if (!parsed.success) {\n"
                    "      return res.status(400).json({ error: parsed.error.issues });\n"
                    "    }\n"
                    "    const created = { id: String(store.length + 1), ...parsed.data };\n"
                    "    store.push(created);\n"
                    "    return res.status(201).json({ item: created });\n"
                    "  });\n\n"
                    "  return app;\n"
                    "}\n"
                ),
            ),
            GeneratedFileSchema(
                path="src/server.js",
                language="javascript",
                summary="HTTP server bootstrap",
                content=(
                    "import 'dotenv/config';\n"
                    "import { createApp } from './app.js';\n\n"
                    "const port = Number(process.env.PORT || 4000);\n"
                    "createApp().listen(port, () => {\n"
                    "  console.info(`Server running on port ${port}`);\n"
                    "});\n"
                ),
            ),
            GeneratedFileSchema(
                path=".env.example",
                language="text",
                summary="Environment variable template",
                content="PORT=4000\nNODE_ENV=development\n",
            ),
            GeneratedFileSchema(
                path="README.md",
                language="markdown",
                summary="Project documentation",
                content=f"# {title}\n\nGenerated by ZORVEXA AI Builder for: {summary_line}\n\n```bash\nnpm install\nnpm run dev\n```\n",
            ),
        ]
        setup = ["npm install", "cp .env.example .env", "npm run dev"]
        arch = f"Hardened Node.js + Express REST API with Helmet, CORS, and Zod validation ({summary_line})."

    validation = validate_generated_project(files, stack=stack)
    warnings: list[str] = [
        f"{issue.file_path}: {issue.message}"
        for issue in validation.issues
        if issue.severity == "warning"
    ]
    steps = [
        f"Analyzed prompt & selected `{stack}` architecture",
        f"Generated {len(files)} modular project file(s)",
        f"Static integrity check: {validation.errors_count} error(s), {validation.warnings_count} warning(s)",
    ]
    reply = (
        f"Created **{title}** (`{stack}`) with {len(files)} file(s). "
        "You can inspect files on the right, verify & run tests in the isolated sandbox, download the ZIP, or run a 6-agent audit."
    )
    if fallback_reason:
        warnings.insert(0, fallback_reason)
        steps.append("LLM architect unavailable; used verified deterministic scaffold")
        reply = (
            f"{fallback_reason}\n\n"
            f"Generated verified deterministic `{stack}` scaffold (**{title}**, {len(files)} files) as a fallback."
        )

    return ProjectBuildResult(
        build_id=req.build_id,
        title=title,
        stack=stack,
        architecture_summary=arch,
        assistant_reply=reply,
        steps=steps,
        changed_files=[f.path for f in files],
        setup_commands=setup,
        generation_mode="deterministic_template_scaffold",
        files=files,
        token_usage=TokenUsageSchema(),
        warnings=warnings,
        validation=validation,
    )


def _extract_tokens(raw_msg) -> TokenUsageSchema:
    usage_meta = getattr(raw_msg, "usage_metadata", None) or {}
    return TokenUsageSchema(
        prompt_tokens=int(usage_meta.get("input_tokens", 0) or 0),
        completion_tokens=int(usage_meta.get("output_tokens", 0) or 0),
        total_tokens=int(usage_meta.get("total_tokens", 0) or 0),
    )


def _sanitize_files_list(items: list[LLMGeneratedFile]) -> list[GeneratedFileSchema]:
    safe_files: list[GeneratedFileSchema] = []
    seen: set[str] = set()
    for item in items:
        clean_path = sanitize_relative_path(item.path)
        if clean_path and clean_path not in seen:
            seen.add(clean_path)
            safe_files.append(
                GeneratedFileSchema(
                    path=clean_path,
                    language=item.language or "text",
                    content=item.content or "",
                    summary=item.summary or "",
                )
            )
    return safe_files


def _attempt_llm_repair(
    *,
    settings: Settings,
    title: str,
    stack: str,
    files: list[GeneratedFileSchema],
    issues_text: str,
) -> tuple[list[GeneratedFileSchema] | None, TokenUsageSchema]:
    """Run one bounded LLM repair pass when static validation detects syntax/placeholder/import errors."""
    try:
        context_files = "\n\n".join(
            f"--- FILE: {f.path} ({f.language}) ---\n{f.content[:6000]}"
            for f in files[:20]
        )
        repair_system = (
            "You are ZORVEXA AI Code Repair Engineer. "
            "Fix ALL syntax errors, literal '...' ellipsis placeholders, broken imports, missing symbols, "
            "and missing dependency declarations in the generated project below. "
            "Return COMPLETE, valid file contents with zero placeholders.\n"
            f"{UNTRUSTED_DATA_NOTICE}"
        )
        repair_human = (
            f"Project: {title} (stack: {stack})\n"
            f"Validation Errors to Fix:\n{issues_text}\n\n"
            f"Current Files:\n{wrap_untrusted_context('REPAIR_WORKSPACE', context_files)}\n"
        )
        result, _provider_used = invoke_llm_with_resilience(
            settings,
            [("system", repair_system), ("human", repair_human)],
            temperature=0.1,
            timeout=25,
            structured_schema=LLMGeneratedProject,
        )
        parsed: LLMGeneratedProject | None = result.get("parsed")
        tokens = _extract_tokens(result.get("raw"))
        if not parsed or not parsed.files:
            return None, tokens

        merged = {f.path: f.model_copy() for f in files}
        for item in _sanitize_files_list(parsed.files):
            merged[item.path] = item
        for del_raw in parsed.deleted_files:
            del_path = sanitize_relative_path(del_raw)
            if del_path:
                merged.pop(del_path, None)
        return list(merged.values()), tokens
    except LLMProviderUnavailableError:
        return None, TokenUsageSchema()
    except Exception as exc:
        logger.warning("Bounded LLM repair pass failed: %s", exc)
        return None, TokenUsageSchema()


def generate_project_codebase(req: ProjectBuildRequest, settings: Settings) -> ProjectBuildResult:
    """Generate a multi-file software project via LLM Architect with resilience, validation & repair."""
    if not settings.openai_configured:
        return _build_deterministic_project(req)

    system_prompt = (
        "You are ZORVEXA AI, an expert autonomous software architect and coding agent. "
        "Generate a clean, complete, runnable, multi-file software project matching the user's request.\n"
        "STRICT RULES:\n"
        "(1) NEVER leave incomplete placeholders such as literal '...', 'pass' stubs, or TODO code blocks.\n"
        "(2) Generate ONLY stack-appropriate manifests: use requirements.txt (and pyproject.toml if useful) for Python projects—NEVER create package.json for pure Python projects. Use package.json for Node/React projects.\n"
        "(3) Every imported third-party package MUST be declared in requirements.txt or package.json, and every local import/symbol MUST exist.\n"
        "(4) Wire .env.example variables cleanly (call load_dotenv() if python-dotenv is used) and avoid creating database files at module import time.\n"
        "(5) Include unit tests covering BOTH service logic AND CLI/API entrypoints, plus an accurate README.md.\n"
        "(6) Never hardcode real API keys or secrets; use relative POSIX paths only."
    )

    human_prompt = (
        f"Project Name: {req.project_name or 'Auto-choose suitable name'}\n"
        f"Preferred Stack: {req.stack}\n"
        f"Requirements:\n{req.prompt}\n"
    )

    try:
        result, provider_used = invoke_llm_with_resilience(
            settings,
            [("system", system_prompt), ("human", human_prompt)],
            temperature=0.2,
            timeout=35,
            structured_schema=LLMGeneratedProject,
        )

        parsed: LLMGeneratedProject | None = result.get("parsed")
        tokens = _extract_tokens(result.get("raw"))
        if not parsed:
            raise LLMProviderUnavailableError(
                "LLM returned unparseable structured project output.",
                status_code=502,
                provider=provider_used,
            )

        safe_files = _sanitize_files_list(parsed.files)
        if not safe_files:
            raise LLMProviderUnavailableError(
                "LLM returned no valid relative project files.",
                status_code=502,
                provider=provider_used,
            )

        steps = [
            "Analyzed requirements & designed project architecture",
            f"Generated {len(safe_files)} file(s) via {provider_used}",
        ]

        validation = validate_generated_project(safe_files, stack=parsed.stack)
        if not validation.valid:
            issues_text = "\n".join(
                f"- [{i.severity.upper()}] {i.file_path}{f':{i.line}' if i.line else ''} ({i.code}): {i.message}"
                for i in validation.issues
            )
            repaired_files, repair_tokens = _attempt_llm_repair(
                settings=settings,
                title=parsed.title,
                stack=parsed.stack,
                files=safe_files,
                issues_text=issues_text,
            )
            tokens = TokenUsageSchema(
                prompt_tokens=tokens.prompt_tokens + repair_tokens.prompt_tokens,
                completion_tokens=tokens.completion_tokens + repair_tokens.completion_tokens,
                total_tokens=tokens.total_tokens + repair_tokens.total_tokens,
            )
            if repaired_files:
                safe_files = repaired_files
                validation = validate_generated_project(safe_files, stack=parsed.stack)
                steps.append(
                    f"Ran auto-repair pass -> remaining {validation.errors_count} error(s), {validation.warnings_count} warning(s)"
                )
            else:
                steps.append(
                    f"Validation detected {validation.errors_count} error(s); repair pass did not resolve all issues"
                )
        else:
            steps.append(
                f"Verified syntax, imports & manifests (0 errors, {validation.warnings_count} warning(s))"
            )

        warnings = [
            f"[{i.severity.upper()}] {i.file_path}{f':{i.line}' if i.line else ''}: {i.message}"
            for i in validation.issues
        ]

        changed = [p for p in (sanitize_relative_path(x) for x in parsed.changed_files) if p]
        if not changed:
            changed = [f.path for f in safe_files]

        return ProjectBuildResult(
            build_id=req.build_id,
            title=parsed.title,
            stack=parsed.stack,
            architecture_summary=parsed.architecture_summary,
            assistant_reply=parsed.assistant_reply or f"Created {parsed.title} with {len(safe_files)} files.",
            steps=steps,
            changed_files=changed,
            setup_commands=parsed.setup_commands,
            generation_mode="llm_project_architect",
            files=safe_files,
            token_usage=tokens,
            warnings=warnings,
            validation=validation,
        )
    except LLMProviderUnavailableError:
        raise
    except Exception as exc:
        logger.warning("LLM project builder failed: %s", exc)
        raise LLMProviderUnavailableError(f"LLM project generation failed: {exc}", status_code=503) from exc


def _deterministic_iterate(
    req: ProjectIterateRequest,
    *,
    fallback_reason: str | None = None,
) -> ProjectBuildResult:
    files_map = {f.path: f.model_copy() for f in req.current_files}
    lower = req.instruction.lower()
    changed: list[str] = []
    warnings: list[str] = [fallback_reason] if fallback_reason else []

    if "docker" in lower:
        is_python = "python" in (req.current_stack or "").lower() or "fastapi" in (req.current_stack or "").lower() or any(
            p.endswith(".py") for p in files_map
        )
        docker_content = (
            'FROM python:3.12-slim\nWORKDIR /app\nCOPY requirements.txt ./\nRUN pip install --no-cache-dir -r requirements.txt || true\nCOPY . .\nCMD ["python", "-m", "pytest"]\n'
            if is_python
            else 'FROM node:22-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm install --omit=dev || true\nCOPY . .\nCMD ["npm", "start"]\n'
        )
        files_map["Dockerfile"] = GeneratedFileSchema(
            path="Dockerfile",
            language="dockerfile",
            summary="Container image configuration",
            content=docker_content,
        )
        changed.append("Dockerfile")
    elif "readme" in lower or "doc" in lower:
        existing_readme = files_map.get("README.md")
        base_text = existing_readme.content if existing_readme else f"# {req.current_title}\n"
        files_map["README.md"] = GeneratedFileSchema(
            path="README.md",
            language="markdown",
            summary="Updated project documentation",
            content=base_text + f"\n## Notes\n- {req.instruction}\n",
        )
        changed.append("README.md")

    files_list = list(files_map.values())
    validation = validate_generated_project(files_list, stack=req.current_stack)

    if changed:
        reply = f"Applied deterministic update to: {', '.join(changed)}."
        if fallback_reason:
            reply = f"{fallback_reason}\n\n{reply}"
        steps = [
            "Inspected current workspace files",
            f"Updated {len(changed)} file(s)",
        ]
    else:
        reason_msg = fallback_reason or "LLM provider is not configured for free-form code edits."
        if reason_msg not in warnings:
            warnings.insert(0, reason_msg)
        reply = (
            f"Could not apply code modification automatically: {reason_msg} "
            "Existing files were preserved unchanged (no stub file created)."
        )
        steps = [
            "Inspected current workspace files",
            "No code files modified (LLM unavailable for requested edit)",
        ]

    return ProjectBuildResult(
        build_id=req.build_id,
        title=req.current_title,
        stack=req.current_stack,
        architecture_summary=f"Workspace checked for {req.current_title}",
        assistant_reply=reply,
        steps=steps,
        changed_files=changed,
        setup_commands=[],
        generation_mode="deterministic_template_scaffold",
        files=files_list,
        token_usage=TokenUsageSchema(),
        warnings=warnings,
        validation=validation,
    )


def iterate_project_codebase(req: ProjectIterateRequest, settings: Settings) -> ProjectBuildResult:
    """Apply a conversational follow-up instruction to an existing generated project."""
    if not settings.openai_configured:
        return _deterministic_iterate(req)

    file_context = "\n\n".join(
        f"--- FILE: {f.path} ({f.language}) ---\n{f.content[:6000]}"
        for f in req.current_files[:18]
    )
    history_text = "\n".join(f"{m.role.upper()}: {m.content}" for m in req.chat_history[-6:])

    system_prompt = (
        "You are ZORVEXA AI, an interactive autonomous coding agent inside an IDE. "
        "The user is asking you to modify, extend, or fix their existing multi-file project. "
        "Return the COMPLETE updated `files` list for the project (preserving unchanged files cleanly and updating/adding requested files), "
        "list any removed file paths in `deleted_files`, a concise `assistant_reply`, and `changed_files` listing added/modified paths.\n"
        "STRICT RULES: Never leave literal '...' or placeholder stubs; ensure syntax, imports, and dependency manifests are complete and valid.\n"
        f"{UNTRUSTED_DATA_NOTICE}"
    )

    human_prompt = (
        f"Project: {req.current_title} (stack: {req.current_stack})\n"
        f"Recent Chat:\n{history_text or 'None'}\n\n"
        f"Current Files:\n{wrap_untrusted_context('ITERATE_WORKSPACE', file_context)}\n\n"
        f"New User Instruction:\n{req.instruction}\n"
    )

    try:
        result, provider_used = invoke_llm_with_resilience(
            settings,
            [("system", system_prompt), ("human", human_prompt)],
            temperature=0.2,
            timeout=35,
            structured_schema=LLMGeneratedProject,
        )
        parsed: LLMGeneratedProject | None = result.get("parsed")
        tokens = _extract_tokens(result.get("raw"))
        if not parsed:
            raise LLMProviderUnavailableError(
                "LLM returned unparseable structured output during workspace edit.",
                status_code=502,
                provider=provider_used,
            )

        merged_files: dict[str, GeneratedFileSchema] = {
            f.path: f.model_copy() for f in req.current_files
        }
        returned_changed: list[str] = []

        for item in _sanitize_files_list(parsed.files):
            old = merged_files.get(item.path)
            if not old or old.content != item.content:
                returned_changed.append(item.path)
            merged_files[item.path] = item

        for del_raw in parsed.deleted_files:
            del_path = sanitize_relative_path(del_raw)
            if del_path and del_path in merged_files:
                del merged_files[del_path]
                returned_changed.append(del_path)

        files_list = list(merged_files.values())
        steps = [
            f"Read {len(req.current_files)} existing workspace file(s)",
            f"Applied changes via {provider_used}",
        ]

        validation = validate_generated_project(files_list, stack=parsed.stack or req.current_stack)
        if not validation.valid:
            issues_text = "\n".join(
                f"- [{i.severity.upper()}] {i.file_path}{f':{i.line}' if i.line else ''} ({i.code}): {i.message}"
                for i in validation.issues
            )
            repaired_files, repair_tokens = _attempt_llm_repair(
                settings=settings,
                title=parsed.title or req.current_title,
                stack=parsed.stack or req.current_stack,
                files=files_list,
                issues_text=issues_text,
            )
            tokens = TokenUsageSchema(
                prompt_tokens=tokens.prompt_tokens + repair_tokens.prompt_tokens,
                completion_tokens=tokens.completion_tokens + repair_tokens.completion_tokens,
                total_tokens=tokens.total_tokens + repair_tokens.total_tokens,
            )
            if repaired_files:
                files_list = repaired_files
                validation = validate_generated_project(files_list, stack=parsed.stack or req.current_stack)
                steps.append(
                    f"Auto-repaired validation issues -> {validation.errors_count} error(s) remaining"
                )

        warnings = [
            f"[{i.severity.upper()}] {i.file_path}{f':{i.line}' if i.line else ''}: {i.message}"
            for i in validation.issues
        ]

        changed = [p for p in (sanitize_relative_path(x) for x in parsed.changed_files) if p]
        if not changed:
            changed = list(dict.fromkeys(returned_changed)) or list(merged_files.keys())[:3]

        steps.append(f"Modified/created {len(changed)} file(s)")

        return ProjectBuildResult(
            build_id=req.build_id,
            title=parsed.title or req.current_title,
            stack=parsed.stack or req.current_stack,
            architecture_summary=parsed.architecture_summary,
            assistant_reply=parsed.assistant_reply or f"Updated {', '.join(changed)}.",
            steps=steps,
            changed_files=changed,
            setup_commands=parsed.setup_commands,
            generation_mode="llm_project_architect",
            files=files_list,
            token_usage=tokens,
            warnings=warnings,
            validation=validation,
        )
    except LLMProviderUnavailableError:
        raise
    except Exception as exc:
        logger.warning("LLM iteration failed: %s", exc)
        raise LLMProviderUnavailableError(f"LLM workspace iteration failed: {exc}", status_code=503) from exc
