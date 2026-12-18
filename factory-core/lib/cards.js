// Part 2: cards.
//
// One card per section: factory/cards/<section id>.json. Top-level sections
// must have a card. A sub-section added later ("ui.forms") may have its own
// card, factory/cards/ui.forms.json; any field it leaves out is inherited from
// the parent's card.

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { configPath, listFiles, readJson } from './repo.js';
import { loadSections } from './sections.js';
import { matchesAny } from './glob.js';

const REQUIRED = {
  section: 'string',
  owner_agent: 'string',
  purpose: 'string',
  skills: 'string[]',
  verify: 'string[]',
};
const OPTIONAL = {
  contracts: 'object[]',
  consumes: 'string[]',
  co_change: 'object[]',
  invariants: 'string[]',
  risk: 'object[]',
  layer: 'string',
};
// The plan's layers, in build order (docs/plans/factory-plan-plan.md).
export const LAYERS = ['contract', 'data', 'backend', 'api', 'regenerate', 'consumers', 'tests'];

function typeOf(v) {
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === 'string')) return 'string[]';
    if (v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) return 'object[]';
    return 'mixed[]';
  }
  return typeof v;
}

function fits(v, want) {
  const t = typeOf(v);
  if (Array.isArray(v) && v.length === 0) return want.endsWith('[]');
  return t === want;
}

export function readCard(root, id) {
  return readJson(configPath(root, 'cards', `${id}.json`));
}

// The card that applies to a section, with inheritance for sub-sections.
export function resolveCard(root, tree, id) {
  const chain = [];
  for (let n = tree.nodes.get(id); n; n = n.parent ? tree.nodes.get(n.parent) : null) chain.unshift(n.id);
  let card = {};
  for (const sid of chain) {
    const own = readCard(root, sid);
    if (own) card = { ...card, ...own, section: sid };
  }
  return Object.keys(card).length ? card : undefined;
}

// Validates one card's own fields (no cross-checks).
export function validateCard(card, id, riskTags) {
  const errors = [];
  if (!card || typeof card !== 'object' || Array.isArray(card)) return [`card "${id}" must be a JSON object`];
  for (const [k, want] of Object.entries(REQUIRED)) {
    if (card[k] === undefined) errors.push(`card "${id}" is missing "${k}"`);
    else if (!fits(card[k], want)) errors.push(`card "${id}": "${k}" must be ${describe(want)}`);
  }
  for (const [k, want] of Object.entries(OPTIONAL)) {
    if (card[k] !== undefined && !fits(card[k], want)) errors.push(`card "${id}": "${k}" must be ${describe(want)}`);
  }
  for (const k of Object.keys(card)) {
    if (!(k in REQUIRED) && !(k in OPTIONAL)) errors.push(`card "${id}" has an unknown field "${k}"`);
  }
  if (typeof card.section === 'string' && card.section !== id) {
    errors.push(`card file "${id}.json" says "section": "${card.section}"; they must match`);
  }
  for (const k of ['owner_agent', 'purpose', 'section']) {
    if (typeof card[k] === 'string' && !card[k].trim()) errors.push(`card "${id}": "${k}" is blank`);
  }
  for (const k of ['verify', 'skills', 'invariants', 'consumes']) {
    if (Array.isArray(card[k]) && card[k].some((x) => typeof x === 'string' && !x.trim())) {
      errors.push(`card "${id}": "${k}" has a blank entry`);
    }
  }
  if (typeof card.layer === 'string' && !LAYERS.includes(card.layer)) errors.push(`card "${id}": "layer" must be one of ${LAYERS.join(', ')}`);
  if (Array.isArray(card.verify) && card.verify.length === 0) {
    errors.push(`card "${id}": "verify" needs at least one command that proves the section works`);
  }
  for (const [i, c] of (card.contracts || []).entries()) {
    if (typeof c.id !== 'string') errors.push(`card "${id}": contracts[${i}] needs an "id"`);
    if (!Array.isArray(c.files) || !c.files.length) errors.push(`card "${id}": contracts[${i}] needs "files"`);
  }
  for (const [i, c] of (card.co_change || []).entries()) {
    if (!Array.isArray(c.when) || !c.when.length) errors.push(`card "${id}": co_change[${i}] needs "when": path patterns`);
    if (!Array.isArray(c.also_update) || !c.also_update.length) {
      errors.push(`card "${id}": co_change[${i}] needs "also_update": path patterns`);
    }
  }
  for (const [i, r] of (card.risk || []).entries()) {
    if (!Array.isArray(r.paths) || !r.paths.length) errors.push(`card "${id}": risk[${i}] needs "paths"`);
    if (!Array.isArray(r.tags) || !r.tags.length) errors.push(`card "${id}": risk[${i}] needs "tags"`);
    for (const t of r.tags || []) {
      if (!riskTags.includes(t)) {
        errors.push(`card "${id}": risk tag "${t}" is not in sections.json "risk_tags" (${riskTags.join(', ')})`);
      }
    }
  }
  return errors;
}

