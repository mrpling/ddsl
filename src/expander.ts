/**
 * DDSL Expander
 *
 * Takes a parsed DDSL AST and expands it into the complete finite set
 * of domain names. Implements the semantics from Section 10 of the
 * specification.
 */

import type {
  DocumentNode,
  DomainNode,
  LabelNode,
  ElementNode,
  PrimaryNode,
  VariableDefNode,
} from './types';

export class ExpansionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExpansionError';
  }
}

/** Default maximum expansion size (can be overridden). */
const DEFAULT_MAX_EXPANSION = 1_000_000;

export interface ExpandOptions {
  /**
   * Maximum number of domain names to produce. If the expression would
   * expand beyond this limit, an ExpansionError is thrown.
   * Set to 0 or Infinity to disable.
   * Default: 1,000,000
   */
  maxExpansion?: number;
  /**
   * Seed for deterministic sampling. When provided, results are sampled
   * from across the expansion space rather than taken from the prefix.
   * The same seed always produces the same sample.
   */
  seed?: number;
  /**
   * Number of results to skip before collecting `limit` items.
   * Use with a fixed `seed` to paginate through a deterministic sample,
   * or without a seed to paginate through the prefix ordering.
   */
  offset?: number;
  /**
   * Also report which value each part of the pattern contributed to each
   * domain. Only `preview` and `previewDocument` read this; `expand` and
   * `expandDocument` return `string[]`, so they have `*WithParts` variants.
   */
  parts?: boolean;
}

/** One part of a pattern and the value it took for a given domain. */
export interface DomainPart {
  /** `$1` for a positional part, `@name` for a variable (`@name~2` on reuse). */
  label: string;
  /** The full string this element produced; `''` for an absent optional. */
  value: string;
}

/** The parts behind one previewed domain, parallel to PreviewResult.domains. */
export interface PartsRow {
  /** Index of the expression (document line) that produced the domain. */
  expression: number;
  parts: DomainPart[];
}

/** A domain together with the parts that built it. */
export interface DomainWithParts {
  domain: string;
  expression: number;
  parts: DomainPart[];
}

export interface PreviewResult {
  /** The (possibly truncated) list of domain names */
  domains: string[];
  /** The total number of domains the expression would expand to */
  total: number;
  /** Whether the results were truncated due to the limit */
  truncated: boolean;
  /** The seed used for deterministic sampling, if any */
  seed?: number;
  /** The offset used, if any */
  offset?: number;
  /** Parts per domain, parallel to `domains`; only set when `parts: true` */
  parts?: PartsRow[];
}

// Variable storage for expansion
let variableMap: Map<string, ElementNode[]> = new Map();

/**
 * Set variables for expansion (called before expanding expressions).
 */
export function setVariables(variables: VariableDefNode[]): void {
  variableMap = new Map();
  for (const v of variables) {
    variableMap.set(v.name, v.elements);
  }
  resetSizeCaches();
}

/**
 * Clear variables after expansion.
 */
export function clearVariables(): void {
  variableMap = new Map();
  resetSizeCaches();
}

// Sizes are pure functions of the AST, except for varref lookups, which depend
// on variableMap - so the caches are dropped whenever that changes.
let seqSizeCache = new WeakMap<ElementNode[], number>();
let elementSizeCache = new WeakMap<ElementNode, number>();
let primarySizeCache = new WeakMap<PrimaryNode, number>();

function resetSizeCaches(): void {
  seqSizeCache = new WeakMap();
  elementSizeCache = new WeakMap();
  primarySizeCache = new WeakMap();
}

/**
 * Calculate the total expansion size without actually expanding.
 */
export function expansionSize(ast: DomainNode): number {
  let total = 1;

  for (const label of ast.labels) {
    const labelSize = labelExpansionSize(label);
    total *= labelSize;

    if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) {
      return Infinity;
    }
  }

  return total;
}

/**
 * Calculate expansion size for a document (sum of all expressions).
 */
export function documentExpansionSize(doc: DocumentNode): number {
  setVariables(doc.variables);
  try {
    return calcDocumentSize(doc);
  } finally {
    clearVariables();
  }
}

/**
 * Internal helper to calculate document size (assumes variables are already set).
 */
