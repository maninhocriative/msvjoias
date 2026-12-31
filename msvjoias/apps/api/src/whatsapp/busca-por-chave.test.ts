import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const raiz = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  "..",
);

/** Todo arquivo .ts do código, menos testes. */
function fontes(dir: string, achados: string[] = []): string[] {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const caminho = path.join(dir, item.name);
    if (item.isDirectory()) fontes(caminho, achados);
    else if (item.name.endsWith(".ts") && !item.name.endsWith(".test.ts")) achados.push(caminho);
  }
  return achados;
}

/**
 * Procurar pessoa pelo TEXTO do telefone é o defeito que criou duas conversas
 * para o dono e 25 contatos repetidos entre 2.007. No Brasil o nono dígito
 * aparece e some conforme a origem: o WhatsApp manda de um jeito, a planilha
 * de outro. A chave existe exatamente para isso.
 *
 * Estes casos varrem o código inteiro. Arquivo novo escrito daqui a seis
 * meses também cai aqui.
 */
describe("ninguém procura pessoa pelo texto do telefone", () => {
  const todos = fontes(raiz).map((f) => ({
    nome: path.relative(raiz, f),
    texto: fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, ""),
  }));

  it("nenhuma busca de conversa compara channel_customer_id", () => {
    const culpados = todos
      .filter((f) => /SELECT[^;]*FROM conversations[^;]*WHERE[^;]*channel_customer_id\s*=\s*\?/i.test(f.texto))
      .map((f) => f.nome);
    expect(culpados).toEqual([]);
  });

  it("nenhuma busca de cliente compara phone", () => {
    const culpados = todos
      .filter((f) => /SELECT[^;]*FROM customers[^;]*WHERE[^;]*\bphone\s*=\s*\?/i.test(f.texto))
      .map((f) => f.nome);
    expect(culpados).toEqual([]);
  });

  it("a entrada de mensagem acha a conversa pela chave", () => {
    const entrada = todos.find((f) => f.nome.replace(/\\/g, "/") === "routes/whatsapp-gateway.ts");
    expect(entrada).toBeDefined();
    expect(entrada!.texto).toContain("phone_key = ?");
    expect(entrada!.texto).toContain("chaveTelefone(telefone)");
  });
});
