#!/usr/bin/env python3
"""Claude が自リポジトリの Issue へ送るコメントの先頭 2 行を検査する。

対象と限界は issue-comment-format.md を参照する。Bash の字句分割・本文の読み出しは
issue-flow-kind-violations.py と共有する。REST の issues 経路は PR の会話にも使われるため、
書式が合わない候補に限り GitHub REST の読み取りで行き先を確かめる。
"""

import http.client
import importlib.util
import json
import os
import re
import subprocess
import sys
import urllib.request
from enum import Enum, auto
from pathlib import Path
from typing import Literal, NamedTuple
from urllib.parse import urlsplit

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location(
    "issue_flow_kind_violations", Path(__file__).with_name("issue-flow-kind-violations.py")
)
lexer = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(lexer)

HEADINGS = {
    "## 着手": None,
    "## 報告（フェーズ <N>）": r"[1-8]",
    "## 計画 v<N>": r"[1-9][0-9]*",
    "## 判断待ち（フェーズ <N>）": r"[1-8]",
    "## 判断の結果": None,
    "## 検証の採否（フェーズ <4|6>）": r"[46]",
    "## 中断": None,
    "## 申し送り": None,
}
SESSION_PREFIX = "セッション: "
REPOSITORY = re.compile(r"([A-Za-z0-9-]+)/([A-Za-z0-9_.-]+)")
NUMBER = r"[1-9][0-9]{0,19}"
API_BASE = "https://api.github.com/repos/"
LOOKUP_TIMEOUT = 8
LOOKUP_BYTES = 1024 * 1024
MCP_ADD = "mcp__github__add_issue_comment"
MCP_UPDATE = "mcp__github__update_issue_comment"
ISSUE_COMMENT_FLAGS = lexer.FlagSpec(
    names={
        "-b": "body", "--body": "body", "-F": "body-file", "--body-file": "body-file",
        "-R": "repo", "--repo": "repo", "-w": "web", "--web": "web",
        "-e": "editor", "--editor": "editor", "--delete-last": "delete-last",
    },
    valued=frozenset({"body", "body-file", "repo"}),
)


class Target(NamedTuple):
    """宛先の Issue 番号か、編集するコメントの ID。"""

    kind: Literal["issue", "comment"]
    number: str


class Comment(NamedTuple):
    """検査対象と確定した呼び出しから取り出した宛先と本文。"""

    target: Target
    body: str | lexer.Unreadable | None


class Remote(NamedTuple):
    """ローカルの Git remote が指すホストとリポジトリ。"""

    host: str
    repo: str


class Destination(Enum):
    ISSUE = auto()
    PR = auto()
    UNKNOWN = auto()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """固定した API の宛先以外へ照会を転送しない。"""

    def redirect_request(self, *_args, **_kwargs):
        return None


def repository_name(value: str) -> str | None:
    """GitHub の owner/repo を照会に使える形にする。"""
    match = REPOSITORY.fullmatch(value)
    if not match or match[2] in {".", ".."}:
        return None
    return value.lower()


def remote_location(origin_url: str) -> Remote | None:
    """Git remote の HTTPS/SSH URL または SCP 形式からホストと repo を取る。"""
    scp = re.fullmatch(r"(?:[^@:/]+@)?([A-Za-z0-9.-]+):([^/].*)", origin_url)
    if scp is not None:
        repo = repository_name(scp[2].rstrip("/").removesuffix(".git"))
        return Remote(scp[1].lower(), repo) if repo else None
    try:
        origin = urlsplit(origin_url)
    except ValueError:
        return None
    if origin.scheme not in {"https", "http", "ssh", "git"} or origin.hostname is None:
        return None
    repo = repository_name(origin.path.strip("/").removesuffix(".git"))
    return Remote(origin.hostname, repo) if repo else None


def cwd_remote(cwd: str) -> Remote | None:
    """フックの cwd の Git origin を読む。失敗時は暗黙のリポジトリを推測しない。"""
    try:
        result = subprocess.run(
            ["git", "remote", "get-url", "origin"],
            cwd=cwd,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            timeout=1,
            check=False,
        )
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None
    return remote_location(result.stdout.strip()) if result.returncode == 0 else None


def numeric_github_id(value: object) -> str | None:
    """正の数字の Issue 番号またはコメント ID だけを使う。"""
    if not isinstance(value, (str, int)):
        return None
    number = str(value)
    return number if re.fullmatch(NUMBER, number) else None


