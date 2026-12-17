---
name: felt-cascade-layers
description: >-
  Convert a PatternFly component stylesheet to the felt architecture:
  flip the component namespace to felt-c-*, split modifiers into felt-c-*
  BEM variant classes and felt-m-* state classes (all 0,1,0), move token
  precedence into five per-component @layer tiers
  (<component>.base/variant/sizing/context/disabled) declared behind an
  empty, reserved <component> layer, with CSS properties unlayered, and
  update Handlebars emission via the feltv helper. Token
  names and values are kept exactly as they are so visual regression tests
  can verify the structural refactor is visually identical; token
  conversion and token renaming are separate later passes. Supersedes
  pf-cascade-layers for felt work. Use when converting any component to
  felt, placing felt-m-* state classes, writing or editing a felt layers
  file, or when the user mentions felt conversion, felt-c-* / felt-m-*
  classes, the feltv helper, or the felt layer architecture.
---

# Felt cascade layers

Turn a native component stylesheet (`pf-root` bag plus `&.pf-m-*` modifiers)
into a felt layers file. Button is the converted reference implementation —
canonical example `src/patternfly/components/Button/button.scss`; worked
snippets in [examples.md](examples.md). Apply the same rules to any
component.

This skill is the **structural pass**: classes, state classes, layers, the
namespace, and template emission. It deliberately does not touch tokens.

Sibling skills, for the passes that come after this one verifies:

- `pf-felt-token-converter` — renames component tokens to the private
  `--_*` convention. Run it only after this pass has passed visual
  regression.
- `pf-fallback-slots` — reduces token count with `var()` chains.
- `pf-cascade-layers` — the pre-felt version of this skill. Superseded here;
  do not follow its shared `pf.*` layer names or its `pf.density` tier.

## Conversion contract

| | Native (start) | Felt (end) |
|---|---|---|
| Component class | `pf-v6-c-button` | `felt-c-button` (unversioned) |
| Variant class | `&.pf-m-primary` → 0,2,0 compound | `&--primary` → 0,1,0 single class |
| State class | `&.pf-m-clicked` / `.pf-m-disabled` | bare `felt-m-clicked` / `felt-m-disabled` → 0,1,0 |
| Token names | `--pf-v6-c-button--m-primary--hover--BackgroundColor` | **unchanged** |
| Token values | `var(--pf-t--global--*)` | **unchanged** |
| Layers | none (source order + specificity) | `@layer button, button.base, button.variant, button.sizing, button.context, button.disabled` |
| Properties | everywhere | unlayered declarations only |
| Namespace var | `$button: pf-v6-c-button` | `$button: #{$felt-prefix} + 'c-button'` |
| HBS | `button--IsPrimary='pf-m-primary'` | `button--IsPrimary=(concat (feltv) 'button--primary')` |

Because token names and values are untouched, the before and after render
identically — that is what makes visual regression a valid check for this
pass. Value conversion (`--pf-t--global--*` → `--felt-*`) and token renaming
are separate passes with their own visual verification.

## Prerequisites — facts about the felt world

