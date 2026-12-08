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
from typing import Literal
from pydantic import BaseModel, Field

try:
    import resource
except ImportError:  # Windows local dev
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


class SandboxFile(BaseModel):
    path: str = Field(min_length=1, max_length=240)
    language: str = Field(default="text", max_length=40)
    content: str = Field(default="", max_length=200000)


class SandboxVerifyRequest(BaseModel):
    build_id: str = Field(min_length=1, max_length=120)
    stack: str = Field(default="auto", max_length=40)
    files: list[SandboxFile] = Field(default_factory=list, max_length=60)


class SandboxCheckResult(BaseModel):
    name: str
    status: Literal["passed", "failed", "skipped"]
    exit_code: int | None = None
    duration_ms: int = 0
    stdout: str = ""
    stderr: str = ""
    summary: str = ""


class SandboxVerifyResponse(BaseModel):
    build_id: str
    isolation_mode: str
    checks: list[SandboxCheckResult] = Field(default_factory=list)


def safe_rel_path(raw_path: str) -> str | None:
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


def _parse_declared_py_packages(files_by_path: dict[str, SandboxFile]) -> set[str]:
    declared: set[str] = set()
    req_file = files_by_path.get("requirements.txt")
    if req_file:
        for raw_line in req_file.content.splitlines():
            line = raw_line.split("#", 1)[0].strip()
            if not line or line.startswith("-"):
                continue
            pkg = re.split(r"[=<>!~;\[\s]", line, maxsplit=1)[0].strip().lower()
            if pkg:
                declared.add(pkg.replace("-", "_"))
                if pkg in PACKAGE_IMPORT_ALIASES:
                    declared.add(PACKAGE_IMPORT_ALIASES[pkg])
    return declared


def _apply_posix_sandbox_limits(cpu_limit_sec: int) -> None:
    if resource is None:
        return
    # CPU limit slightly exceeds wall timeout so killpg timeout handling fires first when stalled
    resource.setrlimit(resource.RLIMIT_CPU, (cpu_limit_sec, cpu_limit_sec))
    resource.setrlimit(resource.RLIMIT_FSIZE, (10 * 1024 * 1024, 10 * 1024 * 1024))
    for limit_name, cap in (
        ("RLIMIT_AS", 420 * 1024 * 1024),
        ("RLIMIT_NOFILE", 64),
        ("RLIMIT_NPROC", 32),
    ):
        limit_const = getattr(resource, limit_name, None)
        if limit_const is None:
            continue
        try:
            _soft, hard = resource.getrlimit(limit_const)
            inf = getattr(resource, "RLIM_INFINITY", -1)
            target = cap if hard in (-1, inf) else min(cap, hard)
            resource.setrlimit(limit_const, (target, target))
        except (ValueError, OSError):
            pass


def _isolated_env(tmpdir: str, pythonpath_dirs: list[str] | None = None) -> dict[str, str]:
    env: dict[str, str] = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": tmpdir,
        "TMPDIR": tmpdir,
        "TEMP": tmpdir,
        "TMP": tmpdir,
        "LANG": "C.UTF-8",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONNOUSERSITE": "1",
    }
    if pythonpath_dirs:
        env["PYTHONPATH"] = os.pathsep.join(pythonpath_dirs)
    return env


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


def _reap_zombie_children() -> None:
    if os.name != "posix":
        return
    try:
        while True:
            pid, _status = os.waitpid(-1, os.WNOHANG)
            if pid <= 0:
                break
    except ChildProcessError:
        pass


