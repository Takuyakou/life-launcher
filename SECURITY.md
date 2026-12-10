# Security Policy

## Supported Version

Security fixes are evaluated for the latest release on the GitHub Releases page. Older releases may not receive fixes.

## Reporting A Vulnerability

Do not include exploit details, credentials, tokens, private paths, or personal data in a public GitHub Issue.

Please report vulnerabilities privately through GitHub Private Vulnerability Reporting: open the repository's Security tab and choose "Report a vulnerability".

Please include the affected version, a concise reproduction, impact, and any suggested mitigation. Avoid accessing data that does not belong to you.

## Scope Notes

Life Launcher is a local-first Windows desktop application. Registered apps, files, folders, URLs, instruction folders, session records, and notes are user-controlled local inputs. URL favicon retrieval and clip collection imports (X posts and web articles) are network-facing and are intentionally bounded by destination validation after name resolution, redirect limits, timeouts, response-size limits, and content-type checks (with image decoding checks for favicons). Clip imports do not sign in to X and do not use browser cookies. Clip collections, their saved media, and the PDFs made by "Copy for AI" are local files. Life Launcher opens the apps, files, folders, and URLs that the user registers. Do not import JSON from an untrusted source. The import shows a preview before applying it. Right after an import, it can be undone from the notification, as long as nothing else has changed since.

## Development Secrets

- AI tool settings files are never committed, and commands that contain secrets are never allowed.
- The public-safety scan (`npm run public:check`) also stops personal words, such as names, usernames and sites the maintainer uses. Those words are never written in this repository, not even as samples or hashes. The scan reads them from a file outside the repository (`~/.life-launcher-private-terms.txt`, one word per line) or from the `PUBLIC_SAFETY_PRIVATE_TERMS` environment variable (a GitHub Secret in CI), and it stops when neither is set. Findings name a word only by its number in the list.
- Examples and tests use synthetic values only.
