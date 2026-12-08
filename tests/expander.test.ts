import { describe, it, expect } from 'vitest';
import { parse, parseDocument, prepareDocument } from '../src/parser';
import {
  expand,
  expandDocument,
  expandWithParts,
  expandDocumentWithParts,
  preview,
  previewDocument,
  expansionSize,
  documentExpansionSize,
  ExpansionError,
} from '../src/expander';

function ddsl(expr: string): string[] {
  return expand(parse(expr)).sort();
}

function ddslDoc(input: string): string[] {
  const { lines } = prepareDocument(input);
  const doc = parseDocument(lines);
  return expandDocument(doc).sort();
}

describe('expander', () => {
  describe('spec examples (Section 11)', () => {
    it('11.1 literal', () => {
      expect(ddsl('example.com')).toEqual(['example.com']);
    });

    it('11.2 alternation', () => {
      expect(ddsl('{car,bike}.com')).toEqual(['bike.com', 'car.com']);
    });

    it('11.3 character class with default repetition', () => {
      const result = ddsl('[a-z].ai');
      expect(result).toHaveLength(26);
      expect(result).toContain('a.ai');
      expect(result).toContain('z.ai');
    });

    it('11.4 character class with range', () => {
      const result = ddsl('[a-z]{3,4}.ai');
      expect(result).toHaveLength(26 ** 3 + 26 ** 4);
    });

    it('11.5 negated character class', () => {
      const result = ddsl('[^aeiou]{3}.com');
      // 31 chars (26 letters - 5 vowels + 10 digits = 31)
      expect(result).toHaveLength(31 ** 3);
    });

    it('11.6 grouping and optional', () => {
      expect(ddsl('car(s)?.com')).toEqual(['car.com', 'cars.com']);
    });

    it('11.7 group repetition', () => {
      expect(ddsl('(ab){2,3}.com')).toEqual(['abab.com', 'ababab.com']);
    });

    it('11.8 named character classes (CVC)', () => {
      const result = ddsl('[[:c:]][[:v:]][[:c:]].ai');
      // 21 consonants * 5 vowels * 21 consonants = 2205
      expect(result).toHaveLength(21 * 5 * 21);
    });

    it('11.9 mixed named and range classes', () => {
      const result = ddsl('[[:c:]0-9]{2}.io');
      // 21 consonants + 10 digits = 31
      expect(result).toHaveLength(31 ** 2);
    });

    it('11.10 negated named character class', () => {
      const result = ddsl('[^[:c:]]{2}.io');
      // universe (36) - consonants (21) = vowels + digits = 15
      expect(result).toHaveLength(15 ** 2);
    });

    it('11.11 nested alternation', () => {
      expect(ddsl('{smart{car,bike},fast{boat,plane}}.com')).toEqual([
        'fastboat.com',
        'fastplane.com',
        'smartbike.com',
        'smartcar.com',
      ]);
    });

    it('11.12 variables and multi-line document', () => {
      const result = ddslDoc(`
        @tlds = {com,net,org}
        @env = {dev,staging,prod}
        api.@env.example.@tlds
      `);
      // 3 envs * 3 tlds = 9
      expect(result).toHaveLength(9);
      expect(result).toContain('api.dev.example.com');
      expect(result).toContain('api.prod.example.org');
    });

    it('11.13 structured composition with variables', () => {
      const result = ddslDoc(`
        @tlds = {com,net}
        {smart{car,bike},fast{boat,plane}}.@tlds
      `);
      expect(result).toHaveLength(8);
      expect(result).toContain('smartcar.com');
      expect(result).toContain('fastplane.net');
    });

    it('11.14 combined features', () => {
      const result = ddslDoc(`
        @tlds = {ai,io}
        {api,dev}(-v[0-9]{1})?.@tlds
      `);
      // 2 bases * (1 + 10) * 2 tlds = 44
      expect(result).toHaveLength(44);
      expect(result).toContain('api.ai');
      expect(result).toContain('dev-v9.io');
    });
  });

  describe('document expansion', () => {
    it('unions multiple expressions', () => {
      const result = ddslDoc(`
        a.com
        b.com
      `);
      expect(result).toEqual(['a.com', 'b.com']);
    });

    it('deduplicates across expressions', () => {
      const result = ddslDoc(`
        a.com
        a.com
      `);
      expect(result).toEqual(['a.com']);
    });

    it('handles comments', () => {
      const result = ddslDoc(`
        # This is a comment
        a.com  # inline comment
      `);
      expect(result).toEqual(['a.com']);
    });
  });

  describe('v0.2 compatibility', () => {
    it('literal domain', () => {
      expect(ddsl('example.com')).toEqual(['example.com']);
    });

    it('simple alternation', () => {
      expect(ddsl('{car,bike,train}.com')).toEqual([
        'bike.com',
        'car.com',
        'train.com',
      ]);
    });

    it('character class with fixed repetition', () => {
      const result = ddsl('[a-z]{3}.ai');
      expect(result).toHaveLength(26 ** 3);
    });

    it('grouping and optional', () => {
      expect(ddsl('car(s)?.com')).toEqual(['car.com', 'cars.com']);
    });

    it('multi-label domain', () => {
      expect(ddsl('{api,dev}.{tools,cloud}')).toEqual([
        'api.cloud',
        'api.tools',
        'dev.cloud',
        'dev.tools',
      ]);
    });
  });

  describe('expansion size', () => {
    it('calculates literal size', () => {
      const ast = parse('example.com');
      expect(expansionSize(ast)).toBe(1);
    });

    it('calculates negated class size', () => {
      const ast = parse('[^aeiou]{3}.com');
      expect(expansionSize(ast)).toBe(31 ** 3);
    });

    it('calculates group repetition size', () => {
      const ast = parse('(ab){2,3}.com');
      expect(expansionSize(ast)).toBe(2); // ab*ab, ab*ab*ab
    });

    it('calculates document size', () => {
      const { lines } = prepareDocument('@tlds = {com,net}\na.@tlds\nb.@tlds');
      const doc = parseDocument(lines);
      expect(documentExpansionSize(doc)).toBe(4);
    });
  });

  describe('expansion limits', () => {
    it('throws when expansion exceeds limit', () => {
      const ast = parse('[a-z]{10}.com');
      expect(() => expand(ast, { maxExpansion: 1_000_000 }))
        .toThrow(ExpansionError);
    });

    it('allows expansion within limit', () => {
      const ast = parse('{car,bike}.com');
      expect(() => expand(ast, { maxExpansion: 10 })).not.toThrow();
    });
  });

  describe('preview function', () => {
    it('returns truncated results', () => {
      const ast = parse('[a-z]{3}.ai');
      const result = preview(ast, 100);
      expect(result.domains).toHaveLength(100);
      expect(result.total).toBe(26 ** 3);
      expect(result.truncated).toBe(true);
    });

    it('returns full results when under limit', () => {
      const ast = parse('{car,bike}.com');
      const result = preview(ast, 100);
      expect(result.domains).toHaveLength(2);
      expect(result.truncated).toBe(false);
    });
  });

  describe('seeded sampling', () => {
    const ast = () => parse('[a-z]{3}.ai'); // 17,576 domains

    it('returns exactly limit domains', () => {
      const result = preview(ast(), 10, { seed: 42 });
      expect(result.domains).toHaveLength(10);
    });

    it('is deterministic - same seed, same result', () => {
      const a = preview(ast(), 10, { seed: 42 });
      const b = preview(ast(), 10, { seed: 42 });
      expect(a.domains).toEqual(b.domains);
    });

    it('different seeds produce different samples', () => {
      const a = preview(ast(), 10, { seed: 42 });
      const b = preview(ast(), 10, { seed: 99 });
      expect(a.domains).not.toEqual(b.domains);
    });

    it('samples from across the space, not just the prefix', () => {
      const prefix = preview(ast(), 10).domains;
      const sampled = preview(ast(), 10, { seed: 42 }).domains;
      expect(sampled).not.toEqual(prefix);
    });

    it('all sampled domains are valid members of the expansion', () => {
      const full = new Set(expand(ast(), { maxExpansion: Infinity }));
      const result = preview(ast(), 50, { seed: 1 });
      for (const d of result.domains) {
        expect(full.has(d)).toBe(true);
      }
    });

    it('includes seed in result', () => {
      const result = preview(ast(), 10, { seed: 42 });
      expect(result.seed).toBe(42);
      expect(result.truncated).toBe(true);
      expect(result.total).toBe(17576);
    });

    it('no seed field when seed not provided', () => {
      const result = preview(ast(), 10);
      expect(result.seed).toBeUndefined();
    });

    it('falls back to prefix when total <= limit', () => {
      const small = parse('{car,bike}.com');
      const result = preview(small, 100, { seed: 42 });
      // T=2 <= limit=100, seeded sampling not needed; full expansion returned
      expect(result.domains).toHaveLength(2);
      expect(result.truncated).toBe(false);
      expect(result.seed).toBeUndefined();
    });

    it('works with charclass repetition ranges', () => {
      const ast = parse('[a-z]{2,3}.io'); // 26²+26³ = 18252
      const result = preview(ast, 20, { seed: 7 });
      expect(result.domains).toHaveLength(20);
      // All results should be 2 or 3 letter labels
      for (const d of result.domains) {
        const label = d.replace('.io', '');
        expect(label.length).toBeGreaterThanOrEqual(2);
        expect(label.length).toBeLessThanOrEqual(3);
      }
    });

    it('works with optional elements', () => {
      const ast = parse('car(s)?.{com,net,org,io,ai}');
      const result = preview(ast, 5, { seed: 1 });
      expect(result.domains.length).toBeGreaterThan(0);
      for (const d of result.domains) {
        expect(d).toMatch(/^cars?\./);
      }
    });

    it('works with nested alternations', () => {
      const ast = parse('{smart{car,bike},fast{boat,plane}}.{com,net}');
      const result = preview(ast, 4, { seed: 0 });
      const full = new Set(expand(ast, { maxExpansion: Infinity }));
      for (const d of result.domains) {
        expect(full.has(d)).toBe(true);
      }
    });

    it('works with groups and repetition', () => {
      const ast = parse('(ab){2,4}.com');
      const result = preview(ast, 2, { seed: 5 });
      const full = expand(ast, { maxExpansion: Infinity });
      for (const d of result.domains) {
        expect(full).toContain(d);
      }
    });

    describe('pagination with offset', () => {
      const ast = () => parse('[a-z]{3}.ai'); // 17,576 total, ordered aaa…zzz

      it('page 2 starts where page 1 ends', () => {
        const p1 = preview(ast(), 10).domains;
        const p2 = preview(ast(), 10, { offset: 10 }).domains;
        expect(p2[0]).not.toBe(p1[p1.length - 1]);
        // no overlap
        expect(p1.some(d => p2.includes(d))).toBe(false);
      });

      it('pages are contiguous and cover the space', () => {
        const full = expand(ast(), { maxExpansion: Infinity });
        const page1 = preview(ast(), 5).domains;
        const page2 = preview(ast(), 5, { offset: 5 }).domains;
        expect(page1).toEqual(full.slice(0, 5));
        expect(page2).toEqual(full.slice(5, 10));
      });

      it('last page is shorter than limit', () => {
        const total = 17576;
        const limit = 100;
        const lastOffset = total - 50;
        const result = preview(ast(), limit, { offset: lastOffset });
        expect(result.domains.length).toBe(50);
        expect(result.truncated).toBe(false);
      });

      it('truncated is false on last page, true on earlier pages', () => {
        const p1 = preview(ast(), 100, { offset: 0 });
        expect(p1.truncated).toBe(true);
        const last = preview(ast(), 100, { offset: 17500 });
        expect(last.truncated).toBe(false);
      });

      it('returns offset in result', () => {
        const result = preview(ast(), 10, { offset: 20 });
        expect(result.offset).toBe(20);
      });

      it('no offset field when offset not provided', () => {
        const result = preview(ast(), 10);
        expect(result.offset).toBeUndefined();
      });

      it('seeded pagination: same seed + incrementing offset gives non-overlapping pages', () => {
        const p1 = preview(ast(), 10, { seed: 42, offset: 0 }).domains;
        const p2 = preview(ast(), 10, { seed: 42, offset: 10 }).domains;
        expect(p1.some(d => p2.includes(d))).toBe(false);
      });

      it('seeded pagination: different seeds give different pages', () => {
        const p1 = preview(ast(), 10, { seed: 1, offset: 10 }).domains;
        const p2 = preview(ast(), 10, { seed: 2, offset: 10 }).domains;
        expect(p1).not.toEqual(p2);
      });

      it('previewDocument pagination', () => {
        const { lines } = prepareDocument('[a-z]{3}.com\n[a-z]{3}.net');
        const doc = parseDocument(lines);
        const p1 = previewDocument(doc, 50).domains;
        const p2 = previewDocument(doc, 50, { offset: 50 }).domains;
        expect(p1.some(d => p2.includes(d))).toBe(false);
      });

      it('previewDocument seeded pagination', () => {
        const { lines } = prepareDocument('[a-z]{3}.com\n[a-z]{3}.net');
        const doc = parseDocument(lines);
        const p1 = previewDocument(doc, 20, { seed: 7, offset: 0 }).domains;
        const p2 = previewDocument(doc, 20, { seed: 7, offset: 20 }).domains;
        expect(p1.some(d => p2.includes(d))).toBe(false);
      });
    });

    describe('previewDocument with seed', () => {
      it('is deterministic', () => {
        const { lines } = prepareDocument('@tlds = {com,net}\n[a-z]{3}.@tlds');
        const doc = parseDocument(lines);
        const a = previewDocument(doc, 10, { seed: 1 });
        const b = previewDocument(doc, 10, { seed: 1 });
        expect(a.domains).toEqual(b.domains);
      });

      it('different seeds give different results', () => {
        const { lines } = prepareDocument('@tlds = {com,net}\n[a-z]{3}.@tlds');
        const doc = parseDocument(lines);
        const a = previewDocument(doc, 10, { seed: 1 });
        const b = previewDocument(doc, 10, { seed: 2 });
        expect(a.domains).not.toEqual(b.domains);
      });

      it('samples across multiple expressions', () => {
        // Two equal-sized expressions; both should appear in a large enough sample
        const { lines } = prepareDocument('[a-z]{3}.com\n[a-z]{3}.net');
        const doc = parseDocument(lines);
        const result = previewDocument(doc, 100, { seed: 42 });
        const hasCom = result.domains.some(d => d.endsWith('.com'));
        const hasNet = result.domains.some(d => d.endsWith('.net'));
        expect(hasCom).toBe(true);
        expect(hasNet).toBe(true);
      });

      it('includes seed in result', () => {
        const { lines } = prepareDocument('[a-z]{3}.com\n[a-z]{3}.net');
        const doc = parseDocument(lines);
        const result = previewDocument(doc, 10, { seed: 99 });
        expect(result.seed).toBe(99);
        expect(result.truncated).toBe(true);
      });
    });
  });

  describe('repetition vs alternation disambiguation', () => {
    it('charclass followed by alternation', () => {
      // [ab]{cd,ef} → charclass {1} + alternation
      expect(ddsl('[ab]{cd,ef}.com')).toEqual([
        'acd.com', 'aef.com', 'bcd.com', 'bef.com',
      ].sort());
    });

    it('group followed by alternation', () => {
      // (ab){cd,ef} → group + alternation
      expect(ddsl('(ab){cd,ef}.com')).toEqual(['abcd.com', 'abef.com']);
    });

    it('charclass with repetition then alternation', () => {
      // [ab]{2}{cd,ef} → charclass rep 2 + alternation
      const result = ddsl('[ab]{2}{cd,ef}.com');
      expect(result).toHaveLength(8); // 4 pairs * 2 alternates
      expect(result).toContain('aacd.com');
      expect(result).toContain('abef.com');
      expect(result).toContain('bbcd.com');
    });

    it('group with repetition then alternation', () => {
      // (ab){2}{cd,ef} → group rep 2 + alternation
      expect(ddsl('(ab){2}{cd,ef}.com')).toEqual(['ababcd.com', 'ababef.com']);
    });

    it('direct expression matches variable-substituted equivalent', () => {
      // Direct: [ab]{cd,ef}.com
      const direct = ddsl('[ab]{cd,ef}.com');

      // Via variables: @a@b.com where @a=[ab], @b={cd,ef}
      const viaVars = ddslDoc(`
        @a = [ab]
        @b = {cd,ef}
        @a@b.com
      `);

      expect(direct).toEqual(viaVars);
    });

    it('variable order produces correct different results', () => {
      // @a@b → [ab]{cd,ef} → charclass + alternation
      const ab = ddslDoc(`
        @a = [ab]
        @b = {cd,ef}
        @a@b.com
      `);

      // @b@a → {cd,ef}[ab] → alternation + charclass
      const ba = ddslDoc(`
        @a = [ab]
        @b = {cd,ef}
        @b@a.com
      `);

      // Both valid but different results
      expect(ab).toContain('acd.com');  // [ab] then {cd,ef}
      expect(ba).toContain('cda.com');  // {cd,ef} then [ab]
      expect(ab).not.toEqual(ba);
    });

    it('CVC prefix followed by keyword alternation (original bug)', () => {
      const result = ddslDoc(`
        @prefix = [[:c:]][[:v:]][[:c:]]
        @keywords = {agent,lab}
        @prefix@keywords.com
      `);
      // 21*5*21 CVC combos * 2 keywords = 4410
      expect(result).toHaveLength(21 * 5 * 21 * 2);
      expect(result).toContain('bavagent.com');
      expect(result).toContain('bavlab.com');
    });
  });

  describe('standalone named classes', () => {
    it('[:v:] expands to 5 single-vowel domains', () => {
      const result = ddsl('[:v:].ai');
      expect(result).toHaveLength(5);
      expect(result).toContain('a.ai');
      expect(result).toContain('e.ai');
      expect(result).toContain('u.ai');
    });

    it('[:c:] expands to 21 single-consonant domains', () => {
      const result = ddsl('[:c:].ai');
      expect(result).toHaveLength(21);
      expect(result).toContain('b.ai');
      expect(result).toContain('z.ai');
      expect(result).not.toContain('a.ai');
      expect(result).not.toContain('e.ai');
    });

    it('spec example 11.8 standalone: [:c:][:v:][:c:].ai produces 2205 domains', () => {
      const result = ddsl('[:c:][:v:][:c:].ai');
      expect(result).toHaveLength(21 * 5 * 21);
      expect(result).toContain('bab.ai');
      expect(result).toContain('zuz.ai');
    });

    it('[:v:]{2}.io expands to 25 domains', () => {
      const result = ddsl('[:v:]{2}.io');
      expect(result).toHaveLength(5 ** 2);
      expect(result).toContain('aa.io');
      expect(result).toContain('uu.io');
    });

    it('[:c:]{2,3}.com expands to 21² + 21³ domains', () => {
      const result = ddsl('[:c:]{2,3}.com');
      expect(result).toHaveLength(21 ** 2 + 21 ** 3);
    });

    it('pre[:v:]?.com expands to 6 domains', () => {
      expect(ddsl('pre[:v:]?.com')).toEqual(
        ['pre.com', 'prea.com', 'pree.com', 'prei.com', 'preo.com', 'preu.com'].sort(),
      );
    });

    it('[:c:] and [[:c:]] produce identical expansions', () => {
      expect(ddsl('[:c:].io')).toEqual(ddsl('[[:c:]].io'));
    });

    it('[:v:] and [[:v:]] produce identical expansions', () => {
      expect(ddsl('[:v:].io')).toEqual(ddsl('[[:v:]].io'));
    });

    it('mixes with a following literal', () => {
      const result = ddsl('[:c:]3.com');
      expect(result).toHaveLength(21);
      expect(result).toContain('b3.com');
      expect(result).toContain('z3.com');
      expect(result).not.toContain('a3.com');
    });

    it('mixes with a bracket char class', () => {
      const result = ddsl('[:c:][0-9].com');
      expect(result).toHaveLength(21 * 10);
      expect(result).toContain('b0.com');
      expect(result).toContain('z9.com');
    });

    it('works inside a variable definition', () => {
      const result = ddslDoc(`
        @cvc = [:c:][:v:][:c:]
        @cvc.io
      `);
      expect(result).toHaveLength(21 * 5 * 21);
    });

    it('calculates expansionSize correctly', () => {
      expect(expansionSize(parse('[:v:].io'))).toBe(5);
      expect(expansionSize(parse('[:c:]{2}.io'))).toBe(21 ** 2);
      expect(expansionSize(parse('[:c:][:v:][:c:].ai'))).toBe(21 * 5 * 21);
    });
  });

  describe('deduplication', () => {
    it('removes duplicates from alternation', () => {
      expect(ddsl('{car,car}.com')).toEqual(['car.com']);
    });

    it('removes duplicates from optional', () => {
      const result = ddsl('car(car)?.com');
      expect(result).toContain('car.com');
      expect(result).toContain('carcar.com');
    });
  });

  describe('determinism', () => {
    it('same expression produces same set', () => {
      const a = ddsl('{fast,smart}{car,bike}.com');
      const b = ddsl('{fast,smart}{car,bike}.com');
      expect(a).toEqual(b);
    });
  });

  describe('parts', () => {
    const partsDoc = (src: string) => {
      const { lines, lineNumbers } = prepareDocument(src);
      return parseDocument(lines, lineNumbers, { preserveVarRefs: true });
    };
    const flat = (parts: { label: string; value: string }[]) =>
      parts.map(p => `${p.label}=${p.value}`).join(' ');
    const find = (rows: { domain: string }[], domain: string) =>
      rows.find(r => r.domain === domain)!;

    describe('what counts as a part', () => {
      it('skips plain literals and numbers the rest from 1', () => {
        const rows = expandWithParts(parse('get[0-9]{x}.com'));
        expect(flat(find(rows, 'get7x.com').parts)).toBe('$1=7 $2=x');
      });

      it('numbers parts across dots, counting variable parts', () => {
        const doc = partsDoc('@adj = {fast,smart}\n@nouns = {flow,hub}\n@adj@nouns[0-9].{com,ai}');
        const rows = expandDocumentWithParts(doc);
        expect(flat(find(rows, 'fastflow7.ai').parts)).toBe('@adj=fast @nouns=flow $3=7 $4=ai');
      });

      it('treats single-value elements as parts', () => {
        const rows = expandWithParts(parse('{x}[a](ab).com'));
        expect(flat(rows[0].parts)).toBe('$1=x $2=a $3=ab');
      });

      it('reports an absent optional as an empty value', () => {
        const rows = expandWithParts(parse('{a,b}cars?.com'));
        expect(flat(find(rows, 'a.com').parts)).toBe('$1=a $2=');
        expect(flat(find(rows, 'acars.com').parts)).toBe('$1=a $2=cars');
      });

      it('reports a nested alternation as one part', () => {
        const rows = expandWithParts(parse('{smart{car,bike},fast}.com'));
        expect(flat(find(rows, 'smartcar.com').parts)).toBe('$1=smartcar');
      });

      it('reports a variable built from other variables as one part', () => {
        const doc = partsDoc('@b = {x,y}\n@c = {1,2}\n@a = @b@c\n@a.com');
        const rows = expandDocumentWithParts(doc);
        expect(flat(find(rows, 'x1.com').parts)).toBe('@a=x1');
      });

      it('suffixes a repeated variable, leaving the first use bare', () => {
        const rows = expandDocumentWithParts(partsDoc('@w = {a,b}\n@w-@w.com'));
        expect(flat(find(rows, 'a-b.com').parts)).toBe('@w=a @w~2=b');
      });
    });

    describe('deduplication', () => {
      it('keeps the parts of the first occurrence', () => {
        const rows = expandWithParts(parse('{a,ab}{bc,c}.com'));
        expect(rows.map(r => r.domain)).toEqual(['abc.com', 'ac.com', 'abbc.com']);
        expect(flat(find(rows, 'abc.com').parts)).toBe('$1=a $2=bc');
      });

      it('dedupes across a document and keeps the first expression', () => {
        const rows = expandDocumentWithParts(partsDoc('{a,b}.com\n{a,c}.com'));
        expect(rows.map(r => r.domain)).toEqual(['a.com', 'b.com', 'c.com']);
        expect(find(rows, 'a.com').expression).toBe(0);
        expect(find(rows, 'c.com').expression).toBe(1);
      });
    });

    describe('expression index', () => {
      it('is 0 for a single expression', () => {
        expect(expandWithParts(parse('{a,b}.com')).every(r => r.expression === 0)).toBe(true);
      });

      it('identifies the document line', () => {
        const rows = expandDocumentWithParts(partsDoc('@t = {com,net}\nx[0-9].@t\ny[0-9].@t'));
        expect(find(rows, 'y1.com').expression).toBe(1);
        expect(flat(find(rows, 'y1.com').parts)).toBe('$1=1 @t=com');
      });
    });

    describe('preview', () => {
      it('is absent unless asked for', () => {
        expect(preview(parse('[a-z]{2}.com'), 3).parts).toBeUndefined();
        expect(previewDocument(parseDocument(['{a,b}.com']), 3).parts).toBeUndefined();
      });

      it('aligns parts with domains', () => {
        const r = preview(parse('[a-z]{2}[0-9].com'), 5, { parts: true });
        expect(r.parts).toHaveLength(r.domains.length);
        r.domains.forEach((d, i) => {
          expect(d).toBe(`${r.parts![i].parts[0].value}${r.parts![i].parts[1].value}.com`);
        });
      });

      it('aligns parts when paginating with offset', () => {
        const r = preview(parse('[a-z]{2}.com'), 3, { offset: 5, parts: true });
        expect(r.domains).toHaveLength(3);
        r.domains.forEach((d, i) => {
          expect(d).toBe(`${r.parts![i].parts[0].value}.com`);
        });
      });

      it('aligns parts when sampling with a seed', () => {
        const r = preview(parse('[a-z]{2}[0-9].com'), 4, { seed: 42, parts: true });
        expect(r.parts).toHaveLength(r.domains.length);
        r.domains.forEach((d, i) => {
          const [a, b] = r.parts![i].parts;
          expect(d).toBe(`${a.value}${b.value}.com`);
        });
      });

      it('aligns parts across a document with seed and offset', () => {
        const doc = partsDoc('@t = {com,net}\nx[a-z]{2}.@t\ny[a-z]{2}.@t');
        const r = previewDocument(doc, 4, { seed: 7, offset: 2, parts: true });
        expect(r.parts).toHaveLength(r.domains.length);
        r.domains.forEach((d, i) => {
          const row = r.parts![i];
          const [cls, tld] = row.parts;
          expect(d).toBe(`${row.expression === 0 ? 'x' : 'y'}${cls.value}.${tld.value}`);
        });
      });
    });

    describe('parity between the two code paths', () => {
      const key = (domain: string, parts: { label: string; value: string }[]) =>
        `${domain}|${flat(parts)}`;

      it.each([
        '[a-z]{2}[0-9].{com,net}',
        '{smart{car,bike},fast{boat,plane}}[0-9].ai',
        '{a,b}cars?.com',
        '(ab){1,2}[0-9].io',
      ])('cartesian and index decode agree for %s', pattern => {
        const ast = parse(pattern);
        const total = expansionSize(ast);
        const cartesian = expandWithParts(ast, { maxExpansion: Infinity });
        const indexed = preview(ast, total, { offset: 1, parts: true, maxExpansion: Infinity });

        expect(indexed.domains.map((d, i) => key(d, indexed.parts![i].parts))).toEqual(
          cartesian.slice(1).map(r => key(r.domain, r.parts)),
        );
      });
    });

    describe('limits', () => {
      it('respects maxExpansion', () => {
        expect(() => expandWithParts(parse('[a-z]{3}.com'), { maxExpansion: 100 })).toThrow(
          ExpansionError,
        );
      });

      it('respects maxExpansion for documents', () => {
        expect(() =>
          expandDocumentWithParts(parseDocument(['[a-z]{3}.com']), { maxExpansion: 100 }),
        ).toThrow(ExpansionError);
      });
    });
  });
});
