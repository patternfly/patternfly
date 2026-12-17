---
name: pf-felt-token-converter
description: >-
  Convert PatternFly component-level tokens to the felt private naming
  convention — case-marked property plus role vocabularies:
  --_<component>[_<element>][-<modifier>][-<state>]-<Property>. Example:
  --pf-v6-c-button--m-primary--hover--BackgroundColor becomes
  --_button-primary-hover-BackgroundColor. Works on any component: generates
  its modifier/state role vocabulary from the SCSS, builds the old-to-new
  rename map, and validates names without a per-token manifest. Use when
  renaming component tokens or custom properties to --_* private names,
  generating or checking role vocabularies, or when the user mentions felt
  token names, case-marked properties, role vocabularies, or component token
  conversion.
---

# PatternFly felt token converter (case-marked property plus role vocabularies)

Adopted convention for PatternFly component-level tokens (decision record: Obsidian *Button naming exploration*, 2026-12-03 — provisional, revisit after the Button migration). **Button's rename shipped 2026-12-15**: `button.scss` now carries only `--_#{$button}-*` names (283 unique, validating 283/283 against its reviewed vocabulary), so the convention has one component in production and the revisit triggers are observable rather than hypothetical. This skill converts **any remaining component's** token surface — `--pf-v6-c-<component>--*` public names and `--_pf-v6-c-<component>--*` private names — to the convention, and audits already-converted files.

The thesis, in one line:

> **The convention does not need a token manifest, but it does need a role vocabulary.**

The PascalCase property marks its own boundary. Two small, disjoint word lists (modifiers, states) plus fixed order resolve everything else. Names come out 11–17 characters shorter than the current format and stay fully parseable.

## The grammar

```text
--_<component>[_<element>][-<modifier>][-<state>]-<Property>
```

Order is fixed: component, element, modifier, state, property. Path segments are lowercase kebab-case; the property is **one PascalCase word**.

```css
--_button-BackgroundColor
--_button-primary-BackgroundColor
--_button-primary-hover-BackgroundColor
--_button_icon-Color
--_button_icon-primary-hover-Color
--_button-display-lg-primary-hover-BackgroundColor
--_button_icon-secondary-danger-hover-Color
```

```text
--_button_icon-primary-hover-BackgroundColor
   └─1──┘ └2─┘ └──3──┘ └4─┘ └──────5───────┘

1  component   button
2  element     icon
3  modifier    primary
4  state       hover
5  property    BackgroundColor
```

### SCSS authoring

The component segment is authored with the component's own interpolation variable — one per component, system-wide. Everything after it is literal:

```scss
--_#{$button}__icon--Color    // old
--_#{$button}_icon-Color      // new — compiles to --_button_icon-Color
--_#{$button}-primary-hover-BackgroundColor
```

The compiled name is `--_` plus whatever the variable holds. Button ships **one variable for selectors and tokens**, so `$button` holds `felt-c-button` and the runtime name is `--_felt-c-button_icon-Color` — grammar-valid (component segments may contain hyphens), 7 characters longer than the bare stem the exploration measured. **This is a per-component decision**: split the variable (a selector stem plus a bare token stem) to get `--_button_icon-Color` at runtime, or accept the longer stem and set the vocabulary's `component` to it when validating compiled names. Selector variables are untouched by this pass (`.#{$button}` compiles to `.felt-c-button` after the felt structural pass).

## What each marker does

| Marker | Signals |
|---|---|
| `--_` | private token |
| `_` | element boundary |
| `A–Z` at property start | property boundary |
| `-` | every other boundary |
| fixed order | modifier(s) before state |
| role vocabulary | whether a lowercase segment is a modifier or a state |

`_` is safe as the element marker because it never appears inside kebab-case words. `A–Z` is safe as the property marker because all path segments are lowercase.

## Invariants

- Exactly one property, always last, always one PascalCase word.
- Path segments are always lowercase kebab-case.
- `_` appears at most once, and only as the element boundary.
- Component names may contain hyphens (`button-group`); element names may not (`icon`, `progress`, `child` — never `toggle-icon`).
- Modifiers precede states; at most one state.
- A token's meaning is fixed by vocabulary membership, not by position alone.
- The modifier and state vocabularies stay **disjoint** — a word in both lists breaks parsing.

