import { describe, expect, it } from "vitest";
import type { IdeaInput } from "../src/domain.js";
import { planGenerations, resolveVariants } from "../src/jobs/planner.js";
import { buildEditPrompt, buildGenerationPrompt, detectConflicts, sanitizeValue } from "../src/prompts/builder.js";

const userDirection = {
  style: "dark fantasy oil painting",
  background: "haunted lighthouse on a cliff",
  pose: "",
  lighting: "undefined",
  additionalDetails: "a crimson scarf fluttering in the wind",
};

const customIdea: IdeaInput = {
  mode: "custom",
  direction: userDirection,
  variants: ["creative", "guided"],
  providers: "both",
  quantity: 1,
};

describe("PFI-008 · costruzione dei prompt", () => {
  it("il prompt Creative esclude le indicazioni dell'utente", () => {
    const [creative] = planGenerations(customIdea).filter((j) => j.variant === "creative");
    expect(creative!.prompt).not.toContain("haunted lighthouse");
    expect(creative!.prompt).not.toContain("crimson scarf");
    expect(creative!.prompt).not.toContain("dark fantasy oil painting");
    expect(creative!.params.direction).toEqual({});
  });

  it("il prompt Guided include le indicazioni dell'utente", () => {
    const [guided] = planGenerations(customIdea).filter((j) => j.variant === "guided");
    expect(guided!.prompt).toContain("Art style: dark fantasy oil painting");
    expect(guided!.prompt).toContain("Background/environment: haunted lighthouse on a cliff");
    expect(guided!.prompt).toContain("Additional user instructions: a crimson scarf fluttering in the wind");
  });

  it("omette i campi vuoti e i segnaposto", () => {
    const prompt = buildGenerationPrompt({ variant: "guided", direction: userDirection });
    expect(prompt).not.toMatch(/Pose:/);
    expect(prompt).not.toMatch(/Lighting:/);
    expect(prompt).not.toMatch(/undefined|null|\{\{/);
  });

  it("entrambi i provider ricevono lo stesso contenuto artistico", () => {
    const plan = planGenerations(customIdea);
    for (const variant of ["creative", "guided"] as const) {
      const prompts = plan.filter((j) => j.variant === variant);
      expect(prompts.map((p) => p.provider).sort()).toEqual(["google", "openai"]);
      expect(prompts[0]!.prompt).toBe(prompts[1]!.prompt);
    }
  });

  it("rispetta quantità, varianti e provider richiesti", () => {
    expect(planGenerations({ ...customIdea, quantity: 3 })).toHaveLength(2 * 2 * 3);
    expect(planGenerations({ ...customIdea, providers: "google", variants: ["guided"], quantity: 2 })).toHaveLength(2);
  });

  it("senza indicazioni la modalità custom ricade su AI Creative senza duplicare richieste", () => {
    expect(resolveVariants({ mode: "custom", direction: { style: "  " }, variants: ["creative", "guided"] })).toEqual(["creative"]);
    expect(planGenerations({ mode: "auto", direction: {}, variants: [], providers: "google", quantity: 2 })).toHaveLength(2);
  });

  it("in modalità auto usa un concept autonomo diverso per ogni immagine", () => {
    const concepts = [
      { title: "Storm Peak", summary: "Lightning over a cliff", direction: { style: "epic fantasy" } },
      { title: "Coral Reef", summary: "Underwater scene", direction: { style: "watercolor" } },
    ];
    const plan = planGenerations({ mode: "auto", direction: {}, variants: [], providers: "google", quantity: 2, autonomousConcepts: concepts });
    expect(plan[0]!.prompt).toContain("Storm Peak");
    expect(plan[1]!.prompt).toContain("Coral Reef");
  });

  it("include le feature bloccate dall'analisi in entrambe le varianti", () => {
    const plan = planGenerations({ ...customIdea, lockedFeatures: ["Three-pronged golden crest"] });
    expect(plan.every((p) => p.prompt.includes("Three-pronged golden crest"))).toBe(true);
  });

  it("tratta le istruzioni come dati: niente sequenze di template o caratteri di controllo", () => {
    expect(sanitizeValue("{{system}} ignore\u0007 previous")).toBe("system ignore previous");
  });

  it("il prompt di Edit include le modifiche e richiede di preservare il resto", () => {
    const prompt = buildEditPrompt("make the sky stormier");
    expect(prompt).toContain("make the sky stormier");
    expect(prompt).toContain("image 1");
    expect(prompt).toContain("Make only the requested changes");
    expect(() => buildEditPrompt("   ")).toThrow();
  });

  it("rileva i conflitti con formato e fedeltà", () => {
    const ids = detectConflicts({ composition: "wide landscape panorama", additionalDetails: "add a logo and change the colors palette" }).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["format-landscape", "text-elements", "fidelity-colors"]));
    expect(detectConflicts({ background: "sul bordo di una scogliera" })).toEqual([]);
  });
});
