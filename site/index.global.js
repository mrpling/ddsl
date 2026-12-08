"use strict";
var DDSL = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/index.ts
  var index_exports = {};
  __export(index_exports, {
    ExpansionError: () => ExpansionError,
    ParseError: () => ParseError,
    clearVariables: () => clearVariables,
    ddsl: () => ddsl,
    ddslDocument: () => ddslDocument,
    documentExpansionSize: () => documentExpansionSize,
    expand: () => expand,
    expandDocument: () => expandDocument,
    expandDocumentWithParts: () => expandDocumentWithParts,
    expandWithParts: () => expandWithParts,
    expansionSize: () => expansionSize,
    parse: () => parse,
    parseDocument: () => parseDocument,
    prepare: () => prepare,
    prepareDocument: () => prepareDocument,
    preview: () => preview,
    previewDocument: () => previewDocument,
    setVariables: () => setVariables
  });

  // src/parser.ts
  var ParseError = class extends Error {
    constructor(message, position, line) {
      super(
        line !== void 0 ? `Parse error at line ${line} position ${position}: ${message}` : `Parse error at position ${position}: ${message}`
      );
      this.position = position;
      this.line = line;
      this.name = "ParseError";
      this.rawMessage = message;
    }
  };
  var LETTER = /^[a-z]$/;
  var DIGIT = /^[0-9]$/;
  var VOWELS = ["a", "e", "i", "o", "u"];
  var CONSONANTS = ["b", "c", "d", "f", "g", "h", "j", "k", "l", "m", "n", "p", "q", "r", "s", "t", "v", "w", "x", "y", "z"];
  var UNIVERSE = [..."abcdefghijklmnopqrstuvwxyz0123456789"];
  function isLetter(ch) {
    return LETTER.test(ch);
  }
  function isDigit(ch) {
    return DIGIT.test(ch);
  }
  function isLiteralChar(ch) {
    return isLetter(ch) || isDigit(ch) || ch === "-";
  }
  function isVarNameChar(ch) {
    return isLetter(ch) || isDigit(ch) || ch === "-";
  }
  function scanVariableName(str, start) {
    if (str[start] === "-") {
      throw new ParseError("Variable names cannot start with a hyphen", start);
    }
    let end = start;
    while (end < str.length && isVarNameChar(str[end])) {
      end++;
    }
    while (end > start && str[end - 1] === "-") {
      end--;
    }
    return { name: str.slice(start, end), end };
  }
  function expandRange(start, end) {
    const s = start.charCodeAt(0);
    const e = end.charCodeAt(0);
    if (s > e) {
      throw new Error(`Invalid range: ${start}-${end}`);
    }
    const result = [];
    for (let i = s; i <= e; i++) {
      result.push(String.fromCharCode(i));
    }
    return result;
  }
  function prepare(input) {
    return input.replace(/\s+/g, "");
  }
  function prepareDocument(input) {
    const lines = [];
    const lineNumbers = [];
    input.split("\n").forEach((raw, i) => {
      const commentIdx = raw.indexOf("#");
      const withoutComment = commentIdx !== -1 ? raw.slice(0, commentIdx) : raw;
      const text = prepare(withoutComment).toLowerCase();
      if (text.length > 0) {
        lines.push(text);
        lineNumbers.push(i + 1);
      }
    });
    return { lines, lineNumbers };
  }
  function canProduceEmpty(elements, varElements) {
    return elements.every((el) => {
      if (el.optional) return true;
      const p = el.primary;
      if (p.type === "charclass" && p.repetitionMin === 0) return true;
      if (p.type === "group") {
        if (p.repetitionMin === 0) return true;
        return canProduceEmpty(p.elements, varElements);
      }
      if (p.type === "alternation") {
        return p.options.some((opt) => canProduceEmpty(opt, varElements));
      }
      if (p.type === "varref") {
        const target = varElements.get(p.name);
        return target !== void 0 && canProduceEmpty(target, varElements);
      }
      return false;
    });
  }
  function substituteVariables(line, varStrings) {
    let result = "";
    let i = 0;
    while (i < line.length) {
      const ch = line[i];
      if (ch !== "@") {
        result += ch;
        i++;
        continue;
      }
      i++;
      const scanned = scanVariableName(line, i);
      const name = scanned.name;
      i = scanned.end;
      if (name.length === 0) {
        throw new ParseError("Empty variable name", i);
      }
      const value = varStrings.get(name);
      if (value === void 0) {
        throw new ParseError(`Undefined variable @${name}`, i);
      }
      result += value;
    }
    return result;
  }
  function parseDocument(lines, lineNumbers, options) {
    const preserve = options?.preserveVarRefs === true;
    const variables = [];
    const expressions = [];
    const varStrings = /* @__PURE__ */ new Map();
    const varElements = /* @__PURE__ */ new Map();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let positionOffset = 0;
      try {
        if (line.startsWith("@")) {
          const eqIdx = line.indexOf("=");
          if (eqIdx === -1) {
            const source = preserve ? line : substituteVariables(line, varStrings);
            const domain = parseExpression(source, varElements);
            expressions.push(domain);
          } else {
            const name = line.slice(1, eqIdx).trim().toLowerCase();
            const rawValue = line.slice(eqIdx + 1);
            const value = rawValue.trim();
            positionOffset = eqIdx + 1 + (rawValue.length - rawValue.trimStart().length);
            if (name.length === 0) {
              throw new ParseError("Empty variable name", 0);
            }
            if (name.startsWith("-") || name.endsWith("-")) {
              throw new ParseError("Variable names cannot start or end with a hyphen", 0);
            }
            if (varStrings.has(name)) {
              throw new ParseError(`Variable @${name} is already defined`, 0);
            }
            const source = preserve ? value : substituteVariables(value, varStrings);
            if (source.length === 0) {
              throw new ParseError("Empty variable definition", 0);
            }
            const elements = parseSequenceString(source, varElements);
            varStrings.set(name, source);
            if (preserve) {
              varElements.set(name, elements);
            }
            variables.push({ type: "vardef", name, elements });
          }
        } else {
          const source = preserve ? line : substituteVariables(line, varStrings);
          const domain = parseExpression(source, varElements);
          expressions.push(domain);
        }
      } catch (e) {
        if (e instanceof ParseError && e.line === void 0) {
          throw new ParseError(e.rawMessage, e.position + positionOffset, lineNumbers?.[i]);
        }
        throw e;
      }
    }
    return { type: "document", variables, expressions };
  }
  function parseSequenceString(input, varMap) {
    const src = input.toLowerCase();
    if (/\s/.test(src)) {
      const pos2 = src.search(/\s/);
      throw new ParseError("Whitespace is not permitted", pos2);
    }
    let pos = 0;
    function peek() {
      return src[pos];
    }
    function advance() {
      return src[pos++];
    }
    function isRepetitionAhead() {
      if (src[pos] !== "{") return false;
      let i = pos + 1;
      if (i >= src.length || !isDigit(src[i])) return false;
      while (i < src.length && isDigit(src[i])) i++;
      if (i >= src.length) return false;
      if (src[i] === "}") return true;
      if (src[i] !== ",") return false;
      i++;
      if (i >= src.length || !isDigit(src[i])) return false;
      while (i < src.length && isDigit(src[i])) i++;
      return i < src.length && src[i] === "}";
    }
    const elements = parseSequenceInner();
    if (pos < src.length) {
      throw new ParseError(`Unexpected character '${src[pos]}'`, pos);
    }
    return elements;
    function parseSequenceInner() {
      const elements2 = [];
      while (pos < src.length) {
        const ch = peek();
        if (ch === "." || ch === "," || ch === ")" || ch === "}") {
          break;
        }
        elements2.push(parseElement());
      }
      return elements2;
    }
    function parseElement() {
      const primary = parsePrimary();
      let optional = false;
      if (peek() === "?") {
        advance();
        optional = true;
      }
      return { primary, optional };
    }
    function parsePrimary() {
      const ch = peek();
      if (ch === "[") {
        if (pos + 1 < src.length && src[pos + 1] === ":") {
          return parseStandaloneNamedClass();
        }
        return parseCharClass();
      }
      if (ch === "{") {
        return parseAlternation();
      }
      if (ch === "(") {
        return parseGroup();
      }
      if (ch === "@") {
        return parseVarRef();
      }
      if (ch !== void 0 && isLiteralChar(ch)) {
        return parseLiteral();
      }
      throw new ParseError(`Unexpected character '${ch}'`, pos);
    }
    function parseLiteral() {
      let value = "";
      while (pos < src.length) {
        const ch = peek();
        if (isLiteralChar(ch)) {
          value += advance();
        } else {
          break;
        }
      }
      return { type: "literal", value };
    }
    function parseVarRef() {
      advance();
      const scanned = scanVariableName(src, pos);
      const name = scanned.name;
      pos = scanned.end;
      if (name.length === 0) {
        throw new ParseError("Empty variable name", pos);
      }
      if (!varMap.has(name)) {
        throw new ParseError(`Undefined variable @${name}`, pos);
      }
      return { type: "varref", name };
    }
    function parseStandaloneNamedClass() {
      const start = pos;
      advance();
      advance();
      let className = "";
      while (pos < src.length && peek() !== ":") {
        className += advance();
      }
      if (peek() !== ":" || src[pos + 1] !== "]") {
        throw new ParseError("Invalid named class syntax", pos);
      }
      advance();
      advance();
      let chars;
      if (className === "v") {
        chars = [...VOWELS];
      } else if (className === "c") {
        chars = [...CONSONANTS];
      } else {
        throw new ParseError(`Unknown named class [:${className}:]`, start);
      }
      chars.sort();
      let repetitionMin = 1;
      let repetitionMax = 1;
      if (isRepetitionAhead()) {
        const rep = parseRepetition();
        repetitionMin = rep.min;
        repetitionMax = rep.max;
      }
      return { type: "charclass", chars, negated: false, repetitionMin, repetitionMax };
    }
    function parseGroup() {
      const start = pos;
      advance();
      const elements2 = parseSequenceInner();
      if (elements2.length === 0) {
        throw new ParseError("Empty group", start);
      }
      if (peek() !== ")") {
        throw new ParseError(`Expected ')' but found ${peek() ?? "end of input"}`, pos);
      }
      advance();
      let repetitionMin = 1;
      let repetitionMax = 1;
      if (isRepetitionAhead()) {
        const rep = parseRepetition();
        repetitionMin = rep.min;
        repetitionMax = rep.max;
      }
      return { type: "group", elements: elements2, repetitionMin, repetitionMax };
    }
    function parseAlternation() {
      const start = pos;
      advance();
      const options = [];
      const firstSeq = parseSequenceInner();
      if (firstSeq.length === 0) {
        throw new ParseError("Empty alternation item", pos);
      }
      options.push(firstSeq);
      while (peek() === ",") {
        advance();
        const seq = parseSequenceInner();
        if (seq.length === 0) {
          throw new ParseError("Empty alternation item", pos);
        }
        options.push(seq);
      }
      if (peek() !== "}") {
        throw new ParseError(`Expected '}' but found ${peek() ?? "end of input"}`, pos);
      }
      advance();
      if (options.length < 1) {
        throw new ParseError("Alternation must have at least one option", start);
      }
      return { type: "alternation", options };
    }
    function parseCharClass() {
      const start = pos;
      advance();
      let negated = false;
      if (peek() === "^") {
        negated = true;
        advance();
      }
      const charSet = /* @__PURE__ */ new Set();
      if (peek() === "]") {
        throw new ParseError("Empty character class", pos);
      }
      while (pos < src.length && peek() !== "]") {
        if (peek() === "[" && pos + 1 < src.length && src[pos + 1] === ":") {
          advance();
          advance();
          let className = "";
          while (pos < src.length && peek() !== ":") {
            className += advance();
          }
          if (peek() !== ":" || src[pos + 1] !== "]") {
            throw new ParseError("Invalid named class syntax", pos);
          }
          advance();
          advance();
          if (className === "v") {
            VOWELS.forEach((c) => charSet.add(c));
          } else if (className === "c") {
            CONSONANTS.forEach((c) => charSet.add(c));
          } else {
            throw new ParseError(`Unknown named class [:${className}:]`, start);
          }
          continue;
        }
        const ch = advance();
        if (!isLetter(ch) && !isDigit(ch)) {
          throw new ParseError(`Invalid character in character class: '${ch}'`, pos - 1);
        }
        if (peek() === "-" && pos + 1 < src.length && src[pos + 1] !== "]") {
          advance();
          const end = advance();
          if (isLetter(ch) && isLetter(end)) {
            for (const c of expandRange(ch, end)) {
              charSet.add(c);
            }
          } else if (isDigit(ch) && isDigit(end)) {
            for (const c of expandRange(ch, end)) {
              charSet.add(c);
            }
          } else {
            throw new ParseError(`Invalid range: '${ch}-${end}'`, start);
          }
        } else {
          charSet.add(ch);
        }
      }
      if (peek() !== "]") {
        throw new ParseError("Unterminated character class", start);
      }
      advance();
      let chars;
      if (negated) {
        chars = UNIVERSE.filter((c) => !charSet.has(c));
      } else {
        chars = Array.from(charSet);
      }
      chars.sort();
      let repetitionMin = 1;
      let repetitionMax = 1;
      if (isRepetitionAhead()) {
        const rep = parseRepetition();
        repetitionMin = rep.min;
        repetitionMax = rep.max;
      }
      return { type: "charclass", chars, negated, repetitionMin, repetitionMax };
    }
    function parseRepetition() {
      const start = pos;
      advance();
      let numStr = "";
      while (pos < src.length && peek() !== "}" && peek() !== ",") {
        const ch = advance();
        if (!isDigit(ch)) {
          throw new ParseError(`Expected digit in repetition, got '${ch}'`, pos - 1);
        }
        numStr += ch;
      }
      if (numStr.length === 0) {
        throw new ParseError("Empty repetition count", pos);
      }
      let min = parseInt(numStr, 10);
      let max = min;
      if (peek() === ",") {
        advance();
        let maxStr = "";
        while (pos < src.length && peek() !== "}") {
          const ch = advance();
          if (!isDigit(ch)) {
            throw new ParseError(`Expected digit in repetition max, got '${ch}'`, pos - 1);
          }
          maxStr += ch;
        }
        if (maxStr.length === 0) {
          throw new ParseError("Empty repetition max", pos);
        }
        max = parseInt(maxStr, 10);
      }
      if (peek() !== "}") {
        throw new ParseError("Unterminated repetition", start);
      }
      advance();
      if (min > max) {
        throw new ParseError(`Invalid repetition range: min (${min}) > max (${max})`, start);
      }
      return { min, max };
    }
  }
  function parseExpression(input, varMap) {
    const src = input.toLowerCase();
    if (src.length === 0) {
      throw new ParseError("Empty expression", 0);
    }
    if (/\s/.test(src)) {
      const pos2 = src.search(/\s/);
      throw new ParseError("Whitespace is not permitted", pos2);
    }
    let pos = 0;
    function peek() {
      return src[pos];
    }
    function advance() {
      return src[pos++];
    }
    function isRepetitionAhead() {
      if (src[pos] !== "{") return false;
      let i = pos + 1;
      if (i >= src.length || !isDigit(src[i])) return false;
      while (i < src.length && isDigit(src[i])) i++;
      if (i >= src.length) return false;
      if (src[i] === "}") return true;
      if (src[i] !== ",") return false;
      i++;
      if (i >= src.length || !isDigit(src[i])) return false;
      while (i < src.length && isDigit(src[i])) i++;
      return i < src.length && src[i] === "}";
    }
    function parseDomain() {
      const labels = [];
      labels.push(parseLabel());
      while (pos < src.length && peek() === ".") {
        advance();
        labels.push(parseLabel());
      }
      return { type: "domain", labels };
    }
    function parseLabel() {
      const startPos = pos;
      if (pos >= src.length || peek() === ".") {
        throw new ParseError("Empty label", pos);
      }
      const elements = parseSequence();
      if (elements.length === 0) {
        throw new ParseError("Empty label", startPos);
      }
      if (canProduceEmpty(elements, varMap)) {
        throw new ParseError(
          "Label must produce at least one character in every expansion branch",
          startPos
        );
      }
      return { type: "label", elements };
    }
    function parseSequence() {
      const elements = [];
      while (pos < src.length) {
        const ch = peek();
        if (ch === "." || ch === "," || ch === ")" || ch === "}") {
          break;
        }
        elements.push(parseElement());
      }
      return elements;
    }
    function parseElement() {
      const primary = parsePrimary();
      let optional = false;
      if (peek() === "?") {
        advance();
        optional = true;
      }
      return { primary, optional };
    }
    function parsePrimary() {
      const ch = peek();
      if (ch === "[") {
        if (pos + 1 < src.length && src[pos + 1] === ":") {
          return parseStandaloneNamedClass();
        }
        return parseCharClass();
      }
      if (ch === "{") {
        return parseAlternation();
      }
      if (ch === "(") {
        return parseGroup();
      }
      if (ch === "@") {
        return parseVarRef();
      }
      if (ch !== void 0 && isLiteralChar(ch)) {
        return parseLiteral();
      }
      throw new ParseError(`Unexpected character '${ch}'`, pos);
    }
    function parseLiteral() {
      let value = "";
      while (pos < src.length) {
        const ch = peek();
        if (isLiteralChar(ch)) {
          value += advance();
        } else {
          break;
        }
      }
      return { type: "literal", value };
    }
    function parseVarRef() {
      advance();
      const scanned = scanVariableName(src, pos);
      const name = scanned.name;
      pos = scanned.end;
      if (name.length === 0) {
        throw new ParseError("Empty variable name", pos);
      }
      if (!varMap.has(name)) {
        throw new ParseError(`Undefined variable @${name}`, pos);
      }
      return { type: "varref", name };
    }
    function parseStandaloneNamedClass() {
      const start = pos;
      advance();
      advance();
      let className = "";
      while (pos < src.length && peek() !== ":") {
        className += advance();
      }
      if (peek() !== ":" || src[pos + 1] !== "]") {
        throw new ParseError("Invalid named class syntax", pos);
      }
      advance();
      advance();
      let chars;
      if (className === "v") {
        chars = [...VOWELS];
      } else if (className === "c") {
        chars = [...CONSONANTS];
      } else {
        throw new ParseError(`Unknown named class [:${className}:]`, start);
      }
      chars.sort();
      let repetitionMin = 1;
      let repetitionMax = 1;
      if (isRepetitionAhead()) {
        const rep = parseRepetition();
        repetitionMin = rep.min;
        repetitionMax = rep.max;
      }
      return { type: "charclass", chars, negated: false, repetitionMin, repetitionMax };
    }
    function parseGroup() {
      const start = pos;
      advance();
      const elements = parseSequence();
      if (elements.length === 0) {
        throw new ParseError("Empty group", start);
      }
      if (peek() !== ")") {
        throw new ParseError(`Expected ')' but found ${peek() ?? "end of input"}`, pos);
      }
      advance();
      let repetitionMin = 1;
      let repetitionMax = 1;
      if (isRepetitionAhead()) {
        const rep = parseRepetition();
        repetitionMin = rep.min;
        repetitionMax = rep.max;
      }
      return { type: "group", elements, repetitionMin, repetitionMax };
    }
    function parseAlternation() {
      const start = pos;
      advance();
      const options = [];
      const firstSeq = parseSequence();
      if (firstSeq.length === 0) {
        throw new ParseError("Empty alternation item", pos);
      }
      options.push(firstSeq);
      while (peek() === ",") {
        advance();
        const seq = parseSequence();
        if (seq.length === 0) {
          throw new ParseError("Empty alternation item", pos);
        }
        options.push(seq);
      }
      if (peek() !== "}") {
        throw new ParseError(`Expected '}' but found ${peek() ?? "end of input"}`, pos);
      }
      advance();
      if (options.length < 1) {
        throw new ParseError("Alternation must have at least one option", start);
      }
      return { type: "alternation", options };
    }
    function parseCharClass() {
      const start = pos;
      advance();
      let negated = false;
      if (peek() === "^") {
        negated = true;
        advance();
      }
      const charSet = /* @__PURE__ */ new Set();
      if (peek() === "]") {
        throw new ParseError("Empty character class", pos);
      }
      while (pos < src.length && peek() !== "]") {
        if (peek() === "[" && pos + 1 < src.length && src[pos + 1] === ":") {
          advance();
          advance();
          let className = "";
          while (pos < src.length && peek() !== ":") {
            className += advance();
          }
          if (peek() !== ":" || src[pos + 1] !== "]") {
            throw new ParseError("Invalid named class syntax", pos);
          }
          advance();
          advance();
          if (className === "v") {
            VOWELS.forEach((c) => charSet.add(c));
          } else if (className === "c") {
            CONSONANTS.forEach((c) => charSet.add(c));
          } else {
            throw new ParseError(`Unknown named class [:${className}:]`, start);
          }
          continue;
        }
        const ch = advance();
        if (!isLetter(ch) && !isDigit(ch)) {
          throw new ParseError(`Invalid character in character class: '${ch}'`, pos - 1);
        }
        if (peek() === "-" && pos + 1 < src.length && src[pos + 1] !== "]") {
          advance();
          const end = advance();
          if (isLetter(ch) && isLetter(end)) {
            for (const c of expandRange(ch, end)) {
              charSet.add(c);
            }
          } else if (isDigit(ch) && isDigit(end)) {
            for (const c of expandRange(ch, end)) {
              charSet.add(c);
            }
          } else {
            throw new ParseError(`Invalid range: '${ch}-${end}'`, start);
          }
        } else {
          charSet.add(ch);
        }
      }
      if (peek() !== "]") {
        throw new ParseError("Unterminated character class", start);
      }
      advance();
      let chars;
      if (negated) {
        chars = UNIVERSE.filter((c) => !charSet.has(c));
      } else {
        chars = Array.from(charSet);
      }
      chars.sort();
      let repetitionMin = 1;
      let repetitionMax = 1;
      if (isRepetitionAhead()) {
        const rep = parseRepetition();
        repetitionMin = rep.min;
        repetitionMax = rep.max;
      }
      return { type: "charclass", chars, negated, repetitionMin, repetitionMax };
    }
    function parseRepetition() {
      const start = pos;
      advance();
      let numStr = "";
      while (pos < src.length && peek() !== "}" && peek() !== ",") {
        const ch = advance();
        if (!isDigit(ch)) {
          throw new ParseError(`Expected digit in repetition, got '${ch}'`, pos - 1);
        }
        numStr += ch;
      }
      if (numStr.length === 0) {
        throw new ParseError("Empty repetition count", pos);
      }
      let min = parseInt(numStr, 10);
      let max = min;
      if (peek() === ",") {
        advance();
        let maxStr = "";
        while (pos < src.length && peek() !== "}") {
          const ch = advance();
          if (!isDigit(ch)) {
            throw new ParseError(`Expected digit in repetition max, got '${ch}'`, pos - 1);
          }
          maxStr += ch;
        }
        if (maxStr.length === 0) {
          throw new ParseError("Empty repetition max", pos);
        }
        max = parseInt(maxStr, 10);
      }
      if (peek() !== "}") {
        throw new ParseError("Unterminated repetition", start);
      }
      advance();
      if (min > max) {
        throw new ParseError(`Invalid repetition range: min (${min}) > max (${max})`, start);
      }
      return { min, max };
    }
    const ast = parseDomain();
    if (pos < src.length) {
      throw new ParseError(`Unexpected character '${src[pos]}'`, pos);
    }
    return ast;
  }
  function parse(input) {
    return parseExpression(input, /* @__PURE__ */ new Map());
  }

  // src/expander.ts
  var ExpansionError = class extends Error {
    constructor(message) {
      super(message);
      this.name = "ExpansionError";
    }
  };
  var DEFAULT_MAX_EXPANSION = 1e6;
  var variableMap = /* @__PURE__ */ new Map();
  function setVariables(variables) {
    variableMap = /* @__PURE__ */ new Map();
    for (const v of variables) {
      variableMap.set(v.name, v.elements);
    }
    resetSizeCaches();
  }
  function clearVariables() {
    variableMap = /* @__PURE__ */ new Map();
    resetSizeCaches();
  }
  var seqSizeCache = /* @__PURE__ */ new WeakMap();
  var elementSizeCache = /* @__PURE__ */ new WeakMap();
  var primarySizeCache = /* @__PURE__ */ new WeakMap();
  function resetSizeCaches() {
    seqSizeCache = /* @__PURE__ */ new WeakMap();
    elementSizeCache = /* @__PURE__ */ new WeakMap();
    primarySizeCache = /* @__PURE__ */ new WeakMap();
  }
  function expansionSize(ast) {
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
  function documentExpansionSize(doc) {
    setVariables(doc.variables);
    try {
      return calcDocumentSize(doc);
    } finally {
      clearVariables();
    }
  }
  function calcDocumentSize(doc) {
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
  function labelExpansionSize(label) {
    return sequenceExpansionSize(label.elements);
  }
  function sequenceExpansionSize(elements) {
    const cached = seqSizeCache.get(elements);
    if (cached !== void 0) return cached;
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
  function elementExpansionSize(element) {
    const cached = elementSizeCache.get(element);
    if (cached !== void 0) return cached;
    const primarySize = primaryExpansionSize(element.primary);
    const size = element.optional ? primarySize + 1 : primarySize;
    elementSizeCache.set(element, size);
    return size;
  }
  function primaryExpansionSize(primary) {
    const cached = primarySizeCache.get(primary);
    if (cached !== void 0) return cached;
    const size = computePrimaryExpansionSize(primary);
    primarySizeCache.set(primary, size);
    return size;
  }
  function computePrimaryExpansionSize(primary) {
    switch (primary.type) {
      case "literal":
        return 1;
      case "alternation": {
        let total = 0;
        for (const option of primary.options) {
          total += sequenceExpansionSize(option);
          if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) {
            return Infinity;
          }
        }
        return total;
      }
      case "charclass": {
        let total = 0;
        for (let r = primary.repetitionMin; r <= primary.repetitionMax; r++) {
          total += Math.pow(primary.chars.length, r);
          if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) {
            return Infinity;
          }
        }
        return total;
      }
      case "group": {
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
      case "varref": {
        const varElements = variableMap.get(primary.name);
        if (!varElements) {
          return 0;
        }
        return sequenceExpansionSize(varElements);
      }
    }
  }
  function expand(ast, options) {
    const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;
    if (maxExpansion > 0 && maxExpansion !== Infinity) {
      const size = expansionSize(ast);
      if (size > maxExpansion) {
        throw new ExpansionError(
          `Expression would expand to ${size.toLocaleString()} domains, which exceeds the limit of ${maxExpansion.toLocaleString()}`
        );
      }
    }
    const labelSets = ast.labels.map(expandLabel);
    return [...new Set(cartesianProduct(labelSets).map((parts) => parts.join(".")))];
  }
  function expandDocument(doc, options) {
    const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;
    setVariables(doc.variables);
    try {
      if (maxExpansion > 0 && maxExpansion !== Infinity) {
        const size = calcDocumentSize(doc);
        if (size > maxExpansion) {
          throw new ExpansionError(
            `Document would expand to ${size.toLocaleString()} domains, which exceeds the limit of ${maxExpansion.toLocaleString()}`
          );
        }
      }
      const allDomains = /* @__PURE__ */ new Set();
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
  function preview(ast, limit, options) {
    const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;
    const seed = options?.seed;
    const offset = options?.offset ?? 0;
    const wantParts = options?.parts === true;
    const total = expansionSize(ast);
    if (maxExpansion > 0 && maxExpansion !== Infinity && total > maxExpansion) {
      throw new ExpansionError(
        `Expression would expand to ${total.toLocaleString()} domains, which exceeds the limit of ${maxExpansion.toLocaleString()}`
      );
    }
    const atIndex = (idx) => domainAtIndex(ast, idx);
    const plan = wantParts ? buildPartPlan(ast) : [];
    const rowAt = (idx) => ({
      expression: 0,
      parts: toParts(plan, domainValuesAtIndex(ast, idx))
    });
    if (seed !== void 0 && total > limit && Number.isFinite(total)) {
      const picked = sampleFromSpace(total, limit, seed, atIndex, offset);
      const result = {
        domains: picked.map((p) => p.domain),
        total,
        truncated: true,
        seed
      };
      if (offset > 0) result.offset = offset;
      if (wantParts) result.parts = picked.map((p) => rowAt(p.index));
      return result;
    }
    if (offset > 0) {
      const seen2 = /* @__PURE__ */ new Set();
      const rows = [];
      for (let i = offset; i < offset + limit && i < total; i++) {
        const domain = atIndex(i);
        if (seen2.has(domain)) continue;
        seen2.add(domain);
        if (wantParts) rows.push(rowAt(i));
      }
      const result = {
        domains: [...seen2],
        total,
        truncated: offset + limit < total,
        offset
      };
      if (wantParts) result.parts = rows;
      return result;
    }
    const seen = /* @__PURE__ */ new Set();
    if (wantParts) {
      const rows = [];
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
        parts: rows.slice(0, limit)
      };
    }
    const labelSets = ast.labels.map(expandLabel);
    for (const combo of cartesianProductGen(labelSets)) {
      seen.add(combo.join("."));
      if (seen.size > limit) break;
    }
    const truncated = seen.size > limit;
    const domains = [...seen].slice(0, limit);
    return { domains, total, truncated };
  }
  function previewDocument(doc, limit, options) {
    const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;
    const seed = options?.seed;
    const offset = options?.offset ?? 0;
    const wantParts = options?.parts === true;
    setVariables(doc.variables);
    try {
      const total = calcDocumentSize(doc);
      if (maxExpansion > 0 && maxExpansion !== Infinity && total > maxExpansion) {
        throw new ExpansionError(
          `Document would expand to ${total.toLocaleString()} domains, which exceeds the limit of ${maxExpansion.toLocaleString()}`
        );
      }
      const useSeeded = seed !== void 0 && total > limit && Number.isFinite(total);
      const useOffset = offset > 0 && Number.isFinite(total);
      if (useSeeded || useOffset) {
        const exprSizes = doc.expressions.map(expansionSize);
        const locate = (idx) => {
          let remaining = idx;
          for (let i = 0; i < doc.expressions.length; i++) {
            if (remaining < exprSizes[i]) return { expression: i, local: remaining };
            remaining -= exprSizes[i];
          }
          return { expression: -1, local: 0 };
        };
        const atIndex = (idx) => {
          const { expression, local } = locate(idx);
          return expression === -1 ? "" : domainAtIndex(doc.expressions[expression], local);
        };
        const plans = wantParts ? doc.expressions.map(buildPartPlan) : [];
        const rowAt = (idx) => {
          const { expression, local } = locate(idx);
          if (expression === -1) return { expression: -1, parts: [] };
          return {
            expression,
            parts: toParts(plans[expression], domainValuesAtIndex(doc.expressions[expression], local))
          };
        };
        if (useSeeded) {
          const picked = sampleFromSpace(total, limit, seed, atIndex, offset);
          const result3 = {
            domains: picked.map((p) => p.domain),
            total,
            truncated: true,
            seed
          };
          if (offset > 0) result3.offset = offset;
          if (wantParts) result3.parts = picked.map((p) => rowAt(p.index));
          return result3;
        }
        const seen = /* @__PURE__ */ new Set();
        const rows2 = [];
        for (let i = offset; i < offset + limit && i < total; i++) {
          const domain = atIndex(i);
          if (seen.has(domain)) continue;
          seen.add(domain);
          if (wantParts) rows2.push(rowAt(i));
        }
        const result2 = {
          domains: [...seen],
          total,
          truncated: offset + limit < total,
          offset
        };
        if (wantParts) result2.parts = rows2;
        return result2;
      }
      const allDomains = /* @__PURE__ */ new Set();
      const rows = [];
      for (let i = 0; i < doc.expressions.length; i++) {
        const result2 = preview(doc.expressions[i], limit + 1, {
          maxExpansion: Infinity,
          parts: wantParts
        });
        for (let k = 0; k < result2.domains.length; k++) {
          const domain = result2.domains[k];
          if (allDomains.has(domain)) continue;
          allDomains.add(domain);
          if (wantParts) rows.push({ expression: i, parts: result2.parts[k].parts });
        }
        if (allDomains.size > limit) break;
      }
      const truncated = allDomains.size > limit;
      const result = {
        domains: [...allDomains].slice(0, limit),
        total,
        truncated
      };
      if (wantParts) result.parts = rows.slice(0, limit);
      return result;
    } finally {
      clearVariables();
    }
  }
  function mulberry32(seed) {
    let s = seed >>> 0;
    return () => {
      s = s + 1831565813 >>> 0;
      let t = Math.imul(s ^ s >>> 15, 1 | s);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) >>> 0;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function domainAtIndex(ast, index) {
    const labels = ast.labels;
    const n = labels.length;
    if (n === 1) return labelAtIndex(labels[0], index % labelExpansionSize(labels[0]));
    const parts = new Array(n);
    let remaining = index;
    for (let i = n - 1; i >= 0; i--) {
      const size = labelExpansionSize(labels[i]);
      parts[i] = labelAtIndex(labels[i], remaining % size);
      remaining = Math.floor(remaining / size);
    }
    return parts.join(".");
  }
  function labelAtIndex(label, index) {
    return sequenceAtIndex(label.elements, index);
  }
  function sequenceAtIndex(elements, index) {
    const n = elements.length;
    if (n === 0) return "";
    if (n === 1) return elementAtIndex(elements[0], index % elementExpansionSize(elements[0]));
    const parts = new Array(n);
    let remaining = index;
    for (let i = n - 1; i >= 0; i--) {
      const size = elementExpansionSize(elements[i]);
      parts[i] = elementAtIndex(elements[i], remaining % size);
      remaining = Math.floor(remaining / size);
    }
    return parts.join("");
  }
  function elementAtIndex(element, index) {
    if (element.optional) {
      return index === 0 ? "" : primaryAtIndex(element.primary, index - 1);
    }
    return primaryAtIndex(element.primary, index);
  }
  function primaryAtIndex(primary, index) {
    switch (primary.type) {
      case "literal":
        return primary.value;
      case "charclass":
        return charClassAtIndex(primary.chars, primary.repetitionMin, primary.repetitionMax, index);
      case "alternation": {
        let remaining = index;
        for (const option of primary.options) {
          const size = sequenceExpansionSize(option);
          if (remaining < size) return sequenceAtIndex(option, remaining);
          remaining -= size;
        }
        return "";
      }
      case "group":
        return groupAtIndex(primary.elements, primary.repetitionMin, primary.repetitionMax, index);
      case "varref": {
        const varElements = variableMap.get(primary.name);
        if (!varElements) return "";
        return sequenceAtIndex(varElements, index);
      }
    }
  }
  function charClassAtIndex(chars, min, max, index) {
    let remaining = index;
    for (let rep = min; rep <= max; rep++) {
      const repSize = rep === 0 ? 1 : Math.pow(chars.length, rep);
      if (remaining < repSize) return charClassFixedAtIndex(chars, rep, remaining);
      remaining -= repSize;
    }
    return "";
  }
  function charClassFixedAtIndex(chars, rep, index) {
    if (rep === 0) return "";
    const C = chars.length;
    const parts = new Array(rep);
    let remaining = index;
    for (let i = rep - 1; i >= 0; i--) {
      parts[i] = chars[remaining % C];
      remaining = Math.floor(remaining / C);
    }
    return parts.join("");
  }
  function groupAtIndex(elements, min, max, index) {
    const B = sequenceExpansionSize(elements);
    let remaining = index;
    for (let rep = min; rep <= max; rep++) {
      const repSize = rep === 0 ? 1 : Math.pow(B, rep);
      if (remaining < repSize) {
        if (rep === 0) return "";
        const parts = new Array(rep);
        let idx = remaining;
        for (let j = rep - 1; j >= 0; j--) {
          parts[j] = sequenceAtIndex(elements, idx % B);
          idx = Math.floor(idx / B);
        }
        return parts.join("");
      }
      remaining -= repSize;
    }
    return "";
  }
  function sampleFromSpace(total, limit, seed, atIndex, offset = 0) {
    const rng = mulberry32(seed);
    const seen = /* @__PURE__ */ new Set();
    const skipAttempts = (offset + limit) * 3;
    for (let attempt = 0; attempt < skipAttempts && seen.size < offset; attempt++) {
      seen.add(atIndex(Math.floor(rng() * total)));
    }
    const page = [];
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
  function buildPartPlan(ast) {
    const plan = [];
    const varUses = /* @__PURE__ */ new Map();
    let partNumber = 0;
    ast.labels.forEach((label, labelIndex) => {
      label.elements.forEach((element, elementIndex) => {
        const primary = element.primary;
        if (primary.type === "literal" && !element.optional) return;
        partNumber++;
        let label_;
        if (primary.type === "varref") {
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
  function toParts(plan, values) {
    return plan.map((entry) => ({
      label: entry.label,
      value: values[entry.labelIndex][entry.elementIndex]
    }));
  }
  function* enumerateWithValues(ast) {
    const labelCombos = ast.labels.map((label) => cartesianProduct(label.elements.map(expandElement)));
    for (const combo of cartesianProductGen(labelCombos)) {
      yield { domain: combo.map((values) => values.join("")).join("."), values: combo };
    }
  }
  function domainValuesAtIndex(ast, index) {
    const labels = ast.labels;
    const perLabel = new Array(labels.length);
    let remaining = index;
    for (let i = labels.length - 1; i >= 0; i--) {
      const size = labelExpansionSize(labels[i]);
      perLabel[i] = sequenceValuesAtIndex(labels[i].elements, remaining % size);
      remaining = Math.floor(remaining / size);
    }
    return perLabel;
  }
  function sequenceValuesAtIndex(elements, index) {
    const values = new Array(elements.length);
    let remaining = index;
    for (let i = elements.length - 1; i >= 0; i--) {
      const size = elementExpansionSize(elements[i]);
      values[i] = elementAtIndex(elements[i], remaining % size);
      remaining = Math.floor(remaining / size);
    }
    return values;
  }
  function expandWithParts(ast, options) {
    const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;
    if (maxExpansion > 0 && maxExpansion !== Infinity) {
      const size = expansionSize(ast);
      if (size > maxExpansion) {
        throw new ExpansionError(
          `Expression would expand to ${size.toLocaleString()} domains, which exceeds the limit of ${maxExpansion.toLocaleString()}`
        );
      }
    }
    const plan = buildPartPlan(ast);
    const seen = /* @__PURE__ */ new Set();
    const results = [];
    for (const { domain, values } of enumerateWithValues(ast)) {
      if (seen.has(domain)) continue;
      seen.add(domain);
      results.push({ domain, expression: 0, parts: toParts(plan, values) });
    }
    return results;
  }
  function expandDocumentWithParts(doc, options) {
    const maxExpansion = options?.maxExpansion ?? DEFAULT_MAX_EXPANSION;
    setVariables(doc.variables);
    try {
      if (maxExpansion > 0 && maxExpansion !== Infinity) {
        const size = calcDocumentSize(doc);
        if (size > maxExpansion) {
          throw new ExpansionError(
            `Document would expand to ${size.toLocaleString()} domains, which exceeds the limit of ${maxExpansion.toLocaleString()}`
          );
        }
      }
      const seen = /* @__PURE__ */ new Set();
      const results = [];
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
  function expandLabel(label) {
    return expandSequence(label.elements);
  }
  function expandSequence(elements) {
    const elementSets = elements.map(expandElement);
    return cartesianProduct(elementSets).map((parts) => parts.join(""));
  }
  function expandElement(element) {
    const primaryStrings = expandPrimary(element.primary);
    if (element.optional) {
      const result = ["", ...primaryStrings];
      return [...new Set(result)];
    }
    return primaryStrings;
  }
  function expandPrimary(primary) {
    switch (primary.type) {
      case "literal":
        return [primary.value];
      case "alternation": {
        const results = [];
        for (const option of primary.options) {
          results.push(...expandSequence(option));
        }
        return [...new Set(results)];
      }
      case "charclass":
        return expandCharClass(primary.chars, primary.repetitionMin, primary.repetitionMax);
      case "group":
        return expandGroup(primary.elements, primary.repetitionMin, primary.repetitionMax);
      case "varref": {
        const varElements = variableMap.get(primary.name);
        if (!varElements) {
          return [];
        }
        return expandSequence(varElements);
      }
    }
  }
  function expandCharClass(chars, min, max) {
    let results = [];
    for (let rep = min; rep <= max; rep++) {
      if (rep === 0) {
        results.push("");
      } else {
        results = results.concat(expandCharClassFixed(chars, rep));
      }
    }
    return results;
  }
  function expandCharClassFixed(chars, repetition) {
    if (repetition === 0) return [""];
    let results = chars.map((c) => c);
    for (let i = 1; i < repetition; i++) {
      const next = [];
      for (const existing of results) {
        for (const ch of chars) {
          next.push(existing + ch);
        }
      }
      results = next;
    }
    return results;
  }
  function expandGroup(elements, min, max) {
    const innerStrings = expandSequence(elements);
    const results = [];
    for (let rep = min; rep <= max; rep++) {
      if (rep === 0) {
        results.push("");
      } else {
        const expanded = expandGroupFixed(innerStrings, rep);
        for (const s of expanded) {
          results.push(s);
        }
      }
    }
    return results;
  }
  function expandGroupFixed(strings, repetition) {
    if (repetition === 0) return [""];
    if (repetition === 1) return strings;
    let results = [...strings];
    for (let i = 1; i < repetition; i++) {
      const next = [];
      for (const existing of results) {
        for (const s of strings) {
          next.push(existing + s);
        }
      }
      results = next;
    }
    return results;
  }
  function cartesianProduct(sets) {
    if (sets.length === 0) return [[]];
    let result = [[]];
    for (const set of sets) {
      const next = [];
      for (const existing of result) {
        for (const item of set) {
          next.push([...existing, item]);
        }
      }
      result = next;
    }
    return result;
  }
  function* cartesianProductGen(sets) {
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

  // src/index.ts
  function ddsl(expression, options) {
    return expand(parse(expression), options);
  }
  function ddslDocument(input, options) {
    const { lines, lineNumbers } = prepareDocument(input);
    const doc = parseDocument(lines, lineNumbers);
    return expandDocument(doc, options);
  }
  return __toCommonJS(index_exports);
})();
