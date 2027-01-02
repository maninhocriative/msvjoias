/**
 * O NAVEGADOR CANCELA O QUE O SERVIDOR NAO LIBEROU -- e calado.
 *
 * Este teste le o codigo da TELA, procura todo cabecalho proprio que ela
 * manda, e exige que cada um esteja na lista do CORS. Nao e a minha lista
 * contra a minha suposicao: e a lista contra o codigo que roda.
 *
 * O erro que ele pegou: a tela passou a mandar `x-passe-particular` e eu
 * nao pus no CORS. A senha dele estava certa, o servidor devolvia o passe,
 * e a busca seguinte morria no preflight, ANTES de sair da maquina -- sem
 * log no servidor, porque o servidor nunca foi chamado, e sem erro na tela,
 * porque o React guarda o dado anterior e so redesenha a mesma tranca.
 *
 * O mesmo vale para os METODOS: PUT ja tinha faltado uma vez aqui.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ_TELA = join(__dirname, "../../../web/src");
const CORS = readFileSync(join(__dirname, "cors.ts"), "utf8");

function arquivosDaTela(dir: string): string[] {
  const achados: string[] = [];
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) {
      achados.push(...arquivosDaTela(caminho));
    } else if (/\.(ts|tsx)$/.test(nome) && !/\.test\./.test(nome)) {
      achados.push(caminho);
    }
  }
  return achados;
}

/** O que a linha do CORS libera, em minusculas. */
function liberados(): string[] {
  const m = CORS.match(/"access-control-allow-headers":\s*"([^"]*)"/);
  if (!m) throw new Error("Nao achei a linha access-control-allow-headers em cors.ts");
  return m[1]!.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/**
 * Todo cabecalho proprio que a tela poe num pedido.
 *
 * Pega as duas formas de escrever: `headers.set("x-algo", ...)` e o literal
 * `{ "x-algo": ... }`. So os proprios (`x-`) e os que precisam de permissao;
 * `content-type` e `authorization` entram na conta porque, faltando um
 * deles, o preflight cancela do mesmo jeito.
 */
function cabecalhosQueATelaManda(): { nome: string; onde: string }[] {
  const achados: { nome: string; onde: string }[] = [];
  for (const caminho of arquivosDaTela(RAIZ_TELA)) {
    const texto = readFileSync(caminho, "utf8");
    const curto = caminho.replace(/\\/g, "/").split("/web/src/")[1] ?? caminho;

    for (const m of texto.matchAll(/headers\.set\(\s*"([a-zA-Z0-9-]+)"/g)) {
      achados.push({ nome: m[1]!.toLowerCase(), onde: curto });
    }
    /* O literal so conta dentro de um bloco chamado headers, para nao
     * confundir com chave de objeto qualquer. */
    for (const bloco of texto.matchAll(/headers:\s*\{([^}]*)\}/g)) {
      for (const m of bloco[1]!.matchAll(/"([a-zA-Z0-9-]+)"\s*:/g)) {
        achados.push({ nome: m[1]!.toLowerCase(), onde: curto });
      }
    }
  }
  return achados;
}

describe("o CORS libera o que a tela realmente manda", () => {
  it("a pasta da tela foi encontrada", () => {
    /* Se o caminho quebrar, o teste passaria verde varrendo o vazio --
     * que e o jeito de uma trava nao proteger nada. */
    expect(arquivosDaTela(RAIZ_TELA).length).toBeGreaterThan(10);
  });

  it("todo cabecalho que a tela manda esta na lista do CORS", () => {
    const lista = liberados();
    const faltando = cabecalhosQueATelaManda().filter((c) => !lista.includes(c.nome));

    const recado = faltando
      .map(
        (c) =>
          `"${c.nome}" (mandado em ${c.onde}) NAO esta em access-control-allow-headers.\n` +
          `  O navegador vai CANCELAR esse pedido no preflight, antes de sair da maquina:\n` +
          `  sem log no servidor e, se o React ja tiver dado guardado, sem erro na tela.\n` +
          `  Ponha o nome em apps/api/src/http/cors.ts.`,
      )
      .join("\n\n");

    expect(faltando.length, recado).toBe(0);
  });

  it("os metodos que a tela usa estao liberados", () => {
    const m = CORS.match(/const METODOS = "([^"]*)"/);
    const metodos = (m?.[1] ?? "").split(",").map((s) => s.trim().toUpperCase());
    for (const preciso of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      expect(metodos, `faltou ${preciso} em METODOS`).toContain(preciso);
    }
  });
});
