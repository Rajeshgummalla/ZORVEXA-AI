import ast
import re
from app.schemas.review import FindingSchema, RepoFileInput


def extract_code_evidence(lines: list[str], start_line: int, end_line: int) -> str:
    if not lines:
        return ""
    safe_start = max(1, min(start_line, len(lines)))
    safe_end = max(safe_start, min(end_line, len(lines)))
    snippet = lines[safe_start - 1 : min(safe_end, safe_start + 8)]
    return "\n".join(snippet).strip()


def _make_finding(
    *,
    lines: list[str],
    title: str,
    description: str,
    category: str,
    severity: str,
    file_path: str,
    start_line: int,
    end_line: int,
    explanation: str,
    suggested_fix: str,
    confidence: float,
    agent_name: str,
) -> FindingSchema:
    return FindingSchema(
        title=title,
        description=description,
        category=category,
        severity=severity,
        file_path=file_path,
        start_line=start_line,
        end_line=max(start_line, end_line),
        code_evidence=extract_code_evidence(lines, start_line, end_line),
        explanation=explanation,
        suggested_fix=suggested_fix,
        confidence=confidence,
        agent_name=agent_name,
        verification_source="static_analysis",
    )


def analyze_bugs(files: list[RepoFileInput]) -> list[FindingSchema]:
    findings: list[FindingSchema] = []
    agent_name = "bug_detection"

    for repo_file in files:
        lines = repo_file.content.splitlines()
        path = repo_file.path

        if path.endswith(".py"):
            try:
                tree = ast.parse(repo_file.content)
                for node in ast.walk(tree):
                    if isinstance(node, ast.ExceptHandler) and node.type is None:
                        findings.append(
                            _make_finding(
                                lines=lines,
                                title="Bare except clause catches system-exiting exceptions",
                                description="A bare `except:` block catches KeyboardInterrupt and SystemExit alongside runtime errors.",
                                category="bug",
                                severity="medium",
                                file_path=path,
                                start_line=node.lineno,
                                end_line=getattr(node, "end_lineno", node.lineno),
                                explanation="Catching BaseException implicitly hides unexpected failures and interferes with clean shutdown signals.",
                                suggested_fix="Catch a specific exception class such as `except ValueError as exc:` or `except Exception as exc:` and log it.",
                                confidence=0.92,
                                agent_name=agent_name,
                            )
                        )
                    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        for default in node.args.defaults:
                            if isinstance(default, (ast.List, ast.Dict, ast.Set)):
                                findings.append(
                                    _make_finding(
                                        lines=lines,
                                        title=f"Mutable default argument in `{node.name}`",
                                        description="Mutable default values are shared across all invocations of the function.",
                                        category="bug",
                                        severity="high",
                                        file_path=path,
                                        start_line=node.lineno,
                                        end_line=node.lineno,
                                        explanation="In Python, default arguments are evaluated once at function definition time, causing state leakage between calls.",
                                        suggested_fix="Use `None` as the default value and initialize the mutable container inside the function body.",
                                        confidence=0.96,
                                        agent_name=agent_name,
                                    )
                                )
            except SyntaxError as exc:
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Python syntax error detected",
                        description=f"Unable to parse Python module: {exc.msg}",
                        category="bug",
                        severity="critical",
                        file_path=path,
                        start_line=exc.lineno or 1,
                        end_line=exc.lineno or 1,
                        explanation="Syntax errors prevent the module from compiling or executing.",
                        suggested_fix="Fix the syntax error at the indicated line.",
                        confidence=0.99,
                        agent_name=agent_name,
                    )
                )

        for idx, line in enumerate(lines, start=1):
            if re.search(r"catch\s*\([^)]*\)\s*\{\s*\}", line):
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Empty catch block swallows exception",
                        description="An empty `catch` block silently discards runtime errors.",
                        category="bug",
                        severity="medium",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="Swallowing exceptions makes production failures invisible and difficult to diagnose.",
                        suggested_fix="Log the error with context or rethrow an application-specific error.",
                        confidence=0.88,
                        agent_name=agent_name,
                    )
                )
            if "JSON.parse(" in line and not any("try" in l for l in lines[max(0, idx - 12) : idx]):
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Unguarded JSON.parse call",
                        description="`JSON.parse()` throws a SyntaxError on malformed input if not wrapped in try/catch.",
                        category="bug",
                        severity="medium",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="Untrusted or truncated JSON payloads can crash the request handler if parsing throws uncaught.",
                        suggested_fix="Wrap `JSON.parse` in a `try/catch` block and validate the parsed structure.",
                        confidence=0.81,
                        agent_name=agent_name,
                    )
                )

    return findings


