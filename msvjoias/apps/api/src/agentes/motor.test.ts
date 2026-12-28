import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { EXPLICACAO } from "./motor";

/**
 * O agente responde cliente sozinho.
 *
 * Isso é diferente de tudo que o CRM fazia até aqui, e por isso a maior
 * parte do motor é sobre quando NÃO responder. Agente que fala na hora
 * errada custa mais caro do que agente calado.
 */
const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const motor = fs.readFileSync(path.join(aqui, "motor.ts"), "utf8");
const gateway = fs.readFileSync(path.join(aqui, "..", "routes", "whatsapp-gateway.ts"), "utf8");

describe("quando o agente NAO responde", () => {
  it("todo impedimento tem explicacao em portugues", () => {
    for (const [chave, texto] of Object.entries(EXPLICACAO)) {
      expect(texto.length).toBeGreaterThan(10);
      expect(texto).not.toBe(chave);
    }
  });

  it("atendente que assumiu tem a palavra", () => {
    expect(motor).toContain('conversa.human_takeover) return { ok: false, motivo: "atendente_assumiu" }');
  });

  it("nao responde se a ultima palavra ja e nossa", () => {
    /* Insistir com quem não respondeu é o comportamento que faz a pessoa
     * bloquear o número. */
    expect(motor).toContain('motivo: "ultima_e_nossa"');
    expect(motor).toContain("new Date(nossa) >= new Date(cliente)");
  });

  it("agente sem instrucoes nao atende", () => {
    // atender sem saber o que dizer é pior do que não atender
    expect(motor).toContain('agente.instrucoes?.trim()) return { ok: false, motivo: "sem_instrucoes" }');
  });

  it("respeita o teto de conversas ao mesmo tempo", () => {
    expect(motor).toContain('motivo: "limite_de_conversas"');
  });
});

describe("a resposta passa pelo ritmo que protege o numero", () => {
  it("entra na fila, nao sai direto", () => {
    /* Agente que responde no mesmo segundo, sempre, é o padrão que o
     * WhatsApp reconhece como robô. A fila põe "digitando" e intervalo. */
    const fn = motor.slice(motor.indexOf("export async function responderSePuder"));
    expect(fn).toContain("INSERT INTO outbox_messages");
    expect(fn).not.toContain("/enviar");
  });

  it("a resposta tem teto de tamanho", () => {
    // sem teto o modelo escreve parágrafos que ninguém lê no celular
    expect(motor).toContain("const MAX_TOKENS = 400");
  });
});

describe("o agente nao pode derrubar o recebimento", () => {
  it("responde depois de gravar e avisar, nunca antes", () => {
    const entrada = gateway.slice(gateway.indexOf("export async function handleEntrada"));
    const posicaoAviso = entrada.indexOf("aviso de tempo real falhou");
    const posicaoAgente = entrada.indexOf("responderSePuder");
    expect(posicaoAgente).toBeGreaterThan(posicaoAviso);
  });

  it("uma resposta por conversa, nao por mensagem", () => {
    // quem manda três mensagens seguidas recebe uma resposta, não três
    expect(gateway).toContain("new Set(");
    expect(gateway).toContain("conversasComMensagemNova");
  });

  it("responderSePuder engole o proprio erro", () => {
    /* Erro aqui faria a entrega falhar, o gateway tentaria de novo, e a
     * mensagem do cliente entraria duas vezes. */
    const fn = motor.slice(motor.indexOf("export async function responderSePuder"));
    expect(fn).toContain("} catch (erro) {");
    expect(fn).toContain("respondeu: false");
  });

  it("so responde a mensagem do cliente, nao as nossas", () => {
    expect(gateway).toContain("filter((a) => !a.mensagem.deMim)");
  });
});

describe("o que o agente pode dizer", () => {
  it("as regras fixas vao junto das instrucoes do agente", () => {
    expect(motor).toContain("Nunca invente preço, prazo ou peça");
    expect(motor).toContain("Não prometa desconto nem parcelamento");
  });

  it("o catalogo entra buscado pela fala, nao inteiro", () => {
    // 64 produtos em toda mensagem é desperdício, e o modelo cita o que
    // está na frente dele em vez do que foi pedido
    expect(motor).toContain("cardsPorBusca(env, ultimaDoCliente.texto");
  });

  it("sem peca encontrada, manda nao inventar", () => {
    expect(motor).toContain("Não invente nenhuma");
  });
});
