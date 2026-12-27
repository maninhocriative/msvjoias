import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Travas de proteção do número, conferidas no PRÓPRIO CÓDIGO.
 *
 * Estes testes não exercitam comportamento: eles vigiam uma decisão. A fila é
 * por onde passa tudo que o sistema manda sozinho — bot, campanha, catálogo —
 * e é lá que o "digitando" e o intervalo entre envios protegem o número.
 *
 * Alguém pode, meses à frente, "otimizar" isso sem saber o que está tirando.
 * O teste falha e explica.
 */

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const ler = (nome: string) => fs.readFileSync(path.join(aqui, nome), "utf8");

describe("protecao do numero", () => {
  it("a fila NUNCA envia em modo imediato", () => {
    const fila = ler("fila.ts");
    // o modo imediato pula o "digitando": na fila isso seria rajada
    expect(fila).not.toMatch(/enviar(Texto|Midia)\([^)]*,\s*true\s*\)/);
    expect(fila).toContain("COM_RITMO_HUMANO = false");
  });

  it("a fila consulta o ritmo antes de cada envio", () => {
    const fila = ler("fila.ts");
    expect(fila).toContain("podeEnviar()");
    expect(fila).toContain("registrarEnvio()");
    expect(fila).toContain("registrarFalha()");
  });

  it("so o /enviar manual usa o modo imediato", () => {
    const index = ler("index.ts");
    const chamadas = index.match(/enviarTexto\([^)]*\)/g) ?? [];
    expect(chamadas.length).toBe(1);
    expect(chamadas[0]).toContain("true");
  });

  it("o tempo de digitando continua existindo para o automatico", () => {
    const sender = ler("sender.ts");
    expect(sender).toContain("if (!imediato) await espera(tempoDigitando(texto))");
    // o padrao e COM espera: esquecer o parametro protege, nao expoe
    expect(sender).toMatch(/imediato = false/);
  });

  it("o spintax recusa numero, para nao sortear preco", () => {
    const spintax = ler("spintax.ts");
    expect(spintax).toContain("conferirSpintax");
    expect(spintax).toMatch(/\/\\d\/\.test/);
  });
});
