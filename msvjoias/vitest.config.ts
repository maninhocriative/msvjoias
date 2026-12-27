import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // os apps importam os pacotes pelo nome; o teste precisa saber onde eles estao
  resolve: {
    alias: {
      "@msvjoias/shared": resolve(__dirname, "packages/shared/src/index.ts"),
      "@msvjoias/messaging": resolve(__dirname, "packages/messaging/src/index.ts"),
      "@msvjoias/agents": resolve(__dirname, "packages/agents/src/index.ts"),
      "@msvjoias/followup": resolve(__dirname, "packages/followup/src/index.ts"),
      "@msvjoias/realtime": resolve(__dirname, "packages/realtime/src/index.ts"),
    },
  },
  test: {
    globals: false,
    environment: "node",
    passWithNoTests: true,
  },
});
