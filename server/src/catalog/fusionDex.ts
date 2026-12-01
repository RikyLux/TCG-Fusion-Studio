import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type { FusionAvailability } from "../domain.js";
import type { DataSource, DatasetSnapshot, SourceFusionSprite } from "./types.js";

const SITE = "https://www.fusiondex.org";
const CDN = "https://cdn.fusiondex.org";
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export const FUSIONDEX_INDEX = "fusiondex.json";

interface Listing {
  id: string;
  name: string;
  page: string;
  image: string | null;
  customCount: number;
  types?: string[];
  customFusions?: { head: number; body: number };
}

interface GallerySprite {
  id: string;
  variant: string;
  kind: "pif" | "auto";
  image: string;
  artists: string[];
}

interface Entry {
  id: string;
  name: string;
  page: string;
  primary: string | null;
  sprites: GallerySprite[];
}

interface Index {
  pokemon: Listing[];
  self: Entry[];
  triples: Entry[];
}

function decode(text: string) {
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (original, entity: string) => {
    if (!entity.startsWith("#")) return entities[entity] ?? original;
    const code = entity.startsWith("#x") ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : original;
  }).trim();
}

async function request(url: string) {
  const origin = new URL(url).origin;
  if (origin !== SITE && origin !== CDN) throw new Error(`Origine FusionDex inattesa: ${origin}`);
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: "error" }).catch((error: unknown) => {
      if (attempt === 2) throw error;
      return null;
    });
    if (response?.ok || response?.status === 404) return response;
    if (response) {
      await response.body?.cancel();
      if (attempt === 2 || (response.status < 500 && response.status !== 429)) {
        throw new Error(`FusionDex HTTP ${response.status}: ${url}`);
      }
    }
    const retryAfter = Number(response?.headers.get("retry-after")) * 1_000;
    await pause(Math.max(750 * (attempt + 1), retryAfter || 0));
  }
}

