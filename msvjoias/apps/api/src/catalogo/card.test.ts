import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { formatarPreco, legendaDoCard, urlDaImagem, type CardProduto } from "./card";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const gateway = fs.readFileSync(path.join(aqui, "..", "routes", "whatsapp-gateway.ts"), "utf8");
const mcp = fs.readFileSync(path.join(aqui, "..", "routes", "mcp.ts"), "utf8");

const BASE = "https://api.exemplo.dev";

const pingente: CardProduto = {
  id: "p1", sku: "PF010003-01", nome: "Pingente Inox Redondo",
  descricao: "Foto e sentimento eternizados.", precoCents: 13900, preco: "R$ 139,00",
  estoque: 4, imageKey: "catalogo/PF010003-01/principal.png",
  imagemUrl: `${BASE}/media/catalogo/PF010003-01/principal.png`, contentType: "image/png",
};

describe("a foto vira endereco que abre sem sessao", () => {
  it("monta a URL a partir da chave do R2", () => {
    expect(urlDaImagem(BASE, "catalogo/PF010003-01/principal.png"))
      .toBe(`${BASE}/media/catalogo/PF010003-01/principal.png`);
  });

  it("escapa cada pedaco do caminho, sem comer as barras", () => {
    // se a barra fosse escapada, /media/ nao acharia o objeto
    const url = urlDaImagem(BASE, "catalogo/anel prata/foto 1.png");
    expect(url).toContain("/media/catalogo/anel%20prata/foto%201.png");
  });

  it("sem foto, nao inventa endereco", () => {
    expect(urlDaImagem(BASE, null)).toBeNull();
  });

  it("nao duplica barra quando a base termina em /", () => {
    expect(urlDaImagem("https://x.dev/", "a.png")).toBe("https://x.dev/media/a.png");
  });
});

describe("preco e legenda sao os mesmos em todo canal", () => {
  it("formata em real", () => {
    expect(formatarPreco(13900).replace(/\u00a0/g, " ")).toBe("R$ 139,00");
    expect(formatarPreco(0).replace(/\u00a0/g, " ")).toBe("R$ 0,00");
  });

  it("a legenda traz nome, preco e descricao", () => {
    const l = legendaDoCard(pingente);
    expect(l).toContain("Pingente Inox Redondo");
    expect(l).toContain("139,00");
    expect(l).toContain("eternizados");
  });

  it("produto sem descricao nao deixa linha vazia", () => {
    const l = legendaDoCard({ ...pingente, descricao: null });
    expect(l.split("\n").length).toBe(2);
  });
});

/**
 * O bug que fazia o card sair sem foto.
 *
 * O painel grava `imageKey` no payload do card; a entrega ao gateway
 * procurava `mediaUrl`, que nenhum card tem. Resultado: todo card de produto
 * saía pelo WhatsApp só com a legenda, e sem erro em lugar nenhum — o tipo
 * de falha que ninguém vê no log, só o cliente vê na tela.
 */
describe("a foto chega ao gateway", () => {
  it("a entrega deriva a URL do imageKey", () => {
    expect(gateway).toContain("urlDaImagem(base, payload.imageKey ?? null)");
  });

  it("mediaUrl explicita continua valendo, quando existe", () => {
    // anexo que ja veio com endereco proprio nao pode ser atropelado
    expect(gateway).toContain("payload.mediaUrl ??");
  });

  it("derivar na hora faz a troca de foto valer para card ja enfileirado", () => {
    // a URL nao e guardada: nasce no momento da entrega
    expect(gateway).toContain("const base = new URL(request.url).origin");
  });
});

