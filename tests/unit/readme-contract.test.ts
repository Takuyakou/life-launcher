import { expect, test } from "vitest";
import { marked } from "marked";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const version = JSON.parse(readFileSync("package.json", "utf8")).version as string;
const changelog = readFileSync("CHANGELOG.md", "utf8");
const publishedVersion = changelog.match(/^## (\d+\.\d+\.\d+) - /m)?.[1];
const readmes = ["README.md", "README.en.md"];
const releasesUrl = "https://github.com/Takuyakou/life-launcher/releases";
/**
 * The release files of one version. From v1.6.5 the standalone exe has no version in its name
 * (replacing it in place keeps shortcuts and autostart); the installer and the ZIP keep it.
 */
function releaseBinaries(release: string) {
  const versionless = release.localeCompare("1.6.5", undefined, { numeric: true }) >= 0;
  return [
    `Life-Launcher-v${release}-windows-x64-setup.exe`,
    versionless ? "Life-Launcher-windows-x64.exe" : `Life-Launcher-v${release}-windows-x64.exe`,
    `Life-Launcher-v${release}-windows-x64-portable.zip`,
  ];
}
const publishedBinaries = releaseBinaries(publishedVersion ?? "0.0.0");
const publishedAssets = [...publishedBinaries, "SHA256SUMS.txt"];
const downloadTargets = [
  releasesUrl,
  `${releasesUrl}/latest`,
  `${releasesUrl}/tag/v${publishedVersion}`,
  ...publishedAssets.flatMap((asset) => [
    `${releasesUrl}/download/v${publishedVersion}/${asset}`,
    `${releasesUrl}/latest/download/${asset}`,
  ]),
];

test("published documentation does not describe a newer version than the app", () => {
  expect(publishedVersion).toBeDefined();
  expect(version.localeCompare(publishedVersion!, undefined, { numeric: true })).toBeGreaterThanOrEqual(0);
});

for (const file of readmes) {
  test(`${file} describes current downloads and links to existing local documents`, () => {
    const text = readFileSync(file, "utf8");
    const links: { href: string; text: string }[] = [];
    const paths: string[] = [];
    marked.walkTokens(marked.lexer(text), (token) => {
      if (token.type === "link") links.push({ href: token.href, text: token.text });
      if (token.type === "link" || token.type === "image") paths.push(token.href);
      if (token.type === "html") {
        for (const match of token.text.matchAll(/\b(src|href)=["']([^"']+)["']/g)) {
          paths.push(match[2]);
          if (match[1] === "href") links.push({ href: match[2], text: token.text });
        }
      }
    });
    expect(links.map((link) => link.href)).toContain(`${releasesUrl}/latest`);
    for (const link of links) {
      const isReleaseUrl = /^https?:\/\//i.test(link.href) &&
        /^\/[^/]+\/[^/]+\/releases(?:\/|$)/.test(new URL(link.href).pathname);
      if (
        isReleaseUrl ||
        /download|GitHub Releases|\u30c0\u30a6\u30f3\u30ed\u30fc\u30c9|Life-Launcher-v|SHA256SUMS/i.test(link.text)
      ) {
        expect(downloadTargets, `${file}: incorrect download target ${link.href}`).toContain(link.href);
      }
    }
    const placeholder = file === "README.md" ? "<バージョン>" : "<version>";
    for (const name of releaseBinaries(version)) {
      expect(text).toContain(name.replace(`-v${version}-`, `-v${placeholder}-`));
    }
    const downloadSection =
      text.match(/## (?:ダウンロード|Download)\r?\n([\s\S]*?)(?=\r?\n## )/)?.[1] ?? "";
    expect(downloadSection).not.toMatch(/Life-Launcher-v\d+\.\d+\.\d+/);
    expect(downloadSection).toContain("GitHub Releases");
    expect(downloadSection).toContain("CHANGELOG.md");
    for (const path of paths.filter((path) => !/^https?:/.test(path))) {
      expect(existsSync(resolve(path)), `${file}: missing ${path}`).toBe(true);
    }
    // The published README never grows a per-version change section.
    expect(text).not.toMatch(/^##\s+(?:Changes In\s+)?v\d+\.\d+\.\d+(?:の変更)?\s*$/m);
  });
}

test("docs/ keeps the six entry points, their version and their links", () => {
  expect(readdirSync("docs").sort()).toEqual([
    "OVERVIEW.md",
    "README.md",
    "archive",
    "releases",
    "screenshots",
    "spec",
  ]);
  expect(existsSync("docs/README.md")).toBe(true);
  expect(existsSync("docs/archive/README.md")).toBe(true);
  expect(readdirSync("docs/releases").every((name) => /^v\d+\.\d+\.\d+\.md$/.test(name))).toBe(
    true,
  );
  for (const file of ["docs/OVERVIEW.md", "docs/spec/current-spec.md"]) {
    const text = readFileSync(file, "utf8");
    expect(text, file).toMatch(new RegExp(`^- \\*\\*対象バージョン\\*\\*: ${version}$`, "m"));
  }
  for (const file of [
    "docs/README.md",
    "docs/OVERVIEW.md",
    "docs/spec/current-spec.md",
    "docs/archive/README.md",
  ]) {
    const text = readFileSync(file, "utf8");
    const paths = [
      ...[...text.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]),
      ...[...text.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)].map((match) => match[1]),
    ];
    for (const raw of paths) {
      if (/^(?:[a-z]+:)?\/\//i.test(raw) || raw.startsWith("#") || raw.startsWith("mailto:")) {
        continue;
      }
      const target = raw.split("#")[0];
      if (!target) continue;
      expect(existsSync(resolve(dirname(file), target)), `${file}: missing ${raw}`).toBe(true);
    }
  }
});

test("app metadata agrees and published notes match the changelog", () => {
  const cargoManifest = readFileSync("src-tauri/Cargo.toml", "utf8");
  const cargoLock = readFileSync("src-tauri/Cargo.lock", "utf8");
  const tauriConfig = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  const releaseNotesPath = `docs/releases/v${publishedVersion}.md`;

  expect(cargoManifest).toMatch(new RegExp(`^version = "${version}"$`, "m"));
  expect(cargoLock).toMatch(
    new RegExp(`name = "life-launcher"\\r?\\nversion = "${version}"`),
  );
  expect(tauriConfig.version).toBe(version);
  expect(existsSync(releaseNotesPath)).toBe(true);

  const releaseNotes = readFileSync(releaseNotesPath, "utf8");
  for (const name of releaseBinaries(publishedVersion!)) {
    expect(releaseNotes).toContain(name);
  }
});
