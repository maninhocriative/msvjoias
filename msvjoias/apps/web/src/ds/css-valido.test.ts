/**
 * O CSS PRECISA PASSAR NO MESMO ANALISADOR QUE O BUILD USA.
 *
 * Em 02/01 eu deixei um comentario sem fechar em clientes.css -- passei tres
 * argumentos para um `replace` que aceita dois, e a linha que fechava o
 * `/*` foi descartada em silencio. O comentario engoliu as regras de baixo.
 *
 * Os 65 testes passaram: nenhum deles lia CSS. O erro so apareceu no
 * `vite build`, ja na hora de publicar.
 *
 * A PRIMEIRA versao deste teste nao teria pego. Ela procurava comentario
 * aberto ate o fim do arquivo, e o meu nao era: ele fechava no proximo
 * `*​/` mais abaixo, levando junto o que estava no meio. Provei quebrando
 * de proposito e a trava passou verde -- exatamente o erro que o CLAUDE.md
 * descreve: teste que confirma a minha suposicao em vez de ler a realidade.
 *
 * Agora usa o postcss, o mesmo que o vite usa. O que quebra o build quebra
 * aqui, um minuto antes em vez de um minuto depois.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const RAIZ = join(__dirname, "..");

function folhas(dir: string): string[] {
  const achados: string[] = [];
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) achados.push(...folhas(caminho));
    else if (nome.endsWith(".css")) achados.push(caminho);
  }
  return achados;
}

describe("as folhas de estilo sao CSS valido", () => {
  it("achei as folhas", () => {
    /* Lista vazia passaria verde sem conferir nada. */
    expect(folhas(RAIZ).length).toBeGreaterThan(5);
  });

  it("todas passam no postcss, o mesmo analisador do build", () => {
    const quebradas: string[] = [];
    for (const caminho of folhas(RAIZ)) {
      const curto = caminho.replace(/\\/g, "/").split("/src/")[1] ?? caminho;
      try {
        postcss.parse(readFileSync(caminho, "utf8"), { from: caminho });
      } catch (e) {
        quebradas.push(
          `${curto}: ${e instanceof Error ? e.message : String(e)}\n` +
            "  O `vite build` vai recusar isto. Conserte antes de publicar.",
        );
      }
    }
    expect(quebradas.length, quebradas.join("\n\n")).toBe(0);
  });

  /* AQUI HAVIA UM TERCEIRO TESTE, E ELE FOI TIRADO.
   *
   * Ele acusava todo comentario que contivesse "{" ou "}", supondo que
   * isso so aconteceria quando um comentario engolisse regras. Acusou na
   * primeira rodada o whatsapp.css, onde um comentario CITA uma regra
   * antiga entre crases para explicar o que mudou -- comentario correto,
   * bem fechado.
   *
   * Trava que acusa o inocente acaba desligada, e aí não protege de nada.
   * O teste acima ja basta: o postcss REJEITA o caso de verdade, que foi
   * o meu -- conferido reproduzindo o erro de proposito. */
});