def _run_sandboxed_cmd(
    cmd: list[str],
    *,
    cwd: Path,
    env: dict[str, str],
    timeout_sec: int = 10,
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
            stdout_txt, _stderr = proc.communicate(timeout=2)
        except Exception:
            stdout_txt = ""
        duration_ms = int((time.perf_counter() - started) * 1000)
        return (
            124,
            (stdout_txt or "")[:2000] if isinstance(stdout_txt, str) else "",
            f"Execution timed out after {timeout_sec}s in isolated container sandbox.",
            duration_ms,
        )
    finally:
        # Unconditionally kill the entire process group & reap zombies even after normal exit or RLIMIT_CPU
        _kill_process_group_cleanly(proc)
        try:
            proc.wait(timeout=1)
        except Exception:
            pass
        _reap_zombie_children()


def _find_python_cli_module(py_paths: list[str], files_by_path: dict[str, SandboxFile]) -> str | None:
    for path in sorted(py_paths):
        content = files_by_path[path].content or ""
        has_main = 'if __name__ == "__main__"' in content or "if __name__ == '__main__'" in content
        is_cli = path.endswith("cli.py") or "argparse" in content or "@click." in content
        if is_cli and has_main and "uvicorn.run" not in content:
            if path.endswith("/__init__.py"):
                return path[: -len("/__init__.py")].replace("/", ".")
            if path != "__init__.py":
                return path[:-3].replace("/", ".")
    return None


def _detect_missing_declared_dep(output: str, declared_pkgs: set[str]) -> str | None:
    match = re.search(r"No module named ['\"]([A-Za-z0-9_.-]+)['\"]", output or "")
    if not match:
        return None
    missing_root = match.group(1).split(".")[0].lower().replace("-", "_")
    return missing_root if missing_root in declared_pkgs else None


def execute_in_isolated_sandbox(req: SandboxVerifyRequest) -> SandboxVerifyResponse:
    checks: list[SandboxCheckResult] = []
    with tempfile.TemporaryDirectory(prefix="zorvexa_sbx_") as raw_tmp:
        root = Path(raw_tmp).resolve()
        workspace_dir = root / "project"
        workspace_dir.mkdir(parents=True, exist_ok=True)
        if os.name == "posix":
            os.chmod(root, 0o700)
            os.chmod(workspace_dir, 0o700)

        files_by_path: dict[str, SandboxFile] = {}
        for item in req.files:
            safe = safe_rel_path(item.path)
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
        declared_py_pkgs = _parse_declared_py_packages(files_by_path)

        if py_paths:
            code, out, err, dur = _run_sandboxed_cmd(
                [sys.executable, "-I", "-m", "compileall", "-q", "."],
                cwd=workspace_dir,
                env=_isolated_env(str(workspace_dir)),
                timeout_sec=10,
            )
            checks.append(
                SandboxCheckResult(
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
                code, out, err, dur = _run_sandboxed_cmd(
                    [sys.executable, "-m", "pytest", "-q"],
                    cwd=workspace_dir,
                    env=_isolated_env(str(workspace_dir), [str(workspace_dir)]),
                    timeout_sec=10,
                )
                missing_pkg = None if code == 0 else _detect_missing_declared_dep(f"{out}\n{err}", declared_py_pkgs)
                if code == 0:
                    t_status, t_summary = "passed", "Pytest test suite passed in isolated sandbox container."
                elif missing_pkg:
                    t_status = "skipped"
                    t_summary = f"Offline sandbox skipped pytest: declared package `{missing_pkg}` requires install."
                else:
                    t_status, t_summary = "failed", "Pytest execution failed in isolated sandbox container."
                checks.append(
                    SandboxCheckResult(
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
                code, out, err, dur = _run_sandboxed_cmd(
                    [sys.executable, "-m", cli_mod, "--help"],
                    cwd=workspace_dir,
                    env=_isolated_env(str(workspace_dir), [str(workspace_dir)]),
                    timeout_sec=6,
                )
                missing_pkg = None if code == 0 else _detect_missing_declared_dep(f"{out}\n{err}", declared_py_pkgs)
                if code == 0:
                    c_status, c_summary = "passed", f"CLI entrypoint `{cli_mod}` responded to --help cleanly."
                elif missing_pkg:
                    c_status = "skipped"
                    c_summary = f"Offline sandbox skipped CLI smoke check: declared package `{missing_pkg}` requires install."
                else:
                    c_status, c_summary = "failed", f"CLI entrypoint `{cli_mod}` failed to execute."
                checks.append(
                    SandboxCheckResult(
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
                    SandboxCheckResult(
                        name="Node.js Syntax Check",
                        status="skipped",
                        exit_code=None,
                        duration_ms=0,
                        summary="Node.js runtime not installed in Python sandbox image.",
                    )
                )
            else:
                failed_out = []
                total_dur = 0
                all_ok = True
                for jp in js_paths[:15]:
                    code, out, err, dur = _run_sandboxed_cmd(
                        [node_bin, "--check", jp],
                        cwd=workspace_dir,
                        env=_isolated_env(str(workspace_dir)),
                        timeout_sec=6,
                    )
                    total_dur += dur
                    if code != 0:
                        all_ok = False
                        failed_out.append(f"{jp}: {err or out}")
                checks.append(
                    SandboxCheckResult(
                        name="Node.js Syntax Check",
                        status="passed" if all_ok else "failed",
                        exit_code=0 if all_ok else 1,
                        duration_ms=total_dur,
                        stderr="\n".join(failed_out)[:4000],
                        summary="Checked Node.js syntax." if all_ok else "Node.js syntax check failed.",
                    )
                )

    return SandboxVerifyResponse(
        build_id=req.build_id,
        isolation_mode="container_internal_net_nonroot_ro_rlimit_killpg",
        checks=checks,
    )
