/** Forza il re-import del dataset dalla sorgente configurata (IF_DATASET_PATH oppure demo). */
import { CatalogService, createDataSource } from "../catalog/catalogService.js";

const source = createDataSource();
console.log(`Import da: ${source.label}`);
const catalog = new CatalogService();
const warnings = await catalog.ensureImported(source, true);
warnings.forEach((w) => console.warn(`⚠ ${w}`));
const info = catalog.info();
console.log(`✔ ${info.pokemonCount} Pokémon, ${info.fusionSpriteCount} sprite di fusione importati.`);
