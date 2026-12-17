# Felt cascade layer examples

Button, the reference conversion — `src/patternfly/components/Button/button.scss`.
Reproduce these forms for any component: one class per modifier at 0,1,0,
state classes as bare `felt-m-*`, slot writes inside the layers, CSS
properties only in the unlayered half — and **token names and values
unchanged**, so the before and after render identically and visual
regression can prove it.

## Variant class + slot conversion

```scss
// Native — .pf-v6-c-button.pf-m-primary (0,2,0), restating hover tokens
.#{$button} {
  &.pf-m-primary {
    --#{$button}--BackgroundColor: var(--#{$button}--m-primary--BackgroundColor);
    --#{$button}--Color: var(--#{$button}--m-primary--Color);
    --#{$button}--hover--BackgroundColor: var(--#{$button}--m-primary--hover--BackgroundColor);
  }
}
```

```scss
// Felt — .felt-c-button--primary (0,1,0), button.variant layer.
// Token names and values are unchanged; the slot is new, the public
// --m-* token is kept as the override tier.
&--primary {
  --_#{$button}--BackgroundColor: var(--#{$button}--m-primary--BackgroundColor, var(--pf-t--global--color--brand--default));
  --_#{$button}--Color: var(--#{$button}--m-primary--Color, var(--pf-t--global--text--color--on-brand--default));

  &#{$felt-button-hover-focus} {
    --_#{$button}--BackgroundColor: var(--#{$button}--m-primary--hover--BackgroundColor, var(--pf-t--global--color--brand--hover));
    --_#{$button}--Color: var(--#{$button}--m-primary--hover--Color, var(--pf-t--global--text--color--on-brand--hover));
  }

  &#{$felt-button-clicked} {
    --_#{$button}--BackgroundColor: var(--#{$button}--m-primary--hover--BackgroundColor, var(--pf-t--global--color--brand--hover));
  }
}
```

HTML: `class="felt-c-button felt-c-button--primary"`. A consumer override
sets `--felt-c-button--m-primary--BackgroundColor` — the token's shape and
role are unchanged. Note that interpolated names follow the namespace flip:
`--#{$button}--*` emits as `--felt-c-button--*` once `$button` flips, so
pre-flip `--pf-v6-c-button--*` overrides stop applying. That prefix change
is part of this pass's breaking change, not a token-policy violation.

## State class conversion

```scss
// Native — 0,2,0 compound, source-order composition
.#{$button} {
  &.pf-m-unread {
    --#{$button}--BackgroundColor: var(--#{$button}--m-unread--BackgroundColor);
    --#{$button}__icon--Color: var(--#{$button}--m-unread__icon--Color);
  }
}
```

```scss
// Felt — a state of --stateful, so it lives in button.variant as a bare
// sibling class (0,1,0), after ghost. The public --m-unread--* token
// names and pf-t values are unchanged; only the class that triggers
// them changed.
@layer button.variant {
  .#{$button} { /* ...ghost, stateful, danger... */ }

  // Unread
  .felt-m-unread {
    --_#{$button}--BackgroundColor: var(--#{$button}--m-unread--BackgroundColor, var(--pf-t--global--color--brand--default));
    --_#{$button}__icon--Color: var(--#{$button}--m-unread__icon--Color, var(--pf-t--global--icon--color--on-brand--default));

    &#{$felt-button-hover-focus} {
      --_#{$button}--BackgroundColor: var(--#{$button}--m-unread--hover--BackgroundColor, var(--pf-t--global--color--brand--hover));
    }

    &#{$felt-button-clicked} {
      --_#{$button}--BackgroundColor: var(--#{$button}--m-unread--hover--BackgroundColor, var(--pf-t--global--color--brand--clicked));
    }
  }
}
```

Universal states never become blocks — they ride the vars declared above the
layers:

```scss
$felt-button-hover-focus: ":is(:hover, :focus-visible)";
$felt-button-clicked: ":is(:active, .felt-m-clicked)";
$felt-button-disabled: ":is(:disabled, .felt-m-disabled, .felt-m-aria-disabled)";
```

## State declarations via @at-root

Properties for state classes stay unlayered, in position, escaped from the
block so they stay bare classes:

```scss
.#{$button} {
  // split, don't merge through :is() — preserves each selector's specificity
  &:disabled {
    pointer-events: none;
  }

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

## Compound without a compound selector

`--ghost` + `felt-m-read` must not emit
`.felt-c-button--ghost.felt-m-read`. The host rewrites the inputs the state
reads — the same public token names the native compound used:

```scss
// button.variant — ghost hosts read
&--ghost {
  --#{$button}--m-read--BackgroundColor: var(--#{$button}--m-plain--BackgroundColor, transparent);
  --#{$button}--m-read--BorderColor: var(--#{$button}--m-plain--BorderColor, transparent);
  --#{$button}--m-read--hover--BackgroundColor: var(--#{$button}--m-plain--hover--BackgroundColor, transparent);
}
```

`felt-m-read` stays one class (later in the layer) and reads
`var(--#{$button}--m-read--BackgroundColor, <control fill>)`. With ghost
present the token is the subtle value; without it, the fallback is the
control fill.

The same remap crosses layer boundaries — `--control` (button.variant) feeds
`--small`'s hooks (button.sizing) so control buttons keep tight padding at small
size. That inversion must stay rare, upward-only, and keyed to a named
pairing; several appearing means the layer split is wrong.

## One write covers hover

A higher layer's resting write outranks a lower layer's `:hover` at any
specificity, so most variants need no hover rule for slots they share with
`button.base`'s generic hover writes:

```scss
// button.sizing — one resting write; no hover/clicked restatements needed
&--no-padding {
  --_#{$button}--BackgroundColor: transparent;
}
```

Within a layer, clicked rules follow hover rules so `:active` wins the
0,2,0 tie; the shared-slot winner goes last (`--danger` after `--secondary`,
states after their host).

## HBS

```hbs
{{!-- native --}}
button--IsPrimary='pf-m-primary'

{{!-- felt: variants/elements use the component prefix --}}
button--IsPrimary=(concat (feltv) 'button--primary')
button--IsGhost=(concat (feltv) 'button--ghost')

{{!-- felt: state classes use the unset prefix --}}
button--IsClicked=(concat (feltv 'unset-prefix') 'm-clicked')
button--IsUnread=(concat (feltv 'unset-prefix') 'm-unread')
button--IsFavorited=(concat (feltv 'unset-prefix') 'm-favorited')

{{!-- felt: disabled span/anchor, where the attribute cannot exist --}}
{{#if button--IsDisabled}}
  {{#if (concat button--type button--IsSpan button--IsAnchor)}}
    felt-m-disabled
  {{/if}}
{{/if}}
```

## Verification snapshots from the Button conversion (2026-12-15)

Switching the ten state classes to `felt-m-*`: 36 selectors changed,
**0 specificity mismatches**, 0 unexpected additions or removals
(7035 rules before and after), layer placement preserved in the compiled
output, full-repo stylelint clean. The compiled check is the arbiter for
specificity — compile before and after, diff the selector multiset, and
require that every change is an intended rename with identical specificity.
The rendered check is the arbiter for everything else — because this pass
keeps token names and values, backstop must show zero diff against the
baseline captured before editing.
