export const IMPORT_MAX_BYTES = 256 * 1024;

export type ExtractImportJsonResult =
  | { ok: true; json: string }
  | { ok: false; error: string };

/**
 * Pull one JSON object that contains "lifeLauncherImport" out of a pasted answer.
 * The answer may have prose, code fences, or braces inside strings around it.
 */
export function extractImportJson(text: string): ExtractImportJsonResult {
  if (text.length > IMPORT_MAX_BYTES) {
    return { ok: false, error: "256 KBを超えています" };
  }
  // A correct answer is read as it is. Only when nothing could be read, try again with the
  // Markdown damage of a copied answer undone outside the JSON strings (V163-B2).
  let found = findImportJson(text);
  if (found.matches.length === 0) {
    const repaired = findImportJson(repairOutsideStrings(text));
    if (repaired.matches.length > 0) found = repaired;
  }
  if (found.matches.length > 1) {
    return { ok: false, error: "取り込みのJSONが2つ以上あります。1つだけにしてください" };
  }
  const json = found.matches[0];
  if (json === undefined) {
    return {
      ok: false,
      error: found.parseError
        ? `JSONを読めません: ${found.parseError}`
        : "取り込みのJSONが見つかりません",
    };
  }
  return { ok: true, json };
}

function findImportJson(text: string): { matches: string[]; parseError?: string } {
  const candidates: string[] = [];
  // A "{" in the prose that never closes must not hide the JSON after it: count again from the
  // character after it. shortcut: quadratic in the number of unclosed "{", fine for a 256 KB paste.
  let from = 0;
  while (from < text.length) {
    let depth = 0;
    let start = -1;
    let inString = false;
    let escaped = false;
    for (let index = from; index < text.length; index += 1) {
      const character = text[index];
      if (depth === 0) {
        // Quotes in the prose before the JSON must not open a string. Only braces that
        // start a candidate matter until we are inside one.
        if (character === "{") {
          start = index;
          depth = 1;
        }
        continue;
      }
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (character === "\\") {
          escaped = true;
        } else if (character === '"') {
          inString = false;
        }
        continue;
      }
      if (character === '"') {
        inString = true;
        continue;
      }
      if (character === "{") {
        depth += 1;
      } else if (character === "}") {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          candidates.push(text.slice(start, index + 1));
          start = -1;
        }
      }
    }
    if (depth === 0) break;
    from = start + 1;
  }

  const matches: string[] = [];
  let parseError: string | undefined;
  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        "lifeLauncherImport" in value
      ) {
        matches.push(candidate);
      }
    } catch (error) {
      parseError ??= error instanceof Error ? error.message : String(error);
    }
  }
  return { matches, parseError };
}

const SPACE_ENTITY = /^&(?:#x20|#32|#160|#xa0|nbsp);/i;

/**
 * Undo what a Markdown copy does to a JSON answer, but only outside JSON strings:
 * a backslash at the end of a line (hard line break), space entities and no-break spaces,
 * and a backslash before { } [ ]. Strings are found the same way as findImportJson counts them.
 * \" is left alone: in broken JSON it cannot be told apart from the start or end of a string.
 */
function repairOutsideStrings(text: string): string {
  let output = "";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      output += character;
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }
    if (character === "\\") {
      const next = text[index + 1];
      if (next === "\n" || (next === "\r" && text[index + 2] === "\n")) continue;
      if (next === "{" || next === "}" || next === "[" || next === "]") continue;
    }
    if (character === "&") {
      const entity = SPACE_ENTITY.exec(text.slice(index, index + 8));
      if (entity) {
        output += " ";
        index += entity[0].length - 1;
        continue;
      }
    }
    if (character === "\u00A0" || character === "\uFEFF") {
      output += " ";
      continue;
    }
    output += character;
    if (depth === 0) {
      if (character === "{") depth = 1;
      continue;
    }
    if (character === '"') {
      inString = true;
    } else if (character === "{") {
      depth += 1;
    } else if (character === "}") {
      depth -= 1;
    }
  }
  return output;
}
