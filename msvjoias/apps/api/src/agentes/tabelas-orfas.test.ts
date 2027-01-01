import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A trava contra o erro que eu já cometi DUAS VEZES neste sistema.
 *
 * Primeira vez: criei as tabelas da memória, ninguém escrevia nelas e
 * nenhuma tela mostrava. O Thiago reclamou — *"cadê a memória?"*.
 *
 * Segunda vez: `agent_pendencias` era LIDA em três lugares — a ficha, o
 * resumo do dia e a tela — e NINGUÉM escrevia nela. Ela via "nada pendente"
 * para sempre. E isso não dava para descobrir pelo comportamento: parecia
 * apenas um dia calmo. Tabela vazia não grita; ela mente em silêncio.
 *
 * Este teste lê o código e quebra quando alguma tabela da agente é
 * consultada mas não recebe nada. Não é elegante; é o tipo de conferência
 * que uma pessoa esquece de fazer e uma máquina não.
 */

const RAIZ = join(__dirname, "..");

function arquivosTs(dir: string, achados: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) {
      arquivosTs(caminho, achados);
    } else if (nome.endsWith(".ts") && !nome.endsWith(".test.ts")) {
      achados.push(caminho);
    }
  }
  return achados;
}

/** Tira comentários, para um exemplo escrito num comentário não contar. */
function semComentarios(fonte: string): string {
  return fonte
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(?<!:)\/\/.*$/gm, " ");
}

const TODO_O_CODIGO = arquivosTs(RAIZ)
  .map((f) => semComentarios(readFileSync(f, "utf8")))
  .join("\n");

/** As tabelas da agente: é delas que a memória é feita. */
const TABELAS = [
  "agent_diario",
  "agent_sobre_ele",
  "agent_sentimentos",
  "agent_elogios",
  "agent_memories",
  "agent_resumos",
  "agent_assuntos",
  "agent_pendencias",
  "agent_evolucao",
  "agent_acoes",
  "perfil_negocio",
  "perfil_resposta",
];

const leem = (t: string) => new RegExp(`FROM\\s+${t}\\b`, "i").test(TODO_O_CODIGO);
const escrevem = (t: string) =>
  new RegExp(`INSERT\\s+(?:OR\\s+\\w+\\s+)?INTO\\s+${t}\\b`, "i").test(TODO_O_CODIGO) ||
  new RegExp(`UPDATE\\s+${t}\\b`, "i").test(TODO_O_CODIGO);

describe("nenhuma tabela da memória fica órfã", () => {
  it.each(TABELAS)("%s é lida por alguém", (tabela) => {
    expect(leem(tabela), `${tabela} não é lida em lugar nenhum: ou liga, ou apaga`).toBe(true);
  });

  /* O caso que me pegou: lida em três lugares, escrita em nenhum. */
  it.each(TABELAS)("%s recebe de alguém", (tabela) => {
    expect(
      escrevem(tabela),
      `${tabela} é consultada e nunca recebe nada — ela vai ver vazio para sempre`,
    ).toBe(true);
  });
});
