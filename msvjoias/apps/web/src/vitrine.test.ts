/**
 * A VITRINE TEM DE CARREGAR O MESMO CSS DA PRODUCAO.
 *
 * Ela existe para eu VER a tela antes de publicar, ja que nao entro no
 * sistema. So que vitrine com folha de estilo diferente e pior do que nao
 * ter vitrine: ela mostra uma tela que ninguem ve, e manda consertar o lugar
 * errado.
 *
 * Aconteceu na primeira versao: escolhi cinco folhas a olho, esqueci
 * ds/ds.css, e o formulario apareceu desmontado. Eu estava a um passo de
 * "consertar" um design que estava certo.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function folhasDe(arquivo: string): string[] {
  const texto = readFileSync(join(__dirname, arquivo), "utf8");
  return [...texto.matchAll(/^import "(\.[^"]+\.css)";/gm)].map((m) => m[1]!);
}

describe("a vitrine mostra a tela de verdade", () => {
  it("carrega exatamente as mesmas folhas do main.tsx, na mesma ordem", () => {
    const producao = folhasDe("main.tsx");
    const vitrine = folhasDe("vitrine.tsx");

    expect(producao.length, "nao achei import de css no main.tsx").toBeGreaterThan(5);

    const faltando = producao.filter((f) => !vitrine.includes(f));
    const sobrando = vitrine.filter((f) => !producao.includes(f));

    const recado = [
      faltando.length
        ? `A vitrine NAO carrega: ${faltando.join(", ")}.\n` +
          `  Ela vai mostrar uma tela que ninguem ve, e eu vou "consertar" o lugar errado.`
        : "",
      sobrando.length
        ? `A vitrine carrega a mais: ${sobrando.join(", ")}.\n` +
          `  Estilo que a producao nao tem esconde o defeito de verdade.`
        : "",
      producao.join(",") !== vitrine.join(",") && !faltando.length && !sobrando.length
        ? `A ORDEM esta diferente. Em CSS a ordem decide quem vence:\n` +
          `  producao: ${producao.join(" -> ")}\n` +
          `  vitrine:  ${vitrine.join(" -> ")}`
        : "",
    ].filter(Boolean).join("\n\n");

    expect(vitrine.join(","), recado || undefined).toBe(producao.join(","));
  });

  it("a vitrine nao entra no pacote publicado", () => {
    /* O `vite build` so tem index.html como entrada. Se alguem apontar a
     * vitrine no index.html, ela vai para o ar com o servidor de mentira
     * junto -- e o servidor de mentira aceita qualquer senha de 3 letras. */
    const indexHtml = readFileSync(join(__dirname, "../index.html"), "utf8");
    expect(
      indexHtml.includes("vitrine"),
      "index.html aponta para a vitrine: ela iria para producao, com o servidor de mentira junto",
    ).toBe(false);
  });
});