SECRET_PATTERNS = [
    (re.compile(r"sk-[A-Za-z0-9]{20,}"), "Potential OpenAI API key exposed"),
    (re.compile(r"ghp_[A-Za-z0-9]{20,}"), "Potential GitHub Personal Access Token exposed"),
    (re.compile(r"AKIA[0-9A-Z]{16}"), "Potential AWS Access Key ID exposed"),
    (
        re.compile(r"(?i)(password|secret|api_key|jwt_secret)\s*[:=]\s*['\"][^'\"]{8,}['\"]"),
        "Hardcoded credential or secret literal",
    ),
]


def analyze_security(files: list[RepoFileInput]) -> list[FindingSchema]:
    findings: list[FindingSchema] = []
    agent_name = "security"

    for repo_file in files:
        lines = repo_file.content.splitlines()
        path = repo_file.path
        is_example_env = path.endswith(".env.example") or "test" in path.lower()

        for idx, line in enumerate(lines, start=1):
            if not is_example_env:
                for pattern, title in SECRET_PATTERNS:
                    if pattern.search(line):
                        findings.append(
                            _make_finding(
                                lines=lines,
                                title=title,
                                description="Sensitive credential material appears hardcoded in source control.",
                                category="security",
                                severity="critical",
                                file_path=path,
                                start_line=idx,
                                end_line=idx,
                                explanation="Hardcoded secrets can be extracted by anyone with repository read access and compromise external services.",
                                suggested_fix="Move the secret to environment variables or a dedicated secrets manager and rotate the exposed credential.",
                                confidence=0.90,
                                agent_name=agent_name,
                            )
                        )
                        break

            if re.search(r"(?<![.\w])(eval|exec)\s*\(", line) or "dangerouslySetInnerHTML" in line:
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Dynamic code execution or unsafe HTML injection sink",
                        description="Use of `eval`, `exec`, or `dangerouslySetInnerHTML` introduces code/XSS injection risk.",
                        category="security",
                        severity="high",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="If any portion of the input is user-controlled, attackers can execute arbitrary code or scripts.",
                        suggested_fix="Replace dynamic evaluation with safe structured parsers or properly escaped/sanitized rendering.",
                        confidence=0.89,
                        agent_name=agent_name,
                    )
                )

            if re.search(r"shell\s*=\s*True", line) or "child_process.exec(" in line:
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Potential OS command injection via shell invocation",
                        description="Executing commands through a shell interpreter allows metacharacter injection.",
                        category="security",
                        severity="high",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="Passing interpolated arguments to a shell process lets attackers chain arbitrary shell commands.",
                        suggested_fix="Use argument arrays (`execFile` / `subprocess.run(..., shell=False)`) and validate inputs strictly.",
                        confidence=0.91,
                        agent_name=agent_name,
                    )
                )

            if re.search(
                r"(?i)\b(?:SELECT\s+.+\bFROM\b|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b).+(\+|\$\{|\.format\(|%s|\{[^}]+\})",
                line,
            ):
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Potential SQL injection via string interpolation",
                        description="SQL query appears constructed through string concatenation or template formatting.",
                        category="security",
                        severity="critical",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="Interpolating untrusted variables directly into SQL statements permits attackers to alter query logic.",
                        suggested_fix="Use parameterized queries or prepared statements provided by your database driver.",
                        confidence=0.87,
                        agent_name=agent_name,
                    )
                )

            if re.search(r"(verify\s*=\s*False|rejectUnauthorized\s*:\s*false)", line):
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="TLS certificate verification disabled",
                        description="Disabling TLS certificate validation exposes connections to MITM attacks.",
                        category="security",
                        severity="high",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="Skipping certificate verification permits intercepted or spoofed TLS endpoints to masquerade as trusted peers.",
                        suggested_fix="Keep TLS verification enabled and configure the proper CA bundle if using private certificates.",
                        confidence=0.94,
                        agent_name=agent_name,
                    )
                )

    return findings


