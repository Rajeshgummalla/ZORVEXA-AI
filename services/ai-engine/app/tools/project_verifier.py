import ast
import json
import os
import posixpath
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path
import httpx
from app.config.settings import Settings, get_settings
from app.schemas.builder import (
    GeneratedFileSchema,
    ProjectValidationReportSchema,
    ProjectVerifyResult,
    VerificationCheckSchema,
    ValidationIssueSchema,
)

try:
    import resource
except ImportError:  # Windows
    resource = None

PACKAGE_IMPORT_ALIASES = {
    "python-dotenv": "dotenv",
    "pyyaml": "yaml",
    "pillow": "pil",
    "beautifulsoup4": "bs4",
    "scikit-learn": "sklearn",
    "pydantic-settings": "pydantic_settings",
    "pytest-asyncio": "pytest_asyncio",
    "python-multipart": "multipart",
    "python-jose": "jose",
    "pyjwt": "jwt",
    "opencv-python": "cv2",
    "psycopg2-binary": "psycopg2",
}

STDLIB_NAMES = getattr(sys, "stdlib_module_names", set()) | {
    "abc",
    "argparse",
    "ast",
    "asyncio",
    "collections",
    "contextlib",
    "csv",
    "dataclasses",
    "datetime",
    "enum",
    "functools",
    "hashlib",
    "http",
    "io",
    "itertools",
    "json",
    "logging",
    "math",
    "os",
    "pathlib",
    "re",
    "shutil",
    "sqlite3",
    "sys",
    "tempfile",
    "time",
    "typing",
    "unittest",
    "urllib",
    "uuid",
}


def _safe_rel_path(raw_path: str) -> str | None:
    raw = str(raw_path or "")
    if "\x00" in raw:
        return None
    normalized = posixpath.normpath(raw.replace("\\", "/").strip().lstrip("/"))
    if (
        not normalized
        or normalized == "."
        or normalized.startswith("..")
        or "/../" in normalized
        or ":" in normalized
    ):
        return None
    return normalized


def _parse_requirements(files_by_path: dict[str, GeneratedFileSchema]) -> tuple[bool, set[str]]:
    declared: set[str] = set()
    has_manifest = False

    req_file = files_by_path.get("requirements.txt")
    if req_file:
        has_manifest = True
        for raw_line in req_file.content.splitlines():
            line = raw_line.split("#", 1)[0].strip()
            if not line or line.startswith("-"):
                continue
            pkg = re.split(r"[=<>!~;\[\s]", line, maxsplit=1)[0].strip().lower()
            if pkg:
                normalized = pkg.replace("-", "_")
                declared.add(normalized)
                if pkg in PACKAGE_IMPORT_ALIASES:
                    declared.add(PACKAGE_IMPORT_ALIASES[pkg])

    pyproject = files_by_path.get("pyproject.toml")
    if pyproject:
        has_manifest = True
        for match in re.finditer(r'["\']([A-Za-z0-9_.-]+)(?:\[[^\]]+\])?(?:[<>=!~][^"\']*)?["\']', pyproject.content):
            pkg = match.group(1).strip().lower()
            if pkg:
                declared.add(pkg.replace("-", "_"))
                if pkg in PACKAGE_IMPORT_ALIASES:
                    declared.add(PACKAGE_IMPORT_ALIASES[pkg])

    return has_manifest, declared


def _python_module_from_path(rel_path: str) -> str | None:
    if not rel_path.endswith(".py"):
        return None
    if rel_path.endswith("/__init__.py"):
        return rel_path[: -len("/__init__.py")].replace("/", ".")
    if rel_path == "__init__.py":
        return None
    return rel_path[:-3].replace("/", ".")


def _collect_local_python_symbols(tree: ast.AST) -> set[str]:
    symbols: set[str] = set()
    for node in getattr(tree, "body", []):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            symbols.add(node.name)
        elif isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    symbols.add(target.id)
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            symbols.add(node.target.id)
        elif isinstance(node, ast.ImportFrom):
            for alias in node.names:
                symbols.add(alias.asname or alias.name)
    return symbols


