"""BASE と HEAD の共通祖先から HEAD までに検査を弱めうる変更を Markdown で出力する。

既存のファイルを単位に比較する。移動や改名、条件変更の影響は人が判断する。
通知の必要がない場合だけ先頭行に clear を出す。未検査や検出があっても正常終了する。
"""

import json
import re
import shlex
import subprocess
import sys
from collections import Counter


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL)


def differences(base, head):
    ancestor = git("merge-base", base, head).decode().strip()
    raw = git("diff", "--raw", "--no-renames", "--no-abbrev", "-z", ancestor, head, "--")
    fields = iter(raw.split(b"\0")[:-1])
    for header, path in zip(fields, fields):
        _, _, old, new, status = header.decode().split()
        if status != "A":
            yield path.decode(errors="backslashreplace"), old, new


def blob(oid):
    if not oid.strip("0"):
        return None
    return git("cat-file", "blob", oid).decode()


def lint_setting(value):
    options = []
    if isinstance(value, list):
        options = value[1:]
        value = value[0]
    elif isinstance(value, dict):
        options = [value["options"]] if "options" in value else []
        value = value["level"]
    return {2: "error", 1: "warn", 0: "off"}.get(value, value), options


def lint_rules(source):
    if source is None:
        return {}
    config = json.loads(re.sub(r"(?m)^[ \t]*//.*$", "", source))
    settings = {}
    for block in [config, *config.get("overrides", [])]:
        files = sorted(block.get("files", block.get("includes", [])))
        scope = ", ".join(files) or "全体"
        for rule, value in block.get("rules", {}).items():
            settings[rule, scope] = lint_setting(value)
        groups = block.get("linter", {}).get("rules", {})
        for group, entries in groups.items():
            if isinstance(entries, dict):
                settings.update({(f"{group}.{k}", scope): lint_setting(v) for k, v in entries.items()})
    return settings


def stricter_limit(rule, before, after):
    if rule not in ("max-depth", "max-lines", "max-lines-per-function", "max-params"):
        return False
    single_argument = len(before) == 1 and len(after) == 1
    if not single_argument:
        return False
    old, new = before[0], after[0]
    object_limits = isinstance(old, dict) and isinstance(new, dict)
    if object_limits:
        if {**old, "max": None} != {**new, "max": None}:
            return False
        old, new = old.get("max"), new.get("max")
    numeric = type(old) is int and type(new) is int
    return numeric and new < old


def option_evidence(before, after):
    # 長い制限リストでも、共通の先頭部分で変更箇所が表示上限から押し出されないようにする。
    old, new = [json.dumps(values, ensure_ascii=False, sort_keys=True) for values in (before, after)]
    first = next((i for i, pair in enumerate(zip(old, new)) if pair[0] != pair[1]), 0)
    start = max(0, first - 30)
    prefix = "…" if start else ""
    excerpts = [prefix + value[start:start + 100] + ("…" if len(value) > start + 100 else "") for value in (old, new)]
    return " → ".join(excerpts)


def lint_changes(before, after):
    previous = lint_rules(before)
    current = lint_rules(after)
    for key, (old, before_options) in previous.items():
        new, after_options = current.get(key, (None, []))
        if old not in ("error", "warn"):
            continue
        rule, scope = key
        if old == new:
            changed = before_options != after_options and not stricter_limit(rule, before_options, after_options)
            if changed:
                yield "要確認", f"{rule} オプション変更 {option_evidence(before_options, after_options)} ({scope})"
            continue
        if new in ("off", "warn", "info"):
            yield "事実", f"{rule} {old} → {new} ({scope})"
        elif new != "error":
            yield "要確認", f"{rule} {old} の設定を削除または変更 ({scope})"
    error_scopes = {}
    for (rule, scope), (old, _) in previous.items():
        if old == "error":
            error_scopes.setdefault(rule, []).append(scope)
    added_overrides = {}
    for rule, scope in sorted(current.keys() - previous.keys()):
        new, _ = current[rule, scope]
        weaker_override = rule in error_scopes and new in ("warn", "off", "info")
        if weaker_override:
            added_overrides.setdefault(rule, []).append(f"{new} ({scope})")
    for rule, additions in added_overrides.items():
        scopes = ", ".join(error_scopes[rule])
        yield "要確認", f"{rule} 既存の error ({scopes}) と追加した {', '.join(additions)} の範囲が重なるか確認"