function readListing(html: string): Listing[] {
  const rows: Listing[] = [];
  for (const [, card = ""] of html.matchAll(/<article class="dex-entry-preview[^"]*"[^>]*>([\s\S]*?)<\/article>/g)) {
    const id = card.match(/class="dex-id">#(\d+(?:\.\d+){0,2})</)?.[1];
    const heading = card.match(/<h3><a href="(\/[a-z\d+-]+\/)"[^>]*>([^<]+)<\/a><\/h3>/);
    if (!id || !heading) throw new Error("Scheda inattesa nella lista FusionDex.");
    const image = card.match(/class="sprite-img-wrapper"[^>]*><img src="([^"]+)"/)?.[1];
    const additional = Number(card.match(/additional-sprites[^"]*">\+(\d+)/)?.[1] ?? 0);
    const types = [...card.matchAll(/class="type-([a-z]+)">[A-Z]+<\/span>/g)].map((match) => match[1]!);
    const asHead = card.match(/<dd class="head">(\d+)\s*\//)?.[1];
    const asBody = card.match(/<dd class="body">(\d+)\s*\//)?.[1];
    rows.push({
      id, page: heading[1]!, name: decode(heading[2]!),
      image: image && /\/dn\/(?:pif|auto)\//.test(image) ? image : null,
      customCount: image?.includes("/dn/pif/") ? additional + 1 : 0,
      types,
      customFusions: asHead !== undefined && asBody !== undefined ? { head: Number(asHead), body: Number(asBody) } : undefined,
    });
  }
  if (!rows.length || new Set(rows.map(({ id }) => id)).size !== rows.length) {
    throw new Error("Lista FusionDex vuota o con ID duplicati.");
  }
  return rows;
}

async function fetchListing(page: string) {
  const response = await request(SITE + page);
  if (!response.ok) throw new Error(`Lista FusionDex assente: ${page}`);
  return readListing(await response.text());
}

function readEntry(html: string, id: string, page: string): Entry {
  const title = html.match(/<h2>([^<]+) <span class="dex-id">#([\d.]+)<\/span><\/h2>/);
  if (!title || title[2] !== id) throw new Error(`Scheda FusionDex con ID inatteso: ${page} (atteso ${id})`);
  const primarySection = html.slice(title.index ?? 0).split("</aside>", 1)[0]!;
  const primaryImage = primarySection.match(/class="sprite-img-wrapper"><img src="([^"]+)"/)?.[1];
  const primaryCredit = primarySection.match(/<p>(<a href="\/sprite\/[\s\S]*?)<\/p>/)?.[1];
  const sprites = new Map<string, GallerySprite>();
  const add = (kind: GallerySprite["kind"], spriteId: string, image: string, credit: string) => {
    if (!spriteId.startsWith(id)) return;
    const suffix = spriteId.slice(id.length);
    if (!/^[a-z]*$/.test(suffix)) return;
    if (new URL(image).origin !== CDN || !image.endsWith(`/dn/${kind}/${spriteId}.png`)) {
      throw new Error(`URL inatteso per lo sprite FusionDex ${spriteId}.`);
    }
    const variant = kind === "auto" ? "-auto" : suffix;
    const artists = [...credit.matchAll(/href="\/artists\/[^"]+">([^<]+)<\/a>/g)].map((match) => decode(match[1]!));
    const existing = sprites.get(variant);
    sprites.set(variant, { id: spriteId, variant, kind, image, artists: [...new Set([...(existing?.artists ?? []), ...artists])] });
  };
  for (const [, figure = ""] of html.matchAll(/<figure[^>]*>([\s\S]*?)<\/figure>/g)) {
    const link = figure.match(/href="\/sprite\/(pif|auto)\/([\d.a-z]+)\/"[^>]*><img src="([^"]+)"/);
    if (link) add(link[1] as GallerySprite["kind"], link[2]!, link[3]!, figure);
  }
  const primaryLink = primaryImage?.match(/\/dn\/(pif|auto)\/([\d.a-z]+)\.png$/);
  if (primaryLink && primaryImage) {
    add(primaryLink[1] as GallerySprite["kind"], primaryLink[2]!, primaryImage, primaryCredit ?? "");
  }
  const gallery = [...sprites.values()];
  const primary = gallery.find(({ image }) => image === primaryImage);
  if (primaryImage && !primary && !primaryImage.endsWith("/dn/null.png")) {
    throw new Error(`Sprite principale assente dalla galleria FusionDex: ${page}`);
  }
  return { id, name: decode(title[1]!), page, primary: primary?.variant ?? null, sprites: gallery };
}

async function writeAtomic(file: string, data: string | Uint8Array) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, data);
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function saveImage(url: string, file: string) {
  const existing = await fs.readFile(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (existing?.subarray(0, PNG.length).equals(PNG)) return;
  const response = await request(url);
  if (!response.ok) throw new Error(`Sprite FusionDex assente: ${url}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.subarray(0, PNG.length).equals(PNG)) throw new Error(`Sprite FusionDex non valido: ${url}`);
  await writeAtomic(file, data);
}

function spriteFile(dir: string, sprite: GallerySprite) {
  return path.join(dir, `${sprite.id}${sprite.kind === "auto" ? "-auto" : ""}.png`);
}

async function cacheEntry(root: string, id: string, page: string, listing?: Listing) {
  if (!/^\d+(?:\.\d+){1,2}$/.test(id) || !/^\/[a-z\d+-]+\/$/.test(page)) {
    throw new Error("Identificativo o pagina FusionDex non validi.");
  }
  const dir = path.join(root, "fusions", id);
  const metadata = path.join(dir, "entry.json");
  const cached = await fs.readFile(metadata, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  let entry: Entry | undefined = cached === undefined ? undefined : JSON.parse(cached) as Entry;
  const matchesListing = (candidate: Entry) => !listing || (
    candidate.sprites.filter(({ kind }) => kind === "pif").length === listing.customCount
    && (listing.image === null || candidate.sprites.some(({ image }) => image === listing.image))
  );
  const refresh = !entry || !matchesListing(entry);
  if (refresh) {
    const response = await request(SITE + page);
    if (!response.ok) return null;
    entry = readEntry(await response.text(), id, page);
    if (!matchesListing(entry)) throw new Error(`Numero di sprite inatteso per ${page} (attesi ${listing?.customCount} custom).`);
  }
  if (!entry) throw new Error(`Scheda FusionDex non disponibile: ${page}`);
  const listedPrimary = listing?.image ? entry.sprites.find(({ image }) => image === listing.image) : undefined;
  const primaryChanged = listedPrimary !== undefined && listedPrimary.variant !== entry.primary;
  if (primaryChanged) entry.primary = listedPrimary.variant;
  await fs.mkdir(dir, { recursive: true });
  for (const sprite of entry.sprites) await saveImage(sprite.image, spriteFile(dir, sprite));
  if (refresh || primaryChanged) await writeAtomic(metadata, JSON.stringify(entry, null, 2));
  return entry;
}

export async function downloadFusionDex(root: string) {
  const [pokemon, self, triples] = await Promise.all([fetchListing("/"), fetchListing("/self-fusions/"), fetchListing("/triple-fusions/")]);
  const baseDir = path.join(root, "base");
  await fs.mkdir(baseDir, { recursive: true });
  const bases = pokemon.map((item) => async () => {
    if (item.image) await saveImage(item.image, path.join(baseDir, `${item.id}.png`));
  });
  const galleries = [...self, ...triples].map((item) => async () => {
    const entry = await cacheEntry(root, item.id, item.page, item);
    if (!entry) throw new Error(`Scheda FusionDex assente: ${item.page}`);
    entries.set(item.id, entry);
  });
  const entries = new Map<string, Entry>();
  const tasks = [...galleries, ...bases];
  let cursor = 0;
  let done = 0;
  const errors: string[] = [];
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (cursor < tasks.length) {
      const task = tasks[cursor++]!;
      try {
        await task();
      } catch (error) {
        errors.push(String(error));
      }
      if (++done % 100 === 0) console.log(`FusionDex: ${done}/${tasks.length} schede e immagini base elaborate.`);
    }
  }));
  if (errors.length) throw new Error(`FusionDex: ${errors.length} operazioni fallite.\n${errors.join("\n")}`);
  const index: Index = { pokemon, self: self.map(({ id }) => entries.get(id)!), triples: triples.map(({ id }) => entries.get(id)!) };
  await writeAtomic(path.join(root, FUSIONDEX_INDEX), JSON.stringify(index, null, 2));
  return index;
}

export class FusionDexDataSource implements DataSource {
  readonly id = "fusiondex";
  readonly isDemo = false;
  readonly label: string;
  private index?: Promise<Index>;
  private pending = new Map<string, Promise<ReturnType<FusionDexDataSource["toPair"]> | null>>();
  private pairListings = new Map<number, Promise<Map<string, FusionAvailability>>>();

  constructor(private readonly root: string) {
    this.label = `FusionDex (${root})`;
  }

  private readIndex() {
    this.index ??= fs.readFile(path.join(this.root, FUSIONDEX_INDEX), "utf8").then((raw) => JSON.parse(raw) as Index);
    return this.index;
  }

  async pokemonListings() {
    return (await this.readIndex()).pokemon;
  }

  listPairs(id: number) {
    const cached = this.pairListings.get(id);
    if (cached) return cached;
    const listing = this.loadPairListing(id).catch((error: unknown) => {
      this.pairListings.delete(id);
      throw error;
    });
    if (this.pairListings.size >= 24) this.pairListings.delete(this.pairListings.keys().next().value!);
    this.pairListings.set(id, listing);
    return listing;
  }

  private async loadPairListing(id: number) {
    const pokemon = await this.pokemonListings();
    const fixed = pokemon.find((item) => Number(item.id) === id);
    if (!fixed) return new Map<string, FusionAvailability>();
    const listing = new Map<string, FusionAvailability>();
    for (const pair of await fetchListing(fixed.page)) {
      const [head, body] = pair.id.split(".").map(Number);
      if (body === undefined || (head !== id && body !== id)) continue;
      const status = pair.customCount ? "custom" : pair.image ? "automatic" : "missing";
      listing.set(pair.id, status);
    }
    return listing;
  }

  async load(): Promise<DatasetSnapshot> {
    const index = await this.readIndex();
    const pairs = index.self.map((entry) => this.toPair(entry));
    return {
      source: this.id,
      pokemon: index.pokemon.map(({ id, name, image }) => ({
        id: Number(id), name, spriteFile: image ? path.join(this.root, "base", `${id}.png`) : null,
      })),
      fusionSprites: pairs.flatMap(({ sprites }) => sprites),
      fusions: pairs.map(({ fusion }) => fusion),
      warnings: [],
    };
  }

  async fetchPair(headId: number, bodyId: number) {
    const id = `${headId}.${bodyId}`;
    const pending = this.pending.get(id);
    if (pending) return pending;
    const load = this.loadPair(headId, bodyId, id).finally(() => this.pending.delete(id));
    this.pending.set(id, load);
    return load;
  }

  private async loadPair(headId: number, bodyId: number, id: string) {
    const { pokemon, self } = await this.readIndex();
    if (headId === bodyId) {
      const entry = self.find((item) => item.id === id);
      return entry ? this.toPair(entry) : null;
    }
    const head = pokemon.find((item) => Number(item.id) === headId);
    const body = pokemon.find((item) => Number(item.id) === bodyId);
    if (!head || !body) return null;
    const page = `${head.page.slice(0, -1)}+${body.page.slice(1)}`;
    const entry = await cacheEntry(this.root, id, page);
    return entry ? this.toPair(entry) : null;
  }

  private toPair(entry: Entry) {
    const [headId, bodyId] = entry.id.split(".").map(Number) as [number, number];
    const dir = path.join(this.root, "fusions", entry.id);
    const sprites: SourceFusionSprite[] = entry.sprites.map((sprite) => ({
      headId, bodyId, variant: sprite.variant, file: spriteFile(dir, sprite), artists: sprite.artists.length ? sprite.artists : null,
    }));
    return { fusion: { headId, bodyId, name: entry.name, primaryVariant: entry.primary }, sprites };
  }
}
