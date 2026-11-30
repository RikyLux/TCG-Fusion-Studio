/** Record prodotti da un adapter della sorgente dati, prima del salvataggio nel database. */
export interface SourcePokemon {
  id: number;
  name: string;
  namePrefix?: string;
  nameSuffix?: string;
  spriteFile: string | null;
}

export interface SourceFusionSprite {
  headId: number;
  bodyId: number;
  variant: string;
  file: string;
  artists: string[] | null;
}

export interface DatasetSnapshot {
  source: string;
  pokemon: SourcePokemon[];
  fusionSprites: SourceFusionSprite[];
  warnings: string[];
}

/**
 * Adapter verso una sorgente del dataset di Infinite Fusion.
 * Non esiste un'API pubblica verificata (vedi README → "Sorgente dati"):
 * le implementazioni leggono file locali, mai via scraping.
 */
export interface DataSource {
  readonly id: string;
  readonly label: string;
  readonly isDemo: boolean;
  load(): Promise<DatasetSnapshot>;
}
