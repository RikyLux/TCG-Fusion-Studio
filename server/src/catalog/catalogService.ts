import path from "node:path";
import { config } from "../config.js";
import { getDb, json, type Database } from "../db/index.js";
import type { CatalogInfo, Fusion, FusionSprite, Pokemon } from "../domain.js";
import { AppError, notFound } from "../lib/errors.js";
import { DemoDataSource } from "./demoSource.js";
import { LocalDataSource } from "./localSource.js";
import type { DataSource, DatasetSnapshot } from "./types.js";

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
  return config.dataset.localPath
    ? new LocalDataSource(config.dataset.localPath)
    : new DemoDataSource(path.join(config.spritesDir, "demo"));
}

export const spriteId = (headId: number, bodyId: number, variant = "") => `${headId}.${bodyId}${variant}`;

export class CatalogService {
  constructor(private readonly db: Database = getDb()) {}

  /** Importa il dataset se il catalogo è vuoto o se la sorgente configurata è cambiata. */
  async ensureImported(source = createDataSource(), force = false): Promise<string[]> {
    const current = this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'catalog.source'");
    const signature = json.stringify({ id: source.id, label: source.label });
    const empty = !this.db.get("SELECT 1 FROM pokemon LIMIT 1");
    if (!force && !empty && current?.value === signature) return [];

    const snapshot = await source.load();
    this.save(snapshot, source, signature);
    return snapshot.warnings;
  }

  private save(snapshot: DatasetSnapshot, source: DataSource, signature: string) {
    this.db.transaction(() => {
      // Upsert invece di DELETE + INSERT: le idee già create continuano a puntare ai propri sprite.
      for (const p of snapshot.pokemon) {
        this.db.run(
          `INSERT INTO pokemon (id, name, name_prefix, name_suffix, sprite_file, source) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, name_prefix = excluded.name_prefix,
             name_suffix = excluded.name_suffix, sprite_file = excluded.sprite_file, source = excluded.source`,
          p.id, p.name, p.namePrefix ?? null, p.nameSuffix ?? null, p.spriteFile, snapshot.source,
        );
      }
      for (const s of snapshot.fusionSprites) {
        this.db.run(
          `INSERT INTO fusion_sprites (id, head_id, body_id, variant, file, artists, source) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET file = excluded.file, artists = excluded.artists, source = excluded.source`,
          spriteId(s.headId, s.bodyId, s.variant), s.headId, s.bodyId, s.variant, s.file,
          s.artists ? json.stringify(s.artists) : null, snapshot.source,
        );
      }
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

  info(): CatalogInfo {
    const meta = json.parse(
      this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'catalog.meta'")?.value,
      { source: "none", label: "Nessun dataset", isDemo: false },
    );
    return {
      source: meta.source,
      sourceLabel: meta.label,
      isDemo: meta.isDemo,
      pokemonCount: this.db.get<{ n: number }>("SELECT COUNT(*) n FROM pokemon")!.n,
      fusionSpriteCount: this.db.get<{ n: number }>("SELECT COUNT(*) n FROM fusion_sprites")!.n,
    };
  }

  listPokemon(): Pokemon[] {
    return this.db.all<PokemonRow>("SELECT * FROM pokemon ORDER BY id").map(toPokemon);
  }

  getPokemon(id: number): PokemonRow {
    const row = this.db.get<PokemonRow>("SELECT * FROM pokemon WHERE id = ?", id);
    if (!row) throw notFound(`Pokémon #${id}`);
    return row;
  }

  /** Restituisce la fusione ordinata head.body con tutte le varianti, oppure un errore esplicito. */
  getFusion(headId: number, bodyId: number): Fusion {
    const head = this.getPokemon(headId);
    const body = this.getPokemon(bodyId);
    const sprites = this.db
      .all<SpriteRow>("SELECT * FROM fusion_sprites WHERE head_id = ? AND body_id = ? ORDER BY variant", headId, bodyId)
      .map(toSprite);
    if (sprites.length === 0) {
      throw new AppError(404, "fusion_sprite_missing", `Nessuno sprite disponibile per la fusione ${head.name} + ${body.name}.`, {
        headId,
        bodyId,
      });
    }
    return { id: `${headId}.${bodyId}`, head: toPokemon(head), body: toPokemon(body), name: fusionName(head, body), sprites };
  }

  getSprite(id: string): FusionSprite & { file: string } {
    const row = this.db.get<SpriteRow>("SELECT * FROM fusion_sprites WHERE id = ?", id);
    if (!row) throw notFound(`Sprite ${id}`);
    return { ...toSprite(row), file: row.file };
  }

  /**
   * Sceglie una coppia casuale che abbia almeno uno sprite, rispettando i lati bloccati.
   * Il lato bloccato non viene mai modificato.
   */
  random(lock: { headId?: number; bodyId?: number }, exclude?: { headId: number; bodyId: number }) {
    const where: string[] = [];
    const params: number[] = [];
    if (lock.headId !== undefined) { where.push("head_id = ?"); params.push(lock.headId); }
    if (lock.bodyId !== undefined) { where.push("body_id = ?"); params.push(lock.bodyId); }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const pairs = this.db.all<{ head_id: number; body_id: number }>(
      `SELECT DISTINCT head_id, body_id FROM fusion_sprites ${clause}`,
      ...params,
    );
    const candidates = pairs.filter((p) => !exclude || p.head_id !== exclude.headId || p.body_id !== exclude.bodyId);
    const pool = candidates.length ? candidates : pairs;
    if (pool.length === 0) throw new AppError(404, "no_fusion_available", "Nessuna fusione disponibile con i vincoli selezionati.");
    const pick = pool[Math.floor(Math.random() * pool.length)]!;
    return { headId: pick.head_id, bodyId: pick.body_id };
  }

  pokemonSpriteFile(id: number) {
    const file = this.getPokemon(id).sprite_file;
    if (!file) throw notFound(`Sprite del Pokémon #${id}`);
    return file;
  }
}

function fusionName(head: PokemonRow, body: PokemonRow) {
  if (head.name_prefix && body.name_suffix) return head.name_prefix + body.name_suffix;
  return `${head.name} / ${body.name}`;
}

function toPokemon(row: PokemonRow): Pokemon {
  return { id: row.id, name: row.name, spriteUrl: row.sprite_file ? `/api/catalog/pokemon/${row.id}/sprite` : null };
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
