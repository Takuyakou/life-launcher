// V170 S0-3: a watch over the stylesheet for the CSS clean-up (C0–C12). No npm dependency: the CSS
// has no nesting, only @media / @container / @supports blocks plus @keyframes / @font-face, so a
// small reader is enough. `npm run css:audit` prints a summary and writes dist/css-audit/report.json;
// `npm run css:audit -- --hazards "<selector>" [--to <file>]` lists rules that could change the
// winner when the selector's declarations are moved.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** At-rules whose contents are not style rules: skipped whole. */
const SKIPPED_AT_RULES = /^@(-[a-z]+-)?(keyframes|font-face|property|counter-style|page|font-feature-values)\b/i;

/** Replaces comments with spaces (newlines kept, so line numbers stay right). */
function blankComments(text) {
  let out = "";
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      out += ch;
      if (ch === "\\") out += text[++i] ?? "";
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
    } else if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop - 1;
    } else out += ch;
  }
  return out;
}

/** Splits at a separator that is outside (), [] and strings. */
function splitTop(text, separator) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "]") depth -= 1;
    else if (ch === separator && depth === 0) {
      parts.push({ text: text.slice(start, i), offset: start });
      start = i + 1;
    }
  }
  parts.push({ text: text.slice(start), offset: start });
  return parts;
}

/** Same selector text with the white space made even (combinators get one space on each side). */
export function normalizeSelector(selector) {
  let out = "";
  let depth = 0;
  let quote = null;
  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i];
    if (quote) {
      out += ch;
      if (ch === "\\") out += selector[++i] ?? "";
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    if (ch === "(" || ch === "[") depth += 1;
    if (ch === ")" || ch === "]") depth -= 1;
    if (depth === 0 && (ch === ">" || ch === "+" || ch === "~")) out += ` ${ch} `;
    else if (/\s/.test(ch)) out += " ";
    else if (depth > 0 && ch === ",") out += ", ";
    else out += ch;
  }
  return out.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();
}

const LEGACY_PSEUDO_ELEMENTS = new Set(["before", "after", "first-line", "first-letter"]);

/** Reads the text inside the parenthesis that starts at `open`; returns [inner, index after ")"]. */
function readParens(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")") {
      depth -= 1;
      if (depth === 0) return [text.slice(open + 1, i), i + 1];
    }
  }
  return [text.slice(open + 1), text.length];
}

function readIdent(text, start) {
  let i = start;
  while (i < text.length && /[\w\-\\\u0080-￿]/.test(text[i])) i += text[i] === "\\" ? 2 : 1;
  return [text.slice(start, i), i];
}

const addSpec = (x, y) => [x[0] + y[0], x[1] + y[1], x[2] + y[2]];
const compareSpec = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
const maxSpec = (list) =>
  splitTop(list, ",")
    .map((part) => specificity(part.text))
    .reduce((best, spec) => (compareSpec(spec, best) > 0 ? spec : best), [0, 0, 0]);

/** Selector weight [id, class/attribute/pseudo-class, type/pseudo-element]. */
export function specificity(selector) {
  let spec = [0, 0, 0];
  const text = selector.trim();
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "#") {
      spec = addSpec(spec, [1, 0, 0]);
      i = readIdent(text, i + 1)[1];
    } else if (ch === ".") {
      spec = addSpec(spec, [0, 1, 0]);
      i = readIdent(text, i + 1)[1];
    } else if (ch === "[") {
      spec = addSpec(spec, [0, 1, 0]);
      const end = text.indexOf("]", i);
      i = end < 0 ? text.length : end + 1;
    } else if (ch === ":") {
      const element = text[i + 1] === ":";
      const [name, after] = readIdent(text, i + (element ? 2 : 1));
      const lower = name.toLowerCase();
      let inner = null;
      i = after;
      if (text[i] === "(") [inner, i] = readParens(text, i);
      if (element || LEGACY_PSEUDO_ELEMENTS.has(lower)) spec = addSpec(spec, [0, 0, 1]);
      else if (lower === "where") {
        // :where() weighs nothing.
      } else if (["is", "not", "has", "matches"].includes(lower)) {
        spec = addSpec(spec, maxSpec(inner ?? ""));
      } else spec = addSpec(spec, [0, 1, 0]);
    } else if (/[A-Za-z_\-\u0080-￿\\]/.test(ch)) {
      spec = addSpec(spec, [0, 0, 1]);
      i = readIdent(text, i)[1];
    } else i += 1;
  }
  return spec;
}

