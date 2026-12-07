import { expect, test } from "vitest";
import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import {
  anchoredDictionaryPosition,
  resolveDictionaryWindowGeometry,
} from "../../src/dictionaryWindow";

// V165 PR 2: the geometry helper only reads the four numbers below, but the Tauri types name
// PhysicalPosition / PhysicalSize, so the fixture builds those instead of a plain object.
function monitor(left: number, top: number, width: number, height: number) {
  return {
    workArea: {
      position: new PhysicalPosition(left, top),
      size: new PhysicalSize(width, height),
    },
  };
}

test("Dictionary keeps its saved position when it is already on the main monitor", () => {
  expect(
    resolveDictionaryWindowGeometry(
      { x: 2100, y: 120 },
      { width: 760, height: 520 },
      monitor(1920, 0, 1920, 1040),
    ),
  ).toEqual({
    position: { x: 2100, y: 120 },
    size: { width: 760, height: 520 },
  });
});

test("Dictionary moves to the center of the monitor containing the main window", () => {
  expect(
    resolveDictionaryWindowGeometry(
      { x: 200, y: 100 },
      { width: 760, height: 520 },
      monitor(1920, 0, 1920, 1040),
    ),
  ).toEqual({
    position: { x: 2500, y: 260 },
    size: { width: 760, height: 520 },
  });
});

test("Dictionary stays inside a smaller negative-coordinate work area", () => {
  expect(
    resolveDictionaryWindowGeometry(
      { x: 100, y: 100 },
      { width: 1200, height: 900 },
      monitor(-1024, -200, 1024, 768),
    ),
  ).toEqual({
    position: { x: -1008, y: -184 },
    size: { width: 992, height: 736 },
  });
});

// V165 PR 4a.9: the shortcut key puts the dictionary's centre on the anchor (the mouse cursor, or
// the middle of the monitor in use), kept inside that monitor's work area.
const size = { width: 760, height: 520 };
const secondMonitor = monitor(1920, 0, 1920, 1040);

test("Shortcut: the dictionary's centre goes on the cursor", () => {
  const anchor = { x: 2600, y: 500 };
  expect(anchoredDictionaryPosition(anchor, size)).toEqual({ x: 2220, y: 240 });
  expect(
    resolveDictionaryWindowGeometry(anchoredDictionaryPosition(anchor, size), size, secondMonitor),
  ).toEqual({ position: { x: 2220, y: 240 }, size });
});

test("Shortcut: near the corner of the monitor, the dictionary stays inside it", () => {
  const anchor = { x: 3830, y: 1030 };
  expect(
    resolveDictionaryWindowGeometry(anchoredDictionaryPosition(anchor, size), size, secondMonitor),
  ).toEqual({ position: { x: 3840 - 760 - 16, y: 1040 - 520 - 16 }, size });
});

test("Shortcut: a cursor on the taskbar (outside the work area) puts the dictionary in the middle", () => {
  const anchor = { x: 2000, y: 1070 };
  expect(
    resolveDictionaryWindowGeometry(anchoredDictionaryPosition(anchor, size), size, secondMonitor),
  ).toEqual({ position: { x: 2500, y: 260 }, size });
});
