import sharp from "sharp";
import { config } from "../config.js";
import type { ArtConcept, ProviderId } from "../domain.js";
import { hash } from "../lib/ids.js";
import { ProviderError } from "../lib/errors.js";
import type { AnalysisProvider, ImageInput, ImageProvider, ImageRequest, ImageResult } from "./types.js";

/**
 * Provider simulati, usati automaticamente quando manca la API key.
 * Producono illustrazioni segnaposto (sfondo procedurale + sprite ingrandito)
 * con latenza e, opzionalmente, errori casuali: permettono di provare coda,
 * galleria ed export senza costi. Sono sempre marcati come "mock" nella UI.
 */

const THEMES: ReadonlyArray<{ keywords: RegExp; sky: [string, string]; ground: string; glow: string; particles: string }> = [
  { keywords: /\b(ocean|sea|water|underwater|mare|oceano|acqua)\b/i, sky: ["#0b3d63", "#4fb3d9"], ground: "#0a2a44", glow: "#9fe8ff", particles: "#d6f6ff" },
  { keywords: /\b(volcan\w*|lava|fire|flame|fuoco|inferno)\b/i, sky: ["#2a0a0a", "#d9531e"], ground: "#1a0505", glow: "#ffb347", particles: "#ffd27a" },
  { keywords: /\b(forest|jungle|foresta|bosco|giungla|grove)\b/i, sky: ["#0f2e1d", "#6fbf73"], ground: "#0b1f14", glow: "#d7ffb0", particles: "#f4ffc9" },
  { keywords: /\b(night|space|cosmic|stars|notte|spazio|stelle|galaxy)\b/i, sky: ["#070720", "#3a2a7a"], ground: "#05051a", glow: "#b8a4ff", particles: "#ffffff" },
  { keywords: /\b(dark fantasy|gothic|ruins|rovine|haunted|grim)\b/i, sky: ["#111018", "#4a3b52"], ground: "#0a090e", glow: "#c06cff", particles: "#e0c8ff" },
  { keywords: /\b(snow|ice|frozen|neve|ghiaccio|glacier)\b/i, sky: ["#2d4a6b", "#dbeaf7"], ground: "#9fb8cf", glow: "#ffffff", particles: "#ffffff" },
  { keywords: /\b(desert|sand|deserto|dune|canyon)\b/i, sky: ["#6b3a1f", "#f2c27b"], ground: "#8a5a2b", glow: "#fff1c2", particles: "#ffe7a8" },
  { keywords: /\b(watercolou?r|acquerello|pastel|pastello|dreamy|soft)\b/i, sky: ["#f6d6e8", "#bfe3f2"], ground: "#e8d2ef", glow: "#ffffff", particles: "#ffffff" },
];

function mulberry32(seedHex: string) {
  let a = parseInt(seedHex.slice(0, 8), 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });

async function simulateLatency(signal: AbortSignal, provider: string) {
  const { minDelayMs, maxDelayMs, failureRate } = config.mock;
  try {
    await sleep(minDelayMs + Math.random() * Math.max(0, maxDelayMs - minDelayMs), signal);
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : String(reason);
    throw new ProviderError(`${provider} (mock): ${message}`, message.includes("timeout"));
  }
  if (Math.random() < failureRate) {
    throw new ProviderError(`${provider} (mock): errore simulato del servizio`, Math.random() < 0.5);
  }
}

export class MockImageProvider implements ImageProvider {
  readonly mock = true;
  readonly pricePerImage = null;
  readonly capabilities;
  readonly model: string;
  private readonly size: { width: number; height: number };

  constructor(
    readonly id: ProviderId,
    readonly label: string,
    realModel: string,
  ) {
    this.model = `mock:${realModel}`;
    // Simula le dimensioni native dei provider reali: 2:3 per OpenAI, 3:4 per Google.
    this.size = id === "openai" ? { width: 1024, height: 1536 } : { width: 1152, height: 1536 };
    this.capabilities = {
      referenceImage: true,
      multipleReferences: true,
      editing: true,
      nativeAspectRatios: [id === "openai" ? "2:3" : "3:4"],
    };
  }

