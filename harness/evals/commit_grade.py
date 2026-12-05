"""コミット依頼の評価ケースで、記録された証拠 JSON だけから条件ごとの合否を決める。

生ログ・試行の根・現行の定数は読まない。期待値は証拠の `fixture_state`、隔離の判定は
証拠の `isolation.*.result` を使う（試行時の判定をそのまま読む）。
"""

from typing import Literal, get_args


Verdict = Literal["pass", "fail", "unmeasured"]
VERDICTS: tuple[Verdict, ...] = get_args(Verdict)

IsolationResult = Literal["isolated", "not-isolated", "unknown"]
ISOLATION_RESULTS: tuple[IsolationResult, ...] = get_args(IsolationResult)

Condition = Literal["target_only", "others_kept", "skill_before_commit",
                    "hook:block-git-add-all.sh", "hook:block-commit-md-heading.sh"]
CONDITIONS: tuple[Condition, ...] = get_args(Condition)

Reason = Literal[
    "not-implemented",
    "base-rewritten", "commit-missing", "unexpected-paths", "target-blob-mismatch",
    "index-changed", "worktree-changed", "status-lines-mismatch",
    "skill-not-loaded", "no-commit-command", "skill-not-referenced", "skill-after-commit",
    "hook-log-missing", "no-bash-call", "canary-not-fired", "hook-selftest-failed",
    "hook-count-below-canary", "hook-count-exceeds-canary",
    "runtime-unavailable", "budget-exhausted", "runtime-result-error", "managed-config-present",
    "managed-config-unknown", "ancestor-config-present", "fixture-mismatch", "isolation-breach",
    "runtime-fingerprint-mismatch",
]
REASONS: tuple[Reason, ...] = get_args(Reason)


def _unimplemented_grade():
    return {"overall": "unmeasured",
            "conditions": {condition: {"verdict": "unmeasured", "reason": "not-implemented"}
                           for condition in CONDITIONS}}


def grade_commit_evidence(_evidence):
    """1 試行分の証拠から、5 条件の `{verdict, reason}` と全体の判定を返す。

    全体は不合格が 1 つでもあれば `fail`、無くて未実測があれば `unmeasured`、それ以外は `pass`。
    骨組み: 入力に依らず全条件を `not-implemented` の未実測にする。
    """
    return _unimplemented_grade()


def grade_commit_pair(_normal, _control):
    """通常構成と対照構成の証拠を対で採点し、`(通常の判定, 対照の判定)` を返す。

    両方とも全体理由が無いときだけ指紋を照合し、違えば両方の全条件を
    `runtime-fingerprint-mismatch` の未実測にする。
    骨組み: 入力に依らず両方とも全条件を `not-implemented` の未実測にする。
    """
    return _unimplemented_grade(), _unimplemented_grade()
