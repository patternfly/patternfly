# Felt token converter reference

Depth for [SKILL.md](SKILL.md). Worked examples trace to real tokens in
`src/patternfly/components/` (Button, MenuToggle) and to the decision record
(Obsidian "Button naming exploration", 2026-12-03).

## Generating a vocabulary

The entry point for every component. Never hand-maintain, never reuse another
component's file:

```sh
node scripts/felt-tokens.mjs vocab src/patternfly/components/<Component>/<component>.scss \
  > <component>-vocab.json
```

The component name defaults to the SCSS filename (`menu-toggle.scss` →
`menu-toggle`, matching its `#{$menu-toggle}` interpolation); override with
`--component` when the file or variable name differs.

What the generator does:

- **Modifiers** — every `--m-<word>` root in the component's own token names,
  multiword roots intact (`display-lg`, `in-progress`, `split-button`).
- **States** — the standard interaction tiers (`hover`, `clicked`,
  `disabled`) that appear, whether bare or as `--m-*` modifiers. A tier found
  only as a modifier (Button's `clicked`) is still classified as a state and
  the reversible decision is recorded in `decisions`.
- **Elements** — `__<word>` roots from token names (informational; elements
  are structural and need no vocabulary to parse).
- **candidates** — bare path words in neither list, with counts.
  Classifying them is the vocabulary decision.
- **hyphenatedElements / foreignElements** — element names that violate the
  one-word rule (`toggle-icon`) or belong to another component (`c-badge`).
- **shared-words decision** — a modifier that also appears as a bare
  sub-element word (`favorite`) parses as element + modifier; noted so the
  collision check gets extra attention.

The loader enforces disjointness — a vocabulary with a word in both lists is
refused, not warned about.

`vocab` also reads **new-grammar** names (`--_#{$c}-primary-BackgroundColor`,
`--_#{$c}_icon-Color`): role-chain words land in `candidates` with counts,
split on every hyphen. Multiword modifiers cannot be recovered from the split
(`no` + `padding` → `no-padding`): joining them is the review decision. Use
this to re-derive a converted file's vocabulary when the conversion-time
review wasn't kept; `tokens` extracts both grammars from the same file.

### Worked example: Button (pre-rename, 2026-12-07)

Generated from `button.scss` at commit `6d36e7f8a`:

| Field | Value |
|---|---|
| Modifiers (29) | attention, block, circle, collapse, control, danger, display-lg, end, expand, favorite, favorited, hamburger, in-progress, inline, link, no-padding, notify, plain, primary, progress, read, secondary, settings, small, start, stateful, tertiary, unread, warning |
| States | clicked, disabled, hover |
| Elements | icon, progress |
| Foreign elements | c-badge |
| Candidates | hamburger-icon (9), span (3), variant (2), border (2), arrow (2), bottom (2), top (2), child (1), middle (1), state (1) |

Review resolutions that produced a complete vocabulary: `arrow`/`bottom`/
`top`/`middle` → `subElements`; `span` → `modifiers` (rendering context);
`hamburger-icon`, `border`, `child`, `variant`, `state` → left as map flags
(element, property fold, element, and two deferred layer words respectively).

### Button after the rename (shipped 2026-12-15, verified 2026-12-16)

The rename landed 2026-12-15 with the variant restructuring. The current
file carries **283 unique `--_#{$button}-*` tokens and validates 283/283**
against this vocabulary (runtime stem: `$button` holds `felt-c-button`, so
these compile to `--_felt-c-button-*` — see [SCSS mechanics](#scss-mechanics)):

| Field | Value |
|---|---|
| Modifiers (29) | after, attention, block, collapse, control, danger, docked, end, expand, favorite, favorited, ghost, hamburger, in-progress, inline, large, no-padding, notify, primary, progress, read, secondary, settings, small, start, stateful, tertiary, unread, warning |
| States (3) | clicked, disabled, hover |
| Sub-elements (4) | arrow, bottom, middle, top |
| Elements (5) | badge, child, hamburger, icon, progress |

Every delta against the pre-rename vocabulary is a hard-case resolution:

- **Removed `circle`, `display-lg`, `link`, `plain`, `span`.** Variant
  collapse per the Button build plan: link moves to the Link component, CTA
  splits from size, plain → ghost, circle dropped. `display-lg` became
  `large` (a pure size). The span rendering context was restructured into a
  span-scoped selector writing the same inline/icon tokens — the word left
  the vocabulary.
- **Added `after`, `docked`, `large`.** `after` scopes the `::after` border
  as a modifier word: `--_button-after-BorderOffset` (the old
  `--border--offset` was a misleading name for exactly this inset).
- **`c-badge` → `badge` element.** The foreign-element decision: reserve
  `badge` in the element namespace (`--_button_badge-primary-BorderColor`),
  accepting the collision risk if Button ever grows its own `__badge`.
- **`child` → element.** `--_button_child-in-progress-Opacity`.
- **`hamburger-icon` split.** The hyphenated element became `hamburger` the
  element (SVG path family, sub-elements top/middle/bottom/arrow) plus
  `hamburger` the modifier (icon family, `--_button_icon-hamburger-*`).
- **`variant`, `state`, `border` candidates gone.** The slot-layer words
  were restructured away — state promotions write flat slots with the chain
  inline — rather than vocabulary-added.
- **Roles settled.** `clicked` is a state; `favorite`/`favorited` are
  modifiers.
- **The public/private base-slot pairs collapsed to single private names**
  — the full break, see below.

### Worked example: MenuToggle

Generated from `menu-toggle.scss` — a different agenda, as expected:

| Field | Value |
|---|---|
| Modifiers (15) | circle, danger, form, full-height, placeholder, plain, primary, secondary, settings, small, split-button, success, text, typeahead, warning |
| States | disabled, hover |
| Elements | button, controls, icon, toggle |
| Hyphenated elements | toggle-icon (12), status-icon (7) |
| Candidates | expanded (17), child (15), toggle-icon (4), pill (4), border (1) |

The review decisions here: `expanded` → state (persistent interaction tier) or
modifier — decide deliberately; `toggle-icon`/`status-icon` need element
renames or suffix folds; `pill` and `child` classify by role.

## Parsing algorithm (no manifest)

The whole point of the convention: a parser resolves any token from the name
plus the two vocabularies — no per-token manifest.

```text
1. Strip the --_ prefix.
2. Strip the known component name (the component set is closed; multiword
   components like button-group are safe because _ marks the element). In
   SCSS source the component segment is the component's #{$component}
   interpolation — normalize it to the stem first.
3. If the next character is _, everything up to the first - is the element.
   Element names are single lowercase words — this is how the parser knows
   where the element ends.
4. Find the first uppercase letter. Everything from it on is the property;
   everything before it (minus leading/trailing -) is the role chain.
5. Segment the role chain against the vocabularies, longest entries first —
   modifiers may be multiword (display-lg, in-progress, no-padding).
   Classify each segment: modifier list -> modifier, state list -> state,
   anything else -> error.
6. Enforce order: any number of modifiers, then at most one state.
```

Steps 4 and 5 are why the property must be PascalCase and the vocabularies
must stay disjoint and complete. Implemented in
[scripts/felt-tokens.mjs](scripts/felt-tokens.mjs) `parseToken()`; run it as:

```sh
node scripts/felt-tokens.mjs validate --vocab <component>-vocab.json < new-tokens.txt
```

Exit 1 on any invalid name. Case-sensitivity is load-bearing: a lowercase
pass over the file destroys every property boundary at once.

## Real conversion table

Generated by `map` against `button.scss` (2026-12-07, with the reviewed
vocabulary; reproduces against commit `6d36e7f8a`). 386 entries resolving to
365 unique new names: **345 clean, 16 flagged, 4 deferred, 21 collisions**
(each collision = two old names, one new), plus 16 token references in
`sass-utilities/mixins.scss` at the time. Each entry's `h` is the SCSS
codemod target; each compiles by resolving `#{$button}` to `button` (the
`compiled` field). The rename landed 2026-12-15 alongside the variant
restructuring, which removed mapped families (`link`, `plain`, `circle`,
`display-lg`) before the map was applied — the shipped file carries 283
tokens. Rows note where each landed.

| Old (SCSS) | New (SCSS) | Note |
|---|---|---|
| `--#{$button}--m-primary--hover--BackgroundColor` | `--_#{$button}-primary-hover-BackgroundColor` | Shipped (in `--primary`) |
| `--#{$button}--m-secondary--m-danger--hover__icon--Color` | `--_#{$button}_icon-secondary-danger-hover-Color` | Element moves first — shipped (in `--secondary`) |
| `--#{$button}--m-link--m-inline--m-clicked__icon--Color` | `--_#{$button}_icon-link-inline-clicked-Color` | Compound modifiers chain — `link` later removed; the pattern shipped as `_icon-inline-clicked-Color` |
| `--#{$button}--m-display-lg--m-primary--hover--BackgroundColor` | `--_#{$button}-display-lg-primary-hover-BackgroundColor` | Multiword modifier — `display-lg` became `large`; the pattern shipped in `no-padding`/`in-progress` names |
| `--#{$button}--m-in-progress--m-plain__progress--InsetInlineStart` | `--_#{$button}_progress-in-progress-plain-InsetInlineStart` | Element + two modifiers — `plain` later folded into `ghost`; the shipped analog is `_progress-inline-InsetInlineStart` |
| `--_#{$button}--m-progress--PaddingInlineEnd` | `--_#{$button}-progress-PaddingInlineEnd` | Private old-grammar name — shipped (in `--progress`) |
| `--#{$button}__progress--Color` | `--_#{$button}_progress-Color` | Shipped |
| `--#{$button}--m-settings--hover__icon--Rotate` | `--_#{$button}_icon-settings-hover-Rotate` | State-first element normalized — shipped (in `--settings`) |
| `--#{$button}--hover__icon--TransitionDelay` (mixins.scss) | `--_#{$button}_icon-hover-TransitionDelay` | Consumer file renames too — mixins.scss renamed in the same pass |

## Hard cases in detail

### Sub-element parts — the hamburger family

Current names nest four levels: `--hamburger-icon--top--collapse--path`.
The grammar allows one element, one word. Resolution: element = `hamburger`
(drop `-icon`), bar parts in `subElements`, property = `Path`.

| Old | New |
|---|---|
| `--_#{$button}--hamburger-icon--top--collapse--path` | `--_button_hamburger-top-collapse-Path` |
| `--_#{$button}--hamburger-icon--middle--path` | `--_button_hamburger-middle-Path` |
| `--_#{$button}--hamburger-icon--TransitionDuration` | `--_button_hamburger-TransitionDuration` |
| `--#{$button}--m-hamburger__icon--m-collapse--ScaleX` | `--_button_icon-hamburger-collapse-ScaleX` (already clean) |

`hamburger` legitimately appears as both an element (path family) and a
modifier (icon family) — different namespaces, no disjointness violation, but
confusing to read. If the team rejects vocabulary pollution, the alternative
is folding the parts into the property
(`--_button_hamburger-TopCollapsePath`) or leaving this family as a
documented exception. Flag it for the post-migration review either way.

**Shipped (2026-12-15):** the split above — `hamburger` element plus
`top`/`middle`/`bottom`/`arrow` sub-elements plus `collapse`/`expand`
modifiers — with `hamburger` doubling as the icon-family modifier
(`--_button_icon-hamburger-collapse-ScaleX`). The doubled reading is live;
keep it flagged for the post-migration review.

### Hyphenated elements — menu-toggle's toggle-icon / status-icon

`__toggle-icon--*` and `__status-icon--*` violate the one-word element rule.
Options: rename the element to one word, fold the suffix into the property
(`ToggleIconColor`… usually wrong — it is a real element), or keep the
hyphenated name and accept that the parser cannot bound the element
(not recommended; every such token fails validation). Decide per component
before applying the map.

### Persistent conditions — menu-toggle's `expanded`

`--expanded--*` tokens (17 on menu-toggle) sit between modifier and state.
The classifier's test: does it behave like an interaction tier (a condition
the user enters and leaves, like hover) or a type of thing (like `plain`)?
`expanded` behaves like a tier → state. Record the call in the vocabulary's
decisions; either way the name is `--_menu-toggle-expanded-*` — only list
membership and ordering rules change.

### Rendering context — `--span--m-link--m-inline--*`

Three inline-link tokens are scoped to the span-rendered form and carry both
`--span--` (bare) and `__icon--` (marked). The grammar allows one element;
the subject is the icon, so `span` is the condition: add `span` to the
modifier vocabulary as a context word.

```text
--#{$button}--span--m-link--m-inline__icon--m-end--MarginInlineStart
  → --_button_icon-span-link-inline-end-MarginInlineStart
```

**Shipped resolution (2026-12-15): restructure, don't vocabulary-add.** The
span-rendered form became a span-scoped selector
(`span.#{$button}--inline`) writing the same inline/icon tokens, so `span`
left the vocabulary entirely. Prefer this whenever the context needs no
slots of its own; add a context word to the modifier vocabulary only when
it does.

### Slot-layer words (defer, never vocabulary-add)

`__icon--state--Color` and `--m-display-lg--variant--hover--TextDecorationColor`
carry fallback-slot layer words (`state`, `variant`, `context`, `palette`,
`rest`). These have **no role in this grammar** — they are a different
experiment's namespace, and adding them to a vocabulary would poison role
classification. Two honest options:

1. **Restructure first** so the layer word disappears — the state promotion
   writes the flat slot with the chain inline
   (`--_button_icon-Color: var(--_button_icon-primary-hover-Color, var(--felt-…))`),
   and the `_state` indirection is dropped.
2. **Defer the token** — leave it un-renamed, allowlisted in stylelint, until
   the component picks one system.

Do not half-convert around them silently; the map marks them `deferred`.

**Button resolved both by restructuring (option 1):** the state promotion
writes the flat slot with the chain inline, and neither `state` nor
`variant` survived into the shipped vocabulary.

### Conceptual properties

Everything after the component/element that is not a vocabulary word is part
of the property, folded into **one PascalCase word**. Casing is uniform —
case no longer distinguishes literal from conceptual properties; the fold is
semantic.

| Old | New | Why |
|---|---|---|
| `--#{$button}__progress--width` | `--_button_progress-Width` | Lowercase property recast — shipped |
| `--_#{$button}--border--offset` | `--_button-BorderOffset` | `border--offset` is one concept (inset of the `::after` border — the old name was already misleading). Shipped as `--_button-after-BorderOffset`: the `after` pseudo-element scope entered as a modifier word |
| `--#{$button}--m-plain--m-no-padding--border--offset` | `--_button-plain-no-padding-BorderOffset` | Superseded — `plain` folded into `ghost`; the shipped analog is `--no-padding`'s `-after-BorderOffset` write |
| `--_#{$button}--Background--click` | `--_button-ClickBackground` | Ripple surface; fold ordered to read as the role — shipped |
| `--#{$button}--m-notify__icon--AnimationDuration--notify` | `--_button_icon-notify-NotifyAnimationDuration` | Superseded in the shipped file — the suffix was dropped, not folded: `--_button_icon-notify-AnimationDuration`, the `notify` modifier already disambiguates |

`BackgroundColor` is already conceptual, not a misspelling of
`background-color`: 23 of 76 direct `var()` declarations on Button feed a
different declaration property than the name suggests. Keep the current
property words; do not "fix" them to literal CSS property names in this pass.

### Foreign component slot

`--#{$button}--m-primary__c-badge--BorderColor` sources the badge's border
color inside a primary button. The badge's own token
(`--#{$badge}--BorderColor`) is not this component's to rename. Either
reserve `badge` in the element namespace (`--_button_badge-primary-BorderColor`
— collides if Button ever grows its own `__badge` element) or keep the child
component's context layer responsible. **Decided on Button (2026-12-15):**
`badge` is reserved in the element namespace, collision risk accepted.

### The public/private base-slot collision

Today the same path exists twice: `--pf-v6-c-button__icon--Color` (public
override point, read at `var(--)` sites, never declared) and
`--_pf-v6-c-button__icon--Color` (private default, declared in `pf-root`).
Both map to `--_button_icon-Color`. The 21 collisions on Button are 20 of
these pairs plus the favorite sub-layer case. This is the public-versus-
private decision, and it is the only blocking decision before the rename can
apply:

| Option | Consequence |
|---|---|
| Full break, single name | The flat `--_button_icon-Color` is declared once in `pf-root` with its default; override chains collapse to `var(--_button_icon-Color)`. Consumers overriding the old public name break — that is the contract change. |
| One-release alias layer | Old public names forward to the new private names; delete next major. |
| Documented public set | Extension points move to `--felt-button-*`; everything else is `--_button-*` with no contract. |

Variant slots do not have this problem: `--_button-BackgroundColor` (resolved
flat slot) and `--_button-primary-BackgroundColor` (variant write-point)
differ by the modifier word, so the remap pattern survives unchanged.

**Decided on Button (2026-12-15): the full break.** One private name per
slot, declared once in `pf-root`; override chains collapsed to
`var(--_button_icon-Color)`. Consumers overriding the old public names break
— that is the contract change — and Button's consumers were migrated in the
same pass (15 component stylesheets plus `mixins.scss`; `nav.scss` still
holds seven old-grammar corner-radius writes, dead since the slots they
target no longer exist under those names).

## SCSS mechanics

Token names keep the component's interpolation variable — one per component, system-wide — with everything after it literal. Classes, keyframes (`#{$button}-icon-favorited`), and state selector vars (`$felt-button-hover`) are untouched by this pass.

```scss
// Before
@include pf-root($button) {
  --_#{$button}__icon--Color: var(--pf-t--global--icon--color--regular);
}

&--primary {
  --_#{$button}--BackgroundColor: var(--#{$button}--m-primary--BackgroundColor, var(--pf-t--global--color--brand--default));
  --_#{$button}__icon--Color: var(--#{$button}--m-primary__icon--Color, var(--pf-t--global--icon--color--on-brand--default));
}

// After (values already on --felt-* from the earlier pass)
@include pf-root($button) {                    // selector unchanged: .felt-c-button
  --_#{$button}_icon-Color: var(--felt-icon-color-regular);   // compiles to --_felt-c-button_icon-Color
}

&--primary {                                   // class unchanged: .felt-c-button--primary
  --_#{$button}-BackgroundColor: var(--_#{$button}-primary-BackgroundColor, var(--felt-color-brand-default));
  --_#{$button}_icon-Color: var(--_#{$button}_icon-primary-Color, var(--felt-icon-color-on-brand-default));
}
```

The compiled name is `--_` plus whatever the interpolated variable holds. The grammar's examples assume the bare component stem (`--_button_icon-Color`), but **Button shipped the single-variable form**: `$button` holds `felt-c-button` (it also builds the selectors), so its runtime names read `--_felt-c-button-primary-hover-BackgroundColor` — parseable, since component segments may contain hyphens, but 7 characters longer than the exploration's measurements. A component that wants the bare stem at runtime must split its variable (a selector variable plus a token variable); either way, set the vocabulary's `component` to the actual stem when validating compiled names. The map's `compiled` field previews the runtime name under the bare stem.

Consumers that renamed in the Button pass (found by the workflow's consumer
grep, or `felt-tokens.mjs tokens --component <c> <file>` on a specific file):

- `src/patternfly/sass-utilities/mixins.scss` — the `pf-v6-hamburger` mixin holds 10 button token references, all new-grammar.
- 15 component stylesheets write Button's new-grammar tokens: `tabs`, `form`, `card`, `label`, `label-group`, `inline-edit`, `back-to-top`, `table`, `menu`, `clipboard-copy`, `nav`, `login`, `banner`, `dual-list-selector`, `masthead`.
- `nav.scss` additionally writes seven old-grammar corner-radius slots (`--_#{$button}--Border*Radius`) beside one renamed sibling — dead writes. Stylelint cannot catch these (see stylelint below); the grep is the audit.

Codemod rules: apply the map to declarations **and** `var()` references;
preserve case everywhere; rename private old-grammar names
(`--_#{$button}--*`) in the same pass; never touch `--pf-t--global--*` or
`--felt-*` values.

## stylelint

Extend `custom-property-pattern` (shape only — casing, delimiters, one
PascalCase tail). This is the shipped `.stylelintrc` pattern — the Button
branch added `density` to the felt category list.

```jsonc
"custom-property-pattern": [
  "^(pf-(v[56]|t-)-(color|global|chart|[lcud])-|felt-(color|space|border|glyph|font|icon|opacity|effect|layout|motion|easing|text|duration|density)-).+$|^_(?:#\\{\\$[a-z0-9-]+\\}|[a-z0-9]+(?:-[a-z0-9]+)*)(?:_[a-z0-9]+)?(?:-[a-z0-9]+)*-[A-Z][A-Za-z0-9]*$",
  {
    "message": "Component tokens must match --_<component>[_<element>][-<modifier>][-<state>]-<Property> (one PascalCase property word)"
  }
]
```

**Stylelint only sees literal names.** Verified empirically: a literal
old-grammar name fails the pattern, but the same name authored with the
component interpolation (`--_#{$button}--BorderStartEndRadius`) passes
unchecked — `custom-property-pattern` skips interpolated property names, and
every real component token is interpolated (that is how `nav.scss`'s dead
writes survive lint). The pattern therefore guards compiled output and
one-off literal names; for authored SCSS the parser is the only enforcement.
Vocabulary membership, element word-count, and ordering are the parser's
job; wire `felt-tokens.mjs validate` into CI or a custom plugin for those.

Known shape-regex blind spots (accepted): `--_#{$button}_hamburger-icon-Path`
and `--_#{$button}-hover-primary-Color` pass the regex but fail the parser —
hyphenated elements and ordering are semantic. The shipped pattern already
dropped the old-grammar `_?pf-` alternative; the remaining `pf-` alternative
covers the legacy token bag — drop it when that bag stops shipping.

## Validation

1. **Parse** every new name — `felt-tokens.mjs validate`, zero errors. It
   accepts the SCSS form (`--_#{$button}_icon-Color`) and compiled names
   (`--_button_icon-Color`); the interpolation is normalized to the
   vocabulary's component stem. This is the core claim: names resolve
   without a per-token manifest. `tokens` extracts both grammars, so an
   already-converted file validates as one pipe:
   `tokens <file.scss> | validate --vocab <c>-vocab.json`.
2. **Collisions** — `felt-tokens.mjs collide` on the map; every collision has
   an owner and a decision.
3. **Computed-style diff** before screenshots: build old and new side by
   side, enumerate the examples page, dump `getComputedStyle` for every
   converted property in rest / hover / clicked / disabled. Target is an
   empty diff.
4. Backstop suites (all six Felt variants, per the 02 runbook).
5. **DevTools at 100% zoom** — the decision record's final step. If the
   run-on kebab chains are unreadable in practice, that is a revisit
   trigger, not a reason to relitigate privately.

## Where the convention breaks — revisit triggers

From the decision record; any of these reopens the convention:

- A new state cannot be added without colliding with the modifier vocabulary.
- A word must belong to both vocabularies (`read` vs `read-only` was the near miss).
- Case-only property boundaries break in real tooling (find-and-replace, minifiers).
- DevTools readability suffers in practice.
- The team decides the vocabularies are not worth maintaining.

Fallbacks if the convention is withdrawn, per the decision record's ordering
(*Token Naming in Felt*): **K** — property-delimited Pascal
(`--_button_icon-primary-hover--BackgroundColor`), the hedge if only the
case-only property boundary worries you; **E** — minimal-separator kebab with
lowercase properties, if PascalCase is rejected (needs a per-token manifest);
**C** — BEM-delimited kebab, if zero extra infrastructure is mandatory; flat
kebab loses the component/element boundary. Do not optimize for gzip —
reduce declarations instead (Spike: Button Slot Taxonomy).