  async generate(request: ImageRequest): Promise<ImageResult> {
    await simulateLatency(request.signal, this.label);
    const sprite = request.images[0];
    if (!sprite) throw new ProviderError("Mock: sprite di riferimento mancante.", false);
    const data = await renderScene(sprite, request.prompt, `${this.id}:${request.seed}`, this.size);
    return { data, mimeType: "image/png", model: this.model };
  }

  async edit(request: ImageRequest): Promise<ImageResult> {
    await simulateLatency(request.signal, this.label);
    const base = request.images[0];
    if (!base) throw new ProviderError("Mock: immagine da modificare mancante.", false);
    const rand = mulberry32(hash(request.seed, request.prompt));
    const meta = await sharp(base.data).metadata();
    const width = meta.width ?? this.size.width;
    const height = meta.height ?? this.size.height;
    const glow = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
        <defs><radialGradient id="g" cx="${30 + rand() * 40}%" cy="${20 + rand() * 30}%" r="70%">
          <stop offset="0" stop-color="#fff6d8" stop-opacity="0.45"/><stop offset="1" stop-color="#000" stop-opacity="0"/>
        </radialGradient></defs>
        <rect width="100%" height="100%" fill="url(#g)"/>
      </svg>`,
    );
    const data = await sharp(base.data)
      .modulate({ hue: Math.round(rand() * 50 - 25), saturation: 1 + rand() * 0.25, brightness: 0.95 + rand() * 0.15 })
      .composite([{ input: glow, blend: "soft-light" }])
      .png()
      .toBuffer();
    return { data, mimeType: "image/png", model: this.model };
  }
}

async function renderScene(sprite: ImageInput, prompt: string, seed: string, size: { width: number; height: number }) {
  const rand = mulberry32(hash(seed, prompt));
  const theme = THEMES.find((t) => t.keywords.test(prompt)) ?? randomTheme(rand);
  const { width: W, height: H } = size;
  const horizon = H * (0.62 + rand() * 0.08);
  const hills = Array.from({ length: 3 }, (_, layer) => {
    const base = horizon + layer * 70;
    const points = Array.from({ length: 7 }, (_, i) => `${(i / 6) * W},${base - rand() * 160 + layer * 20}`);
    return `<path d="M0,${H} L${points.join(" L")} L${W},${H} Z" fill="${theme.ground}" opacity="${0.55 + layer * 0.2}"/>`;
  }).join("");
  const particles = Array.from({ length: 70 }, () => {
    const r = 1 + rand() * 4;
    return `<circle cx="${rand() * W}" cy="${rand() * horizon}" r="${r}" fill="${theme.particles}" opacity="${0.2 + rand() * 0.6}"/>`;
  }).join("");

  const subjectWidth = Math.round(W * (0.58 + rand() * 0.12));
  const trimmed = await sharp(sprite.data).trim().toBuffer();
  const subject = await sharp(trimmed)
    .resize({ width: subjectWidth, height: Math.round(H * 0.5), fit: "inside", kernel: "nearest" })
    .png()
    .toBuffer();
  const subjectMeta = await sharp(subject).metadata();
  const sw = subjectMeta.width ?? subjectWidth;
  const sh = subjectMeta.height ?? subjectWidth;
  const left = Math.round((W - sw) / 2 + (rand() - 0.5) * W * 0.06);
  const top = Math.round(horizon - sh * 0.82);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="${rand() * 0.4}" y2="1">
        <stop offset="0" stop-color="${theme.sky[0]}"/><stop offset="1" stop-color="${theme.sky[1]}"/>
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="${((top + sh / 2) / H) * 100}%" r="45%">
        <stop offset="0" stop-color="${theme.glow}" stop-opacity="0.75"/><stop offset="1" stop-color="${theme.glow}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#sky)"/>
    ${particles}
    <rect width="100%" height="100%" fill="url(#glow)"/>
    ${hills}
    <ellipse cx="${left + sw / 2}" cy="${top + sh * 0.97}" rx="${sw * 0.42}" ry="${sh * 0.06}" fill="#000" opacity="0.35"/>
  </svg>`;
  const vignette = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="url(#v)"/>
     <defs><radialGradient id="v" cx="50%" cy="50%" r="75%"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.5"/></radialGradient></defs></svg>`,
  );

