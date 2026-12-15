# Public screenshots for Life Launcher v2.1.1

Reviewed on 2026-12-15. Both READMEs use the same eight images. The contact sheet is for visual review. The Windows UI was captured from the application build in Chromium with the Tauri mock, a fixed clock, bundled fonts, reduced motion and synthetic data. No installed profile or design prototype is used.

| File | Pixels | Inspection |
| --- | --- | --- |
| `main-dashboard.png` | 1366 × 864 | PASS. Sunset, central controls, Today's Three, six of eight next steps and the button to show two more. The window buttons are visible. |
| `today-picker.png` | 900 × 668 | PASS. Two selected steps, one open slot, both candidate lists and the quick input. |
| `dictionary.png` | 810 × 544 | PASS. Search and distinct icons for the editor, folder and website. |
| `instruction-viewer.png` | 1080 × 800 | PASS. Sample reading notes with a file tree, current heading and page outline. |
| `clips.png` | 1080 × 800 | PASS. Fictional posts and articles from `publicClipFixtures.ts`, with images drawn by `syntheticPhotoPng`. |
| `weekly-planning.png` | 1280 × 768 | PASS. Both priorities, last week's figures, the return button and the full AI card are visible. |
| `contact-sheet.png` | 1280 × 2345 | PASS. All six Windows stills, including weekly planning. |
| `demo-start.gif` | 1160 × 620 | PASS. Six frames, 12.8 seconds. A caption during focus explains the shortened five-minute countdown. The note appears on the same step after the session ends. |
| `web-demo.png` | 1440 × 900 | PASS. First viewport of the separately deployed public Web Demo. |

The home and dictionary captures matched the previous files byte for byte. The picker is new. The six GIF frames use a step outside Today's Three, so the resume note is available. The time compression caption is for the demo only. No real accounts, device paths, browser controls or desktop notifications were visible. The PNGs contain only IHDR, IDAT and IEND chunks. The GIF has no format tags.

## Reproduce the Windows images

Run from the repository root in PowerShell with Playwright Chromium and FFmpeg installed. The [capture test](../../tests/e2e/manual/public-screenshots.spec.ts) uses the [public fixture](../../tests/e2e/support/fixtures.ts) and [sample clips](../../tests/e2e/support/publicClipFixtures.ts). The test waits for fonts and motion to settle. With no environment variables it writes the six stills and the sheet here. To review a new set separately, run the following in a fresh shell.

```powershell
$env:PUBLIC_SCREENSHOT_DIR = Join-Path $env:TEMP ("life-launcher-" + [guid]::NewGuid())
$env:PUBLIC_DEMO_FRAMES = Join-Path $env:PUBLIC_SCREENSHOT_DIR "frames"
npm.cmd run screenshot:public
if ($LASTEXITCODE) { throw "Capture failed" }
ffmpeg -framerate 1/2 -i "$env:PUBLIC_DEMO_FRAMES/%d.png" -filter_complex "split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3" -loop 0 -final_delay 280 -map_metadata -1 "$env:PUBLIC_SCREENSHOT_DIR/demo-start.gif"
```

## Capture the Web Demo and review

Open the [public site](https://life-launcher-web.takuyakou.workers.dev/) in a fresh browser context at 1440 × 900, device scale 1. Wait for the page and fonts to load, keep the page at the top and save just the viewport as `web-demo.png`. The site has its own release schedule.

Compare each image and all GIF frames at full size and at the widths used by both READMEs. Check the data, controls, text, image metadata and links. Copy only the nine reviewed files here and discard temporary frames and comparisons.
