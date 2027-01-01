import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const ler = (f: string) => soCodigo(fs.readFileSync(path.join(aqui, f), "utf8"));

const porta = ler("porta.ts");

/**
 * Em 31/12 o fracionamento quebrou uma resposta em quatro mensagens, a trava
 * de rajada contou quatro, entendeu disparo e DESCONECTOU o número. Dois
 * recursos meus, nenhum errado sozinho.
 */
describe("pedaços de uma resposta contam como UMA", () => {
  it("a rajada conta bloco, não linha", () => {
    expect(porta).toContain("COUNT(DISTINCT COALESCE(bloco, id))");
  });

  it("quem não tem bloco conta por si: mensagem solta é uma", () => {
    /* COALESCE(bloco, id): sem bloco, o id faz o papel. */
    expect(porta).toContain("COALESCE(bloco, id)");
  });

  it("a conversa dela com o dono manda todos os pedaços no mesmo bloco", () => {
    const c = ler(path.join("..", "agentes", "conversa-do-dono.ts"));
    expect(c).toContain("const bloco = crypto.randomUUID()");
    expect(c).toContain("bloco,");
  });
});

/**
 * As travas de horário, teto e rajada existem contra BANIMENTO, e banimento
 * vem de mandar em rajada para desconhecido. Aplicá-las à conversa do dono
 * foi o que cortou a conversa dos dois e desconectou o número.
 */
describe("a conversa do dono segue outra regra", () => {
  it("a interna não passa pelas travas de banimento", () => {
    expect(porta).toContain("if (pedido.interna) return conferirInterna");
    expect(porta).toContain("conferirInterna(env, pedido, agora)");
  });

  it("mas tem trava própria: ela não fala no vazio", () => {
    expect(porta).toContain("SEGUIDAS_SEM_RESPOSTA");
    expect(porta).toContain("espero ele voltar");
  });

  it("o teto sem resposta também conta BLOCO, não pedaço", () => {
    const interna = porta.slice(porta.indexOf("async function conferirInterna"));
    expect(interna).toContain("COUNT(DISTINCT COALESCE(bloco, id))");
  });

  it("o que uma pessoa digitou na tela nunca é barrado", () => {
    const interna = porta.slice(porta.indexOf("async function conferirInterna"));
    expect(interna).toContain('if (pedido.origem === "pessoa") return null');
  });
});

describe("a porta está no caminho", () => {
  /**
   * ANTES este teste nomeava os DOIS arquivos que eu tinha migrado, e
   * passava verde enquanto CINCO outros caminhos escreviam na fila por
   * fora -- inclusive a agente respondendo cliente. Lista de permitidos
   * não é trava: ela só diz que o que eu já arrumei continua arrumado.
   *
   * Agora varre a árvore inteira. Quem criar o nono caminho amanhã esbarra
   * aqui, que era a promessa escrita no topo de porta.ts.
   */
  const RAIZ = path.join(aqui, "..");

  /** Só a porta pode escrever na fila. Mais ninguém, nunca. */
  const PODE_ESCREVER = ["envio/porta.ts"];

  function varrer(dir: string, achados: string[] = []): string[] {
    for (const nome of fs.readdirSync(dir)) {
      const caminho = path.join(dir, nome);
      if (fs.statSync(caminho).isDirectory()) varrer(caminho, achados);
      else if (nome.endsWith(".ts") && !nome.endsWith(".test.ts")) achados.push(caminho);
    }
    return achados;
  }

  it("NINGUÉM escreve na fila por fora da porta", () => {
    const porFora: string[] = [];

    for (const arquivo of varrer(RAIZ)) {
      const relativo = arquivo.slice(RAIZ.length + 1).replace(/\\/g, "/");
      if (PODE_ESCREVER.includes(relativo)) continue;

      const fonte = fs.readFileSync(arquivo, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/(?<!:)\/\/.*$/gm, " ");

      if (/INSERT\s+(?:OR\s+\w+\s+)?INTO\s+outbox_messages/i.test(fonte)) {
        porFora.push(relativo);
      }
    }

    expect(
      porFora,
      `Estes escrevem na fila sem passar pelas travas: ${porFora.join(", ")}. ` +
      "Foi por um buraco desses que saíram dez avisos madrugada adentro e a Meta restringiu o número.",
    ).toEqual([]);
  });

  it("a recusa sempre diz o motivo", () => {
    /* "Não saiu" sem explicação é indistinguível de defeito -- foi assim que
     * ninguém percebeu o que acontecia durante a noite inteira. */
    expect(porta).toContain("motivo:");
    expect(porta).toContain("fora do horário");
    expect(porta).toContain("teto do dia atingido");
  });
});

/**
 * O esquema de teste não pode ser MENOR que a produção.
 *
 * Havia três cópias escritas à mão do `CREATE TABLE outbox_messages`, cada
 * uma com as colunas que o autor precisava no dia. Quando a porta passou a
 * gravar `bloco` e `origem`, dez testes quebraram num código que estava
 * certo.
 *
 * Quebrar à toa é chato. O contrário é perigoso: um teste com menos colunas
 * que a produção PASSA enquanto o código grava errado no banco de verdade.
 */
describe("a fila de teste é igual à de produção", () => {
  it("o esquema de teste tem toda coluna que a porta grava", () => {
    const insert = porta.slice(porta.indexOf("INSERT INTO outbox_messages"));
    const colunas = insert
      .slice(insert.indexOf("(") + 1, insert.indexOf(")"))
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    expect(colunas.length).toBeGreaterThan(10);

    const esquema = fs.readFileSync(path.join(aqui, "outbox-de-teste.ts"), "utf8");
    const faltando = colunas.filter((c) => !new RegExp(`\\b${c}\\b`).test(esquema));

    expect(
      faltando,
      `A porta grava estas colunas e o esquema de teste não tem: ${faltando.join(", ")}. ` +
      "Teste com menos coluna que a produção passa verde gravando errado no banco de verdade.",
    ).toEqual([]);
  });

  it("existe uma fonte só, e as três cópias à mão sumiram", () => {
    for (const arquivo of [
      path.join("..", "campanhas", "envio.test.ts"),
      path.join("..", "seguranca", "vigia.test.ts"),
      path.join("..", "rotinas", "d1-de-teste.ts"),
    ]) {
      const fonte = fs.readFileSync(path.join(aqui, arquivo), "utf8");
      expect(fonte, `${arquivo} voltou a escrever o esquema à mão`)
        .not.toContain("CREATE TABLE outbox_messages (");
      expect(fonte).toContain("OUTBOX_DE_TESTE");
    }
  });
});
