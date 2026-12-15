import { inflateSync } from "node:zlib";

export const secretChecks = [
  [/https?:\/\/[^\s/@:]+:[^\s/@]+@/i, "URL embedded credential"],
  [/(?:ghp_|github_pat_)[A-Za-z0-9_-]{16,}/i, "token-like value"],
  [/gh[ousr]_[A-Za-z0-9_-]{16,}/i, "GitHub token"],
  [/sk-ant-[A-Za-z0-9_-]{8,}/i, "Anthropic API key"],
  [/\bsk-(?!ant-)[A-Za-z0-9_-]{16,}/i, "token-like value"],
  [/xox[baprs]-[A-Za-z0-9_-]{16,}/i, "token-like value"],
  [/Authorization\s*:\s*(?:token|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/i, "Authorization credential"],
  [/--(?:password|token|api-key)(?:=|\s+)(?:"[^"]+"|'[^']+'|[^\s"']+)/i, "command-line credential"],
  // v1.8.0 E4 (敵対的レビュー M-11): Base64 tokens (`+`, `/`, `=`) too.
  [/Bearer\s+[A-Za-z0-9._~+/=-]{16,}/i, "Bearer credential"],
  [/AIza[A-Za-z0-9_-]{30,}/, "Google API key"],
  [/AKIA[0-9A-Z]{16}/, "AWS access key"],
  [/(?:api[_-]?key|password|client[_-]?secret)\s*[:=]\s*["'][^"']{8,}["']/i, "credential assignment"],
  // v1.8.0 E4 (M-11): written without quotes (`.env` style, YAML). A plain word of letters and
  // digits only, 20 or more long, so names in code (`password: passwordInput.value`) are not it.
  [
    /(?:^|[\s{,;])(?:api[_-]?key|password|client[_-]?secret|access[_-]?token)\s*[:=][ \t]*(?=[A-Za-z0-9+/_-]*\d)[A-Za-z0-9+/_-]{20,}\s*$/im,
    "credential assignment",
  ],
  [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, "private key"],
];

export function findSecretFindings(body) {
  return secretChecks
    .filter(([pattern]) => pattern.test(body))
    .map(([, label]) => label);
}

export function isForbiddenAiToolPath(rel) {
  const segments = rel.replaceAll("\\", "/").toLowerCase().split("/");
  const basename = segments.at(-1) ?? "";
  if (segments.some((part) => [".commandcode", ".cursor", ".codex"].includes(part))) {
    return true;
  }
  return segments.includes(".claude") && /^settings.*\.json$/.test(basename);
}

export function forbiddenAiToolFinding(rel, trackedPaths, ignoredPaths) {
  if (!isForbiddenAiToolPath(rel)) return null;
  const key = rel.replaceAll("\\", "/").toLowerCase();
  if (trackedPaths.has(key)) return "tracked";
  if (ignoredPaths.has(key)) return null;
  return "prohibited";
}

// --- v2.0.1 R3 (敵対的レビュー H-20 / L-16): what a file says, whatever its form --------------

/**
 * How a file's text is written: by its byte order mark, or (without one) by where its zero bytes
 * fall: every second byte for UTF-16, three of every four for UTF-32. A file with zero bytes in no
 * such order is "binary".
 */
export function detectTextEncoding(bytes) {
  const at = (index) => bytes[index];
  if (bytes.length >= 4 && at(0) === 0xff && at(1) === 0xfe && at(2) === 0 && at(3) === 0) {
    return { encoding: "utf-32le", offset: 4 };
  }
  if (bytes.length >= 4 && at(0) === 0 && at(1) === 0 && at(2) === 0xfe && at(3) === 0xff) {
    return { encoding: "utf-32be", offset: 4 };
  }
  if (bytes.length >= 2 && at(0) === 0xff && at(1) === 0xfe) return { encoding: "utf-16le", offset: 2 };
  if (bytes.length >= 2 && at(0) === 0xfe && at(1) === 0xff) return { encoding: "utf-16be", offset: 2 };
  if (bytes.length >= 3 && at(0) === 0xef && at(1) === 0xbb && at(2) === 0xbf) {
    return { encoding: "utf-8", offset: 3 };
  }
  // Non-Latin text may not contain a zero byte until the first ASCII word.
  const firstZero = bytes.indexOf(0);
  const start = firstZero < 8000 ? 0 : Math.floor(firstZero / 4) * 4;
  const sample = bytes.subarray(start, start + 8000);
  if (!sample.includes(0)) return { encoding: "utf-8", offset: 0 };
  const zeros = [0, 0, 0, 0];
  for (let index = 0; index < sample.length; index += 1) {
    if (sample[index] === 0) zeros[index % 4] += 1;
  }
  const quarter = Math.floor(sample.length / 4);
  const most = (count) => count >= quarter * 0.9;
  const few = (count) => count <= quarter * 0.1;
  if (quarter >= 2 && few(zeros[0]) && most(zeros[2]) && most(zeros[3])) {
    return { encoding: "utf-32le", offset: 0 };
  }
  if (quarter >= 2 && most(zeros[0]) && most(zeros[1]) && few(zeros[3])) {
    return { encoding: "utf-32be", offset: 0 };
  }
  // Text in UTF-16 has a zero in the same half of every ASCII character (newlines at least), and
  // the other half of that character is a letter, a digit, a sign or a space. A picture or a font
  // has zeros on both sides, or next to bytes that are not text. (A few zeros on the other side
  // are allowed: a Japanese character such as U+3000 has one there.)
  if (wideText(sample, 1)) return { encoding: "utf-16le", offset: 0 };
  if (wideText(sample, 0)) return { encoding: "utf-16be", offset: 0 };
  return { encoding: "binary", offset: 0 };
}

const textByte = (value) =>
  value === 0 || value === 0x09 || value === 0x0a || value === 0x0d || (value >= 0x20 && value <= 0x7e);
// The other byte of a character whose low byte is zero: CJK, kana and full-width forms (U+3000,
// U+4E00, U+FF00, ...) or U+0000.
const wideHighByte = (value) => value === 0 || (value >= 0x30 && value <= 0x9f) || value === 0xff;

function wideText(sample, zeroSide) {
  const end = sample.length - (sample.length % 2);
  let good = 0;
  let bad = 0;
  for (let index = 0; index < end; index += 1) {
    if (sample[index] !== 0) continue;
    if (index % 2 === zeroSide) {
      // The high byte is zero: an ASCII character (good) or a Latin-1 one (neither).
      const low = sample[zeroSide === 1 ? index - 1 : index + 1];
      if (textByte(low)) good += 1;
      else if (low < 0xa0) bad += 1;
    } else {
      // The low byte is zero: fine for CJK and full-width characters only.
      const high = sample[zeroSide === 1 ? index + 1 : index - 1];
      if (!wideHighByte(high)) bad += 1;
    }
  }
  if (good < 2 || good < bad * 4) return false;
  // And it reads as text: almost every character is one people write (a picture read as UTF-16
  // gives characters from every part of the table).
  const text = decodeUtf16(sample, zeroSide === 1);
  let readable = 0;
  let count = 0;
  for (const character of text) {
    count++;
    const code = character.codePointAt(0);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0x24f) ||
      (code >= 0x2000 && code <= 0x206f) ||
      (code >= 0x3000 && code <= 0x30ff) ||
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0x1f000 && code <= 0x1faff) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      readable += 1;
    }
  }
  return readable >= count * 0.95;
}