function calcDocumentSize(doc: DocumentNode): number {
  let total = 0;

  for (const expr of doc.expressions) {
    const size = expansionSize(expr);
    total += size;

    if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) {
      return Infinity;
    }
  }

  return total;
}

function labelExpansionSize(label: LabelNode): number {
  return sequenceExpansionSize(label.elements);
}

function sequenceExpansionSize(elements: ElementNode[]): number {
  const cached = seqSizeCache.get(elements);
  if (cached !== undefined) return cached;

  let size = 1;

  for (const element of elements) {
    size *= elementExpansionSize(element);

    if (!Number.isFinite(size) || size > Number.MAX_SAFE_INTEGER) {
      seqSizeCache.set(elements, Infinity);
      return Infinity;
    }
  }

  seqSizeCache.set(elements, size);
  return size;
}

function elementExpansionSize(element: ElementNode): number {
  const cached = elementSizeCache.get(element);
  if (cached !== undefined) return cached;

  const primarySize = primaryExpansionSize(element.primary);
  const size = element.optional ? primarySize + 1 : primarySize;

  elementSizeCache.set(element, size);
  return size;
}

function primaryExpansionSize(primary: PrimaryNode): number {
  const cached = primarySizeCache.get(primary);
  if (cached !== undefined) return cached;

  const size = computePrimaryExpansionSize(primary);
  primarySizeCache.set(primary, size);
  return size;
}

function computePrimaryExpansionSize(primary: PrimaryNode): number {
  switch (primary.type) {
    case 'literal':
      return 1;

    case 'alternation': {
      let total = 0;
      for (const option of primary.options) {
        total += sequenceExpansionSize(option);
        if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) {
          return Infinity;
        }
      }
      return total;
    }

    case 'charclass': {
      let total = 0;
      for (let r = primary.repetitionMin; r <= primary.repetitionMax; r++) {
        total += Math.pow(primary.chars.length, r);
        if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) {
          return Infinity;
        }
      }
      return total;
    }

    case 'group': {
      const innerSize = sequenceExpansionSize(primary.elements);
      let total = 0;
      for (let r = primary.repetitionMin; r <= primary.repetitionMax; r++) {
        total += Math.pow(innerSize, r);
        if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) {
          return Infinity;
        }
      }
      return total;
    }

    case 'varref': {
      const varElements = variableMap.get(primary.name);
      if (!varElements) {
        return 0;
      }
      return sequenceExpansionSize(varElements);
    }
  }
}

/**
 * Expand a parsed DDSL AST into the full set of domain names.
 */
export function expand(ast: DomainNode, options?: ExpandOptions): string[] {
  const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;

  if (maxExpansion > 0 && maxExpansion !== Infinity) {
    const size = expansionSize(ast);
    if (size > maxExpansion) {
      throw new ExpansionError(
        `Expression would expand to ${size.toLocaleString()} domains, ` +
        `which exceeds the limit of ${maxExpansion.toLocaleString()}`,
      );
    }
  }

  const labelSets = ast.labels.map(expandLabel);
  return [...new Set(cartesianProduct(labelSets).map(parts => parts.join('.')))];
}

/**
 * Expand a DDSL document into the full set of domain names.
 */
export function expandDocument(doc: DocumentNode, options?: ExpandOptions): string[] {
  const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;

  setVariables(doc.variables);

  try {
    if (maxExpansion > 0 && maxExpansion !== Infinity) {
      const size = calcDocumentSize(doc);
      if (size > maxExpansion) {
        throw new ExpansionError(
          `Document would expand to ${size.toLocaleString()} domains, ` +
          `which exceeds the limit of ${maxExpansion.toLocaleString()}`,
        );
      }
    }

    const allDomains: Set<string> = new Set();

    for (const expr of doc.expressions) {
      const domains = expand(expr, { maxExpansion: Infinity });
      for (const d of domains) {
        allDomains.add(d);
      }
    }

    return [...allDomains];
  } finally {
    clearVariables();
  }
}

/**
 * Preview an expansion with a capped result set.
 *
 * Without `seed` or `offset`: returns the first `limit` domains in expansion order.
 * With `offset` (no seed): returns the next `limit` domains starting at that position -
 *   use the same `limit` and incrementing `offset` to paginate.
 * With `seed`: samples `limit` domains deterministically from across the full space.
 * With `seed` + `offset`: paginates through a seeded sample (same seed, skip `offset` unique results).
 *
 * Throws ExpansionError if total expansion size exceeds maxExpansion.
 */
