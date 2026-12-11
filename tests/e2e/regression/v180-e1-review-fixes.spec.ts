import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// v1.8.0 E1: the screen side of the fixes from the adversarial review (2026-12-11).
// - H-15: an image map's areas are links the viewer does not catch; they are removed.

const ROOT = "C:\\PublicDemo\\Instructions";

async function openDocument(page: Page, name: string, document: string) {
  const fixture: VisualQaFixture = createPublicFixture();
  const path = `${ROOT}\\${name}`;
  fixture.instructionDocuments = { [path]: document };
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(path)}`);
}

const MAP_BODY = `<p id="before">地図の前</p>
<img id="mapped" usemap="#places" src="data:image/png;base64,iVBORw0KGgo=" alt="地図">
<map name="places"><area id="spot" shape="rect" coords="0,0,10,10" href="https://example.com/elsewhere"></map>
<p id="after">地図の後</p>`;

test("v1.8.0 E1 an HTML document's image map is removed (its areas would move the page)", async ({
  page,
}) => {
  await openDocument(page, "map.html", `<!doctype html><html><body>${MAP_BODY}</body></html>`);
  const frame = page.frameLocator(".instructionHtmlFrame");
  await expect(frame.getByText("地図の後")).toBeVisible();
  await expect(frame.locator("map, area")).toHaveCount(0);
  await expect(frame.locator("img[usemap]")).toHaveCount(0);
});

test("v1.8.0 E1 a Markdown document's image map is removed too", async ({ page }) => {
  await openDocument(page, "map.md", `# 地図\n\n${MAP_BODY}\n`);
  const body = page.getByLabel("手順書本文");
  await expect(body.getByText("地図の後")).toBeVisible();
  await expect(body.locator("map, area, img[usemap]")).toHaveCount(0);
});
