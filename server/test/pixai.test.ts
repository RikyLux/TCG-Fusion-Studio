import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogService } from "../src/catalog/catalogService.js";
import { config } from "../src/config.js";
import { Database, now } from "../src/db/index.js";
import { StudioService } from "../src/jobs/studioService.js";
import { JobWorker } from "../src/jobs/worker.js";
import { readAnalytics, startApiUsage } from "../src/analytics/analytics.js";
import { MockImageProvider } from "../src/providers/mock.js";
import { PixAIProvider } from "../src/providers/pixai.js";
import { overrideProviders } from "../src/providers/registry.js";
import type { ImageRequest } from "../src/providers/types.js";
import { ideaInputSchema } from "../src/routes/schemas.js";

const fakeKey = "pixai-fixture-key";
const asset = "https://images-ng.pixai.art/output.png";
const taskId = "239999";
const version = "2057654211920869638";
const pixai = { loras: [{ versionId: version, weight: 0.8 }] };
const requestFor = (data: Buffer): ImageRequest => ({
  prompt: "Use image 1",
  images: [{ data, mimeType: "image/png", role: "sprite" }],
  signal: AbortSignal.timeout(5000),
  seed: "pixai-fixture",
});
const png = () => sharp({ create: { width: 40, height: 56, channels: 3, background: "#fb8" } }).png().toBuffer();
const file = (data: Buffer) => new Response(new Uint8Array(data), { headers: { "Content-Type": "image/png" } });

afterEach(() => vi.unstubAllGlobals());

