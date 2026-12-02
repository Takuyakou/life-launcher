// V165 PR 2.7: a tiny opt-in render counter for the Playwright tests that prove the timer tick no
// longer re-renders the dashboard. It costs one property read per render and does nothing unless a
// test installs `window.__LIFE_LAUNCHER_RENDER_PROBE__` before the app loads. This follows the same
// idea as the existing visual QA bridge: a runtime test seam, never a product feature.

type RenderCounters = Record<string, number>;

type ProbeWindow = Window & { __LIFE_LAUNCHER_RENDER_PROBE__?: RenderCounters };

export function probeRender(name: string): void {
  const counters = (window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__;
  if (!counters) return;
  counters[name] = (counters[name] ?? 0) + 1;
}