## Rename rules (old → new)

Authored forms, both sides as written in SCSS. The map emits both: `h` (the SCSS codemod target) and `compiled` (the runtime preview).

| Old (SCSS) | New (SCSS) |
|---|---|
| `--#{$button}--BackgroundColor` | `--_#{$button}-BackgroundColor` |
| `--#{$button}--m-primary--BackgroundColor` | `--_#{$button}-primary-BackgroundColor` |
| `--#{$button}--m-primary--hover--BackgroundColor` | `--_#{$button}-primary-hover-BackgroundColor` |
| `--#{$button}__icon--Color` | `--_#{$button}_icon-Color` |
| `--#{$button}--m-primary__icon--Color` | `--_#{$button}_icon-primary-Color` |
| `--#{$button}--m-secondary--m-danger--hover__icon--Color` | `--_#{$button}_icon-secondary-danger-hover-Color` |
| `--#{$button}--m-display-lg--m-primary--hover--BackgroundColor` | `--_#{$button}-display-lg-primary-hover-BackgroundColor` |
| `--_#{$button}--m-progress--PaddingInlineEnd` | `--_#{$button}-progress-PaddingInlineEnd` |

Each compiles by resolving the interpolation to the component stem — the bare name in these examples, though Button's actual stem is `felt-c-button` (see [SCSS authoring](#scss-authoring)): `--_#{$button}_icon-Color` → `--_button_icon-Color`.

Two structural changes, not cosmetics:

1. **Element moves before modifier and state.** 71 of 374 Button tokens place the element after the modifier today (`--m-primary__icon--Color`); the convention normalizes to `_icon-primary-Color`.
2. **`m-` disappears.** Role identity moves from the inline marker to the vocabularies.

Compound modifiers chain in source order (`--m-display-lg--m-primary--` → `-display-lg-primary-`). Lowercase conceptual properties recast as one PascalCase word (`__progress--width` → `-Width`). Everything that does not fit the grammar is a **decision, not a silent rename** — see hard cases.

## Role vocabularies — generated per component

Every component gets its own vocabulary, generated from its SCSS — never hand-maintained, never shared as a seed file:

```sh
node scripts/felt-tokens.mjs vocab src/patternfly/components/<Component>/<component>.scss \
  > <component>-vocab.json
```

