import { describe, expect, it, vi } from "vitest";
import { handleWebhookGitHub } from "./webhook-github";
import type { Env } from "../types";

const SEGREDO = "segredo-de-teste";

/** Assina como o GitHub assina, para o teste não depender de valor colado. */
async function assinar(corpo: string): Promise<string> {
  const chave = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(SEGREDO),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const b = await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(corpo));
  return `sha256=${[...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

/** Um CRM com (ou sem) o segredo guardado no card. */
function env(comSegredo = true) {
  return {
    SECRETS_MASTER_KEY: "chave",
    DB: { prepare: () => ({ first: async () => (comSegredo ? { value_encrypted: "x" } : null) }) },
  } as unknown as Env;
}

vi.mock("../services/secret-crypto", () => ({ decifrar: async () => SEGREDO }));

function pedido(corpo: string, assinatura: string, evento = "push") {
  return new Request("https://exemplo/webhooks/github", {
    method: "POST",
    headers: { "x-hub-signature-256": assinatura, "x-github-event": evento },
    body: corpo,
  });
}

const push = (arquivos: string[], ref = "refs/heads/main") =>
  JSON.stringify({ ref, after: "abc123def456", commits: [{ modified: arquivos }] });

describe("aviso de push do GitHub", () => {
  it("publica quando um arquivo do gateway muda", async () => {
    const corpo = push(["msvjoias/services/whatsapp-gateway/src/session.ts"]);
    const publicar = vi.fn(async () => {});
    const r = await handleWebhookGitHub(env(), pedido(corpo, await assinar(corpo)), publicar);

    expect(r.status).toBe(200);
    expect(publicar).toHaveBeenCalledWith("abc123def456");
  });

  it("não publica quando o push é só do site ou da API", async () => {
    /* É um monorepo: a maioria dos envios não toca o gateway, e publicar
     * mesmo assim derrubaria o WhatsApp à toa. */
    const corpo = push(["msvjoias/apps/web/src/ui/InboxView2.tsx"]);
    const publicar = vi.fn(async () => {});
    await handleWebhookGitHub(env(), pedido(corpo, await assinar(corpo)), publicar);

    expect(publicar).not.toHaveBeenCalled();
  });

  it("ignora push em outro ramo", async () => {
    const corpo = push(["msvjoias/services/whatsapp-gateway/src/x.ts"], "refs/heads/rascunho");
    const publicar = vi.fn(async () => {});
    await handleWebhookGitHub(env(), pedido(corpo, await assinar(corpo)), publicar);

    expect(publicar).not.toHaveBeenCalled();
  });

  it("recusa assinatura errada", async () => {
    const corpo = push(["msvjoias/services/whatsapp-gateway/src/x.ts"]);
    const publicar = vi.fn(async () => {});
    const r = await handleWebhookGitHub(env(), pedido(corpo, "sha256=00"), publicar);

    expect(r.status).toBe(401);
    expect(publicar).not.toHaveBeenCalled();
  });

  it("recusa corpo adulterado, mesmo com assinatura que já foi válida", async () => {
    const original = push(["msvjoias/services/whatsapp-gateway/src/x.ts"]);
    const assinatura = await assinar(original);
    const trocado = push(["msvjoias/services/whatsapp-gateway/src/outro.ts"]);
    const publicar = vi.fn(async () => {});
    const r = await handleWebhookGitHub(env(), pedido(trocado, assinatura), publicar);

    expect(r.status).toBe(401);
    expect(publicar).not.toHaveBeenCalled();
  });

  it("sem segredo cadastrado, a porta fica fechada", async () => {
    /* Falta de configuração não pode virar porta aberta: qualquer um
     * mandaria o gateway reiniciar, e cada reinício derruba o WhatsApp. */
    const corpo = push(["msvjoias/services/whatsapp-gateway/src/x.ts"]);
    const publicar = vi.fn(async () => {});
    const r = await handleWebhookGitHub(env(false), pedido(corpo, await assinar(corpo)), publicar);

    expect(r.status).toBe(503);
    expect(publicar).not.toHaveBeenCalled();
  });

  it("responde ao ping que o GitHub manda ao criar o webhook", async () => {
    const corpo = JSON.stringify({ zen: "oi" });
    const r = await handleWebhookGitHub(env(), pedido(corpo, await assinar(corpo), "ping"), vi.fn(async () => {}));

    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ pong: true });
  });

  it("arquivo apagado do gateway também conta", async () => {
    const corpo = JSON.stringify({
      ref: "refs/heads/main", after: "abc123",
      commits: [{ removed: ["msvjoias/services/whatsapp-gateway/src/velho.ts"] }],
    });
    const publicar = vi.fn(async () => {});
    await handleWebhookGitHub(env(), pedido(corpo, await assinar(corpo)), publicar);

    expect(publicar).toHaveBeenCalled();
  });
});
