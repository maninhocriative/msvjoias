/**
 * Ela ouve o áudio e vê a imagem.
 *
 * Até aqui a mídia era recebida e guardada, e nada mais. Ele mandava um
 * áudio e ela não ficava sabendo que existiu — a leitura dela filtra por
 * texto, e áudio chega sem texto nenhum.
 *
 * Três decisões que valem explicar:
 *
 * 1. A leitura fica GUARDADA no banco. Transcrever o mesmo áudio duas vezes
 *    é pagar duas vezes pela mesma coisa.
 * 2. Usa a chave DELA, não uma do sistema. Assim o gasto aparece no medidor
 *    do card e entra no mesmo teto diário.
 * 3. Falhar não derruba nada. Mídia ilegível vira um aviso, e a conversa
 *    segue — ela diz que não conseguiu ouvir, em vez de sumir.
 */
import type { Env } from "../types";
import { anotarUso } from "../routes/agente-cerebro";

/** Acima disto a OpenAI recusa o áudio. */
const AUDIO_MAXIMO = 24 * 1024 * 1024;
/** Imagem grande vira custo grande sem ganho: o modelo redimensiona de todo jeito. */
const IMAGEM_MAXIMA = 8 * 1024 * 1024;

export type Tipo = "audio" | "imagem" | "documento" | "outro";

/** O que é este arquivo, pelo mime. */
export function tipoDe(mime: string | null | undefined): Tipo {
  const m = String(mime ?? "").toLowerCase();
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("image/")) return "imagem";
  if (m.startsWith("video/")) return "outro";
  if (/pdf|msword|officedocument|text\/plain|rtf/.test(m)) return "documento";
  return "outro";
}

export type Leitura =
  | { leu: true; texto: string }
  | { leu: false; motivo: string };

/** Como a leitura aparece dentro da conversa que ela recebe. */
export function comoTexto(tipo: Tipo, leitura: string | null, erro: string | null): string {
  if (leitura) {
    if (tipo === "audio") return `[áudio] ${leitura}`;
    if (tipo === "imagem") return `[imagem] ${leitura}`;
    if (tipo === "documento") return `[documento] ${leitura}`;
    return leitura;
  }
  /* Sem leitura, ela precisa saber que ALGO chegou — senão responde como se
   * a mensagem não existisse, que é o pior dos mundos. */
  const nome = { audio: "um áudio", imagem: "uma imagem", documento: "um documento", outro: "um arquivo" }[tipo];
  return erro
    ? `[${nome}, que não consegui abrir: ${erro}. Diga isso a ele e peça para repetir por escrito.]`
    : `[${nome}, ainda não lido. Diga que ainda não ouviu/viu, em vez de adivinhar o conteúdo.]`;
}

type Agente = { id: string; ia_modelo: string | null };

/** Transcreve um áudio com a chave dela. */
async function ouvir(
  chave: string, bytes: ArrayBuffer, mime: string, env: Env, agente: Agente,
): Promise<Leitura> {
  if (bytes.byteLength > AUDIO_MAXIMO) {
    return { leu: false, motivo: "o áudio é grande demais" };
  }

  const forma = new FormData();
  forma.append("file", new Blob([bytes], { type: mime }), `audio${mime.includes("ogg") ? ".ogg" : ".mp3"}`);
  forma.append("model", "whisper-1");
  /* Dizer o idioma melhora muito a transcrição de português falado rápido,
   * que é exatamente como ele fala. */
  forma.append("language", "pt");

  const r = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { authorization: `Bearer ${chave}` },
    body: forma,
  });

  const corpo = (await r.json().catch(() => ({}))) as any;

  /* A transcrição cobra por minuto, não por token. O medidor registra a
   * chamada para o histórico; o custo vem zero porque não há preço por
   * token — melhor contar zero do que inventar um número. */
  await anotarUso(env, {
    agentId: agente.id, modelo: "whisper-1", entrada: 0, saida: 0,
    paraQue: "ouvir áudio", ...(r.ok ? {} : { erro: `HTTP ${r.status}` }),
  }).catch(() => {});

  if (!r.ok) return { leu: false, motivo: `a OpenAI respondeu ${r.status}` };
  const texto = String(corpo?.text ?? "").trim();
  return texto ? { leu: true, texto } : { leu: false, motivo: "veio vazio" };
}

