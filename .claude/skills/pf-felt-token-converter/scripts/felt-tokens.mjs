#!/usr/bin/env node
/**
 * PatternFly felt token converter — extract, generate vocabularies, map,
 * validate, and collision-check component-level tokens.
 *
 * Naming convention — case-marked property plus role vocabularies:
 *
 *   --_<component>[_<element>][-<modifier>...][-<state>]-<Property>
 *
 * The PascalCase property marks its own boundary. `_` marks the element.
 * Modifier and state segments resolve against two small, disjoint
 * vocabularies plus fixed order — no per-token manifest.
 *
 * SCSS authors the component segment as the component's own interpolation
 * variable (one per component, system-wide): --_#{$button}_icon-Color,
 * compiling to --_button_icon-Color when the variable holds the bare
 * component name. `validate` accepts both forms; `map` emits both (`h` is
 * the SCSS codemod target, `compiled` the runtime preview).
 *
 * Modes:
 *   tokens    Extract this component's token names (declarations and var()
 *             references) from a SCSS file — both grammars: old
 *             (--#{$c}--m-*, --_#{$c}--*) and new (--_#{$c}-*). A
 *             mid-conversion file yields both; map defers new-grammar
 *             lines, validate rejects old-grammar ones.
 *   vocab     Generate a starter role vocabulary from a SCSS file.
 *             Old-grammar names contribute --m-* modifiers and elements;
 *             new-grammar names contribute their role-chain words as
 *             candidates. The output is a PROPOSAL — review candidates
 *             before using it.
 *   map       Read old token names (one per line) on stdin; emit a rename map
 *             as JSON. Flagged entries are PROPOSALS, not decisions — resolve
 *             every flag before applying. Deferred entries need a structural
 *             decision first.
 *   validate  Read new names (one per line) on stdin; parse each; exit 1 on error.
 *   collide   Read a map JSON (output of `map`) on stdin; report two old names
 *             mapping to the same new name.
 *
 * Usage:
 *   node felt-tokens.mjs tokens  src/patternfly/components/Button/button.scss
 *   node felt-tokens.mjs vocab   src/patternfly/components/Button/button.scss > button-vocab.json
 *   node felt-tokens.mjs map     --vocab button-vocab.json < tokens.txt > map.json
 *   node felt-tokens.mjs validate --vocab button-vocab.json < new-tokens.txt
 *   node felt-tokens.mjs collide --vocab button-vocab.json < map.json
 *
 * The component name defaults to the SCSS filename (button.scss -> button);
 * override with --component when the file or variable name differs. The SCSS
 * interpolation for the component (e.g. #{$button}) must match that name.
 */
import { readFileSync } from 'node:fs';

// Slot-taxonomy layer words have no role in this grammar.
// Never add them to a vocabulary.
const LAYER_WORDS = new Set(['state', 'variant', 'context', 'palette', 'rest', '_rest', '_state']);

// Standard interaction states. A component's state vocabulary starts here
// and grows by explicit decision (e.g. menu-toggle's `expanded`).
const DEFAULT_STATES = ['hover', 'clicked', 'disabled'];

const PASCAL = /^[A-Z][A-Za-z0-9]*$/;
const WORD = /^[a-z][a-z0-9]*$/;

