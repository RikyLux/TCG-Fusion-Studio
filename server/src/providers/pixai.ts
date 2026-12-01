import { setTimeout as pause } from "node:timers/promises";
import sharp from "sharp";
import { z } from "zod";
import { ProviderError } from "../lib/errors.js";
import { toProviderError, wrapNetworkError } from "./http.js";
import type { ImageInput, ImageProvider, ImageRequest, ImageResult } from "./types.js";

const API = "https://api.pixai.art/v2";
const VERSION = "2024383379556065549";
const BASE_MODEL = "2024383378759147749";
const MODEL_TYPE = "MMDIT26B_MODEL";
const OUTPUT_SIZE = { width: 960, height: 1344 };
const SUBMISSION_PENDING = "pixai:submission-pending";
const MODEL_NAME = "Tsubaki.3";

export const pixaiOptionsSchema = z.object({
  loras: z.array(z.object({ versionId: z.string().trim().regex(/^\d{1,24}$/), weight: z.number().min(0).max(1) }))
    .max(15).refine((loras) => new Set(loras.map(({ versionId }) => versionId)).size === loras.length, "Scegli versioni LoRA distinte."),
});

const uploadSchema = z.object({ uploadUrl: z.string().url(), externalId: z.string().min(1) });
const idSchema = z.object({ id: z.string().min(1) });
const loraSchema = z.object({ loraBaseModelType: z.string().nullish(), loraBaseModelId: z.string().nullish() });
const taskSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["waiting", "running", "completed", "failed", "cancelled"]),
  paidQuota: z.number().nonnegative().nullish(),
  outputs: z.object({
    mediaUrls: z.array(z.string().nullable()).nullish(),
    mediaIds: z.array(z.string()).nullish(),
  }).nullish(),
  taskStatusMsgI18n: z.object({ defaultMessage: z.string().nullish() }).nullish(),
});
const mediaSchema = z.array(z.object({ urls: z.array(z.object({ type: z.string(), url: z.string() })).nullish() }));

function mediaUrl(value: string) {
  const url = new URL(value);
  const host = url.hostname;
  const allowed = host.endsWith(".pixai.art") || host === "storage.googleapis.com" ||
    host.endsWith(".storage.googleapis.com") || host.endsWith(".amazonaws.com") ||
    host.endsWith(".r2.cloudflarestorage.com") || host.endsWith(".cloudfront.net");
  if (url.protocol !== "https:" || url.port || url.username || url.password || !allowed) {
    throw new ProviderError("PixAI ha restituito un indirizzo media non riconosciuto.", false);
  }
  return url;
}

export class PixAIProvider implements ImageProvider {
  readonly id = "pixai" as const;
  readonly label = "PixAI";
  readonly model = MODEL_NAME;
  readonly mock = false;
  readonly pricePerImage = null;
  readonly capabilities = {
    referenceImage: true, multipleReferences: true, editing: true, nativeAspectRatios: ["5:7"],
    lora: true, dimensions: [OUTPUT_SIZE],
  };

  constructor(private readonly apiKey: string, private readonly wait: (signal: AbortSignal) => Promise<void> =
    (signal) => pause(2000, undefined, { signal })) {}

  generate(request: ImageRequest) {
    return this.run(request);
  }

  edit(request: ImageRequest) {
    return this.run(request);
  }

