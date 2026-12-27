import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // A regra de leitura de dinheiro, entre outras, vive no pacote
      // compartilhado: a tela e a API precisam ler o mesmo texto do mesmo
      // jeito, senão o valor gravado não é o que a pessoa digitou.
      "@msvjoias/shared": fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url)),
    },
  },
  server: {
    port: 5173
  }
});