- **Modifiers** come from the component's `--m-*` token words. Entries may be multiword (`display-lg`, `in-progress`, `split-button`) — the parser segments the chain longest-first, not per hyphen.
- **States** default to the standard interaction tiers (`hover`, `clicked`, `disabled`) when they appear. A standard tier found only as an `--m-*` modifier (Button's `clicked`) is still classified as a state — token names are identical either way, only list membership changes, and the decision is recorded in the file.
- **Candidates** are bare path words in neither list, with counts. Classifying them **is** the vocabulary decision: move each into `states` (interaction tiers — menu-toggle's `expanded`), `subElements` (part words that classify as modifiers for parsing — Button's `top`/`middle`/`bottom`/`arrow`), or `modifiers` (rendering contexts), or leave it to surface as a map flag. Button's review vocabulary-added `span` as a context word, but the shipped file restructured those tokens instead — prefer restructuring when the context needs no slots of its own.
- **Hyphenated elements** (`toggle-icon`, `status-icon`) and **foreign elements** (`c-badge`) are listed separately — both need decisions before their tokens convert.
- **Shared words** (a modifier that also appears as a bare sub-element word, e.g. `favorite`) parse as element + modifier; the collision check is the safety net.
- Keep the lists disjoint — the loader refuses a vocabulary with overlap.

## Workflow

Copy and track (substitute `<component>` throughout):

```
Felt token conversion (per component, one pass):
- [ ] Sequence check: values already on --felt-* (02 runbook); slot/layer structure
      decided — this is a names-only pass and comes last
- [ ] Generate the starter vocabulary:
      node scripts/felt-tokens.mjs vocab src/patternfly/components/<C>/<c>.scss > <c>-vocab.json
- [ ] Review the vocabulary — this IS the role-vocabulary decision: classify
      candidates, resolve hyphenated/foreign elements, keep the lists disjoint
- [ ] Extract the token surface:
      node scripts/felt-tokens.mjs tokens src/patternfly/components/<C>/<c>.scss > tokens.txt
- [ ] Find consumers outside the component dir (they rename too):
      grep -rlE --include='*.scss' -- '--_?#\{\$<c>\}(--|__)' src/patternfly | grep -v <C>/
- [ ] Freeze the surface before mapping. Button's 2026-12-07 map covered 365
      names; the variant restructuring that landed with the rename (link →
      Link component, plain → ghost, circle removed, display-lg → large)
      shrank the file to 283 before the map was applied. Structural changes
      invalidate the map — regenerate after every one.
- [ ] Generate the rename map:
      node scripts/felt-tokens.mjs map --vocab <c>-vocab.json < tokens.txt > map.json
- [ ] Resolve EVERY flagged entry (hard-case table); edit the map until only
      reviewable notes remain — the map is the working artifact
- [ ] Resolve EVERY collision (public-API decision — see reference.md)
- [ ] Apply with a case-preserving codemod: declarations AND var() references, in the
      component file, sass-utilities mixins, and every consumer file
- [ ] Update .stylelintrc custom-property-pattern (pattern in reference.md)
- [ ] Validate: node scripts/felt-tokens.mjs validate --vocab <c>-vocab.json < new-tokens.txt
      — zero errors, no per-token manifest (accepts the SCSS form and compiled names).
      `tokens` extracts both grammars, so a converted file audits as one pipe:
      node scripts/felt-tokens.mjs tokens <file.scss> | node scripts/felt-tokens.mjs validate --vocab <c>-vocab.json
- [ ] Build; computed-style diff across rest/hover/clicked/disabled; backstop suites
- [ ] Read the renamed tokens in DevTools at 100% zoom
- [ ] Update the component token contract note; record vocabulary decisions
```

Worked example, Button — mapped 2026-12-07 against the pre-rename file (386 entries resolving to 365 unique new names): **345 convert mechanically after vocabulary review, 16 are flagged decisions, 4 are deferred structural cases, 21 collide** (all one class: the public/private base-slot question). Applied 2026-12-15 alongside the variant restructuring; the shipped file carries **283 unique `--_#{$button}-*` tokens, validating 283/283** against its reviewed vocabulary — [reference.md](reference.md) records the vocabulary and every hard-case resolution. Consumers renamed in the same pass: `sass-utilities/mixins.scss` (10 references) plus 15 component stylesheets; `nav.scss` still writes seven old-grammar corner-radius slots next to one renamed sibling — dead writes, a finding, not a fix. A second component surfaces a different agenda — menu-toggle's generated vocabulary flags `expanded` (17 tokens), hyphenated elements `toggle-icon`/`status-icon`, `pill`, and `child`. That is the point: the generator produces each component's complete decision list; converting is the mechanical part.

## Auditing an already-converted component

When the component already ships `--_*` names (Button is the reference):

- [ ] Extract the surface: `node scripts/felt-tokens.mjs tokens <file.scss>` —
      yields new-grammar names; any old-grammar straggler in the output is a
      finding.
- [ ] Derive the vocabulary proposal from the converted file (`vocab` reads
      new-grammar role words as candidates; join multiword modifiers during
      review) and compare against the vocabulary recorded at conversion
      time — the reviewed vocabulary IS the component's role-decision record.
- [ ] Validate 100%: zero unclassified words, zero parse failures.
- [ ] Grep for consumers still writing the component's old-grammar names.
      Stylelint will not surface them: `custom-property-pattern` skips
      interpolated names, and every authored component token is interpolated.
      Dead writes are findings, not fixes — report them.

## Hard cases → decisions, never silent renames

| Case | Example (current) | Resolution |
|---|---|---|
| Persistent condition | menu-toggle `--expanded--*` | Classify as a state (interaction tier) or a modifier — deliberately, in the vocabulary. |
| Standard tier marked `m-` | Button `--m-clicked--*` | Classify as a state. Names are identical either way; only list membership changes. Button shipped `clicked` as a state. |
| Sub-element parts | `--hamburger-icon--top--collapse--path` | Element = `hamburger`; parts in `subElements` → `--_button_hamburger-top-collapse-Path`. Or fold into the property. Button shipped the subElements form. |
| Icon sub-layers | `__icon--favorite--Opacity` | Parse as element + modifier (`favorite` is one). Collision-check against `--m-favorite__icon--*`. Button shipped `_icon-favorite-Opacity`. |
| Hyphenated element | menu-toggle `__toggle-icon--*` | Element names are single words. Rename the element, fold the suffix, or restructure — decide per component. Button split `hamburger-icon` into a `hamburger` element (paths) and a `hamburger` modifier (icon family). |
| Rendering context | `--span--m-link--m-inline--*` | Add `span` to the modifier vocabulary as a context word, or restructure the tokens. Button restructured: a span-scoped selector writes the same inline/icon tokens, so `span` left the vocabulary. |
| Slot-layer words | `__icon--state--Color`, `--m-display-lg--variant--hover--X` | **No role in this grammar. Never vocabulary-add.** Restructure so the word disappears, or defer the token. Button restructured both away — state promotions write flat slots with the chain inline. |
| Lowercase conceptual property | `__progress--width`, `--border--offset` | One PascalCase word: `-Width`, `-BorderOffset`. Button's `border--offset` folded to `-BorderOffset` and gained the `after` pseudo-element context (`--_button-after-BorderOffset`). |
| Property value/layer suffix | `--Background--click`, `AnimationDuration--notify` | Fold into the property: `ClickBackground`, `NotifyAnimationDuration`; review the reading. Button shipped `ClickBackground`; the `--notify` suffix was dropped, not folded — the `notify` modifier already disambiguates (`--_button_icon-notify-AnimationDuration`). |
| Foreign component slot | `--m-primary__c-badge--BorderColor` | Another component's namespace — keep the child's own token names and decide the scoped slot separately. Button decided: `badge` reserved as an element (`--_button_badge-primary-BorderColor`). |
| Base public/private pair | `--pf-v6-c-button__icon--Color` vs `--_pf-v6-c-button__icon--Color` | Both map to `--_button_icon-Color`. The public-API decision (reference.md) — Button shipped the full break: one private name, declared once. |

Full worked resolutions: [reference.md](reference.md).

## Anti-patterns

- **Lowercasing properties, or any case-destroying find-and-replace.** The capital letter IS the property boundary; a lowercase pass destroys it silently. Codemods must preserve case.
- **Writing token names with a literal component stem** (`--_button_icon-Color` in SCSS) instead of the component's interpolation variable (`--_#{$button}_icon-Color`) — the interpolation is the system-wide authoring convention.
- Renaming flagged or deferred tokens without deciding — unclassified words, layer words, and sub-elements are decisions, not noise.
- Element after modifier (`--_button-primary_icon-Color`) — wrong order.
- Keeping `--m-` anywhere (`--_button--m-primary-…` does not match the grammar).
- Double `__`, or hyphens inside element names (`--_button__icon-Color`, `--_button_hamburger-icon-Path`).
- Mixing grammars in one component beyond the transition commit.
- Renaming classes, keyframes, or state selector vars (`$felt-button-hover`) in the same pass — this is a tokens-only pass.
- Hand-maintaining vocabularies, or adding layer words (`variant`, `state`, `rest`) to make the parser pass.
- Sharing one component's vocabulary as another component's seed — generate per component.
- Skipping the collision check — `__icon--favorite--*` and `--m-favorite__icon--*` map to the same name.
- Forgetting consumers: Button's rename touched `sass-utilities/mixins.scss` (10 references) and 15 component stylesheets (tabs, form, card, label, label-group, inline-edit, back-to-top, table, menu, clipboard-copy, nav, login, banner, dual-list-selector, masthead) — the workflow grep recomputes the list per component.
- Shipping without the stylelint pattern and parser validation — the invariants are not self-enforcing.
- Adding a new state (`focus`, `visited`) without checking vocabulary disjointness first.

## Reference

- Vocabulary generation, parsing algorithm, hard-case resolutions, SCSS mechanics, stylelint pattern, validation, and the public-API decision: [reference.md](reference.md)
- Converter CLI: [scripts/felt-tokens.mjs](scripts/felt-tokens.mjs) — `vocab`, `tokens`, `map`, `validate`, `collide` modes