function fail(name, message) {
  const e = new Error(message);
  e.token = name;
  return e;
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Parse a convention name into { component, element, modifiers, state, property }.
 * Accepts the compiled runtime form (--_button_icon-Color) and the SCSS
 * authoring form (--_#{$button}_icon-Color) — the component interpolation is
 * normalized to the vocabulary's component stem. Throws on every violation.
 */
export function parseToken(name, vocab) {
  if (!name.startsWith('--_')) throw fail(name, 'must start with "--_"');
  let body = name.slice(3);
  const comp = vocab.component;
  if (body.startsWith('#{')) {
    const close = body.indexOf('}');
    if (close === -1) throw fail(name, 'unterminated #{} interpolation');
    body = comp + body.slice(close + 1);
  }
  if (!body.startsWith(comp)) throw fail(name, `must start with component "${comp}" or its #{} interpolation`);
  let rest = body.slice(comp.length);

  let element = null;
  if (rest.startsWith('_')) {
    element = rest.slice(1).split('-')[0];
    rest = rest.slice(1 + element.length);
    if (!WORD.test(element)) {
      throw fail(name, `element "${element}" must be one lowercase word (no hyphens)`);
    }
  }

  const up = rest.search(/[A-Z]/);
  if (up === -1) throw fail(name, 'no PascalCase property segment');
  const property = rest.slice(up);
  if (!PASCAL.test(property)) throw fail(name, `property "${property}" must be one PascalCase word (no hyphens)`);

  const rolePath = rest.slice(0, up);
  const words = rolePath.split('-').filter(Boolean); // drop separator artifacts

  // Modifiers may be multiword (display-lg, in-progress, no-padding), so the
  // chain is segmented against the vocabularies rather than split per word.
  // Every segment must classify; longest entries are tried first.
  const dict = [
    ...vocab.states.map((w) => ({ w, role: 'state' })),
    ...vocab.modifiers.map((w) => ({ w, role: 'modifier' })),
    ...(vocab.subElements || []).map((w) => ({ w, role: 'modifier', subElement: true })),
  ].sort((a, b) => b.w.length - a.w.length);

  const segmentChain = (start) => {
    if (start === words.length) return [];
    for (const d of dict) {
      const len = d.w.split('-').length;
      if (words.slice(start, start + len).join('-') === d.w) {
        const rest = segmentChain(start + len);
        if (rest !== null) return [d, ...rest];
      }
    }
    return null;
  };
  const segments = segmentChain(0);
  if (segments === null) {
    throw fail(name, `"${words.join('-')}" does not segment against the modifier/state vocabularies`);
  }

  const modifiers = [];
  let state = null;
  for (const d of segments) {
    if (d.role === 'state') {
      if (state !== null) throw fail(name, `more than one state segment ("${d.w}")`);
      state = d.w;
    } else {
      if (state !== null) throw fail(name, `modifier "${d.w}" after state — fixed order is modifier(s), then state`);
      modifiers.push(d.w);
    }
  }

  return { name, component: comp, element, modifiers, state, property };
}

/**
 * Extract this component's token names (declarations and var() references)
 * from SCSS source, in either grammar: old (--#{$c}--m-*, --_#{$c}--*,
 * --#{$c}__element--*) and new (--_#{$c}-primary-…, --_#{$c}_icon-…).
 * Handles #{$component} interpolation. A mid-conversion file yields both
 * grammars; `map` defers new-grammar lines, `validate` rejects old-grammar
 * ones.
 */
export function extractTokens(scss, component) {
  const re = new RegExp(`--_?#\\{\\$${escapeRe(component)}\\}[A-Za-z0-9_-]+`, 'g');
  return [...new Set(scss.match(re) || [])].sort();
}

/**
 * Generate a starter role vocabulary from SCSS source.
 * Modifiers come from --m-* segments, elements from __segments; every other
 * bare path word lands in `candidates` with a count — classifying those words
 * IS the vocabulary decision.
 */
export function generateVocab(scss, component, sourceName) {
  const tokens = extractTokens(scss, component);
  const prefix = `pf-v6-c-${component}`;
  const modifiers = new Set();
  const elements = new Set();
  const hyphenatedElements = new Map();
  const foreignElements = new Set();
  const bare = new Map();
  let newGrammarCount = 0;

  for (const t of tokens) {
    const norm = t.replace(/#\{[^}]*\}/g, `pf-v6-c-${component}`);
    const isPrivate = norm.startsWith('--_');
    const body = norm.slice(isPrivate ? 3 : 2);
    if (!body.startsWith(prefix)) continue;
    const rest = body.slice(prefix.length);
    if (rest === '') continue;

    let segs;
    let firstIsElement = false;
    if (rest.startsWith('--')) segs = rest.slice(2).split('--');
    else if (rest.startsWith('__')) {
      segs = rest.slice(2).split('--');
      firstIsElement = true;
    } else if (isPrivate && /^[-_]/.test(rest)) {
      // New grammar: --_#{$c}[-modifier...][-state]-Property or
      // --_#{$c}_element-[-modifier...][-state]-Property. Role-chain words
      // land in candidates, split on every hyphen — multiword modifiers
      // (no-padding, in-progress) cannot be recovered from the split;
      // joining them is the review decision.
      let r = rest;
      if (r.startsWith('_')) {
        const el = r.slice(1).split('-')[0];
        if (el.startsWith('c-')) foreignElements.add(el);
        else if (el.includes('-')) hyphenatedElements.set(el, (hyphenatedElements.get(el) || 0) + 1);
        else elements.add(el);
        r = r.slice(1 + el.length);
      }
      const up = r.search(/[A-Z]/);
      if (up > 0) {
        for (const w of r.slice(0, up).split('-').filter(Boolean)) bare.set(w, (bare.get(w) || 0) + 1);
      }
      newGrammarCount++;
      continue;
    } else continue;

    // Trailing segments that belong to the property (PascalCase final,
    // PascalCase + lowercase suffix, or a lone lowercase final segment).
    const last = segs[segs.length - 1];
    const secondLast = segs.length > 1 ? segs[segs.length - 2] : null;
    let tail = 1;
    if (secondLast && /^[A-Z]/.test(secondLast) && last && !/^[A-Z]/.test(last)) tail = 2;
    const roleSegs = segs.slice(0, segs.length - tail);

    roleSegs.forEach((seg, i) => {
      if (seg === '') return;
      if (/^[A-Z]/.test(seg)) return; // unexpected mid-path PascalCase; map will flag
      const parts = seg.split('__');
      parts.forEach((p, j) => {
        if (p === '') return;
        if (j > 0 || (firstIsElement && i === 0)) {
          if (p.startsWith('c-')) foreignElements.add(p);
          else if (p.includes('-')) hyphenatedElements.set(p, (hyphenatedElements.get(p) || 0) + 1);
          else elements.add(p);
          return;
        }
        if (p.startsWith('m-')) {
          modifiers.add(p.slice(2));
          return;
        }
        bare.set(p, (bare.get(p) || 0) + 1);
      });
    });
  }

  // States: standard interaction tiers. Found bare, or as --m-* modifiers,
  // they classify as states by default — token names are identical either
  // way, so the decision is reversible list membership only.
  const states = [];
  const decisions = {
    guidance:
      'candidates are bare path words in neither vocabulary. Move each into states ' +
      '(interaction tiers), subElements (classified as modifiers for parsing), or modifiers ' +
      '(e.g. rendering contexts), or leave it to surface as a map flag. Keep modifiers and ' +
      'states disjoint.',
  };
  for (const s of DEFAULT_STATES) {
    if (bare.has(s) || modifiers.has(s)) {
      states.push(s);
      bare.delete(s);
      if (modifiers.has(s)) {
        modifiers.delete(s);
        decisions[s] =
          `appears both bare and as --m-${s} — classified as a state (standard interaction tier); ` +
          'token names are identical either way, only vocabulary membership changes';
      }
    }
  }

  if (newGrammarCount > 0) {
    decisions['new-grammar'] =
      `${newGrammarCount} new-grammar names contributed role words to candidates. ` +
      'Words are split on every hyphen: join multiword modifiers during review ' +
      '(no+padding → no-padding, in+progress → in-progress) — the parser segments ' +
      'longest-first once they are joined.';
  }

  // Bare words already classified as modifiers are sub-element readings reusing
  // a modifier word (e.g. __icon--favorite--*). They parse as element +
  // modifier; the collision check is the safety net.
  const shared = [...bare.keys()].filter((w) => modifiers.has(w));
  if (shared.length) {
    decisions['shared-words'] =
      `${shared.join(', ')} appear both as --m-* modifiers and as bare path words (sub-element ` +
      'readings such as __icon--favorite--*). They parse as element + modifier; watch the map ' +
      'collision check.';
    for (const w of shared) bare.delete(w);
  }

  // Element names that also appear as role-chain words (Button's hamburger is
  // the live example: _hamburger-* paths and _icon-hamburger-* modifiers).
  // Different namespaces — informational, no disjointness rule.
  const sharedEls = [...bare.keys()].filter((w) => elements.has(w));
  if (sharedEls.length) {
    decisions['shared-elements'] =
      `${sharedEls.join(', ')} appear both as element names and as role-chain words — ` +
      'different namespaces, no disjointness rule, but note the double reading for humans.';
  }

  const vocab = {
    component,
    source: `generated by felt-tokens.mjs vocab from ${sourceName} — review before use`,
    modifiers: [...modifiers].sort(),
    states: states.sort(),
    subElements: [],
    elements: [...elements].sort(),
  };
  if (hyphenatedElements.size) vocab.hyphenatedElements = Object.fromEntries([...hyphenatedElements].sort());
  if (foreignElements.size) vocab.foreignElements = [...foreignElements].sort();
  if (bare.size) vocab.candidates = Object.fromEntries([...bare].sort((a, b) => b[1] - a[1]));
  if (tokens.length === 0) {
    vocab.warning = `no tokens found for component "${component}" — check that the SCSS uses #{$${component}}`;
  }
  vocab.decisions = decisions;
  return vocab;
}

/**
 * Convert an old-grammar name (public --pf-v6-c-* or private --_pf-v6-c-*,
 * SCSS interpolation accepted) to a proposed new name.
 * Returns { old, h, flags, valid, error } or { old, deferred: true, flags }.
 */
export function convertOld(oldName, vocab) {
  const flags = [];
  const deferred = [];
  const name = oldName.replace(/#\{[^}]*\}/g, `pf-v6-c-${vocab.component}`);
  const isPrivate = name.startsWith('--_');
  const body = name.slice(isPrivate ? 3 : 2); // '--_' is 3 chars, '--' is 2
  const prefix = `pf-v6-c-${vocab.component}`;

  if (!body.startsWith(prefix)) {
    return { old: oldName, deferred: true, flags: ['foreign-or-unrecognized-prefix'] };
  }
  const rest = body.slice(prefix.length);
  if (rest === '') {
    return { old: oldName, deferred: true, flags: ['no segments after component'] };
  }

  let segs;
  if (rest.startsWith('--')) segs = rest.slice(2).split('--');
  else if (rest.startsWith('__')) segs = rest.split('--');
  else if (/^[-_]/.test(rest)) {
    return { old: oldName, deferred: true, flags: ['new-grammar name — map reads old names; pipe it to validate instead'] };
  } else return { old: oldName, deferred: true, flags: [`unrecognized separator "${rest.slice(0, 2)}"`] };

  // Property detection, anchored at the end:
  //   ...--Property                 -> property
  //   ...--Property--suffix        -> folded PascalCase property (flagged)
  //   ...--lowercase               -> folded property (flagged; no PascalCase segment exists)
  let property = null;
  const last = segs[segs.length - 1];
  const secondLast = segs.length > 1 ? segs[segs.length - 2] : null;
  if (/^[A-Z]/.test(last)) {
    property = last;
    segs = segs.slice(0, -1);
  } else if (secondLast && /^[A-Z]/.test(secondLast)) {
    property = secondLast + cap(last);
    flags.push(`property-suffix-fold:${last} (one PascalCase word; review the reading)`);
    segs = segs.slice(0, -2);
  } else {
    property = cap(last);
    flags.push(`lowercase-property:${last} (recast as PascalCase conceptual property)`);
    segs = segs.slice(0, -1);
  }

  const modifiers = [];
  const states = [];
  const elements = [];

  const pushElement = (el) => {
    if (el.startsWith('c-')) {
      deferred.push(`foreign-element:${el} (another component's namespace — decide, do not rename)`);
      return;
    }
    if (elements.includes(el)) return;
    if (elements.length > 0) {
      deferred.push(`multiple-elements:${elements.join('+')}+${el}`);
      return;
    }
    elements.push(el);
  };

  for (const seg of segs) {
    const parts = seg.split('__');
    parts.forEach((p, j) => {
      if (p === '') return;
      if (j > 0) {
        pushElement(p); // everything after __ inside a segment is an element
        return;
      }
      if (p.startsWith('m-')) {
        modifiers.push(p.slice(2));
        return;
      }
      if (/^[A-Z]/.test(p)) {
        flags.push(`mid-path-pascal:${p} (unexpected uppercase segment)`);
        return;
      }
      if (LAYER_WORDS.has(p)) {
        deferred.push(`slot-layer-word:${p} (no role in this grammar — restructure or defer, never vocabulary-add)`);
        return;
      }
      if (vocab.states.includes(p)) {
        states.push(p);
        return;
      }
      if (vocab.modifiers.includes(p) || (vocab.subElements || []).includes(p)) {
        modifiers.push(p);
        return;
      }
      flags.push(`unclassified:${p} (decide: element, vocabulary entry, or fold into the property)`);
      modifiers.push(p); // keep the information; validation fails until resolved
    });
  }

  if (deferred.length > 0) {
    return { old: oldName, deferred: true, flags: [...flags, ...deferred] };
  }
  if (states.length > 1) {
    return { old: oldName, deferred: true, flags: [...flags, `multiple-states:${states.join('+')}`] };
  }

  const tail =
    (elements[0] ? `_${elements[0]}` : '') +
    modifiers.map((m) => `-${m}`).join('') +
    (states[0] ? `-${states[0]}` : '') +
    `-${property}`;

  // SCSS form keeps the component's own interpolation variable (one per
  // component, system-wide); compiled form is the runtime preview. The two
  // agree when the variable resolves to the bare component name.
  const interp = oldName.match(/#\{\$([a-z0-9-]+)\}/)?.[1] ?? vocab.component;
  const h = `--_#{$${interp}}${tail}`;
  const compiled = `--_${vocab.component}${tail}`;

  let valid = true;
  let error = null;
  try {
    parseToken(h, vocab);
  } catch (e) {
    valid = false;
    error = e.message;
  }
  return { old: oldName, h, compiled, flags, valid, error };
}

/** Detect two old names mapping to the same new name. */
export function findCollisions(entries) {
  const byH = new Map();
  for (const e of entries) {
    if (!e.h) continue;
    if (!byH.has(e.h)) byH.set(e.h, []);
    byH.get(e.h).push(e.old);
  }
  return [...byH.entries()].filter(([, olds]) => olds.length > 1).map(([h, olds]) => ({ h, olds }));
}

// ---------------------------------------------------------------- CLI

function readStdin() {
  // Async reader: readFileSync(process.stdin.fd) throws EAGAIN on macOS
  // when stdin is a pipe still being written (e.g. `tokens | validate`).
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

function loadVocab(path) {
  const vocab = JSON.parse(readFileSync(path, 'utf8'));
  if (!vocab.component || !Array.isArray(vocab.modifiers) || !Array.isArray(vocab.states)) {
    console.error(`vocab ${path} needs component, modifiers[], states[]`);
    process.exit(2);
  }
  const overlap = vocab.states.filter((s) => vocab.modifiers.includes(s));
  if (overlap.length) {
    console.error(`vocab error: ${overlap.join(', ')} in BOTH vocabularies — they must stay disjoint`);
    process.exit(2);
  }
  return vocab;
}

const [, , mode, ...args] = process.argv;
if (!['tokens', 'vocab', 'map', 'validate', 'collide'].includes(mode)) {
  console.error(
    'usage: felt-tokens.mjs <tokens|vocab> [file.scss] [--component name]\n' +
      '       felt-tokens.mjs <map|validate|collide> --vocab <vocab.json> < input'
  );
  process.exit(2);
}

const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 ? args[i + 1] : null;
};

if (mode === 'tokens' || mode === 'vocab') {
  const KNOWN_FLAGS = ['component', 'vocab'];
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i]?.startsWith('--')) {
      const name = args[i].slice(2).split('=')[0];
      if (KNOWN_FLAGS.includes(name) && !args[i].includes('=')) i++; // skip its value
      continue;
    }
    positional.push(args[i]);
  }
  const file = positional[0];
  const component = flag('component') ?? (file ? file.replace(/\.scss$/, '').split('/').pop() : null);
  if (!component) {
    console.error('reading SCSS from stdin requires --component <name>');
    process.exit(2);
  }
  const scss = file ? readFileSync(file, 'utf8') : await readStdin();
  if (mode === 'tokens') {
    for (const t of extractTokens(scss, component)) console.log(t);
  } else {
    console.log(JSON.stringify(generateVocab(scss, component, file ?? 'stdin'), null, 2));
  }
  process.exit(0);
}

const vocabPath = flag('vocab');
if (!vocabPath) {
  console.error(`${mode} mode requires --vocab <vocab.json>`);
  process.exit(2);
}
const vocab = loadVocab(vocabPath);
const raw = await readStdin();
const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);

if (mode === 'validate') {
  let bad = 0;
  for (const line of lines) {
    try {
      parseToken(line, vocab);
    } catch (e) {
      bad++;
      console.error(`INVALID  ${line}\n         ${e.message}`);
    }
  }
  console.error(`${lines.length - bad}/${lines.length} valid`);
  process.exit(bad ? 1 : 0);
}

if (mode === 'map') {
  const entries = lines.map((l) => convertOld(l, vocab));
  const collisions = findCollisions(entries);
  const clean = entries.filter((e) => !e.deferred && e.valid && e.flags.length === 0).length;
  const flagged = entries.filter((e) => !e.deferred && (e.flags.length > 0 || !e.valid)).length;
  const deferred = entries.filter((e) => e.deferred).length;
  console.log(JSON.stringify(entries, null, 2));
  console.error(
    `${entries.length} tokens: ${clean} clean, ${flagged} flagged (resolve before applying), ` +
      `${deferred} deferred (structural decision), ${collisions.length} collisions`
  );
  for (const c of collisions) console.error(`COLLISION  ${c.h}\n           ${c.olds.join('\n           ')}`);
  process.exit(collisions.length ? 1 : 0);
}

if (mode === 'collide') {
  const entries = JSON.parse(raw);
  const collisions = findCollisions(entries);
  for (const c of collisions) console.error(`COLLISION  ${c.h}\n           ${c.olds.join('\n           ')}`);
  console.error(`${collisions.length} collisions`);
  process.exit(collisions.length ? 1 : 0);
}