describe("o ChatGPT recebe foto, nao chave nem so link", () => {
  it("ver_produto devolve conteudo de imagem", () => {
    expect(mcp).toContain('type: "image"');
    expect(mcp).toContain("mimeType: card.contentType");
  });

  it("le a foto do R2 na hora da pergunta", () => {
    expect(mcp).toContain("env.MEDIA_BUCKET.get(card.imageKey)");
  });

  it("imagem grande demais nao derruba a resposta inteira", () => {
    expect(mcp).toContain("4 * 1024 * 1024");
  });

  it("image_key nunca e devolvido ao cliente MCP", () => {
    // o campo interno nao aparece no que ver_produto monta
    const trecho = mcp.slice(mcp.indexOf('if (nome === "ver_produto")'));
    const dados = trecho.slice(trecho.indexOf("const dados = {"), trecho.indexOf("const conteudo"));
    expect(dados).not.toContain("imageKey");
    expect(dados).toContain("foto: card.imagemUrl");
  });

  it("a busca usa a mesma montagem do painel", () => {
    expect(mcp).toContain("cardsPorBusca(env");
  });
});

/**
 * A conversão da foto para base64.
 *
 * O primeiro jeito foi byte a byte, e derrubou o Worker: um milhão de
 * concatenações numa foto de 1 MB estoura o limite de CPU, e a resposta
 * simplesmente não sai — do lado de fora parece queda de conexão, sem erro
 * nenhum para explicar. Só apareceu porque exercitei no navegador em vez de
 * confiar no "compilou".
 */
describe("a foto grande nao pode derrubar a resposta", () => {
  it("a conversao e em blocos, nao byte a byte", () => {
    expect(mcp).toContain("function paraBase64");
    expect(mcp).toContain("bytes.subarray(i, i + BLOCO)");
    expect(mcp).not.toContain("for (const b of bytes) bin +=");
  });

  it("o bloco e grande o bastante para valer a pena", () => {
    expect(mcp).toContain("const BLOCO = 0x8000");
  });
});

/**
 * O erro tem de chegar dizendo o que é.
 *
 * A consulta do card citava `p.stock`, coluna que não existe — o estoque
 * fica por tamanho, em outra tabela. A exceção saía sem cabeçalho de CORS,
 * e no navegador aparecia como "Failed to fetch". Procurei rede durante um
 * tempo por causa de um erro de SQL que ninguém dizia em voz alta.
 */
describe("erro do MCP chega nomeado", () => {
  it("a entrada do MCP embrulha tudo e responde JSON-RPC", () => {
    expect(mcp).toContain("async function servirMcp");
    expect(mcp).toContain("return await servirMcp(env, request, principal)");
    expect(mcp).toContain("code: -32603");
  });

  it("o erro sai pela mesma funcao que poe os cabecalhos de CORS", () => {
    const entrada = mcp.slice(mcp.indexOf("export async function handleMcp"));
    const corpo = entrada.slice(0, entrada.indexOf("async function servirMcp"));
    expect(corpo).toContain("return resposta(");
  });
});

/**
 * O schema de teste precisa ser o schema de verdade.
 *
 * Eu criei a tabela de teste com uma coluna `stock` que o banco não tem, e
 * o teste passou provando a minha suposição. Daqui em diante, se a migração
 * e o teste discordarem sobre as colunas, é o teste que cai.
 */
