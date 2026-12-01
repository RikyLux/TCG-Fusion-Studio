import { existsSync } from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { getDb, json, type Database } from "../db/index.js";
import type { CatalogInfo, Fusion, FusionAvailability, FusionPartners, FusionSide, FusionSprite, Pokemon } from "../domain.js";
import { AppError, notFound } from "../lib/errors.js";
import { FUSIONDEX_INDEX, FusionDexDataSource } from "./fusionDex.js";
import { pokemonGeneration } from "./pokemonGeneration.js";
import { LocalDataSource } from "./localSource.js";
import type { DataSource, DatasetSnapshot, SourceFusion, SourceFusionSprite } from "./types.js";

interface PokemonRow {
  id: number;
  name: string;
  name_prefix: string | null;
  name_suffix: string | null;
  sprite_file: string | null;
  source: string;
}

interface SpriteRow {
  id: string;
  head_id: number;
  body_id: number;
  variant: string;
  file: string;
  artists: string | null;
  source: string;
}

export function createDataSource(): DataSource {
  if (config.dataset.localPath) return new LocalDataSource(config.dataset.localPath);
  if (existsSync(path.join(config.dataset.fusionDexPath, FUSIONDEX_INDEX))) {
    return new FusionDexDataSource(config.dataset.fusionDexPath);
  }
  return {
    id: "none", label: "Nessun catalogo Pokémon", isDemo: false,
    load: async () => ({ source: "none", pokemon: [], fusionSprites: [], warnings: ["Scarica il catalogo FusionDex o imposta IF_DATASET_PATH."] }),
  };
}

export const spriteId = (headId: number, bodyId: number, variant = "") => `${headId}.${bodyId}${variant}`;
type Pair = { headId: number; bodyId: number };
type Locks = Partial<Pair>;
const AUTO_VARIANT = "-auto";
const samePair = (pair: Pair, exclude?: Pair) => pair.headId === exclude?.headId && pair.bodyId === exclude.bodyId;
const pickRandom = <T>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)];

export class CatalogService {
  constructor(
    private readonly db: Database = getDb(),
    private readonly source: DataSource = createDataSource(),
  ) {}

  /** Importa il dataset se il catalogo è vuoto o se la sorgente configurata è cambiata. */
  async ensureImported(source = this.source, force = false): Promise<string[]> {
    const current = this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'catalog.source'");
    const signature = json.stringify({ id: source.id, label: source.label });
    const empty = !this.db.get("SELECT 1 FROM pokemon LIMIT 1");
    if (!force && source.id === "none" && !empty && this.activeSource() !== "demo") return [];
    if (!force && !empty && current?.value === signature) return [];

    const snapshot = await source.load();
    this.save(snapshot, source, signature);
    return snapshot.warnings;
  }

