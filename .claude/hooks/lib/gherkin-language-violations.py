#!/usr/bin/env python3
"""E2E のシナリオ（`.feature`）が Gherkin のキーワードを英語以外で書いていないかを探す。

シナリオはキーワード（`Feature`・`Scenario`・`Given`・`When`・`Then` など）を英語、名前と
ステップの文を日本語で書く（`README.md`「シナリオとステップ定義の規約」）。Cucumber は
キーワードの言語をファイル冒頭の `# language: <言語>` だけで切り替えるので、この行が無ければ
英語以外のキーワードは構文エラーになる。見るのはこの 1 行だけで足りる。

報告する違反は次のとおり（並びが報告の順）。

- `gherkin-language` — 冒頭の `# language:` が `en` 以外の言語を指定している

種別の綴りは、この一覧と `scan()` の `found` のキーにだけ書く（両者の一致は
`gherkin-language-cases.sh` が照合する）。

**見るのは最初のキーワード行より前だけ。** Cucumber が言語の指定として読むのはそこまでで、
`Feature:` より後ろの `# language: ja` はただのコメントになる。

使い方:
    gherkin-language-violations.py [ルート]   # 既定のルートは e2e/features

違反があれば標準出力へ報告して終了コード 1、無ければ件数だけ出して 0。ルートが無ければ 2。
"""

import re
import sys
from pathlib import Path

from ts_sources import report_violations, run

DEFAULT_ROOT = "e2e/features"

# Cucumber（@cucumber/gherkin）の言語指定と同じ形。
LANGUAGE = re.compile(r"^\s*#\s*language\s*:\s*([a-zA-Z\-_]+)\s*$")

ALLOWED_LANGUAGE = "en"


def is_header_line(line: str) -> bool:
    """キーワード行より前に置ける行（空行かコメント）か。

    @param line `.feature` の 1 行
    @returns 空行か `#` で始まる行なら True
    """
    stripped = line.strip()
    return not stripped or stripped.startswith("#")


def collect_language_errors(path: Path) -> list[str]:
    """1 ファイルの冒頭から、英語以外を指定した `# language:` を集める。

    @param path `.feature` のパス
    @returns 違反 1 件ごとの説明（無ければ空）
    """
    errors: list[str] = []
    # BOM 付きで保存したファイルも Cucumber は言語指定を読むので、先頭の BOM を落としてから見る。
    lines = path.read_text(encoding="utf-8-sig").splitlines()
    for number, line in enumerate(lines, start=1):
        if not is_header_line(line):
            break
        matched = LANGUAGE.match(line)
        if matched and matched.group(1) != ALLOWED_LANGUAGE:
            errors.append(f"{path}:{number}: {line.strip()}（キーワードは英語で書き、この行を消す）")
    return errors


def scan(root: Path) -> int:
    """走査ルート配下の `.feature` を集めて、英語以外の言語指定を報告する。

    @param root 走査を始めるフォルダ
    @returns 違反があれば 1、無ければ 0
    """
    paths = sorted(root.rglob("*.feature"))
    found: dict[str, list[str]] = {
        "gherkin-language": [error for path in paths for error in collect_language_errors(path)],
    }
    total = report_violations(found)
    print(f"Gherkin の言語指定の違反 {total} 件 / {len(paths)} ファイル")
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(run(scan, __doc__, DEFAULT_ROOT))
