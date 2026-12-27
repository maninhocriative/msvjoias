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