  private save(snapshot: DatasetSnapshot, source: DataSource, signature: string) {
    this.db.transaction(() => {
      if (this.activeSource() !== snapshot.source) {
        this.db.run(
          `INSERT OR REPLACE INTO pokemon_sources (source, id, name, name_prefix, name_suffix, sprite_file)
           SELECT source, id, name, name_prefix, name_suffix, sprite_file FROM pokemon
           WHERE source != ? AND id IN (
             SELECT head_id FROM ideas UNION SELECT body_id FROM ideas
           )`,
          snapshot.source,
        );
      }
      // Upsert invece di DELETE + INSERT: le idee già create continuano a puntare ai propri sprite.
      for (const p of snapshot.pokemon) {
        this.db.run(
          `INSERT INTO pokemon (id, name, name_prefix, name_suffix, sprite_file, source) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, name_prefix = excluded.name_prefix,
             name_suffix = excluded.name_suffix, sprite_file = excluded.sprite_file, source = excluded.source`,
          p.id, p.name, p.namePrefix ?? null, p.nameSuffix ?? null, p.spriteFile, snapshot.source,
        );
      }
      this.saveSprites(snapshot.fusionSprites, snapshot.source);
      for (const fusion of snapshot.fusions ?? []) this.saveFusionDexEntry(fusion);
      // Rimuove ciò che la nuova sorgente non contiene più, tranne quanto già referenziato da idee esistenti.
      this.db.run(
        `DELETE FROM fusion_sprites WHERE source != ? AND id NOT IN (SELECT sprite_id FROM ideas)`,
        snapshot.source,
      );
      this.db.run(
        `DELETE FROM pokemon WHERE source != ?
           AND id NOT IN (SELECT head_id FROM fusion_sprites UNION SELECT body_id FROM fusion_sprites)`,
        snapshot.source,
      );
      this.db.run(
        `INSERT INTO settings (key, value) VALUES ('catalog.source', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        signature,
      );
      this.db.run(
        `INSERT INTO settings (key, value) VALUES ('catalog.meta', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        json.stringify({ source: source.id, label: source.label, isDemo: source.isDemo }),
      );
    });
  }

  private saveSprites(sprites: SourceFusionSprite[], source: string) {
    const insert = this.db.raw.prepare(
      `INSERT INTO fusion_sprites (id, head_id, body_id, variant, file, artists, source) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET file = excluded.file, artists = excluded.artists, source = excluded.source`,
    );
    for (const s of sprites) {
      const id = spriteId(s.headId, s.bodyId, s.variant);
      insert.run(source === "fusiondex" ? `fusiondex:${id}` : id, s.headId, s.bodyId, s.variant, s.file,
        s.artists ? json.stringify(s.artists) : null, source);
    }
  }

  private saveFusionDexEntry(fusion: SourceFusion) {
    this.db.run(
      `INSERT INTO fusiondex_entries (head_id, body_id, name, primary_variant) VALUES (?, ?, ?, ?)
       ON CONFLICT(head_id, body_id) DO UPDATE SET name = excluded.name, primary_variant = excluded.primary_variant`,
      fusion.headId, fusion.bodyId, fusion.name, fusion.primaryVariant,
    );
  }

  private activeSource() {
    return json.parse<{ id?: string }>(
      this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'catalog.source'")?.value, {},
    ).id ?? "none";
  }

  info(): CatalogInfo {
    const meta = json.parse(
      this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'catalog.meta'")?.value,
      { source: "none", label: "Nessun dataset", isDemo: false },
    );
    return {
      source: meta.source,
      sourceLabel: meta.label,
      isDemo: meta.isDemo,
      pokemonCount: this.db.get<{ n: number }>("SELECT COUNT(*) n FROM pokemon WHERE source = ?", meta.source)!.n,
      fusionSpriteCount: this.db.get<{ n: number }>("SELECT COUNT(*) n FROM fusion_sprites WHERE source = ?", meta.source)!.n,
    };
  }

  listPokemon(): Pokemon[] {
    return this.db.all<PokemonRow>("SELECT * FROM pokemon WHERE source = ? ORDER BY id", this.activeSource()).map((row) => toPokemon(row));
  }

  private fusionDexSource() {
    return this.source instanceof FusionDexDataSource && this.activeSource() === this.source.id ? this.source : null;
  }

  async listPokemonForSearch() {
    const pokemon = this.listPokemon().map((entry) => ({ ...entry, generation: pokemonGeneration(entry.name) }));
    const source = this.fusionDexSource();
    if (!source) return pokemon;
    const details = new Map((await source.pokemonListings()).map((entry) => [Number(entry.id), entry]));
    return pokemon.map((entry) => ({
      ...entry,
      types: details.get(entry.id)?.types,
      customFusions: details.get(entry.id)?.customFusions,
    }));
  }

  async fusionPartners(side: FusionSide, fixedId: number): Promise<FusionPartners> {
    this.getPokemon(fixedId);
    const pokemon = this.listPokemon();
    const source = this.fusionDexSource();
    const listing = await source?.listPairs(fixedId).catch(() => undefined);
    const partners: FusionPartners["partners"] = {};
    for (const { id } of pokemon) {
      const key = side === "head" ? `${id}.${fixedId}` : `${fixedId}.${id}`;
      const availability = source ? listing?.get(key) : "missing";
      if (availability) partners[id] = availability;
    }

    const fixedColumn = side === "head" ? "body_id" : "head_id";
    const local = this.db.all<{ head_id: number; body_id: number; custom: number }>(
      `SELECT head_id, body_id, MAX(variant != ?) AS custom
       FROM fusion_sprites WHERE source = ? AND ${fixedColumn} = ? GROUP BY head_id, body_id`,
      AUTO_VARIANT, this.activeSource(), fixedId,
    );
    for (const pair of local) {
      const id = side === "head" ? pair.head_id : pair.body_id;
      if (partners[id] !== "custom") partners[id] = pair.custom ? "custom" : "automatic";
    }
    return { complete: pokemon.every(({ id }) => partners[id] !== undefined), partners };
  }

  getPokemon(id: number, source = this.activeSource()): PokemonRow {
    const row = this.db.get<PokemonRow>("SELECT * FROM pokemon WHERE id = ? AND source = ?", id, source)
      ?? this.db.get<PokemonRow>("SELECT * FROM pokemon_sources WHERE id = ? AND source = ?", id, source);
    if (!row) throw notFound(`Pokémon #${id}`);
    return row;
  }

  /** Restituisce la fusione ordinata head.body con tutte le varianti, oppure un errore esplicito. */
  getFusion(headId: number, bodyId: number, source = this.activeSource()): Fusion {
    const head = this.getPokemon(headId, source);
    const body = this.getPokemon(bodyId, source);
    const metadata = source === "fusiondex"
      ? this.db.get<{ name: string; primary_variant: string | null }>(
        "SELECT name, primary_variant FROM fusiondex_entries WHERE head_id = ? AND body_id = ?", headId, bodyId,
      )
      : undefined;
    const sprites = this.db
      .all<SpriteRow>(
        `SELECT * FROM fusion_sprites WHERE head_id = ? AND body_id = ? AND source = ?
         ORDER BY variant IS NOT ?, variant = '-auto', variant`,
        headId, bodyId, source, metadata?.primary_variant ?? null,
      )
      .map(toSprite);
    if (sprites.length === 0) {
      throw new AppError(404, "fusion_sprite_missing", `Nessuno sprite disponibile per la fusione ${head.name} + ${body.name}.`, {
        headId,
        bodyId,
      });
    }
    const historical = source !== this.activeSource();
    return {
      id: `${headId}.${bodyId}`, head: toPokemon(head, historical), body: toPokemon(body, historical),
      name: metadata?.name ?? fusionName(head, body), sprites,
    };
  }

  async resolveFusion(headId: number, bodyId: number) {
    const source = this.fusionDexSource();
    if (source) await this.cacheFusionDexPair(source, headId, bodyId);
    return this.getFusion(headId, bodyId);
  }

  async resolveSpriteFusion(id: string) {
    const pair = /^fusiondex:(\d+)\.(\d+)(?:[a-z]*|-auto)$/i.exec(id);
    const source = this.fusionDexSource();
    if (pair && source && !this.db.get("SELECT 1 FROM fusion_sprites WHERE id = ?", id)) {
      await this.cacheFusionDexPair(source, Number(pair[1]), Number(pair[2]));
    }
    const sprite = this.getSprite(id);
    return this.getFusion(sprite.headId, sprite.bodyId, sprite.source);
  }

  private async cacheFusionDexPair(source: FusionDexDataSource, headId: number, bodyId: number) {
    if (headId === bodyId || this.db.get(
      `SELECT 1 FROM fusion_sprites WHERE head_id = ? AND body_id = ? AND source = ?`, headId, bodyId, source.id,
    )) return;
    this.getPokemon(headId, source.id);
    this.getPokemon(bodyId, source.id);
    const entry = await source.fetchPair(headId, bodyId).catch((error: unknown) => {
      console.warn(`[FusionDex] ${String(error)}`);
      throw new AppError(502, "fusiondex_unavailable", "Impossibile recuperare questa combinazione da FusionDex. Riprova tra poco.");
    });
    if (entry?.sprites.length) {
      this.db.transaction(() => {
        this.saveSprites(entry.sprites, source.id);
        this.saveFusionDexEntry(entry.fusion);
      });
    }
  }

  getSprite(id: string): FusionSprite & { file: string } {
    const row = this.db.get<SpriteRow>("SELECT * FROM fusion_sprites WHERE id = ?", id);
    if (!row) throw notFound(`Sprite ${id}`);
    return { ...toSprite(row), file: row.file };
  }

  private cachedPairs(lock: Locks, customOnly: boolean) {
    const where = ["source = ?"];
    const params: (number | string)[] = [this.activeSource()];
    if (lock.headId !== undefined) { where.push("head_id = ?"); params.push(lock.headId); }
    if (lock.bodyId !== undefined) { where.push("body_id = ?"); params.push(lock.bodyId); }
    if (customOnly) { where.push("variant != ?"); params.push(AUTO_VARIANT); }
    return this.db.all<Pair>(
      `SELECT DISTINCT head_id AS headId, body_id AS bodyId FROM fusion_sprites WHERE ${where.join(" AND ")}`,
      ...params,
    );
  }

  /** Sceglie una coppia con almeno uno sprite, rispettando i lati bloccati. */
  random(lock: Locks, exclude?: Pair, customOnly = false) {
    const pairs = this.cachedPairs(lock, customOnly);
    const pick = pickRandom(pairs.filter((pair) => !samePair(pair, exclude))) ?? pickRandom(pairs);
    if (!pick) {
      const message = customOnly
        ? "Nessuna fusione con sprite custom disponibile per questa scelta."
        : "Nessuna fusione disponibile con i vincoli selezionati.";
      throw new AppError(404, "no_fusion_available", message);
    }
    return pick;
  }

  async randomAvailable(lock: Locks, exclude?: Pair, customOnly = false) {
    if (this.fusionDexSource()) {
      try {
        const pair = await (customOnly ? this.randomFusionDexCustom(lock, exclude) : this.randomFusionDex(lock, exclude));
        if (pair) return pair;
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== "fusiondex_unavailable") throw error;
      }
    }
    return this.random(lock, exclude, customOnly);
  }