def valid_heading(line: str) -> bool:
    """8 種類の見出しのいずれかと完全一致するか。"""
    for heading, pattern in HEADINGS.items():
        if pattern is None and line == heading:
            return True
        if pattern is not None:
            prefix, _, placeholder = heading.partition("<")
            suffix = placeholder.partition(">")[2]
            if re.fullmatch(re.escape(prefix) + pattern + re.escape(suffix), line):
                return True
    return False


def valid_session_line(line: str) -> bool:
    """指定の接頭辞と、ホストを持つ裸の HTTP(S) URL か。"""
    if not line.startswith(SESSION_PREFIX):
        return False
    url = line[len(SESSION_PREFIX):]
    if any(char.isspace() or ord(char) < 32 or char in '<>\\' for char in url):
        return False
    try:
        parsed = urlsplit(url)
        _ = parsed.port  # 数値でないポートなど、urlsplit が保留する検査を行う。
        return parsed.scheme in {"http", "https"} and bool(parsed.hostname)
    except ValueError:
        return False


def valid_header(body: str | lexer.Unreadable | None) -> bool:
    """最初の 2 行だけを見る。LF と CRLF の両方を同じ書式として扱う。"""
    if not isinstance(body, str):
        return False
    lines = body.split("\n", maxsplit=2)
    if len(lines) < 2 or any(lexer.UNSETTLED in line for line in lines[:2]):
        return False
    return valid_heading(lines[0].removesuffix("\r")) and valid_session_line(lines[1].removesuffix("\r"))


def api_object(url: str) -> dict | None:
    """自リポジトリの既知の経路を認証情報なしで 1 回照会する。"""
    request = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json"}, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=LOOKUP_TIMEOUT) as response:
            raw = response.read(LOOKUP_BYTES + 1)
        payload = json.loads(raw) if len(raw) <= LOOKUP_BYTES else None
    except (OSError, ValueError, http.client.HTTPException):
        return None
    return payload if isinstance(payload, dict) else None


def lookup_comment_destination(repo: str, target: Target) -> Destination:
    """共有経路の実体を確認する。コメントの応答からは同一 repo の Issue 番号だけを取る。"""
    base = API_BASE + repo + "/issues"
    number = target.number
    if target.kind == "comment":
        comment = api_object(f"{base}/comments/{number}")
        issue_url = (comment or {}).get("issue_url")
        match = re.fullmatch(re.escape(base) + rf"/({NUMBER})", issue_url, re.IGNORECASE) if isinstance(issue_url, str) else None
        if match is None:
            return Destination.UNKNOWN
        number = match[1]
    issue = api_object(f"{base}/{number}")
    if issue is None or str(issue.get("number")) != number:
        return Destination.UNKNOWN
    return Destination.PR if "pull_request" in issue else Destination.ISSUE


def violation(repo: str, comment: Comment) -> str | None:
    """正しい書式と確認済みの PR は通し、Issue と確認不能は理由を分けて止める。"""
    if valid_header(comment.body):
        return None
    kind = lookup_comment_destination(repo, comment.target)
    if kind is Destination.PR:
        return None
    if kind is Destination.UNKNOWN:
        return "共有経路の宛先が Issue か PR か公開 API で確認できませんでした。PR 宛なら gh pr comment など、PR 専用の経路を使ってください。"
    return "Issue コメントの先頭 2 行が指定の書式になっていません。"


def mcp_comment(tool_name: str, payload: dict, repo: str) -> Comment | None:
    """MCP の投稿・本文編集を取り出す。リアクションは対象にしない。"""
    owner, name = payload.get("owner"), payload.get("repo")
    if not isinstance(owner, str) or not isinstance(name, str) or repository_name(f"{owner}/{name}") != repo:
        return None
    body = payload.get("body")
    is_reaction = tool_name == MCP_ADD and bool(payload.get("reaction"))
    if not isinstance(body, str) or is_reaction:
        return None
    kind, key = ("issue", "issue_number") if tool_name == MCP_ADD else ("comment", "comment_id")
    number = numeric_github_id(payload.get(key))
    if number is None:
        return None
    return Comment(Target(kind, number), body)


def last_flag(flags: list[tuple[str, str]], name: str) -> str | None:
    """gh の同じフラグは最後に渡した値を使う。"""
    return next((value for flag, value in reversed(flags) if flag == name), None)


