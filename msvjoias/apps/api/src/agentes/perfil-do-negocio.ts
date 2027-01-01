/**
 * O perfil do negócio, virado instrução.
 *
 * Esta é a peça que separa **o produto** de **a MSV Joias**. A mesma agente
 * atende uma joalheria, uma clínica ou um pet shop: o que muda são os campos
 * desta tela, preenchidos por quem comprou — não o código, não o prompt
 * escrito à mão.
 *
 * O que faz ela valer mais do que um bot de mercado não é falar bonito: é o
 * que está em `nunca_prometa`, `nao_fazemos` e `chamar_humano`. Bot comum
 * inventa prazo, promete desconto e diz que faz o que a loja não faz —
 * porque ninguém nunca escreveu para ele o que não fazer.
 *
 * E é barato: texto montado aqui, sem chamada de IA nenhuma.
 */
import type { Env } from "../types";

export type Perfil = {
  nome: string; ramo: string; cidade: string;
  agente_nome: string; tom: string;
  horario: string; endereco: string; entrega: string;
  pagamento: string; garantia: string; trocas: string;
  nunca_prometa: string; chamar_humano: string; nao_fazemos: string;
  atende_de: number; atende_ate: number;
};

export type Resposta = { pergunta: string; resposta: string };

const TONS: Record<string, string> = {
  proximo: "Fale próximo e simples, como quem atende de verdade numa loja. Sem formalidade de e-mail.",
  neutro: "Fale claro e direto, educado, sem intimidade e sem frieza.",
  formal: "Fale com formalidade, tratando por senhor ou senhora.",
};

export async function lerPerfil(env: Env): Promise<{ perfil: Perfil | null; respostas: Resposta[] }> {
  const [perfil, respostas] = await Promise.all([
    env.DB.prepare("SELECT * FROM perfil_negocio WHERE id = 1").first<Perfil>().catch(() => null),
    env.DB.prepare(
      "SELECT pergunta, resposta FROM perfil_resposta WHERE ligada = 1 ORDER BY usada DESC LIMIT 40",
    ).all<Resposta>().catch(() => ({ results: [] })),
  ]);

  return { perfil: perfil ?? null, respostas: respostas.results ?? [] };
}

/** Falta o quê para ela atender sem inventar. Vai para a tela. */
export function oQueFalta(p: Perfil | null): string[] {
  if (!p) return ["o perfil do negócio inteiro"];
  const falta: string[] = [];
  if (!p.nome.trim()) falta.push("o nome do negócio");
  if (!p.ramo.trim()) falta.push("o ramo");
  if (!p.horario.trim()) falta.push("o horário de funcionamento");
  if (!p.pagamento.trim()) falta.push("as formas de pagamento");
  if (!p.entrega.trim()) falta.push("como funciona a entrega");
  /* Estes dois são os que mais custam quando faltam. */
  if (!p.nunca_prometa.trim()) falta.push("o que ela NUNCA pode prometer");
  if (!p.chamar_humano.trim()) falta.push("quando ela deve chamar uma pessoa");
  return falta;
}

/**
 * O perfil virado texto, para entrar no que ela lê.
 *
 * Em português corrido, e não em JSON: campo de JSON vira sugestão; frase
 * vira ordem. A mesma razão do resto do sistema.
 */
export function comoTexto(
  p: Perfil | null, respostas: Resposta[], agora = new Date(),
): string {
  if (!p) {
    return [
      "## O negócio",
      "**O perfil do negócio está vazio.** Você não sabe horário, preço, prazo",
      "nem o que a loja faz. NÃO INVENTE nada: diga que vai confirmar e passe",
      "para uma pessoa.",
    ].join("\n");
  }

  const linhas: string[] = [
    `## ${p.nome || "O negócio"}`,
    "",
    [p.ramo && `Ramo: ${p.ramo}.`, p.cidade && `Fica em ${p.cidade}.`].filter(Boolean).join(" "),
    "",
    TONS[p.tom] ?? TONS.proximo,
  ];

  const fatos: [string, string][] = [
    ["Horário", p.horario], ["Endereço", p.endereco], ["Entrega", p.entrega],
    ["Pagamento", p.pagamento], ["Garantia", p.garantia], ["Trocas", p.trocas],
  ];
  const temFato = fatos.filter(([, v]) => v?.trim());

  if (temFato.length) {
    linhas.push("", "### O que você sabe");
    for (const [nome, valor] of temFato) linhas.push(`- **${nome}:** ${valor}`);
  }

  /* AS TRAVAS, com destaque. É o que separa de um bot de mercado. */
  linhas.push("", "### O que você NÃO faz");

  if (p.nao_fazemos?.trim()) {
    linhas.push(`- O negócio não faz: ${p.nao_fazemos}. Se perguntarem, diga que não fazemos.`);
  }
  if (p.nunca_prometa?.trim()) {
    linhas.push(`- **Nunca prometa:** ${p.nunca_prometa}`);
  }

  linhas.push(
    "- Nunca invente preço, prazo, desconto ou disponibilidade. O que não estiver escrito aqui, você NÃO SABE.",
    "- Não diga que é humana. Se perguntarem, diga que é virtual, sem drama, e siga.",
  );

  if (p.chamar_humano?.trim()) {
    linhas.push("", "### Quando chamar uma pessoa", `- ${p.chamar_humano}`);
  }
  linhas.push(
    "- Sempre que o cliente pedir para falar com alguém.",
    "- Quando a pergunta for de preço, prazo ou desconto que não está aqui.",
    "- Quando o cliente estiver irritado, reclamando ou falando de problema com um pedido.",
    "Ao passar, diga o que já entendeu e que uma pessoa continua — não diga só “aguarde”.",
  );

  if (respostas.length) {
    linhas.push("", "### Perguntas que já têm resposta", "Use estas palavras, que são as do dono:");
    for (const r of respostas) linhas.push(`- *${r.pergunta}* → ${r.resposta}`);
  }

  /* Fora do horário, a promessa muda: ninguém vai responder agora. */
  const hora = new Date(agora.getTime() - 4 * 3_600_000).getUTCHours();
  const dentro = hora >= p.atende_de && hora < p.atende_ate;
  linhas.push(
    "",
    dentro
      ? "Agora é horário de atendimento: se passar para uma pessoa, ela responde hoje."
      : `Agora está FORA do horário (${p.atende_de}h às ${p.atende_ate}h). Atenda bem, mas não prometa resposta de gente agora — diga que alguém responde no horário.`,
  );

  return linhas.join("\n");
}
