// Each frame is a still illustration. Coordinates use a 700 × 300 design space.
// Seeded detail keeps the same horizon across reflows, time changes and windows.
const colors = [
  ["#343567", "#c389b2", "#ffc990", "#776191", "#493961", "#211f39", "#111223", "#fff1cd"],
  ["#7375ad", "#ff998b", "#ffdb93", "#be7276", "#804b67", "#443051", "#17182b", "#fff3bc"],
  ["#2677c1", "#76bde7", "#e8f8fc", "#6497b7", "#3b6988", "#1e4756", "#0b2536", "#ffffdf"],
  ["#456ba5", "#96bad7", "#ffda96", "#868396", "#625977", "#34334e", "#171928", "#fff2c0"],
  ["#594c78", "#e78159", "#ffd389", "#b76652", "#77404b", "#3b283f", "#131321", "#ffec9b"],
  ["#101a40", "#354575", "#886986", "#494467", "#2b2b50", "#1a1c35", "#0c1021", "#f4f4db"],
  ["#060b22", "#15264f", "#394775", "#28294d", "#191e39", "#10142c", "#070917", "#dae7ff"],
] as const;
export function drawLandscape(canvas: HTMLCanvasElement, scene: number, period: number) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const w = 700,
    h = 300;
  const palette = colors[period]!;
  if (scene === 2) {
    drawCity(c, period, palette);
    return;
  }
  const [top, mid, low, far, near, wood, front, light] = palette;
  let seed = 61091;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const night = period >= 5 || period === 0;
  const x = 556,
    y = [163, 137, 84, 102, 139, 105, 87][period]!;
  c.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  const fill = (paint: string | CanvasGradient) => {
    c.fillStyle = paint;
    c.fillRect(0, 0, w, h);
  };
  const gradient = c.createLinearGradient(0, 0, 0, 192);
  gradient.addColorStop(0, top);
  gradient.addColorStop(0.6, mid);
  gradient.addColorStop(1, low);
  fill(gradient);
  const glow = (px: number, py: number, r: number, color: string) => {
    const g = c.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + "00");
    fill(g);
  };
  glow(x, y, night ? 101 : 206, light + (night ? "44" : "8c"));
  const circle = (px: number, py: number, r: number, color: string | CanvasGradient) => {
    c.fillStyle = color;
    c.beginPath();
    c.arc(px, py, r, 0, Math.PI * 2);
    c.fill();
  };
  if (night) {
    for (let i = 0; i < 228; i++) {
      c.globalAlpha = random() * 0.78 + 0.14;
      circle(
        random() * w,
        random() * 178,
        0.3 + random() ** 4 * 1.1,
        i % 4 ? "#fffdf2" : "#acdfff",
      );
    }
    c.globalAlpha = 1;
  }
  if (period !== 0) {
    circle(x, y, night ? 16 : 27, light);
    if (period === 6) circle(x - 6, y - 5, 15, "#192953");
  }
  for (let i = 0; i < 34; i++) {
    const px = random() * w,
      py = 15 + random() * 120;
    c.fillStyle = light + (night ? "0a" : "26");
    c.beginPath();
    c.ellipse(px, py, random() * 45 + 8, random() * 2 + 0.5, -0.04, 0, 2 * Math.PI);
    c.fill();
  }
  if (scene === 1) {
    const sea = c.createLinearGradient(0, 166, 0, 295);
    sea.addColorStop(0, near);
    sea.addColorStop(0.52, wood);
    sea.addColorStop(1, front);
    c.fillStyle = sea;
    c.fillRect(0, 166, w, 140);
    for (let i = 0; i < 1380; i++) {
      const py = random() ** 1.6 * 125,
        px = random() * w;
      const reflected = Math.abs(px - x) < random() * (36 + py * 0.6);
      c.fillStyle = reflected ? light + "a8" : i % 3 ? low + "33" : front + "99";
      c.fillRect(px, 166 + py, 2 + random() * 19, 0.4 + py / 100);
    }
    c.fillStyle = wood;
    c.beginPath();
    c.moveTo(590, 167);
    c.lineTo(649, 151);
    c.lineTo(658, 153);
    c.lineTo(700, 136);
    c.lineTo(700, 167);
    c.fill();
    return;
  }
  const ridge = (points: number[], color: string, trees: number) => {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, h);
    const heights: number[] = [];
    for (let i = 0; i <= w; i++) {
      const at = (i / w) * (points.length - 1),
        n = Math.min(points.length - 2, Math.floor(at));
      const py =
        points[n]! +
        (points[n + 1]! - points[n]!) * (at - n) +
        2 * Math.sin(i * 0.13) +
        Math.sin(i * 0.34) +
        random() * 2;
      heights.push(py);
      c.lineTo(i, py);
    }
    c.lineTo(w, h);
    c.closePath();
    c.fill();
    if (!trees) return;
    c.beginPath();
    for (let i = 2; i < w; i += 2) {
      const py = heights[i]! + 3,
        size = (0.24 + random() ** 2) * trees;
      c.moveTo(i, py - size);
      for (const sign of [1, -1]) {
        c.moveTo(i, py - size);
        for (let j = 1; j <= 5; j++) {
          c.lineTo(i + sign * size * (0.04 + 0.022 * j), py - size * (1 - j / 5));
          c.lineTo(i, py - size * (1 - j / 5 + 0.08));
        }
        c.lineTo(i, py);
      }
    }
    c.fill();
  };
  ridge([132, 96, 140, 120, 151, 118, 154, 130, 111, 151, 121, 161, 126, 141, 103], far, 0);
  ridge([170, 132, 165, 143, 169, 139, 184, 161, 148, 183, 153, 179, 163, 142, 120], near, 0);
  ridge([181, 192, 148, 179, 170, 160, 178, 183, 194, 211, 188, 216, 191, 170, 153], wood, 20);
  ridge([202, 186, 211, 197, 199, 196, 212, 207, 228, 240, 230, 261, 225, 203, 178], front, 31);
  ridge([269, 272, 243, 260, 241, 270, 293, 249, 209], "#0c101b", 43);
}