function decodeUtf32(bytes, littleEndian) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength - (bytes.byteLength % 4));
  let text = "";
  for (let index = 0; index < view.byteLength; index += 4) {
    const point = view.getUint32(index, littleEndian);
    text += point <= 0x10ffff && (point < 0xd800 || point > 0xdfff) ? String.fromCodePoint(point) : "�";
  }
  return text;
}

function decodeUtf16(bytes, littleEndian) {
  const even = bytes.subarray(0, bytes.length - (bytes.length % 2));
  if (littleEndian) return new TextDecoder("utf-16le").decode(even);
  const swapped = Buffer.from(even);
  swapped.swap16();
  return new TextDecoder("utf-16le").decode(swapped);
}

/** The text of a file read with detectTextEncoding (not for "binary"). */
export function decodeText(bytes, { encoding, offset }) {
  const body = bytes.subarray(offset);
  if (encoding === "utf-32le" || encoding === "utf-32be") return decodeUtf32(body, encoding === "utf-32le");
  if (encoding === "utf-16le" || encoding === "utf-16be") return decodeUtf16(body, encoding === "utf-16le");
  return Buffer.from(body).toString("utf8");
}

// A run of readable characters this long in a binary file is taken as words (as `strings` does).
// Shorter runs turn up by chance in compressed data, and a short word turns up in them: with runs
// of 8, 300 made-up three-letter words were "found" 49 times in this repository's pictures; with
// runs of 16, none. A path or a name kept by a program sits in a longer run than that.
export const BINARY_RUN_MIN = 8;
const unreadable = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f�]+/;

