import CanvasBounds
open CanvasFit CanvasBounds

-- CSV の数値は分子/分母。TypeScript 側で Number に変換する。
def encode (x : Rat) : String := s!"{x.num}/{x.den}"

def emitRow (kind : String) (values : List Rat) : IO Unit :=
  IO.println (String.intercalate "," (kind :: values.map encode))

def emit (v : View) (d p : Rect) : IO Unit := do
  let r := fitTo v (draw v d p) p
  let values := [v.scale, v.dx, v.dy, d.x, d.y, d.w, d.h, p.x, p.y, p.w, p.h,
                 r.scale, r.dx, r.dy]
  emitRow "fitTo" values

def emitViews (d p : Rect) : IO Unit := do
  for s in ([1, 1/10, 3/10, 6/5, 2, 4] : List Rat) do
    for (dx, dy) in ([(0, 0), (-40, 30), (761/10, -887/10)] : List (Rat × Rat)) do
      emit ⟨s, dx, dy⟩ d p

def emitPositions (w h : Rat) (p : Rect) : IO Unit := do
  for x in ([-453, 0, 100] : List Rat) do
    for y in ([-117, 0, 50] : List Rat) do
      emitViews ⟨x, y, w, h⟩ p

def allPairs (values : List α) (pair : α → α → β) : List β :=
  values.flatMap fun a => values.map (pair a)

-- 負・原点・1/4 px の全組合せで、点や線への退化、接触とわずかな隙間を含める。
def emitBounds : IO Unit := do
  let coords : List Rat := [-1, 0, 1/4]
  let points := allPairs coords Point.mk
  let diagonals := allPairs points Prod.mk
  for (a, b) in diagonals do
    let r := spanning a b
    for (c, d) in diagonals do
      emitRow "bounds" [a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y, r.x, r.y, r.w, r.h,
                        if contains r c then 1 else 0,
                        if overlaps r (spanning c d) then 1 else 0]

def main : IO Unit := do
  let p : Rect := ⟨100, 50, 800, 600⟩
  -- 各辺の余白 24 px を含め、倍率 4 で収まる上限は幅 152・高さ 102。
  -- 最小倍率 0.1 での上限（幅 7952・高さ 5952）と、それを 1 px 超える場合も照合する。
  for w in ([2, 152, 1552, 7951, 7952, 7953, 100000] : List Rat) do
    for h in ([2, 102, 352, 1552, 5952, 5953] : List Rat) do
      emitPositions w h p
  let v : View := ⟨2, -40, 30⟩
  let d : Rect := ⟨100, 50, 1552, 352⟩
  -- 面積判定の抜けを検出するため、幅・高さのうち一つだけを 0 または負にする。
  for n in ([0, -1] : List Rat) do
    emit v { d with w := n } p
    emit v { d with h := n } p
    emit v d { p with w := n }
    emit v d { p with h := n }
  emitBounds