function describe(want) {
  return { string: 'text', 'string[]': 'a list of text', 'object[]': 'a list of objects' }[want] || want;
}

// The full Part 2 check.
export function checkCards(root) {
  const tree = loadSections(root);
  const files = listFiles(root, tree.ignore);
  const errors = [];
  const warnings = [];
  const dir = configPath(root, 'cards');
  const present = existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
    : [];

  for (const id of present) {
    if (!tree.nodes.has(id)) errors.push(`card "${id}.json" is for a section that does not exist`);
  }

  for (const n of tree.nodes.values()) {
    const own = readCard(root, n.id);
    if (!own) {
      if (!n.parent) errors.push(`section "${n.id}" has no card (factory/cards/${n.id}.json)`);
      continue;
    }
    if (own === null || typeof own !== 'object' || Array.isArray(own)) {
      errors.push(`card "${n.id}" must be a JSON object`);
      continue;
    }
    if (own.section === undefined) {
      errors.push(`card "${n.id}" is missing "section" (it must say "section": "${n.id}")`);
    } else if (typeof own.section === 'string' && own.section !== n.id) {
      errors.push(`card file "${n.id}.json" says "section": "${own.section}"; they must match`);
    }
    // A sub-section's own card only needs to be valid once merged with its parent's.
    const card = resolveCard(root, tree, n.id);
    errors.push(...validateCard(card, n.id, tree.riskTags));

    for (const c of card.consumes || []) {
      if (!tree.nodes.has(c)) errors.push(`card "${n.id}": consumes "${c}", which is not a section`);
    }
    const dead = (label, patterns) => {
      for (const p of patterns || []) {
        if (p.startsWith('!')) continue;
        if (!files.some((f) => matchesAny(f, [p]))) warnings.push(`card "${n.id}": ${label} pattern "${p}" matches no file`);
      }
    };
    for (const c of card.contracts || []) dead(`contract "${c.id}"`, c.files);
    for (const c of card.co_change || []) {
      dead('co_change "when"', c.when);
      dead('co_change "also_update"', c.also_update);
    }
    for (const r of card.risk || []) dead('risk', r.paths);

    if (!existsSync(join(root, '.claude', 'agents', `${card.owner_agent}.md`))) {
      warnings.push(`card "${n.id}": owner agent "${card.owner_agent}" has no .claude/agents/${card.owner_agent}.md yet`);
    }
    for (const s of card.skills || []) {
      if (!existsSync(join(root, '.claude', 'skills', s, 'SKILL.md'))) {
        warnings.push(`card "${n.id}": skill "${s}" has no .claude/skills/${s}/SKILL.md yet`);
      }
    }
  }
  return { errors, warnings };
}

// Risk tags that apply to a file. Unlike other fields, risk rules are never
// replaced by a sub-section's card: every card on the chain counts, so adding
// a level can never silently drop a risk tag.
export function riskTagsFor(root, tree, sectionId, file) {
  return [...new Set(riskRulesFor(root, tree, sectionId, file).flatMap((r) => r.tags))].sort();
}

/** The risk rules of every card on the section's chain that match `file`. */
export function riskRulesFor(root, tree, sectionId, file) {
  const rules = [];
  for (let n = sectionId ? tree.nodes.get(sectionId) : null; n; n = n.parent ? tree.nodes.get(n.parent) : null) {
    rules.push(...(readCard(root, n.id)?.risk || []).filter((r) => matchesAny(file, r.paths)));
  }
  return rules;
}
