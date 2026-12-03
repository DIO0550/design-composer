# 人のレビュー記録から見つけた計画・レビュー観点

[#1492](https://github.com/DIO0550/design-composer/issues/1492) の調査結果（基準コミット `e09ee85b143c4e6c83438e161cd406ef6a620748`）。
根拠を辿るための調査記録であり、レビューで毎回読む指示でも新しい UI 仕様でもない。

## 何を数えたか

- **対象**: 基準版の `harness/records/pr-*.md` 354 本から、`## 指摘` 内の番号付き見出しに属する `- 分類:` と `- 出どころ:` を抽出した（コードフェンス内は除外）
- **明示的な人の出どころ（146 件）**: `レビュー（人）` 128 件・`レビュー（オーナー）` 14 件・`レビュー（人間）` 3 件・`レビュー（human）` 1 件（バッククォートの有無は区別しない）
- **除外・別集計**: 無印の `レビュー` 19 件は出どころ欄だけでは人と特定できないため別集計とし、bot・CI・内部レビューも含めない（例: [pr-298#9](records/pr-298.md?plain=1#L81) は計画レビュアー先行の混在例のため除外）
- **根拠の読み方**: 146 件は人と明示された**指摘の件数**であり、すべてをオーナー本人の発言とはみなさない。観点追加の根拠は件数や分類名ではなく、複数の PR で同じ判断が必要だった内容面の確認による

## 観点と既存の受け皿

分類名ではなく**指摘の内容**でまとめた（同じ分類でも判断が異なれば分けた）。照合先は例の判断を受ける既存箇所であり、分類内の全件を検出できる意味ではない。

| 判定 | 繰り返し見られた判断 | 記録 | 照合先 |
| --- | --- | --- | --- |
| 既存 | 値の判定・変換は消費側でなく値を持つ型へ寄せる。コードの形が同じだけでは別ドメインを統合しない | [pr-432#1](records/pr-432.md?plain=1#L29)、[pr-788#1–2](records/pr-788.md?plain=1#L21-L34)、[pr-1021#15](records/pr-1021.md?plain=1#L113) | [構造レビュー](../.claude/agents/structure-reviewer.md)「ロジックの帰属先の観点」、[アーキテクチャの判例](case-law/architecture.md) `ownership-by-use` / `shape-not-identity` |
| 既存 | 値の条件を型に乗せる、既存操作を探す、識別子を既存語彙・実体へ揃える | [pr-141#18](records/pr-141.md)、[pr-543#33–35](records/pr-543.md)、[pr-788#4](records/pr-788.md)、[pr-883#3](records/pr-883.md) | [計画レビュー](../.claude/agents/plan-reviewer.md)「設計・帰属・型・命名」、[重複レビュー](../.claude/agents/duplication-reviewer.md)、[命名レビュー](../.claude/agents/naming-reviewer.md) |
| 既存 | 変更した判断がテストで守られるか。story 欠如で VRT に映らない箇所を見落とさない | [pr-1042#1–2](records/pr-1042.md?plain=1#L19-L33)、[pr-1192#40](records/pr-1192.md?plain=1#L294)、[pr-139#10](records/pr-139.md)、[pr-301#16](records/pr-301.md) | [テストレビュー](../.claude/agents/test-reviewer.md)「テストが守っているかの観点」、[UI の判例](case-law/ui.md)「Storybook / VRT」 |
| 既存 | 計画の選択肢を具体的な差・達成状態で示す。分割しても単体で動作確認できる単位にする | [pr-763#1](records/pr-763.md?plain=1#L18)、[pr-788#3](records/pr-788.md?plain=1#L37)、[pr-815#1](records/pr-815.md?plain=1#L17)、[pr-391#3](records/pr-391.md?plain=1#L44)、[pr-394#3](records/pr-394.md?plain=1#L48) | [計画の判例](case-law/planning.md) `plan-human-facing` / `plan-split-usability`（計画レビュー前に人へ出した選択肢までは捕捉対象外） |
| 既存 | UI 案の範囲外を推測で補わない。ドラッグ途中も撮影して対象が見えるか確認する | [pr-394#1–2](records/pr-394.md)、[pr-400#18–20](records/pr-400.md)、[pr-384#6](records/pr-384.md?plain=1#L85)、[pr-407#1](records/pr-407.md?plain=1#L32) | [UI レビュー](../.claude/agents/ui-reviewer.md)・[UI の判例](case-law/ui.md)・[UI 表示確認規約](../rules/ui-verification.md)「ルール」（撮影確認と途中の挙動計画は別） |
| 既存 | 実装とコメントの意図を揃え、コードで読める説明を増やさない | [pr-152#16–17](records/pr-152.md)、[pr-359#2](records/pr-359.md)、[pr-718#18–19](records/pr-718.md) | [コメントレビュー](../.claude/agents/comment-reviewer.md)「コメントの過剰さの観点」「記述と実物の突き合わせの観点」 |
| 既存 | 並行着手と、別作業マージによる競合を放置しない | [pr-1077#1](records/pr-1077.md?plain=1#L17)、[pr-1455#2](records/pr-1455.md?plain=1#L28)、[pr-975#23](records/pr-975.md)、[pr-1370#17](records/pr-1370.md) | [実装フロー](../.claude/skills/implementation-flow/SKILL.md)「止める条件」、[同じ Issue を閉じる PR の検査](../.github/workflows/pr-closing-issue.yml)、[PR の仕上げ](../.claude/skills/implementation-flow/pr-babysit.md)「main とのコンフリクト」 |
| 未カバー → 追加 | 操作中の表示・更新と、終了時の確定・取消を別に計画する。確定できないことだけで途中表示を止めたり戻したりしない | [pr-407#2](records/pr-407.md?plain=1#L44)、[pr-467#53](records/pr-467.md?plain=1#L435) | [計画レビュー](../.claude/agents/plan-reviewer.md#ui表示確認)「UI・表示確認」（基準版ではこの区別が未明示） |
| 追加なし | 他製品を引き合いにした推奨や、個別 UI の好みを一律の仕様にしない | [pr-476#1](records/pr-476.md?plain=1#L18)、[pr-467#53](records/pr-467.md?plain=1#L435)、[pr-1024#142、#149](records/pr-1024.md) | `pr-476#1` は計画レビュー前の相談。`pr-467#53` は上の途中／終了へ含めた。個別の配色やラベルから全般規則は作らない |

[`harness-growth`](../.claude/skills/harness-growth/SKILL.md) の判例・フック介入条件（最終介入後の再発 2 件以上）は変えない。本件は過去 PR に共通して未明示だった判断を既存レビュアーへ補う別枠であり、集計の起点や過去記録には手を入れない。

## 事前に読めた資料

| 記録 | 確認した事実 | 当時に適用した場合の推定 |
| --- | --- | --- |
| pr-384#6 | [事前計画](https://github.com/DIO0550/design-composer/issues/381#issuecomment-5467775656) は座標確定とドロップ線を列挙したが、絶対配置要素のドラッグ中表示は確認項目になかった | 操作中表示を先に問えた可能性がある（現行の撮影規約でも実装後に拾えるため、新規観点だけの検出ではない） |
| pr-407#2 | [事前計画](https://github.com/DIO0550/design-composer/issues/388#issuecomment-5540997631) は無効な行き先で確定しないことと、移動中に見た目も戻ることの両方をテストに挙げた。[修正案](https://github.com/DIO0550/design-composer/issues/388#issuecomment-5548138292) で表示追従と確定可否を分離した | テスト有無だけでは通る。確定不可とは別に途中表示を戻す根拠があるかを先に問えた可能性がある |
| pr-467#53 | [事前計画](https://github.com/DIO0550/design-composer/issues/411#issuecomment-5586418873) は途中の選択枠と離した時点の選択を確認するが、選択の見た目の途中変化は挙げていない | 未決か終了時のみの意図かを先に確認できた可能性がある（当時の仕様違反やリアルタイム選択の事前確定までは言えない） |

## 集計の索引と再現

`pr-番号#指摘番号` は `records/pr-番号.md` の `### 指摘番号.` を指す。分類は基準版 [`count.sh`](records/count.sh) の `fold_tag` で旧語彙を畳んだ。「なし」は元記録で明示された分類値であり、未カバー件数ではない。

<details>
<summary>明示的な人の指摘 146 件の索引</summary>

| 分類 | 件数 | 記録 |
| --- | ---: | --- |
| なし | 46 | pr-139#10、pr-152#16、pr-152#17、pr-157#14、pr-190#1、pr-301#16、pr-359#1、pr-367#2、pr-367#3、pr-384#7、pr-391#3、pr-394#3、pr-394#4、pr-402#16、pr-407#1、pr-407#2、pr-438#1、pr-467#53、pr-473#9、pr-473#10、pr-482#31、pr-482#32、pr-502#18、pr-543#36、pr-544#21、pr-604#1、pr-763#1、pr-883#4、pr-975#23、pr-1024#139、pr-1024#140、pr-1024#141、pr-1024#142、pr-1024#143、pr-1024#144、pr-1024#152、pr-1024#153、pr-1143#15、pr-1158#6、pr-1159#3、pr-1214#36、pr-1242#15、pr-1256#2、pr-1262#16、pr-1330#32、pr-1370#17 |
| ownership | 18 | pr-157#10、pr-317#47、pr-359#3、pr-432#1、pr-435#25、pr-467#54、pr-543#34、pr-788#1、pr-788#2、pr-803#1、pr-846#1、pr-846#3、pr-883#1、pr-1021#15、pr-1026#1、pr-1063#1、pr-1256#1、pr-1418#49 |
| ui | 18 | pr-317#46、pr-384#6、pr-394#1、pr-394#2、pr-400#18、pr-400#19、pr-400#20、pr-544#20、pr-651#21、pr-1024#146、pr-1024#148、pr-1024#149、pr-1024#150、pr-1024#151、pr-1081#1、pr-1081#2、pr-1081#3、pr-1081#4 |
| plan | 16 | pr-162#1、pr-438#2、pr-438#3、pr-442#28、pr-476#1、pr-476#2、pr-788#3、pr-815#1、pr-921#22、pr-1024#135、pr-1024#136、pr-1024#137、pr-1024#138、pr-1024#147、pr-1159#1、pr-1462#1 |
| harness | 8 | pr-604#2、pr-810#10、pr-1009#13、pr-1038#1、pr-1042#3、pr-1159#2、pr-1319#1、pr-1418#1 |
| naming | 8 | pr-148#16、pr-168#13、pr-205#1、pr-788#4、pr-883#3、pr-1021#16、pr-1024#145、pr-1506#1 |
| type | 8 | pr-139#9、pr-141#18、pr-148#15、pr-482#30、pr-543#35、pr-1060#23、pr-1178#1、pr-1238#33 |
| comment | 6 | pr-192#3、pr-317#48、pr-359#2、pr-394#30、pr-718#18、pr-718#19 |
| dependency | 6 | pr-330#27、pr-544#22、pr-846#2、pr-1060#22、pr-1257#1、pr-1418#48 |
| test | 5 | pr-192#1、pr-192#2、pr-1042#1、pr-1042#2、pr-1192#40 |
| duplication | 4 | pr-543#33、pr-883#2、pr-1091#1、pr-1418#50 |
| parallel-issue-work | 2 | pr-1077#1、pr-1455#2 |
| react | 1 | pr-482#29 |

</details>

リポジトリ直下で次を実行すると、基準版から指摘の参照・出どころの行番号・分類・出どころを TSV で得られる。4 列目が無印の `レビュー` の行を除いたものが索引の対象。

~~~bash
set -euo pipefail
base=e09ee85b143c4e6c83438e161cd406ef6a620748
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
git archive "$base" harness/records | tar -x -C "$scratch"
awk_fold=$(sed -n '/^  function fold_tag(/,/^  }$/p' "$scratch/harness/records/count.sh")
python3 - "$scratch" <<'PY' | awk -F '\t' "$awk_fold"'{OFS = "\t"; print $1, $2, fold_tag($3), $4}'
import re, sys
from pathlib import Path

source = re.compile(r"- 出どころ: +`?(レビュー(?:（(?:人|オーナー|人間|human)）)?)`? *")
for path in Path(sys.argv[1], "harness/records").glob("pr-*.md"):
    inside, number, category, fence = False, "", "", ""
    for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        marker = re.match(r" {0,3}(`{3,}|~{3,})(.*)", line)
        closes_fence = fence and marker and marker[1].startswith(fence) and not marker[2].strip()
        if closes_fence:
            fence = ""
            continue
        if fence:
            continue
        if marker:
            fence = marker[1]
            continue
        if line.startswith("## "):
            inside, number, category = line == "## 指摘", "", ""
        if line.startswith("### "):
            heading = re.match(r"### ([0-9]+)\. ", line)
            number, category = heading[1] if heading else "", ""
        if inside and number and line.startswith("- 分類: "):
            category = line.removeprefix("- 分類: ").strip("` ")
        match = source.fullmatch(line)
        if inside and number and category and match:
            print(f"{path.stem}#{number}\t{lineno}\t{category}\t{match[1]}")
PY
~~~
