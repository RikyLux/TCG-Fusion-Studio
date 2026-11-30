/**
 * Generatore procedurale di creature pixel-art per il dataset demo.
 * Le creature sono inventate: servono a provare l'app senza importare asset di terzi.
 *
 * Una fusione head.body prende testa, orecchie e occhi dalla creatura "head"
 * e corpo, coda e palette dalla creatura "body": l'ordine conta.
 */

export const GRID = 40;

type RGB = readonly [number, number, number];

export interface Genome {
  palette: { primary: RGB; secondary: RGB; accent: RGB };
  head: { radius: number; ears: "pointed" | "round" | "horns" | "antenna" | "crest" | "none"; eyeGap: number; mark: boolean };
  body: { rx: number; ry: number; legs: 2 | 4; tail: "long" | "leaf" | "flame" | "none"; belly: boolean; wings: boolean };
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hsl(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

export function genomeFor(id: number): Genome {
  const rand = mulberry32(id * 7919 + 17);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
  const hue = rand() * 360;
  return {
    palette: {
      primary: hsl(hue, 0.55 + rand() * 0.3, 0.5 + rand() * 0.12),
      secondary: hsl((hue + 30 + rand() * 40) % 360, 0.45, 0.78),
      accent: hsl((hue + 150 + rand() * 60) % 360, 0.75, 0.55),
    },
    head: {
      radius: 6 + Math.floor(rand() * 3),
      ears: pick(["pointed", "round", "horns", "antenna", "crest", "none"] as const),
      eyeGap: 2 + Math.floor(rand() * 2),
      mark: rand() > 0.5,
    },
    body: {
      rx: 7 + Math.floor(rand() * 4),
      ry: 6 + Math.floor(rand() * 3),
      legs: rand() > 0.5 ? 4 : 2,
      tail: pick(["long", "leaf", "flame", "none"] as const),
      belly: rand() > 0.35,
      wings: rand() > 0.75,
    },
  };
}

/** Variante alternativa: stessa creatura, accento e orecchie diversi. */
export function alternateGenome(g: Genome, variant: string): Genome {
  if (!variant) return g;
  const shift = variant.charCodeAt(0) - 96;
  const [r, gr, b] = g.palette.accent;
  return {
    ...g,
    palette: { ...g.palette, accent: [b, r, gr] },
    head: { ...g.head, ears: (["crest", "horns", "pointed", "round"] as const)[shift % 4]!, mark: !g.head.mark },
  };
}

// Colori-indice nella griglia
const EMPTY = 0, PRIMARY = 1, SECONDARY = 2, ACCENT = 3, EYE_WHITE = 4, EYE = 5, SHADE = 6;

export function renderCreature(headG: Genome, bodyG: Genome): Uint8Array {
  const grid = new Uint8Array(GRID * GRID);
  const set = (x: number, y: number, c: number) => {
    if (x >= 0 && y >= 0 && x < GRID && y < GRID) grid[y * GRID + x] = c;
  };
  const get = (x: number, y: number) => (x >= 0 && y >= 0 && x < GRID && y < GRID ? grid[y * GRID + x]! : EMPTY);
  const ellipse = (cx: number, cy: number, rx: number, ry: number, c: number) => {
    for (let y = -ry; y <= ry; y++)
      for (let x = -rx; x <= rx; x++)
        if ((x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1) set(cx + x, cy + y, c);
  };

  const { body } = bodyG;
  const { head } = headG;
  const cx = 20;
  const bodyCy = 27;
  const headCy = bodyCy - body.ry - head.radius + 3;

  // Coda (dietro al corpo)
  if (body.tail !== "none") {
    for (let i = 0; i < 9; i++) {
      const tx = cx + body.rx - 1 + i;
      const ty = bodyCy - Math.round(Math.sin(i / 3) * 4) - i / 2;
      const w = body.tail === "leaf" ? Math.max(0, 2 - Math.abs(i - 6) / 2) : 1;
      ellipse(Math.round(tx), Math.round(ty), Math.round(w), Math.round(w), body.tail === "flame" && i > 5 ? ACCENT : PRIMARY);
    }
  }
  // Ali
  if (body.wings) {
    for (const dir of [-1, 1]) for (let i = 0; i < 6; i++) ellipse(cx + dir * (body.rx + i - 1), bodyCy - 4 - i, 1, 2, SECONDARY);
  }
  // Zampe
  const legXs = body.legs === 4 ? [-body.rx + 2, -3, 3, body.rx - 2] : [-4, 4];
  for (const lx of legXs) for (let y = 0; y < 4; y++) { set(cx + lx, bodyCy + body.ry - 1 + y, PRIMARY); set(cx + lx + 1, bodyCy + body.ry - 1 + y, PRIMARY); }
  // Corpo e pancia
  ellipse(cx, bodyCy, body.rx, body.ry, PRIMARY);
  if (body.belly) ellipse(cx, bodyCy + 2, Math.max(2, body.rx - 4), Math.max(2, body.ry - 3), SECONDARY);

  // Orecchie / corna (prima della testa)
  const top = headCy - head.radius;
  for (const dir of [-1, 1]) {
    const ex = cx + dir * (head.radius - 2);
    switch (head.ears) {
      case "pointed":
        for (let i = 0; i < 5; i++) for (let w = 0; w <= 2 - Math.floor(i / 2); w++) set(ex + dir * w, top + 2 - i, PRIMARY);
        break;
      case "round":
        ellipse(ex, top + 1, 2, 2, PRIMARY);
        set(ex, top + 1, SECONDARY);
        break;
      case "horns":
        for (let i = 0; i < 5; i++) set(ex + dir * Math.floor(i / 2), top + 1 - i, ACCENT);
        break;
      case "antenna":
        for (let i = 0; i < 4; i++) set(ex - dir, top - i, PRIMARY);
        ellipse(ex - dir, top - 5, 1, 1, ACCENT);
        break;
      case "crest":
        if (dir === 1) for (let i = 0; i < 4; i++) ellipse(cx - 2 + i * 2, top - i % 2, 1, 2, ACCENT);
        break;
      case "none":
        break;
    }
  }
  // Testa
  ellipse(cx, headCy, head.radius, head.radius - 1, PRIMARY);
  if (head.mark) ellipse(cx, headCy - head.radius + 3, 1, 1, ACCENT);
  // Occhi
  for (const dir of [-1, 1]) {
    const ex = cx + dir * head.eyeGap;
    set(ex, headCy, EYE_WHITE);
    set(ex, headCy + 1, EYE);
    set(ex + (dir === 1 ? 1 : -1), headCy + 1, EYE);
  }

  // Ombreggiatura in basso a destra
  const shaded = grid.slice();
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++)
      if (get(x, y) === PRIMARY && get(x + 1, y + 1) === EMPTY) shaded[y * GRID + x] = SHADE;
  return shaded;
}

/** Converte la griglia in RGBA, aggiungendo un contorno scuro come negli sprite di battaglia. */
export function toRgba(grid: Uint8Array, headG: Genome, bodyG: Genome): Buffer {
  const { primary, secondary } = bodyG.palette;
  const accent = headG.palette.accent;
  const outline: RGB = [
    Math.round(primary[0] * 0.25),
    Math.round(primary[1] * 0.25),
    Math.round(primary[2] * 0.3),
  ];
  const shade: RGB = [Math.round(primary[0] * 0.72), Math.round(primary[1] * 0.72), Math.round(primary[2] * 0.78)];
  const colors: Record<number, RGB> = {
    [PRIMARY]: primary,
    [SECONDARY]: secondary,
    [ACCENT]: accent,
    [EYE_WHITE]: [250, 250, 250],
    [EYE]: [24, 22, 36],
    [SHADE]: shade,
  };
  const out = Buffer.alloc(GRID * GRID * 4);
  const filled = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID && y < GRID && grid[y * GRID + x] !== EMPTY;
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const i = (y * GRID + x) * 4;
      const c = grid[y * GRID + x]!;
      let rgb: RGB | undefined = colors[c];
      if (!rgb && (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1))) rgb = outline;
      if (!rgb) continue;
      out[i] = rgb[0];
      out[i + 1] = rgb[1];
      out[i + 2] = rgb[2];
      out[i + 3] = 255;
    }
  }
  return out;
}