/** Reads one stylesheet. Rules are numbered later, in the order of the whole sheet. */
export function parseCss(source, file) {
  const text = blankComments(source);
  const lineStarts = [0];
  for (let i = 0; i < text.length; i += 1) if (text[i] === "\n") lineStarts.push(i + 1);
  const lineAt = (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (lineStarts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };

  const rules = [];
  const contexts = [];
  let preludeStart = 0;
  let quote = null;
  let depth = 0; // () inside a prelude, e.g. :is(a, b)
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (depth > 0) continue;
    else if (ch === ";") preludeStart = i + 1; // @import / @charset
    else if (ch === "}") {
      contexts.pop();
      preludeStart = i + 1;
    } else if (ch === "{") {
      const raw = text.slice(preludeStart, i);
      const lead = raw.length - raw.trimStart().length;
      const prelude = raw.trim();
      const line = lineAt(preludeStart + lead);
      const close = findClose(text, i);
      if (SKIPPED_AT_RULES.test(prelude)) {
        i = close;
      } else if (prelude.startsWith("@")) {
        contexts.push(prelude.replace(/\s+/g, " "));
        preludeStart = i + 1;
        continue;
      } else {
        const bodyStart = i + 1;
        const declarations = splitTop(text.slice(bodyStart, close), ";")
          .map((part) => {
            const colon = part.text.indexOf(":");
            if (colon < 0) return null;
            const property = part.text.slice(0, colon).trim();
            if (!property) return null;
            let value = part.text.slice(colon + 1).trim();
            const important = /!\s*important\s*$/i.test(value);
            if (important) value = value.replace(/!\s*important\s*$/i, "").trim();
            const lead2 = part.text.length - part.text.trimStart().length;
            return {
              property: property.startsWith("--") ? property : property.toLowerCase(),
              value,
              important,
              line: lineAt(bodyStart + part.offset + lead2),
            };
          })
          .filter(Boolean);
        rules.push({
          file,
          line,
          context: contexts.join(" > "),
          selectorText: prelude,
          selectors: splitTop(prelude, ",").map((part) => normalizeSelector(part.text)).filter(Boolean),
          declarations,
        });
        i = close;
      }
      preludeStart = i + 1;
    }
  }
  return { file, lines: source.split(/\r?\n/).length - (source.endsWith("\n") ? 1 : 0), rules };
}

/** Index of the "}" that closes the "{" at `open` (strings and nested blocks respected). */
function findClose(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return text.length;
}

const keyOf = (context, selector) => `${context}\u0000${selector}`;
const where = (rule) => `${rule.file}:${rule.line}`;

