import { readFileSync } from "node:fs";
import cors from "cors";
import express from "express";
import { config, conferirConfig } from "./config.js";
import { ligarFila, rodarUmaVez } from "./fila.js";
import { estadoDoRitmo } from "./ritmo.js";
import { enviarTexto, jidDe } from "./sender.js";
import { desconectar, encerrar, fotoDoContato, getQr, getQrIdadeMs, getSocket, getStatus, iniciar, conectadoHaSegundos, marcarPedidoDeQr, esperarPeloQr, getQrRestaS, punicaoAtiva, contaBloqueada } from "./session.js";

/**
 * Gateway do WhatsApp da MSV Joias.
 *
 * Fica entre o WhatsApp e o CRM. Só ele conhece o Baileys; o CRM fala por
 * HTTP. Se o WhatsApp mudar o protocolo, o conserto é aqui — e o CRM nem
 * fica sabendo.
 *
 * Toda rota, menos /saude, exige o token. /saude fica aberta porque é o que
 * o Render consulta para saber se o serviço está de pé.
 */

conferirConfig();

/* A versão da biblioteca do WhatsApp, lida uma vez ao ligar.
 *
 * Sem ela, não dá para saber qual versão está de fato no ar depois de uma
 * publicação — e foi uma versão com defeito que derrubou a conexão a cada
 * 50 minutos no sistema que serviu de referência. */
const versaoDaBiblioteca: string = (() => {
  try {
    const url = new URL("../node_modules/@whiskeysockets/baileys/package.json", import.meta.url);
    return JSON.parse(readFileSync(url, "utf8")).version ?? "desconhecida";
  } catch {
    return "desconhecida";
  }
})();

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(cors({ origin: true }));

/** Confere o token. Comparação simples: o token é longo e aleatório. */
function autorizado(req: express.Request): boolean {
  const cabecalho = req.headers.authorization ?? "";
  if (!cabecalho.toLowerCase().startsWith("bearer ")) return false;
  const recebido = cabecalho.slice(7).trim();
  // tamanhos diferentes já descartam; iguais, compara byte a byte
  if (recebido.length !== config.apiToken.length) return false;
  let diferenca = 0;
  for (let i = 0; i < recebido.length; i += 1) {
    diferenca |= recebido.charCodeAt(i) ^ config.apiToken.charCodeAt(i);
  }
  return diferenca === 0;
}

app.use((req, res, next) => {
  if (req.path === "/saude") return next();
  if (!autorizado(req)) return res.status(401).json({ error: "Token inválido." });
  return next();
});

/* Aberta de propósito: é o que o vigia externo visita e o que decide se uma
 * versão nova da biblioteca se firmou. Não devolve o número pareado. */
app.get("/saude", (_req, res) => {
  const agora = getStatus();
  res.json({
    ok: true,
    servico: "msvjoias-whatsapp-gateway",
    status: agora.status,
    versao: versaoDaBiblioteca,
    conectado: agora.status === "conectado",
    conectadoHa: conectadoHaSegundos(),
    /* Punição e bloqueio ficam à vista, inclusive sem token: nenhum dos dois
     * identifica o número, e os dois são a resposta para "o número ainda está
     * restrito?" -- que depois de 30/12 é a pergunta que mais importa. */
    punicao: punicaoAtiva(),
    bloqueioDeEnvios: contaBloqueada(),
  });
});

/** O CRM lê daqui o estado da conexão. O formato é o que a tela já espera. */
app.get("/status", (_req, res) => {
  res.json({ ...getStatus(), ritmo: estadoDoRitmo(), conta: config.contaId });
});

app.get("/qr", async (_req, res) => {
  /* Alguém abriu a tela: a partir daqui vale gerar código novo — e, se o
   * gateway estava parado por falta de público, isto o acorda. */
  marcarPedidoDeQr();

  /* Espera o código em vez de responder "não tem".
   *
   * Respondendo na hora, a tela pergunta de novo a cada 3 segundos e entre
   * o pedido e o código cabem vários ciclos vazios — foi o que fazia o
   * pareamento parecer lento. Esperando, a PRIMEIRA resposta já traz o
   * código. O prazo existe para a tela não ficar pendurada se o WhatsApp
   * não responder. */
  const qr = await esperarPeloQr(12_000);
  const estado = getStatus();

  // idadeMs deixa a tela saber quanto resta deste codigo, em vez de chutar
  res.json({
    qrDataUrl: qr,
    status: estado.status,
    error: estado.error,
    idadeMs: getQrIdadeMs(),
    restaS: getQrRestaS(),
  });
});

/**
 * GET /foto/:telefone — a foto de perfil, em bytes.
 *
 * Bytes e não URL: o endereço que o WhatsApp devolve expira, e guardar o
 * endereço faz a foto sumir da tela horas depois sem ninguém entender.
 */
app.get("/foto/:telefone", async (req, res) => {
  const foto = await fotoDoContato(String(req.params.telefone), req.query.grande === "1");
  if (!foto) {
    // 404 aqui quer dizer "não tem ou escondeu", não "deu errado"
    res.status(404).json({ erro: "sem foto" });
    return;
  }
  res.setHeader("content-type", foto.mime);
  res.send(Buffer.from(foto.bytes));
});

