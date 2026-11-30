import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { config } from "../config.js";

/** Storage su filesystem per le immagini generate. Il database conserva solo il nome del file. */
export const imageStorage = {
  async save(id: string, data: Buffer) {
    await fs.mkdir(config.imagesDir, { recursive: true });
    // Normalizza in PNG (i provider possono restituire JPEG o WebP) conservando la risoluzione originale.
    const image = sharp(data);
    const { width = null, height = null } = await image.metadata();
    const file = `${id}.png`;
    await image.png().toFile(path.join(config.imagesDir, file));
    return { file, width, height };
  },

  resolve(file: string) {
    const full = path.resolve(config.imagesDir, file);
    if (!full.startsWith(path.resolve(config.imagesDir) + path.sep)) throw new Error("Percorso immagine non valido");
    return full;
  },

  read(file: string) {
    return fs.readFile(this.resolve(file));
  },
};
