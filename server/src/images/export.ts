import sharp, { type Sharp } from "sharp";

export const CARD_RATIO = 5 / 7;
/** Larghezza della carta TCG standard: 63,5 mm = 2,5 pollici. */
const CARD_WIDTH_INCHES = 2.5;
const REVIEW_THRESHOLD = 0.12;

export interface ExportOptions {
  width: number;
  background: "blur" | "solid";
}

export interface ExportResult {
  data: Buffer;
  width: number;
  height: number;
  paddingRatio: number;
  needsReview: boolean;
}

/**
 * Adatta un'immagine al formato carta 5:7 senza deformare né tagliare il soggetto:
 * l'originale viene contenuto per intero e lo spazio residuo è riempito con
 * un'estensione sfocata dell'immagine stessa (o con il colore medio).
 * Se la banda aggiunta supera la soglia, l'export viene segnalato per revisione.
 */
export async function exportCardArt(source: Buffer, options: ExportOptions): Promise<ExportResult> {
  const width = Math.round(options.width / 5) * 5;
  const height = (width / 5) * 7;
  const { data: foreground, info: { width: fitW, height: fitH } } = await sharp(source)
    .autoOrient().resize(width, height, { fit: "inside", kernel: "lanczos3" }).png().toBuffer({ resolveWithObject: true });
  const paddingRatio = 1 - (fitW * fitH) / (width * height);

  let canvas: Sharp;
  if (options.background === "blur") {
    const backdrop = await sharp(source)
      .autoOrient()
      .resize(width, height, { fit: "cover" })
      .blur(Math.max(8, width / 40))
      .modulate({ brightness: 0.85 })
      .png()
      .toBuffer();
    canvas = sharp(backdrop);
  } else {
    const { dominant } = await sharp(source).stats();
    canvas = sharp({ create: { width, height, channels: 3, background: dominant } });
  }

  const data = await canvas
    .composite([{ input: foreground, left: Math.round((width - fitW) / 2), top: Math.round((height - fitH) / 2) }])
    .png()
    .withMetadata({ density: Math.round(width / CARD_WIDTH_INCHES) })
    .toBuffer();

  return { data, width, height, paddingRatio, needsReview: paddingRatio > REVIEW_THRESHOLD };
}
