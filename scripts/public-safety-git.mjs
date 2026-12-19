// Inspect Git's own objects. Neither a clean working tree nor a clean tip
// guarantees that the index or an earlier outgoing commit is clean.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

function git(args, input) {
  return execFileSync("git", args, {
    input, maxBuffer: 128 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"],
  });
}

const text = (args, input) => git(args, input).toString("utf8");
const zero = /^0+$/;
const oid = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const diff = ["--raw", "--no-abbrev", "--no-renames", "--diff-filter=ACMT", "-z"];

function changedFiles(raw) {
  const fields = raw.split("\0");
  const files = new Map();
  for (let i = 0; i < fields.length - 1; i += 2) {
    const [, , mode, , id] = fields[i].split(/[: ]/);
    const rel = fields[i + 1];
    if (!oid.test(id) || !rel || mode === "160000") throw new Error("Unsupported index entry");
    files.set(id + ":" + rel, { rel, read: () => git(["cat-file", "blob", id]) });
  }
  return [...files.values()];
}

export function gitChanges(mode, inspect) {
  function identity(line) {
    const fields = /^(.*) <([^<>]+)> \d+ [+-]\d{4}$/.exec(line);
    if (!fields || !/^[^@\s]+@users\.noreply\.github\.com$/i.test(fields[2])) {
      throw new Error("Expected a GitHub noreply address");
    }
    inspect("Git identity", fields[1]);
  }
  if (mode === "--message") {
    inspect("commit message", readFileSync(process.argv[3], "utf8"));
    return [];
  }
  if (mode === "--staged") {
    for (const name of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
      identity(text(["var", name]).trimEnd());
    }
    return changedFiles(text(["diff", "--cached", ...diff]));
  }
  if (mode !== "--push") throw new Error("Unknown check");
  const commits = new Set();
  const remote = process.argv[3];
  for (const line of readFileSync(0, "utf8").split(/\r?\n/).filter(Boolean)) {
    const [source, id, destination, old] = line.split(" ");
    if (!oid.test(id) || !oid.test(old) || !destination) throw new Error("Invalid update");
    if (zero.test(id)) continue;
    inspect("Git ref", source + "\n" + destination);
    let target = id;
    // Annotated tags have their own metadata even if their commit is already public.
    while (text(["cat-file", "-t", target]).trim() === "tag") {
      const tag = text(["cat-file", "tag", target]);
      inspect("tag", tag);
      target = /^object ([0-9a-f]+)\n/.exec(tag)?.[1];
      if (!oid.test(target)) throw new Error("Invalid tag");
    }
    if (text(["cat-file", "-t", target]).trim() !== "commit") throw new Error("Non-commit target");
    const range = ["rev-list", target];
    if (!zero.test(old)) range.push("^" + old);
    if (remote && /^[\w.-]+$/.test(remote)) range.push("--not", "--remotes=" + remote);
    for (const hash of text(range).trim().split("\n").filter(Boolean)) commits.add(hash);
  }
  if (!commits.size) return [];
  for (const hash of commits) {
    const raw = text(["cat-file", "commit", hash]);
    const end = raw.indexOf("\n\n");
    for (const field of ["author", "committer"]) {
      identity(raw.slice(0, end).split("\n").find(line => line.startsWith(field + " ")).slice(field.length + 1));
    }
    inspect("commit " + hash.slice(0, 8), raw.slice(end + 2));
  }
  // -m includes manual conflict resolutions. Keep distinct versions of a path.
  return changedFiles(text(
    ["diff-tree", "--stdin", "-r", "-m", "--root", "--no-commit-id", ...diff],
    [...commits].join("\n") + "\n",
  ));
}
