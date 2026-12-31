import { describe, expect, it } from "vitest";
import { desfechoDoEnvio, HTTP_INCERTO } from "./envio-incerto.js";

describe("sem resposta nao e o mesmo que falha", () => {
  it("SEM RESPOSTA nunca vai para a fila: era isso que duplicava", () => {
    // o caso de 29/12: o gateway enviou, a resposta se perdeu nos 20s,
    // a API achou que falhou e a fila mandou de novo
    expect(desfechoDoEnvio(null, "TimeoutError")).toBe("incerto");
    expect(desfechoDoEnvio(null, "fetch failed")).toBe("incerto");
    expect(desfechoDoEnvio(null)).toBe("incerto");
  });

  it("gateway quebrado no meio tambem e incerto: pode ter saido antes de quebrar", () => {
    expect(desfechoDoEnvio(500, "Erro interno")).toBe("incerto");
    expect(desfechoDoEnvio(502)).toBe("incerto");
    expect(desfechoDoEnvio(503)).toBe("incerto");
  });

  it("WhatsApp desconectado e certeza de que nao saiu: pode ir para a fila", () => {
    expect(desfechoDoEnvio(409, "WhatsApp desconectado. Leia o QR Code no API Hub.")).toBe("fila");
    expect(desfechoDoEnvio(503, "gateway não configurado")).toBe("incerto"); // 5xx manda mais
    expect(desfechoDoEnvio(409, "gateway não configurado")).toBe("fila");
  });

  it("409 sem motivo claro e incerto, nao fila", () => {
    expect(desfechoDoEnvio(409, "")).toBe("incerto");
    expect(desfechoDoEnvio(409, "recusado")).toBe("incerto");
  });

  it("conteudo ruim nao vai para a fila: la daria o mesmo erro", () => {
    expect(desfechoDoEnvio(400, "Informe telefone e texto.")).toBe("recusado");
    expect(desfechoDoEnvio(422, "Spintax recusado: preço sorteado")).toBe("recusado");
  });

  it("resposta 2xx que nao confirmou nada e incerto", () => {
    expect(desfechoDoEnvio(200, "")).toBe("incerto");
  });

  it("o codigo e 424, e nao 502 ou 504 (a Cloudflare troca o corpo desses)", () => {
    expect(HTTP_INCERTO).toBe(424);
  });
});

/* -----------------------------------------------------------------------
 * Os testes acima provam a DECISAO. Estes provam a LIGACAO: que a rota de
 * envio obedece a decisao de verdade.
 *
 * Vale um teste proprio porque ja aconteceu de eu publicar uma trava certa
 * que nao barrava nada, por nao estar ligada no caminho que importa.
 * --------------------------------------------------------------------- */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const rota = fs.readFileSync(path.join(aqui, "..", "routes", "conversations.ts"), "utf8");

describe("a rota de envio obedece o desfecho", () => {
  it("classifica a resposta do gateway em vez de tratar tudo como falha", () => {
    expect(rota).toContain("desfechoDoEnvio(direto.status, motivoDaFalha)");
  });

  it("incerto e recusado saem ANTES do insert na fila", () => {
    const corte = rota.indexOf('if (desfecho === "incerto" || desfecho === "recusado")');
    const fila = rota.indexOf("INSERT INTO outbox_messages");
    expect(corte).toBeGreaterThan(-1);
    expect(fila).toBeGreaterThan(-1);
    // se o corte vier depois do insert, a mensagem ja foi para a fila
    expect(corte).toBeLessThan(fila);
  });

  it("sem resposta do gateway o status vai como null, e nao como numero", () => {
    // status null e o que faz desfechoDoEnvio dizer "incerto"
    expect(rota).toContain("return { ok: false, id: null, status: null");
  });

  it("confere se a mensagem ja esta na conversa antes de mandar", () => {
    expect(rota).toContain("WHERE conversation_id = ? AND external_message_id = ?");
    const confere = rota.indexOf("external_message_id = ? AND direction = 'outbound'");
    const envia = rota.indexOf("await enviarPeloGateway(env, destino, message");
    expect(confere).toBeGreaterThan(-1);
    // perguntar DEPOIS de enviar nao serve para nada
    expect(confere).toBeLessThan(envia);
  });

  it("o identificador da tela chega ao gateway", () => {
    expect(rota).toContain("...(uid ? { uid } : {})");
  });
});
