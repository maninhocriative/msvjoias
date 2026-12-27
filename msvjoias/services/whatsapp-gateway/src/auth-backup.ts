import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { config } from "./config.js";

/**
 * Cópia da sessão do WhatsApp, guardada no CRM.
 *
 * Por que isso existe: no Render o disco some a cada deploy. Sem cópia, todo
 * deploy exigiria ler o QR de novo — e o número fica mudo no meio disso.
 *
 * A cópia é CIFRADA. Sem cifra, quem lê a tabela do CRM lê a sessão do
 * WhatsApp, e com ela manda mensagem como se fosse a loja. Guardar isso em
 * claro é entregar o número junto com o banco.
 */

const chave = config.chaveSessao
  ? createHash("sha256").update(config.chaveSessao).digest()
  : null;

if (!chave) {
  console.warn("[sessao] SESSION_KEY não definida: a cópia da sessão NÃO será cifrada.");
}

type Arquivos = Record<string, string>;

function chamarCrm(init: RequestInit = {}) {
  return fetch(`${config.crmUrl}/whatsapp/sessao`, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.crmToken}`,
    },
    signal: AbortSignal.timeout(20_000),
  });
}

/** iv(12) + ciphertext + tag(16), com prefixo que diz o formato. */
function cifrar(bruto: Buffer): string {
  if (!chave) return `gz:${bruto.toString("base64")}`;
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave, iv);
  const corpo = Buffer.concat([c.update(bruto), c.final()]);
  return `enc:${Buffer.concat([iv, corpo, c.getAuthTag()]).toString("base64")}`;
}

/**
 * Lê os dois formatos: o cifrado de hoje e o `gz:` de uma instalação que
 * ainda não tinha chave. Sem isso, ligar a cifra perderia a sessão em uso.
 */
function decifrar(texto: string): Buffer | null {
  try {
    if (texto.startsWith("enc:")) {
      if (!chave) {
        console.error("[sessao] cópia cifrada, mas SESSION_KEY não está definida.");
        return null;
      }
      const tudo = Buffer.from(texto.slice(4), "base64");
      const iv = tudo.subarray(0, 12);
      const tag = tudo.subarray(tudo.length - 16);
      const corpo = tudo.subarray(12, tudo.length - 16);
      const d = createDecipheriv("aes-256-gcm", chave, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(corpo), d.final()]);
    }
    if (texto.startsWith("gz:")) return Buffer.from(texto.slice(3), "base64");
    return Buffer.from(texto, "base64");
  } catch (erro) {
    // chave trocada ou cópia corrompida: melhor pedir QR do que subir quebrado
    console.error("[sessao] não foi possível ler a cópia:", String(erro).slice(0, 120));
    return null;
  }
}

/**
 * Teto do que vale a pena guardar.
 *
 * O Baileys cria um arquivo por chave do Signal — numa conta com movimento
 * isso chega a dezenas de milhares. Mandar tudo num PUT estoura o limite da
 * requisição e a cópia falha calada, que foi o que aconteceu: 28 mil arquivos,
 * `fetch failed`, e nenhuma cópia gravada.
 *
 * O que importa de verdade é o `creds.json`: com ele a sessão reconecta. As
 * chaves de pré-troca e de app-state o WhatsApp renegocia sozinho.
 */
const LIMITE_BYTES = 700 * 1024;
const ESSENCIAIS = ["creds.json"];

/** Guarda a sessão no CRM, priorizando o que é indispensável. */
export async function guardarSessao(): Promise<void> {
  try {
    const nomes = await fs.readdir(config.pastaSessao).catch(() => [] as string[]);
    if (!nomes.length) return;

    const arquivos: Arquivos = {};
    let tamanho = 0;

    // essenciais primeiro: nunca podem ficar de fora por falta de espaço
    const ordenados = [
      ...nomes.filter((n) => ESSENCIAIS.includes(n)),
      ...nomes.filter((n) => !ESSENCIAIS.includes(n)),
    ];

    for (const nome of ordenados) {
      if (!nome.endsWith(".json")) continue;
      let conteudo: string;
      try {
        conteudo = await fs.readFile(path.join(config.pastaSessao, nome), "utf8");
      } catch {
        // o Baileys apaga chaves usadas enquanto lemos; o arquivo sumir aqui
        // é rotina, não erro
        continue;
      }
      if (!ESSENCIAIS.includes(nome) && tamanho + conteudo.length > LIMITE_BYTES) continue;
      arquivos[nome] = conteudo;
      tamanho += conteudo.length;
    }
    if (!Object.keys(arquivos).length) return;

    const comprimido = gzipSync(Buffer.from(JSON.stringify(arquivos)));
    const corpo = cifrar(comprimido);
    const resposta = await chamarCrm({
      method: "PUT",
      body: JSON.stringify({ sessao: corpo, contaId: config.contaId }),
    });
    if (!resposta.ok) {
      console.error(`[sessao] CRM recusou a cópia: HTTP ${resposta.status} (${Math.round(corpo.length / 1024)} KB)`);
    }
  } catch (erro) {
    // falha ao copiar não pode derrubar a conexão: só perde a cópia daquela vez
    console.error("[sessao] falha ao guardar:", String(erro).slice(0, 140));
  }
}

/** Restaura a pasta de sessão a partir do CRM. Devolve true se restaurou. */
export async function restaurarSessao(): Promise<boolean> {
  try {
    const resposta = await chamarCrm();
    if (!resposta.ok) return false;

    const corpo = (await resposta.json()) as { sessao?: string | null };
    if (!corpo.sessao) return false;

    const bruto = decifrar(corpo.sessao);
    if (!bruto) return false;

    const arquivos = JSON.parse(gunzipSync(bruto).toString("utf8")) as Arquivos;
    await fs.mkdir(config.pastaSessao, { recursive: true });
    for (const [nome, conteudo] of Object.entries(arquivos)) {
      await fs.writeFile(path.join(config.pastaSessao, nome), conteudo, "utf8");
    }
    console.log(`[sessao] restaurada do CRM (${Object.keys(arquivos).length} arquivos)`);
    return true;
  } catch (erro) {
    console.error("[sessao] falha ao restaurar:", String(erro).slice(0, 140));
    return false;
  }
}

/** Apaga a sessão, aqui e no CRM. Usado quando o WhatsApp desloga de vez. */
export async function apagarSessao(): Promise<void> {
  await fs.rm(config.pastaSessao, { recursive: true, force: true }).catch(() => {});
  await chamarCrm({ method: "DELETE" }).catch(() => {});
}