app.post("/disconnect", (_req, res) => {
  // desconectar() devolve na hora; a faxina continua em segundo plano
  desconectar();
  res.json({ ok: true, status: getStatus().status });
});

/**
 * Envio avulso, para o atendente respondendo no chat.
 *
 * Passa pelo "digitando" como qualquer outra, mas NÃO passa pelo teto diário:
 * resposta a quem escreveu agora é conversa, não disparo. Travar isso deixaria
 * o cliente sem resposta por causa de uma regra feita para campanha.
 */
app.post("/enviar", async (req, res) => {
  const { telefone, texto, uid } = req.body as { telefone?: string; texto?: string; uid?: string };
  if (!telefone || !texto) return res.status(400).json({ error: "Informe telefone e texto." });
  try {
    // /enviar é a resposta do atendente: sai sem espera artificial
    const enviada = await enviarTexto(telefone, texto, true, uid);
    return res.json({ ok: true, ...enviada });
  } catch (erro) {
    const motivo = erro instanceof Error ? erro.message : String(erro);
    return res.status(409).json({ error: motivo });
  }
});

/**
 * Apaga uma mensagem no WhatsApp do cliente ("apagar para todos").
 *
 * O WhatsApp só permite isso para o que saiu daqui, e dentro de um prazo.
 * Fora disso ele recusa, e a tela precisa saber — apagar só do nosso lado e
 * dizer "apagada" seria mentira: o cliente continua com ela no celular.
 */
app.post("/apagar", async (req, res) => {
  const { telefone, mensagemId } = req.body as { telefone?: string; mensagemId?: string };
  if (!telefone || !mensagemId) return res.status(400).json({ error: "Informe telefone e mensagemId." });

  const sock = getSocket();
  if (!sock || getStatus().status !== "conectado") {
    return res.status(409).json({ error: "WhatsApp desconectado." });
  }

  try {
    const jid = jidDe(telefone);
    await sock.sendMessage(jid, { delete: { remoteJid: jid, id: mensagemId, fromMe: true } });
    return res.json({ ok: true });
  } catch (erro) {
    const motivo = erro instanceof Error ? erro.message : String(erro);
    return res.status(409).json({ error: motivo.slice(0, 200) });
  }
});

/** Faz a fila andar na hora, sem esperar o próximo ciclo. */
app.post("/fila/rodar", async (_req, res) => {
  await rodarUmaVez();
  res.json({ ok: true, ritmo: estadoDoRitmo() });
});

app.use((erro: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[erro]", erro);
  res.status(500).json({ error: "Erro interno no gateway." });
});

const servidor = app.listen(config.porta, () => {
  console.log(`[gateway] ouvindo na porta ${config.porta}`);
  void iniciar();
});

const intervaloFila = ligarFila();

/**
 * O plano gratuito do Render desliga o serviço após 15 minutos sem visita — e
 * o WhatsApp cai junto. Um ping em si mesmo evita isso.
 */
let intervaloPing: NodeJS.Timeout | null = null;
if (config.enderecoExterno) {
  intervaloPing = setInterval(() => {
    void fetch(`${config.enderecoExterno}/saude`, { signal: AbortSignal.timeout(10_000) }).catch(() => {});
  }, 10 * 60 * 1000);
}

/**
 * Sai uma vez só, entregando o que dá antes.
 *
 * Um caminho de saída para os dois casos: o desligamento pedido pela
 * hospedagem e o defeito que ninguém tratou. No segundo, o Node encerraria
 * na hora e a mensagem que acabou de chegar se perderia — e a sessão ficaria
 * defasada, pedindo QR no próximo deploy.
 *
 * Depois de um defeito desconhecido o processo PRECISA sair: continuar
 * rodando deixa o servidor em estado incerto, e a hospedagem sobe outro.
 */
let saindo = false;

function sair(codigo: number, motivo: string): void {
  if (saindo) return; // um segundo defeito durante a saída não recomeça tudo
  saindo = true;

  console.log(`[gateway] ${motivo}: encerrando`);
  clearInterval(intervaloFila);
  if (intervaloPing) clearInterval(intervaloPing);
  servidor.close();

  /* Se algo prender a saída, sai mesmo assim. `unref` para este relógio não
   * segurar o processo quando tudo correr bem. */
  const desistir = setTimeout(() => process.exit(codigo), 25_000);
  desistir.unref?.();

  // guarda a sessão antes de sair, senão o próximo deploy pede QR de novo
  void encerrar()
    .catch((e) => console.error("[gateway] falhei ao encerrar:", e))
    .finally(() => process.exit(codigo));
}

for (const sinal of ["SIGTERM", "SIGINT"] as const) {
  process.once(sinal, () => sair(0, sinal));
}

/* Defeito que ninguém tratou sai pelo mesmo caminho, com código 1. */
process.on("uncaughtException", (e) => sair(1, `defeito não tratado (${e.message})`));
process.on("unhandledRejection", (e) =>
  sair(1, `promessa recusada sem tratamento (${e instanceof Error ? e.message : String(e)})`));