  private async api<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, input?: unknown) {
    const response = await fetch(API + path, {
      method: input === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, ...(input === undefined ? {} : { "Content-Type": "application/json" }) },
      body: input === undefined ? undefined : JSON.stringify(input),
      signal,
      redirect: "error",
    });
    if (!response.ok) throw await toProviderError(this.label, response, this.apiKey);
    return this.decode(response, schema);
  }

  private async decode<T>(response: Response, schema: z.ZodType<T>) {
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) throw new ProviderError("PixAI ha restituito una risposta inattesa.", true);
    return parsed.data;
  }

  private async upload(image: ImageInput, signal: AbortSignal) {
    const source = sharp(image.data);
    const { width, height } = await source.metadata();
    const resized = (width ?? 0) >= 4000 || (height ?? 0) >= 4000;
    const data = resized ? await source.autoOrient().resize(3999, 3999, { fit: "inside", withoutEnlargement: true }).png().toBuffer() : image.data;
    const { uploadUrl, externalId } = await this.api("/media/image/upload-url", uploadSchema, signal, {});
    const uploaded = await fetch(mediaUrl(uploadUrl), {
      method: "PUT",
      body: new Uint8Array(data),
      headers: { "Content-Type": resized ? "image/png" : image.mimeType },
      redirect: "error",
      signal,
    });
    if (!uploaded.ok) throw new ProviderError(`Caricamento su PixAI non riuscito (HTTP ${uploaded.status}).`, uploaded.status === 429 || uploaded.status >= 500);
    return (await this.api("/media/image/register", idSchema, signal, { externalId })).id;
  }

  private async submit(request: ImageRequest) {
    if (!request.images.length || request.images.length > 3) throw new ProviderError("PixAI richiede da una a tre immagini di riferimento.", false);
    const loras = request.pixai?.loras ?? [];
    for (const { versionId } of loras) {
      const { loraBaseModelType, loraBaseModelId } = await this.api(
        `/generation-model-version/${encodeURIComponent(versionId)}`, loraSchema, request.signal,
      );
      if (loraBaseModelType !== MODEL_TYPE || (loraBaseModelId && loraBaseModelId !== BASE_MODEL && loraBaseModelId !== VERSION)) {
        throw new ProviderError(`La versione LoRA ${versionId} non è compatibile con Tsubaki.3.`, false);
      }
    }

    const contextImages: string[] = [];
    for (const image of request.images) contextImages.push(await this.upload(image, request.signal));
    request.signal.throwIfAborted();
    request.onSubmit?.();
    request.saveRemoteId?.(SUBMISSION_PENDING);
    let response: Response;
    try {
      response = await fetch(API + "/image/create", {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          modelVersionId: VERSION, contextImages, ...OUTPUT_SIZE, batchSize: 1, promptHelper: "disable",
          prompt: (request.images.length === 1 ? "The reference sprite is image1.\n\n" : "") +
            request.prompt.replace(/\bimage\s+([1-3])\b/gi, "image$1"),
          ...(loras.length ? { loras: loras.map(({ versionId, weight }) => ({ modelId: versionId, weight })) } : {}),
        }),
        signal: request.signal,
        redirect: "error",
      });
    } catch {
      throw new ProviderError("PixAI non ha confermato l'invio. Verifica lo stato del task su PixAI prima di generare di nuovo.", false);
    }
    if (!response.ok) {
      if (response.status < 400 || response.status >= 500 || response.status === 408) {
        await response.body?.cancel().catch(() => undefined);
        throw new ProviderError(`Invio PixAI da verificare (HTTP ${response.status}). Controlla lo stato del task su PixAI.`, false);
      }
      request.saveRemoteId?.(null);
      throw await toProviderError(this.label, response, this.apiKey);
    }
    const task = await this.decode(response, taskSchema).catch(() => {
      throw new ProviderError("PixAI ha accettato la richiesta senza un task leggibile. Verifica lo stato su PixAI.", false);
    });
    request.saveRemoteId?.(task.id);
    return task;
  }

  private async run(request: ImageRequest): Promise<ImageResult> {
    if (!this.apiKey) throw new ProviderError("Configura PIXAI_API_KEY per usare PixAI.", false);
    if (request.remoteId === SUBMISSION_PENDING) {
      throw new ProviderError("Invio PixAI da verificare. Controlla il task sul sito PixAI per evitare una richiesta duplicata.", false);
    }
    try {
      const getTask = (id: string) => this.api(`/task/${encodeURIComponent(id)}`, taskSchema, request.signal);
      let task = request.remoteId ? await getTask(request.remoteId) : await this.submit(request);
      while (task.status === "waiting" || task.status === "running") {
        await this.wait(request.signal);
        task = await getTask(task.id);
      }
      request.onUsage?.({ creditsUsed: task.paidQuota ?? undefined }, task.status === "completed");
      if (task.status !== "completed") {
        request.saveRemoteId?.(null);
        const detail = task.taskStatusMsgI18n?.defaultMessage?.split(this.apiKey).join("[redacted]").slice(0, 250);
        throw new ProviderError(`Task PixAI ${task.status === "failed" ? "fallito" : "annullato"}${detail ? ` (${detail})` : ""}.`, false);
      }
      let url = task.outputs?.mediaUrls?.find(Boolean);
      const mediaId = task.outputs?.mediaIds?.[0];
      if (!url && mediaId) {
        const media = await this.api(`/media/batch?ids=${encodeURIComponent(mediaId)}`, mediaSchema, request.signal);
        url = media[0]?.urls?.find(({ type }) => type === "PUBLIC")?.url;
      }
      if (!url) throw new ProviderError("PixAI non ha restituito l'immagine del task.", false);
      const response = await fetch(mediaUrl(url), { signal: request.signal, redirect: "error" });
      if (!response.ok) {
        throw new ProviderError(`Download PixAI non riuscito (HTTP ${response.status}).`, response.status === 429 || response.status >= 500);
      }
      return {
        data: Buffer.from(await response.arrayBuffer()),
        mimeType: response.headers.get("content-type")?.split(";")[0] ?? "image/png",
        model: MODEL_NAME,
        creditsUsed: task.paidQuota ?? undefined,
        raw: { requestId: task.id, modelVersionId: VERSION },
      };
    } catch (error) {
      wrapNetworkError(this.label, error, request.signal);
    }
  }
}