def blocks(lines):
    """同じ字下げのキーから次のキーまでを取り出す。フロー形式のマップは対象外。"""
    if not lines:
        raise ValueError
    level = len(lines[0]) - len(lines[0].lstrip())
    result = {}
    for line in lines:
        depth = len(line) - len(line.lstrip())
        if depth > level:
            body.append(line)
            continue
        name, colon, value = line.strip().partition(":")
        key = name.strip("'\"")
        invalid_sibling = not colon or depth != level or key in result
        if invalid_sibling:
            raise ValueError
        body = []
        result[key] = (value.strip(), body)
    return result


def workflow(source):
    if source is None:
        return {}, {}
    lines = [re.split(r"(?:^|\s)#", line, maxsplit=1)[0].rstrip() for line in source.splitlines()]
    root = blocks([line for line in lines if line and line != "---"])
    value, body = root["jobs"]
    jobs = {} if value == "{}" else blocks(body)
    return root, jobs


def condition_text(value, body):
    if value.startswith((">", "|")):
        value = ""
    return " ".join([value, *(line.strip() for line in body)]).strip()


def job_condition(job):
    return condition_text(*blocks(job[1]).get("if", ("", [])))


def pr_filters(root):
    value, body = root.get("on", ("", []))
    if value:
        if value.startswith("{"):
            raise ValueError
        return "" if "pull_request" in re.findall(r"\w+", value) else None
    events = blocks(body)
    if "pull_request" not in events:
        return None
    return condition_text(*events["pull_request"])


def ci_changes(before, after):
    old_root, old = workflow(before)
    new_root, new = workflow(after)
    if new_root:
        previous, current = pr_filters(old_root), pr_filters(new_root)
        trigger_removed = previous is not None and current is None
        filters_changed = previous is not None and current and previous != current
        if trigger_removed:
            yield "要確認", "pull_request トリガーを削除"
        elif filters_changed:
            yield "要確認", f"pull_request の実行条件を変更 {previous or '指定なし'} → {current}"
    for job in old:
        if job not in new:
            yield "要確認", f"{job} ジョブを削除"
            continue
        previous, current = job_condition(old[job]), job_condition(new[job])
        condition_changed = current and current != previous
        if condition_changed:
            yield "要確認", f"{job} if を変更 {previous or '条件なし'} → {current}"


def hook_commands(source):
    if source is None:
        return
    for event, groups in json.loads(source).get("hooks", {}).items():
        for group in groups:
            for hook in group["hooks"]:
                yield event, group.get("matcher", "*"), hook["command"]


def hook_changes(before, after):
    for event, matcher, command in sorted(set(hook_commands(before)) - set(hook_commands(after))):
        yield "要確認", f"{event} ({matcher}) の登録を解除 · {command}"


def run_check_command(line, lines):
    # コメント末尾のバックスラッシュは次の検査を継続行にしない。まずコメントを除いて分割する。
    while True:
        try:
            _, _, *command = shlex.split(line, comments=True)
            return shlex.join(command)
        except ValueError:
            if not line.endswith("\\"):
                raise
            continuation = next(lines, None)
            if continuation is None:
                raise
            line = line[:-1] + continuation


def push_commands(source):
    lines = iter((source or "").splitlines())
    for line in lines:
        if re.match(r"\s*run_check\s", line):
            yield run_check_command(line, lines)


def push_changes(before, after):
    for command in sorted(set(push_commands(before)) - set(push_commands(after))):
        yield "要確認", f"run_check から削除 · {command}"


