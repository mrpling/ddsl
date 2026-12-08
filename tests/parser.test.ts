import { describe, it, expect } from 'vitest';
import { parse, parseDocument, prepare, prepareDocument, ParseError } from '../src/parser';

describe('parser', () => {
  describe('prepare utility', () => {
    it('strips spaces', () => {
      expect(prepare('  hello  ')).toBe('hello');
    });

    it('strips tabs and newlines', () => {
      expect(prepare('hello\tworld\n')).toBe('helloworld');
    });
  });

  describe('prepareDocument utility', () => {
    it('strips comments', () => {
      const { lines } = prepareDocument('example.com # comment');
      expect(lines).toEqual(['example.com']);
    });

    it('removes empty lines', () => {
      const { lines } = prepareDocument('a.com\n\nb.com');
      expect(lines).toEqual(['a.com', 'b.com']);
    });

    it('trims whitespace', () => {
      const { lines } = prepareDocument('  example.com  ');
      expect(lines).toEqual(['example.com']);
    });

    it('normalizes to lowercase', () => {
      const { lines } = prepareDocument('EXAMPLE.COM');
      expect(lines).toEqual(['example.com']);
    });

    it('handles full-line comments', () => {
      const { lines } = prepareDocument('# comment\nexample.com');
      expect(lines).toEqual(['example.com']);
    });
  });

  describe('literals', () => {
    it('parses simple literal', () => {
      const ast = parse('example.com');
      expect(ast.labels).toHaveLength(2);
      expect(ast.labels[0].elements[0].primary).toEqual({ type: 'literal', value: 'example' });
    });

    it('parses numeric domain', () => {
      const ast = parse('123.com');
      expect(ast.labels[0].elements[0].primary).toEqual({ type: 'literal', value: '123' });
    });
  });

  describe('alternation', () => {
    it('parses simple alternation', () => {
      const ast = parse('{car,bike}.com');
      expect(ast.labels[0].elements[0].primary.type).toBe('alternation');
    });

    it('parses nested alternation', () => {
      const ast = parse('{smart{car,bike},fast{boat,plane}}.com');
      expect(ast.labels[0].elements[0].primary.type).toBe('alternation');
    });

    it('parses single-option alternation', () => {
      const ast = parse('{car}.com');
      expect(ast.labels[0].elements[0].primary.type).toBe('alternation');
    });
  });

  describe('character class', () => {
    it('parses with fixed repetition', () => {
      const ast = parse('[a-z]{3}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.type).toBe('charclass');
      expect(cc.chars).toHaveLength(26);
      expect(cc.repetitionMin).toBe(3);
      expect(cc.repetitionMax).toBe(3);
    });

    it('parses with range repetition', () => {
      const ast = parse('[a-z]{2,4}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.repetitionMin).toBe(2);
      expect(cc.repetitionMax).toBe(4);
    });

    it('defaults repetition to {1}', () => {
      const ast = parse('[a-z].com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.repetitionMin).toBe(1);
      expect(cc.repetitionMax).toBe(1);
    });

    it('parses negated class', () => {
      const ast = parse('[^aeiou]{3}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.negated).toBe(true);
      expect(cc.chars).toHaveLength(31); // 36 - 5 vowels
    });

    it('parses named class [:v:]', () => {
      const ast = parse('[[:v:]]{2}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.chars).toEqual(['a', 'e', 'i', 'o', 'u']);
    });

    it('parses named class [:c:]', () => {
      const ast = parse('[[:c:]]{2}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.chars).toHaveLength(21);
    });

    it('parses mixed named and range classes', () => {
      const ast = parse('[[:c:]0-9]{2}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.chars).toHaveLength(31); // 21 consonants + 10 digits
    });

    it('parses negated named class', () => {
      const ast = parse('[^[:c:]]{2}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.negated).toBe(true);
      expect(cc.chars).toHaveLength(15); // 5 vowels + 10 digits
    });
  });

  describe('grouping', () => {
    it('parses simple group', () => {
      const ast = parse('car(s).com');
      expect(ast.labels[0].elements[1].primary.type).toBe('group');
    });

    it('parses group with repetition', () => {
      const ast = parse('(ab){2,3}.com');
      const group = ast.labels[0].elements[0].primary as any;
      expect(group.type).toBe('group');
      expect(group.repetitionMin).toBe(2);
      expect(group.repetitionMax).toBe(3);
    });

    it('rejects empty group', () => {
      expect(() => parse('car().com')).toThrow(ParseError);
    });
  });

  describe('optional operator', () => {
    it('parses optional group', () => {
      const ast = parse('car(s)?.com');
      expect(ast.labels[0].elements[1].optional).toBe(true);
    });

    it('parses optional alternation', () => {
      const ast = parse('({fast,smart})?car.com');
      expect(ast.labels[0].elements[0].optional).toBe(true);
    });
  });

  describe('document parsing', () => {
    it('parses variable definition', () => {
      const { lines } = prepareDocument('@tlds = {com,net}\nexample.@tlds');
      const doc = parseDocument(lines);
      expect(doc.variables).toHaveLength(1);
      expect(doc.variables[0].name).toBe('tlds');
      expect(doc.expressions).toHaveLength(1);
    });

    it('parses multiple expressions', () => {
      const { lines } = prepareDocument('a.com\nb.com');
      const doc = parseDocument(lines);
      expect(doc.expressions).toHaveLength(2);
    });

    it('rejects undefined variable', () => {
      const { lines } = prepareDocument('example.@undefined');
      expect(() => parseDocument(lines)).toThrow(ParseError);
    });

    it('rejects variable redefinition', () => {
      const { lines } = prepareDocument('@a = {com,net}\n@a = {org,io}');
      expect(() => parseDocument(lines)).toThrow(ParseError);
    });

    it('allows variable referencing previous variable', () => {
      const { lines } = prepareDocument('@a = {com,net}\n@b = @a\nexample.@b');
      expect(() => parseDocument(lines)).not.toThrow();
    });

    it('allows hyphens in the interior of a variable name', () => {
      const { lines } = prepareDocument('@my-var = {com,net}\nexample.@my-var');
      const doc = parseDocument(lines);
      expect(doc.variables[0].name).toBe('my-var');
    });

    it('rejects variable definition starting with a hyphen', () => {
      const { lines } = prepareDocument('@-foo = bar\nexample.com');
      expect(() => parseDocument(lines)).toThrow(ParseError);
    });

    it('rejects variable definition ending with a hyphen', () => {
      const { lines } = prepareDocument('@foo- = bar\nexample.com');
      expect(() => parseDocument(lines)).toThrow(ParseError);
    });

    it('does not let a trailing hyphen be absorbed into a variable reference name', () => {
      const { lines } = prepareDocument('@prefix = foo\n@postfix = bar\n@prefix-@postfix.com');
      const doc = parseDocument(lines);
      const label = doc.expressions[0].labels[0];
      expect(label.elements[0].primary).toEqual({ type: 'literal', value: 'foo-bar' });
    });
  });

  describe('repetition vs alternation disambiguation', () => {
    it('charclass followed by alternation', () => {
      const ast = parse('[ab]{cd,ef}.com');
      const label = ast.labels[0];
      // [ab] should be charclass with default {1}, {cd,ef} should be alternation
      expect(label.elements[0].primary.type).toBe('charclass');
      const cc = label.elements[0].primary as any;
      expect(cc.repetitionMin).toBe(1);
      expect(cc.repetitionMax).toBe(1);
      expect(label.elements[1].primary.type).toBe('alternation');
    });

    it('group followed by alternation', () => {
      const ast = parse('(ab){cd,ef}.com');
      const label = ast.labels[0];
      // (ab) should be group with default {1}, {cd,ef} should be alternation
      expect(label.elements[0].primary.type).toBe('group');
      const grp = label.elements[0].primary as any;
      expect(grp.repetitionMin).toBe(1);
      expect(grp.repetitionMax).toBe(1);
      expect(label.elements[1].primary.type).toBe('alternation');
    });

    it('charclass with repetition followed by alternation', () => {
      const ast = parse('[ab]{2}{cd,ef}.com');
      const label = ast.labels[0];
      // [ab]{2} should be charclass with rep {2}, {cd,ef} should be alternation
      const cc = label.elements[0].primary as any;
      expect(cc.type).toBe('charclass');
      expect(cc.repetitionMin).toBe(2);
      expect(cc.repetitionMax).toBe(2);
      expect(label.elements[1].primary.type).toBe('alternation');
    });

    it('group with repetition followed by alternation', () => {
      const ast = parse('(ab){2}{cd,ef}.com');
      const label = ast.labels[0];
      // (ab){2} should be group with rep {2}, {cd,ef} should be alternation
      const grp = label.elements[0].primary as any;
      expect(grp.type).toBe('group');
      expect(grp.repetitionMin).toBe(2);
      expect(grp.repetitionMax).toBe(2);
      expect(label.elements[1].primary.type).toBe('alternation');
    });

    it('charclass followed by digits-only repetition', () => {
      const ast = parse('[ab]{3}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      // {3} should be consumed as repetition, not alternation
      expect(cc.type).toBe('charclass');
      expect(cc.repetitionMin).toBe(3);
      expect(cc.repetitionMax).toBe(3);
      expect(ast.labels[0].elements).toHaveLength(1);
    });

    it('charclass followed by range repetition', () => {
      const ast = parse('[ab]{2,4}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.repetitionMin).toBe(2);
      expect(cc.repetitionMax).toBe(4);
      expect(ast.labels[0].elements).toHaveLength(1);
    });
  });

  describe('standalone named classes', () => {
    it('parses [:v:] as charclass with vowel chars and default repetition', () => {
      const ast = parse('[:v:].com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.type).toBe('charclass');
      expect(cc.chars).toEqual(['a', 'e', 'i', 'o', 'u']);
      expect(cc.negated).toBe(false);
      expect(cc.repetitionMin).toBe(1);
      expect(cc.repetitionMax).toBe(1);
    });

    it('parses [:c:] as charclass with 21 consonant chars', () => {
      const ast = parse('[:c:].com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.type).toBe('charclass');
      expect(cc.chars).toHaveLength(21);
      expect(cc.negated).toBe(false);
      expect(cc.repetitionMin).toBe(1);
      expect(cc.repetitionMax).toBe(1);
    });

    it('supports explicit fixed repetition', () => {
      const ast = parse('[:c:]{3}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.type).toBe('charclass');
      expect(cc.repetitionMin).toBe(3);
      expect(cc.repetitionMax).toBe(3);
    });

    it('supports range repetition', () => {
      const ast = parse('[:v:]{2,4}.com');
      const cc = ast.labels[0].elements[0].primary as any;
      expect(cc.repetitionMin).toBe(2);
      expect(cc.repetitionMax).toBe(4);
    });

    it('supports optional operator', () => {
      const ast = parse('pre[:v:]?.com');
      const el = ast.labels[0].elements[1];
      expect(el.optional).toBe(true);
      expect(el.primary.type).toBe('charclass');
    });

    it('parses a sequence of standalone named classes', () => {
      const ast = parse('[:c:][:v:][:c:].ai');
      const label = ast.labels[0];
      expect(label.elements).toHaveLength(3);
      expect(label.elements[0].primary.type).toBe('charclass');
      expect(label.elements[1].primary.type).toBe('charclass');
      expect(label.elements[2].primary.type).toBe('charclass');
    });

    it('mixes with surrounding literals', () => {
      const ast = parse('pre[:v:]suf.com');
      const label = ast.labels[0];
      expect(label.elements[0].primary.type).toBe('literal');
      expect(label.elements[1].primary.type).toBe('charclass');
      expect(label.elements[2].primary.type).toBe('literal');
    });

    it('produces the same char set as the equivalent bracket form', () => {
      const standalone = parse('[:v:].com');
      const bracket = parse('[[:v:]].com');
      const ccS = standalone.labels[0].elements[0].primary as any;
      const ccB = bracket.labels[0].elements[0].primary as any;
      expect(ccS.chars).toEqual(ccB.chars);
    });

    it('works in variable definitions', () => {
      const { lines } = prepareDocument('@v = [:v:]\n@v.com');
      expect(() => parseDocument(lines)).not.toThrow();
    });

    it('spec example 11.8: standalone CVC form parses without error', () => {
      expect(() => parse('[:c:][:v:][:c:].ai')).not.toThrow();
    });

    it('rejects unknown named class', () => {
      expect(() => parse('[:x:].com')).toThrow(ParseError);
    });

    it('rejects malformed named class (missing closing :])', () => {
      expect(() => parse('[:v.com')).toThrow(ParseError);
    });

    it('rejects standalone named class as sole optional element (empty label)', () => {
      expect(() => parse('[:v:]?.com')).toThrow(ParseError);
    });
  });

  describe('spec examples (Section 11)', () => {
    it('11.1 literal', () => {
      expect(() => parse('example.com')).not.toThrow();
    });

    it('11.2 alternation', () => {
      expect(() => parse('{car,bike}.com')).not.toThrow();
    });

    it('11.3 character class with default repetition', () => {
      expect(() => parse('[a-z].ai')).not.toThrow();
    });

    it('11.4 character class with range', () => {
      expect(() => parse('[a-z]{3,4}.ai')).not.toThrow();
    });

    it('11.5 negated character class', () => {
      expect(() => parse('[^aeiou]{3}.com')).not.toThrow();
    });

    it('11.6 grouping and optional', () => {
      expect(() => parse('car(s)?.com')).not.toThrow();
    });

    it('11.7 group repetition', () => {
      expect(() => parse('(ab){2,3}.com')).not.toThrow();
    });

    it('11.8 named character classes', () => {
      expect(() => parse('[[:c:]][[:v:]][[:c:]].ai')).not.toThrow();
    });

    it('11.9 mixed named and range classes', () => {
      expect(() => parse('[[:c:]0-9]{2}.io')).not.toThrow();
    });

    it('11.10 negated named character class', () => {
      expect(() => parse('[^[:c:]]{2}.io')).not.toThrow();
    });

    it('11.11 nested alternation', () => {
      expect(() => parse('{smart{car,bike},fast{boat,plane}}.com')).not.toThrow();
    });
  });

  describe('preserveVarRefs', () => {
    const run = (src: string, preserve = true) => {
      const { lines, lineNumbers } = prepareDocument(src);
      return parseDocument(lines, lineNumbers, { preserveVarRefs: preserve });
    };

    it('substitutes variable text by default', () => {
      const { lines } = prepareDocument('@adj = {fast,smart}\n@adj.com');
      const doc = parseDocument(lines);
      expect(doc.expressions[0].labels[0].elements[0].primary.type).toBe('alternation');
    });

    it('keeps variable references when asked', () => {
      const doc = run('@adj = {fast,smart}\n@adj.com');
      const primary = doc.expressions[0].labels[0].elements[0].primary;
      expect(primary.type).toBe('varref');
      expect(primary).toMatchObject({ name: 'adj' });
    });

    it('keeps references nested inside a variable definition', () => {
      const doc = run('@b = {x,y}\n@c = {1,2}\n@a = @b@c\n@a.com');
      expect(doc.variables[2].elements.map(e => e.primary.type)).toEqual(['varref', 'varref']);
      expect(doc.expressions[0].labels[0].elements[0].primary.type).toBe('varref');
    });

    it('still rejects undefined variables', () => {
      expect(() => run('@q.com')).toThrow(/Undefined variable @q/);
    });

    it('still rejects redefinition', () => {
      expect(() => run('@a = x\n@a = y\n@a.com')).toThrow(/already defined/);
    });

    it('still rejects forward references', () => {
      expect(() => run('@a = @b\n@b = x\n@a.com')).toThrow(/Undefined variable @b/);
    });

    describe('empty-label rule resolves through references', () => {
      it('rejects an all-optional variable at the point of use', () => {
        expect(() => run('@x = (a)?\n@x.com')).toThrow(
          /Label must produce at least one character/,
        );
      });

      it('accepts the definition on its own - it fails only when used', () => {
        expect(() => run('@x = (a)?')).not.toThrow();
      });

      it('rejects through a chain of references', () => {
        expect(() => run('@x = (a)?\n@y = @x\n@y.com')).toThrow(
          /Label must produce at least one character/,
        );
      });

      it('accepts an optional reference beside a non-optional element', () => {
        expect(() => run('@x = (a)?\nb@x.com')).not.toThrow();
      });

      it('reports the same line and position as substituted mode', () => {
        const grab = (preserve: boolean) => {
          try {
            run('@x = (a)?\n@x.com', preserve);
          } catch (e) {
            const err = e as ParseError;
            return { line: err.line, position: err.position };
          }
          throw new Error('expected a ParseError');
        };
        expect(grab(true)).toEqual(grab(false));
      });
    });
  });
});
