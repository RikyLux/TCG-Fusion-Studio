import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { config } from "../config.js";

/** Storage su filesystem per le immagini generate. Il database conserva solo il nome del file. */
export const imageStorage = {
  async save(id: string, data: Buffer) {
    await fs.mkdir(config.imagesDir, { recursive: true });
    const { width, height, format } = await sharp(data).metadata();
    if (!width || !height || !format || !["png", "jpeg", "webp"].includes(format)) {
      throw new Error("Il provider ha restituito un formato immagine non supportato.");
    }
    const file = `${id}.${format === "jpeg" ? "jpg" : format}`;
    const target = this.resolve(file);
    try {
      await fs.writeFile(`${target}.tmp`, data);
      await fs.rename(`${target}.tmp`, target);
    } finally {
      await fs.rm(`${target}.tmp`, { force: true });
    }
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

  mimeType(file: string) {
    const extension = path.extname(file);
    return extension === ".jpg" || extension === ".jpeg" ? "image/jpeg" : extension === ".webp" ? "image/webp" : "image/png";
  },
};
