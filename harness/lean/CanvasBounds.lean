import CanvasFit

/-! 軸に平行な矩形を有理数の閉区間の直積として扱う。 -/
namespace CanvasBounds
open CanvasFit

structure Point where
  x : Rat
  y : Rat

def spanning (a b : Point) : Rect :=
  ⟨min a.x b.x, min a.y b.y, (b.x - a.x).abs, (b.y - a.y).abs⟩

def contains (r : Rect) (p : Point) : Prop :=
  r.x ≤ p.x ∧ p.x ≤ r.x + r.w ∧ r.y ≤ p.y ∧ p.y ≤ r.y + r.h

instance (r : Rect) (p : Point) : Decidable (contains r p) := by
  unfold contains
  infer_instance

def overlaps (a b : Rect) : Prop :=
  ¬ (a.x + a.w < b.x ∨ b.x + b.w < a.x ∨ a.y + a.h < b.y ∨ b.y + b.h < a.y)

instance (a b : Rect) : Decidable (overlaps a b) := by
  unfold overlaps
  infer_instance

-- どちら向きに引いても、両軸とも対角の2点の間にある点を境界まで含む。
theorem spanning_contains (a b p : Point) :
    contains (spanning a b) p ↔
      min a.x b.x ≤ p.x ∧ p.x ≤ max a.x b.x ∧ min a.y b.y ≤ p.y ∧ p.y ≤ max a.y b.y := by
  simp only [contains, spanning, Rat.abs, Rat.min_def, Rat.max_def]
  grind

-- 幅・高さは非負。点や線になった矩形も、共通点が1つでもあれば重なる。
theorem overlaps_iff (a b : Rect) (ha : 0 ≤ a.w ∧ 0 ≤ a.h) (hb : 0 ≤ b.w ∧ 0 ≤ b.h) :
    overlaps a b ↔ ∃ p, contains a p ∧ contains b p := by
  unfold overlaps contains
  constructor
  · intro h
    refine ⟨⟨max a.x b.x, max a.y b.y⟩, ?_⟩
    simp only [Rat.max_def]
    grind
  · rintro ⟨p, hp⟩
    grind

#print axioms spanning_contains
#print axioms overlaps_iff

end CanvasBounds
