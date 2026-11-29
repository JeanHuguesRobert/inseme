// Exact native resource units in the existing execution-budget vector.
// No implicit valuation or grant: the dimension identifies a single resource
// pool, unit, fixed decimal scale and UTC accounting window.
const token = "[A-Za-z0-9_.-]{1,96}";
const pattern = new RegExp(
  "^native:(" +
    token +
    "):(" +
    token +
    "):(" +
    token +
    "):([0-9]{1,2}):([0-9]{1,15}):([0-9]{1,15})$"
);
export function parseNativeBudgetDimension(d) {
  const m = typeof d === "string" && pattern.exec(d);
  if (!m) return null;
  const [, scope, resource, unit, s, a, b] = m,
    scale = Number(s),
    start = Number(a),
    end = Number(b);
  if (
    scale > 18 ||
    String(scale) !== s ||
    String(start) !== a ||
    String(end) !== b ||
    start >= end ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end)
  )
    return null;
  return { scope, resource, unit, scale, start, end };
}
export function nativeBudgetDimension({ scope, resource, unit, scale, start, end }) {
  const key = ["native", scope, resource, unit, scale, start, end].join(":");
  if (!parseNativeBudgetDimension(key)) throw TypeError("invalid_native_budget_dimension");
  return key;
}
export function encodeNativeBudgetQuantity(d, q) {
  const spec = parseNativeBudgetDimension(d);
  if (
    !spec ||
    q?.unit !== spec.unit ||
    typeof q.coefficient !== "string" ||
    !/^\d+$/.test(q.coefficient) ||
    !Number.isInteger(q.scale) ||
    q.scale < 0 ||
    q.scale > 18
  )
    throw TypeError("invalid_native_budget_quantity");
  let n = BigInt(q.coefficient),
    delta = spec.scale - q.scale;
  if (delta >= 0) n *= 10n ** BigInt(delta);
  else {
    const div = 10n ** BigInt(-delta);
    if (n % div !== 0n) throw RangeError("native_quantity_not_exact_at_grant_scale");
    n /= div;
  }
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw RangeError("native_quantity_exceeds_safe_integer");
  return Number(n);
}
export function nativeWindowOpen(d, now) {
  const s = parseNativeBudgetDimension(d);
  return !s || (Number.isFinite(now) && now >= s.start && now < s.end);
}
