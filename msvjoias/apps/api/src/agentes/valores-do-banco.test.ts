import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEPENDE_DE, SITUACOES, TIPOS_EVOLUCAO, TIPOS_SOBRE_ELE } from "./guardar";
import { SENTIMENTOS_VALIDOS } from "./guardar";

/**
 * O que o código escreve tem de caber no que o banco aceita.
 *
 * Este teste nasceu de um dia inteiro errando a mesma coisa. O exemplo que
 * me fez escrevê-lo: `agent_resumos.tipo` aceitava só 'dia' e 'semana', e o
 * código escrevia 'mes' e 'ano' também. O INSERT falhava CALADO — está
 * dentro de um catch que existe para não derrubar a resposta dela.
 *
 * Ninguém perceberia agora. Perceberia daqui a um mês, ele perguntando o
 * que aconteceu em janeiro e ela não tendo nada — quando já não daria para
 * reconstruir, porque o resumo do mês se faz das semanas, e as semanas
 * envelhecem.
 *
 * O padrão do erro é sempre o mesmo: eu escrevo contra o que SUPONHO que o
 * banco aceita, e escrevo um teste que confirma a minha suposição. Aqui a
 * fonte é a migração, não a minha cabeça.
 */

const MIGRACOES = join(__dirname, "..", "..", "..", "..", "packages", "db", "d1", "migrations");

/** Todo CHECK (coluna IN (...)) das migrações, com a tabela de cada um. */
function valoresQueOBancoAceita(): Map<string, string[]> {
  const mapa = new Map<string, string[]>();

  for (const nome of readdirSync(MIGRACOES).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(MIGRACOES, nome), "utf8");

    /* Percorre tabela a tabela, para o CHECK saber de quem ele é. */
    for (const bloco of sql.split(/CREATE TABLE(?: IF NOT EXISTS)?\s+/i).slice(1)) {
      const tabela = bloco.match(/^[`"']?([a-z_]+)/i)?.[1];
      if (!tabela) continue;

      const corpo = bloco.slice(0, bloco.indexOf(");") + 1);
      for (const m of corpo.matchAll(/CHECK\s*\(\s*([a-z_]+)\s+IN\s*\(([^)]*)\)\s*\)/gi)) {
        const coluna = m[1]!;
        const valores = [...m[2]!.matchAll(/'([^']*)'/g)].map((v) => v[1]!);
        if (valores.length) mapa.set(`${tabela}.${coluna}`, valores);
      }
    }
  }
  return mapa;
}

const ACEITOS = valoresQueOBancoAceita();

/** O que o código escreve, e em que coluna. A ligação é explícita de propósito. */
const ESCREVE: { onde: string; lista: readonly string[] }[] = [
  { onde: "agent_evolucao.tipo", lista: TIPOS_EVOLUCAO },
  { onde: "agent_assuntos.situacao", lista: SITUACOES },
  { onde: "agent_pendencias.depende_de", lista: DEPENDE_DE },
  { onde: "agent_sobre_ele.tipo", lista: TIPOS_SOBRE_ELE },
  { onde: "agent_resumos.tipo", lista: ["dia", "semana", "mes", "ano"] },
  { onde: "agent_sentimentos.sentimento", lista: SENTIMENTOS_VALIDOS },
];

describe("o que o código escreve cabe no que o banco aceita", () => {
  it("as migrações realmente declaram os limites que eu li", () => {
    /* Se este quebrar, o leitor de CHECK parou de funcionar e os outros
     * testes deste arquivo passariam à toa. */
    expect(ACEITOS.size).toBeGreaterThan(5);
  });

  it.each(ESCREVE)("$onde", ({ onde, lista }) => {
    const aceitos = ACEITOS.get(onde);

    /* Coluna sem CHECK aceita qualquer coisa: nada a conferir. Mas se eu
     * escrevi o nome errado aqui, isto esconderia o problema — por isso a
     * mensagem diz o que existe. */
    if (!aceitos) {
      expect(
        [...ACEITOS.keys()],
        `${onde} não tem CHECK em migração nenhuma. Se o nome está errado, corrija-o aqui.`,
      ).not.toContain(onde);
      return;
    }

    const foraDaLista = lista.filter((v) => !aceitos.includes(v));
    expect(
      foraDaLista,
      `O código escreve ${foraDaLista.join(", ")} em ${onde}, e o banco só aceita ` +
      `${aceitos.join(", ")}. O INSERT vai falhar — e falhar CALADO, porque está ` +
      "dentro de um catch.",
    ).toEqual([]);
  });
});
