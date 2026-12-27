import { describe, expect, it } from "vitest";
import { encaixar, pesoLegivel, arquivoEhImagem } from "./processarImagem";

describe("encaixar", () => {
  it("centraliza foto quadrada ocupando tudo", () => {
    expect(encaixar(2000, 2000, 1080)).toEqual({ x: 0, y: 0, largura: 1080, altura: 1080 });
  });

  it("deixa margem em cima e embaixo numa foto deitada", () => {
    const r = encaixar(2000, 1000, 1080);
    expect(r).toEqual({ x: 0, y: 270, largura: 1080, altura: 540 });
    // a margem de cima e de baixo precisa ser igual, senao a joia fica torta
    expect(r.y).toBe((1080 - r.altura) / 2);
  });

  it("deixa margem nas laterais numa foto em pe", () => {
    const r = encaixar(1000, 2000, 1080);
    expect(r).toEqual({ x: 270, y: 0, largura: 540, altura: 1080 });
  });

  it("nao amplia imagem menor que o quadro: esticar so borra", () => {
    const r = encaixar(300, 200, 1080);
    expect(r.largura).toBe(300);
    expect(r.altura).toBe(200);
    expect(r.x).toBe(390);
    expect(r.y).toBe(440);
  });

  it("mantem a proporcao original", () => {
    const r = encaixar(1600, 1200, 1080);
    expect(r.largura / r.altura).toBeCloseTo(1600 / 1200, 2);
  });
});

describe("arquivoEhImagem", () => {
  const falso = (nome: string, tipo: string) => ({ name: nome, type: tipo }) as File;
  it("aceita os formatos usuais", () => {
    expect(arquivoEhImagem(falso("a.jpg", "image/jpeg"))).toBe(true);
    expect(arquivoEhImagem(falso("a.png", "image/png"))).toBe(true);
    expect(arquivoEhImagem(falso("a.webp", "image/webp"))).toBe(true);
  });
  it("aceita pela extensao quando o tipo vem vazio", () => {
    expect(arquivoEhImagem(falso("foto.JPEG", ""))).toBe(true);
  });
  it("recusa o que nao e imagem", () => {
    expect(arquivoEhImagem(falso("tabela.pdf", "application/pdf"))).toBe(false);
    expect(arquivoEhImagem(falso("video.mp4", "video/mp4"))).toBe(false);
  });
});

describe("pesoLegivel", () => {
  it("escolhe a unidade", () => {
    expect(pesoLegivel(512)).toBe("512 B");
    expect(pesoLegivel(186_368)).toBe("182 KB");
    expect(pesoLegivel(5_242_880)).toBe("5.0 MB");
  });
});