def _is_pure_python_stack(stack: str, files: list[GeneratedFileSchema]) -> bool:
    lower_stack = (stack or "").lower()
    has_py = any(f.path.endswith(".py") for f in files)
    has_js = any(f.path.endswith((".js", ".jsx", ".ts", ".tsx")) for f in files)
    if any(k in lower_stack for k in ("mern", "react", "node")):
        return False
    return has_py and not has_js


def validate_generated_project(
    files: list[GeneratedFileSchema],
    stack: str = "auto",
) -> ProjectValidationReportSchema:
    """Validate syntax, completeness, imports, manifests, and cross-file consistency."""
    issues: list[ValidationIssueSchema] = []
    files_by_path: dict[str, GeneratedFileSchema] = {}

    for item in files:
        safe = _safe_rel_path(item.path)
        if not safe:
            issues.append(
                ValidationIssueSchema(
                    severity="error",
                    file_path=item.path,
                    code="UNSAFE_PATH",
                    message="Generated file path contains unsafe or absolute traversal segments.",
                )
            )
            continue
        files_by_path[safe] = item

    # Validate JSON manifests
    for path, item in files_by_path.items():
        if path.endswith(".json"):
            try:
                json.loads(item.content or "{}")
            except json.JSONDecodeError as exc:
                issues.append(
                    ValidationIssueSchema(
                        severity="error",
                        file_path=path,
                        line=exc.lineno,
                        code="JSON_SYNTAX_ERROR",
                        message=f"Invalid JSON in {path}: {exc.msg}",
                    )
                )

    if _is_pure_python_stack(stack, list(files_by_path.values())) and "package.json" in files_by_path:
        issues.append(
            ValidationIssueSchema(
                severity="warning",
                file_path="package.json",
                code="SPURIOUS_NODE_MANIFEST",
                message="Pure Python project includes an unnecessary package.json wrapper; use requirements.txt or pyproject.toml instead.",
            )
        )

    # Index Python modules and symbols first
    py_trees: dict[str, ast.AST] = {}
    module_to_path: dict[str, str] = {}
    module_symbols: dict[str, set[str]] = {}
    top_level_local: set[str] = set()

    for path, item in files_by_path.items():
        mod_name = _python_module_from_path(path)
        if mod_name:
            module_to_path[mod_name] = path
            top_level_local.add(mod_name.split(".")[0])

        if path.endswith(".py"):
            try:
                tree = ast.parse(item.content or "")
                py_trees[path] = tree
                if mod_name:
                    module_symbols[mod_name] = _collect_local_python_symbols(tree)
            except SyntaxError as exc:
                issues.append(
                    ValidationIssueSchema(
                        severity="error",
                        file_path=path,
                        line=exc.lineno or 1,
                        code="PYTHON_SYNTAX_ERROR",
                        message=f"{type(exc).__name__}: {exc.msg}",
                    )
                )

    has_py = any(p.endswith(".py") for p in files_by_path)
    has_req_manifest, declared_py_pkgs = _parse_requirements(files_by_path)

    # Check Python AST quality, placeholders, imports, and symbol consistency
    any_dotenv_call = False
    for path, tree in py_trees.items():
        source_text = files_by_path[path].content or ""
        if "load_dotenv" in source_text:
            any_dotenv_call = True

        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Expr)
                and isinstance(node.value, ast.Constant)
                and node.value.value is Ellipsis
            ):
                issues.append(
                    ValidationIssueSchema(
                        severity="error",
                        file_path=path,
                        line=getattr(node, "lineno", 1),
                        code="PLACEHOLDER_ELLIPSIS",
                        message="Literal '...' placeholder found in Python implementation.",
                    )
                )

            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                # Detect stub-only functions containing only docstring + pass or only pass
                body = node.body
                non_doc = [
                    stmt
                    for idx, stmt in enumerate(body)
                    if not (
                        idx == 0
                        and isinstance(stmt, ast.Expr)
                        and isinstance(stmt.value, ast.Constant)
                        and isinstance(stmt.value.value, str)
                    )
                ]
                is_cli_group = any(
                    isinstance(dec, ast.Call)
                    and isinstance(dec.func, ast.Attribute)
                    and dec.func.attr == "group"
                    for dec in node.decorator_list
                )
                if (
                    len(non_doc) == 1
                    and isinstance(non_doc[0], ast.Pass)
                    and not is_cli_group
                    and not path.endswith("__init__.py")
                ):
                    issues.append(
                        ValidationIssueSchema(
                            severity="warning",
                            file_path=path,
                            line=node.lineno,
                            code="STUB_PASS_FUNCTION",
                            message=f"Function `{node.name}` only contains `pass`.",
                        )
                    )

            if isinstance(node, ast.Import):
                for alias in node.names:
                    _check_python_import(
                        path=path,
                        line=node.lineno,
                        module_name=alias.name,
                        imported_symbols=[],
                        top_level_local=top_level_local,
                        module_to_path=module_to_path,
                        module_symbols=module_symbols,
                        has_req_manifest=has_req_manifest,
                        declared_py_pkgs=declared_py_pkgs,
                        issues=issues,
                    )
            elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
                imported = [alias.name for alias in node.names if alias.name != "*"]
                _check_python_import(
                    path=path,
                    line=node.lineno,
                    module_name=node.module,
                    imported_symbols=imported,
                    top_level_local=top_level_local,
                    module_to_path=module_to_path,
                    module_symbols=module_symbols,
                    has_req_manifest=has_req_manifest,
                    declared_py_pkgs=declared_py_pkgs,
                    issues=issues,
                )

    if has_py and ".env.example" in files_by_path and "dotenv" in declared_py_pkgs and not any_dotenv_call:
        issues.append(
            ValidationIssueSchema(
                severity="warning",
                file_path="requirements.txt",
                code="UNUSED_DOTENV",
                message=".env.example and python-dotenv are declared, but load_dotenv() is never called in Python modules.",
            )
        )

    # Check JS/JSX relative imports and package.json coverage
    pkg_json_file = files_by_path.get("package.json")
    declared_js_deps: set[str] = set()
    if pkg_json_file:
        try:
            pkg_data = json.loads(pkg_json_file.content or "{}")
            declared_js_deps = set((pkg_data.get("dependencies") or {}).keys()) | set(
                (pkg_data.get("devDependencies") or {}).keys()
            )
        except json.JSONDecodeError:
            pass

    for path, item in files_by_path.items():
        if not path.endswith((".js", ".mjs", ".jsx", ".ts", ".tsx")):
            continue
        content = item.content or ""
        for idx, line in enumerate(content.splitlines(), start=1):
            for match in re.finditer(r"""(?:from\s+|import\s*\(|require\s*\()\s*['"]([^'"]+)['"]""", line):
                spec = match.group(1)
                if spec.startswith("."):
                    base_dir = posixpath.dirname(path)
                    candidate = posixpath.normpath(posixpath.join(base_dir, spec))
                    possible = [
                        candidate,
                        f"{candidate}.js",
                        f"{candidate}.jsx",
                        f"{candidate}.ts",
                        f"{candidate}.tsx",
                        f"{candidate}.mjs",
                        f"{candidate}.json",
                        f"{candidate}/index.js",
                        f"{candidate}/index.jsx",
                    ]
                    if not any(p in files_by_path for p in possible):
                        issues.append(
                            ValidationIssueSchema(
                                severity="error",
                                file_path=path,
                                line=idx,
                                code="MISSING_LOCAL_MODULE",
                                message=f"Relative import `{spec}` does not resolve to any generated file.",
                            )
                        )
                elif pkg_json_file and not spec.startswith("node:"):
                    pkg_root = "/".join(spec.split("/")[:2]) if spec.startswith("@") else spec.split("/")[0]
                    if pkg_root and pkg_root not in declared_js_deps and pkg_root not in {
                        "fs",
                        "path",
                        "http",
                        "https",
                        "crypto",
                        "os",
                        "url",
                        "util",
                        "stream",
                        "events",
                        "assert",
                    }:
                        issues.append(
                            ValidationIssueSchema(
                                severity="error",
                                file_path=path,
                                line=idx,
                                code="MISSING_DEPENDENCY",
                                message=f"Imported package `{pkg_root}` is missing from package.json dependencies.",
                            )
                        )

    errors_count = sum(1 for i in issues if i.severity == "error")
    warnings_count = sum(1 for i in issues if i.severity == "warning")
    return ProjectValidationReportSchema(
        valid=errors_count == 0,
        errors_count=errors_count,
        warnings_count=warnings_count,
        issues=issues,
    )