  async randomBatch(lock: Locks, exclude?: Pair, customOnly = false): Promise<Fusion[]> {
    const limit = 10;
    const seen = new Set(exclude ? [spriteId(exclude.headId, exclude.bodyId)] : []);
    const results: Fusion[] = [];
    const accept = ({ headId, bodyId }: Pair) => {
      const id = spriteId(headId, bodyId);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    };

    if (this.fusionDexSource()) {
      const pokemon = this.listPokemon();
      const pairs: Pair[] = [];
      for (let attempt = 0; attempt < 60 && pairs.length < 24; attempt++) {
        const headId = lock.headId ?? pickRandom(pokemon)?.id;
        const bodyId = lock.bodyId ?? pickRandom(pokemon)?.id;
        if (headId !== undefined && bodyId !== undefined && accept({ headId, bodyId })) pairs.push({ headId, bodyId });
      }
      for (let offset = 0; offset < pairs.length && results.length < limit;) {
        const batch = pairs.slice(offset, offset + Math.min(4, limit - results.length));
        offset += batch.length;
        let unavailable = 0;
        const fusions = await Promise.all(batch.map(async (pair) => {
          try {
            const fusion = await this.resolveFusion(pair.headId, pair.bodyId);
            return !customOnly || fusion.sprites.some(({ variant }) => variant !== AUTO_VARIANT) ? fusion : undefined;
          } catch (error) {
            if (error instanceof AppError && error.code === "fusiondex_unavailable") {
              unavailable++;
              return undefined;
            }
            if (error instanceof AppError && error.code === "fusion_sprite_missing") return undefined;
            throw error;
          }
        }));
        results.push(...fusions.filter((fusion) => fusion !== undefined));
        if (unavailable === batch.length) break;
      }
    }

    if (results.length < limit) {
      const drawn = new Set([...(exclude ? [spriteId(exclude.headId, exclude.bodyId)] : []), ...results.map(({ id }) => id)]);
      const candidates = this.cachedPairs(lock, customOnly).filter(({ headId, bodyId }) => !drawn.has(spriteId(headId, bodyId)));
      while (results.length < limit && candidates.length) {
        const [pair] = candidates.splice(Math.floor(Math.random() * candidates.length), 1);
        results.push(this.getFusion(pair!.headId, pair!.bodyId));
      }
    }
    return results;
  }