/**
 * v2.0.1 R3 (敵対的レビュー H-20): the words a binary file carries (a picture's notes, a font's
 * names, a path a program kept). `runs` are the readable runs of BINARY_RUN_MIN or more characters,
 * read as UTF-8 and as UTF-16 both ways, at both byte offsets: every check runs on them.
 * `wide` is all the text read as UTF-8 and UTF-16: only words with characters outside ASCII are
 * looked for there (by chance, compressed data spells short ASCII words, not Japanese ones).
 * `notes` is the text of a PNG's tEXt, zTXt and iTXt chunks, checked like any text file.
 */
export function binaryText(bytes) {
  const decodings = [
    Buffer.from(bytes).toString("utf8"),
    decodeUtf16(bytes, true),
    decodeUtf16(bytes.subarray(1), true),
    decodeUtf16(bytes, false),
    decodeUtf16(bytes.subarray(1), false),
  ];
  const runs = [];
  for (const text of decodings) {
    for (const part of text.split(unreadable)) {
      // Only parts whose characters are mostly ASCII count as runs: random UTF-16 reads as long
      // stretches of CJK characters that spell nothing.
      if (part.length >= BINARY_RUN_MIN && /^[\t\n\r -~]*$/.test(part)) runs.push(part);
      else if (part.length >= BINARY_RUN_MIN && part.replace(/[^ -~]/g, "").length * 2 >= part.length) {
        runs.push(part);
      }
    }
  }
  return { runs: runs.join("\n"), wide: decodings.join("\n"), notes: pngTextChunks(bytes).join("\n") };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_NOTE_MAX = 8 * 1024 * 1024;

/** The text of a PNG's tEXt, zTXt and iTXt chunks (compressed ones inflated, at most 8 MiB each). */
export function pngTextChunks(bytes) {
  if (bytes.length < 8 || PNG_SIGNATURE.some((value, index) => bytes[index] !== value)) return [];
  const notes = [];
  const inflate = (data) => {
    try {
      return inflateSync(data, { maxOutputLength: PNG_NOTE_MAX });
    } catch {
      throw new Error("Unreadable or oversized PNG text chunk");
    }
  };
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    const start = offset + 8;
    const end = start + length;
    if (end > bytes.length) break;
    const data = bytes.subarray(start, end);
    const zero = data.indexOf(0);
    const keyword = data.toString("latin1", 0, zero < 0 ? data.length : zero);
    if (type === "tEXt" && zero >= 0) {
      notes.push(`${keyword} ${data.toString("latin1", zero + 1)}`);
    } else if (type === "zTXt" && zero >= 0) {
      notes.push(`${keyword} ${inflate(data.subarray(zero + 2)).toString("latin1")}`);
    } else if (type === "iTXt" && zero >= 0) {
      const compressed = data[zero + 1] === 1;
      const language = data.indexOf(0, zero + 3);
      const translated = language < 0 ? -1 : data.indexOf(0, language + 1);
      if (translated >= 0) {
        const text = data.subarray(translated + 1);
        notes.push(
          [
            keyword,
            data.toString("utf8", zero + 3, language),
            data.toString("utf8", language + 1, translated),
            (compressed ? inflate(text) : text).toString("utf8"),
          ].join(" "),
        );
      }
    }
    if (type === "IEND") break;
    offset = end + 4;
  }
  return notes;
}