def _check_python_import(
    *,
    path: str,
    line: int,
    module_name: str,
    imported_symbols: list[str],
    top_level_local: set[str],
    module_to_path: dict[str, str],
    module_symbols: dict[str, set[str]],
    has_req_manifest: bool,
    declared_py_pkgs: set[str],
    issues: list[ValidationIssueSchema],
) -> None:
    root_pkg = module_name.split(".")[0]
    root_norm = root_pkg.lower().replace("-", "_")

    if root_pkg in top_level_local:
        if module_name not in module_to_path:
            # Allow `from pkg import submod` if `pkg.submod` exists
            if imported_symbols and all(f"{module_name}.{sym}" in module_to_path for sym in imported_symbols):
                return
            issues.append(
                ValidationIssueSchema(
                    severity="error",
                    file_path=path,
                    line=line,
                    code="MISSING_LOCAL_MODULE",
                    message=f"Local Python module `{module_name}` was imported but not found in project files.",
                )
            )
            return

        available_syms = module_symbols.get(module_name, set())
        for sym in imported_symbols:
            if sym not in available_syms and f"{module_name}.{sym}" not in module_to_path:
                issues.append(
                    ValidationIssueSchema(
                        severity="error",
                        file_path=path,
                        line=line,
                        code="MISSING_LOCAL_SYMBOL",
                        message=f"Symbol `{sym}` is imported from `{module_name}` ({module_to_path[module_name]}) but is not defined there.",
                    )
                )
        return

    if root_pkg in STDLIB_NAMES or root_pkg.startswith("_"):
        return

    if not has_req_manifest:
        issues.append(
            ValidationIssueSchema(
                severity="error",
                file_path=path,
                line=line,
                code="MISSING_REQUIREMENTS_MANIFEST",
                message=f"Third-party package `{root_pkg}` is imported without a requirements.txt or pyproject.toml.",
            )
        )
    elif root_norm not in declared_py_pkgs:
        issues.append(
            ValidationIssueSchema(
                severity="error",
                file_path=path,
                line=line,
                code="MISSING_DEPENDENCY",
                message=f"Imported package `{root_pkg}` is missing from requirements.txt / pyproject.toml.",
            )
        )


