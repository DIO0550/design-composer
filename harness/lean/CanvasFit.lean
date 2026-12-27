import Std

/-!
CanvasView.fitTo の数理モデル。
座標と倍率は有理数。View は表示に関係する3値への射影。
client 座標から viewport の左上を引いた後にパンと倍率を戻す。
-/
namespace CanvasFit

structure Rect where
  x : Rat
  y : Rat
  w : Rat
  h : Rat
  deriving Repr, DecidableEq

structure View where
  scale : Rat
  dx : Rat
  dy : Rat
  deriving Repr, DecidableEq

def hasArea (r : Rect) : Prop := 0 < r.w ∧ 0 < r.h
instance (r : Rect) : Decidable (hasArea r) := by unfold hasArea; infer_instance

def draw (v : View) (d p : Rect) : Rect :=
  ⟨p.x + d.x * v.scale + v.dx, p.y + d.y * v.scale + v.dy,
   d.w * v.scale, d.h * v.scale⟩

def paddedDocumentBounds (v : View) (t p : Rect) : Rect :=
  ⟨(t.x - p.x - v.dx) / v.scale - 24, (t.y - p.y - v.dy) / v.scale - 24,
   t.w / v.scale + 24 * 2, t.h / v.scale + 24 * 2⟩

def centeredOrigin (available scaledLength scaledStart : Rat) :=
  (available - scaledLength) / 2 - scaledStart

def clampScale (s : Rat) : Rat := min 4 (max (1 / 10) s)

def place (c p : Rect) : View :=
  let s := clampScale (min (p.w / c.w) (p.h / c.h))
  ⟨s, centeredOrigin p.w (c.w * s) (c.x * s),
      centeredOrigin p.h (c.h * s) (c.y * s)⟩

def fitTo (v : View) (t p : Rect) : View :=
  if hasArea t then
    if hasArea p then place (paddedDocumentBounds v t p) p else v
  else v

-- 以下は仕様。余白は表示倍率をかける前のドキュメント座標で定義する。
def padded (d : Rect) : Rect := ⟨d.x - 24, d.y - 24, d.w + 48, d.h + 48⟩

def centered (v : View) (d p : Rect) : Prop :=
  (d.x + d.w / 2) * v.scale + v.dx = p.w / 2 ∧
  (d.y + d.h / 2) * v.scale + v.dy = p.h / 2

def inside (v : View) (d p : Rect) : Prop :=
  0 ≤ (d.x - 24) * v.scale + v.dx ∧
  (d.x + d.w + 24) * v.scale + v.dx ≤ p.w ∧
  0 ≤ (d.y - 24) * v.scale + v.dy ∧
  (d.y + d.h + 24) * v.scale + v.dy ≤ p.h

-- 対象か表示領域の幅・高さのいずれかが 0 以下なら現在の表示を維持する。
theorem no_area (v : View) (t p : Rect) (h : ¬ hasArea t ∨ ¬ hasArea p) :
    fitTo v t p = v := by
  unfold fitTo
  split <;> simp_all

-- 両矩形に面積があれば、測定値の由来にかかわらず倍率は 0.1〜4 に収まる。
theorem scale_bounds (v : View) (t p : Rect) (ht : hasArea t) (hp : hasArea p) :
    1 / 10 ≤ (fitTo v t p).scale ∧ (fitTo v t p).scale ≤ 4 := by
  simp only [fitTo, ht, hp, ite_true, place, clampScale, Rat.min_def, Rat.max_def]
  grind

private theorem recover (a b x s : Rat) (hs : 0 < s) :
    (a + x * s + b - a - b) / s = x := by
  rw [show a + x * s + b - a - b = x * s by grind, Rat.mul_div_cancel (Rat.ne_of_gt hs)]

-- 以降は旧倍率と両矩形の幅・高さが正で、測定値が draw の結果と一致する場合を扱う。
-- 測定値から復元した配置は、ドキュメント座標から直接求めた配置に一致する。
theorem normalize (v : View) (d p : Rect) (hv : 0 < v.scale)
    (hd : hasArea d) (hp : hasArea p) :
    fitTo v (draw v d p) p = place (padded d) p := by
  have ht : hasArea (draw v d p) := ⟨Rat.mul_pos hd.1 hv, Rat.mul_pos hd.2 hv⟩
  simp only [fitTo, ht, hp, ite_true]
  simp only [paddedDocumentBounds, draw, recover _ _ _ _ hv,
    Rat.mul_div_cancel (Rat.ne_of_gt hv), padded, show (24 : Rat) * 2 = 48 by grind]

