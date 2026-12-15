<div align="center">

<img src="src-tauri/icons/128x128.png" width="72" height="72" alt="Life Launcher" />

# Life Launcher

**A local-first Windows desktop app that turns “What should I do?” into “I will do this now.”**

[![CI](https://github.com/Takuyakou/life-launcher/actions/workflows/ci.yml/badge.svg)](https://github.com/Takuyakou/life-launcher/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Takuyakou/life-launcher?style=flat-square)](https://github.com/Takuyakou/life-launcher/releases/latest)
![Windows 10/11 x64](https://img.shields.io/badge/Windows-10%20%2F%2011%20(x64)-2b2922?style=flat-square&logo=windows11&logoColor=f4f0e8)
![Local-First](https://img.shields.io/badge/Data-Local--First-27342b?style=flat-square&labelColor=211f1a)

[日本語](README.md) · **English**

**[Download for Windows](https://github.com/Takuyakou/life-launcher/releases/latest)** · **[Try the Web Demo](https://life-launcher-web.takuyakou.workers.dev)** · [Architecture Overview](docs/OVERVIEW.md)

<img src="docs/screenshots/demo-start.gif" alt="Start a five-minute session, finish it and see the note on the same step" width="840" />

<sub>Generated from synthetic data. In the real app, the apps, files, and instructions attached to the step open as well.</sub>

</div>

---

## What is Life Launcher?

**Pick one step in the center of the screen, open the tools it needs, and start a five-minute timer. Leave a note when you stop so you know where to pick up.**

| Start without deciding | Open your workspace at once | Stay 100% local |
| --- | --- | --- |
| Surfaces **one clear next step** from your active projects, complete with your “Resume here” note from last time. | One click starts the timer and launches the **apps, files, URLs, and instructions** attached to that step. | Settings, sessions, and notes stay **on your own PC**. No account, no cloud sync, no telemetry. |

```mermaid
flowchart LR
  A["1. See one next step<br/>with your Resume here note"] --> B["2. Start for 5 minutes<br/>apps & docs open together"]
  B --> C["3. Finish & record<br/>leave a Resume here note"]
  C --> D["4. Plan your week<br/>pick up to 3 focus projects"]
  D -.-> A
```

---

## Highlights

### 1. Start without hesitation (main screen)

<img src="docs/screenshots/main-dashboard.png" alt="Sunset behind the central timer, Today's Three on the right and the first six of eight next steps below" width="840" />

- **On your first launch.** Pick an example such as Reading to fill in both the project and its first step. Edit the suggestion or start a five-minute timer right away.
- **One step in the center.** Start with five minutes, choose a regular timer or measure elapsed time. Your tools and instructions open with the step. Mini and expanded views are in the top right of the card.
- **Set your pace.** Drag the minutes up or down, scroll in five-minute increments or click to type. If the step has its own duration, the change applies to that step. Otherwise it updates the shared default.
- **Today's Three.** Timer sessions mark items complete. Drag a step into a full list to swap it with an unfinished, inactive item. You can undo a swap. Hide duplicates from the lists below while keeping all three items on the right.
- **Browse without losing your place.** The first six projects appear initially. Expand the list and scroll to the end while keeping your current step and timer in view. Use Other Step to cycle through suggestions, or right-click it to go back.
- **Choose a setting.** By default, the app randomly picks mountains, sea or city at launch and whenever the time of day changes. Pick a scene yourself to keep it, or choose a plain background. You can also lock the light to any of seven times of day. Focus mode dims the surrounding controls while you work.
- **Pick up where you stopped.** Extend a timer or finish and leave a note when prompted. Sessions of at least a minute are recorded locally. After three completions you can stop for the day or keep going.
- **Projects and bulk import.** Combine colors with optional icons. Copy a prompt for ChatGPT or Claude and preview the returned JSON before adding anything.

#### Choose what to do today

<img src="docs/screenshots/today-picker.png" alt="Reading and exercise selected from the candidates on the left, leaving one slot open in Today's Three" width="840" />

One step is enough to start. Click **＋ 今日へ** (Add to today) or drag a candidate into a slot on the right. Drop it on a selected item to insert it just before that item. Drag to reorder, or use `Alt+Up` / `Alt+Down`.

Choose a project at the top to filter both lists. If something is missing, type it in the bottom-left field and click **＋ 追加** (Add). **決定** (Confirm) saves the new wishes and your selection together.

### 2. Open your tools, instructions, and clip collections fast

#### Quick Launcher / Dictionary (`Ctrl+K`)

<img src="docs/screenshots/dictionary.png" alt="Searchable Dictionary showing apps, folders, files, and URLs as tiles" width="810" />

Open apps, folders, files and websites from the sidebar or the Dictionary. Press `Ctrl+K` to open the Dictionary at the pointer and start typing a name or alias. Use `Ctrl+Click` or `Ctrl+Enter` to open several items without closing the window.

Switch between tiles and a list that shows paths and URLs. Drag items in to register them, color-code tabs, duplicate pages or pin the Dictionary to the Windows taskbar separately.

If a registered item moves or changes its name, Life Launcher may ask you to confirm a match before opening it. Use local paths or HTTP and HTTPS URLs. Direct UNC paths to network shares are unsupported.

#### Instruction Viewer (`Ctrl+Alt+T`)

<img src="docs/screenshots/instruction-viewer.png" alt="Markdown guide with a file tree and a live outline" width="840" />

Read Markdown, plain text, HTML, and MHTML (`.mhtml` / `.mht`) in a dedicated window, with live preview while editing Markdown. Search inside the document (`Ctrl+F`), step back and forward through reading history (`Alt+Left` / `Right`), and jump with a live Markdown outline on wider screens. Image ZIP archives open as books with two-page spreads, right-to-left reading, and automatic bookmarking. Press `Ctrl+Alt+T` to bring the hidden viewer back at the pointer with the same document and scroll position.

#### Clip collections (`.clips`)

<img src="docs/screenshots/clips.png" alt="Clip collection: saved X posts and articles shown as cards" width="840" />

Save X posts (photos, videos, GIFs, quotes, and replies; the whole text of long posts, and X articles with their pictures and videos) and web articles (the article text, without ads or related links) locally inside your instruction folder, shown as cards. Favorite, reorder, search, import many links at once, and undo accidental deletions (`Ctrl+Z`). Copy clips as Markdown, or use “Copy for AI” to put them on the clipboard as a PDF that you can paste into an AI chat.

- **In-app search (`Ctrl+F`).** Search across Next Steps, launcher buttons, and instructions (normalizing hiragana/katakana, full-width/half-width, and case). Press `Enter` for a short timer or `Shift+Enter` for a regular timer.

### 3. Review records and plan your week

<img src="docs/screenshots/weekly-planning.png" alt="Weekly priorities beside last week's sessions and completed steps" width="840" />

- **Review & Today's Activity.** See today's logged sessions at the top of the Records Review tab, edit any row inline, or add manual entries.
- **Plan this week.** Review last week's total time, active days, and completed items, then pick up to three focus projects. Items untouched for 14+ days prompt you to make the next step smaller—grounded in facts, with no scores or ratings. Each selection saves immediately. Use the button below the list or the Life Launcher name at the top left to return without starting a timer.

<sub>All screenshots use synthetic data and contain no real user settings, records, or local paths.</sub>

### Common shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+Alt+Space` | Bring up Life Launcher |
| `Ctrl+K` | Show / hide the Dictionary |
| `Ctrl+Click` / `Ctrl+Enter` (Dictionary) | Open an item without closing the Dictionary |
| `Ctrl+Alt+T` | Show / hide the Instruction Viewer |
| `Ctrl+F` | Search within the app (inside an open clip collection, search the collection) |
| `Enter` / `F2` / `Delete` | Start the selected row (promote a wish to Next Step) / Edit / Delete (remove from Today's Three) |
| `T` (with a menu open) | Add to Today's Three |
| `←` / `→` on Other Step | Previous / next candidate |
| `↑` / `↓` on the main screen | Move between controls without changing the timer duration |
| `Enter` on the regular timer duration | Start editing. Use `↑` / `↓` for one-minute steps, `Enter` to save or `Esc` to cancel |
| `Shift+↑` / `Shift+↓` on the regular timer duration | Adjust by five minutes |
| `Ctrl+Z` / `F1` / `Ctrl+W` | Undo / Open the guide / Close (the Dictionary and Instruction Viewer hide) |
| `Menu key` / `Shift+F10` | Open the context menu |

<sub>Global shortcuts (bring up, Dictionary, Instruction Viewer, mini timer) can be changed or cleared freely in Settings.</sub>

---

## Web Demo

Try the core Life Launcher workflow in your browser without installing anything.

**[Open the Web Demo](https://life-launcher-web.takuyakou.workers.dev)**

<img src="docs/screenshots/web-demo.png" alt="Life Launcher Web Demo" width="720" />

> [!TIP]
> Choose a sample step, start a timer and explore the records and instructions. The demo simulates opening apps and files. Reload the page or click Reset to return to the sample data.

---

## Download

Get the latest build from [GitHub Releases](https://github.com/Takuyakou/life-launcher/releases/latest). For version history, see the [CHANGELOG](https://github.com/Takuyakou/life-launcher/blob/main/CHANGELOG.md).

| Format | Filename | Suggested use |
| --- | --- | --- |
| **Installer (recommended)** | `Life-Launcher-v<version>-windows-x64-setup.exe` | Everyday use, with Start menu registration and easy updates |
| **Standalone EXE** | `Life-Launcher-windows-x64.exe` | Run without installing (from v1.6.5 the filename has no version, so replacing it in place keeps shortcuts and autostart working) |
| **Portable ZIP** | `Life-Launcher-v<version>-windows-x64-portable.zip` | Extract to any folder of your choice |

- **Requirements:** Windows 10 or later (x64) and Microsoft Edge WebView2 Runtime.
- **Integrity check:** Verify downloads against `SHA256SUMS.txt` attached to each release.

> [!NOTE]
> - Downloads are currently unsigned, so Windows SmartScreen may show a warning on first launch.
> - All editions, including the ZIP, store user data in `%APPDATA%\life-launcher` (carrying data together on a USB drive is not supported).

---

## Privacy and Security

- **Local storage, no account required.** Settings, session history, notes, backups, and the icon cache live on your PC (`%APPDATA%\life-launcher` or your chosen backup folder). No dedicated server, cloud sync, telemetry, analytics, or crash reporting.
- **Minimal network use.** Direct requests occur only to fetch favicons for registered URLs and to import X posts or web articles into a clip collection (for long posts and X articles, the post's public page is read too). Nothing runs in the background, and no X sign-in or browser cookies are used. Both are bounded by Rust-enforced SSRF guards (blocking local/private addresses and pinning the connection to the checked IP, rechecking redirects, timeouts, and size limits), with least-privilege Tauri capabilities split across all four windows.
- **Clip collections stay local too.** Imported posts, articles, images, and videos are saved in a `name.clips` folder inside your registered instruction folder. The bookmarklets for collecting replies or a whole text only copy the links or the text on the page to the clipboard inside your own browser; the app never touches the browser. The PDF from “Copy for AI” is made on your PC and sent nowhere (you decide whether to paste it).
- **JSON import safety.** Import JSON only from trusted sources. Review and deselect items before importing, or undo immediately from the toast notification.

See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md) for details.

---

## Updating and Backups

There is no automatic updater. Open Settings → Maintenance → “Open release page” to check for updates in your browser (the app itself makes no network request).

1. Exit Life Launcher completely.
2. Back up `%APPDATA%\life-launcher` by copying it to a separate folder.
3. Run the new installer (for the standalone EXE, replace `Life-Launcher-windows-x64.exe` in place; for ZIP, extract and launch).

Your settings, session history, and window positions carry over.

<details>
<summary>Update notes and troubleshooting (uninstall errors / migrating from v1.2)</summary>

- **If the installer cannot uninstall the previous version.** Exit Life Launcher and try again, or select “Do not uninstall” to continue. Your settings and records are preserved.
- **If you revert to an older version.** The older version may lose settings introduced later (such as new colors). Restore your pre-update backup. Versions that change the data format note it in the release notes.
- **If you update from v1.2 to v1.3 or later for the first time.** Startup automatically migrates config schema `2` → `3` after writing a raw backup of the original file. If backup, migration, or validation fails, the original file is left untouched and session records are preserved.

</details>

---

## Development and Technical Information

<details>
<summary>Tech stack and design</summary>

- **Tech stack:** Tauri 2 / Rust / React 18 / TypeScript / Vite 8 / Zod / Motion / Vitest / Playwright
- **Design and specs:** [Overview and architecture](docs/OVERVIEW.md) · [Current specification](docs/spec/current-spec.md) · [Documentation index](docs/README.md)

### Design

- **Least privilege per window.** Tauri 2 capabilities are split across all four windows (main, dictionary, instructions, mini), and favicon fetching and clip imports share one Rust-verified SSRF guard (IP checks after DNS resolution with the connection pinned to that IP, redirect rechecks, size/time limits).
- **Safe saves and migrations.** The config, the session log, and the notes are validated and saved by atomic temp-file replacement (config writes through a serialized queue); migrations always back up first and never overwrite on failure.
- **Three-layer CI quality gates.** Every PR runs the public-safety scan (secrets, local paths, external personal word list), zero-warning ESLint, production build, Vitest unit tests, deterministic Playwright tests (fixed clock + 27 baselines; CORE on every change, FULL before release), Rust `fmt` / `clippy -D warnings` / `cargo test` / `cargo audit`, and `npm audit`.
- **Responsive by design.** Per-second timer ticks are isolated from dashboard re-renders, book-style instructions prefetch in the background, views are code-split, and `prefers-reduced-motion` is respected.

</details>

<details>
<summary>Development setup, builds, test profile, and bundled assets</summary>

### Requirements
- Node.js 24
- Rust stable (MSVC toolchain)

### Basic commands
```powershell
npm.cmd ci
npm.cmd run lint
npm.cmd run build
npm.cmd run test:unit        # Vitest unit tests
npm.cmd run test:e2e:core    # Playwright main layer (CORE)
npm.cmd run test:e2e:full    # Playwright full suite (FULL)
npm.cmd run public:check     # public-safety scan
cargo check --manifest-path src-tauri/Cargo.toml
```

`public:check` requires an external personal word list (`~/.life-launcher-private-terms.txt`, one word per line); personal words are never committed to the repository. See [SECURITY.md](SECURITY.md).

### Development launch and Windows packaging
```powershell
# Start the Tauri development app
npm.cmd run tauri -- dev

# Build a local Windows package
npm.cmd run package:windows
```

### Native testing with a separate profile
Run a test build without closing your everyday copy of Life Launcher. Settings, session records, window state, WebView2 data, and autostart are isolated.

```powershell
# Start from an empty profile, as on first launch
powershell -ExecutionPolicy Bypass -File scripts/start-test-profile.ps1 -Exe release-candidate/v<version>/Life-Launcher-windows-x64.exe

# Start with a copy of your current settings, leaving the originals intact
powershell -ExecutionPolicy Bypass -File scripts/start-test-profile.ps1 -Exe <path-to-exe> -CopyCurrentData
```

You can also pass an absolute path in `LIFE_LAUNCHER_TEST_PROFILE` to `npm.cmd run tauri -- dev` (without `-Profile` the script uses `release-candidate/native-check/profiles/<timestamp>`, or `<system drive>\LifeLauncher-test-profiles\<timestamp>` when the repository is inside the user folder, which the app does not accept as a test profile).

### Bundled assets and libraries
- **Fonts:** [Inter](https://github.com/rsms/inter) and [Noto Sans JP](https://github.com/notofonts/noto-cjk) (`@fontsource-variable/inter`, `@fontsource-variable/noto-sans-jp`, SIL Open Font License 1.1).
- **Animation:** [Motion](https://motion.dev/) (`motion`, MIT License).

</details>

---

## Public Source and License

The public history of this repository starts at Life Launcher v1.0.0. It contains neither the private development history nor actual user data. Specifications and verification records since publication are kept in this repository. Downloadable builds are hosted on GitHub Releases.

No open-source license is granted. The source is available to view. Use, modification, and redistribution require express permission from the copyright holder. All rights reserved.
