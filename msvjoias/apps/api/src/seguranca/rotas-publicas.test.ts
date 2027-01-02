/**
 * ROTA PUBLICA QUE ESQUECE DE SE PROTEGER.
 *
 * O index.ts tem uma lista de caminhos que passam SEM autenticacao. Eles
 * existem por um motivo real: o gateway do WhatsApp e o OAuth nao tem como
 * mandar o Bearer de uma pessoa. O acordo e que cada um desses se protege
 * SOZINHO, conferindo o proprio token.
 *
 * Uma ja tinha escapado: `POST /whatsapp/conexao` estava na lista e nao
 * conferia nada -- qualquer um na internet escrevia no diario de conexao do
 * numero dele. Descoberto lendo, nao por erro: rota aberta nao reclama.
 *
 * Este teste le a lista de verdade no index.ts, descobre qual funcao atende
 * cada caminho, e exige que ela confira o token. Acrescentar caminho a lista
 * sem protecao quebra aqui.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const INDEX = readFileSync(join(__dirname, "../index.ts"), "utf8");

/**
 * Caminhos liberados que TEM de conferir o proprio token.
 *
 * Fora desta conta ficam os que se protegem por outro desenho, cada um com
 * o porque -- nao e uma lista de perdao, e uma lista de justificativas.
 */
const PROTEGIDOS_DE_OUTRO_JEITO: Record<string, string> = {
  "/webhooks/meta": "confere a assinatura da Meta (HMAC do corpo)",
  "/webhooks/github": "confere a assinatura do GitHub (HMAC do corpo)",
  "/admin/migrate-legacy": "exige o proprio segredo no corpo",
  "/openapi.json": "documentacao publica, sem dado",
  "/.well-known/oauth-protected-resource": "descoberta de OAuth, publica por norma",
  "/.well-known/oauth-authorization-server": "descoberta de OAuth, publica por norma",
  "/.well-known/openid-configuration": "descoberta de OAuth, publica por norma",
  "/oauth/authorize": "e quem EMITE a credencial; se protege por PKCE",
  "/oauth/token": "e quem EMITE a credencial; confere o segredo do cliente",
  "/oauth/register": "cadastro de cliente OAuth, por norma aberto",
  "/oauth/revoke": "confere o segredo do cliente",
  "/errors": "so recebe relato de erro da tela, sem devolver nada",
};

/** Le da lista de verdade: `url.pathname === "/algo"` dentro do bloco. */
function caminhosPublicos(): string[] {
  const ini = INDEX.indexOf("const isPublicRequest");
  expect(ini, "nao achei o bloco isPublicRequest em index.ts").toBeGreaterThan(0);
  /* O FIM DO BLOCO E O PONTO-E-VIRGULA, nao uma linha em branco.
   *
   * Eu tinha cortado na primeira linha em branco -- e nao ha nenhuma: logo
   * depois da lista vem o bloco do OPTIONS do /mcp. O teste leu alem do fim
   * e acusou /mcp de ser rota publica desprotegida, que nao e. Falso
   * positivo do proprio teste, que e o jeito de uma trava virar ruido e
   * acabar desligada.
   *
   * A lista inteira e UMA expressao booleana, sem string que contenha ";":
   * o primeiro ponto-e-virgula e o fim dela, sempre. */
  const fim = INDEX.indexOf(";", ini);
  expect(fim, "nao achei o fim da lista isPublicRequest").toBeGreaterThan(ini);
  const bloco = INDEX.slice(ini, fim);

  const achados = new Set<string>();
  for (const m of bloco.matchAll(/url\.pathname (?:===|\.startsWith\()\s*"([^"]+)"/g)) {
    achados.add(m[1]!);
  }
  return [...achados];
}

/** Qual funcao atende esse caminho, segundo o roteamento do index.ts. */
function quemAtende(caminho: string): string | null {
  const esc = caminho.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `url\\.pathname (?:===|\\.startsWith\\()\\s*"${esc}"[^{]*\\{\\s*return (\\w+)\\(`,
  );
  return INDEX.match(re)?.[1] ?? null;
}

function arquivosDaApi(dir: string): string[] {
  const achados: string[] = [];
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) achados.push(...arquivosDaApi(caminho));
    else if (/\.ts$/.test(nome) && !/\.test\./.test(nome)) achados.push(caminho);
  }
  return achados;
}

/** O corpo da funcao confere algum token proprio? */
function confereToken(nomeDaFuncao: string): { achou: boolean; onde: string } {
  for (const caminho of arquivosDaApi(join(__dirname, ".."))) {
    const texto = readFileSync(caminho, "utf8");
    const re = new RegExp(`(?:export )?(?:async )?function ${nomeDaFuncao}\\b`);
    const i = texto.search(re);
    if (i < 0) continue;
    /* Do inicio da funcao ate a proxima declaracao no topo do arquivo. */
    const resto = texto.slice(i);
    const fim = resto.search(/\n(?:export )?(?:async )?function /);
    const corpo = fim > 0 ? resto.slice(0, fim) : resto;
    return {
      achou: /doGateway|GATEWAY_TOKEN|assinatura|segredo|PKCE|clientSecret/i.test(corpo),
      onde: caminho.replace(/\\/g, "/").split("/src/")[1] ?? caminho,
    };
  }
  return { achou: false, onde: "(funcao nao encontrada)" };
}

describe("toda rota publica se protege sozinha", () => {
  it("a lista de rotas publicas foi lida", () => {
    /* Lista vazia passaria verde sem conferir nada. */
    expect(caminhosPublicos().length).toBeGreaterThan(10);
  });

  it("nenhuma rota publica passa sem conferir alguma credencial", () => {
    const desprotegidas: string[] = [];

    for (const caminho of caminhosPublicos()) {
      if (caminho in PROTEGIDOS_DE_OUTRO_JEITO) continue;
      /* Arquivo de midia e foto do contato: leitura de bytes por <img>, que
       * nao manda cabecalho. Sao GET, nao mudam nada. */
      if (caminho === "/media/" || caminho === "/whatsapp/foto/") continue;

      const funcao = quemAtende(caminho);
      if (!funcao) {
        desprotegidas.push(
          `${caminho}: esta na lista publica e eu nao achei quem o atende.\n` +
            `  Ou o roteamento mudou, ou o caminho ficou na lista sem rota -- os dois\n` +
            `  merecem olhada: caminho publico orfao hoje vira rota aberta amanha.`,
        );
        continue;
      }
      const { achou, onde } = confereToken(funcao);
      if (!achou) {
        desprotegidas.push(
          `${caminho} -> ${funcao}() em ${onde} NAO confere credencial nenhuma.\n` +
            `  O caminho passa sem autenticacao (lista isPublicRequest) E a funcao\n` +
            `  nao olha token. Qualquer um na internet chama isso.\n` +
            `  Conserte a funcao, ou tire o caminho da lista, ou -- se ele se protege\n` +
            `  de outro jeito -- escreva o porque em PROTEGIDOS_DE_OUTRO_JEITO.`,
        );
      }
    }

    expect(desprotegidas.length, desprotegidas.join("\n\n")).toBe(0);
  });
});
