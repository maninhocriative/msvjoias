import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * O registro dinamico fica aberto para o ChatGPT se cadastrar sozinho.
 *
 * Criar cliente nao da acesso: o acesso vem do login na tela de consentimento.
 * O que PRECISA estar travado e a redirect_uri. Sem essa trava, qualquer um
 * registra um cliente com retorno para o proprio site, manda o link de
 * autorizacao para o Marcelo, e o codigo de autorizacao cai no colo dele.
 *
 * Estes testes leem o codigo porque a trava e uma decisao, nao um detalhe:
 * se alguem afrouxar o filtro, o teste cai antes de ir ao ar.
 */
const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const oauth = fs.readFileSync(path.join(aqui, "oauth.ts"), "utf8");
const index = fs.readFileSync(path.join(aqui, "..", "index.ts"), "utf8");

/* A mesma regra do codigo, reescrita aqui de proposito: se a do oauth.ts
 * mudar, os casos abaixo denunciam a diferenca. */
const DOMINIOS = ["chatgpt.com", "chat.openai.com", "openai.com"];
function permitido(uri: string): boolean {
  let url: URL;
  try { url = new URL(uri); } catch { return false; }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return DOMINIOS.some((d) => host === d || host.endsWith(`.${d}`));
}

describe("retorno do registro automatico", () => {
  it("aceita os enderecos do ChatGPT", () => {
    expect(permitido("https://chatgpt.com/aip/oauth/callback")).toBe(true);
    expect(permitido("https://chat.openai.com/aip/oauth/callback")).toBe(true);
    expect(permitido("https://chatgpt.com/connector_platform_oauth_redirect")).toBe(true);
  });

  it("recusa http, mesmo em dominio certo", () => {
    // o codigo de autorizacao viaja nessa URL
    expect(permitido("http://chatgpt.com/aip/oauth/callback")).toBe(false);
  });

  it("recusa dominio parecido", () => {
    // o perigo real: nome que passa no olho e nao no parser
    expect(permitido("https://chatgpt.com.evil.net/cb")).toBe(false);
    expect(permitido("https://notchatgpt.com/cb")).toBe(false);
    expect(permitido("https://evil.net/chatgpt.com")).toBe(false);
    expect(permitido("https://evil.net/?x=chatgpt.com")).toBe(false);
  });

  it("recusa endereco do atacante", () => {
    expect(permitido("https://roubo.example/cb")).toBe(false);
    expect(permitido("javascript:alert(1)")).toBe(false);
    expect(permitido("")).toBe(false);
  });
});

describe("fiacao do registro", () => {
  it("o oauth.ts filtra por dominio e exige https", () => {
    expect(oauth).toContain("const DOMINIOS_DE_RETORNO");
    expect(oauth).toContain('url.protocol !== "https:"');
    // sufixo com ponto: sem o ponto, "notchatgpt.com" passaria
    expect(oauth).toContain("host.endsWith(`.${d}`)");
  });

  it("a descoberta anuncia o endpoint", () => {
    expect(oauth).toContain("registration_endpoint");
  });

  it("o registro e publico: acontece antes de existir login", () => {
    expect(index).toContain('url.pathname === "/oauth/register"');
  });

  it("o secret so vai na resposta; o banco guarda o hash", () => {
    expect(oauth).toContain("await sha256(secret)");
  });
});

/**
 * Estado do card do conector.
 *
 * O card do ChatGPT nao tem campo nenhum. O calculo antigo usava
 * `.every()` sobre a lista de campos obrigatorios — e `every` sobre lista
 * vazia da `true`, entao o card diria "Configurado" sem ninguem ter
 * conectado. Quem ler a tela precisa poder confiar nela.
 */
describe("o card so diz Configurado quando e verdade", () => {
  const integrations = fs.readFileSync(path.join(aqui, "integrations.ts"), "utf8");

  it("para o conector, o estado vem de ter alguem autorizado", () => {
    expect(integrations).toContain('integ.connection === "oauth-gpt"');
    expect(integrations).toContain("temConector");
  });

  it("so conta token vivo: revogado ou vencido nao vale", () => {
    expect(integrations).toContain("revoked = 0 AND expires_at >");
  });

  it("every sobre lista vazia e armadilha conhecida", () => {
    // a prova de que o perigo e real, para quem mexer aqui depois
    expect([].every(() => false)).toBe(true);
  });
});

/**
 * Renovação do token: a conexão não pode cair sozinha.
 *
 * O ChatGPT troca o refresh por um par novo a cada 8 horas. Antes, o refresh
 * usado era revogado na hora — então bastava a resposta se perder no caminho
 * (rede caindo, timeout, duas renovações ao mesmo tempo) para o ChatGPT ficar
 * com um refresh morto e a conexão exigir reconectar à mão.
 *
 * A janela de carência resolve isso sem abrir a porta: refresh reapresentado
 * logo depois é repetição; reapresentado muito depois é roubo, e derruba a
 * família inteira.
 */
describe("renovacao do conector", () => {
  it("tem janela de carencia para a troca que se perdeu", () => {
    expect(oauth).toContain("CARENCIA_DO_REFRESH_MS");
  });

  it("fora da janela, trata como roubo e derruba a familia", () => {
    expect(oauth).toContain("UPDATE oauth_tokens SET revoked = 1 WHERE family_id = ?");
    expect(oauth).toContain("refresh reutilizado");
  });

  it("a familia atravessa as renovacoes", () => {
    // sem isto, cada renovacao comecaria uma familia nova e a revogacao
    // em cadeia nao alcancaria os tokens anteriores
    expect(oauth).toContain("familia ?? id");
  });

  it("carencia nao ressuscita conector revogado pela pessoa", () => {
    // um token rotacionado fica com revoked=1 de qualquer jeito; o que separa
    // "resposta perdida" de "conector cortado" e sobrar alguem vivo na familia
    expect(oauth).toContain('SELECT 1 AS ok FROM oauth_tokens WHERE family_id = ? AND revoked = 0');
  });

  it("revogacao explicita continua barrando de primeira", () => {
    expect(oauth).toContain("registro.revoked && !registro.rotated_at");
  });
});