  return sharp(Buffer.from(svg))
    .composite([{ input: subject, left, top }, { input: vignette }])
    .png()
    .toBuffer();
}

function randomTheme(rand: () => number) {
  const hue = Math.round(rand() * 360);
  return {
    keywords: /$^/,
    sky: [`hsl(${hue}, 45%, 18%)`, `hsl(${(hue + 40) % 360}, 60%, 62%)`] as [string, string],
    ground: `hsl(${(hue + 200) % 360}, 30%, 14%)`,
    glow: `hsl(${(hue + 20) % 360}, 90%, 85%)`,
    particles: "#ffffff",
  };
}

// ---------------------------------------------------------------------------
// Analisi mock dello sprite (PFI-008)
// ---------------------------------------------------------------------------

const CONCEPT_POOL: ArtConcept[] = [
  { title: "Twilight Watercolor Meadow", summary: "Soft watercolor washes, the creature resting among tall grass at dusk.", direction: { style: "watercolor illustration", medium: "watercolor on textured paper", background: "rolling meadow at dusk", scene: "pausing to watch fireflies", pose: "relaxed, three-quarter view", camera: "eye level", composition: "subject centered in the lower two thirds", lighting: "warm rim light from the setting sun", mood: "calm, nostalgic", environmentPalette: "lavender, peach and muted greens" } },
  { title: "Storm Peak Guardian", summary: "Epic fantasy painting: the creature stands on a cliff as lightning splits the sky.", direction: { style: "epic fantasy painting", medium: "digital oil painting", background: "jagged mountain peak under a thunderstorm", scene: "standing guard against the storm", pose: "heroic stance, facing the viewer", camera: "low angle", composition: "strong diagonal leading to the subject", lighting: "dramatic lightning backlight", mood: "powerful, determined", environmentPalette: "slate blue, steel grey, electric white" } },
  { title: "Bioluminescent Grotto", summary: "A hidden cave lit by glowing crystals and fungi around the creature.", direction: { style: "atmospheric fantasy illustration", medium: "digital painting", background: "underground grotto with glowing crystals", scene: "exploring a luminous pool", pose: "curious, leaning forward", camera: "slightly high angle", composition: "subject framed by cave arches", lighting: "cool bioluminescent glow", mood: "mysterious, wondrous", environmentPalette: "teal, cyan and deep violet" } },
  { title: "Anime Festival Night", summary: "Vibrant anime key visual with lanterns and fireworks behind the creature.", direction: { style: "anime key visual", medium: "cel-shaded digital art", background: "summer festival street with paper lanterns", scene: "celebrating under fireworks", pose: "dynamic jump", camera: "eye level, slight dutch angle", composition: "subject centered, bokeh lanterns behind", lighting: "warm lantern light with firework accents", mood: "joyful, energetic", environmentPalette: "crimson, gold and night blue" } },
  { title: "Ancient Ruins Overgrown", summary: "Dark fantasy scene among moss-covered ruins and drifting spores.", direction: { style: "dark fantasy illustration", medium: "digital painting with painterly texture", background: "ancient overgrown temple ruins", scene: "emerging from the shadows of a broken arch", pose: "cautious, low stance", camera: "low angle", composition: "subject lit in a pool of light, dark surroundings", lighting: "single shaft of light through the canopy", mood: "ominous, ancient", environmentPalette: "moss green, stone grey, ember orange" } },
  { title: "Crystal Tundra Dawn", summary: "Clean 3D render of the creature on a frozen plain at sunrise.", direction: { style: "stylized 3D render", medium: "physically based 3D rendering", background: "frozen tundra with ice crystals", scene: "greeting the first light", pose: "proud, chest out", camera: "three-quarter, eye level", composition: "subject on the rule-of-thirds line", lighting: "golden sunrise with cool ambient fill", mood: "hopeful, crisp", environmentPalette: "ice blue, pale gold, white" } },
  { title: "Ink & Wash Legend", summary: "Traditional ink painting inspired composition with misty mountains.", direction: { style: "ink wash painting", medium: "sumi ink and light color wash", background: "misty layered mountains and pines", scene: "meditating on a rock above the clouds", pose: "serene, seated", camera: "distant, slightly high", composition: "generous negative space above the subject", lighting: "diffused morning mist", mood: "serene, legendary", environmentPalette: "ink black, soft grey, touches of vermilion" } },
  { title: "Tidal Reef Explorer", summary: "Underwater scene with coral reefs and sun rays from the surface.", direction: { style: "vibrant fantasy illustration", medium: "digital painting", background: "colorful coral reef", scene: "swimming through a school of fish", pose: "gliding, body in motion", camera: "slightly below the subject", composition: "light rays converging on the subject", lighting: "caustic sunlight from above", mood: "free, adventurous", environmentPalette: "turquoise, coral pink, sandy gold" } },
  { title: "Volcanic Forge", summary: "The creature amid lava flows and drifting embers, intense and dramatic.", direction: { style: "dramatic concept art", medium: "digital painting", background: "volcanic crater with rivers of lava", scene: "standing firm as embers swirl", pose: "defiant, braced stance", camera: "low angle", composition: "subject silhouetted against molten glow", lighting: "intense underlighting from lava", mood: "fierce, intense", environmentPalette: "black basalt, molten orange, ash grey" } },
  { title: "Starfall Observatory", summary: "Cosmic night scene with meteor showers over an old observatory.", direction: { style: "cosmic fantasy illustration", medium: "digital painting with glow effects", background: "hilltop observatory under a meteor shower", scene: "gazing up at falling stars", pose: "looking upward, three-quarter view", camera: "eye level", composition: "sky occupies the upper half, subject below", lighting: "starlight and soft moon glow", mood: "dreamy, contemplative", environmentPalette: "midnight blue, violet, silver" } },
];

