/**
 * Atualização da biblioteca do WhatsApp, com volta se não firmar.
 *
 * O defeito que mais custou no sistema de referência foi este: a versão
 * `7.0.0-rc13` derrubava a conexão a cada 50 minutos, e ninguém sabia por
 * quê. Biblioteca parada quebra sozinha quando o WhatsApp muda o protocolo,
 * e quem percebe é o cliente, não o painel.
 *
 * A regra que organiza tudo aqui: "publicado" não quer dizer "funcionando".
 * O serviço sobe e responde mesmo com o WhatsApp desconectado, então quem
 * decide manter ou voltar é a rota /saude — e não o resultado do deploy.
 *
 *   escolher        diz qual versão instalar, ou nenhuma
 *   fumaca          liga o servidor sem sessão e espera chegar ao QR
 *   vigiar <versao> espera a versão no ar firmar a conexão
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PACOTE = "@whiskeysockets/baileys";

/* Os caminhos saem da localização deste arquivo, não do diretório de onde
 * ele foi chamado.
 *
 * A tarefa do GitHub roda da RAIZ do repositório, e o projeto vive em
 * msvjoias/ — com caminho relativo ao diretório atual, o script só
 * funcionava se alguém o chamasse de dentro da pasta certa, e falhava na
 * tarefa sem dizer por quê. */
const RAIZ_DO_PROJETO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASTA = path.join(RAIZ_DO_PROJETO, "services/whatsapp-gateway");
const RECUSADAS = path.join(PASTA, "versoes-recusadas.txt");
const SAUDE = process.env.SAUDE_URL ?? "https://msvjoias-whatsapp-gateway.onrender.com/saude";

/** Versão recém-lançada espera: se vier com defeito, dá tempo de alguém perceber. */
const DIAS_DE_ESPERA = 3;
/** Conectar não basta: tem de ficar de pé. */
const FIRME_S = 180;
/** Quanto esperamos a versão nova firmar antes de desistir dela. */
const PACIENCIA_MS = 15 * 60_000;

const partes = (v) => v.split(".").map(Number);
const maior = (a, b) => {
  const x = partes(a), y = partes(b);
  return (x[0] - y[0] || x[1] - y[1] || x[2] - y[2]) > 0;
};

/**
 * A mais nova que seja estável, da mesma geração, madura, não retirada e
 * não recusada antes.
 *
 * Mesma geração (`major`) de propósito: uma troca de geração muda a API, e
 * isso não se publica de madrugada sem ninguém olhando.
 */
export function escolherVersao({ atual, registro, recusadas = [], agora = Date.now() }) {
  const ultima = registro["dist-tags"]?.latest;
  if (!ultima) return null;

  const boas = Object.entries(registro.versions ?? {})
    .filter(([v, d]) =>
      /^\d+\.\d+\.\d+$/.test(v) &&
      !d.deprecated &&
      !recusadas.includes(v) &&
      partes(v)[0] === partes(atual)[0] &&
      maior(v, atual) &&
      !maior(v, ultima) &&
      agora - Date.parse(registro.time?.[v] ?? 0) >= DIAS_DE_ESPERA * 86_400_000)
    .map(([v]) => v);

  return boas.reduce((m, v) => (!m || maior(v, m) ? v : m), null);
}

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const lerSaude = () =>
  fetch(SAUDE, { signal: AbortSignal.timeout(60_000) }).then((r) => r.json()).catch(() => null);

async function escolher() {
  const pkg = JSON.parse(readFileSync(path.join(PASTA, "package.json"), "utf8"));
  const atual = String(pkg.dependencies[PACOTE]).replace(/^[\^~]/, "");

  const recusadas = existsSync(RECUSADAS)
    ? readFileSync(RECUSADAS, "utf8").split(/\s+/).filter(Boolean) : [];

  const registro = await fetch(`https://registry.npmjs.org/${PACOTE}`).then((r) => {
    if (!r.ok) throw new Error(`npm respondeu ${r.status}`);
    return r.json();
  });

  let nova = escolherVersao({ atual, registro, recusadas });
  console.log(nova ? `Versão nova: ${atual} -> ${nova}` : `Nada a fazer: ${atual} é a versão certa.`);

  if (nova) {
    /* Já está fora do ar? Então não há como saber se a versão nova deu
     * certo — e trocar a biblioteca no meio de um problema junta duas
     * causas possíveis no mesmo dia. */
    const s = await lerSaude();
    if (!s?.conectado) {
      console.log("WhatsApp desconectado agora. Fica para amanhã.");
      nova = null;
    }
  }

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `versao=${nova ?? ""}\natual=${atual}\n`);
  }
}

/**
 * Liga o servidor com uma pasta de sessão VAZIA e espera o WhatsApp
 * oferecer o QR. Prova que a biblioteca nova fala com o WhatsApp.
 *
 * Nunca com a sessão real: ela derrubaria a que está no ar.
 */
async function fumaca() {
  const AUTH_DIR = mkdtempSync(path.join(tmpdir(), "wa-"));
  /* Valores de teste, e um CRM que não existe.
   *
   * O gateway recusa subir sem eles, e é assim que tem de ser: falta de
   * configuração fecha a porta. Aqui ele aponta para uma porta local morta,
   * então nada do que ele tentar entregar sai desta máquina — e a sessão
   * nasce numa pasta vazia, nunca a real, que derrubaria a que está no ar. */
  const chaveDeTeste = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");

  const p = spawn(process.execPath, ["dist/index.js"], {
    cwd: PASTA,
    env: {
      PATH: process.env.PATH,
      AUTH_DIR,
      API_TOKEN: "teste-de-fumaca",
      CRM_URL: "http://127.0.0.1:9",
      CRM_TOKEN: "teste-de-fumaca",
      SESSION_KEY: chaveDeTeste,
      PORT: "8799",
    },
  });

  let saida = "";
  p.stdout.on("data", (d) => { saida += d; });
  p.stderr.on("data", (d) => { saida += d; });

  for (let i = 0; i < 45 && !saida.includes("aguardando_qr") && p.exitCode === null; i += 1) {
    await dormir(1000);
  }
  p.kill();

  if (!saida.includes("aguardando_qr")) {
    throw new Error(`O servidor não chegou ao QR Code:\n${saida.slice(-1500)}`);
  }
  console.log("O servidor liga e o WhatsApp responde.");
}

/** Espera o que está no ar ser a versão pedida E estar conectado há FIRME_S. */
async function vigiar(versao) {
  const fim = Date.now() + PACIENCIA_MS;
  let s = null;

  while (Date.now() < fim) {
    s = await lerSaude();
    if (s?.versao === versao && s.conectado && s.conectadoHa >= FIRME_S) {
      console.log(`Versão ${versao} no ar e conectada há ${s.conectadoHa}s.`);
      return;
    }
    await dormir(20_000);
  }
  throw new Error(`A versão ${versao} não firmou em 15 minutos. Último estado: ${JSON.stringify(s)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [, , acao, alvo] = process.argv;
  const acoes = { escolher, fumaca, vigiar: () => vigiar(alvo) };
  if (!acoes[acao]) throw new Error("Use: escolher, fumaca ou vigiar <versao>");
  await acoes[acao]();
}