def test_names(source):
    # 式の先頭の / と除算を区別する。正規表現中の引用符や文字クラス中の / で読み取りをずらさない。
    tokens = re.compile(
        r"//[^\n]*|/\*[\s\S]*?\*/"
        r"|(?:^|(?<=[=(:,!&|?;>{\[])|\breturn)[ \t]*/(?![/*])"
        r"(?:\\[^\r\n]|\[(?:\\[^\r\n]|[^\]\\\r\n])*\]|[^/\\\[\r\n])+/[a-z]*"
        r"""|(["'])(?:\\[\s\S]|(?!\1)[^\\\r\n])*\1|`(?:\\[\s\S]|[^\\`])*`"""
        r"""|(?P<ambiguous>["'`])"""
        r"|(?P<call>^[ \t]*(?:test|it)\s*(?=[.(]))", re.MULTILINE
    )
    literal = re.compile(r"""(\.skip\s*)?\(\s*(["'`])((?:\\.|(?!\2)[^\\\r\n])*)\2\s*,""")
    active, skipped = Counter(), Counter()
    incomplete = False
    for call in tokens.finditer(source or ""):
        if call["ambiguous"]:
            incomplete = True
            continue
        if not call["call"]:
            continue
        match = literal.match(source, call.end())
        non_static_name = not match or (match[2] == "`" and "${" in match[3])
        if non_static_name:
            incomplete = True
            continue
        names = skipped if match[1] else active
        names[match[3]] += 1
    return active, skipped, incomplete


def vitest_changes(before, after):
    active, skipped, unknown = test_names(before)
    current, ignored, unsupported = test_names(after)
    incomplete = unknown or unsupported
    if incomplete:
        yield "未検査", "test / it の静的な名前または引用符の範囲を判定できませんでした"
    missing = active - current
    disabled = ignored - skipped
    for name in missing & disabled:
        yield "事実", f"{name} を skip に変更"
    for name in missing - disabled:
        yield "要確認", f"{name} テストを削除"


def detector(path):
    if re.search(r"(?:^|/)__tests__/.*\.test\.tsx?\Z", path, re.DOTALL):
        return vitest_changes
    if path == "harness/githooks/pre-push":
        return push_changes
    if path == ".claude/settings.json":
        return hook_changes
    if re.fullmatch(r"\.github/workflows/[^/]+\.ya?ml", path):
        return ci_changes
    if path in (".oxlintrc.json", "biome.json"):
        return lint_changes
    return None


def findings(base, head):
    for path, old, new in differences(base, head):
        analyze = detector(path)
        if not analyze:
            continue
        try:
            for kind, evidence in analyze(blob(old), blob(new)):
                yield kind, path, evidence
        except (ValueError, TypeError, KeyError, AttributeError, IndexError, subprocess.CalledProcessError):
            yield "未検査", path, "ファイルを取得または解析できませんでした"


def inline(value):
    # 改行やバッククォートを含むファイル名も一つのコードスパンに収める。
    escaped = "".join(c if c.isprintable() else ascii(c)[1:-1] for c in value).replace("`", r"\u0060")
    if len(escaped) > 360:
        escaped = escaped[:360] + "…（省略）"
    return "`" + escaped + "`"


def main(base, head):
    try:
        results = list(findings(base, head))
    except subprocess.CalledProcessError:
        results = [("未検査", "Git", "比較元または対象の履歴を取得できませんでした")]
    if not results:
        print("<!-- check-weakening: clear -->")
    print("## 検査の変更" if results else "## 検査の変更 — 対象範囲で該当なし")
    print(f"対象 {inline(head)}。事実は設定や宣言の変更、要確認は移動や代替も考えられる候補です。\n")
    for kind, path, evidence in results[:50]:
        print(f"- **{kind}** {inline(path)} · {inline(evidence)}")
    if len(results) > 50:
        print(f"\nほか {len(results) - 50} 件を省略しました。")
    print("\n検出範囲は oxlint・Biome の明示ルール、CI のジョブと if・pull_request 条件、"
          "Claude のコマンド登録、pre-push の run_check（バックスラッシュによる行継続を含む）、__tests__ の静的な test / it 宣言です。"
          "任意の YAML、条件式の意味、コマンド内部、動的なテスト、アサーションの減少、Rust・E2E は判定しません。")


if __name__ == "__main__":
    main(*sys.argv[1:])