-- 旧倍率やパンを変えてから測り直しても、同じ配置になる。
theorem independent (u v : View) (d p : Rect) (hu : 0 < u.scale) (hv : 0 < v.scale)
    (hd : hasArea d) (hp : hasArea p) :
    fitTo u (draw u d p) p = fitTo v (draw v d p) p := by
  rw [normalize u d p hu hd hp, normalize v d p hv hd hp]

private theorem center_axis (a x w s : Rat) :
    (x + w / 2) * s + centeredOrigin a ((w + 48) * s) ((x - 24) * s) = a / 2 := by
  unfold centeredOrigin
  grind

-- 最小倍率で全体が収まらない場合も、対象の中心は表示領域の中央に一致する。
theorem center (v : View) (d p : Rect) (hv : 0 < v.scale)
    (hd : hasArea d) (hp : hasArea p) :
    centered (fitTo v (draw v d p) p) d p := by
  rw [normalize v d p hv hd hp]
  exact ⟨center_axis _ _ _ _, center_axis _ _ _ _⟩

private theorem inside_axis (a x w s : Rat) :
    (0 ≤ (x - 24) * s + centeredOrigin a ((w + 48) * s) ((x - 24) * s) ∧
     (x + w + 24) * s + centeredOrigin a ((w + 48) * s) ((x - 24) * s) ≤ a) ↔ (w + 48) * s ≤ a := by
  dsimp [centeredOrigin]
  grind

private theorem length_iff (w a s : Rat) (hw : 0 < w) :
    w * s ≤ a ↔ s ≤ a / w := by
  have h := Rat.mul_lt_mul_right (a := a / w) (b := s) hw
  rw [Rat.div_mul_cancel (Rat.ne_of_gt hw), Rat.mul_comm s w] at h
  exact Rat.not_lt.symm.trans ((not_congr h).trans Rat.not_lt)

private theorem clamp_fits (a b : Rat) :
    (clampScale (min a b) ≤ a ∧ clampScale (min a b) ≤ b) ↔
    (1 / 10 ≤ a ∧ 1 / 10 ≤ b) := by
  unfold clampScale
  grind

private theorem place_inside (d p : Rect) (hd : hasArea d) :
    inside (place (padded d) p) d p ↔
    ((d.w + 48) * (1 / 10) ≤ p.w ∧ (d.h + 48) * (1 / 10) ≤ p.h) := by
  have hw : 0 < d.w + 48 := by have := hd.1; grind
  have hh : 0 < d.h + 48 := by have := hd.2; grind
  unfold inside
  rw [← and_assoc]
  dsimp only [place, padded]
  rw [inside_axis, inside_axis, length_iff _ _ _ hw, length_iff _ _ _ hh,
      length_iff _ _ _ hw, length_iff _ _ _ hh]
  exact clamp_fits _ _

-- 四辺がすべて収まるための必要十分条件。最小倍率で収まらない場合も対象。
theorem containment (v : View) (d p : Rect) (hv : 0 < v.scale)
    (hd : hasArea d) (hp : hasArea p) :
    inside (fitTo v (draw v d p) p) d p ↔
    (d.w + 48 ≤ 10 * p.w ∧ d.h + 48 ≤ 10 * p.h) := by
  rw [normalize v d p hv hd hp, place_inside d p hd]
  grind

-- 収まる許容倍率の中で最大。必要以上に縮小する実装も検出する。
theorem maximal (v : View) (d p : Rect) (hv : 0 < v.scale)
    (hd : hasArea d) (hp : hasArea p) (s : Rat) (hmax : s ≤ 4)
    (hw : (d.w + 48) * s ≤ p.w) (hh : (d.h + 48) * s ≤ p.h) :
    s ≤ (fitTo v (draw v d p) p).scale := by
  rw [normalize v d p hv hd hp]
  rw [length_iff _ _ _ (by have := hd.1; grind)] at hw
  rw [length_iff _ _ _ (by have := hd.2; grind)] at hh
  dsimp only [place, padded, clampScale]
  grind

#print axioms no_area
#print axioms scale_bounds
#print axioms normalize
#print axioms independent
#print axioms center
#print axioms containment
#print axioms maximal

end CanvasFit
