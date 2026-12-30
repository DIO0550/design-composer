"""dryguard の JSON からレビュー用の報告を作る。"""
import json
import sys
from urllib.parse import quote

LIMIT = 10
LSP_LANGUAGES = {"TypeScript": (".ts", ".tsx", ".mts", ".cts"), "Rust": (".rs",)}
LSP_SIGNALS = {
    "type-signature-match": "型",
    "caller-domain-overlap": "呼び出し元",
    "callee-domain-overlap": "呼び出し先",
}
LSP_FAILURES = {"lsp-unusable", "document-unopenable", "workspace-root-undecidable"}


def location(value):
    if type(value["line"]) is not int or value["line"] < 1:
        raise ValueError("行番号が不正です")
    path = quote(value["file"])
    if len(path) > 320:
        path = f"{path[:150]}…{path[-150:]}"
    return f"{path}:{value['line']}"


def candidate(pair):
    signal = next(r for r in pair["reasons"] if r["signal"] == "structural-similarity")
    score = signal["value"]["similarity"]
    if signal["value"]["status"] != "measured" or not 0 <= score <= 1:
        raise ValueError("構造類似度が不正です")
    return score, location(pair["location_a"]), location(pair["location_b"])


def lsp_values(pairs, extensions):
    values = {signal: [] for signal in LSP_SIGNALS}
    for pair in pairs:
        if not all(pair[side]["file"].endswith(extensions) for side in ("location_a", "location_b")):
            continue
        for reason in pair["reasons"]:
            signal = reason["signal"]
            if signal in values:
                values[signal].append(reason["value"])
    return values


def lsp_summary(values):
    if not any(values.values()):
        return "対象なし"
    counts = []
    for signal, entries in values.items():
        measured = sum(v["status"] == "measured" for v in entries)
        counts.append(f"{LSP_SIGNALS[signal]} {measured}/{len(entries)}")
    summary = "、".join(counts)
    failures = {v.get("reason") for entries in values.values() for v in entries}
    if failures == {"lsp-unusable"}:
        return f"{summary}（利用不能）"
    if failures & LSP_FAILURES:
        return f"{summary}（一部の問い合わせが未完了）"
    return summary


def report(data, mode):
    if data["schema_version"] != 1:
        raise ValueError("未対応の schema です")
    pairs = data["candidate_pairs"]
    if not all(isinstance(data[key], list) for key in ("candidate_pairs", "skipped_files", "unchunkable")):
        raise ValueError("走査結果の一覧が不正です")
    if any(p["verdict"] not in ("EXTRACT-CANDIDATE", "REVIEW", "DO-NOT-EXTRACT") for p in pairs):
        raise ValueError("未対応の判定です")
    if mode == "smoke":
        results = []
        for language, extensions in LSP_LANGUAGES.items():
            types = lsp_values(pairs, extensions)["type-signature-match"]
            measured = any(v["status"] == "measured" for v in types)
            results.append(f"{language} {'成功' if measured else '未完了'}")
        print("LSP 疎通確認 " + "、".join(results))
        return
    rows = [candidate(p) for p in pairs if p["verdict"] == "EXTRACT-CANDIDATE"]
    walked = data["walked"]
    keys = ["files", "chunks"] + (["changed_chunks"] if mode == "diff" else [])
    if any(type(walked[key]) is not int or walked[key] < 0 for key in keys):
        raise ValueError("走査件数が不正です")
    scope = "全体" if mode == "scan" else f"差分（変更対象 {walked['changed_chunks']} 関数）"
    missing = len(data["skipped_files"]) + len(data["unchunkable"])
    unavailable = any(
        reason["value"].get("reason") in LSP_FAILURES
        for pair in pairs for reason in pair["reasons"]
    )
    print(f"### dryguard {scope}の共通化候補 {len(rows)} 組\n")
    for language, extensions in LSP_LANGUAGES.items():
        print(f"LSP {language} {lsp_summary(lsp_values(pairs, extensions))}")
    if missing:
        print(f"未解析 {missing} 件のため検査は未完了です。")
    if unavailable:
        print("LSP への問い合わせが未完了です。型・参照の情報が欠ける組があります。")
    print("候補は参考情報です。両方の処理を読み、共通化の要否を判断してください。\n")
    if len(rows) > LIMIT:
        print(f"構造類似度の上位 {LIMIT} 組を表示します。")
    for score, left, right in sorted(rows, reverse=True)[:LIMIT]:
        print(f"- {score:.0%} `{left}` ↔ `{right}`")


try:
    report(json.load(sys.stdin), sys.argv[1])
except (ValueError, KeyError, TypeError, AttributeError, StopIteration):
    sys.exit("dryguard の JSON を解釈できません")
