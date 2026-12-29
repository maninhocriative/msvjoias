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
      "analisar_base_de_clientes",
      "analisar_conversas",
      "cadastros_pendentes",
      "consultar_catalogo",
      "consultar_clientes",
      "consultar_pedidos",
      "consultar_vendas",
      "ler_conversa",
      "listar_campanhas",
      "quem_esta_atendendo",
      "quem_esta_esperando",
      "resumo_do_dia",
      "simular_campanha",
      "ver_produto",
      "vestir_o_agente",
    ]);
  });

  it("so estas ferramentas escrevem", () => {
    expect([...escritas].sort()).toEqual([
      "anotar_na_memoria",
      "cadastrar_cliente",
      "criar_campanha",
      "criar_pedido",
      "registrar_venda",
      "responder_no_chat",
    ]);
  });
});

/**
 * As ações reusam as rotas da tela.
 *
 * Se o MCP tivesse a própria regra de registrar venda, passaria a existir um
 * segundo caminho para o mesmo fato — e no dia em que um dos dois mudasse, o
 * CRM teria duas verdades sobre quanto se vendeu.
 */
describe("acoes nao reimplementam regra", () => {
  it("venda, pedido e cliente passam pelos handlers que a tela usa", () => {
    expect(mcp).toContain("handleCreateSaleV2(");
    expect(mcp).toContain("handleCreateOrder(");
    expect(mcp).toContain("handleCreateCustomer(");
  });

  it("reais viram centavos num lugar so", () => {
    // o modelo fala em reais; o banco guarda centavos
    const conversoes = [...mcp.matchAll(/Math\.round\(\w+ \* 100\)/g)].length;
    expect(conversoes).toBeGreaterThanOrEqual(3);
  });

  it("a busca usa o parametro que a rota le de verdade", () => {
    // handleCustomers le "q"; mandar "busca" devolveria a lista inteira,
    // parecendo que funcionou
    expect(mcp).toContain("/customers?q=");
    expect(mcp).not.toContain("/customers?busca=");
  });

  it("pedido recusa pago maior que o total antes de gravar", () => {
    expect(mcp).toContain("O valor pago não pode passar do total do pedido.");
  });
});

describe("as ferramentas do agente", () => {
  const fonte = mcp;

  it("vestir_o_agente só lê: não muda nada no sistema", () => {
    const bloco = fonte.slice(fonte.indexOf('name: "vestir_o_agente"'), fonte.indexOf('name: "anotar_na_memoria"'));
    expect(bloco).not.toContain("escrita: true");
  });

  it("anotar_na_memoria escreve, e por isso respeita o escopo do token", () => {
    const bloco = fonte.slice(fonte.indexOf('name: "anotar_na_memoria"'), fonte.indexOf('name: "ler_conversa"'));
    expect(bloco).toContain("escrita: true");

    const despacho = fonte.slice(fonte.indexOf('case "anotar_na_memoria"'), fonte.indexOf('case "ler_conversa"'));
    expect(despacho).toContain("somenteLeitura");
  });

  it("as duas exigem a permissão de agentes, que só administrador tem", () => {
    const bloco = fonte.slice(fonte.indexOf('name: "vestir_o_agente"'), fonte.indexOf('name: "ler_conversa"'));
    expect((bloco.match(/permissao: "agents"/g) ?? []).length).toBe(2);
  });

  it("a descrição manda vestir ANTES de falar com cliente", () => {
    /* Se o modelo ler a descrição e não entender que é pré-requisito, ele
     * responde com o jeito dele e inventa preço e prazo. */
    const bloco = fonte.slice(fonte.indexOf('name: "vestir_o_agente"'), fonte.indexOf('name: "anotar_na_memoria"'));
    expect(bloco).toMatch(/ANTES/);
  });

  it("anotar avisa que o que a IA escreve não vale na hora", () => {
    const bloco = fonte.slice(fonte.indexOf('name: "anotar_na_memoria"'), fonte.indexOf('name: "ler_conversa"'));
    expect(bloco).toMatch(/revisar|revisão/i);
  });
});