def gh_setting(env: dict[str, str], name: str) -> str:
    """このコマンドに付いた代入が無ければ、継承された設定を読む。"""
    return env.get(name, os.environ.get(name, ""))


def selected_repository(value: str, host: str, remote: Remote | None) -> tuple[str, str | None]:
    """[HOST/]OWNER/REPO の指定を、既定のホスト・リポジトリより優先する。"""
    host = (host or (remote.host if remote else "github.com")).lower()
    if not value:
        return host, (remote.repo if remote is not None and host == remote.host else None)
    if value.count("/") == 2:
        host, _, value = value.partition("/")
    return host.lower(), repository_name(value)


def issue_comment_target(
    argument: str, flags: list[tuple[str, str]], env: dict[str, str], repo: str | None, remote: Remote | None
) -> Target | None:
    """明示の URL、無ければ -R や GH_REPO の宛先が自リポジトリの Issue 形式かを確かめる。"""
    number = numeric_github_id(argument)
    if number is not None:
        selector = last_flag(flags, "repo") or gh_setting(env, "GH_REPO")
        host = gh_setting(env, "GH_HOST")
        return Target("issue", number) if selected_repository(selector, host, remote) == ("github.com", repo) else None
    try:
        url = urlsplit(argument)
    except ValueError:
        return None
    if url.scheme not in {"http", "https"} or url.hostname != "github.com":
        return None
    # /pull/<番号> を明示していれば共有経路でも PR と分かるので照会しない。
    match = re.fullmatch(rf"/([^/]+/[^/]+)/issues/({NUMBER})/?", url.path)
    if match is None or repository_name(match[1]) != repo:
        return None
    return Target("issue", match[2])


def cli_issue_comment(
    env: dict[str, str], segment: lexer.Segment, args: tuple[str, ...], context: lexer.Context, remote: Remote | None
) -> Comment | None:
    """gh issue comment の投稿・編集を取り出す。画面で書く経路と削除は対象外。"""
    flags = lexer.parse_flags(args, ISSUE_COMMENT_FLAGS)
    positionals = [value for name, value in flags if name == ""]
    if len(positionals) != 2 or positionals[0] != "comment":
        return None
    if any(last_flag(flags, name) in lexer.PFLAG_TRUE_VALUES for name in ("web", "delete-last")):
        return None
    target = issue_comment_target(positionals[1], flags, env, context.self_repo, remote)
    if target is None:
        return None
    if last_flag(flags, "editor") in lexer.PFLAG_TRUE_VALUES:
        return Comment(target, None)  # 起動したエディタで後から決まる本文は検査できない。
    bodies = lexer.sent_issue_body(
        [value for name, value in flags if name == "body"],
        [value for name, value in flags if name == "body-file"],
        segment, context,
    )
    return Comment(target, bodies[0] if bodies else None)


def api_comment_target(endpoint: str, method: str, host: str, base_repo: str | None, repo: str) -> Target | None:
    """gh api の Issue コメント投稿・編集の経路を、自リポジトリ分だけ取り出す。"""
    if host != "github.com":
        return None
    path = endpoint.partition("?")[0]
    suffix, kind = (rf"({NUMBER})/comments", "issue") if method == "POST" else (rf"comments/({NUMBER})", "comment")
    match = re.fullmatch(rf"/?repos/([^/]+/[^/]+)/issues/{suffix}/?", path)
    if match is None:
        return None
    repository = match[1]
    if base_repo:
        owner, name = base_repo.split("/")
        for placeholder, value in (("{owner}", owner), (":owner", owner), ("{repo}", name), (":repo", name)):
            repository = repository.replace(placeholder, value)
    return Target(kind, match[2]) if repository_name(repository) == repo else None


def api_body(
    flags: list[tuple[str, str]], segment: lexer.Segment, context: lexer.Context
) -> str | lexer.Unreadable | None:
    """--input があればそこから本文を取り、無ければフィールドを読む。"""
    path = last_flag(flags, "input")
    if not path:
        _, bodies = lexer.api_fields(flags, segment, context)
        return bodies[0] if bodies else None
    raw = lexer.stdin_body(segment, "--input -") if path == "-" else lexer.read_body_file(path, context)
    if not isinstance(raw, str):
        return None
    try:
        payload = json.loads(raw)
    except ValueError:
        return None
    body = payload.get("body") if isinstance(payload, dict) else None
    return body if isinstance(body, str) else None


