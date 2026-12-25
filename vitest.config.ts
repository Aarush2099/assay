import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/verifier/src/__tests__/**/*.test.ts"],
    root: ".",
  },
  resolve: {
    alias: {
      "@trustreceipt/schema": "./packages/schema/src/index.ts",
    },
  },
});