def _apply_posix_sandbox_limits(cpu_limit_sec: int = 16) -> None:
    if resource is None:
        return
    # Keep RLIMIT_CPU > timeout_sec so Python timeout kills full process group cleanly first
    resource.setrlimit(resource.RLIMIT_CPU, (cpu_limit_sec, cpu_limit_sec))
    resource.setrlimit(resource.RLIMIT_FSIZE, (10 * 1024 * 1024, 10 * 1024 * 1024))
    for limit_name, cap in (
        ("RLIMIT_AS", 768 * 1024 * 1024),
        ("RLIMIT_NOFILE", 64),
        ("RLIMIT_NPROC", 32),
    ):
        limit_const = getattr(resource, limit_name, None)
        if limit_const is None:
            continue
        try:
            _soft, hard = resource.getrlimit(limit_const)
            target = cap if hard in (-1, getattr(resource, "RLIM_INFINITY", -1)) else min(cap, hard)
            resource.setrlimit(limit_const, (target, target))
        except (ValueError, OSError):
            pass


def _isolated_env(tmpdir: str, pythonpath_dirs: list[str] | None = None) -> dict[str, str]:
    env: dict[str, str] = {
        "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
        "HOME": tmpdir,
        "TMPDIR": tmpdir,
        "TEMP": tmpdir,
        "TMP": tmpdir,
        "LANG": "C.UTF-8",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONNOUSERSITE": "1",
    }
    if os.name == "nt":
        for key in ("SYSTEMROOT", "WINDIR", "COMSPEC"):
            if os.environ.get(key):
                env[key] = os.environ[key]
    if pythonpath_dirs:
        env["PYTHONPATH"] = os.pathsep.join(pythonpath_dirs)
    return env


