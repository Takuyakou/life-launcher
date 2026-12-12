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
];
export function drawLandscape(canvas: HTMLCanvasElement, scene: number, period: number) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const w = 700,
    h = 300;
  const [top, mid, low, far, near, wood, front, light] = colors[period]! as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  let seed = 61091;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const night = period >= 5 || period === 0;
  const space = scene === 2;
  const x = 556,
    y = [163, 137, 84, 102, 139, 105, 87][period]!;
  c.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  const fill = (paint: string | CanvasGradient) => {
    c.fillStyle = paint;
    c.fillRect(0, 0, w, h);
  };
  const gradient = c.createLinearGradient(0, 0, 0, 192);
  gradient.addColorStop(0, space ? "#060921" : top);
  gradient.addColorStop(0.6, space ? top : mid);
  gradient.addColorStop(1, space ? mid : low);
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
  if (space || night) {
    for (let i = 0; i < (space ? 600 : 228); i++) {
      c.globalAlpha = random() * 0.78 + 0.14;
      circle(
        random() * w,
        random() * (space ? h : 178),
        0.3 + random() ** 4 * 1.1,
        i % 4 ? "#fffdf2" : "#acdfff",
      );
    }
    c.globalAlpha = 1;
  }
  if (space) {
    const planet = c.createRadialGradient(518, 72, 1, 552, 124, 72);
    planet.addColorStop(0, low);
    planet.addColorStop(0.48, mid);
    planet.addColorStop(0.77, near);
    planet.addColorStop(1, "#111123");
    c.strokeStyle = light + "ac";
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(550, 126, 104, 20, -0.28, Math.PI, Math.PI * 2);
    c.stroke();
    circle(550, 126, 53, planet);
    c.beginPath();
    c.ellipse(550, 126, 104, 20, -0.28, 0, Math.PI);
    c.stroke();
    circle(434, 67, 8, light);
    circle(370, 970, 769, light);
    circle(370, 983, 780, front);
    glow(578, 234, 150, mid + "55");
    return;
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
