// V165 PR 4a: personal words the public-safety scan must stop (a name, a username, a site the
// owner used, ...). They are never written in this repository — not as samples, not hashed (a
// short name can be recovered from a hash by trying them all). The scan reads them from outside:
//
// - a file outside the repository, one word per line (`#` starts a comment):
//   `~/.life-launcher-private-terms.txt`, or the path in PUBLIC_SAFETY_PRIVATE_TERMS_FILE
// - the environment variable PUBLIC_SAFETY_PRIVATE_TERMS, one word per line (in CI, the GitHub
//   Secret of the same name)
//
// Without any word the scan stops: a check that silently looks for nothing must not pass.
// Findings name the word only by its number in the list, so logs never repeat it.

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const PRIVATE_TERMS_FILE_NAME = ".life-launcher-private-terms.txt";
export const PRIVATE_TERMS_ENV = "PUBLIC_SAFETY_PRIVATE_TERMS";
export const PRIVATE_TERMS_FILE_ENV = "PUBLIC_SAFETY_PRIVATE_TERMS_FILE";
export const MIN_PRIVATE_TERM_LENGTH = 3;

/** Words from one text: one per line, trimmed, without blank lines and `#` comments. */
export function parsePrivateTerms(text) {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

/**
 * Reads the list. Returns the usable words (case-insensitively unique), how many lines were too
 * short to use, and where words came from (never the words themselves).
 */
export function loadPrivateTerms(env = process.env, home = homedir()) {
  const file = env[PRIVATE_TERMS_FILE_ENV] || join(home, PRIVATE_TERMS_FILE_NAME);
  const fromFile = existsSync(file) ? parsePrivateTerms(readFileSync(file, "utf8")) : [];
  const fromEnv = parsePrivateTerms(env[PRIVATE_TERMS_ENV]);
  const seen = new Set();
  const terms = [];
  let tooShort = 0;
  for (const term of [...fromFile, ...fromEnv]) {
    if (term.length < MIN_PRIVATE_TERM_LENGTH) {
      tooShort += 1;
      continue;
    }
    const key = term.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(term);
  }
  const sources = [
    ...(fromFile.length ? ["file"] : []),
    ...(fromEnv.length ? [PRIVATE_TERMS_ENV] : []),
  ];
  return { terms, tooShort, sources };
}

const asciiWordCharacter = /[A-Za-z0-9]/;
// Characters that show nothing (soft hyphen, zero-width space and joiners, word joiner, BOM).
const invisibleCharacters = /[\p{Cf}\u0000\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu;

export function stripInvisible(text) {
  return text.replace(invisibleCharacters, "");
}

/**
 * v2.0.1 R3 (敵対的レビュー L-16): text as the search compares it. NFKC makes full-width letters
 * and digits, half-width katakana and similar look-alike forms the plain ones; characters that
 * show nothing are dropped; case is ignored. Both the word and the text go through it, so a word
 * written in another width, or with an invisible character inside, is still found.
 */
export function normalizeForSearch(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(invisibleCharacters, "")
    .toLocaleLowerCase();
}

/**
 * True when `term` appears in `body` (see normalizeForSearch). A term that starts or ends with an
 * ASCII letter or digit must not run into another ASCII letter or digit there, so a short name
 * inside a longer word (or inside a checksum) does not count. "_" and characters outside ASCII are
 * boundaries: a Japanese word inside a Japanese sentence, or a word joined with "_", is found.
 */
export function containsPrivateTerm(body, term) {
  return findPrivateTermFindings(body, [term]).length > 0;
}

function containsNormalized(haystack, needle) {
  if (!needle) return false;
  const guardStart = asciiWordCharacter.test(needle.at(0) ?? "");
  const guardEnd = asciiWordCharacter.test(needle.at(-1) ?? "");
  let from = 0;
  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) return false;
    const before = index > 0 ? haystack[index - 1] : "";
    const after = haystack[index + needle.length] ?? "";
    const startOk = !guardStart || !before || !asciiWordCharacter.test(before);
    const endOk = !guardEnd || !after || !asciiWordCharacter.test(after);
    if (startOk && endOk) return true;
    from = index + 1;
  }
}

/** Labels for the private words found in one file: only their number in the list. */
export function findPrivateTermFindings(body, terms) {
  const haystack = normalizeForSearch(body);
  // Check the literal too. A domain in a regex can have one or more backslashes
  // before each dot, including when that regex is itself stored in JSON.
  const unescaped = haystack.replace(/\\+\./g, ".");
  return terms.flatMap((term, index) => {
    const needle = normalizeForSearch(term);
    const found = containsNormalized(haystack, needle)
      || (needle.includes(".") && unescaped !== haystack && containsNormalized(unescaped, needle));
    return found ? [`private term #${index + 1} from the private list`] : [];
  });
}
