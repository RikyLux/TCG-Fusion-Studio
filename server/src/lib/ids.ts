import { createHash, randomUUID } from "node:crypto";

export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

export const hash = (...parts: unknown[]) =>
  createHash("sha256")
    .update(parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join("␞"))
    .digest("hex");
