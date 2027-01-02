// Reusable label identities and Boolean selectors.
// A label is a domain entity; filters compare only its stable identifier.

const ID_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}\p{M}_.:/ '’-]*$/u;

export function normalizeLabelId(label) {
  const raw = typeof label === "string" ? label : label?.id;
  if (typeof raw !== "string") {
    throw new TypeError("A label must be an ID or an entity with a string ID");
  }
  const id = raw.trim().replace(/^#/, "").normalize("NFC").toLowerCase();
  if (id.length > 160 || !ID_PATTERN.test(id)) {
    throw new TypeError(`Invalid label ID: ${raw}`);
  }
  return id;
}

export function createLabel({ id, name, description } = {}) {
  const canonicalId = normalizeLabelId(id);
  if (name !== undefined && (typeof name !== "string" || !name.trim())) {
    throw new TypeError("A label name must be a nonempty string");
  }
  if (description !== undefined && typeof description !== "string") {
    throw new TypeError("A label description must be a string");
  }
  return Object.freeze({
    id: canonicalId,
    name: name?.trim() ?? canonicalId,
    ...(description === undefined ? {} : { description }),
  });
}

// A selector is a serializable tree: an ID atom, {all:[...]}, {any:[...]},
// or {not:...}. The root is a group/object, including for a single atom.
// Canonical means structural normalization, not Boolean-function equivalence.
const reserved = new Set(["but", "all", "and", "or", "not"]);
const MAX_NODES = 256,
  MAX_DEPTH = 32,
  MAX_TEXT = 4096;
const TRUE = Object.freeze({ all: Object.freeze([]) }),
  FALSE = Object.freeze({ any: Object.freeze([]) });
const isTrue = (x) => Array.isArray(x?.all) && x.all.length === 0;
const isFalse = (x) => Array.isArray(x?.any) && x.any.length === 0;
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function atom(value) {
  return normalizeLabelId(value);
}
function group(op, children) {
  const all = op === "all";
  if (children.some(all ? isFalse : isTrue)) return all ? FALSE : TRUE;
  const flat = children
    .filter((x) => !(all ? isTrue(x) : isFalse(x)))
    .flatMap((x) => (Array.isArray(x?.[op]) ? x[op] : [x]));
  const unique = [...new Map(flat.map((x) => [JSON.stringify(x), x])).entries()]
    .sort(([a], [b]) => compare(a, b))
    .map(([, x]) => x);
  return unique.length === 1 ? unique[0] : { [op]: unique };
}
function negate(x) {
  if (isTrue(x)) return FALSE;
  if (isFalse(x)) return TRUE;
  if (typeof x === "object" && Object.hasOwn(x, "not")) return x.not;
  return { not: x };
}
function canonicalRoot(x) {
  return typeof x === "string" ? { all: [x] } : x;
}
export function normalizeLabelSelector(selector = { all: [] }) {
  let count = 0;
  function visit(x, depth) {
    if (++count > MAX_NODES || depth > MAX_DEPTH) throw new TypeError("Label selector too complex");
    if (typeof x === "string") return atom(x);
    if (!x || Array.isArray(x) || typeof x !== "object" || Object.keys(x).length !== 1)
      throw new TypeError("Invalid label selector node");
    const [op] = Object.keys(x);
    if (op === "not") return negate(visit(x.not, depth + 1));
    if (!["all", "any"].includes(op) || !Array.isArray(x[op]))
      throw new TypeError("Expected all, any or not");
    if (x[op].length > MAX_NODES) throw new TypeError("Label selector too complex");
    return group(
      op,
      Array.from(x[op], (child) => visit(child, depth + 1))
    );
  }
  if (!selector || typeof selector !== "object") throw new TypeError("Expected a selector tree");
  return canonicalRoot(visit(selector, 0));
}
export function parseLabelSelector(expression = "") {
  if (typeof expression !== "string" || expression.length > MAX_TEXT)
    throw new TypeError("Invalid label selector text");
  const tokens = expression.match(/#"(?:\\.|[^"\\])*"|[^\s()]+|[()]/gu) || [];
  if (tokens.length > MAX_NODES) throw new TypeError("Label selector too complex");
  let pos = 0;
  const peek = () => tokens[pos];
  const operator = () => peek()?.toUpperCase();
  function unary(depth) {
    if (depth > MAX_DEPTH) throw new TypeError("Label selector too deeply nested");
    if (operator() === "NOT") {
      pos++;
      return { not: unary(depth + 1) };
    }
    if (peek() === "(") {
      pos++;
      const x = disjunction(depth + 1);
      if (tokens[pos++] !== ")") throw new TypeError("Expected closing parenthesis");
      return x;
    }
    const token = tokens[pos++];
    if (token?.toUpperCase() === "TRUE") return TRUE;
    if (token?.toUpperCase() === "FALSE") return FALSE;
    if (!token?.startsWith("#"))
      throw new TypeError("Expected a hashtag or group, received: " + (token ?? "end"));
    if (token.startsWith('#"')) {
      try {
        return atom(JSON.parse(token.slice(1)));
      } catch {
        throw new TypeError("Invalid quoted label");
      }
    }
    const id = atom(token);
    if (reserved.has(id)) throw new TypeError("Reserved historical selector token: #" + id);
    return id;
  }
  function conjunction(depth) {
    const children = [unary(depth)];
    while (peek() !== undefined && peek() !== ")" && operator() !== "OR") {
      if (operator() === "AND") pos++;
      children.push(unary(depth));
    }
    return children.length === 1 ? children[0] : { all: children };
  }
  function disjunction(depth) {
    const children = [conjunction(depth)];
    while (operator() === "OR") {
      pos++;
      children.push(conjunction(depth));
    }
    return children.length === 1 ? children[0] : { any: children };
  }
  if (!tokens.length) return { all: [] };
  const parsed = disjunction(0);
  if (pos !== tokens.length) throw new TypeError("Unexpected token: " + peek());
  return normalizeLabelSelector(canonicalRoot(parsed));
}
export function formatLabelSelector(selector) {
  const tree =
    typeof selector === "string" ? parseLabelSelector(selector) : normalizeLabelSelector(selector);
  function render(x, parent = 0) {
    if (typeof x === "string")
      return "#" + (/\s/.test(x) || reserved.has(x) ? JSON.stringify(x) : x);
    if (isTrue(x)) return "TRUE";
    if (isFalse(x)) return "FALSE";
    if (Object.hasOwn(x, "not")) return "NOT " + render(x.not, 3);
    const all = Object.hasOwn(x, "all"),
      precedence = all ? 2 : 1;
    const children = x[all ? "all" : "any"];
    if (children.length === 1) return render(children[0], parent);
    const text = children.map((c) => render(c, precedence)).join(all ? " AND " : " OR ");
    return precedence < parent ? "(" + text + ")" : text;
  }
  return render(tree);
}
export function compileLabelSelector(selector = { all: [] }) {
  const tree =
    typeof selector === "string" ? parseLabelSelector(selector) : normalizeLabelSelector(selector);
  function compile(x) {
    if (typeof x === "string") return (labels) => labels.has(x);
    if (Object.hasOwn(x, "not")) {
      const child = compile(x.not);
      return (labels) => !child(labels);
    }
    const all = Object.hasOwn(x, "all"),
      children = x[all ? "all" : "any"].map(compile);
    return all
      ? (labels) => children.every((fn) => fn(labels))
      : (labels) => children.some((fn) => fn(labels));
  }
  const match = compile(tree);
  return (assignedLabels) => {
    if (!Array.isArray(assignedLabels)) throw new TypeError("Assigned labels must be an array");
    return match(new Set(assignedLabels.map(normalizeLabelId)));
  };
}
export function matchesLabels(assignedLabels, selector = { all: [] }) {
  return compileLabelSelector(selector)(assignedLabels);
}
