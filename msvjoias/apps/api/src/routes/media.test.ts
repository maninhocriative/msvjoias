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
    const r = await handleMediaGet(bucketCom("image/jpeg"), "inbound/x.jpg");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("o que o navegador executaria sai como download, não como página", async () => {
    const r = await handleMediaGet(bucketCom("text/html"), "inbound/golpe.html");
    expect(r.headers.get("content-type")).toBe("application/octet-stream");
    expect(r.headers.get("content-disposition")).toContain("attachment");
  });

  it("SVG também: ele carrega script", async () => {
    const r = await handleMediaGet(bucketCom("image/svg+xml"), "inbound/logo.svg");
    expect(r.headers.get("content-disposition")).toContain("attachment");
  });

  it("nome de arquivo não quebra o cabeçalho", async () => {
    const r = await handleMediaGet(
      bucketCom("text/html", 'a"\r\nSet-Cookie: x=1'),
      "inbound/x.html",
    );
    const d = r.headers.get("content-disposition") ?? "";
    expect(d).not.toContain("\r");
    expect(d).not.toContain(String.fromCharCode(10));
    expect(d.match(/"/g)?.length).toBe(2); // só as duas que abrem e fecham o nome
  });

  it("se escapar como documento, não carrega nada", async () => {
    const r = await handleMediaGet(bucketCom("text/html"), "inbound/x.html");
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("foto continua legível em canvas pela tela", async () => {
    const r = await handleMediaGet(bucketCom("image/jpeg"), "catalogo/p.jpg");
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("arquivo perigoso não ganha permissão de outra origem", async () => {
    const r = await handleMediaGet(bucketCom("text/html"), "inbound/x.html");
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });
});
