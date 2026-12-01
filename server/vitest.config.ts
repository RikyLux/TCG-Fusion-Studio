import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 20_000,
    // Provider sempre mock nei test: nessuna chiamata a pagamento in CI.
    env: {
      DATA_DIR: path.join(os.tmpdir(), "tcg-fusion-studio-test"),
      OPENAI_API_KEY: "",
      GOOGLE_API_KEY: "",
      GEMINI_API_KEY: "",
      FAL_KEY: "test-key-not-for-network-use",
      PIXAI_API_KEY: "",
      MOCK_MIN_DELAY_MS: "5",
      MOCK_MAX_DELAY_MS: "15",
      MOCK_FAILURE_RATE: "0",
    },
  },
});
