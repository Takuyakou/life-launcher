// v2.0.1 R2 (敵対的レビュー H-15): `url(...)` in CSS, found in time that grows with the text.
//
// The pattern before (`url\(\s*(["']?)(.*?)\1\s*\)`) went back over the rest of the text for every
// `url(` that has no `)`: a stylesheet of a few hundred KB froze the viewer for half a minute. Each
// form is matched on its own here (double quotes, single quotes, or a bare address without spaces),
// so nothing is tried more than a short way back: a bare address stops at the next "(" (CSS allows
// it there only escaped), and a quoted one at the next quote of its kind that is not escaped. A
// character written with a backslash (an escaped space or quote) stays part of the address, as
// CSS reads it. The spaces after the address belong to the address's own form, and an empty
// `url()` matches no form at all, so the spaces before and after can never be shared out in many
// ways (`url(` and a long run of spaces with no ")" used to take as long as the old pattern).
//
// Groups: 1 = inside double quotes, 2 = inside single quotes, 3 = bare; none for `url()`.
export const CSS_URL_PATTERN =
  /url\(\s*(?:"((?:\\.|[^"\\])*)"\s*|'((?:\\.|[^'\\])*)'\s*|((?:\\.|[^()"'\s\\])+)\s*)?\)/gi;