def _write_network_guard(guard_dir: Path) -> None:
    """Block outbound INET socket connections (both socket & _socket C module) inside verification subprocesses."""
    guard_dir.mkdir(parents=True, exist_ok=True)
    (guard_dir / "sitecustomize.py").write_text(
        "import socket\n"
        "try:\n"
        "    import _socket\n"
        "except ImportError:\n"
        "    _socket = None\n"
        "_orig_socket = socket.socket\n"
        "class _SandboxBlockedSocket:\n"
        "    def __init__(self, family=-1, type=-1, proto=-1, fileno=None):\n"
        "        if family in (getattr(socket, 'AF_INET', 2), getattr(socket, 'AF_INET6', 10)):\n"
        "            raise PermissionError('Outbound network disabled in ZORVEXA verification sandbox')\n"
        "        self._inner = _orig_socket(family, type, proto, fileno)\n"
        "    def __getattr__(self, name):\n"
        "        return getattr(self._inner, name)\n"
        "def _blocked_create_connection(*_args, **_kwargs):\n"
        "    raise PermissionError('Outbound network disabled in ZORVEXA verification sandbox')\n"
        "socket.socket = _SandboxBlockedSocket\n"
        "socket.create_connection = _blocked_create_connection\n"
        "if _socket is not None:\n"
        "    _socket.socket = _SandboxBlockedSocket\n",
        encoding="utf-8",
    )


def _kill_process_group_cleanly(proc: subprocess.Popen) -> None:
    try:
        if os.name == "posix":
            os.killpg(proc.pid, signal.SIGKILL)
        else:
            proc.kill()
    except OSError:
        try:
            proc.kill()
        except OSError:
            pass


def _run_sandboxed_cmd(
    cmd: list[str],
    *,
    cwd: Path,
    env: dict[str, str],
    timeout_sec: int = 12,
) -> tuple[int, str, str, int]:
    started = time.perf_counter()
    cpu_limit = timeout_sec + 4
    popen_kwargs: dict = {
        "cwd": str(cwd),
        "env": env,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
        "text": True,
    }
    if os.name == "posix":
        popen_kwargs["start_new_session"] = True
        if resource is not None:
            popen_kwargs["preexec_fn"] = lambda: _apply_posix_sandbox_limits(cpu_limit)

    proc = subprocess.Popen(cmd, **popen_kwargs)
    try:
        stdout_txt, stderr_txt = proc.communicate(timeout=timeout_sec)
        duration_ms = int((time.perf_counter() - started) * 1000)
        return proc.returncode, (stdout_txt or "")[:4000], (stderr_txt or "")[:4000], duration_ms
    except subprocess.TimeoutExpired:
        _kill_process_group_cleanly(proc)
        try:
            stdout_txt, _stderr_txt = proc.communicate(timeout=2)
        except Exception:
            stdout_txt = ""
        duration_ms = int((time.perf_counter() - started) * 1000)
        return (
            124,
            (stdout_txt or "")[:2000] if isinstance(stdout_txt, str) else "",
            f"Execution timed out after {timeout_sec}s in isolated sandbox.",
            duration_ms,
        )
    finally:
        _kill_process_group_cleanly(proc)
        try:
            proc.wait(timeout=1)
        except Exception:
            pass
        if os.name == "posix":
            try:
                while os.waitpid(-1, os.WNOHANG)[0] > 0:
                    pass
            except ChildProcessError:
                pass