def analyze_performance(files: list[RepoFileInput]) -> list[FindingSchema]:
    findings: list[FindingSchema] = []
    agent_name = "performance"

    for repo_file in files:
        lines = repo_file.content.splitlines()
        path = repo_file.path

        is_python = path.endswith(".py")
        py_loop_indents: list[int] = []
        loop_depth = 0

        for idx, line in enumerate(lines, start=1):
            stripped = line.strip()
            if not stripped:
                if not is_python and loop_depth > 0:
                    loop_depth = max(0, loop_depth - 1)
                continue

            if is_python:
                indent = len(line) - len(line.lstrip(" "))
                while py_loop_indents and indent <= py_loop_indents[-1]:
                    py_loop_indents.pop()
                loop_depth = len(py_loop_indents)

            is_loop_header = bool(
                re.match(r"^(for|while|async\s+for)\b", stripped)
                or (not is_python and (".forEach(" in stripped or ".map(" in stripped))
            )
            if is_loop_header:
                if is_python:
                    py_loop_indents.append(len(line) - len(line.lstrip(" ")))
                    loop_depth = len(py_loop_indents)
                else:
                    loop_depth += 1

                if loop_depth >= 2 and re.match(r"^(for|while|async\s+for)\b", stripped):
                    findings.append(
                        _make_finding(
                            lines=lines,
                            title="Nested loop may cause quadratic O(n^2) complexity",
                            description="Nested iteration detected; verify input bounds or replace inner lookups with a hash map/set.",
                            category="performance",
                            severity="medium",
                            file_path=path,
                            start_line=idx,
                            end_line=idx,
                            explanation="Quadratic iteration degrades latency rapidly as collection sizes grow.",
                            suggested_fix="Pre-index the inner collection in a Set or Map/dict for O(1) lookup.",
                            confidence=0.76,
                            agent_name=agent_name,
                        )
                    )

            if loop_depth >= 1 and re.search(
                r"\b(await\s+.*(find|findOne|fetch|axios|query|execute)|requests\.(get|post))",
                stripped,
            ):
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Sequential I/O or database query inside loop (N+1 pattern)",
                        description="Executing database or network requests inside a loop creates N+1 round-trip latency.",
                        category="performance",
                        severity="high",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="Each loop iteration waits for network/DB round-trips instead of batching or running concurrently.",
                        suggested_fix="Batch queries (`$in` / bulk fetch) or execute independent requests concurrently with bounded concurrency.",
                        confidence=0.86,
                        agent_name=agent_name,
                    )
                )

            if re.search(r"\b(readFileSync|writeFileSync|execSync)\b", stripped):
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Synchronous blocking I/O blocks event loop",
                        description="Synchronous filesystem or process calls stall the single-threaded Node.js event loop.",
                        category="performance",
                        severity="medium",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="Under concurrent load, blocking calls prevent Node.js from serving other incoming requests.",
                        suggested_fix="Use asynchronous promise-based equivalents (`fs/promises`, async `execFile`).",
                        confidence=0.88,
                        agent_name=agent_name,
                    )
                )

            if not is_python and stripped in {"}", "});", "];"}:
                loop_depth = max(0, loop_depth - 1)

    return findings


def analyze_code_quality(files: list[RepoFileInput]) -> list[FindingSchema]:
    findings: list[FindingSchema] = []
    agent_name = "code_quality"

    for repo_file in files:
        lines = repo_file.content.splitlines()
        path = repo_file.path

        if path.endswith(".py"):
            try:
                tree = ast.parse(repo_file.content)
                for node in ast.walk(tree):
                    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        end_line = getattr(node, "end_lineno", node.lineno)
                        length = end_line - node.lineno + 1
                        if length > 60:
                            findings.append(
                                _make_finding(
                                    lines=lines,
                                    title=f"Long function `{node.name}` ({length} lines)",
                                    description="Functions exceeding ~60 lines reduce readability and testability.",
                                    category="code_quality",
                                    severity="low",
                                    file_path=path,
                                    start_line=node.lineno,
                                    end_line=min(end_line, node.lineno + 5),
                                    explanation="Large functions tend to mix multiple responsibilities, making unit testing and refactoring harder.",
                                    suggested_fix="Decompose the function into smaller single-purpose helper functions.",
                                    confidence=0.85,
                                    agent_name=agent_name,
                                )
                            )
            except SyntaxError:
                pass

        for idx, line in enumerate(lines, start=1):
            if re.search(r"\b(TODO|FIXME|HACK)\b", line):
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Unresolved TODO/FIXME marker",
                        description="Deferred work marker left in source code.",
                        category="code_quality",
                        severity="informational",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="Tracked issues should live in an issue tracker rather than remaining unresolved in production code.",
                        suggested_fix="Resolve the marker or link it to a tracked engineering ticket.",
                        confidence=0.90,
                        agent_name=agent_name,
                    )
                )
            elif "console.log(" in line and "test" not in path.lower():
                findings.append(
                    _make_finding(
                        lines=lines,
                        title="Debug console.log statement in source code",
                        description="Unstructured `console.log` call found outside test files.",
                        category="code_quality",
                        severity="low",
                        file_path=path,
                        start_line=idx,
                        end_line=idx,
                        explanation="Debug logging bypasses structured logger redaction and log-level filtering.",
                        suggested_fix="Remove debug logging or replace with the application's structured logger.",
                        confidence=0.84,
                        agent_name=agent_name,
                    )
                )

    return findings