/** Class names written in a selector (attribute values and strings left out). */
function classesIn(selector) {
  const plain = selector.replace(/\[[^\]]*\]/g, "").replace(/(["'])(?:\\.|(?!\1).)*\1/g, "");
  return [...plain.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((match) => match[1]);
}

/**
 * The whole audit. `sheets` are { file, text } in @import order; `sources` are the texts of the
 * places a class or variable may be used from (src ts/tsx, index.html, public, tests).
 */
export function auditCss(sheets, sources = []) {
  const parsed = sheets.map((sheet) => parseCss(sheet.text, sheet.file));
  const rules = parsed.flatMap((sheet) => sheet.rules);
  rules.forEach((rule, index) => {
    rule.order = index;
  });

  const size = parsed.map((sheet) => ({
    file: sheet.file,
    lines: sheet.lines,
    rules: sheet.rules.length,
    selectors: sheet.rules.reduce((sum, rule) => sum + rule.selectors.length, 0),
    important: sheet.rules.reduce(
      (sum, rule) => sum + rule.declarations.filter((decl) => decl.important).length,
      0,
    ),
  }));

  // Every (context, selector) with the places it is written.
  const places = new Map();
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      const key = keyOf(rule.context, selector);
      if (!places.has(key)) places.set(key, { selector, context: rule.context, rules: [] });
      places.get(key).rules.push(rule);
    }
  }
  const crossFile = [];
  const inFile = [];
  for (const entry of places.values()) {
    const files = [...new Set(entry.rules.map((rule) => rule.file))];
    if (files.length >= 2) {
      crossFile.push({ selector: entry.selector, context: entry.context, places: entry.rules.map(where) });
    }
    for (const file of files) {
      const inThisFile = entry.rules.filter((rule) => rule.file === file);
      if (inThisFile.length >= 2) {
        inFile.push({ file, selector: entry.selector, context: entry.context, places: inThisFile.map(where) });
      }
    }
  }

  const important = rules.flatMap((rule) =>
    rule.declarations
      .filter((decl) => decl.important)
      .map((decl) => ({
        place: `${rule.file}:${decl.line}`,
        selector: rule.selectorText.replace(/\s+/g, " "),
        context: rule.context,
        property: decl.property,
      })),
  );

  // Unused class candidates: the name is not a word anywhere in the sources.
  const words = new Set();
  const prefixes = new Set();
  for (const source of sources) {
    for (const match of source.matchAll(/[A-Za-z_][\w-]*/g)) words.add(match[0]);
    // shortcut: only `name-${` / `name_${` count as built names; a bare `name${` would hide too much.
    for (const match of source.matchAll(/([A-Za-z_][\w-]*[-_])\$\{/g)) prefixes.add(match[1]);
  }
  const classPlaces = new Map();
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      for (const name of classesIn(selector)) {
        if (!classPlaces.has(name)) classPlaces.set(name, []);
        classPlaces.get(name).push(where(rule));
      }
    }
  }
  const unusedClasses = [...classPlaces.entries()]
    .filter(([name]) => !words.has(name) && ![...prefixes].some((prefix) => name.startsWith(prefix)))
    .map(([name, at]) => ({ name, places: [...new Set(at)] }))
    .sort((x, y) => x.name.localeCompare(y.name));

  // Variables.
  const definitions = new Map();
  for (const rule of rules) {
    for (const decl of rule.declarations) {
      if (!decl.property.startsWith("--")) continue;
      if (!definitions.has(decl.property)) definitions.set(decl.property, []);
      definitions.get(decl.property).push({ rule, line: decl.line });
    }
  }
  const used = new Set();
  const useTexts = [...sheets.map((sheet) => sheet.text), ...sources];
  for (const text of useTexts) {
    for (const match of text.matchAll(/var\(\s*(--[\w-]+)/g)) used.add(match[1]);
  }
  const variables = [...definitions.entries()]
    .map(([name, defs]) => ({
      name,
      places: defs.map((def) => `${def.rule.file}:${def.line}`),
    }))
    .sort((x, y) => x.name.localeCompare(y.name));
  const duplicateVariables = [];
  for (const [name, defs] of definitions) {
    const bySelector = new Map();
    for (const def of defs) {
      for (const selector of def.rule.selectors) {
        const key = keyOf(def.rule.context, selector);
        if (!bySelector.has(key)) bySelector.set(key, { selector, context: def.rule.context, places: [] });
        bySelector.get(key).places.push(`${def.rule.file}:${def.line}`);
      }
    }
    for (const entry of bySelector.values()) {
      if (entry.places.length >= 2) duplicateVariables.push({ name, ...entry });
    }
  }
  const unusedVariables = variables.filter((variable) => !used.has(variable.name));

  return {
    summary: {
      lines: size.reduce((sum, entry) => sum + entry.lines, 0),
      rules: rules.length,
      selectors: size.reduce((sum, entry) => sum + entry.selectors, 0),
      crossFileSelectors: crossFile.length,
      inFileDuplicates: inFile.length,
      important: important.length,
      unusedClassCandidates: unusedClasses.length,
      variables: variables.length,
      duplicateVariableDefinitions: duplicateVariables.length,
      unusedVariables: unusedVariables.length,
    },
    size,
    crossFile,
    inFile,
    important,
    unusedClasses,
    variables,
    duplicateVariables,
    unusedVariables,
    rules,
  };
}

/**
 * Rules that could change the winner when the declarations of `selector` are moved together:
 * between the first and the last place of the selector (same context), or up to the end of `to`,
 * a rule that writes one of the same properties with the same weight and the same !important.
 */
export function findHazards(audit, selector, options = {}) {
  const wanted = normalizeSelector(selector);
  const weight = specificity(wanted);
  const groups = new Map();
  for (const rule of audit.rules) {
    if (!rule.selectors.includes(wanted)) continue;
    if (!groups.has(rule.context)) groups.set(rule.context, []);
    groups.get(rule.context).push(rule);
  }
  const lastOfTo = options.to
    ? audit.rules.filter((rule) => rule.file === options.to || basename(rule.file) === options.to).at(-1)
    : null;
  if (options.to && !lastOfTo) throw new Error(`no rules in --to file: ${options.to}`);

  const result = [];
  for (const [context, defs] of groups) {
    if (!lastOfTo && defs.length < 2) continue;
    const ends = defs.map((rule) => rule.order);
    if (lastOfTo) ends.push(lastOfTo.order + 0.5);
    const from = Math.min(...ends);
    const until = Math.max(...ends);
    const written = new Map(); // property -> Set of important flags written by the selector
    for (const rule of defs) {
      for (const decl of rule.declarations) {
        if (!written.has(decl.property)) written.set(decl.property, new Set());
        written.get(decl.property).add(decl.important);
      }
    }
    const hazards = [];
    for (const rule of audit.rules) {
      if (rule.order <= from || rule.order >= until || defs.includes(rule)) continue;
      // shortcut: shorthands (margin vs margin-top) are not matched; compare by hand when a shorthand is moved.
      const sameWeight = rule.selectors.filter(
        (other) => other !== wanted && compareSpec(specificity(other), weight) === 0,
      );
      if (sameWeight.length === 0) continue;
      for (const decl of rule.declarations) {
        if (!written.get(decl.property)?.has(decl.important)) continue;
        hazards.push({
          place: `${rule.file}:${decl.line}`,
          selectors: sameWeight,
          context: rule.context,
          property: decl.property,
          important: decl.important,
        });
      }
    }
    result.push({ context, definitions: defs.map(where), to: lastOfTo ? options.to : null, hazards });
  }
  return { selector: wanted, specificity: weight.join(","), groups: result };
}

// --- CLI ---------------------------------------------------------------------------------------

function listFiles(dir, accept) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : listFiles(path, accept);
    return accept(path) ? [path] : [];
  });
}