export function preview(ast: DomainNode, limit: number, options?: ExpandOptions): PreviewResult {
  const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;
  const seed = options?.seed;
  const offset = options?.offset ?? 0;
  const wantParts = options?.parts === true;
  const total = expansionSize(ast);

  if (maxExpansion > 0 && maxExpansion !== Infinity && total > maxExpansion) {
    throw new ExpansionError(
      `Expression would expand to ${total.toLocaleString()} domains, ` +
      `which exceeds the limit of ${maxExpansion.toLocaleString()}`,
    );
  }

  const atIndex = (idx: number) => domainAtIndex(ast, idx);
  const plan = wantParts ? buildPartPlan(ast) : [];
  const rowAt = (idx: number): PartsRow => ({
    expression: 0,
    parts: toParts(plan, domainValuesAtIndex(ast, idx)),
  });

  if (seed !== undefined && total > limit && Number.isFinite(total)) {
    const picked = sampleFromSpace(total, limit, seed, atIndex, offset);
    const result: PreviewResult = {
      domains: picked.map(p => p.domain),
      total,
      truncated: true,
      seed,
    };
    if (offset > 0) result.offset = offset;
    if (wantParts) result.parts = picked.map(p => rowAt(p.index));
    return result;
  }

  if (offset > 0) {
    const seen = new Set<string>();
    const rows: PartsRow[] = [];
    for (let i = offset; i < offset + limit && i < total; i++) {
      const domain = atIndex(i);
      if (seen.has(domain)) continue;
      seen.add(domain);
      if (wantParts) rows.push(rowAt(i));
    }
    const result: PreviewResult = {
      domains: [...seen],
      total,
      truncated: offset + limit < total,
      offset,
    };
    if (wantParts) result.parts = rows;
    return result;
  }

  const seen = new Set<string>();

  if (wantParts) {
    const rows: PartsRow[] = [];
    for (const { domain, values } of enumerateWithValues(ast)) {
      if (seen.has(domain)) continue;
      seen.add(domain);
      rows.push({ expression: 0, parts: toParts(plan, values) });
      if (seen.size > limit) break;
    }
    return {
      domains: [...seen].slice(0, limit),
      total,
      truncated: seen.size > limit,
      parts: rows.slice(0, limit),
    };
  }

  const labelSets = ast.labels.map(expandLabel);
  for (const combo of cartesianProductGen(labelSets)) {
    seen.add(combo.join('.'));
    if (seen.size > limit) break;
  }
  const truncated = seen.size > limit;
  const domains = [...seen].slice(0, limit);

  return { domains, total, truncated };
}

/**
 * Preview a document expansion with a capped result set.
 *
 * Without `seed` or `offset`: returns the first `limit` domains in expansion order.
 * With `offset` (no seed): paginates through the combined document index space.
 * With `seed`: samples `limit` domains deterministically across all expressions,
 *   proportionally weighted by each expression's expansion size.
 * With `seed` + `offset`: paginates through a seeded sample.
 *
 * Throws ExpansionError if total expansion size exceeds maxExpansion.
 */
