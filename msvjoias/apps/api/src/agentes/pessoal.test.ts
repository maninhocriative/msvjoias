import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * O agente pessoal não pode acabar falando com cliente.
 *
 * A separação por instrução — "não atenda cliente" escrito no texto — é uma
 * recomendação que o modelo segue quase sempre. Quase sempre não serve
 * quando o custo de errar é uma cliente da loja recebendo o tom escrito
 * para outra pessoa. Por isso a trava é na consulta, e estes testes existem
 * para que ninguém a remova sem perceber.
 */
describe("agente pessoal fora da fila", () => {
  const motor = readFileSync(new URL("./motor.ts", import.meta.url), "utf8");
  const conector = readFileSync(new URL("../routes/agente-conector.ts", import.meta.url), "utf8");

  it("o motor de resposta só escolhe quem atende cliente", () => {
    const consulta = motor.slice(motor.indexOf("FROM agents"), motor.indexOf("FROM agents") + 160);
    expect(consulta).toContain("atende_cliente = 1");
  });

  it("o conector, sem nome, também só pega quem atende", () => {
    const trecho = conector.slice(conector.indexOf("ORDER BY created_at LIMIT 1") - 300,
      conector.indexOf("ORDER BY created_at LIMIT 1"));
    expect(trecho).toContain("atende_cliente = 1");
  });

  it("chamado pelo nome, o pessoal vem — mas com aviso de uso", () => {
    /* Quem chamou pode estar no meio de um atendimento e não perceber que
     * trocou de registro. */
    expect(conector).toContain("avisoDeUso");
    expect(conector).toMatch(/NÃO atende cliente/);
  });

  it("a resposta diz se aquele agente atende cliente", () => {
    expect(conector).toContain("atendeCliente:");
  });

  it("o aviso de 'sem regra' não atrapalha o agente pessoal", () => {
    /* Ele não vende nada; cobrar regra de desconto dele seria ruído que
     * ensina a ignorar avisos. */
    const bloco = conector.slice(conector.indexOf("Nenhuma REGRA cadastrada") - 400,
      conector.indexOf("Nenhuma REGRA cadastrada"));
    expect(bloco).toContain("agente.atende_cliente");
  });
});
