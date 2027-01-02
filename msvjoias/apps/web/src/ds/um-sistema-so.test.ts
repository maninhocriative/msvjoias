/**
 * AS TELAS TEM DE PARECER O MESMO SISTEMA.
 *
 * Ele disse, olhando a tela em 02/01: *"os negocios ta tosco"*. O que ele
 * viu: "Esperando voce" era a UNICA tela com o titulo solto no fundo, sem
 * cartao, e com um vazio proprio flutuando. Todas as outras tinham cabecalho
 * em cartao com etiqueta.
 *
 * A causa nao foi descuido de CSS: foi eu INVENTAR um cabecalho e um vazio
 * proprios em vez de usar os que ja existiam. Quando cada tela traz o seu,
 * elas param de combinar -- e o conserto vira cinco consertos.
 *
 * Este teste nao manda ninguem refazer o que ja existe: ele impede o
 * PROXIMO. Cabecalho ou vazio novo, fora do sistema de design, quebra aqui.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const UI = join(__dirname, "../ui");

/**
 * Os que ja existiam antes da regra, com o porque de cada um ficar.
 *
 * Nao e perdao permanente: e divida anotada. Todos ja usam a definicao
 * compartilhada de `ds.css`; o que sobra em cada arquivo sao as areas da
 * grade que aquela tela realmente precisa.
 */
const DE_ANTES: Record<string, string> = {
  "cli-hero": "Clientes: grade com a faixa de numeros embaixo",
  "camp-hero": "Campanhas: mesma grade de Clientes",
  "ped-hero": "Pedidos: tem o funil e a faixa de alerta",
  "ag-hero": "Agentes: e o unico com figura de corpo inteiro",
  "legal-hero": "tela publica de termos, fora do painel",
};

function telas(): { nome: string; texto: string }[] {
  return readdirSync(UI)
    .filter((n) => n.endsWith(".tsx"))
    .map((n) => ({ nome: n, texto: readFileSync(join(UI, n), "utf8") }));
}

describe("as telas usam o cabecalho e o vazio do sistema", () => {
  it("achei as telas", () => {
    expect(telas().length).toBeGreaterThan(5);
  });

  it("nenhum cabecalho NOVO fora do sistema de design", () => {
    const novos: string[] = [];
    for (const { nome, texto } of telas()) {
      for (const m of texto.matchAll(/className="([a-z]+-hero)"/g)) {
        const classe = m[1]!;
        if (classe in DE_ANTES) continue;
        novos.push(
          `${nome} traz o seu proprio cabecalho "${classe}".\n` +
            `  Use <PageHeader> (que ja desenha o cartao, a etiqueta e a faixa),\n` +
            `  ou, se esta tela precisa mesmo de um proprio, acrescente-o a\n` +
            `  DE_ANTES com o motivo -- para a divida ficar escrita, nao escondida.`,
        );
      }
    }
    expect(novos.length, novos.join("\n\n")).toBe(0);
  });

  it("nenhum vazio desenhado a mao", () => {
    /* O sinal: um <strong> seguido de <p> dentro de uma div de classe
     * propria, que e exatamente o que o EmptyState ja faz. */
    const suspeitos: string[] = [];
    for (const { nome, texto } of telas()) {
      for (const m of texto.matchAll(
        /<div className="([a-z]+-(?:limpo|vazio|empty))"[^>]*>\s*(?:<[^>]+>\s*)?<strong>/g,
      )) {
        suspeitos.push(
          `${nome} desenha o proprio vazio ("${m[1]}").\n` +
            `  Use <EmptyState icon title description action /> -- e o mesmo que\n` +
            `  Pedidos e Vendas mostram, dentro do cartao.`,
        );
      }
    }
    expect(suspeitos.length, suspeitos.join("\n\n")).toBe(0);
  });

  it("o cabecalho do sistema realmente desenha um cartao", () => {
    /* Sem isto, a regra acima obrigaria todo mundo a usar um componente que
     * nao desenha nada -- que foi o estado em que "Esperando voce" ficou. */
    const ds = readFileSync(join(__dirname, "ds.css"), "utf8");
    /* Corta do inicio do seletor ate a chave que o fecha.
     *
     * Eu tinha cortado ate `.ds-page-head-copy` -- e havia DUAS no arquivo,
     * a primeira antes do bloco. O corte saiu vazio e o teste acusou que o
     * cabecalho nao tinha fundo, quando tinha. Falso positivo meu, de novo,
     * e foi ele que me fez achar a definicao duplicada: o cabecalho estava
     * escrito duas vezes no mesmo arquivo, de dois jeitos diferentes. */
    const ini = ds.indexOf(".ds-hero,");
    expect(ini, "nao achei o cabecalho do sistema em ds.css").toBeGreaterThan(0);
    const bloco = ds.slice(ini, ds.indexOf("}", ini) + 1);
    expect(bloco, "o cabecalho do sistema precisa de fundo").toMatch(/background:/);
    expect(bloco, "o cabecalho do sistema precisa de borda").toMatch(/border:/);
    expect(bloco, "o cabecalho do sistema precisa de canto arredondado").toMatch(/border-radius:/);
  });
});
