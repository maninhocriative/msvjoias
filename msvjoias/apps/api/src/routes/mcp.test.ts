import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * As ferramentas do MCP seguem o papel de quem autorizou.
 *
 * Isto não é detalhe de interface: o conector age EM NOME de uma pessoa, e
 * dar a ele mais do que a pessoa tem é dar acesso por uma porta lateral.
 */
const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const mcp = fs.readFileSync(path.join(aqui, "mcp.ts"), "utf8");
const auth = fs.readFileSync(path.join(aqui, "..", "middleware", "auth.ts"), "utf8");

describe("ferramentas do MCP", () => {
  it("toda ferramenta declara a permissao que exige", () => {
    const nomes = [...mcp.matchAll(/name: "([a-z_]+)",\n    title:/g)].map((m) => m[1]);
    const permissoes = [...mcp.matchAll(/permissao: "([a-z]+)"/g)].map((m) => m[1]);
    expect(nomes.length).toBeGreaterThan(0);
    // uma permissão para cada ferramenta: nenhuma entra sem dono
    expect(permissoes.length).toBe(nomes.length);
  });

  it("tools/list filtra pelo papel de quem autorizou", () => {
    expect(mcp).toContain("principal.permissions[f.permissao]");
  });

  it("tools/call confere de novo, porque a lista e so uma sugestao", () => {
    expect(mcp).toContain("if (!principal.permissions[ferramenta.permissao])");
  });

  it("enviar mensagem exige escopo de escrita", () => {
    expect(mcp).toMatch(/escrita: true/);
    expect(mcp).toContain("ferramenta.escrita && principal.conector && principal.somenteLeitura");
  });

  it("permissao e escrita nao vazam para o cliente MCP", () => {
    // são campos nossos; o ChatGPT não precisa deles nem deve vê-los
    expect(mcp).toContain("({ permissao, escrita, ...publica })");
  });
});

describe("papeis", () => {
  it("admin NAO alcanca Configuracoes nem Usuarios", () => {
    const bloco = auth.match(/admin: \[([^\]]*)\]/)![1];
    expect(bloco).not.toContain('"settings"');
    expect(bloco).not.toContain('"users"');
  });

  it("master_admin continua com tudo", () => {
    expect(auth).toContain("master_admin: [...permissionKeys]");
  });

  it("o conector nunca recebe mais que a pessoa que autorizou", () => {
    // o principal do conector é montado a partir do user_access dela
    expect(auth).toContain("montarPrincipalDoConector");
    expect(auth).toContain("resolvePermissions(role, access.permissions)");
  });
});

/**
 * A trava global de leitura e o MCP.
 *
 * O index.ts recusa POST de conector somente-leitura. Isso protege o CRM
 * inteiro, mas o MCP fala JSON-RPC: ate "quem esta esperando" vai por POST.
 * Sem a excecao, o conector do Marcelo nao enxergaria ferramenta nenhuma —
 * foi exatamente o que aconteceu no primeiro teste em producao.
 *
 * A excecao so e segura porque mcp.ts confere `escrita` duas vezes. Se um
 * destes dois testes cair, o outro lado vira buraco.
 */
describe("trava de leitura x JSON-RPC", () => {
  const index = fs.readFileSync(path.join(aqui, "..", "index.ts"), "utf8");

  it("o /mcp passa pela trava global por metodo", () => {
    expect(index).toContain('url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")');
    expect(index).toContain('request.method !== "GET" && !souMcp');
  });

  it("em troca, o mcp.ts recusa ferramenta de escrita por conta propria", () => {
    expect(mcp).toContain("ferramenta.escrita && principal.conector && principal.somenteLeitura");
  });
});

/**
 * Inventario das ferramentas.
 *
 * Existe para que ninguem adicione ferramenta sem decidir se ela escreve.
 * Ferramenta nova faz este teste cair: a correcao e vir aqui, pensar, e
 * escrever o nome na lista certa. Dar `expect` em "o que estiver no arquivo"
 * nao protegeria nada.
 */
describe("inventario", () => {
  const blocos = mcp.split(/\n  \{\n/).slice(1);
  const lidas = new Set<string>();
  const escritas = new Set<string>();
  for (const b of blocos) {
    const nome = b.match(/name: "([a-z_]+)"/)?.[1];
    if (!nome) continue;
    (/escrita: true/.test(b) ? escritas : lidas).add(nome);
  }

  it("so estas ferramentas leem", () => {
    expect([...lidas].sort()).toEqual([
      "cadastros_pendentes",
      "consultar_vendas",
      "ler_conversa",
      "quem_esta_atendendo",
      "quem_esta_esperando",
      "resumo_do_dia",
    ]);
  });

  it("so estas ferramentas escrevem", () => {
    expect([...escritas].sort()).toEqual(["responder_no_chat"]);
  });
});
