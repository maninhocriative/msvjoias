import { EsperaDoQr } from "./espera.js";
import makeWASocket, {
  DisconnectReason,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WAMessage,
} from "@whiskeysockets/baileys";
import type { Boom } from "@hapi/boom";
import pino from "pino";
import QRCode from "qrcode";
import { alertar, marcarAvisoDeQueda, cancelarAvisoDeQueda } from "./alerta.js";
import { apagarSessao, guardarSessao, restaurarSessao, assumirSessao, marcarComoSubstituida, souAInstanciaAtual, idDestaInstancia } from "./auth-backup.js";
import { decidirQueda, esperaDaQueda } from "./quedas.js";
import { config } from "./config.js";
import { reagirAoLoginFalhou, type LoginFalhou } from "./login-falhou.js";
import { criarCorrente } from "./ordem.js";
import { digitosDoJid, ehLid, entregarAoCrm, entregarRecibos, normalizar, recibosDe, type MensagemRecebida } from "./inbox.js";
import { baixarAnexo, guardarNoCrm } from "./midia.js";

/**
 * A conexão com o WhatsApp.
 *
 * Este arquivo é o único que fala com o Baileys. O resto do gateway usa
 * `getSocket()` — assim, quando o WhatsApp mudar o protocolo (e muda), o
 * conserto fica num lugar só.
 */

export type Status = "desconectado" | "aguardando_qr" | "conectando" | "conectado" | "erro";
type Socket = ReturnType<typeof makeWASocket>;

const logger = pino({ level: "silent" }) as never;

let sock: Socket | null = null;
let status: Status = "desconectado";
let qrAtual: string | null = null;
/* Quando este QR foi gerado.
 *
 * O WhatsApp troca o codigo a cada ~20s. Sem saber a idade do que esta
 * guardado, a tela mostra um codigo que pode estar a um segundo de vencer --
 * a pessoa aponta a camera e ele morre na mao dela. Com o instante, a tela
 * sabe quando buscar outro. */
let qrEm: number | null = null;
/** Número pareado, quando a sessão está aberta. Só para o diário saber de quem fala. */
let numeroPareado: string | null = null;

/**
 * Quando cada contato teve a presença assinada.
 *
 * A assinatura vale alguns minutos do lado do WhatsApp; refazer antes disso
 * é chamada à toa, e chamada à toa em volume é o que faz um número parecer
 * robô.
 */
const assinadosEm = new Map<string, number>();
const VALIDADE_DA_ASSINATURA_MS = 5 * 60_000;
/** O que o gateway decidiu na última queda; entra no diário junto do estado. */
let ultimaDecisao: string | null = null;

/* Ate quando o WhatsApp proibiu este numero. 0 = nao ha punicao.
 *
 * Enquanto isto estiver no futuro, NENHUMA tentativa de conexao sai -- nem a
 * reconexao automatica, nem o pedido de QR pela tela. A documentacao oficial
 * avisa que o `loginFailure` NAO muda a politica de reconexao do Baileys:
 * sem esta trava, o gateway seguiria tentando num numero recem-punido, que e
 * o jeito mais rapido de uma restricao temporaria virar permanente. */
let punidoAte = 0;

/* O "time lock" do WhatsApp: ele pode bloquear os envios de uma conta por um
 * tempo, sem banir. A documentacao oficial diz que o Baileys entrega isso em
 * `connection.update`, no campo `reachoutTimeLock`, e que ele se atualiza
 * sozinho quando um envio volta com erro 463.
 *
 * Isto nao e enfeite para a tela: e a unica forma de SABER, em vez de
 * supor, se o numero da loja ainda esta restringido depois do que aconteceu
 * em 30/12. Enquanto `isActive` for true, o WhatsApp recusa os envios -- e
 * insistir contra isso so gasta tentativa e chama atencao. */
let bloqueioDaConta: { ativo: boolean; ate: string | null; tipo: string | null } | null = null;

export const contaBloqueada = () => bloqueioDaConta;
let motivoDaPunicao: string | null = null;

/** O numero esta proibido de conectar agora? */
export function punicaoAtiva(agora = Date.now()): { ativa: boolean; ate: string | null; motivo: string | null } {
  const ativa = punidoAte > agora;
  return {
    ativa,
    ate: ativa ? new Date(punidoAte).toISOString() : null,
    motivo: ativa ? motivoDaPunicao : null,
  };
}
/** Quando a conexão atual abriu. Serve para saber se ela de fato se firmou. */
let conectadoEm: number | null = null;
/** O último código de queda e quantas vezes seguidas ele veio. */
let ultimoCodigo: number | null = null;
let seguidasDoCodigo = 0;
/* Vigia do QR.
 *
 * O Baileys gera alguns codigos e desiste. Quando isso acontece, o estado
 * continua "aguardando_qr" com um codigo que ja morreu: quem esta com o
 * celular na mao aponta a camera e nada acontece, sem erro nenhum na tela.
 * Este vigia reinicia a conexao quando o codigo passa da validade, para que
 * sempre haja um codigo vivo enquanto alguem espera. */
let vigiaDoQr: NodeJS.Timeout | null = null;
const VALIDADE_DO_QR_MS = 25_000;

/**
 * Quando alguém pediu o QR pela última vez.
 *
 * Sem isto o vigia reiniciava a sessão a cada 25 segundos para sempre, mesmo
 * com ninguém na tela: um número que ninguém vai parear hoje mantinha o
 * servidor girando a noite inteira. Um código novo só faz sentido enquanto
 * alguém está com o celular na mão.
 */
let ultimoPedidoDeQr = 0;

/**
 * Quantas vezes aceitamos cair e voltar dentro de uma hora.
 *
 * Nenhum celular de verdade reconecta dez vezes por hora. Passar disso é o
 * que faz o WhatsApp olhar o número como automação — e foi o que aconteceu.
 */
