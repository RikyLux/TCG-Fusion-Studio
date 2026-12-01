import path from "node:path";
import { downloadFusionDex } from "../catalog/fusionDex.js";
import { config } from "../config.js";

const root = process.argv[2] ? path.resolve(config.projectRoot, process.argv[2]) : config.dataset.fusionDexPath;
const { pokemon, self, triples } = await downloadFusionDex(root);
const sprites = (entries: typeof self) => entries.reduce((sum, entry) => sum + entry.sprites.length, 0);
console.log(`${pokemon.filter((entry) => entry.image).length} immagini base, ${sprites(self)} sprite per ${self.filter((entry) => entry.sprites.length).length}/${self.length} autofusioni, ${sprites(triples)} sprite per ${triples.length} fusioni triple.`);
console.log(root);