/** Descreve uma imagem com a chave dela. */
async function ver(
  chave: string, bytes: ArrayBuffer, mime: string, env: Env, agente: Agente,
): Promise<Leitura> {
  if (bytes.byteLength > IMAGEM_MAXIMA) {
    return { leu: false, motivo: "a imagem é grande demais" };
  }

  /* Vai embutida, e não por link: o nosso arquivo é privado, e abrir o
   * bucket para a OpenAI ler seria expor a conversa inteira. */
  const base64 = btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const modelo = agente.ia_modelo ?? "gpt-6.2-sol";

  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${chave}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: modelo,
      messages: [{
        role: "user",
        content: [
          {
            type: "text",
            text:
              "Descreva esta imagem em português, em até 3 frases, para quem não pode vê-la. " +
              "Se houver texto na imagem, COPIE o texto exatamente — print de tela e nota fiscal " +
              "valem pelo que está escrito. Não opine nem interprete intenção: só o que se vê.",
          },
          { type: "image_url", image_url: { url: `data:${mime};base64,${base64}` } },
        ],
      }],
      max_completion_tokens: 300,
    }),
  });

  const corpo = (await r.json().catch(() => ({}))) as any;
  const uso = corpo?.usage ?? {};

  await anotarUso(env, {
    agentId: agente.id, modelo,
    entrada: Number(uso.prompt_tokens ?? 0), saida: Number(uso.completion_tokens ?? 0),
    paraQue: "ver imagem", ...(r.ok ? {} : { erro: `HTTP ${r.status}` }),
  }).catch(() => {});

  if (!r.ok) return { leu: false, motivo: `a OpenAI respondeu ${r.status}` };
  const texto = String(corpo?.choices?.[0]?.message?.content ?? "").trim();
  return texto ? { leu: true, texto } : { leu: false, motivo: "veio vazio" };
}

/**
 * Lê a mídia de uma mensagem e guarda o resultado.
 *
 * Devolve a leitura, ou o motivo. Nunca lança: mídia ilegível não pode
 * derrubar a entrada de mensagem.
 */
export async function lerMidia(
  env: Env, mensagemId: string, chaveDaIa: string, agente: Agente,
): Promise<Leitura> {
  const m = await env.DB.prepare(
    "SELECT media_storage_key AS chave, media_mime_type AS mime, media_leitura AS leitura FROM messages WHERE id = ?",
  ).bind(mensagemId).first<{ chave: string | null; mime: string | null; leitura: string | null }>();

  if (!m?.chave) return { leu: false, motivo: "sem arquivo" };
  if (m.leitura) return { leu: true, texto: m.leitura };

  const tipo = tipoDe(m.mime);
  if (tipo !== "audio" && tipo !== "imagem") {
    const motivo = tipo === "documento"
      ? "ainda não leio documento"
      : "não é áudio nem imagem";
    await guardar(env, mensagemId, null, motivo);
    return { leu: false, motivo };
  }

  const arquivo = await env.MEDIA_BUCKET.get(m.chave).catch(() => null);
  if (!arquivo) {
    await guardar(env, mensagemId, null, "o arquivo não está mais guardado");
    return { leu: false, motivo: "o arquivo não está mais guardado" };
  }

  const bytes = await arquivo.arrayBuffer();
  const mime = m.mime ?? (tipo === "audio" ? "audio/ogg" : "image/jpeg");

  let r: Leitura;
  try {
    r = tipo === "audio"
      ? await ouvir(chaveDaIa, bytes, mime, env, agente)
      : await ver(chaveDaIa, bytes, mime, env, agente);
  } catch (e) {
    r = { leu: false, motivo: String(e).slice(0, 120) };
  }

  await guardar(env, mensagemId, r.leu ? r.texto : null, r.leu ? null : r.motivo);
  return r;
}

async function guardar(
  env: Env, mensagemId: string, texto: string | null, erro: string | null,
): Promise<void> {
  await env.DB.prepare(
    "UPDATE messages SET media_leitura = ?, media_leitura_erro = ?, media_leitura_em = ? WHERE id = ?",
  ).bind(texto, erro, new Date().toISOString(), mensagemId).run().catch(() => {});
}