describe("o banco de teste nao inventa coluna", () => {
  const fake = fs.readFileSync(path.join(aqui, "..", "rotinas", "d1-de-teste.ts"), "utf8");
  const migracao = fs.readFileSync(
    path.join(aqui, "..", "..", "..", "..", "packages", "db", "d1", "migrations", "0007_catalog.sql"),
    "utf8",
  );

  function colunasDe(sql: string, tabela: string): Set<string> {
    const i = sql.indexOf(`CREATE TABLE IF NOT EXISTS ${tabela} (`);
    const j = i >= 0 ? i : sql.indexOf(`CREATE TABLE ${tabela} (`);
    const corpo = sql.slice(sql.indexOf("(", j) + 1, sql.indexOf(");", j));
    return new Set(
      corpo.split("\n")
        .map((l) => l.trim().replace(/--.*$/, "").trim())
        .filter((l) => l && !/^(FOREIGN|PRIMARY|UNIQUE|CHECK|CONSTRAINT)/i.test(l))
        .map((l) => l.split(/[\s(]/)[0])
        .filter(Boolean),
    );
  }

  it("catalog_products de teste nao tem coluna que a migracao nao tem", () => {
    const reais = colunasDe(migracao, "catalog_products");
    const teste = colunasDe(fake, "catalog_products");
    const inventadas = [...teste].filter((c) => !reais.has(c));
    expect(inventadas).toEqual([]);
  });

  it("o estoque continua morando por tamanho", () => {
    expect(colunasDe(migracao, "catalog_products").has("stock")).toBe(false);
    expect(colunasDe(migracao, "catalog_product_sizes").has("stock")).toBe(true);
  });
});

/**
 * O card precisa aparecer no chat.
 *
 * O painel enfileira o card direto em `outbox_messages`, sem passar por
 * `messages` — então a conversa nunca ficava sabendo. No teste real o card
 * chegou no WhatsApp e o cliente respondeu elogiando a peça, mas no chat do
 * CRM só aparecia a resposta dele: o atendente via alguém comentando um
 * pingente sem ver pingente nenhum.
 */
describe("o que sai pela fila entra na conversa", () => {
  const gw = fs.readFileSync(path.join(aqui, "..", "routes", "whatsapp-gateway.ts"), "utf8");

  it("o envio confirmado registra a mensagem", () => {
    expect(gw).toContain("async function registrarNaConversa");
    expect(gw).toContain("await registrarNaConversa(env, id, agora)");
  });

  it("nao duplica se o aviso chegar duas vezes", () => {
    const fn = gw.slice(gw.indexOf("async function registrarNaConversa"));
    expect(fn).toContain("SELECT id FROM messages WHERE id = ? OR external_message_id = ?");
    expect(fn).toContain("if (ja) return;");
  });

  it("guarda a foto do card junto", () => {
    const fn = gw.slice(gw.indexOf("async function registrarNaConversa"));
    expect(fn).toContain("media_storage_key");
    expect(fn).toContain("JSON.parse(item.payload_json).imageKey");
  });

  it("falhar aqui nao desfaz o envio nem pede nova tentativa", () => {
    // a mensagem ja saiu: estourar agora faria o gateway mandar de novo
    const fn = gw.slice(gw.indexOf("async function registrarNaConversa"));
    expect(fn).toContain("} catch (erro) {");
    expect(fn).not.toContain("throw");
  });

  it("a conversa sobe na lista, como em qualquer mensagem", () => {
    const fn = gw.slice(gw.indexOf("async function registrarNaConversa"));
    expect(fn).toContain("UPDATE conversations");
    expect(fn).toContain("last_message_at");
  });
});

/**
 * O INSERT precisa preencher tudo que a tabela exige.
 *
 * Faltava `updated_at`, que é NOT NULL. O banco recusava a linha, o `catch`
 * engolia o erro, e o card saía no WhatsApp e sumia do chat sem deixar
 * rastro. Gastei dois disparos para o número do Thiago antes de olhar o
 * schema — e esse é o custo de depender de teste manual para o que uma
 * conferência de colunas pega sozinha.
 */
describe("o INSERT na conversa preenche o obrigatorio", () => {
  const gw = fs.readFileSync(path.join(aqui, "..", "routes", "whatsapp-gateway.ts"), "utf8");
  const schema = fs.readFileSync(
    path.join(aqui, "..", "..", "..", "..", "packages", "db", "d1", "migrations", "0001_initial_operational_schema.sql"),
    "utf8",
  );

  /** Colunas NOT NULL de `messages` que não têm valor padrão. */
  function obrigatoriasDeMessages(): string[] {
    const i = schema.indexOf("CREATE TABLE IF NOT EXISTS messages (");
    const corpo = schema.slice(schema.indexOf("(", i) + 1, schema.indexOf(");", i));
    return corpo.split("\n")
      .map((l) => l.trim())
      .filter((l) => /NOT NULL/i.test(l) && !/DEFAULT/i.test(l))
      .map((l) => l.split(/\s/)[0])
      .filter((c) => c && !/^(FOREIGN|PRIMARY|UNIQUE|CHECK)/i.test(c));
  }

  it("nenhuma coluna obrigatoria fica de fora", () => {
    const fn = gw.slice(gw.indexOf("async function registrarNaConversa"));
    const insert = fn.slice(fn.indexOf("INSERT INTO messages"), fn.indexOf("VALUES"));

    const faltando = obrigatoriasDeMessages().filter((col) => {
      // direction e sender_type vão escritos no próprio VALUES
      if (["direction", "sender_type"].includes(col)) return false;
      return !insert.includes(col);
    });

    expect(faltando).toEqual([]);
  });

  it("updated_at esta la, que foi a que faltou", () => {
    const fn = gw.slice(gw.indexOf("async function registrarNaConversa"));
    expect(fn.slice(0, fn.indexOf("VALUES") + 400)).toContain("updated_at");
  });
});

/**
 * Editar o produto precisa mudar tudo que depende dele.
 *
 * Os sinônimos de busca nasciam do nome só na criação. Renomear uma peça
 * deixava a IA achando pelo nome ANTIGO e cega para o novo — e nada na tela
 * mostrava isso, porque o catálogo exibia o nome certo o tempo todo. O
 * cliente pedia pelo nome novo e ouvia que não tinha.
 */
describe("editar produto alcanca a busca e os cards", () => {
  const cat = fs.readFileSync(path.join(aqui, "..", "routes", "catalog.ts"), "utf8");
  const gw = fs.readFileSync(path.join(aqui, "..", "routes", "whatsapp-gateway.ts"), "utf8");

  it("a edicao refaz os sinonimos de busca", () => {
    expect(cat).toContain("const mudouONome");
    expect(cat).toContain("DELETE FROM catalog_product_aliases WHERE product_id = ? AND origem = 'nome'");
  });

  it("sinonimo escrito a mao nao e apagado junto", () => {
    // apagar decisão de alguém sem avisar é pior do que deixar sobrando
    const trecho = cat.slice(cat.indexOf("const mudouONome"));
    expect(trecho.slice(0, 900)).toContain("origem = 'nome'");
    expect(trecho.slice(0, 900)).not.toContain("DELETE FROM catalog_product_aliases WHERE product_id = ?\"");
  });

  it("os aliases novos nascem marcados", () => {
    expect(cat).toContain("origem, created_at) VALUES (?, ?, ?, 'nome', ?)");
  });

  it("a legenda do card sai do catalogo na hora do envio", () => {
    expect(gw).toContain("precoENomeAtuais");
    expect(gw).toContain("atualizarLegenda");
  });

  it("a troca de preco preserva a numeracao do lote", () => {
    // "*2. Nome*" não pode virar "*Nome*" e bagunçar a ordem dos cards
    const fn = gw.slice(gw.indexOf("function atualizarLegenda"));
    expect(fn).toContain("num");
  });
});

/**
 * Ausência de resposta não é resposta negativa.
 *
 * A linha de status nasce quando o card é salvo, com `last_check_*` vazio, e
 * `Boolean(null)` é false — então "nunca testado" era lido como "testou e
 * reprovou". O card do Render apareceu "Com erro" estando perfeitamente
 * configurado e já listando os deploys. O rótulo mentia sobre o estado.
 */
describe("o card nao diz erro sem ter havido erro", () => {
  const integrations = fs.readFileSync(path.join(aqui, "..", "routes", "integrations.ts"), "utf8");

  it("so ha ultimo teste se um teste aconteceu", () => {
    expect(integrations).toContain("st?.last_check_at");
  });

  it("a armadilha de Boolean(null) e real", () => {
    // a prova, para quem mexer aqui depois
    expect(Boolean(null)).toBe(false);
  });
});

/**
 * Presença de verdade, não deduzida.
 *
 * A tela dizia "visto por último às 14h" quando a pessoa tinha ESCRITO às
 * 14h — não quando tinha aberto o WhatsApp. Quem abriu às 20h sem escrever
 * aparecia como sumido desde as 14h. Era um palpite com cara de informação.
 */
describe("visto por ultimo vem do WhatsApp", () => {
  const inbox = fs.readFileSync(path.join(aqui, "..", "..", "..", "web", "src", "ui", "InboxView2.tsx"), "utf8");
  const sessao = fs.readFileSync(
    path.join(aqui, "..", "..", "..", "..", "services", "whatsapp-gateway", "src", "session.ts"),
    "utf8",
  );

  it("o gateway escuta o evento de presenca", () => {
    expect(sessao).toContain('sock.ev.on("presence.update"');
  });

  it("assina a presenca de quem escreve", () => {
    // sem presenceSubscribe o WhatsApp nao manda evento nenhum
    expect(sessao).toContain("presenceSubscribe(de)");
  });

  it("a tela usa presence_at, nao a ultima mensagem", () => {
    const fn = inbox.slice(inbox.indexOf("function Presence("));
    const corpo = fn.slice(0, fn.indexOf("function relativeSeen"));
    expect(corpo).toContain("conversation.presence_at");
    expect(corpo).not.toContain("last_customer_message_at");
  });

  it("sem dado, diz que nao sabe em vez de chutar", () => {
    const fn = inbox.slice(inbox.indexOf("function Presence("));
    expect(fn.slice(0, 900)).toContain("Sem informação de presença");
  });

  it("falhar ao entregar presenca nao derruba a sessao", () => {
    const fn = sessao.slice(sessao.indexOf("async function entregarPresenca"));
    expect(fn.slice(0, 500)).toContain(".catch(()");
  });
});

/**
 * O número de destino sai da conversa, nunca do corpo do pedido.
 *
 * Antes vinha de `payload.phone`: quem tivesse acesso ao CRM podia mandar
 * mensagem pelo número da loja para qualquer telefone, bastando passar
 * outro número — a conversa servia só para registrar. Um token vazado, um
 * conector com escopo de escrita, ou um erro de digitação, e a loja estaria
 * falando com quem não devia.
 */
describe("o numero da loja so fala com quem ja esta na conversa", () => {
  const conversas = fs.readFileSync(path.join(aqui, "..", "routes", "conversations.ts"), "utf8");
  const conector = fs.readFileSync(path.join(aqui, "..", "routes", "conector.ts"), "utf8");

  it("o destino vem do channel_customer_id da conversa", () => {
    expect(conversas).toContain("const destino = String(conversa?.channel_customer_id");
  });

  it("numero diferente do da conversa e recusado", () => {
    // ou é engano, ou é desvio: os dois merecem parar aqui
    expect(conversas).toContain("O número informado não é o desta conversa");
  });

  it("o envio usa o destino da conversa, nao o do corpo", () => {
    /* Sem o parentese de fechar: o envio ganhou o identificador da mensagem
     * como quarto argumento, e travar a chamada inteira faria este teste
     * quebrar a cada argumento novo sem que a garantia tivesse mudado. O que
     * ele guarda e o `destino` no lugar do telefone do corpo. */
    expect(conversas).toContain("enviarPeloGateway(env, destino, message");
    expect(conversas).not.toContain("enviarPeloGateway(env, payload.phone");
    expect(conversas).not.toContain("enviarPeloGateway(env, pedido");
    expect(conversas).not.toContain("enviarPeloGateway(env, String(payload.phone)");
  });

  it("a fila tambem grava o destino da conversa", () => {
    expect(conversas).not.toContain("String(payload.phone).replace(/\\D/g, \"\")");
  });

  it("conversa sem numero recusa o envio", () => {
    expect(conversas).toContain("Esta conversa não tem número de destino");
  });

  it("o conector ja tirava o destino da conversa", () => {
    // é por onde a IA manda; aqui nunca houve número vindo do corpo
    const fn = conector.slice(conector.indexOf("export async function handleEnviarPeloConector"));
    expect(fn.slice(0, 900)).toContain("channel_customer_id");
    expect(fn.slice(0, 900)).toContain("FROM conversations WHERE id = ?");
    // o corpo so traz o texto: nao ha como escolher o destino
    expect(fn.slice(0, 900)).toContain("as { texto?: string }");
    expect(fn.slice(0, 900)).not.toContain("corpo.phone");
  });
});
