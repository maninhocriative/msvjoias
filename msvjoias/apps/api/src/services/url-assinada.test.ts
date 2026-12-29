import { describe, expect, it, vi } from "vitest";
import { conferirAssinatura, urlDeMidia } from "./url-assinada";

const SEGREDO = "chave-de-teste";
const BASE = "https://api.exemplo";

/** Lê e, s de uma URL assinada. */
function partes(url: string) {
  const u = new URL(url);
  return { e: u.searchParams.get("e"), s: u.searchParams.get("s"), caminho: u.pathname };
}

describe("endereço de arquivo que expira", () => {
  it("o endereço aceito é o que nós assinamos", async () => {
    const url = await urlDeMidia(SEGREDO, BASE, "inbound/5592/abc.jpg");
    const { e, s } = partes(url);
    expect(await conferirAssinatura(SEGREDO, "inbound/5592/abc.jpg", e, s)).toEqual({ ok: true });
  });

  it("assinatura de um arquivo não vale para outro", async () => {
    /* Sem a chave dentro da assinatura, quem tivesse uma URL válida abriria
     * qualquer arquivo do bucket trocando o caminho. */
    const url = await urlDeMidia(SEGREDO, BASE, "inbound/5592/minha.jpg");
    const { e, s } = partes(url);
    const r = await conferirAssinatura(SEGREDO, "inbound/outro/dele.jpg", e, s);
    expect(r).toEqual({ ok: false, motivo: "invalido" });
  });

  it("depois do prazo, não abre mais", async () => {
    const url = await urlDeMidia(SEGREDO, BASE, "x.jpg", 60);
    const { e, s } = partes(url);

    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 61_000);
    const r = await conferirAssinatura(SEGREDO, "x.jpg", e, s);
    vi.useRealTimers();

    expect(r).toEqual({ ok: false, motivo: "vencido" });
  });

  it("vencido é diferente de inválido", async () => {
    /* A tela precisa distinguir: vencido pede outro endereço; inválido é
     * tentativa de acesso. Dizer "inválido" nos dois faz quem tem permissão
     * ver erro de permissão. */
    const r = await conferirAssinatura(SEGREDO, "x.jpg", "1", "deadbeef");
    expect(r).toEqual({ ok: false, motivo: "vencido" });
  });

  it("sem assinatura nenhuma, recusa", async () => {
    expect(await conferirAssinatura(SEGREDO, "x.jpg", null, null))
      .toEqual({ ok: false, motivo: "sem-assinatura" });
  });

  it("assinatura de outro segredo não passa", async () => {
    const url = await urlDeMidia("outro-segredo", BASE, "x.jpg");
    const { e, s } = partes(url);
    expect(await conferirAssinatura(SEGREDO, "x.jpg", e, s))
      .toEqual({ ok: false, motivo: "invalido" });
  });

  it("o caminho sai escapado, e a barra de pasta continua barra", async () => {
    const url = await urlDeMidia(SEGREDO, BASE, "inbound/55 92/a b.jpg");
    expect(partes(url).caminho).toBe("/media/inbound/55%2092/a%20b.jpg");
  });

  it("assinatura trocada por uma de tamanho diferente não quebra", async () => {
    expect(await conferirAssinatura(SEGREDO, "x.jpg", String(Date.now() / 1000 + 99), "ab"))
      .toEqual({ ok: false, motivo: "invalido" });
  });
});