def cli_api_comment(
    env: dict[str, str], segment: lexer.Segment, args: tuple[str, ...], context: lexer.Context, remote: Remote | None
) -> Comment | None:
    """自リポジトリ宛の共有 REST 経路から宛先と送信される本文を取り出す。"""
    flags = lexer.parse_flags(args, lexer.API_FLAGS)
    endpoint = next((value for name, value in flags if name == ""), "")
    sends_body = any(name in lexer.API_BODY_FLAGS for name, _ in flags)
    method = (last_flag(flags, "method") or ("POST" if sends_body else "GET")).upper()
    if method not in {"POST", "PATCH"}:
        return None
    # API のホストは認証側で決まり、Git の origin や GH_REPO のホストとは独立する。
    host = last_flag(flags, "hostname") or gh_setting(env, "GH_HOST")
    base_host, base_repo = selected_repository(gh_setting(env, "GH_REPO"), "", remote)
    has_non_public_context = base_host != "github.com" or (remote is not None and remote.host != "github.com")
    if not host and has_non_public_context:
        return None  # 複数のホストがありうる環境の認証設定までは調べない。
    host = (host or "github.com").lower()
    target = api_comment_target(endpoint, method, host, base_repo, context.self_repo)
    return Comment(target, api_body(flags, segment, context)) if target else None


def bash_comments(command: str, context: lexer.Context, remote: Remote | None) -> list[Comment]:
    """既存の字句分割を使い、引用の中ではなく実際に走るコマンドを読む。"""
    scanned = lexer.scan(command)
    if isinstance(scanned, lexer.Unreadable):
        return []
    tokens = lexer.split_tokens(scanned.text)
    if isinstance(tokens, lexer.Unreadable):
        return []
    comments = []
    for segment in lexer.split_segments(tokens, scanned.bodies):
        env, words = lexer.split_command_prefixes(segment.words)
        if words[:1] == ("cd",) or words[:2] == ("builtin", "cd"):
            # 移動先の origin や相対本文ファイルを、移動前の cwd から読まない。
            # コマンド置換も前後の位置を確定できないので、ここでは読まない。
            return comments
        read_comment = {("gh", "issue"): cli_issue_comment, ("gh", "api"): cli_api_comment}.get(words[:2])
        if read_comment is not None:
            comment = read_comment(env, segment, words[2:], context, remote)
            if comment is not None:
                comments.append(comment)
        context = lexer.remember_written(segment, context)
    for nested in scanned.nested:
        comments.extend(bash_comments(nested, context, remote))
    return comments


def findings(hook_input: dict, repo: str) -> list[str]:
    """実際の投稿候補だけを検査する。"""
    tool, payload = hook_input.get("tool_name"), hook_input.get("tool_input")
    if not isinstance(payload, dict):
        return []
    if tool in (MCP_ADD, MCP_UPDATE):
        comment = mcp_comment(tool, payload, repo)
        message = violation(repo, comment) if comment is not None else None
        return [message] if message else []
    command = payload.get("command")
    if tool == "Bash" and isinstance(command, str):
        context = lexer.context_for(hook_input, "")._replace(self_repo=repo)
        remote = cwd_remote(context.base_dir)
        return [message for comment in bash_comments(command, context, remote) if (message := violation(repo, comment))]
    return []


def main() -> int:
    """標準入力の PreToolUse JSON を検査する。違反なし 0、違反 1、入力不正 2。"""
    args = sys.argv[1:]
    if len(args) != 2 or args[0] != "--origin-url":
        return 2
    try:
        hook_input = json.load(sys.stdin)
    except (ValueError, UnicodeError):
        return 2
    if not isinstance(hook_input, dict):
        return 2
    origin = remote_location(args[1])
    if origin is None or origin.host != "github.com":
        return 0
    urllib.request.install_opener(urllib.request.build_opener(NoRedirect()))
    messages = findings(hook_input, origin.repo)
    if not messages:
        return 0
    for message in dict.fromkeys(messages):
        print(f"[issue-comment-format] {message}")
    guidance = "\n".join(f"- {heading}" for heading in HEADINGS)
    print(f"\n1 行目を次の見出しのいずれか、2 行目を {SESSION_PREFIX}<URL> にしてください。\n{guidance}")
    print("\n書式と本文の説明: implementation-flow の issue-comment-format.md")
    return 1


if __name__ == "__main__":
    sys.exit(main())
