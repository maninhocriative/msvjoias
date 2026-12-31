import { describe, expect, it } from "vitest";
import { EsperaDoQr } from "./espera";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const sessao = fs.readFileSync(path.join(aqui, "session.ts"), "utf8");

/**
 * Só o código, sem comentário nenhum.
 *
 * Sem isto o teste bate no comentário que EXPLICA o defeito e acusa o defeito
 * como se ele ainda existisse. Já aconteceu duas vezes neste projeto.
 */
function soCodigo(texto: string): string {
  return texto.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

/** O corpo de uma função, do cabeçalho até a chave que fecha na coluna 0. */
function corpoDe(texto: string, assinatura: string): string {
  const i = texto.indexOf(assinatura);
  if (i < 0) throw new Error(`não achei no código: ${assinatura}`);
  const fim = texto.indexOf("\n}", i);
  return texto.slice(i, fim < 0 ? texto.length : fim);
}

/**
 * Dois defeitos encaixados impediram o pareamento em 31/12, e nenhum deles
 * aparecia em teste de lógica: os dois eram ligações que faltavam.
 *
 * 1. A tela pedia o código e NADA abria conexão, porque `marcarPedidoDeQr`
 *    devolvia em `status !== "aguardando_qr"` -- exatamente o estado de quem
 *    vai parear. O gateway ficava em "desconectado" a tentativa inteira.
 * 2. `EsperaDoQr.limpar()` existia e não era chamado em lugar nenhum. O
 *    primeiro código ficava na fila para sempre, respondido NA HORA a cada
 *    pedido: o botão girava sem parar com um código morto na tela.
 */
describe("pareamento: o pedido da tela abre conexão", () => {
  const corpo = soCodigo(corpoDe(sessao, "export function marcarPedidoDeQr"));

  it("não devolve só porque o estado não é aguardando_qr", () => {
    /* A linha que custou duas tentativas de pareamento. */
    expect(corpo).not.toContain('if (status !== "aguardando_qr") return;');
  });

  it("abre a conexão quando não há código vivo", () => {
    expect(corpo).toContain("void iniciar()");
  });

  it("apaga o código velho antes de abrir", () => {
    expect(corpo).toContain("limparQr()");
  });

  it("não empilha conexões: respeita quem já está abrindo", () => {
    expect(corpo).toMatch(/status === "conectando" \|\| abrindo !== null/);
  });

  it("não gera código para quem já está pareado", () => {
    expect(corpo).toContain('if (status === "conectado") return;');
  });
});

describe("pareamento: o código morto some de todos os lugares", () => {
  it("a fila de espera é limpa em algum ponto do código", () => {
    /* Era isto que faltava: o método existia e ninguém chamava. */
    expect(soCodigo(sessao)).toContain("esperaDoQr.limpar()");
  });

  it("limparQr apaga os três lugares onde o código vive", () => {
    const corpo = soCodigo(corpoDe(sessao, "function limparQr()"));
    expect(corpo).toContain("qrAtual = null");
    expect(corpo).toContain("qrEm = null");
    expect(corpo).toContain("esperaDoQr.limpar()");
  });

  it("esperarPeloQr não entrega código vencido", () => {
    const corpo = soCodigo(corpoDe(sessao, "export const esperarPeloQr"));
    expect(corpo).toMatch(/VALIDADE_DO_QR_MS.*limparQr\(\)/s);
  });

  it("nenhum lugar apaga só metade do código", () => {
    /* `qrAtual = null` solto, sem a fila junto, é o defeito voltando. */
    const soltos = sessao
      .split("\n")
      .filter((l) => /^\s*qrAtual = null;/.test(l))
      .length;
    expect(soltos).toBe(1); // só o de dentro de limparQr
  });
});

describe("a fila do QR", () => {
  it("entrega na hora o código que está vivo", async () => {
    const fila = new EsperaDoQr();
    fila.entregar("codigo-vivo");
    expect(await fila.esperar(50)).toBe("codigo-vivo");
  });

  it("depois de limpar, não entrega mais o código velho", async () => {
    const fila = new EsperaDoQr();
    fila.entregar("codigo-morto");
    fila.limpar();
    /* Sem código novo, o prazo vence e devolve null -- a tela mostra
     * "gerando", em vez de uma imagem que não funciona. */
    expect(await fila.esperar(20)).toBeNull();
  });

  it("quem espera recebe o código que chegar depois", async () => {
    const fila = new EsperaDoQr();
    const pedido = fila.esperar(500);
    expect(fila.pendentes).toBe(1);
    fila.entregar("codigo-novo");
    expect(await pedido).toBe("codigo-novo");
    expect(fila.pendentes).toBe(0);
  });
});
