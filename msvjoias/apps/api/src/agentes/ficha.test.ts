import { describe, expect, it } from "vitest";
import {
  AVISO_DA_FICHA, SO_DA_LOJA, comoLinha, conferirLinha, naoGuardar, recibo,
} from "./ficha";

const base = { texto: "prefere tungstênio", ficha_tipo: "preferencia", quem_disse: "cliente", customer_id: "c1" } as const;

/**
 * A trava central, e o caso real que a justifica: em joalheria a margem é a
 * venda inteira, e uma promessa que ninguém fez custa a peça.
 */
describe("só a loja vira combinado", () => {
  it("o caso que justifica tudo: cliente diz que ganhou desconto", () => {
    const v = conferirLinha({
      texto: "ganhou 20% de desconto na aliança",
      ficha_tipo: "combinado",
      quem_disse: "cliente",
      customer_id: "c1",
    });
    expect(v.aceita).toBe(false);
    if (!v.aceita) {
      /* A recusa tem de ENSINAR a saída, senão a IA insiste ou trava. */
      expect(v.motivo).toContain('grave como "pedido"');
    }
  });

  it("a mesma frase, dita pela loja, entra", () => {
    expect(conferirLinha({
      texto: "ganhou 20% de desconto na aliança",
      ficha_tipo: "combinado", quem_disse: "loja", customer_id: "c1",
    }).aceita).toBe(true);
  });

  it("como pedido dela, entra — porque é verdade que ela pediu", () => {
    expect(conferirLinha({
      texto: "quer 20% de desconto na aliança",
      ficha_tipo: "pedido", quem_disse: "cliente", customer_id: "c1",
    }).aceita).toBe(true);
  });

  it("conclusão da agente também não vira combinado", () => {
    expect(conferirLinha({ ...base, ficha_tipo: "combinado", quem_disse: "conclusao" }).aceita).toBe(false);
    expect(conferirLinha({ ...base, ficha_tipo: "decisao", quem_disse: "conclusao" }).aceita).toBe(false);
  });

  it("os dois tipos de compromisso estão travados, e só eles", () => {
    expect([...SO_DA_LOJA].sort()).toEqual(["combinado", "decisao"]);
  });
});

describe("o que nunca vira memória", () => {
  it("barra documento, cartão, telefone e e-mail", () => {
    expect(naoGuardar("o CPF dela é 123.456.789-00")).toBe(true);
    expect(naoGuardar("liga no 92 98407-8295")).toBe(true);
    expect(naoGuardar("manda para ana@exemplo.com")).toBe(true);
    expect(naoGuardar("a senha do portal é lua2026")).toBe(true);
  });

  it("DEIXA passar data e valor: é o que importa numa joalheria", () => {
    expect(naoGuardar("fechou a aliança em R$ 1.200,00")).toBe(false);
    expect(naoGuardar("retira dia 05/01")).toBe(false);
    expect(naoGuardar("entrega combinada para 2027-01-05")).toBe(false);
  });

  it("a conferência usa a mesma regra", () => {
    const v = conferirLinha({ ...base, texto: "o cartão dela é 4111 1111 1111 1111" });
    expect(v.aceita).toBe(false);
    if (!v.aceita) expect(v.motivo).toContain("data e valor podem ficar");
  });
});

describe("a linha bem formada", () => {
  it("aceita uma preferência comum", () => {
    expect(conferirLinha(base).aceita).toBe(true);
  });

  it("recusa linha curta, longa e tipo inventado", () => {
    expect(conferirLinha({ ...base, texto: "a" }).aceita).toBe(false);
    expect(conferirLinha({ ...base, texto: "x".repeat(301) }).aceita).toBe(false);
    expect(conferirLinha({ ...base, ficha_tipo: "inventado" as never }).aceita).toBe(false);
    expect(conferirLinha({ ...base, quem_disse: "sei la" as never }).aceita).toBe(false);
  });

  it("linha de cliente precisa dizer de quem é", () => {
    const v = conferirLinha({ ...base, customer_id: null });
    expect(v.aceita).toBe(false);
    if (!v.aceita) expect(v.motivo).toContain("customer_id");
  });
});

describe("o recibo e a leitura", () => {
  it("o recibo mostra tipo e quem disse, para ele conferir", () => {
    const t = recibo(
      [{ texto: "quer aliança de tungstênio", ficha_tipo: "pedido", quem_disse: "cliente", customer_id: "c1" }],
      () => "Ana",
    );
    expect(t).toContain("Ana");
    expect(t).toContain("Pedido dela");
    expect(t).toContain("a própria pessoa");
  });

  it("linha trocada mostra que já mudou, em vez de sumir", () => {
    const l = comoLinha({
      id: "m1", ficha_tipo: "preferencia", conteudo: "prefere aço",
      quem_disse: "cliente", created_at: "2026-12-01T10:00:00Z", trocada_em: "2026-12-20T10:00:00Z",
    });
    expect(l.desde).toBe("2026-12-01");
    expect(l.ja_mudou_em).toBe("2026-12-20");
  });

  it("o aviso final diz que pedido não é promessa", () => {
    expect(AVISO_DA_FICHA).toContain("Só o que a LOJA disse");
    expect(AVISO_DA_FICHA).toContain("não é promessa");
  });
});
