import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { GRID, alternateGenome, genomeFor, renderCreature, toRgba } from "./demoCreatures.js";
import type { DataSource, DatasetSnapshot, SourceFusionSprite, SourcePokemon } from "./types.js";

/** Creature inventate (nessun nome reale) con prefisso/suffisso per comporre i nomi delle fusioni. */
const DEMO_CREATURES: ReadonlyArray<readonly [prefix: string, suffix: string]> = [
  ["Sprou", "tle"], ["Emb", "rix"], ["Aqua", "rel"], ["Vol", "tip"], ["Pebb", "lin"], ["Glim", "mow"],
  ["Thor", "net"], ["Fros", "tail"], ["Mos", "sling"], ["Dus", "kit"], ["Cora", "lyn"], ["Zeph", "yrn"],
  ["Lumi", "fox"], ["Cinder", "paw"], ["Bram", "blin"], ["Quil", "lon"], ["Nim", "buff"], ["Rus", "toad"],
  ["Peta", "lisk"], ["Shade", "wing"], ["Tide", "pup"], ["Crys", "talk"], ["Fung", "loom"], ["Ember", "moth"],
];

const SPRITE_SCALE = 4;

/**
 * Regole deterministiche del dataset demo, scelte per esercitare tutti i casi della UI:
 * - alcune coppie non hanno sprite (errore esplicito, niente fallback inventati);
 * - alcune coppie hanno varianti alternative;
 * - le varianti alternative non hanno crediti (crediti "non disponibili").
 */
const hasSprite = (h: number, b: number) => (h * 31 + b * 17) % 9 !== 0;
const variantsFor = (h: number, b: number) => ((h + b * 3) % 5 === 0 ? ["", "a", "b"] : (h * b) % 4 === 1 ? ["", "a"] : [""]);

export class DemoDataSource implements DataSource {
  readonly id = "demo";
  readonly label = "Dataset demo sintetico (creature procedurali)";
  readonly isDemo = true;

  constructor(private readonly outputDir: string) {}

  async load(): Promise<DatasetSnapshot> {
    await fs.mkdir(this.outputDir, { recursive: true });
    const pokemon: SourcePokemon[] = [];
    const fusionSprites: SourceFusionSprite[] = [];
    const renders: Array<Promise<void>> = [];

    DEMO_CREATURES.forEach(([prefix, suffix], index) => {
      const id = index + 1;
      const file = path.join(this.outputDir, `${id}.png`);
      const genome = genomeFor(id);
      renders.push(this.writeSprite(file, genome, genome));
      pokemon.push({ id, name: prefix + suffix, namePrefix: prefix, nameSuffix: suffix, spriteFile: file });
    });

    for (const head of pokemon) {
      for (const body of pokemon) {
        if (!hasSprite(head.id, body.id)) continue;
        for (const variant of variantsFor(head.id, body.id)) {
          const file = path.join(this.outputDir, `${head.id}.${body.id}${variant}.png`);
          renders.push(this.writeSprite(file, alternateGenome(genomeFor(head.id), variant), genomeFor(body.id)));
          fusionSprites.push({
            headId: head.id,
            bodyId: body.id,
            variant,
            file,
            artists: variant ? null : ["Generatore procedurale demo"],
          });
        }
      }
    }

    await Promise.all(renders);
    return { source: this.id, pokemon, fusionSprites, warnings: [] };
  }

  private async writeSprite(file: string, headGenome: ReturnType<typeof genomeFor>, bodyGenome: ReturnType<typeof genomeFor>) {
    try {
      await fs.access(file);
      return; // già generato: il generatore è deterministico
    } catch {
      /* da generare */
    }
    const rgba = toRgba(renderCreature(headGenome, bodyGenome), headGenome, bodyGenome);
    await sharp(rgba, { raw: { width: GRID, height: GRID, channels: 4 } })
      .resize(GRID * SPRITE_SCALE, GRID * SPRITE_SCALE, { kernel: "nearest" })
      .png()
      .toFile(file);
  }
}