const MAXIMO_DE_TENTATIVAS_POR_HORA = 10;
let tentativasNaHora = 0;
let inicioDaJanela = Date.now();
const ESPERANDO_O_QR_MS = 60_000;

/** A tela pediu o QR: há alguém esperando no último minuto. */
export function marcarPedidoDeQr(): void {
  const primeiroEmMuitoTempo = !alguemEsperaOQr();
  ultimoPedidoDeQr = Date.now();

  /* O vigia desarma quando ninguém olha. Se a tela voltou e o código que
   * está guardado já venceu, não adianta esperar o próximo ciclo: reinicia
   * agora, senão a pessoa fica olhando um código morto. */
  void primeiroEmMuitoTempo;

  /* Já está no meio de uma tentativa: pedir de novo não adianta e só
   * empilha conexões. `abrindo` cobre o instante entre o pedido e o estado
   * virar "conectando", onde dois pedidos em cadeia passariam juntos. */
  if (status === "conectando" || abrindo !== null) return;

  /* Já está pareado: não há o que gerar. */
  if (status === "conectado") return;

  /* Há código vivo na tela: só mantém o vigia de pé. */
  if (status === "aguardando_qr" && qrEm !== null && Date.now() - qrEm <= VALIDADE_DO_QR_MS) {
    armarVigiaDoQr();
    return;
  }

  /* Sem código vivo: abre a conexão.
   *
   * Aqui estava o defeito que impedia o pareamento. A linha era
   * `if (status !== "aguardando_qr") return;` — e em "desconectado", que é
   * justamente o estado de quem vai parear, a função devolvia sem abrir
   * nada. Clicar na tela não produzia efeito nenhum no servidor: o estado
   * ficava em "desconectado" do começo ao fim da tentativa. O comentário da
   * rota /qr dizia que este caminho acordava o gateway; não acordava.
   *
   * Abrir aqui não vira reconexão em série: `iniciar()` recusa enquanto há
   * punição, enquanto outra instância assumiu e enquanto já existe uma
   * abertura em curso. */
  limparQr();
  void iniciar();
}

const alguemEsperaOQr = () => Date.now() - ultimoPedidoDeQr <= ESPERANDO_O_QR_MS;

/**
 * Apaga o código de pareamento de TODOS os lugares onde ele vive.
 *
 * Eram dois: a variável daqui e a fila de quem espera. O código limpava só a
 * primeira, e `EsperaDoQr.limpar()` não era chamado em lugar nenhum do
 * projeto. Resultado: o primeiro código gerado ficava guardado na fila para
 * sempre, e cada pedido da tela era respondido NA HORA com aquela imagem
 * morta. A tela recebia resposta em menos de um segundo, pedia outra, e o
 * botão girava sem parar exibindo um código que ninguém conseguia ler.
 */
function limparQr(): void {
  qrAtual = null;
  qrEm = null;
  esperaDoQr.limpar();
}
let erro: string | null = null;
let abrindo: Promise<void> | null = null;
let restaurou = false;
let copiaPeriodica: NodeJS.Timeout | null = null;
let tentativas = 0;

export const getSocket = () => sock;
export const getStatus = () => ({ status, error: erro, qrReady: qrAtual !== null });
export const getQr = () => qrAtual;

/** A fila de quem espera o QR; a lógica mora em espera.ts, testável. */
const esperaDoQr = new EsperaDoQr();

export const esperarPeloQr = (prazoMs = 12_000) => {
  /* Último portão contra o código morto: se o que está guardado já passou da
   * validade, some com ele antes de responder. Sem isto, a fila devolvia na
   * hora um código vencido e a tela nunca via um vivo. */
  if (qrEm !== null && Date.now() - qrEm > VALIDADE_DO_QR_MS) limparQr();
  return esperaDoQr.esperar(prazoMs);
};
/** Ha quantos ms este QR existe. null quando nao ha QR. */
export const getQrIdadeMs = () => (qrEm === null ? null : Date.now() - qrEm);

/**
 * Quantos segundos este código ainda vale.
 *
 * Quem responde é o gateway, não quem pergunta: a validade é uma constante
 * daqui, e o CRM calculava com um palpite próprio — vinte segundos contra os
 * vinte e cinco usados aqui. Dois números para a mesma coisa é um que vai
 * ficar errado.
 */
export const getQrRestaS = (): number | null => {
  if (qrEm === null || qrAtual === null) return null;
  return Math.max(0, Math.ceil((VALIDADE_DO_QR_MS - (Date.now() - qrEm)) / 1000));
};

/**
 * Há quantos segundos a conexão atual está aberta, ou null se não está.
 *
 * "Publicado" não quer dizer "funcionando": o serviço sobe e responde mesmo
 * com o WhatsApp desconectado. Quem decide se uma versão nova vale é este
 * número — conectar não basta, tem de ficar de pé.
 */
export const conectadoHaSegundos = () =>
  status === "conectado" && conectadoEm !== null
    ? Math.floor((Date.now() - conectadoEm) / 1000)
    : null;

/**
 * Anota a mudança de estado no diário do CRM.
 *
 * Diferente do alerta: o alerta avisa um humano e por isso filtra ruído; o
 * diário guarda tudo, inclusive "conectando", porque o que interessa depois é
 * o padrão — uma queda isolada não se parece com um número caindo de hora em
 * hora. Nunca derruba a conexão: se o CRM não responder, segue em frente.
 */
