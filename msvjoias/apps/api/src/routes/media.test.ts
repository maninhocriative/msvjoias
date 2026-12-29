import { describe, expect, it } from "vitest";
import { handleMediaGet } from "./media";
import type { Env } from "../types";

/** Um bucket de mentira que devolve o arquivo pedido. */
function bucketCom(tipo: string, nome?: string) {
  return {
    MEDIA_BUCKET: {
      async get() {
        return {
          body: new Blob(["<script>alert(1)</script>"]).stream(),
          httpEtag: '"abc"',
          customMetadata: nome ? { originalName: nome } : {},
          writeHttpMetadata(headers: Headers) {
            headers.set("content-type", tipo);
          },
        };
      },
    },
  } as unknown as Env;
}

describe("entrega de arquivo recebido", () => {
  it("nunca deixa o navegador adivinhar o tipo", async () => {
    const r = await handleMediaGet(bucketCom("image/jpeg"), "inbound/x.jpg", true);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("o que o navegador executaria sai como download, não como página", async () => {
    const r = await handleMediaGet(bucketCom("text/html"), "inbound/golpe.html", true);
    expect(r.headers.get("content-type")).toBe("application/octet-stream");
    expect(r.headers.get("content-disposition")).toContain("attachment");
  });

  it("SVG também: ele carrega script", async () => {
    const r = await handleMediaGet(bucketCom("image/svg+xml"), "inbound/logo.svg", true);
    expect(r.headers.get("content-disposition")).toContain("attachment");
  });

  it("nome de arquivo não quebra o cabeçalho", async () => {
    const r = await handleMediaGet(bucketCom("text/html", 'a"\r\nSet-Cookie: x=1'), "inbound/x.html", true);
    const d = r.headers.get("content-disposition") ?? "";
    expect(d).not.toContain("\r");
    expect(d).not.toContain(String.fromCharCode(10));
    expect(d.match(/"/g)?.length).toBe(2); // só as duas que abrem e fecham o nome
  });

  it("se escapar como documento, não carrega nada", async () => {
    const r = await handleMediaGet(bucketCom("text/html"), "inbound/x.html", true);
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("foto continua legível em canvas pela tela", async () => {
    const r = await handleMediaGet(bucketCom("image/jpeg"), "catalogo/p.jpg", true);
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("arquivo perigoso não ganha permissão de outra origem", async () => {
    const r = await handleMediaGet(bucketCom("text/html"), "inbound/x.html", true);
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("arquivo só abre para quem pode", () => {
  it("sem assinatura e sem sessão, responde 404", async () => {
    /* 404 e não 403: dizer "sem permissão" confirma que aquele arquivo
     * existe, e numa conversa de cliente a existência já é informação. */
    const r = await handleMediaGet(bucketCom("image/jpeg"), "inbound/x.jpg", false);
    expect(r.status).toBe(404);
  });

  it("não entrega nem um byte quando recusa", async () => {
    const r = await handleMediaGet(bucketCom("image/jpeg"), "inbound/x.jpg", false);
    expect(r.headers.get("content-type")).not.toMatch(/image/);
  });
});

describe("o que é público e o que não é", () => {
  it("foto de produto abre sem assinatura: é feita para circular", async () => {
    /* Ela vai no card que o cliente recebe no WhatsApp e guarda no celular.
     * Exigir assinatura aqui quebraria o card sem proteger nada. */
    const r = await handleMediaGet(bucketCom("image/jpeg"), "catalogo/p1/foto.jpg", false);
    expect(r.status).toBe(200);
  });

  it("foto de agente e de usuário também", async () => {
    expect((await handleMediaGet(bucketCom("image/jpeg"), "agentes/luna.png", false)).status).toBe(200);
    expect((await handleMediaGet(bucketCom("image/jpeg"), "usuarios/x.png", false)).status).toBe(200);
  });

  it("o que o cliente mandou na conversa NÃO abre", async () => {
    /* É o arquivo de quem confiou na loja: foto, documento, áudio. */
    expect((await handleMediaGet(bucketCom("image/jpeg"), "inbound/5592/foto.jpg", false)).status).toBe(404);
    expect((await handleMediaGet(bucketCom("image/jpeg"), "outbound/conv1/x.jpg", false)).status).toBe(404);
  });

  it("pasta desconhecida é tratada como privada", async () => {
    /* O padrão protege: pasta nova criada no futuro não nasce aberta por
     * esquecimento de alguém atualizar esta lista. */
    expect((await handleMediaGet(bucketCom("image/jpeg"), "exportacoes/base.csv", false)).status).toBe(404);
    expect((await handleMediaGet(bucketCom("image/jpeg"), "sem-pasta.jpg", false)).status).toBe(404);
  });

  it("nome de pasta parecido não engana", async () => {
    /* "catalogo-privado/" não é "catalogo/". */
    expect((await handleMediaGet(bucketCom("image/jpeg"), "catalogo-privado/x.jpg", false)).status).toBe(404);
  });
});
