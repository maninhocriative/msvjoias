import { describe, expect, it } from "vitest";
import { CAMPOS_TEXTO, TONS_VALIDOS, conferirPerfil } from "./perfil";

describe("o perfil que a tela manda", () => {
  it("aceita só os campos que existem na tabela", () => {
    const r = conferirPerfil({ nome: "Clínica Vida", inventado: "x", DROP: "y" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.keys(r.campos)).toEqual(["nome"]);
  });

  it("recusa pedido sem nenhum campo conhecido", () => {
    expect(conferirPerfil({ qualquer: 1 }).ok).toBe(false);
    expect(conferirPerfil(null).ok).toBe(false);
    expect(conferirPerfil("texto").ok).toBe(false);
  });

  it("tira o espaço das pontas, para campo em branco contar como em branco", () => {
    const r = conferirPerfil({ horario: "   " });
    if (!r.ok) throw new Error(r.motivo);
    expect(r.campos.horario).toBe("");
  });

  it("recusa tom que ela não sabe usar", () => {
    const r = conferirPerfil({ tom: "engraçado" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain("próximo");
  });

  it("aceita os três tons", () => {
    for (const tom of TONS_VALIDOS) expect(conferirPerfil({ tom }).ok).toBe(true);
  });

  it("não deixa a agente ficar sem nome: é como ela se apresenta", () => {
    expect(conferirPerfil({ agente_nome: "  " }).ok).toBe(false);
    expect(conferirPerfil({ agente_nome: "Luna" }).ok).toBe(true);
  });

  /* A trava que importa: invertido, ela ficaria fora do horário o dia todo e
   * nunca prometeria resposta de gente. Bug calado, descoberto pelo cliente. */
  it("recusa horário de atendimento invertido", () => {
    const r = conferirPerfil({ atende_de: 20, atende_ate: 8 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain("invertido");
  });

  it("recusa abrir e fechar na mesma hora", () => {
    expect(conferirPerfil({ atende_de: 9, atende_ate: 9 }).ok).toBe(false);
  });

  it("aceita horário na ordem certa", () => {
    const r = conferirPerfil({ atende_de: 8, atende_ate: 18 });
    if (!r.ok) throw new Error(r.motivo);
    expect(r.campos.atende_de).toBe(8);
    expect(r.campos.atende_ate).toBe(18);
  });

  it("recusa hora que não é hora", () => {
    expect(conferirPerfil({ atende_de: 25 }).ok).toBe(false);
    expect(conferirPerfil({ atende_de: -1 }).ok).toBe(false);
    expect(conferirPerfil({ atende_de: 8.5 }).ok).toBe(false);
    expect(conferirPerfil({ atende_de: "manhã" }).ok).toBe(false);
  });

  it("deixa mudar só uma ponta do horário sem mandar a outra", () => {
    expect(conferirPerfil({ atende_ate: 22 }).ok).toBe(true);
  });

  it("recusa número onde era texto", () => {
    expect(conferirPerfil({ horario: 8 }).ok).toBe(false);
  });

  it("recusa texto grande demais", () => {
    expect(conferirPerfil({ nunca_prometa: "a".repeat(1201) }).ok).toBe(false);
    expect(conferirPerfil({ nunca_prometa: "a".repeat(1200) }).ok).toBe(true);
  });

  /* As três travas são o que separa de um bot de mercado: se a tela não
   * conseguir gravá-las, o produto todo perde o que o faz valer mais. */
  it("grava as três travas", () => {
    const r = conferirPerfil({
      nunca_prometa: "desconto sem eu autorizar",
      nao_fazemos: "não fazemos conserto de relógio",
      chamar_humano: "quando o cliente reclamar de pedido",
    });
    if (!r.ok) throw new Error(r.motivo);
    expect(Object.keys(r.campos).sort()).toEqual(["chamar_humano", "nao_fazemos", "nunca_prometa"]);
  });

  it("a lista de campos cobre as três travas e o tom", () => {
    for (const c of ["nunca_prometa", "nao_fazemos", "chamar_humano", "tom"]) {
      expect(CAMPOS_TEXTO).toContain(c as never);
    }
  });
});