export function previewDocument(doc: DocumentNode, limit: number, options?: ExpandOptions): PreviewResult {
  const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;
  const seed = options?.seed;
  const offset = options?.offset ?? 0;
  const wantParts = options?.parts === true;

  setVariables(doc.variables);

  try {
    const total = calcDocumentSize(doc);

    if (maxExpansion > 0 && maxExpansion !== Infinity && total > maxExpansion) {
      throw new ExpansionError(
        `Document would expand to ${total.toLocaleString()} domains, ` +
        `which exceeds the limit of ${maxExpansion.toLocaleString()}`,
      );
    }

    const useSeeded = seed !== undefined && total > limit && Number.isFinite(total);
    const useOffset = offset > 0 && Number.isFinite(total);

    if (useSeeded || useOffset) {
      const exprSizes = doc.expressions.map(expansionSize);
      // Map a document-wide index onto the expression that owns it.
      const locate = (idx: number): { expression: number; local: number } => {
        let remaining = idx;
        for (let i = 0; i < doc.expressions.length; i++) {
          if (remaining < exprSizes[i]) return { expression: i, local: remaining };
          remaining -= exprSizes[i];
        }
        return { expression: -1, local: 0 };
      };
      const atIndex = (idx: number): string => {
        const { expression, local } = locate(idx);
        return expression === -1 ? '' : domainAtIndex(doc.expressions[expression], local);
      };
      const plans = wantParts ? doc.expressions.map(buildPartPlan) : [];
      const rowAt = (idx: number): PartsRow => {
        const { expression, local } = locate(idx);
        if (expression === -1) return { expression: -1, parts: [] };
        return {
          expression,
          parts: toParts(plans[expression], domainValuesAtIndex(doc.expressions[expression], local)),
        };
      };

      if (useSeeded) {
        const picked = sampleFromSpace(total, limit, seed!, atIndex, offset);
        const result: PreviewResult = {
          domains: picked.map(p => p.domain),
          total,
          truncated: true,
          seed,
        };
        if (offset > 0) result.offset = offset;
        if (wantParts) result.parts = picked.map(p => rowAt(p.index));
        return result;
      }

      // Unseeded offset pagination
      const seen = new Set<string>();
      const rows: PartsRow[] = [];
      for (let i = offset; i < offset + limit && i < total; i++) {
        const domain = atIndex(i);
        if (seen.has(domain)) continue;
        seen.add(domain);
        if (wantParts) rows.push(rowAt(i));
      }
      const result: PreviewResult = {
        domains: [...seen],
        total,
        truncated: offset + limit < total,
        offset,
      };
      if (wantParts) result.parts = rows;
      return result;
    }

    const allDomains = new Set<string>();
    const rows: PartsRow[] = [];

    for (let i = 0; i < doc.expressions.length; i++) {
      const result = preview(doc.expressions[i], limit + 1, {
        maxExpansion: Infinity,
        parts: wantParts,
      });
      for (let k = 0; k < result.domains.length; k++) {
        const domain = result.domains[k];
        if (allDomains.has(domain)) continue;
        allDomains.add(domain);
        if (wantParts) rows.push({ expression: i, parts: result.parts![k].parts });
      }
      if (allDomains.size > limit) break;
    }

    const truncated = allDomains.size > limit;

    const result: PreviewResult = {
      domains: [...allDomains].slice(0, limit),
      total,
      truncated,
    };
    if (wantParts) result.parts = rows.slice(0, limit);
    return result;
  } finally {
    clearVariables();
  }
}

// ---------------------------------------------------------------------------
// Deterministic sampling - index-based domain lookup
// ---------------------------------------------------------------------------

// Mulberry32 PRNG - returns a function yielding floats in [0, 1).
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

// A flat index is a mixed-radix number over the component sizes. Walking the
// components right to left peels off one digit at a time, which avoids
// building a sizes array and a suffix-product array on every call - these are
// the hottest functions in the index-decode path.
function domainAtIndex(ast: DomainNode, index: number): string {
  const labels = ast.labels;
  const n = labels.length;
  if (n === 1) return labelAtIndex(labels[0], index % labelExpansionSize(labels[0]));

  const parts = new Array<string>(n);
  let remaining = index;
  for (let i = n - 1; i >= 0; i--) {
    const size = labelExpansionSize(labels[i]);
    parts[i] = labelAtIndex(labels[i], remaining % size);
    remaining = Math.floor(remaining / size);
  }
  return parts.join('.');
}

function labelAtIndex(label: LabelNode, index: number): string {
  return sequenceAtIndex(label.elements, index);
}

function sequenceAtIndex(elements: ElementNode[], index: number): string {
  const n = elements.length;
  if (n === 0) return '';
  if (n === 1) return elementAtIndex(elements[0], index % elementExpansionSize(elements[0]));

  const parts = new Array<string>(n);
  let remaining = index;
  for (let i = n - 1; i >= 0; i--) {
    const size = elementExpansionSize(elements[i]);
    parts[i] = elementAtIndex(elements[i], remaining % size);
    remaining = Math.floor(remaining / size);
  }
  return parts.join('');
}

function elementAtIndex(element: ElementNode, index: number): string {
  if (element.optional) {
    // index 0 = '' (absent), indices 1…primarySize = primary[index-1]
    return index === 0 ? '' : primaryAtIndex(element.primary, index - 1);
  }
  return primaryAtIndex(element.primary, index);
}