  private async randomFusionDex(lock: Locks, exclude?: Pair) {
    const pokemon = this.listPokemon();
    for (let attempt = 0; attempt < 4; attempt++) {
      const headId = lock.headId ?? pickRandom(pokemon)?.id;
      const bodyId = lock.bodyId ?? pickRandom(pokemon)?.id;
      if (headId === undefined || bodyId === undefined) continue;
      const pair = { headId, bodyId };
      if (!samePair(pair, exclude) && await this.canDraw(pair, false)) return pair;
    }
  }

  private async randomFusionDexCustom(lock: Locks, exclude?: Pair) {
    const side = lock.headId === undefined && lock.bodyId !== undefined ? "head" : "body";
    const fixedId = lock.headId ?? lock.bodyId ?? pickRandom(this.listPokemon())?.id;
    if (fixedId === undefined) return;
    const { partners } = await this.fusionPartners(side, fixedId);
    const fixedOther = side === "head" ? lock.headId : lock.bodyId;
    const candidates = Object.entries(partners)
      .filter(([id, state]) => state === "custom" && (fixedOther === undefined || Number(id) === fixedOther))
      .map(([id]) => side === "head" ? { headId: Number(id), bodyId: fixedId } : { headId: fixedId, bodyId: Number(id) })
      .filter((pair) => !samePair(pair, exclude));
    for (let attempt = 0; attempt < 4 && candidates.length; attempt++) {
      const index = Math.floor(Math.random() * candidates.length);
      const [pair] = candidates.splice(index, 1);
      if (pair && await this.canDraw(pair, true)) return pair;
    }
  }