def _find_python_cli_module(py_paths: list[str], files_by_path: dict[str, GeneratedFileSchema]) -> str | None:
    for path in sorted(py_paths):
        content = files_by_path[path].content or ""
        has_main_guard = (
            'if __name__ == "__main__"' in content or "if __name__ == '__main__'" in content
        )
        is_cli = path.endswith("cli.py") or "argparse" in content or "@click." in content
        if is_cli and has_main_guard and "uvicorn.run" not in content:
            return _python_module_from_path(path)
    return None


def _detect_missing_declared_dep(output: str, declared_pkgs: set[str]) -> str | None:
    match = re.search(r"No module named ['\"]([A-Za-z0-9_.-]+)['\"]", output or "")
    if not match:
        return None
    missing_root = match.group(1).split(".")[0].lower().replace("-", "_")
    return missing_root if missing_root in declared_pkgs else None


def _delegate_to_sandbox_service(
    build_id: str,
    stack: str,
    files: list[GeneratedFileSchema],
    settings: Settings,
) -> tuple[str, list[VerificationCheckSchema]]:
    runner_url = settings.sandbox_runner_url.strip().rstrip("/")
    if runner_url and not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", runner_url):
        runner_url = f"http://{runner_url}"
    token = (settings.sandbox_runner_token or settings.internal_service_secret or "").strip()
    headers = {"X-Internal-Sandbox-Token": token} if token else {}

    with httpx.Client(timeout=35.0, trust_env=False) as client:
        res = client.post(
            f"{runner_url}/internal/sandbox/verify",
            headers=headers,
            json={
                "build_id": build_id,
                "stack": stack,
                "files": [
                    {
                        "path": f.path,
                        "language": f.language or "text",
                        "content": (f.content or "")[:200000],
                    }
                    for f in files[:60]
                ],
            },
        )
        res.raise_for_status()
        data = res.json()

    remote_checks = [
        VerificationCheckSchema(
            name=c.get("name", "Sandbox Check"),
            status=c.get("status", "failed"),
            exit_code=c.get("exit_code"),
            duration_ms=int(c.get("duration_ms") or 0),
            stdout=c.get("stdout", ""),
            stderr=c.get("stderr", ""),
            summary=c.get("summary", ""),
        )
        for c in (data.get("checks") or [])
    ]
    return data.get("isolation_mode", "container_sandbox_service"), remote_checks