- **Namespace flip.** `sass-utilities/init.scss` defines `$felt-prefix: 'felt-'`.
  Converting a component means changing its entry in
  `sass-utilities/namespaces-components.scss` to
  `#{$felt-prefix} + 'c-<name>'`. Unconverted components keep `pf-v6-c-*`.
  The flip is global: every other component's `$c` reference to yours now
  emits the felt name (see [Cross-component rules](#cross-component-rules)).
- **`feltv` helper.** `scripts/helpers.mjs` exports `feltv`: `{{feltv}}` →
  `felt-c-`, `{{feltv 'unset-prefix'}}` → `felt-`. Variant and element classes
  use the component prefix; `felt-m-*` state classes use the unset prefix.
  The old `pfv` helper still exists for unconverted components.
- **Stylelint.** `selector-class-pattern: [pf-|felt-]` accepts both class
  namespaces. `custom-property-pattern` is enforced on literal token names
  and skips interpolated ones (`--#{$c}--*`), so the component's existing
  token names pass untouched. State selector variables
  (`$felt-<component>-clicked`) satisfy `scss/dollar-variable-pattern`.

## Classify every modifier

Inventory every `pf-m-*` on the component root and its elements, then sort:

| Tier | Test | Class form | Button examples |
|---|---|---|---|
| Variant | Changes what the component **is** — own visual identity | `&--name` (BEM, on the block) | primary, secondary, tertiary, ghost, control, attention, warning, danger |
| Size / layout | Changes the box, not the identity | `&--name` | small, large, inline, block, no-padding |
| **State** | Mirrors an interaction/ARIA state, toggles during the lifecycle, or recurs across components | **bare `felt-m-name`** | clicked, disabled, aria-disabled, read, unread, in-progress, favorited, expand, collapse, notify, active |
| Feature / role flag | Component-internal wiring; no own visual identity | `&--name` | favorite, progress, settings, hamburger, stateful, docked |
| Utility | Positional/directional, element-level | `felt-m-*` (global) | start, end, dir-rtl |

The state test in one line: a **variant** answers "which kind is this?";
a **state** answers "what is it doing / has it been flagged as right now?"
States stack on variants (`felt-c-button--ghost felt-m-disabled`); two
variants never stack. Class syntax and layer assignment are decoupled —
the class name is the consumer API, the layer is cascade precedence
(see [State classes](#state-classes)).

## Token policy — this pass changes structure, not tokens

- **Keep every existing token name.** The component's public tokens —
  `--#{$c}--<Property>`, `--#{$c}__<element>--<Property>`, and
  `--#{$c}--m-<modifier>[-<state>]--<Property>` — are its existing override
  API. Keep their names even when the class that writes them changes:
  `pf-m-unread` becomes `felt-m-unread`, the `--#{$c}--m-unread--*` tokens
  keep their names. Interpolated names follow the namespace flip —
  `--#{$c}--*` emits as `--felt-c-<component>--*` once `$c` flips. That
  prefix change is part of this pass's breaking change, not a violation of
  this policy; the token *shape* (`--m-<modifier>--*`, hover/clicked
  sub-tokens) is what stays unchanged.
- **Keep every existing value.** Every `var(--pf-t--global--*)` (or palette,
  or felt) reference stays exactly as written.
- **Introduce private slots only where the layer split needs them** — a
  value the native file expressed with rest/hover variants that now needs to
  move between layers. Slots are named `--_#{$c}--<Property>` and
  `--_#{$c}__<element>--<Property>`: leading underscore, kebab-case
  segments, `--` between segments. Example:
  `--_#{$button}--BackgroundColor`, `--_#{$button}__icon--Color`.
- **Slot writes read public first, then the existing value:**

  ```scss
  &--primary {
    --_#{$button}--BackgroundColor: var(--#{$button}--m-primary--BackgroundColor, var(--pf-t--global--color--brand--default));
  }
  ```

- **Unlayered declarations read public first, then slot:**

  ```scss
  color: var(--#{$button}--Color, var(--_#{$button}--Color));
  ```

- **Do not** convert values to `--felt-*`, add density bridges, rename
  tokens, or drop public tokens. If you notice a missing felt token while
  working, note it for the token pass — do not convert inline.

## State classes

### Vocabulary

`felt-m-*` is a **library-global namespace**, reserved like `pf-m-*` was.
Before introducing a new state name, check the vocabulary table below and
other converted components; add genuinely new names to this skill's table
when you introduce them.

| Class | Kind | Consumed via |
|---|---|---|
| `felt-m-clicked` | universal (press state, demo hook for `:active`) | state selector var |
| `felt-m-disabled` | universal (mirrors `:disabled` on span/anchor) | state selector var (token composites in `<component>.disabled`) + unlayered declaration |
| `felt-m-aria-disabled` | universal (mirrors `aria-disabled="true"`) | state selector var + token block in `<component>.disabled` + unlayered declaration |
| `felt-m-active` | universal (mirrors `aria-pressed`) | unstyled until spec'd — placement decided then |
| `felt-m-read`, `felt-m-unread` | states of a stateful feature | token block in the host's layer |
| `felt-m-in-progress` | state of a progress feature | token block + unlayered declaration |
| `felt-m-favorited` | state of a favorite feature | token block + unlayered declaration |
| `felt-m-expand`, `felt-m-collapse` | states of a hamburger feature | token block |
| `felt-m-notify` | transient animation trigger | unlayered declaration only |
| `felt-m-start`, `felt-m-end`, `felt-m-dir-rtl` | utilities | **do not define or restyle** — see Leave alone |

### Placement rule

> A `felt-m-*` class lives **in the layer of its host feature, after that
> host** — subject to a **precedence floor**: a state may never sit below a
> layer it must outrank. Precedence beats co-location. Universal states have
> no host: the pseudo-class forms travel as state selector vars through every
> layer; the class forms (`felt-m-disabled`, `felt-m-aria-disabled`) live in
> the terminal `<component>.disabled` layer.

Button's placements, with what each position guards:

- `felt-m-read` / `felt-m-unread` → `button.variant`, after ghost. Guards:
  beats ghost's resting fill on the stateful+unread+ghost combo; ghost feeds
  read via the host-remap of read's public tokens.
- `felt-m-in-progress` → `button.context`. Guards: spinner-slot padding beats
  `--small` / `--large` / `--no-padding` padding in `button.sizing`.
- `felt-m-favorited` → `button.context`. Guards: favorite color beats
  no-padding's resting icon color. (Its host `--favorite` is unlayered wiring
  with no token rules — placed by the precedence floor, not co-location.)
- `felt-m-expand` / `felt-m-collapse` → `button.context` with `--hamburger`.
  No cross-layer interactions; the freest of the states.
- `felt-m-disabled` / `felt-m-aria-disabled` token blocks →
  `button.disabled`, last. A plain class at 0,1,0 must beat `:hover` at
  0,2,0 — only layer order compensates for the specificity gap.

There is **no state tier**. Revisit only when a *hostless, non-disabled*
state needs token rules (`felt-m-active` is the dormant candidate) — and
ratify that as a library-wide standard, not one component's edit. Reasons:
a `state` tier would collide conceptually with variants, which are also BEM
modifiers; pseudo-class states plus unlayered state declarations can never
be centralized anyway; and the five-tier shape stays uniform across
components until a library-wide decision says otherwise.

### The three state patterns

**1. Universal states — selector vars.** Declare once, above the layers,
named from the component (`$felt-button-clicked`, `$felt-card-disabled`):

```scss
$felt-button-hover-focus: ":is(:hover, :focus-visible)";
$felt-button-clicked: ":is(:active, .felt-m-clicked)";
$felt-button-disabled: ":is(:disabled, .felt-m-disabled, .felt-m-aria-disabled)";
```

Hover and clicked are **not layers** — these vars weave them through every
layer (`&#{$felt-button-clicked}` inside each variant block). Swapping class
spellings inside `:is()` is specificity-neutral: `:is()`, `:not()`, `:has()`
take the specificity of their most specific argument; `:where()` is zero.

**2. State token blocks — layer-level siblings.** Bare classes at the layer
level, after the component block, keeping their relative order. They write
the same tokens the old `&.pf-m-unread` block wrote:

```scss
@layer button.variant {
  .#{$button} {
    // ... variants ...
  }

  // Read — a state of --stateful
  .felt-m-read {
    --_#{$button}--BackgroundColor: var(--#{$button}--m-read--BackgroundColor, var(--pf-t--global--background--color--control--default));

    &#{$felt-button-hover-focus} { /* ... */ }
    &#{$felt-button-clicked} { /* ... */ }
  }
}
```

**3. State declarations — `@at-root`, unlayered, in position.** CSS
properties for states stay in the unlayered declarations half. A bare class
nested under `.#{$button}` compiles to a **descendant** — escape with
`@at-root`, which preserves the source position and stays inside any
`@layer` or unlayered scope it is written in:

```scss
.#{$button} {
  // ... declarations ...

  @at-root .felt-m-disabled {
    pointer-events: none;
  }

  @at-root .felt-m-aria-disabled {
    cursor: default;
  }

  @at-root .felt-m-favorited .#{$button}__icon {
    animation-name: #{$button}-icon-favorited;
    animation-duration: var(--#{$button}--m-favorited__icon--AnimationDuration, var(--pf-t--global--motion--duration--md));
  }
}
```

Split a two-selector rule rather than merging through `:is()` — `&:disabled,
&--disabled { pointer-events: none }` becomes `&:disabled` (0,2,0) plus
`@at-root .felt-m-disabled` (0,1,0), preserving each selector's specificity.

## File shape

```scss
@use '../../sass-utilities' as *;

@layer <component>, <component>.base, <component>.variant, <component>.sizing, <component>.context, <component>.disabled;

// State selectors
$felt-<component>-hover-focus: ":is(:hover, :focus-visible)";
$felt-<component>-clicked: ":is(:active, .felt-m-clicked)";
$felt-<component>-disabled: ":is(:disabled, .felt-m-disabled, .felt-m-aria-disabled)";

//// Tokens — base
@layer <component>.base {
  @include pf-root($c) {
    // existing public tokens stay; private slots seeded where the split needs them
  }

  .#{$c} {
    // generic hover/clicked slot writes (border width bumps, icon transitions)
    // element + utility hooks: &__icon.felt-m-start { --_#{$c}__icon--MarginInlineEnd: ... }
  }
}

//// Variant: what kind is this?
@layer <component>.variant { /* &--name blocks; shared-slot winner last (danger after secondary) */ }

//// Sizing: how big, how inline?
@layer <component>.sizing { /* padding order: --no-padding, then --small, then --inline */ }

//// Context: what is different about this instance?
@layer <component>.context { /* features + state-class siblings */ }

//// Disabled: is it unavailable?
@layer <component>.disabled { /* &#{$felt-<component>-disabled} composites + felt-m-aria-disabled tokens */ }

//// Declarations — unlayered on purpose
.#{$c} {
  // every property once per state; state-class rules via @at-root; elements
}
```

**Layer names are per-component.** Every converted component declares its
own five tiers, namespaced to itself — `button.*`, later `card.*`,
`menu-toggle.*` (hyphens are valid in layer names). A wrong list in one
component cannot corrupt another component's precedence, which is why this
model was chosen over a shared namespace. The tier is named `sizing`, not
`density`, deliberately: the felt token system owns a global `density`
layer for the compact/spacious axis, and size modifiers are consumer
opt-ins — whether they ever track the density axis is an open design
question. Two global facts still apply:

- **Import order is cross-component precedence.** Layer order is established
  per document by first declaration, and components import in
  `components/_index.scss` order — a later-imported component's entire stack
  outranks an earlier one's. That is the existing context-over-component
  convention: a component that renders and restyles yours wins.
- **Disabled is terminal only within its own component.** A later-converted
  component that restyles your tokens can override your disabled treatment
  unless it handles the state itself — its overrides should carry your
  disabled selector var (`&#{$felt-<component>-disabled}`) when they touch
  state-affected slots. This is the one trade-off vs a shared namespace;
  per-component keeps conversion incremental and mistakes local.

## The component layer

The layer statement declares the component layer itself (`button`) ahead of
its five tiers. It exists as an empty parent today and must stay empty —
the reservation is the point.

**What it reserves.** The future home of the unlayered declarations half.
Today that half must remain exposed — unlayered — because the
`base/reset.scss` `:where(...)` reset is unlayered and unlayered CSS beats
every layer at any specificity; a layered property loses to a 0,0,0 reset.
When **every** component has adopted `@layers`, the library can flip in one
coordinated change: the reset moves into a layer first, then every
component's declarations half moves into its own component layer
(`@layer <component> { ... }` wrapping what is today the unlayered half).
After the flip, cross-component precedence is pure layer order — import
order, the existing convention — and no component CSS competes in the
unlayered cascade.

**Why the reservation is safe.** CSS sorts rules written directly in a
parent layer into an implicit sub-layer *after* that layer's nested layers
(css-cascade-5 §6.4.3), so the declarations half keeps its position after
`<component>.disabled` when it moves in. The two halves are property-
disjoint anyway — tiers write custom properties, declarations write CSS
properties — so they never compete with each other. What the move changes
is only what the coordinated flip manages: precedence against the reset and
against other components.

**Why nothing moves in early.** A component that moves its declarations
into the layer ahead of the flip loses every property to the unlayered
reset, and an unlayered holdout beats every converted component regardless
of import order — inverting the context-over-component convention for that
pair. Library-wide flip or nothing; one component early is never a pilot.

It is **not a sixth tier**. Nothing goes in it: no tokens (the tiers own
those), no properties (the unlayered half owns those), no state blocks. Do
not collapse the five tiers into it, and do not let a rule land there just
because the layer exists.

## Two halves

**Inside `@layer`: custom properties only.** A layered `color` loses to the
unlayered `patternfly-base` reset (`:where(button, input, …)` is 0,0,0 and
unlayered CSS beats every layer).

**Below the layers: every CSS property**, still unlayered, so today's
specificity against that reset is unchanged.

> Layers decide what value a token gets. Unlayered rules decide which token
> each property reads.

The unlayered half is temporary by design — its destination is the reserved
[component layer](#the-component-layer), once every component has adopted
`@layers`.

## Compounds and remaps

Do not emit `.#{$c}--secondary.#{$c}--danger` or `.#{$c}--ghost.felt-m-read`.
Compose with one of two mechanisms, and do not mix them:

- **Host-keyed state pairs compose by remap.** The host modifier rewrites
  the inputs the state reads — the same public token names the native
  compounds used:

  ```scss
  // button.variant — ghost hosts read: read renders ghost-like when both classes are present.
  &--ghost {
    --#{$button}--m-read--BackgroundColor: var(--#{$button}--m-plain--BackgroundColor, transparent);
    --#{$button}--m-read--BorderColor: var(--#{$button}--m-plain--BorderColor, transparent);
  }
  ```

  `felt-m-read` stays one class (later in the layer) and reads
  `var(--#{$button}--m-read--BackgroundColor, <control fill>)`.

- **Universal states compose by selector-var compound.** Variant × disabled
  pairs ride the var: `&--ghost#{$felt-button-disabled}` in
  `button.disabled`. Disabled is layer-ordered, so the compound's 0,2,0
  rides the terminal layer, and the var keeps one mechanism covering
  `:disabled`, `felt-m-disabled`, and `felt-m-aria-disabled` at once.

The remap is also the escape hatch when a **lower layer must beat a higher
one** — the higher layer reads a token the lower layer sets. Remaps are
resolved at computed-value time, so they work across any layer boundary;
that is why layer moves never break them.

**Inversion health-check.** That escape hatch must stay rare and point
upward (lower layer feeds a higher layer's hook, keyed to a named pairing).
Button's full set: `--control`→`--small`, `--stateful`→`--small`,
`--ghost`→`felt-m-in-progress`, `--inline`→`--progress`,
`--inline`→`felt-m-in-progress` (cross-layer), plus same-layer compounds
`--secondary`→`--danger`, `--ghost`→`felt-m-read`, `--ghost`→`--stateful`,
`--no-padding`→`--small`. If a routine state needs indirection to co-exist
with its siblings, or any remap points downward, the layer assignment is
wrong — re-split, don't patch.

## Classify into layers

Each layer answers one question; assign by behavior, not by class syntax:

| Layer | Question | Button residents |
|---|---|---|
| `button.base` | What are the defaults? | slot seeds, existing public tokens, generic hover/clicked writes, element geometry |
| `button.variant` | What kind is this? | primary, secondary, tertiary, control, ghost, stateful, attention, warning, danger **+ `felt-m-read` / `felt-m-unread`** (states of stateful) |
| `button.sizing` | How big, how inline? | small, large, no-padding, inline, block |
| `button.context` | What is different about this instance? | progress **+ `felt-m-in-progress`**, favorite **+ `felt-m-favorited`**, hamburger **+ `felt-m-expand` / `felt-m-collapse`**, settings |
| `button.disabled` | Is it unavailable? | `:disabled`, `felt-m-disabled`, `felt-m-aria-disabled` — terminal |

Within a layer, source order still decides same-slot ties. State the order
in a comment; do not alphabetize. `button.variant`: the shared-slot winner
goes last (`--danger` after `--secondary`; states after their host).
`button.sizing`: padding order is `--no-padding`, then `--small`, then
`--inline`, so small beats no-padding and inline beats small.

## Leave alone

- **Tokens and values.** Every existing token name and value stays; the
  token passes come later.
- **Foreign classes.** `:where(.#{$badge}.pf-m-unread)`,
  `:is(.#{$page}__dock, .#{$compass}__dock).pf-m-expanded` — other
  components' classes, whatever their prefix. Their components migrate
  separately.
- **Utilities.** `&__icon.felt-m-start`, `&__icon.felt-m-end`,
  `.#{$felt-prefix}m-dir-rtl` — global utility vocabulary. `start` / `end`
  are element hooks your component styles itself; templates emit `felt-m-*`
  for them. `dir-rtl` is not defined anywhere yet (the legacy class is
  `pf-m-dir-rtl`) — leave the reference, record the gap, and note it in
  your report.
- **Unlayered territory.** Animations and `@keyframes` (component-scoped
  names like `#{$button}-icon-notify`), media queries, SVG path geometry,
  `__text` / `__count` layout, `pf-size-prem()` offsets.

## Selector traps

```scss
// Wrong: descendant — a bare class nested under the block never reaches the root.
.#{$c} {
  .felt-m-read { }   // compiles to .#{$c} .felt-m-read (0,2,0, wrong element)
}
// Right: @at-root (unlayered) or a layer-level sibling (token blocks).

// Wrong: &.felt-m-x — compound, 0,2,0, a specificity increase.
&.felt-m-disabled { }          // .#{$c}.felt-m-disabled (0,2,0)
// Right: @at-root .felt-m-disabled (0,1,0), or &#{$felt-<component>-disabled}
// when the state selector var already carries the compound.

// Wrong: generic hover slots as a descendant of the block.
.#{$c} {
  #{$felt-<component>-hover-focus} { }   // .#{$c} :is(:hover, :focus-visible)
}
// Right
.#{$c} {
  &#{$felt-<component>-hover-focus} { }
}

// Wrong inside &--danger: & twice-compounds the modifier.
&:not(&--link) { }             // :not(.#{$c}--danger--link), always true
// Right
&:not(.#{$c}--link) { }
```

Also:

- End `var(--_#{$c}--Token)` chains with a real value; an inner reference with
  no fallback is dropped at computed-value time if the base tier never
  declares the slot.
- Unitless `0` inside `calc()` invalidates the whole value — unless it is a
  deliberate padding slot so a `MinWidth` calc falls through to `revert`.
  Check before "fixing".
- Icon color often needs three slots (`--_Color`, `--_state--Color`,
  `--_disabled--Color`) when another element reads the resting color.
- Do not restate a property on a 0,3,0 state rule when a 0,2,0 descendant
  sets it. Pass hover values through the slot.

## Templates (HBS) and docs

In this component only — other components' templates are out of scope:

```hbs
{{!-- variants and elements: component prefix --}}
button--IsPrimary=(concat (feltv) 'button--primary')

{{!-- state classes: unset prefix --}}
button--IsClicked=(concat (feltv 'unset-prefix') 'm-clicked')
button--IsAriaDisabled=(concat (feltv 'unset-prefix') 'm-aria-disabled')
button--IsInProgress=(concat (feltv 'unset-prefix') 'm-in-progress')

{{!-- disabled span/anchor: class emission where the attribute cannot exist --}}
{{#if button--IsDisabled}}
  {{#if (concat button--type button--IsSpan button--IsAnchor)}}
    felt-m-disabled
  {{/if}}
{{/if}}
```

Docs: update the frontmatter `cssPrefix`, the usage-table rows, and the
a11y-table class references for every class you renamed or moved to
`felt-m-*`. Leave rows for classes you did not touch even if stale — note
them in the report instead.

## Cross-component rules

- **Report, don't edit.** Grep the tree for other components referencing
  your classes: `.#{$c}`, `--#{$c}--`, template params, raw
  `button--modifier="pf-m-*"` strings. After the namespace flip and class
  renames, some of those references go stale (dead tokens, renamed
  modifiers). List them in the report; do not edit other components unless
  asked.
- **Foreign states on your component.** Some components put their own state
  classes on yours (`pf-m-expanded` on buttons, styled by Table and
  TextInputGroup). Those are *their* API on your element — leave them and
  their styling alone.
- **One component per pass.** Do not flip a second namespace, do not add
  `felt-m-*` definitions to a global stylesheet, do not add a sixth tier to
  the layer list, and do not convert token values.

## Workflow

- [ ] Inventory: root `pf-m-*` modifiers, compounds, elements, cross-component
      references, hbs emissions, docs tables. Capture the starting selector
      count (baseline for verification).
- [ ] **Capture the visual baseline before editing** — the structural pass
      must be visually identical, so the baseline is the arbiter. Build and
      run the project's backstop config across the theme axes it tests;
      refresh reference bitmaps first if the branch already has drift.
- [ ] Classify each modifier: variant / size / state / feature / utility.
- [ ] Flip the namespace in `namespaces-components.scss`; compile to find the
      blast radius.
- [ ] Write the file: the component layer + five-tier layer line + state
      selector vars + five layers + unlayered declarations. Move the
      existing token writes into the layers unchanged; add private slots
      only where the split needs them.
- [ ] Convert state classes per the placement rule: selector vars for
      universal states, layer siblings for token blocks, `@at-root` for
      declarations.
- [ ] Update this component's hbs (`feltv` patterns) and its docs tables.
- [ ] Verify (next section). Commit the conversion as one reviewable unit.

## Verification

1. **Visual regression.** Run the same backstop suite against the baseline.
   The diff must be zero: this pass changed structure, not rendering. The
   one deliberate behavior refinement is `:focus` → `:focus-visible` in the
   hover state selector — cover it with a keyboard-focus test and note it
   in the report.
2. **Compile.** `npx sass src/patternfly/patternfly.scss <tmp>/out.css` — no
   errors; rule count before and after differs only by intended changes.
3. **Lint.** `npm run lint:sass` — clean on your file and the tree.
4. **Class alignment.** Every class your templates emit has a rule; every
   class a rule targets is emitted somewhere (grep both sides; raw
   `--modifier` strings included).
5. **Specificity neutrality.** A rename must not change specificity: single
   classes stay 0,1,0; compounds stay what they were; `:is()` swaps are
   neutral. Spot-check the compiled selectors for the states you moved.
6. **No leftovers.** No old class names in your SCSS, templates, or docs; no
   token names or values changed (diff should show token lines untouched
   except for the writes moving between layers).
7. **Report.** New `felt-m-*` names added to the vocabulary, felt-token gaps
   noted for the token pass, stale cross-component references, remaining
   utilities that don't exist.

## Auditing an already-converted component

When the component is already a felt layers file, run this skill in audit
mode: check every rule in this file against it and classify each deviation
as a file gap or a skill gap. Two adjustments:

- **The token policy is not a compliance criterion.** If the component has
  completed the token passes — private `--_*` names, `--felt-*` values,
  density bridges — that is expected state, not a violation.
- The placement rule, the vocabulary, the three state patterns, the
  two-halves rule, and the layer list (the empty component layer plus the
  five tiers, in that shape) are compliance criteria; deviations there are
  findings.

Run the same verification: compile, lint, state-class layer placement in
the compiled output, class alignment between templates and rules, and the
inversion health-check.

## Stop

- Do not put a CSS property inside `@layer`.
- Do not put any rule in the `<component>` layer — it is reserved, empty,
  until the library-wide flip (see [The component layer](#the-component-layer)).
- Do not change token names or values — the token passes come later, after
  this pass passes visual regression.
- Do not define `felt-m-*` utilities (start/end/dir-rtl) or add a sixth
  tier to the layer list.
- Do not rename another component's classes or tokens.
- Do not declare fewer or differently-named tiers than the standard five —
  `<component>.base, <component>.variant, <component>.sizing,
  <component>.context, <component>.disabled`, in that order.
- If the component is already a felt layers file, edit it; do not wrap it
  again.
