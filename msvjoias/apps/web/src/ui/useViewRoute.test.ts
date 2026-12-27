import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * O roteador reescreve o endereço para a tela do menu na primeira carga.
 *
 * Isso é bom para "/" virar "/inbox", e ruim para tudo que não é tela de
 * menu. A de consentimento do conector foi a vítima: quem vinha autorizar o
 * ChatGPT caía no chat, com os parâmetros do OAuth na URL e nada para
 * aprovar. Só apareceu quando exercitei o fluxo no navegador.
 */
const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const hook = fs.readFileSync(path.join(aqui, "useViewRoute.ts"), "utf8");
const app = fs.readFileSync(path.join(aqui, "App.tsx"), "utf8");

describe("caminhos que o roteador nao pode reescrever", () => {
  it("a tela de consentimento esta na lista", () => {
    expect(hook).toContain('"/oauth/consentimento"');
  });

  it("as duas saidas do hook consultam a lista", () => {
    // uma no setView, outra na normalizacao da primeira carga
    const quantas = [...hook.matchAll(/FORA_DO_MENU\.includes/g)].length;
    expect(quantas).toBe(2);
  });

  it("o App continua atendendo esse caminho", () => {
    expect(app).toContain('window.location.pathname === "/oauth/consentimento"');
    expect(app).toContain("<OAuthConsentView />");
  });

  it("as paginas legais seguem protegidas", () => {
    for (const rota of ["/privacidade", "/termos", "/exclusao-de-dados"]) {
      expect(hook).toContain(`"${rota}"`);
    }
  });
});