// Same riverside skyline as the web demo, with the lights changing over the day.
// Keep the random sequence independent of the hour so the buildings stay put.
function drawCity(c: CanvasRenderingContext2D, period: number, palette: (typeof colors)[number]) {
  const [top, mid, low, far, near, wood, front, light] = palette;
  const night = period === 0 || period >= 5;
  const lit = night || period === 4;
  const dusk = period === 5;
  const pi = Math.PI;
  const { width, height } = c.canvas;
  c.setTransform(width / 1400, 0, 0, height / 600, 0, 0);
  let n = 7931;
  function rnd() {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  }
  function grad(y1: number, y2: number, ...colors: string[]) {
    const g = c.createLinearGradient(0, y1, 0, y2);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  function rect(x: number, y: number, w: number, h: number, color: string | CanvasGradient) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function line(x: number, y: number, u: number, v: number, color: string, k = 1) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    c.strokeStyle = color;
    c.lineWidth = k;
    c.stroke();
  }
  function circle(x: number, y: number, r: number, color: string | CanvasGradient) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, pi * 2);
    c.fill();
  }
  function shape(color: string, ...p: number[]) {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i]!, p[i + 1]!);
    c.closePath();
    c.fill();
  }
  function glow(x: number, y: number, r: number, hex: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, hex);
    g.addColorStop(1, hex.slice(0, 7) + "00");
    circle(x, y, r, g);
  }
  function ground(fn: (x: number) => number, color: string, grain = 0) {
    c.beginPath();
    c.moveTo(-20, 610);
    for (let i = -20; i <= 1510; i += 2) c.lineTo(i, fn(i) + rnd() * grain);
    c.lineTo(1510, 610);
    c.fillStyle = color;
    c.fill();
  }
  function tree(a: number, b: number, height: number, color: string) {
    const size = height / 120;
    c.save();
    c.translate(a, b);
    c.scale(size, size);
    rect(-2, -92, 4, 95, color);
    for (let j = 0; j < 10; j++) {
      const l = 6 + j * 2,
        v = -120 + j * 10;
      for (const sign of [-1, 1]) {
        const width = sign * l * (0.8 + rnd() * 0.36);
        shape(color, 0, v, width, v + 19, 0, v + 25);
      }
    }
    c.restore();
  }
  rect(
    0,
    0,
    1400,
    600,
    dusk ? grad(0, 355, "#0a1731", "#273766", "#805c86", "#f69d80") : grad(0, 355, top, mid, low),
  );
  for (let i = 0; i < 255; i++) {
    const x = rnd() * 1480,
      y = rnd() * 255,
      r = 0.24 + rnd() ** 4 * 1.25;
    if (night) circle(x, y, r, i % 5 ? "#fff2d095" : "#b8dcffa6");
  }
  if (night) {
    glow(1130, 164, 98, "#ffcf9845");
    c.save();
    c.beginPath();
    c.arc(1130, 164, 26, 0, pi * 2);
    c.clip();
    c.fillStyle = "#fff2c9";
    c.beginPath();
    c.rect(1100, 134, 60, 60);
    c.arc(1119, 154, 26, 0, pi * 2);
    c.fill("evenodd");
    c.restore();
  } else {
    const y = period === 2 ? 186 : period === 3 ? 211 : 238;
    glow(1130, y, 214, light + "8c");
    circle(1130, y, 45, light);
  }
  for (let i = 0; i < 35; i++) {
    const a = rnd() * 1450,
      b = 186 + rnd() * 139;
    c.beginPath();
    c.ellipse(a, b, rnd() * 109 + 13, 0.4 + rnd() * 3, -0.04, 0, pi * 2);
    c.fillStyle = night ? "#ffb89e24" : light + "30";
    c.fill();
  }
  const panes = lit
    ? ["#ffca87e8", "#aacaeeab", "#ffdfad8c", "#98a9d55e"]
    : [light + "73", low + "66", mid + "88", front + "33"];
  function skyline(base: number, low: number, high: number, colors: string[], scale: number) {
    for (let a = -1; a < 1450;) {
      const bw = (14 + rnd() * 30) * scale,
        bh = low + rnd() ** 2 * (high - low),
        b = base - bh;
      const color = colors[Math.floor(rnd() * colors.length)]!;
      rect(a, b, bw, bh + 2, color);
      rect(a, b, bw * 0.25, bh, "#0f112038");
      if (rnd() < 0.45) rect(a + bw * 0.2, b - 5, bw * 0.46, 6, color);
      if (rnd() < 0.29) {
        line(a + bw * 0.5, b, a + bw * 0.5, b - 14, color, 1.4);
        circle(a + bw * 0.5, b - 14, 1, "#ff9a83");
      }
      for (let i = 4; i < bw - 3; i += 6 * scale)
        for (let j = 5; j < bh - 4; j += 8 * scale)
          if (rnd() < 0.48)
            rect(
              a + i,
              b + j,
              scale * (1.8 + rnd() * 2),
              scale * (1.5 + rnd()),
              panes[(i * j) % 3 < 1 ? 0 : 1 + Math.floor(rnd() * 3)]!,
            );
      a += bw + 1;
    }
  }
  skyline(366, 28, 109, dusk ? ["#645475", "#735974", "#504c70"] : [far, far, near], 0.79);
  skyline(383, 25, 111, dusk ? ["#34315a", "#3e385a", "#282b4e"] : [near, wood, near], 1.14);
  const tx = 986;
  glow(tx, 275, 110, "#ffad5a3a");
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 21; i++) {
      const y = 216 + i * 8,
        a = tx + sign * (4 + (i / 21) ** 2 * 40),
        b = tx + sign * (4 + ((i + 1) / 21) ** 2 * 40);
      line(a, y, b, y + 8, lit ? "#ffc181" : "#bd503a", 3);
      line(a, y, tx - (a - tx), y + 8, "#ff9d61", 1.4);
    }
    line(tx, 135, tx + sign * 5, 225, lit ? "#ffcc91" : "#b34633", 2);
  }
  line(tx, 111, tx, 203, lit ? "#ffb577" : "#b34633", 2);
  circle(tx, 111, 2.2, "#ff7452");
  glow(tx, 111, 12, "#ff805c98");
  for (const [b, size] of [
    [207, 20],
    [268, 38],
  ] as const) {
    rect(tx - size / 2, b, size, 11, "#362c42");
    rect(tx - size / 2, b + 2, size, 4, "#fff0b8");
    glow(tx, b, 28, "#ffad593f");
  }
  skyline(387, 19, 57, dusk ? ["#191e36", "#222338"] : [wood, front], 1.37);
  rect(
    0,
    388,
    1500,
    590,
    dusk ? grad(386, 583, "#473e66", "#232c50", "#0f182e") : grad(386, 583, near, wood, front),
  );
  for (let i = 0; i < 3500; i++) {
    const xx = rnd() * 1440,
      dy = rnd() ** 2 * 197;
    rect(
      xx,
      388 + dy,
      2 + rnd() * 18,
      0.55 + rnd(),
      Math.cos(xx * 0.057) + Math.sin(xx * 0.13) > 0.54 && rnd() > 0.48
        ? lit
          ? "#ffb5799c"
          : light + "77"
        : "#9dbafa26",
    );
  }
  for (let i = 0; i < 120; i++) {
    const yy = rnd() ** 1.6 * 134;
    rect(tx + (rnd() - 0.5) * (18 + yy * 0.38), 388 + yy, rnd() * 12 + 1, 1.5, "#ffbd7290");
  }
  for (const a of [730, 1220]) {
    rect(a - 6, 275, 12, 166, "#151832");
    line(a - 4, 279, a - 4, 431, "#bf846e", 1.5);
    rect(a - 6, 276, 12, 4, "#ffca92");
    for (const side of [-1, 1])
      for (let i = 0; i < 245; i += 8) {
        const cable = (t: number) => 277 + 119 * (1 - (1 - t / 245) ** 2);
        line(a + side * i, cable(i), a + side * (i + 8), cable(i + 8), "#1a1a34", 2.3);
        line(a + side * i, cable(i), a + side * i, 415, "#272441bf");
        if (i % 16 === 0) circle(a + side * i, cable(i), 1.45, "#ffda9f");
      }
  }
  rect(0, 412, 1500, 10, "#141730");
  for (let i = 3; i < 1450; i += 15) rect(i, 412, 6, 1.8, "#ffcd85");
  ground((a) => 469 + 62 * Math.sin(a / 150 + 1.6), "#101526", 14);
  for (let a = 1190; a < 1440; a += 9) tree(a, 534, 45 + (a - 1190) * rnd(), "#0c1120");
}