def verify_project_in_sandbox(
    build_id: str,
    stack: str,
    files: list[GeneratedFileSchema],
    settings: Settings | None = None,
) -> ProjectVerifyResult:
    """Execute static integrity locally, and delegate runtime checks to the isolated sandbox-runner container when configured."""
    cfg = settings or get_settings()
    validation = validate_generated_project(files, stack=stack)
    checks: list[VerificationCheckSchema] = [
        VerificationCheckSchema(
            name="Static & Dependency Integrity",
            status="passed" if validation.valid else "failed",
            exit_code=0 if validation.valid else 1,
            stdout="" if validation.valid else "",
            stderr="\n".join(
                f"[{i.severity.upper()}] {i.file_path}{f':{i.line}' if i.line else ''} ({i.code}): {i.message}"
                for i in validation.issues
            )[:4000],
            summary=(
                f"{validation.errors_count} error(s), {validation.warnings_count} warning(s)"
            ),
        )
    ]

    if cfg.sandbox_runner_url.strip():
        try:
            iso_mode, remote_checks = _delegate_to_sandbox_service(build_id, stack, files, cfg)
            checks.extend(remote_checks)
            has_failed = any(c.status == "failed" for c in checks)
            has_skipped = any(c.status == "skipped" for c in checks)
            overall = "failed" if has_failed else ("partial" if has_skipped else "passed")
            return ProjectVerifyResult(
                build_id=build_id,
                overall_status=overall,
                isolation_mode=iso_mode,
                checks=checks,
                validation=validation,
            )
        except Exception as exc:
            checks.append(
                VerificationCheckSchema(
                    name="Isolated Sandbox Service Execution",
                    status="failed",
                    exit_code=1,
                    duration_ms=0,
                    stderr=str(exc)[:1000],
                    summary="Dedicated sandbox runner unavailable; refused to run untrusted code inside ai-engine.",
                )
            )
            return ProjectVerifyResult(
                build_id=build_id,
                overall_status="failed",
                isolation_mode="fail_closed_sandbox_unavailable",
                checks=checks,
                validation=validation,
            )

    if cfg.sandbox_runner_required:
        checks.append(
            VerificationCheckSchema(
                name="Isolated Sandbox Service Execution",
                status="failed",
                exit_code=1,
                duration_ms=0,
                stderr="SANDBOX_RUNNER_URL is required when SANDBOX_RUNNER_REQUIRED=true.",
                summary="Refused untrusted code execution without dedicated isolated sandbox container.",
            )
        )
        return ProjectVerifyResult(
            build_id=build_id,
            overall_status="failed",
            isolation_mode="fail_closed_sandbox_unconfigured",
            checks=checks,
            validation=validation,
        )

    with tempfile.TemporaryDirectory(prefix="zorvexa_sandbox_") as raw_tmp:
        root = Path(raw_tmp).resolve()
        workspace_dir = root / "project"
        guard_dir = root / "_guard"
        workspace_dir.mkdir(parents=True, exist_ok=True)
        if os.name == "posix":
            os.chmod(root, 0o700)
            os.chmod(workspace_dir, 0o700)
        _write_network_guard(guard_dir)

        files_by_path: dict[str, GeneratedFileSchema] = {}
        for item in files:
            safe = _safe_rel_path(item.path)
            if not safe:
                continue
            dest = (workspace_dir / safe).resolve()
            if (workspace_dir not in dest.parents and dest != workspace_dir) or dest.is_symlink():
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(item.content or "", encoding="utf-8")
            files_by_path[safe] = item

        py_paths = [p for p in files_by_path if p.endswith(".py")]
        js_paths = [p for p in files_by_path if p.endswith((".js", ".mjs"))]
        _, declared_py_pkgs = _parse_requirements(files_by_path)

        if py_paths:
            code, out, err, dur = _run_sandboxed_cmd(
                [sys.executable, "-I", "-m", "compileall", "-q", "."],
                cwd=workspace_dir,
                env=_isolated_env(str(workspace_dir)),
                timeout_sec=10,
            )
            checks.append(
                VerificationCheckSchema(
                    name="Python Bytecode Compile (compileall)",
                    status="passed" if code == 0 else "failed",
                    exit_code=code,
                    duration_ms=dur,
                    stdout=out,
                    stderr=err,
                    summary="All Python modules compiled cleanly." if code == 0 else "Python compilation failed.",
                )
            )

            py_tests = [p for p in py_paths if p.startswith("tests/") or Path(p).name.startswith("test_")]
            if py_tests:
                test_env = _isolated_env(str(workspace_dir), [str(guard_dir), str(workspace_dir)])
                code, out, err, dur = _run_sandboxed_cmd(
                    [sys.executable, "-m", "pytest", "-q"],
                    cwd=workspace_dir,
                    env=test_env,
                    timeout_sec=12,
                )
                missing_pkg = None if code == 0 else _detect_missing_declared_dep(f"{out}\n{err}", declared_py_pkgs)
                if code == 0:
                    t_status, t_summary = "passed", "Pytest test suite passed in isolated sandbox."
                elif missing_pkg:
                    t_status = "skipped"
                    t_summary = (
                        f"Offline sandbox skipped pytest: declared package `{missing_pkg}` requires `pip install -r requirements.txt`."
                    )
                else:
                    t_status, t_summary = "failed", "Pytest execution failed in isolated sandbox."
                checks.append(
                    VerificationCheckSchema(
                        name="Pytest Unit Tests",
                        status=t_status,
                        exit_code=code,
                        duration_ms=dur,
                        stdout=out,
                        stderr=err,
                        summary=t_summary,
                    )
                )

            cli_mod = _find_python_cli_module(py_paths, files_by_path)
            if cli_mod:
                cli_env = _isolated_env(str(workspace_dir), [str(guard_dir), str(workspace_dir)])
                code, out, err, dur = _run_sandboxed_cmd(
                    [sys.executable, "-m", cli_mod, "--help"],
                    cwd=workspace_dir,
                    env=cli_env,
                    timeout_sec=6,
                )
                missing_pkg = None if code == 0 else _detect_missing_declared_dep(f"{out}\n{err}", declared_py_pkgs)
                if code == 0:
                    c_status, c_summary = "passed", f"CLI entrypoint `{cli_mod}` responded to --help cleanly."
                elif missing_pkg:
                    c_status = "skipped"
                    c_summary = (
                        f"Offline sandbox skipped CLI smoke check: declared package `{missing_pkg}` requires `pip install -r requirements.txt`."
                    )
                else:
                    c_status, c_summary = "failed", f"CLI entrypoint `{cli_mod}` failed to execute."
                checks.append(
                    VerificationCheckSchema(
                        name=f"CLI Smoke Check ({cli_mod} --help)",
                        status=c_status,
                        exit_code=code,
                        duration_ms=dur,
                        stdout=out,
                        stderr=err,
                        summary=c_summary,
                    )
                )

        if js_paths:
            node_bin = shutil.which("node")
            if not node_bin:
                checks.append(
                    VerificationCheckSchema(
                        name="Node.js Syntax Check",
                        status="skipped",
                        exit_code=None,
                        duration_ms=0,
                        stdout="",
                        stderr="",
                        summary="Node.js runtime is not installed in the isolated Python verification container.",
                    )
                )
            else:
                node_env = _isolated_env(str(workspace_dir))
                failed_out = []
                total_dur = 0
                all_ok = True
                for jp in js_paths[:15]:
                    code, out, err, dur = _run_sandboxed_cmd(
                        [node_bin, "--check", jp],
                        cwd=workspace_dir,
                        env=node_env,
                        timeout_sec=6,
                    )
                    total_dur += dur
                    if code != 0:
                        all_ok = False
                        failed_out.append(f"{jp}: {err or out}")
                checks.append(
                    VerificationCheckSchema(
                        name="Node.js Syntax Check",
                        status="passed" if all_ok else "failed",
                        exit_code=0 if all_ok else 1,
                        duration_ms=total_dur,
                        stdout="",
                        stderr="\n".join(failed_out)[:4000],
                        summary="Checked Node.js syntax." if all_ok else "Node.js syntax check failed.",
                    )
                )

    has_failed = any(c.status == "failed" for c in checks)
    has_skipped = any(c.status == "skipped" for c in checks)
    overall = "failed" if has_failed else ("partial" if has_skipped else "passed")

    return ProjectVerifyResult(
        build_id=build_id,
        overall_status=overall,
        isolation_mode="temp_sandbox_no_secrets_socket_blocked"
        + ("_rlimit" if os.name == "posix" and resource is not None else ""),
        checks=checks,
        validation=validation,
    )