async function anotarNoDiario(dados: {
  estado: Status;
  codigo: number | null;
  decisao: string | null;
  seguidas: number;
  detalhe: string | null;
}): Promise<void> {
  try {
    await fetch(`${config.crmUrl}/whatsapp/conexao`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.crmToken}`,
      },
      body: JSON.stringify({
        estado: dados.estado,
        codigo: dados.codigo,
        decisao: dados.decisao,
        seguidas: dados.seguidas,
        telefone: numeroPareado,
        instancia: idDestaInstancia(),
        detalhe: dados.detalhe,
      }),
    });
  } catch (erro) {
    console.warn("[diario] não consegui anotar a mudança:", (erro as Error).message);
  }
}

function mudar(novo: Status, motivo: string | null = null, codigo: number | null = null) {
  const anterior = status;
  if (novo !== anterior) console.log(`[sessao] ${anterior} -> ${novo}${motivo ? `: ${motivo}` : ""}`);
  status = novo;
  erro = motivo;
  if (novo === anterior) return;

  void anotarNoDiario({
    estado: novo,
    codigo,
    decisao: ultimaDecisao,
    seguidas: seguidasDoCodigo,
    detalhe: motivo,
  });

  // "conectando" é passagem normal; avisar isso seria ruído
  if (novo === "conectando") return;
  if (novo === "conectado") cancelarAvisoDeQueda();
  if (novo === "conectado" && (anterior === "desconectado" || anterior === "erro")) {
    void alertar({ tipo: "recuperacao", status: novo, motivo: null });
  } else if (novo === "aguardando_qr" && anterior !== "conectando") {
    void alertar({ tipo: "precisa_qr", status: novo, motivo });
  } else if (novo === "erro" || (novo === "desconectado" && anterior === "conectado")) {
    marcarAvisoDeQueda({ tipo: "queda", status: novo, motivo, codigo });
  }
}

/**
 * Espera entre tentativas, crescendo a cada falha.
 *
 * Reconectar em loop apertado depois de uma recusa é o comportamento que mais
 * chama atenção — e não resolve, porque a causa quase nunca passa em 1s.
 */
function esperaDaTentativa(): number {
  return Math.min(60_000, 2_000 * 2 ** Math.min(tentativas, 5));
}

/**
 * Marca que a sessão mudou e guarda daqui a pouco.
 *
 * Se já há uma cópia agendada, não agenda outra: o que importa é que a
 * próxima aconteça, não quantas vezes foi pedida.
 */
/* Corrente de promessas: UM evento de cada vez, na ordem em que chegaram.
 *
 * A logica mora em src/ordem.ts, com teste proprio que exercita a ordem de
 * verdade -- inclusive um que mostra o rapido ultrapassando o lento quando
 * NAO ha corrente, que era o nosso defeito. */
const corrente = criarCorrente((erro) =>
  console.error("[conversas]", String(erro).slice(0, 200)),
);

const emOrdem = (tarefa: () => Promise<void>) => corrente.emOrdem(tarefa);

const INTERVALO_DA_COPIA_MS = 20_000;
let copiaAgendada: NodeJS.Timeout | null = null;

function agendarCopia(): void {
  if (copiaAgendada || !souAInstanciaAtual()) return;
  copiaAgendada = setTimeout(() => {
    copiaAgendada = null;
    void guardarSessao();
  }, INTERVALO_DA_COPIA_MS);
  copiaAgendada.unref?.();
}

function cancelarCopiaAgendada(): void {
  if (copiaAgendada) clearTimeout(copiaAgendada);
  copiaAgendada = null;
}

function pararVigiaDoQr(): void {
  if (vigiaDoQr) { clearInterval(vigiaDoQr); vigiaDoQr = null; }
}

function armarVigiaDoQr(): void {
  if (vigiaDoQr) return;
  vigiaDoQr = setInterval(() => {
    if (status !== "aguardando_qr" || qrEm === null) { pararVigiaDoQr(); return; }
    if (Date.now() - qrEm <= VALIDADE_DO_QR_MS) return;

    /* Código vencido, mas ninguém está olhando: para o vigia e espera o
     * próximo pedido da tela, que gera um código novo na hora. */
    if (!alguemEsperaOQr()) {
      console.log("[sessao] QR venceu e ninguém está na tela; espero alguém pedir");
      pararVigiaDoQr();
      return;
    }

    /* Codigo vencido e nenhum novo veio: o Baileys desistiu. Reiniciar e o
     * unico jeito de arrancar um codigo novo dele. Nao conta tentativa --
     * ninguem errou nada, so demorou a pegar o celular. */
    console.log("[sessao] QR venceu sem substituto; reiniciando para gerar outro");
    limparQr();
    pararVigiaDoQr();
    void iniciar();
  }, 5_000);
}

export async function iniciar(): Promise<void> {
  /* Número punido não tenta, de jeito nenhum.
   *
   * Fica aqui, e não no agendamento da reconexão, porque assim cobre TODOS os
   * caminhos de uma vez: a reconexão automática, o pedido de QR pela tela e o
   * vigia. Nenhum deles precisa saber que existe punição.
   *
   * A documentação oficial do Baileys avisa que `loginFailure` não muda a
   * política de reconexão dela — sem esta linha, o gateway insistiria num
   * número recém-restringido. */
  const punicao = punicaoAtiva();
  if (punicao.ativa) {
    mudar("erro", punicao.motivo ?? "O WhatsApp proibiu este número temporariamente.");
    return;
  }

  /* Instância substituída não reconecta.
   *
   * Insistir é o que mantém o loop de 440 vivo: ela reconecta, derruba a
   * instância nova, que reconecta e derruba esta, sem fim. */
  if (!souAInstanciaAtual()) {
    mudar("desconectado", "Outra instância assumiu a sessão.");
    return;
  }
  if (abrindo) return abrindo;
  abrindo = abrirDeVerdade().finally(() => { abrindo = null; });
  return abrindo;
}

async function abrirDeVerdade(): Promise<void> {
  mudar("conectando");

  /* Fecha o socket anterior ANTES de abrir outro.
   *
   * Era aqui o código 440 em loop. Cada queda agendava `iniciar()`, que
   * criava um socket novo por cima do antigo -- e o antigo continua vivo,
   * porque o Baileys tenta reconectar por conta própria. Duas conexões com
   * as mesmas credenciais fazem o WhatsApp derrubar uma com "Connection
   * Replaced" (440), o que agenda outra reconexão, que abre um terceiro
   * socket. O loop se alimenta sozinho e nunca estabiliza.
   *
   * Os ouvintes saem junto: sem isso os eventos do socket morto continuam
   * chegando e mexendo no estado de quem está vivo. */
  if (sock) {
    try {
      sock.ev.removeAllListeners("connection.update");
      sock.ev.removeAllListeners("creds.update");
      sock.ev.removeAllListeners("messages.upsert");
      sock.ev.removeAllListeners("messages.update");
      sock.ev.removeAllListeners("presence.update");
      sock.end(undefined);
    } catch { /* já estava morto */ }
    sock = null;
  }

  // Só restaura uma vez por processo: a pasta já está em disco nas reconexões,
  // e sobrescrevê-la no meio de uma sessão viva corrompe as chaves do Signal.
  if (!restaurou) {
    restaurou = true;
    await restaurarSessao();
    /* Avisa que esta instância é a dona. A velha descobre no próximo
     * `guardarSessao` e se recolhe, em vez de brigar pela conexão. */
    await assumirSessao();
  }

  const { state, saveCreds } = await useMultiFileAuthState(config.pastaSessao);
  sock = makeWASocket({
    /* Chaves com cache em memória, como no sistema que não cai.
     *
     * Sem isto, cada operação do Signal vai ao disco — e são muitas por
     * minuto numa conversa ativa. O disco do plano free é lento, o event
     * loop do Node trava esperando, e conexão travada vira timeout: o 408
     * que derrubava o número de três em três minutos.
     *
     * Documentação do sistema de referência, seção 3.9. */
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger),
    },
    logger,
    /* `version` NAO e informado, de proposito.
     *
     * A documentacao oficial do Baileys e explicita: "Keep the default, which
     * was tested with your Baileys version." A versao empacotada e a que foi
     * testada com a 7.3.1 que usamos.
     *
     * Nos consultavamos `fetchLatestBaileysVersion()` a cada abertura, o que
     * punha uma chamada de rede no caminho da conexao em troca de uma versao
     * que ninguem testou com esta biblioteca. Ontem eu pus um prazo de 5s
     * nessa consulta; hoje, lendo a doc oficial, a consulta inteira saiu.
     *
     * Se a versao empacotada ficar velha, o proprio WhatsApp avisa: vem como
     * `loginFailure` com `kind: "client-outdated"`, tratado em
     * src/login-falhou.ts. Melhor ser avisado do que adivinhar. */
    printQRInTerminal: false,
    // o navegador anunciado aparece no aparelho do dono, em "dispositivos conectados"
    browser: ["MSV Joias CRM", "Chrome", "1.0.0"],
    syncFullHistory: false,
    markOnlineOnConnect: false, // não rouba as notificações do celular
  });

  sock.ev.on("creds.update", async () => {
    await saveCreds();
    /* Agendada, não imediata.
     *
     * `creds.update` dispara muitas vezes durante uma conversa, e cada
     * cópia lê a pasta inteira e manda ao CRM. Fazendo isso a cada evento,
     * o processo passa mais tempo copiando do que conversando — e o
     * WhatsApp desiste por timeout.
     *
     * Documentação do sistema de referência, seção 3.3: "no máximo uma a
     * cada 20 segundos". */
    agendarCopia();
  });

  sock.ev.on("connection.update", async (u) => {
    /* O WhatsApp recusou o login.
     *
     * Vem num update proprio, logo antes do `close`. Precisa ser lido ANTES
     * de tudo, porque a reacao a um banimento e parar -- e a reconexao
     * automatica dispararia no `close` que vem em seguida. */
    /* O bloqueio de envios da conta, quando o WhatsApp informa. */
    const trava = (u as { reachoutTimeLock?: { isActive?: boolean; timeEnforcementEnds?: unknown; enforcementType?: unknown } }).reachoutTimeLock;
    if (trava) {
      bloqueioDaConta = {
        ativo: trava.isActive === true,
        ate: trava.timeEnforcementEnds ? String(trava.timeEnforcementEnds) : null,
        tipo: trava.enforcementType ? String(trava.enforcementType) : null,
      };
      if (bloqueioDaConta.ativo) {
        console.warn(`[sessao] o WhatsApp bloqueou os ENVIOS desta conta ate ${bloqueioDaConta.ate ?? "sem prazo informado"}`);
      }
    }

    const recusa = (u as { loginFailure?: LoginFalhou }).loginFailure;
    if (recusa) {
      const reacao = reagirAoLoginFalhou(recusa, new Date());
      console.error("[sessao] o WhatsApp recusou o login:", reacao.motivo);

      if (reacao.acao === "esperar") {
        punidoAte = reacao.ate.getTime();
        motivoDaPunicao = reacao.motivo;
      } else if (reacao.acao === "parar") {
        /* Sem prazo: fica proibido ate alguem resolver no celular e pedir o
         * QR de novo. A tela mostra o motivo. */
        punidoAte = Number.MAX_SAFE_INTEGER;
        motivoDaPunicao = reacao.motivo;
      }

      if (reacao.avisar) {
        pararVigiaDoQr();
        mudar("erro", reacao.motivo);
        /* "deslogado" e o aviso mais forte que temos: ele chega ao CRM e
         * aparece no diagnostico. Recusa de login precisa chegar a uma
         * pessoa -- nenhuma trava de codigo desbloqueia uma conta. */
        void alertar({ tipo: "deslogado", status: "erro", motivo: reacao.motivo });
      }
    }

    if (u.qr) {
      qrAtual = await QRCode.toDataURL(u.qr, { margin: 1, width: 320 });
      /* Entrega a quem já está com a tela aberta esperando, em vez de
       * deixar o próximo ciclo de 3 segundos descobrir sozinho. */
      esperaDoQr.entregar(qrAtual);
      qrEm = Date.now();
      mudar("aguardando_qr", "Leia o QR Code para parear o número.");
      armarVigiaDoQr();
    }

    if (u.connection === "open") {
      limparQr();
      conectadoEm = Date.now();
      ultimoCodigo = null;
      seguidasDoCodigo = 0;
      pararVigiaDoQr();
      tentativas = 0;
      tentativasNaHora = 0;
      inicioDaJanela = Date.now();
      numeroPareado = digitosDoJid(sock?.user?.id ?? "") || numeroPareado;
      mudar("conectado");
      await guardarSessao();
      /* Assina a presenca das conversas ativas assim que a sessao abre.
       *
       * O `presenceSubscribe` so acontecia quando chegava mensagem nova --
       * e se ninguem escreve, nunca se assina e nunca se sabe a presenca de
       * ninguem. A tela ficava em "sem informacao" para sempre, o que
       * parecia defeito e era so falta de pedido. */
      /* Pergunta o bloqueio assim que conecta.
       *
       * O evento so chega quando algo muda; quem reconecta depois de uma
       * restricao precisa PERGUNTAR. E a diferenca entre saber e supor. */
      void (async () => {
        try {
          const r = await (sock as unknown as {
            fetchAccountReachoutTimelock?: () => Promise<{ isActive?: boolean; timeEnforcementEnds?: unknown; enforcementType?: unknown }>;
          }).fetchAccountReachoutTimelock?.();
          if (r) {
            bloqueioDaConta = {
              ativo: r.isActive === true,
              ate: r.timeEnforcementEnds ? String(r.timeEnforcementEnds) : null,
              tipo: r.enforcementType ? String(r.enforcementType) : null,
            };
            console.log(`[sessao] bloqueio de envios da conta: ${bloqueioDaConta.ativo ? `ATIVO ate ${bloqueioDaConta.ate}` : "nenhum"}`);
          }
        } catch (erro) {
          // versao da biblioteca sem esse metodo, ou o WhatsApp recusou a consulta
          console.warn("[sessao] nao deu para consultar o bloqueio da conta:", String(erro).slice(0, 100));
        }
      })();

      void assinarConversasAtivas();

      if (!copiaPeriodica) {
        // cópia periódica: as chaves do Signal mudam durante a conversa, e a
        // cópia só de `creds.update` ficaria defasada
        copiaPeriodica = setInterval(() => { void guardarSessao(); }, 5 * 60 * 1000);
      }
    }

    if (u.connection === "close") {
      const codigo = (u.lastDisconnect?.error as Boom | undefined)?.output?.statusCode ?? null;

      /* Quantas vezes seguidas ESTE mesmo código veio sem a conexão abrir.
       *
       * Importa porque "aparelho removido" uma vez, em meio a uma
       * instabilidade, não é a mesma coisa que duas vezes seguidas. */
      seguidasDoCodigo = codigo === ultimoCodigo ? seguidasDoCodigo + 1 : 1;
      ultimoCodigo = codigo;

      const decisao = decidirQueda(codigo, seguidasDoCodigo);
      ultimaDecisao = decisao;

      /* 515 não é queda: é o que o WhatsApp manda LOGO DEPOIS de parear o
       * QR com sucesso, pedindo que a sessão reinicie. */
      if (decisao === "reabrir") {
        mudar("conectando", "Pareado. Reiniciando a sessão.", codigo);
        setTimeout(() => { void iniciar(); }, 500);
        return;
      }

      /* 440: outra conexão assumiu. Reconectar é o que mantém o loop vivo. */
      if (decisao === "substituida") {
        marcarComoSubstituida();
        mudar("desconectado", "Outra conexão assumiu esta sessão.", codigo);
        return;
      }

      if (decisao === "recusada") {
        mudar("erro", "O WhatsApp recusou esta conta. Não vou insistir.", codigo);
        await alertar({ tipo: "queda", status: "erro", motivo: "conta recusada", codigo });
        return;
      }

      if (decisao === "apagar") {
        /* Só aqui a sessão morre de verdade. Antes disso, insistir é melhor
         * do que obrigar alguém a pegar o celular e ler um QR Code. */
        await apagarSessao();
        limparQr();
        restaurou = false;
        seguidasDoCodigo = 0;
        mudar("desconectado", "Sessão encerrada. É preciso parear de novo.", codigo);
        await alertar({ tipo: "deslogado", status: "desconectado", motivo: null, codigo });
        setTimeout(() => { void iniciar(); }, 3_000);
        return;
      }

      /* Conexão que durou poucos segundos não conta como sucesso.
       *
       * `tentativas` zerava toda vez que a conexão abria, mesmo durando dois
       * segundos -- então a espera voltava para 4s e o loop ficava rápido,
       * batendo no WhatsApp sem parar. Agora só se firmou de verdade se
       * durou mais que o limite abaixo. */
      const FIRMOU_MS = 30_000;
      if (conectadoEm !== null && Date.now() - conectadoEm < FIRMOU_MS) {
        tentativas += 1; // a de agora, mais a que foi perdoada ao abrir
      }
      conectadoEm = null;

      tentativas += 1;

      /* Sem sessão e sem ninguém na tela, parar de insistir.
       *
       * Este foi o defeito que custou um número. Em "aguardando_qr" não há
       * sessão nenhuma: o socket fica parado esperando alguém ler o código,
       * expira com 408, e esta linha reconectava — abrindo conexão nova a
       * cada três minutos, DEZESSEIS POR HORA, vinte e quatro horas por dia,
       * para um QR que ninguém ia ler. Para o WhatsApp, um número que se
       * conecta e cai centenas de vezes por dia é robô, e foi assim que a
       * Meta restringiu a conta em 29/12/2026.
       *
       * Quando alguém abrir a tela e pedir o QR, `marcarPedidoDeQr` reinicia
       * na hora. Até lá, silêncio. */
      /* `restaurou` NÃO serve para saber se há sessão: ele vira true na
       * primeira tentativa de restaurar, mesmo quando não havia nada para
       * restaurar. Usei ele aqui e a trava não barrou nada — o loop
       * continuou igual depois de publicada.
       *
       * Quem diz a verdade é o estado: em "aguardando_qr" o WhatsApp está
       * pedindo o código, e pedir código é a prova de que não há sessão. */
      const semSessao = status === "aguardando_qr";
      if (semSessao && !alguemEsperaOQr()) {
        mudar("desconectado", "Sem sessão e ninguém na tela. Espero alguém pedir o QR Code.", codigo);
        return;
      }

      /* Teto de tentativas por hora, independente de tudo o mais.
       *
       * A espera que dobra chega a 60s e para de crescer. Sessenta segundos
       * entre tentativas, sem teto, ainda é sessenta conexões por hora — e
       * nenhum aparelho de verdade faz isso. Passando do teto, a espera vai
       * para quinze minutos até a hora virar. */
      const agora = Date.now();
      if (agora - inicioDaJanela > 60 * 60_000) { inicioDaJanela = agora; tentativasNaHora = 0; }
      tentativasNaHora += 1;

      const demais = tentativasNaHora > MAXIMO_DE_TENTATIVAS_POR_HORA;
      const espera = demais ? 15 * 60_000 : esperaDaQueda(tentativas);

      mudar(
        "desconectado",
        demais
          ? `Caiu ${tentativasNaHora} vezes nesta hora. Esperando 15 min para não parecer robô.`
          : `Conexão caiu (código ${codigo ?? "?"}). Nova tentativa em ${Math.round(espera / 1000)}s.`,
        codigo,
      );
      setTimeout(() => { void iniciar(); }, espera);
    }
  });

  /* Presenca de verdade, do WhatsApp.
   *
   * O "visto por ultimo" da tela era deduzido da ultima mensagem: quem
   * escreveu as 14h aparecia como "visto as 14h", mesmo tendo aberto o
   * WhatsApp as 20h sem escrever nada.
   *
   * So chega de quem PERMITE: a pessoa pode esconder isso nas configuracoes
   * de privacidade dela, e nesse caso nunca recebemos evento nenhum. Quem
   * consome precisa saber a diferenca entre "nao sei" e "sumido".
   */
  sock.ev.on("presence.update", async ({ id, presences }) => {
    const telefone = digitosDoJid(id);
    if (!telefone) return;

    for (const [, p] of Object.entries(presences ?? {})) {
      const estado = (p as { lastKnownPresence?: string })?.lastKnownPresence;
      if (!estado) continue;
      await entregarPresenca(telefone, estado);
      break; // conversa de uma pessoa so tem uma presenca que importa
    }
  });

  sock.ev.on("messages.update", (atualizacoes) => {
    /* Na corrente tambem: o aviso de "lida" nao pode chegar ao CRM antes da
     * mensagem a que ele se refere, senao nao acha o que atualizar. */
    void emOrdem(async () => {
      await entregarRecibos(recibosDe(atualizacoes as never));
    });
  });

  sock.ev.on("messages.upsert", ({ messages, type }) => {
    if (type !== "notify") return; // "append" é histórico, não mensagem nova

    /* Pedir presenca de quem escreveu.
     *
     * Sem `presenceSubscribe` o WhatsApp nao manda evento de presenca
     * nenhum -- a assinatura e por contato, nao global. Fazer aqui cobre
     * exatamente quem importa: quem esta conversando com a loja. */
    for (const m of messages) {
      const de = m.key?.remoteJid;
      if (de && !m.key?.fromMe) {
        void sock?.presenceSubscribe(de).catch(() => { /* a pessoa pode ter escondido */ });
      }
    }

    void emOrdem(async () => {
      const normalizadas = [];
      for (const m of messages) {
        const telefone = await resolverTelefone(m.key.remoteJid ?? "");
        const pronta = normalizar(m, telefone);
        if (pronta) normalizadas.push(pronta);
      }
      await entregarAoCrm(normalizadas);

      /* O anexo fica FORA da corrente, de proposito.
       *
       * A mensagem ja esta entregue; o arquivo e colado nela depois, pelo
       * externalId. Baixar dentro da corrente faria um video de 10 MB segurar
       * a mensagem seguinte de outro cliente -- e a ordem que importa e a das
       * mensagens, nao a dos downloads. */
      void baixarAnexos(messages, normalizadas);
    });
  });
}

/**
 * Baixa os anexos e cola em cada mensagem ja entregue.
 *
 * Roda depois e por fora: primeiro a mensagem aparece na tela, depois o
 * arquivo chega. Baixar antes faria o atendente esperar o video para ver que
 * chegou mensagem -- e se o download falhasse, perderia as duas coisas.
 */
async function baixarAnexos(messages: WAMessage[], normalizadas: MensagemRecebida[]): Promise<void> {
  for (const m of messages) {
    const pronta = normalizadas.find((n) => n.externalId === m.key.id);
    if (!pronta || pronta.tipo === "text") continue;

    const conteudo = await baixarAnexo(m, pronta.tipo);
    if (!conteudo) continue;

    await guardarNoCrm(pronta.externalId, {
      tipo: pronta.tipo,
      mime: pronta.midiaMime ?? "application/octet-stream",
      nome: nomeDoArquivo(m),
      bytes: conteudo.length,
    }, conteudo);
  }
}

/**
 * Descobre o telefone por trás de um LID.
 *
 * O WhatsApp identifica contatos por LID (`@lid`); o Baileys guarda o mapa
 * LID -> telefone enquanto a sessão vive. Sem esta conversão, o CRM grava o
 * LID como se fosse telefone — e aí o cliente não casa com cadastro nenhum.
 *
 * Devolve null quando não dá para resolver: quem chama decide descartar.
 */
async function resolverTelefone(jid: string): Promise<string | null> {
  if (!jid) return null;
  if (!ehLid(jid)) return digitosDoJid(jid) || null;

  try {
    const mapa = (sock as unknown as {
      signalRepository?: { lidMapping?: { getPNForLID?: (lid: string) => Promise<string | null> } };
    })?.signalRepository?.lidMapping;
    const pn = await mapa?.getPNForLID?.(jid);
    if (pn && !ehLid(pn)) return digitosDoJid(pn) || null;
  } catch (erro) {
    console.warn("[sessao] não consegui resolver o LID:", String(erro).slice(0, 100));
  }
  return null;
}

/** Nome original do documento, quando houver. */
function nomeDoArquivo(m: WAMessage): string | null {
  return m.message?.documentMessage?.fileName ?? null;
}

/** Encerra sem apagar a sessão: usado no desligamento do processo. */
export async function encerrar(): Promise<void> {
  /* Espera as mensagens que estao sendo tratadas AGORA.
   *
   * O Render manda SIGTERM a cada publicacao. Sem esta espera, a mensagem que
   * estava no meio do caminho morre com o processo: o cliente mandou, o
   * WhatsApp entregou ao gateway, e ela nunca chegou ao CRM.
   *
   * Tres segundos de teto, porque o Render nao espera para sempre -- e uma
   * entrega que esta repetindo ha minutos nao pode segurar o desligamento. */
  if (corrente.pendentes > 0) {
    console.log(`[sessao] esperando ${corrente.pendentes} evento(s) em tratamento`);
    await Promise.race([
      corrente.esperar(),
      new Promise((ok) => setTimeout(ok, 3_000)),
    ]);
  }

  /* A cópia agendada vira cópia agora: desligar com ela pendente perderia
   * as chaves dos últimos vinte segundos. */
  cancelarCopiaAgendada();
  if (copiaPeriodica) { clearInterval(copiaPeriodica); copiaPeriodica = null; }
  await guardarSessao();
  try { sock?.end(undefined); } catch { /* já estava fechado */ }
  sock = null;
  mudar("desconectado", "Gateway encerrado.");
}

/**
 * Desconecta e apaga a sessão: exige novo QR.
 *
 * Devolve na hora. O que demora — avisar o WhatsApp e apagar a cópia no CRM —
 * acontece depois, em segundo plano.
 *
 * Antes isto era tudo em sequência e a pessoa esperava: `logout()` aguarda
 * resposta do WhatsApp (que pode nunca vir), e o DELETE da cópia tinha 20s de
 * paciência. Somados, davam a demora que apareceu na tela.
 *
 * O que importa para quem clicou já aconteceu quando a função retorna: a
 * sessão local foi solta e o estado mudou. O resto é faxina.
 */
/**
 * Pede ao WhatsApp a presenca de quem conversou com a loja ha pouco.
 *
 * A assinatura e por contato, nao global, e nao sobrevive a reconexao: por
 * isso roda toda vez que a sessao abre. Limitado as conversas recentes
 * porque assinar milhares de contatos de uma vez e o tipo de coisa que o
 * WhatsApp trata como comportamento de robo.
 */
async function assinarConversasAtivas(): Promise<void> {
  try {
    const r = await fetch(`${config.crmUrl}/whatsapp/conversas-ativas`, {
      headers: { authorization: `Bearer ${config.crmToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return;

    const { telefones } = (await r.json()) as { telefones?: string[] };
    /* Não reassina quem já foi assinado há pouco.
     *
     * A assinatura vale alguns minutos no WhatsApp, e nós refazíamos TODAS
     * a cada conexão. Com as dezesseis reconexões por hora de 29/12, isso
     * deu cerca de oitocentas chamadas por hora ao WhatsApp — sozinho, já é
     * motivo para olharem o número como automação.
     *
     * O sistema de referência guarda cinco minutos por contato. */
    const lista = (telefones ?? [])
      .filter((t) => Date.now() - (assinadosEm.get(t) ?? 0) > VALIDADE_DA_ASSINATURA_MS)
      .slice(0, 12);

    if (lista.length === 0) {
      console.log("[sessao] presenças já assinadas há pouco; nada a refazer");
      return;
    }

    /* O endereço vem do WhatsApp, não é montado aqui.
     *
     * Assinar `numero@s.whatsapp.net` com o nono dígito errado assina um
     * contato que não existe: nunca chega presença nenhuma, e a tela fica
     * em "sem informação" para sempre, parecendo defeito. */
    const enderecos = await enderecosNoWhatsApp(lista);

    for (const jid of enderecos) {
      if (!jid) continue;
      await sock?.presenceSubscribe(jid).catch(() => { /* pode estar escondido */ });
      assinadosEm.set(jid.split("@")[0] ?? jid, Date.now());
      // 700ms, o mesmo respiro do sistema de referencia: rajada parece robo
      await new Promise((ok) => setTimeout(ok, 700));
    }
    console.log(`[sessao] presenca assinada de ${(telefones ?? []).length} conversas`);
  } catch (erro) {
    console.warn("[sessao] nao consegui assinar presencas:", String(erro).slice(0, 120));
  }
}

/** Conta ao CRM a presenca que o WhatsApp informou. */
async function entregarPresenca(telefone: string, estado: string): Promise<void> {
  await fetch(`${config.crmUrl}/whatsapp/presenca`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${config.crmToken}` },
    body: JSON.stringify({ telefone, estado }),
    signal: AbortSignal.timeout(8_000),
  }).catch(() => { /* presenca e enfeite: nao pode derrubar a sessao */ });
}

export function desconectar(): void {
  const anterior = sock;
  sock = null;
  limparQr();
  pararVigiaDoQr();
  restaurou = false;
  mudar("desconectado", "Desconectado pelo painel.");

  void (async () => {
    // 4s de paciência: sem isso, um WhatsApp que não responde segura o
    // processo até o timeout da biblioteca
    await Promise.race([
      anterior?.logout().catch(() => {}) ?? Promise.resolve(),
      new Promise((ok) => setTimeout(ok, 4_000)),
    ]);
    try { anterior?.end(undefined); } catch { /* já fechado */ }
    await apagarSessao();
    // só então reabre, pedindo QR novo
    void iniciar();
  })();
}

/**
 * Foto de perfil do contato.
 *
 * A URL que o WhatsApp devolve EXPIRA — está na documentação do sistema que
 * já roda, e foi uma das armadilhas que mais custaram lá. Por isso o gateway
 * devolve os BYTES: quem chama guarda o arquivo, não o endereço.
 *
 * 404 quando o número não tem foto ou esconde na privacidade. Não é defeito:
 * é escolha de quem está do outro lado, e a tela precisa saber a diferença.
 */
export async function fotoDoContato(
  telefone: string, grande = false,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const s = sock;
  if (!s) return null;

  const jid = await enderecoNoWhatsApp(telefone);
  if (!jid) return null;

  try {
    const url = await s.profilePictureUrl(jid, grande ? "image" : "preview");
    if (!url) {
      console.log(`[foto] ${jid} não tem foto ou escondeu na privacidade`);
      return null;
    }

    const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;

    return {
      bytes: new Uint8Array(await r.arrayBuffer()),
      mime: r.headers.get("content-type") || "image/jpeg",
    };
  } catch (erro) {
    /* Antes este catch engolia tudo em silêncio, e "sem foto" ficava
     * indistinguível de "deu erro". Quem olhava a tela via o mesmo círculo
     * com a letra, sem jeito de saber qual dos dois era. */
    console.log(`[foto] ${jid}: ${(erro as Error).message}`);
    return null;
  }
}

/**
 * O endereço com que o contato existe no WhatsApp.
 *
 * Não dá para montar `numero@s.whatsapp.net` e torcer. Muitos celulares
 * brasileiros estão no WhatsApp SEM o nono dígito, e muitos cadastros
 * guardam COM. Perguntar pelo endereço errado devolve "não tem foto", que é
 * indistinguível de um contato que de fato não tem — foi o que aconteceu
 * aqui com um número de 12 dígitos.
 *
 * Quem sabe o endereço certo é o WhatsApp, e `onWhatsApp` responde isso.
 * A resposta fica guardada: é uma consulta à rede do WhatsApp, e repeti-la a
 * cada abertura de conversa é pedir para ser bloqueado.
 */
const enderecosConhecidos = new Map<string, string | null>();

export async function enderecoNoWhatsApp(telefone: string): Promise<string | null> {
  const [um] = await enderecosNoWhatsApp([telefone]);
  return um ?? null;
}

/**
 * Os endereços de vários contatos de uma vez.
 *
 * Em lote de propósito: assinar a presença de 50 conversas com 50 perguntas
 * separadas é uma rajada, e rajada parece robô. O `onWhatsApp` aceita a
 * lista inteira numa chamada só.
 */
export async function enderecosNoWhatsApp(telefones: string[]): Promise<Array<string | null>> {
  const numeros = telefones.map((t) => String(t).replace(/\D/g, ""));
  const faltando = [...new Set(numeros.filter((n) => n && !enderecosConhecidos.has(n)))];

  const s = sock;
  if (s && faltando.length > 0) {
    try {
      const achados = await s.onWhatsApp(...faltando);
      const porNumero = new Map<string, string>();
      for (const a of achados ?? []) {
        if (!a?.exists || !a.jid) continue;
        /* A resposta pode vir com o endereço corrigido (com ou sem o nono
         * dígito), então guarda sob os dois: o que perguntamos e o que veio. */
        const respondido = a.jid.split("@")[0] ?? "";
        porNumero.set(respondido, a.jid);
        const perguntado = faltando.find((n) => mesmoNumero(n, respondido));
        if (perguntado) porNumero.set(perguntado, a.jid);
      }
      for (const n of faltando) {
        guardarEndereco(n, porNumero.get(n) ?? null);
        if (!porNumero.get(n)) console.log(`[whatsapp] ${n} não está no WhatsApp`);
      }
    } catch (erro) {
      /* Falha de rede não é resposta: não guarda nada, para tentar depois. */
      console.log(`[whatsapp] não consegui perguntar os endereços: ${(erro as Error).message}`);
      return numeros.map((n) => (n ? `${n}@s.whatsapp.net` : null));
    }
  }

  return numeros.map((n) => (n ? (enderecosConhecidos.get(n) ?? (s ? null : `${n}@s.whatsapp.net`)) : null));
}

/**
 * Dois números são o mesmo contato ignorando o nono dígito.
 *
 * Só vale para o Brasil: em outros países um dígito a mais é outra pessoa.
 */
function mesmoNumero(a: string, b: string): boolean {
  if (a === b) return true;
  if (!a.startsWith("55") || !b.startsWith("55")) return false;
  const tira9 = (n: string) => {
    const ddd = n.slice(2, 4);
    const resto = n.slice(4);
    return resto.length === 9 && resto.startsWith("9") ? `55${ddd}${resto.slice(1)}` : n;
  };
  return tira9(a) === tira9(b);
}

/** Guarda o endereço, mantendo o cache em no máximo 500. */
function guardarEndereco(numero: string, jid: string | null): void {
  if (enderecosConhecidos.size >= 500) {
    enderecosConhecidos.delete(enderecosConhecidos.keys().next().value!);
  }
  enderecosConhecidos.set(numero, jid);
}