function readSheets(root) {
  const entry = join(root, "src", "styles.css");
  const text = readFileSync(entry, "utf8");
  return [...text.matchAll(/@import\s+["']([^"']+)["']/g)].map((match) => {
    const path = resolve(dirname(entry), match[1]);
    return { file: relative(root, path).replace(/\\/g, "/"), text: readFileSync(path, "utf8") };
  });
}

function readSources(root) {
  const text = /\.(tsx?|mjs|js|html|json|svg|txt|md|css|webmanifest)$/i;
  const paths = [
    ...listFiles(join(root, "src"), (path) => /\.tsx?$/.test(path)),
    join(root, "index.html"),
    ...listFiles(join(root, "public"), (path) => text.test(path)),
    ...listFiles(join(root, "tests"), (path) => text.test(path)),
  ];
  return paths.filter((path) => existsSync(path)).map((path) => readFileSync(path, "utf8"));
}

function printSummary(audit, reportPath) {
  const s = audit.summary;
  const lines = [
    "css audit:",
    ...audit.size.map(
      (entry) =>
        `  ${entry.file.padEnd(38)} ${String(entry.lines).padStart(5)} lines ${String(entry.rules).padStart(4)} rules ${String(entry.selectors).padStart(4)} selectors ${String(entry.important).padStart(3)} !important`,
    ),
    `  total: ${s.lines} lines, ${s.rules} rules, ${s.selectors} selectors`,
    `  same selector in 2+ files:        ${s.crossFileSelectors}`,
    `  repeated selector in one file:    ${s.inFileDuplicates}`,
    `  !important:                       ${s.important}`,
    `  unused class candidates:          ${s.unusedClassCandidates}`,
    `  variables: ${s.variables} defined, ${s.duplicateVariableDefinitions} defined twice for one selector, ${s.unusedVariables} never var()-ed`,
    `  full report: ${reportPath}`,
  ];
  console.log(lines.join("\n"));
}

function printHazards(result) {
  const lines = [`hazards for ${result.selector} (weight ${result.specificity}):`];
  if (result.groups.length === 0) lines.push("  written once per context; nothing to move");
  for (const group of result.groups) {
    lines.push(`  context: ${group.context || "(none)"}`);
    lines.push(`    defined at: ${group.definitions.join(", ")}${group.to ? ` -> to the end of ${group.to}` : ""}`);
    if (group.hazards.length === 0) lines.push("    no hazards");
    for (const hazard of group.hazards) {
      lines.push(
        `    ${hazard.place}  ${hazard.property}${hazard.important ? " !important" : ""}  ${hazard.selectors.join(", ")}${hazard.context ? `  [${hazard.context}]` : ""}`,
      );
    }
  }
  console.log(lines.join("\n"));
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const args = process.argv.slice(2);
  const valueOf = (flag) => {
    const index = args.indexOf(flag);
    return index < 0 ? null : args[index + 1];
  };
  const root = process.cwd();
  const audit = auditCss(readSheets(root), readSources(root));
  const hazardSelector = valueOf("--hazards");
  if (hazardSelector) {
    printHazards(findHazards(audit, hazardSelector, { to: valueOf("--to") ?? undefined }));
  } else {
    const dir = join(root, "dist", "css-audit");
    mkdirSync(dir, { recursive: true });
    const reportPath = join(dir, "report.json");
    const { rules: _rules, ...report } = audit;
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    printSummary(audit, relative(root, reportPath));
  }
}
