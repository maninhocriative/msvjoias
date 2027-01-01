import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const rota = soCodigo(fs.readFileSync(path.join(aqui, "memoria.ts"), "utf8"));
const index = soCodigo(fs.readFileSync(path.join(aqui, "..", "index.ts"), "utf8"));

/**
 * Ele reclamou duas vezes: "não vi nada na memória dela lá". Memória que não
 * dá para abrir é memória em que não dá para confiar.
 */
describe("a tela abre todas as gavetas", () => {
  it("traz memórias, diário, sobre ele, resumos, pendências e evolução", () => {
    for (const t of ["agent_memories", "agent_diario", "agent_sobre_ele", "agent_resumos", "agent_pendencias", "agent_evolucao"]) {
      expect(rota).toContain(t);
    }
  });

  it("marca o que é particular, para a tela separar", () => {
    expect(rota).toContain("particular: Boolean(m.interno || m.fundamental)");
  });

  it("mostra o estado da trava", () => {
    /* Com ela fechada a agente não lê o particular, e quem abre a tela
     * precisa saber disso -- senão acha que a memória sumiu. */
    expect(rota).toContain("estadoDaTrava(env)");
    expect(rota).toContain("trava,");
  });

  it("as rotas estão ligadas", () => {
    /* Agora passa a requisição junto: é de lá que vem a senha da gaveta
     * particular, no cabeçalho. */
    expect(index).toContain("handleVerMemoria(env, memoriaMatch[1]!, request)");
    expect(index).toContain("handleAcrescentar(env");
    expect(index).toContain("handleCorrigirMemoria(env");
    expect(index).toContain("handleEsquecer(env");
  });
});

/** Regra 2: o que é dos dois não some por engano nem é reescrito. */
describe("o particular tem porta dupla", () => {
  it("apagar memória particular exige confirmação", () => {
    expect(rota).toContain("if ((m.interno || m.fundamental) && !confirmou)");
    expect(rota).toContain("precisaConfirmar: true");
  });

  it("o diário sempre confirma: é particular por natureza", () => {
    const bloco = rota.slice(rota.indexOf('if (gaveta === "diario") {', rota.indexOf("handleEsquecer")));
    expect(bloco).toContain("if (!confirmou)");
  });

  it("corrigir o diário NÃO reescreve o texto antigo", () => {
    /* A correção vira nota com a data, e o original continua lá. */
    expect(rota).toContain("[correção de ${agora.slice(0, 10)}]");
    expect(rota).toContain("${atual.texto}");
  });

  it("o aviso diz que não volta", () => {
    expect(rota).toContain("não volta depois de apagada");
  });
});

describe("o que não entra na memória", () => {
  it("corrigir com dado sensível é recusado", () => {
    expect(rota).toContain("naoGuardar(texto)");
  });

  it("acrescentar com dado sensível também", () => {
    const bloco = rota.slice(rota.indexOf("handleAcrescentar"));
    expect(bloco).toContain("naoGuardar(texto)");
  });

  it("e a recusa lembra que data e valor podem ficar", () => {
    expect(rota).toContain("data e valor podem ficar");
  });

  it("tipo inventado em 'sobre você' é recusado", () => {
    expect(rota).toContain("TIPOS_SOBRE_ELE.includes(tipo as never)");
  });
});

describe("o que ele escreve na tela", () => {
  it("já nasce valendo: foi ele quem escreveu", () => {
    /* O que a IA propõe espera revisão; o que ele digita, não. */
    const bloco = rota.slice(rota.indexOf('if (gaveta === "memoria") {', rota.indexOf("handleAcrescentar")));
    expect(bloco).toContain("'pessoa', 1,");
  });
});


/**
 * A senha da gaveta particular.
 *
 * Pedido dele: o diário e o que é só dos dois não podem abrir com um clique.
 */
describe("o particular tem senha", () => {
  const rota2 = soCodigo(fs.readFileSync(path.join(aqui, "memoria.ts"), "utf8"));
  const senha = soCodigo(fs.readFileSync(path.join(aqui, "..", "agentes", "senha-particular.ts"), "utf8"));
  const idx = soCodigo(fs.readFileSync(path.join(aqui, "..", "index.ts"), "utf8"));

  it("sem a senha, o conteúdo NÃO SAI DO SERVIDOR", () => {
    /* Não é a tela que esconde: esconder na tela deixa o dado viajar, e aí
     * basta abrir o inspetor do navegador. */
    expect(rota2).toContain("diario: aberta ? (diario.results ?? []) : []");
    expect(rota2).toContain("sobreEle: aberta ? (sobreEle.results ?? []) : []");
  });

  it("memória particular também é filtrada antes de sair", () => {
    expect(rota2).toContain("aberta || !(m.interno || m.fundamental)");
  });

  it("a senha vem no CABEÇALHO, não na URL", () => {
    /* Endereço fica no histórico e em log de servidor, e senha em log é
     * senha vazada. */
    expect(rota2).toContain('request.headers.get("x-senha-particular")');
  });

  it("é guardada como hash com salt, nunca em texto", () => {
    expect(senha).toContain("PBKDF2");
    expect(senha).toContain("deriveBits");
    expect(senha).not.toMatch(/values*=s*senha/);
  });

  it("trocar a senha exige a senha de agora", () => {
    /* Senão qualquer um troca e a porta deixa de ser porta. */
    expect(senha).toContain("A senha de agora não confere");
  });

  it("erro demais faz esperar", () => {
    expect(senha).toContain("ERROS_ATE_ESPERAR");
    expect(senha).toContain("Muitas tentativas");
  });

  it("cada erro fica registrado, para ele saber se alguém tentou", () => {
    expect(senha).toContain("Alguém errou a senha da gaveta particular");
  });

  it("sem senha definida, a gaveta fica aberta", () => {
    /* Trancar antes de ele escolher uma o deixaria de fora da própria
     * memória. */
    expect(senha).toContain("if (!g.hash) return { ok: true");
  });

  it("as rotas da senha existem", () => {
    expect(idx).toContain('url.pathname === "/memoria/senha"');
  });
});

/**
 * A gaveta dos assuntos.
 *
 * O assunto aberto entra na leitura dela TODA VEZ. Por isso a tela precisa
 * deixar fechar, não só apagar: assunto velho aberto guia a conversa para
 * onde ninguém mais está.
 */
describe("o que está andando", () => {
  it("a tela recebe os assuntos", () => {
    expect(rota).toContain("agent_assuntos");
    expect(rota).toContain("assuntos: assuntos.results ?? []");
  });

  it("dá para corrigir o título, o que falta e fechar", () => {
    expect(rota).toContain('gaveta === "assunto"');
    expect(rota).toContain("titulo = ?");
    expect(rota).toContain("falta = ?");
    expect(rota).toContain("situacao = ?");
  });

  /* Situação livre deixaria "terminado", "fechado", "ok" entrarem e a
   * consulta por 'aberto' pararia de achar o que ainda está andando. */
  it("só aceita as três situações que o banco conhece", () => {
    expect(rota).toContain("SITUACOES.includes(corpo.situacao)");
  });

  it("não deixa mexer em assunto de outra agente", () => {
    expect(rota).toContain("WHERE id = ? AND agent_id = ?");
  });

  it("esquecer também alcança a gaveta nova", () => {
    expect(rota).toContain('assunto: "agent_assuntos"');
  });
});
