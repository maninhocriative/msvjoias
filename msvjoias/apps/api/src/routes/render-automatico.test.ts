import { afterEach, describe, expect, it, vi } from "vitest";
import { publicarSeOGatewayMudou } from "./render-automatico";
import type { Env } from "../types";

const env = { DB: { prepare: () => ({ first: async () => null }) } } as unknown as Env;
const acesso = { apiKey: "k", serviceId: "srv-1", deployHook: null };

/** Responde o que o GitHub responderia, com o commit pedido. */
function githubDevolve(sha: string | null, status = 200, resta = "50") {
  vi.stubGlobal("fetch", vi.fn(async () =>
    new Response(sha === null ? "[]" : JSON.stringify([{ sha }]), {
      status,
      headers: { "x-ratelimit-remaining": resta },
    })));
}

/** Um Render de mentira: devolve a lista de deploys e anota o que foi pedido. */
function renderCom(deploys: any[]) {
  const pedidos: Array<{ caminho: string; corpo: any }> = [];
  const chamar = vi.fn(async (_c: any, caminho: string, init?: RequestInit) => {
    pedidos.push({ caminho, corpo: init?.body ? JSON.parse(String(init.body)) : null });
    if (caminho.includes("/deploys?")) {
      return { ok: true, status: 200, corpo: deploys.map((d) => ({ deploy: d })) };
    }
    return { ok: true, status: 201, corpo: { id: "dep-novo", status: "created" } };
  });
  return { chamar, pedidos };
}

const antigo = { id: "dep-1", status: "live", commit: { id: "aaa111" }, finishedAt: "2020-01-01T00:00:00Z" };

afterEach(() => vi.unstubAllGlobals());

describe("publicar o gateway sozinho", () => {
  it("publica quando o commit do gateway é outro", async () => {
    githubDevolve("bbb222");
    const { chamar, pedidos } = renderCom([antigo]);
    const r = await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    expect(r).toMatchObject({ publicou: true, commit: "bbb222" });
    /* Publica ESSE commit, não "o mais recente": entre ler e publicar alguém
     * pode enviar outra coisa, e aí sobe o que ninguém conferiu. */
    expect(pedidos.at(-1)?.corpo).toMatchObject({ commitId: "bbb222" });
  });

  it("não publica quando o que está no ar já é o do repositório", async () => {
    githubDevolve("aaa111");
    const { chamar, pedidos } = renderCom([antigo]);
    const r = await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    expect(r.publicou).toBe(false);
    expect(pedidos.some((p) => p.corpo?.commitId)).toBe(false);
  });

  it("não publica por cima de uma publicação em andamento", async () => {
    githubDevolve("bbb222");
    const { chamar, pedidos } = renderCom([
      { id: "dep-2", status: "build_in_progress", commit: { id: "bbb222" } },
      antigo,
    ]);
    const r = await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    expect(r).toMatchObject({ publicou: false });
    expect(pedidos.some((p) => p.corpo?.commitId)).toBe(false);
  });

  it("espera entre publicações, para não entrar em rajada", async () => {
    githubDevolve("bbb222");
    const agoraMesmo = { ...antigo, finishedAt: new Date().toISOString() };
    const { chamar, pedidos } = renderCom([agoraMesmo]);
    const r = await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    expect(r).toMatchObject({ publicou: false });
    expect(pedidos.some((p) => p.corpo?.commitId)).toBe(false);
  });

  it("GitHub fora do ar não faz publicar nada", async () => {
    githubDevolve(null, 503);
    const { chamar, pedidos } = renderCom([antigo]);
    const r = await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    expect(r).toMatchObject({ publicou: false });
    expect(pedidos.some((p) => p.corpo?.commitId)).toBe(false);
  });

  it("sem card do Render, não faz nada", async () => {
    githubDevolve("bbb222");
    const { chamar } = renderCom([antigo]);
    const r = await publicarSeOGatewayMudou(env, { credenciais: async () => null, chamar });

    expect(r).toMatchObject({ publicou: false });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("só olha o caminho do gateway, nunca o repositório inteiro", async () => {
    const chamadas: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: any) => {
      chamadas.push(String(u));
      return new Response(JSON.stringify([{ sha: "bbb222" }]), { status: 200 });
    }));
    const { chamar } = renderCom([antigo]);
    await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    /* Sem este filtro, os commits que só mexem no site ou na API passariam a
     * reiniciar o gateway — e derrubar o WhatsApp junto. */
    expect(chamalhes(chamadas)).toContain("services%2Fwhatsapp-gateway");
  });

  it("não manda dado de ninguém no cabeçalho ao GitHub", async () => {
    const cabecalhos: any[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: any, init: any) => {
      cabecalhos.push(init?.headers ?? {});
      return new Response(JSON.stringify([{ sha: "aaa111" }]), { status: 200 });
    }));
    const { chamar } = renderCom([antigo]);
    await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    const ua = String(cabecalhos[0]?.["user-agent"] ?? "");
    expect(ua).toBe("msvjoias-crm");
    expect(ua).not.toMatch(/@|gmail|thiago/i);
  });
});

/** Junta as URLs chamadas, para procurar o filtro de caminho em qualquer uma. */
function chamalhes(urls: string[]): string {
  return urls.join(" ");
}

describe("quando o GitHub recusa", () => {
  it("diz que o limite por IP estourou, e como resolver", async () => {
    /* "não consegui ler o GitHub" não dizia nada: ficava impossível saber se
     * era rede, repositório errado ou limite — e o limite tem conserto. */
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } })));
    const { chamar, pedidos } = renderCom([antigo]);
    const r = await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    expect(r).toMatchObject({ publicou: false });
    expect((r as any).motivo).toContain("cadastre um token");
    expect(pedidos.some((p) => p.corpo?.commitId)).toBe(false);
  });

  it("outro erro do GitHub aparece com o número", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { chamar } = renderCom([antigo]);
    const r = await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    expect((r as any).motivo).toContain("500");
  });

  it("caminho sem commit nenhum não vira publicação", async () => {
    githubDevolve(null);
    const { chamar, pedidos } = renderCom([antigo]);
    const r = await publicarSeOGatewayMudou(env, { credenciais: async () => acesso, chamar });

    expect(r.publicou).toBe(false);
    expect(pedidos.some((p) => p.corpo?.commitId)).toBe(false);
  });
});