  private async canDraw(pair: Pair, customOnly: boolean) {
    try {
      const fusion = await this.resolveFusion(pair.headId, pair.bodyId);
      return !customOnly || fusion.sprites.some(({ variant }) => variant !== AUTO_VARIANT);
    } catch (error) {
      if (error instanceof AppError && error.code === "fusion_sprite_missing") return false;
      throw error;
    }
  }

  pokemonSpriteFile(id: number, source?: string) {
    const file = this.getPokemon(id, source).sprite_file;
    if (!file) throw notFound(`Sprite del Pokémon #${id}`);
    return file;
  }
}

function fusionName(head: PokemonRow, body: PokemonRow) {
  if (head.name_prefix && body.name_suffix) return head.name_prefix + body.name_suffix;
  return `${head.name} / ${body.name}`;
}

function toPokemon(row: PokemonRow, historical = false): Pokemon {
  const suffix = historical ? `?source=${encodeURIComponent(row.source)}` : "";
  return { id: row.id, name: row.name, spriteUrl: row.sprite_file ? `/api/catalog/pokemon/${row.id}/sprite${suffix}` : null };
}

function toSprite(row: SpriteRow): FusionSprite {
  return {
    id: row.id,
    headId: row.head_id,
    bodyId: row.body_id,
    variant: row.variant,
    url: `/api/catalog/sprites/${encodeURIComponent(row.id)}/image`,
    artists: json.parse<string[] | null>(row.artists, null),
    source: row.source,
  };
}