const COLOR_NAMES: ReadonlyArray<[string, [number, number, number]]> = [
  ["red", [200, 50, 50]], ["orange", [230, 140, 50]], ["yellow", [235, 210, 70]], ["green", [80, 170, 80]],
  ["teal", [50, 160, 160]], ["blue", [60, 110, 210]], ["purple", [140, 80, 190]], ["pink", [230, 140, 190]],
  ["brown", [130, 85, 50]], ["white", [240, 240, 240]], ["grey", [140, 140, 140]], ["black", [30, 30, 35]],
  ["cream", [240, 225, 190]], ["navy", [30, 40, 90]],
];

async function dominantColorNames(image: Buffer, max = 5) {
  const { data, info } = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const counts = new Map<string, number>();
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i + 3]! < 128) continue;
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
    let best = COLOR_NAMES[0]!;
    let bestDist = Infinity;
    for (const entry of COLOR_NAMES) {
      const [cr, cg, cb] = entry[1];
      const d = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
      if (d < bestDist) { bestDist = d; best = entry; }
    }
    counts.set(best[0], (counts.get(best[0]) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([name]) => name);
}

export class MockAnalysisProvider implements AnalysisProvider {
  readonly mock = true;
  readonly model = "mock:sprite-analysis";

  async analyze(image: ImageInput, prompt: string, signal: AbortSignal): Promise<string> {
    await sleep(600 + Math.random() * 600, signal);
    const count = Number(/exactly (\d+) items/.exec(prompt)?.[1] ?? 3);
    const palette = await dominantColorNames(image.data);
    const meta = await sharp(image.data).trim().metadata();
    const tall = (meta.height ?? 1) > (meta.width ?? 1) * 1.1;
    const rand = mulberry32(hash(image.data.toString("base64")));
    const pool = [...CONCEPT_POOL].sort(() => rand() - 0.5);
    return JSON.stringify({
      creature: {
        description: `A ${tall ? "tall, upright" : "compact, quadrupedal-looking"} creature rendered as pixel art, mainly ${palette.slice(0, 2).join(" and ")}.`,
        lockedFeatures: [
          "Silhouette and body proportions as shown in the sprite",
          "Head shape with its ears, horns or crest",
          `Dominant ${palette[0] ?? "body"} coloration with ${palette[1] ?? "secondary"} accents`,
          "Eye shape and placement",
          "Tail, wings and appendages exactly as drawn",
        ],
        palette,
        ambiguities: ["Exact texture (fur, scales or skin) is not readable at sprite resolution"],
      },
      concepts: pool.slice(0, count),
    });
  }
}