function primaryAtIndex(primary: PrimaryNode, index: number): string {
  switch (primary.type) {
    case 'literal':
      return primary.value;

    case 'charclass':
      return charClassAtIndex(primary.chars, primary.repetitionMin, primary.repetitionMax, index);

    case 'alternation': {
      let remaining = index;
      for (const option of primary.options) {
        const size = sequenceExpansionSize(option);
        if (remaining < size) return sequenceAtIndex(option, remaining);
        remaining -= size;
      }
      return '';
    }

    case 'group':
      return groupAtIndex(primary.elements, primary.repetitionMin, primary.repetitionMax, index);

    case 'varref': {
      const varElements = variableMap.get(primary.name);
      if (!varElements) return '';
      return sequenceAtIndex(varElements, index);
    }
  }
}

function charClassAtIndex(chars: string[], min: number, max: number, index: number): string {
  let remaining = index;
  for (let rep = min; rep <= max; rep++) {
    const repSize = rep === 0 ? 1 : Math.pow(chars.length, rep);
    if (remaining < repSize) return charClassFixedAtIndex(chars, rep, remaining);
    remaining -= repSize;
  }
  return '';
}

// Treat index as a base-C number of length rep (big-endian).
function charClassFixedAtIndex(chars: string[], rep: number, index: number): string {
  if (rep === 0) return '';
  const C = chars.length;
  const parts = new Array<string>(rep);
  let remaining = index;
  for (let i = rep - 1; i >= 0; i--) {
    parts[i] = chars[remaining % C];
    remaining = Math.floor(remaining / C);
  }
  return parts.join('');
}

function groupAtIndex(elements: ElementNode[], min: number, max: number, index: number): string {
  const B = sequenceExpansionSize(elements);
  let remaining = index;
  for (let rep = min; rep <= max; rep++) {
    const repSize = rep === 0 ? 1 : Math.pow(B, rep);
    if (remaining < repSize) {
      if (rep === 0) return '';
      const parts = new Array<string>(rep);
      let idx = remaining;
      for (let j = rep - 1; j >= 0; j--) {
        parts[j] = sequenceAtIndex(elements, idx % B);
        idx = Math.floor(idx / B);
      }
      return parts.join('');
    }
    remaining -= repSize;
  }
  return '';
}

