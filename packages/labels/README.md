# `@inseme/labels`

Dependency-free label entities and Boolean selectors for Inseme domains. A Label has a stable `id`, independent `name` and optional description. The domain owns assignment, persistence and the universe of objects being queried; this package grants no authority.

```js
import { createLabel, parseLabelSelector, formatLabelSelector, compileLabelSelector, matchesLabels } from '@inseme/labels';
const corse = createLabel({ id: 'corse', name: 'Corse' });
const expression = '(#corse OR #sardaigne) #energie NOT #archive';
const tree = parseLabelSelector(expression);
// { all: ['energie', { any: ['corse', 'sardaigne'] }, { not: 'archive' }] }
const match = compileLabelSelector(tree);
match([corse.id, 'energie']); // true
matchesLabels(['corse', 'energie', 'archive'], tree); // false
formatLabelSelector(tree); // canonical textual spelling
```

## One grammar, several representations

- Text: hashtags, parentheses, case-insensitive `NOT`, `AND`, `OR` (in decreasing precedence). Adjacent operands mean AND. Empty input and `TRUE` select all; `FALSE` selects none. `#"autonomie de capacité"` is a quoted multiword ID, distinct from `#autonomie-de-capacité`. IDs keep NFC, case and optional leading hash normalization; internal spaces and apostrophes are now supported, not slugified. Straight and curly apostrophes remain distinct IDs. The historical reserved `#but`, `#all`, `#and`, `#or`, `#not` remain rejected as bare hashtags; quote to refer literally to such IDs.
- Canonical structural tree: ID strings as leaves, `{all:[...]}`, `{any:[...]}`, `{not:child}`. Root is an object. Empty all/any are true/false. Flatten same operators, sort and deduplicate children deterministically, remove neutral constants and double negation. `normalizeLabelSelector` validates external trees. This is not a full canonical representation modulo Boolean equivalence: distributivity, absorption, etc. are not required. No forced DNF/CNF expansion or BDD.
- Predicate: `compileLabelSelector` parses/validates once and produces a reusable function of an array of assigned label IDs/entities. `matchesLabels` is the convenience entry point. No dynamic code evaluation. Malformed input fails explicitly, with bounded length, nesting and node count.

Text, chips and grouped visual editors should project the same tree. A facet click appends a conjunction, a negated facet appends NOT, and nested groups express any/all. Keep ordering or cursor position as transient UI state, not semantic identity. Compile on an admitted, situated universe; unknown assignments are a domain concern, not evidence of absence. A selector is not a mandate.

Run `pnpm --filter @inseme/labels test` (or `node --test` within this package).

Source inspiration: [`virteal/kudocracy` `Topic.is_tagged()` and `tags_includes()`](https://github.com/virteal/kudocracy/blob/master/lib/main.js). Historical UI-specific computed tags, stateful `#but`/`#all`, sort and delegation policy are not imported.
