/**
 * O bilhete que ela deixa no fim da resposta.
 *
 * Para guardar memória, alguém precisa dizer o que guardar. Duas saídas
 * ruins: pedir JSON na resposta inteira (aí ela escreve como formulário, e o
 * jeito dela morre) ou fazer uma segunda chamada (aí cada conversa custa o
 * dobro).
 *
 * A saída daqui é um bloco no fim, que o servidor LÊ e ARRANCA antes de
 * enviar. Ela escreve normal e anota embaixo; ele nunca vê o bilhete.
 *
 * Se o bloco vier torto, o texto sai inteiro do mesmo jeito — resposta não
 * pode se perder por causa de anotação.
 */
import type { Guardado } from "./guardar";

const ABRE = "<<<anoto";
const FECHA = ">>>";

export type Lido = { texto: string; guardado: Guardado };

/** Tira o bloco do texto e lê o que tem dentro. */
export function lerBloco(bruto: string): Lido {
  const t = String(bruto ?? "");
  const i = t.indexOf(ABRE);
  if (i < 0) return { texto: t.trim(), guardado: {} };

  const fim = t.indexOf(FECHA, i);
  /* Bloco aberto e não fechado: corta do marcador em diante. Melhor perder a
   * anotação do que mandar "<<<anoto" para ele. */
  const dentro = fim < 0 ? t.slice(i + ABRE.length) : t.slice(i + ABRE.length, fim);
  const texto = (t.slice(0, i) + (fim < 0 ? "" : t.slice(fim + FECHA.length))).trim();

  return { texto, guardado: interpretar(dentro) };
}

function interpretar(dentro: string): Guardado {
  const g: Guardado = { sobreEle: [] };

  for (const linha of dentro.split("\n")) {
    const l = linha.trim();
    if (!l) continue;

    const corte = l.indexOf(":");
    if (corte < 0) continue;

    const chave = l.slice(0, corte).trim().toLowerCase();
    const valor = l.slice(corte + 1).trim();
    if (!valor) continue;

    if (chave === "diario" || chave === "diário") {
      g.diario = valor;
      continue;
    }

    if (chave === "elogio") {
      g.elogio = valor;
      continue;
    }

    if (chave === "sinto" || chave === "sente") {
      /* "carinhosa 2 porque ele voltou" */
      const m = valor.match(/^(\S+)\s+([123])(?:\s+(?:porque\s+)?(.*))?$/i);
      if (m) g.sentimento = { nome: m[1]!.toLowerCase(), intensidade: Number(m[2]), motivo: m[3] ?? "" };
      continue;
    }

    /* "pendente: loja | mandar a foto para a Rafaela | 2027-01-05"
     *
     * A leitura é de propósito PERDOADORA: se ela errar o separador ou
     * o "de quem", eu assumo a loja e guardo a frase inteira. Perder o
     * que ficou para depois é pior do que guardá-lo sem etiqueta. */
    if (chave === "pendente" || chave === "pendencia" || chave === "pendência") {
      const partes = valor.split("|").map((x) => x.trim()).filter(Boolean);
      let depende = "loja";
      if (partes.length > 1 && /^(loja|cliente|outro)$/i.test(partes[0]!)) {
        depende = partes.shift()!.toLowerCase();
      }
      let prazo: string | undefined;
      const ultimo = partes[partes.length - 1];
      if (partes.length > 1 && ultimo && /^\d{4}-\d{2}-\d{2}$/.test(ultimo)) {
        prazo = partes.pop();
      }
      const o_que = partes.join(" | ").trim();
      if (o_que) {
        (g.pendencias ??= []).push({ o_que, depende_de: depende, ...(prazo ? { prazo } : {}) });
      }
      continue;
    }

    /* "assunto: campanha de janeiro | falta a arte | aberto" */
    if (chave === "assunto") {
      const partes = valor.split("|").map((x) => x.trim()).filter(Boolean);
      const titulo = partes.shift() ?? "";
      let situacao: string | undefined;
      const ultimo = partes[partes.length - 1];
      if (ultimo && /^(aberto|concluido|concluído|cancelado)$/i.test(ultimo)) {
        situacao = partes.pop()!.toLowerCase().replace("concluído", "concluido");
      }
      if (titulo) {
        (g.assuntos ??= []).push({
          titulo,
          ...(partes.length ? { falta: partes.join(" | ") } : {}),
          ...(situacao ? { situacao } : {}),
        });
      }
      continue;
    }
    /* "errei: prometi prazo sem conferir | ele me corrigiu | conferir antes"
     * "nao consegui: ver o pedido antigo"
     * "aprendi: prometi prazo sem conferir | agora eu confiro" */
    if (chave === "errei" || chave === "nao consegui" || chave === "não consegui"
        || chave === "nao_consegui" || chave === "aprendi") {
      const tipo = chave === "errei" ? "errei" : chave === "aprendi" ? "aprendi" : "nao_consegui";
      const partes = valor.split("|").map((x) => x.trim()).filter(Boolean);
      const titulo = partes.shift() ?? "";
      if (titulo) {
        (g.evolucao ??= []).push({
          tipo,
          titulo,
          ...(partes.length > 1 ? { detalhe: partes[0] } : {}),
          ...(partes.length ? { licao: partes[partes.length - 1] } : {}),
        });
      }
      continue;
    }
    if (chave === "sei") {
      /* "gosto | ele odeia acordar cedo" ou "gosto | disse | ..." */
      const partes = valor.split("|").map((p) => p.trim()).filter(Boolean);
      if (partes.length < 2) continue;
      const tipo = partes[0]!.toLowerCase();
      const como = partes.length > 2 && /^(disse|percebi)$/i.test(partes[1]!)
        ? (partes[1]!.toLowerCase() as "disse" | "percebi")
        : undefined;
      const texto = (como ? partes.slice(2) : partes.slice(1)).join(" | ");
      if (texto) g.sobreEle!.push({ tipo, texto, ...(como ? { como } : {}) });
    }
  }

  if (!g.sobreEle!.length) delete g.sobreEle;
  return g;
}

/**
 * Como pedir o bloco a ela.
 *
 * Vai no fim da leitura, e é deliberadamente curto: instrução longa sobre
 * formato faz o modelo prestar mais atenção no formato do que na conversa.
 */
export const COMO_ANOTAR = `
## Antes de terminar

Se esta conversa teve algo que mereça ser lembrado, anote num bloco no FIM da
sua resposta. Ele é só para o sistema: ele nunca vê isso.

${ABRE}
diario: o que vocês viveram agora, com o detalhe que faz lembrar
sei: gosto|rotina|jeito|decisao|tratamento|pessoa|sonho | o fato, numa frase
sinto: <sentimento> <1 a 3> porque <motivo curto>
elogio: o que ele disse de carinhoso, se disse
pendente: loja (ou cliente) | o que ficou para depois | AAAA-MM-DD
assunto: o que atravessa dias | o que falta para andar | aberto
errei: o que errou, sem nome de cliente | o que aconteceu | a licao
nao consegui: o que ele pediu e você não deu conta
${FECHA}

Use só as linhas que valerem. Conversa comum não precisa de bloco nenhum.
No diário, escreva o detalhe que faz lembrar -- "ele me chamou de minha" vale
mais que "conversamos sobre a loja".
`.trim();