// Sample limit unique domains from [0, total) using a seeded PRNG.
// offset skips the first N unique results so pages can be fetched consistently.
// maxAttempts caps retries for the (rare) case where sampled indices collide.
function sampleFromSpace(
  total: number,
  limit: number,
  seed: number,
  atIndex: (idx: number) => string,
  offset: number = 0,
): Array<{ domain: string; index: number }> {
  const rng = mulberry32(seed);
  const seen = new Set<string>();
  // Skip past the first `offset` unique results.
  const skipAttempts = (offset + limit) * 3;
  for (let attempt = 0; attempt < skipAttempts && seen.size < offset; attempt++) {
    seen.add(atIndex(Math.floor(rng() * total)));
  }
  // Collect the next `limit` unique results, keeping the index each came from
  // so parts can be decoded for it.
  const page: Array<{ domain: string; index: number }> = [];
  const collectAttempts = limit * 3;
  for (let attempt = 0; attempt < collectAttempts && page.length < limit; attempt++) {
    const index = Math.floor(rng() * total);
    const domain = atIndex(index);
    if (!seen.has(domain)) {
      seen.add(domain);
      page.push({ domain, index });
    }
  }
  return page;
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

/** Where a part sits in the AST, and the label it reports under. */
interface PartPlanEntry {
  labelIndex: number;
  elementIndex: number;
  label: string;
}

/**
 * Work out which top-level elements of an expression are parts, and what each
 * one is called. Depends only on the AST, so it is computed once per
 * expression and reused for every domain.
 *
 * A plain literal (a `literal` node that is not optional) never varies, so it
 * is not a part and takes no number. Everything else is a part, numbered left
 * to right across the whole domain; dots are separators, not elements, so they
 * take no number. A variable reference reports as `@name`, and `@name~2`,
 * `@name~3` on reuse - the first use stays bare so that adding a second use
 * never renames an existing column.
 */
function buildPartPlan(ast: DomainNode): PartPlanEntry[] {
  const plan: PartPlanEntry[] = [];
  const varUses = new Map<string, number>();
  let partNumber = 0;

  ast.labels.forEach((label, labelIndex) => {
    label.elements.forEach((element, elementIndex) => {
      const primary = element.primary;
      if (primary.type === 'literal' && !element.optional) return;

      partNumber++;
      let label_: string;
      if (primary.type === 'varref') {
        const uses = (varUses.get(primary.name) ?? 0) + 1;
        varUses.set(primary.name, uses);
        label_ = uses === 1 ? `@${primary.name}` : `@${primary.name}~${uses}`;
      } else {
        label_ = `$${partNumber}`;
      }

      plan.push({ labelIndex, elementIndex, label: label_ });
    });
  });

  return plan;
}

/** Pair a part plan with the per-element values one domain was built from. */
function toParts(plan: PartPlanEntry[], values: string[][]): DomainPart[] {
  return plan.map(entry => ({
    label: entry.label,
    value: values[entry.labelIndex][entry.elementIndex],
  }));
}

/**
 * Cartesian-product path, keeping each top-level element's value instead of
 * concatenating it away. Used by the *WithParts expanders and by preview with
 * no offset or seed.
 */
function* enumerateWithValues(ast: DomainNode): Generator<{ domain: string; values: string[][] }> {
  const labelCombos = ast.labels.map(label => cartesianProduct(label.elements.map(expandElement)));

  for (const combo of cartesianProductGen(labelCombos)) {
    yield { domain: combo.map(values => values.join('')).join('.'), values: combo };
  }
}

/**
 * Index-decode path, keeping each top-level element's value. Mirrors
 * domainAtIndex; kept separate so the plain decode stays allocation-free.
 */
function domainValuesAtIndex(ast: DomainNode, index: number): string[][] {
  const labels = ast.labels;
  const perLabel = new Array<string[]>(labels.length);
  let remaining = index;
  for (let i = labels.length - 1; i >= 0; i--) {
    const size = labelExpansionSize(labels[i]);
    perLabel[i] = sequenceValuesAtIndex(labels[i].elements, remaining % size);
    remaining = Math.floor(remaining / size);
  }
  return perLabel;
}

function sequenceValuesAtIndex(elements: ElementNode[], index: number): string[] {
  const values = new Array<string>(elements.length);
  let remaining = index;
  for (let i = elements.length - 1; i >= 0; i--) {
    const size = elementExpansionSize(elements[i]);
    values[i] = elementAtIndex(elements[i], remaining % size);
    remaining = Math.floor(remaining / size);
  }
  return values;
}

/**
 * Expand an expression into every domain plus the parts that built it.
 * Duplicates are removed; the first occurrence of a domain wins and its parts
 * are the ones reported.
 */
export function expandWithParts(ast: DomainNode, options?: ExpandOptions): DomainWithParts[] {
  const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;

  if (maxExpansion > 0 && maxExpansion !== Infinity) {
    const size = expansionSize(ast);
    if (size > maxExpansion) {
      throw new ExpansionError(
        `Expression would expand to ${size.toLocaleString()} domains, ` +
        `which exceeds the limit of ${maxExpansion.toLocaleString()}`,
      );
    }
  }

  const plan = buildPartPlan(ast);
  const seen = new Set<string>();
  const results: DomainWithParts[] = [];

  for (const { domain, values } of enumerateWithValues(ast)) {
    if (seen.has(domain)) continue;
    seen.add(domain);
    results.push({ domain, expression: 0, parts: toParts(plan, values) });
  }

  return results;
}

/**
 * Expand a document into every domain plus the parts that built it, with the
 * index of the expression each came from. First occurrence wins across the
 * whole document.
 */
export function expandDocumentWithParts(
  doc: DocumentNode,
  options?: ExpandOptions,
): DomainWithParts[] {
  const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;

  setVariables(doc.variables);

  try {
    if (maxExpansion > 0 && maxExpansion !== Infinity) {
      const size = calcDocumentSize(doc);
      if (size > maxExpansion) {
        throw new ExpansionError(
          `Document would expand to ${size.toLocaleString()} domains, ` +
          `which exceeds the limit of ${maxExpansion.toLocaleString()}`,
        );
      }
    }

    const seen = new Set<string>();
    const results: DomainWithParts[] = [];

    for (let i = 0; i < doc.expressions.length; i++) {
      const plan = buildPartPlan(doc.expressions[i]);
      for (const { domain, values } of enumerateWithValues(doc.expressions[i])) {
        if (seen.has(domain)) continue;
        seen.add(domain);
        results.push({ domain, expression: i, parts: toParts(plan, values) });
      }
    }

    return results;
  } finally {
    clearVariables();
  }
}

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

function expandLabel(label: LabelNode): string[] {
  return expandSequence(label.elements);
}

function expandSequence(elements: ElementNode[]): string[] {
  const elementSets = elements.map(expandElement);
  return cartesianProduct(elementSets).map(parts => parts.join(''));
}

function expandElement(element: ElementNode): string[] {
  const primaryStrings = expandPrimary(element.primary);

  if (element.optional) {
    const result = ['', ...primaryStrings];
    return [...new Set(result)];
  }

  return primaryStrings;
}

function expandPrimary(primary: PrimaryNode): string[] {
  switch (primary.type) {
    case 'literal':
      return [primary.value];

    case 'alternation': {
      const results: string[] = [];
      for (const option of primary.options) {
        results.push(...expandSequence(option));
      }
      return [...new Set(results)];
    }

    case 'charclass':
      return expandCharClass(primary.chars, primary.repetitionMin, primary.repetitionMax);

    case 'group':
      return expandGroup(primary.elements, primary.repetitionMin, primary.repetitionMax);

    case 'varref': {
      const varElements = variableMap.get(primary.name);
      if (!varElements) {
        return [];
      }
      return expandSequence(varElements);
    }
  }
}

function expandCharClass(chars: string[], min: number, max: number): string[] {
  let results: string[] = [];

  for (let rep = min; rep <= max; rep++) {
    if (rep === 0) {
      results.push('');
    } else {
      results = results.concat(expandCharClassFixed(chars, rep));
    }
  }

  return results;
}

function expandCharClassFixed(chars: string[], repetition: number): string[] {
  if (repetition === 0) return [''];

  let results = chars.map(c => c);
  for (let i = 1; i < repetition; i++) {
    const next: string[] = [];
    for (const existing of results) {
      for (const ch of chars) {
        next.push(existing + ch);
      }
    }
    results = next;
  }
  return results;
}

function expandGroup(elements: ElementNode[], min: number, max: number): string[] {
  const innerStrings = expandSequence(elements);
  const results: string[] = [];

  for (let rep = min; rep <= max; rep++) {
    if (rep === 0) {
      results.push('');
    } else {
      const expanded = expandGroupFixed(innerStrings, rep);
      for (const s of expanded) {
        results.push(s);
      }      
    }
  }

  return results;
}

function expandGroupFixed(strings: string[], repetition: number): string[] {
  if (repetition === 0) return [''];
  if (repetition === 1) return strings;

  let results = [...strings];
  for (let i = 1; i < repetition; i++) {
    const next: string[] = [];
    for (const existing of results) {
      for (const s of strings) {
        next.push(existing + s);
      }
    }
    results = next;
  }
  return results;
}

function cartesianProduct<T>(sets: T[][]): T[][] {
  if (sets.length === 0) return [[]];

  let result: T[][] = [[]];

  for (const set of sets) {
    const next: T[][] = [];
    for (const existing of result) {
      for (const item of set) {
        next.push([...existing, item]);
      }
    }
    result = next;
  }

  return result;
}

function cartesianProductCapped(sets: string[][], limit: number): string[][] {
  if (sets.length === 0) return [[]];

  let result: string[][] = [[]];

  for (const set of sets) {
    const next: string[][] = [];
    outer: for (const existing of result) {
      for (const item of set) {
        next.push([...existing, item]);
        if (next.length >= limit) break outer;
      }
    }
    result = next;
  }

  return result;
}

function* cartesianProductGen<T>(sets: T[][]): Generator<T[]> {
  if (sets.length === 0) {
    yield [];
    return;
  }
  const [first, ...rest] = sets;
  for (const item of first) {
    for (const combo of cartesianProductGen(rest)) {
      yield [item, ...combo];
    }
  }
}