describe("PixAI", () => {
  it("carica i riferimenti nell'ordine dell'edit e registra task, LoRA e crediti", async () => {
    const first = await png();
    const second = await sharp(first).negate().png().toBuffer();
    const uploads: Uint8Array[] = [];
    const waits = vi.fn(async () => {});
    let taskInput: unknown;
    let issued = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      const { hostname, pathname } = new URL(input);
      if (hostname === "api.pixai.art") expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${fakeKey}`);
      else expect(new Headers(init?.headers).has("authorization")).toBe(false);
      if (pathname === `/v2/generation-model-version/${version}`) {
        return Response.json({ loraBaseModelType: "MMDIT26B_MODEL", loraBaseModelId: "2024383378759147749" });
      }
      if (pathname === "/v2/media/image/upload-url") {
        issued++;
        return Response.json({ uploadUrl: `https://storage.googleapis.com/pixai/${issued}`, externalId: `ext-${issued}` });
      }
      if (hostname === "storage.googleapis.com") {
        expect(init?.method).toBe("PUT");
        uploads.push(init?.body as Uint8Array);
        return new Response(null);
      }
      if (pathname === "/v2/media/image/register") {
        return Response.json({ id: `media-${JSON.parse(init?.body as string).externalId}` });
      }
      if (pathname === "/v2/image/create") {
        taskInput = JSON.parse(init?.body as string);
        return Response.json({ id: taskId, status: "waiting" }, { status: 201 });
      }
      if (pathname === `/v2/task/${taskId}`) {
        return Response.json({ id: taskId, status: "completed", paidQuota: 1750, outputs: { mediaIds: ["result"] } });
      }
      if (pathname === "/v2/media/batch") return Response.json([{ urls: [{ type: "PUBLIC", url: asset }] }]);
      if (input.toString() === asset) return file(first);
      throw new Error(`Unexpected request ${pathname}`);
    }));
    const provider = new PixAIProvider(fakeKey, waits);
    const saveRemoteId = vi.fn();
    const request = requestFor(first);
    const result = await provider.edit({ ...request, prompt: "Edit image 1 using image 2.", pixai, saveRemoteId,
      images: [request.images[0]!, { data: second, mimeType: "image/png", role: "reference" }] });

    expect(uploads.map((image) => Buffer.from(image))).toEqual([first, second]);
    expect(taskInput).toMatchObject({
      modelVersionId: "2024383379556065549", width: 960, height: 1344, batchSize: 1, promptHelper: "disable",
      contextImages: ["media-ext-1", "media-ext-2"], loras: [{ modelId: version, weight: 0.8 }], prompt: "Edit image1 using image2.",
    });
    expect(saveRemoteId.mock.calls.map(([id]) => id)).toEqual(["pixai:submission-pending", taskId]);
    expect(waits).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ data: first, model: "Tsubaki.3", creditsUsed: 1750 });
  });

  it("rifiuta LoRA incompatibili prima di caricare lo sprite", async () => {
    const api = vi.fn(async () => Response.json({ loraBaseModelType: "SDXL_MODEL" }));
    vi.stubGlobal("fetch", api);
    const provider = new PixAIProvider(fakeKey);
    await expect(provider.generate({ ...requestFor(await png()), pixai })).rejects.toMatchObject({ retryable: false, message: expect.stringContaining("non è compatibile") });
    expect(api).toHaveBeenCalledTimes(1);
  });

  it.each([429, 502])("gestisce HTTP %s durante la creazione senza duplicare un invio incerto", async (status) => {
    const image = await png();
    const api = vi.fn(async (url: string | URL) => {
      const { pathname } = new URL(url);
      if (pathname.endsWith("upload-url")) return Response.json({ externalId: "ref", uploadUrl: "https://storage.googleapis.com/pixai/ref" });
      if (pathname === "/pixai/ref") return new Response(null);
      if (pathname.endsWith("/register")) return Response.json({ id: "ref1" });
      return Response.json({ message: "provider fixture error" }, { status });
    });
    vi.stubGlobal("fetch", api);
    const provider = new PixAIProvider(fakeKey);
    const saveRemoteId = vi.fn();
    await expect(provider.generate({ ...requestFor(image), saveRemoteId })).rejects.toMatchObject({ retryable: status === 429 });
    if (status === 429) {
      expect(saveRemoteId).toHaveBeenLastCalledWith(null);
    } else {
      expect(saveRemoteId).toHaveBeenCalledTimes(1);
      const calls = api.mock.calls.length;
      await expect(provider.generate({ ...requestFor(image), remoteId: saveRemoteId.mock.calls[0]?.[0] })).rejects.toMatchObject({ retryable: false });
      expect(api).toHaveBeenCalledTimes(calls);
    }
  });

  it("libera l'ID solo quando il provider conferma il fallimento, per consentire il retry manuale", async () => {
    const api = vi.fn(async () => Response.json({ id: taskId, status: "failed" }));
    vi.stubGlobal("fetch", api);
    const saveRemoteId = vi.fn();
    const provider = new PixAIProvider(fakeKey);
    await expect(provider.generate({ ...requestFor(await png()), remoteId: taskId, saveRemoteId })).rejects.toMatchObject({ retryable: false });
    expect(api).toHaveBeenCalledTimes(1);
    expect(saveRemoteId).toHaveBeenCalledWith(null);
  });

  it("riprende un task dal database e pubblica il risultato in galleria senza reinviarlo", async () => {
    const image = await png();
    const db = new Database(":memory:");
    const fixture = path.join(config.dataDir, "pixai-test", "1.2.png");
    await fs.mkdir(path.dirname(fixture), { recursive: true });
    await fs.writeFile(fixture, image);
    const catalog = new CatalogService(db);
    await catalog.ensureImported({
      id: "fixture", label: "Fixture", isDemo: false,
      load: async () => ({
        source: "fixture",
        pokemon: [{ id: 1, name: "One", spriteFile: null }, { id: 2, name: "Two", spriteFile: null }],
        fusionSprites: [{ headId: 1, bodyId: 2, variant: "", file: fixture, artists: null }], warnings: [],
      }),
    });
    overrideProviders({ image: { pixai: new MockImageProvider("pixai", "PixAI", "Tsubaki.3") } });
    const studio = new StudioService(db, catalog);
    const request = ideaInputSchema.parse({ mode: "auto", providers: ["google", "openai", "pixai"], quantity: 1, pixai });
    const { jobs } = studio.createIdea("1.2", request, "pixai-fixture-create");
    const target = jobs.find((job) => job.provider === "pixai")!;
    expect(target.pixai).toEqual(pixai);
    expect(jobs.filter((job) => job.provider !== "pixai").every((job) => !job.pixai)).toBe(true);
    for (const job of jobs.filter(({ provider }) => provider !== "pixai")) studio.cancelJob(job.id);
    db.run("INSERT INTO job_external_requests VALUES (?, ?)", target.id, taskId);
    startApiUsage(db, `${target.id}:remote:${taskId}`, "pixai", "generate");
    db.run("UPDATE jobs SET status = 'running', started_at = ?, attempts = 1 WHERE id = ?", now(), target.id);
    expect(studio.repo.recoverInterrupted()).toBe(1);
    overrideProviders({ image: { pixai: new PixAIProvider(fakeKey) } });
    const fetchMock = vi.fn(async (url: string | URL) => {
      if (url.toString() === `https://api.pixai.art/v2/task/${taskId}`) {
        return Response.json({ id: taskId, status: "completed", paidQuota: 400, outputs: { mediaUrls: [asset] } });
      }
      if (url.toString() === asset) return file(image);
      throw new Error("Un task ripreso non deve chiamare upload o create");
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const worker = new JobWorker(db);
      await worker.tick();
      await vi.waitFor(() => expect(studio.repo.job(target.id).status).toBe("completed"));
      const illustration = studio.gallery()[0]!.ideas[0]!.illustrations[0]!;
      expect(illustration.metadata).toMatchObject({ provider: "pixai", creditsUsed: 400, pixai });
      expect(readAnalytics(db, catalog).usage).toEqual([
        { provider: "pixai", operation: "generate", calls: 1, actualUsd: null, estimatedUsd: null, credits: 400, unknown: 0 },
      ]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(db.get("SELECT request_id FROM job_external_requests WHERE job_id = ?", target.id)).toMatchObject({ request_id: taskId });
    } finally {
      overrideProviders({ image: { pixai: new PixAIProvider("") } });
      await pause(0);
    }
  });
});
