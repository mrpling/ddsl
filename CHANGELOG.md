# Changelog
All notable changes to this project will be documented in this file.

## - 2026-12-08 - v0.5.0
- Parts reporting: `expandWithParts` and `expandDocumentWithParts`, plus a `parts` option on
  `preview` and `previewDocument`, report which value each part of a pattern contributed to
  each domain. Parts are labelled `$1`, `$2`, ... by position, or `@name` for a variable
  reference (`@name~2` on reuse). Duplicates dedupe as before, with the first occurrence's
  parts reported.
- `parseDocument` accepts `{ preserveVarRefs: true }`, keeping variable references in the AST
  instead of substituting their text before parsing. Off by default, so the AST is unchanged
  for existing callers.
- Fixed: the empty-label rule now resolves variable references, so an all-optional variable is
  still rejected at the point of use when references are preserved.
- Expansion-size calculations are memoised per AST node, and index decoding no longer
  allocates a sizes array and a suffix-product array per call, making index-based previews
  (`offset`/`seed` paging) 1.3-1.6x faster.
- No language changes. The spec version is bumped for lockstep only.

## - 2026-08-05 - v0.4.3
- Hyphens not allowed at the beginning or end of variables

## - 2026-07-01 - v0.4.2
- Rationalised preprocessing of whitespace

## - 2026-06-15 - v0.4.1
- Changed minimum number of alternation options to one.

## - 2026-05-13 - v0.4.0
- Deterministic sampling and offset (pagination) added as options to preview and previewDocument. 

## - 2026-04-23 - v0.3.4
- Docs: fix README/spec version references (no code changes)

## - 2026-04-23 - v0.3.3
- Line numbers added to parse errors.

## - 2026-04-23 - v0.3.2
- Fix preview/previewDocument to dedupe while generating so previews fill correctly up to limit

## - 2026-02-19 - v0.3.1
- Named classes `[:v:]` and `[:c:]` are now valid as standalone elements in an expression, behaving
  like a character class with an implied `{1}` repetition. Explicit repetition (e.g. `[:c:]{3,5}`)
  and the `?` optional operator are also supported in standalone form.
- Named classes inside bracket expressions (`[[:v:]]`, `[[:c:]]`, `[^[:c:]]`) continue to work
  unchanged. This is a fully backwards-compatible change.

## - 2026-02-17
- Initial release, v0.3.