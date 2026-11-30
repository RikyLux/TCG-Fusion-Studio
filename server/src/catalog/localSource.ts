import fs from "node:fs/promises";
import path from "node:path";
import type { DataSource, DatasetSnapshot, SourceFusionSprite, SourcePokemon } from "./types.js";

const FUSION_FILE = /^(\d+)\.(\d+)([a-z]*)\.png$/i;
const BASE_FILE = /^(\d+)\.png$/i;

/**
 * Importa il dataset da una cartella locale (es. una copia del gioco o il pacchetto
 * sprite offline), previa verifica delle condizioni d'uso da parte dell'utente.
 *
 * Struttura riconosciuta (ricerca ricorsiva, nessuna struttura rigida imposta):
 * - sprite di fusione:   `<head>.<body>[variante].png`  → es. `25.6.png`, `25.6b.png`
 * - sprite base:         `<id>.png`
 * - nomi (facoltativo):  `pokemon.csv` con colonne `id,name[,prefix,suffix]`
 * - crediti (facoltativo): qualsiasi `*credits*.csv` con colonne `<sprite id>,<artista>`
 *
 * Nomi e crediti assenti restano assenti: non vengono mai dedotti o inventati.
 */
export class LocalDataSource implements DataSource {
  readonly id = "local";
  readonly isDemo = false;

  constructor(private readonly root: string) {}

  get label() {
    return `Import locale (${this.root})`;
  }

  async load(): Promise<DatasetSnapshot> {
    const warnings: string[] = [];
    const stat = await fs.stat(this.root).catch(() => null);
    if (!stat?.isDirectory()) throw new Error(`IF_DATASET_PATH non è una cartella valida: ${this.root}`);

    const files = await walk(this.root);
    const baseSprites = new Map<number, string>();
    const fusionSprites: SourceFusionSprite[] = [];
    const seen = new Set<string>();
    const ids = new Set<number>();

    for (const file of files) {
      const name = path.basename(file);
      const fusion = FUSION_FILE.exec(name);
      if (fusion) {
        const [, h, b, v = ""] = fusion;
        const key = `${Number(h)}.${Number(b)}${v.toLowerCase()}`;
        if (seen.has(key)) continue; // la stessa variante può comparire in più cartelle (indexed/…)
        seen.add(key);
        ids.add(Number(h)).add(Number(b));
        fusionSprites.push({ headId: Number(h), bodyId: Number(b), variant: v.toLowerCase(), file, artists: null });
        continue;
      }
      const base = BASE_FILE.exec(name);
      if (base && !baseSprites.has(Number(base[1]))) {
        baseSprites.set(Number(base[1]), file);
        ids.add(Number(base[1]));
      }
    }

    const names = await this.readNames(files, warnings);
    const credits = await this.readCredits(files, warnings);
    for (const sprite of fusionSprites) {
      sprite.artists = credits.get(`${sprite.headId}.${sprite.bodyId}${sprite.variant}`) ?? null;
    }

    const pokemon: SourcePokemon[] = [...ids].sort((a, b) => a - b).map((id) => {
      const entry = names.get(id);
      return {
        id,
        name: entry?.name ?? `#${id}`,
        namePrefix: entry?.prefix,
        nameSuffix: entry?.suffix,
        spriteFile: baseSprites.get(id) ?? null,
      };
    });

    if (names.size === 0) warnings.push("Nessun pokemon.csv trovato: i nomi sono mostrati come #ID.");
    if (credits.size === 0) warnings.push("Nessun file crediti trovato: gli artisti risultano non disponibili.");
    if (fusionSprites.length === 0) warnings.push("Nessuno sprite di fusione trovato (formato atteso: <head>.<body>.png).");

    return { source: this.id, pokemon, fusionSprites, warnings };
  }

  private async readNames(files: string[], warnings: string[]) {
    const names = new Map<number, { name: string; prefix?: string; suffix?: string }>();
    const file = files.find((f) => path.basename(f).toLowerCase() === "pokemon.csv");
    if (!file) return names;
    for (const row of parseCsv(await fs.readFile(file, "utf8"))) {
      const [id, name, prefix, suffix] = row;
      if (!id || !name || !/^\d+$/.test(id)) continue;
      names.set(Number(id), { name, prefix: prefix || undefined, suffix: suffix || undefined });
    }
    if (names.size === 0) warnings.push(`${file}: nessuna riga valida (attese colonne id,name).`);
    return names;
  }

  private async readCredits(files: string[], warnings: string[]) {
    const credits = new Map<string, string[]>();
    for (const file of files.filter((f) => /credits.*\.csv$/i.test(path.basename(f)))) {
      let rows = 0;
      for (const row of parseCsv(await fs.readFile(file, "utf8"))) {
        const idIndex = row.findIndex((cell) => /^\d+\.\d+[a-z]*$/i.test(cell));
        const artist = idIndex >= 0 ? row[idIndex + 1] : undefined;
        if (idIndex < 0 || !artist) continue;
        const id = row[idIndex]!.toLowerCase();
        const artists = artist.split(/\s*(?:&|;|\|)\s*/).filter(Boolean);
        credits.set(id, [...new Set([...(credits.get(id) ?? []), ...artists])]);
        rows++;
      }
      if (rows === 0) warnings.push(`${file}: nessun credito riconosciuto (attese colonne <sprite id>,<artista>).`);
    }
    return credits;
  }
}

async function walk(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return Promise.resolve(entry.isFile() ? [full] : []);
    }),
  );
  return nested.flat();
}

/** Parser CSV minimale con supporto a campi tra virgolette. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}
