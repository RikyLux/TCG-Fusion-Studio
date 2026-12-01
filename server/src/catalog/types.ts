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
  fusions?: SourceFusion[];
  warnings: string[];
}

export interface SourceFusion {
  headId: number;
  bodyId: number;
  name: string;
  primaryVariant: string | null;
}

/** Adapter verso una sorgente del dataset di Infinite Fusion. */
export interface DataSource {
  readonly id: string;
  readonly label: string;
  readonly isDemo: boolean;
  load(): Promise<DatasetSnapshot>;
}
