import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { CatalogService } from "../src/catalog/catalogService.js";
import { DemoDataSource } from "../src/catalog/demoSource.js";
import { Database, setDb } from "../src/db/index.js";
import type { IdeaInput } from "../src/domain.js";
import { exportCardArt } from "../src/images/export.js";
import { imageStorage } from "../src/images/storage.js";
import { StudioService } from "../src/jobs/studioService.js";
import { JobWorker } from "../src/jobs/worker.js";

const spritesDir = path.join(os.tmpdir(), "tfs-test-sprites");
let db: Database;
let catalog: CatalogService;
let studio: StudioService;

beforeEach(async () => {
  db = new Database(":memory:");
  setDb(db);
  catalog = new CatalogService(db);
  await catalog.ensureImported(new DemoDataSource(spritesDir));
  studio = new StudioService(db, catalog);
});

const idea: IdeaInput = {
  mode: "custom",
  direction: { style: "watercolor", background: "misty forest" },
  variants: ["creative", "guided"],
  providers: "both",
  quantity: 1,
};

async function drain(worker: JobWorker) {
  for (let i = 0; i < 200; i++) {
    await worker.tick();
    const { queued, running } = studio.repo.summary();
    if (queued === 0 && running === 0) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("La coda non si è svuotata");
}

describe("PFI-001 · catalogo", () => {
  it("una coppia ordinata restituisce sprite e metadati, l'ordine conta", () => {
    const ab = catalog.getFusion(1, 2);
    const ba = catalog.getFusion(2, 1);
    expect(ab.id).toBe("1.2");
    expect(ba.id).toBe("2.1");
    expect(ab.name).not.toBe(ba.name);
    expect(ab.sprites[0]!.headId).toBe(1);
  });

  it("uno sprite mancante produce un errore esplicito", () => {
    const missing = db.get<{ h: number; b: number }>(
      `SELECT p1.id h, p2.id b FROM pokemon p1, pokemon p2
       WHERE NOT EXISTS (SELECT 1 FROM fusion_sprites s WHERE s.head_id = p1.id AND s.body_id = p2.id) LIMIT 1`,
    )!;
    expect(() => catalog.getFusion(missing.h, missing.b)).toThrowError(expect.objectContaining({ code: "fusion_sprite_missing" }));
  });

  it("i crediti non disponibili restano null, mai inventati", () => {
    const alt = db.get<{ id: string; artists: string | null }>("SELECT id, artists FROM fusion_sprites WHERE variant != '' LIMIT 1")!;
    expect(alt.artists).toBeNull();
    expect(catalog.getSprite(alt.id).artists).toBeNull();
  });
});

describe("PFI-002 · randomizzazione", () => {
  it("il lato bloccato non cambia mai", () => {
    for (let i = 0; i < 20; i++) {
      expect(catalog.random({ headId: 3 }).headId).toBe(3);
      expect(catalog.random({ bodyId: 5 }).bodyId).toBe(5);
    }
  });

  it("filtra le coppie solo automatiche e mantiene quelle con entrambe le versioni", async () => {
    db.run("UPDATE fusion_sprites SET variant = '-auto' WHERE head_id = 1 OR body_id = 1");
    db.run("UPDATE fusion_sprites SET variant = '' WHERE id = '1.2' OR id = '4.1'");
    db.run(`INSERT INTO fusion_sprites (id, head_id, body_id, variant, file, source)
      SELECT '1.2-auto', head_id, body_id, '-auto', file, source FROM fusion_sprites WHERE id = '1.2'`);
    expect(await catalog.randomAvailable({ headId: 1 }, undefined, true)).toEqual({ headId: 1, bodyId: 2 });
    expect(await catalog.randomAvailable({ bodyId: 1 }, undefined, true)).toEqual({ headId: 4, bodyId: 1 });
    expect(await catalog.randomAvailable({ headId: 1, bodyId: 3 })).toEqual({ headId: 1, bodyId: 3 });
    await expect(catalog.randomAvailable({ headId: 1, bodyId: 3 }, undefined, true))
      .rejects.toMatchObject({ code: "no_fusion_available" });
    const { partners } = await catalog.fusionPartners("body", 1);
    expect(partners).toMatchObject({ 2: "custom", 3: "automatic", 4: "missing" });
  });
});

describe("PFI-003/004 · idee e coda", () => {
  it("crea i job attesi e non duplica in caso di doppio click", () => {
    const first = studio.createIdea("1.2", idea, "request-key-0001");
    const second = studio.createIdea("1.2", idea, "request-key-0001");
    expect(first.jobs).toHaveLength(4); // 2 varianti × 2 provider
    expect(second.duplicate).toBe(true);
    expect(db.get<{ n: number }>("SELECT COUNT(*) n FROM jobs")!.n).toBe(4);
  });

  it("più idee indipendenti per la stessa fusione", () => {
    studio.createIdea("1.2", idea, "request-key-0001");
    studio.createIdea("1.2", { ...idea, mode: "auto", direction: {} }, "request-key-0002");
    expect(db.get<{ n: number }>("SELECT COUNT(*) n FROM ideas WHERE sprite_id = '1.2'")!.n).toBe(2);
  });

  it("blocca i conflitti non risolti e accetta l'override intenzionale", () => {
    const conflicting = { ...idea, direction: { composition: "wide landscape panorama" } };
    expect(() => studio.createIdea("1.2", conflicting, "request-key-0003")).toThrowError(expect.objectContaining({ code: "prompt_conflict" }));
    expect(studio.createIdea("1.2", { ...conflicting, acceptedConflicts: ["format-landscape"] }, "request-key-0004").jobs).toHaveLength(4);
  });

  it("il worker completa i job, salva le illustrazioni e i job sopravvivono al riavvio", async () => {
    studio.createIdea("1.2", idea, "request-key-0005");
    // Simula un crash con un job rimasto "running".
    db.run("UPDATE jobs SET status = 'running' WHERE rowid = (SELECT MIN(rowid) FROM jobs)");
    const worker = new JobWorker(db);
    expect(new StudioService(db, catalog).repo.recoverInterrupted()).toBe(1);
    await drain(worker);
    expect(studio.repo.summary().completed).toBe(4);
    const gallery = studio.gallery();
    expect(gallery[0]!.ideas[0]!.illustrations).toHaveLength(4);
  });

  it("annullamento di un job in coda e retry manuale senza duplicati", () => {
    const { jobs } = studio.createIdea("1.2", idea, "request-key-0006");
    const cancelled = studio.cancelJob(jobs[0]!.id);
    expect(cancelled.status).toBe("cancelled");
    expect(studio.retryJob(jobs[0]!.id).status).toBe("queued");
    expect(db.get<{ n: number }>("SELECT COUNT(*) n FROM jobs")!.n).toBe(4);
  });

  it("Edit usa la versione precedente, Regenerate usa lo sprite; entrambe creano nuove versioni", async () => {
    studio.createIdea("1.2", { ...idea, providers: "google", variants: ["guided"] }, "request-key-0007");
    const worker = new JobWorker(db);
    await drain(worker);
    const [original] = studio.gallery()[0]!.ideas[0]!.illustrations;

    const edit = studio.editIllustration(original!.id, "add falling leaves", "edit-key-0001");
    expect(edit.refs[0]).toBe(`illustration:${original!.id}`);
    expect(edit.refs).toContain("sprite:1.2");
    expect(edit.promptVersion).toBeTruthy();

    const regen = studio.regenerateIllustration(original!.id, {}, "regen-key-0001");
    expect(regen.refs).toEqual(["sprite:1.2"]);
    expect(regen.prompt).toContain("misty forest");

    await drain(worker);
    const illustrations = studio.gallery()[0]!.ideas[0]!.illustrations;
    const versions = illustrations.map((i) => i.version).sort();
    expect(versions).toEqual([1, 2, 3]);
    const edited = illustrations.find((image) => image.jobId === edit.id)!;
    const fromEdit = studio.regenerateIllustration(edited.id, {}, "regen-after-edit");
    expect(fromEdit.prompt).toContain("misty forest");
    expect(fromEdit.refs).toEqual(["sprite:1.2"]);
  });
});

describe("Export 5:7", () => {
  it("produce un PNG 5:7 senza deformare né tagliare", async () => {
    const { file } = await imageStorage.save("test_export", await fs.promises.readFile(path.join(spritesDir, "1.png")));
    const source = await imageStorage.read(file);
    const result = await exportCardArt(source, { width: 1000, background: "blur" });
    expect(result.width).toBe(1000);
    expect(result.height).toBe(1400);
    expect(result.paddingRatio).toBeGreaterThan(0); // sorgente quadrata → bande di sfondo
    expect(result.needsReview).toBe(true);
  });
});
