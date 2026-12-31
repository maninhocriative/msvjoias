import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decidirQueda, esperaDaQueda } from "./quedas";

/**
 * A decisão por código de queda custou a sessão do número da loja.
 *
 * Em 29/12, durante uma instabilidade, veio um 401 ("aparelho removido").
 * O gateway apagava a sessão na primeira vez — e foi preciso parear de
 * novo, com o celular na mão. A documentação do sistema que já roda diz
 * para apagar só na segunda vez seguida.
 *
 * A regra de fundo: apagar a sessão é a ÚLTIMA coisa, porque é a única que
 * obriga alguém a ir buscar o celular.
 */
describe("o que fazer em cada queda", () => {
  it("515 e reinicio pedido, nao falha", () => {
    // vem logo depois de parear o QR com sucesso
    expect(decidirQueda(515, 1)).toBe("reabrir");
    expect(decidirQueda(515, 9)).toBe("reabrir");
  });

  it("440 e outra conexao: parar, nunca reconectar", () => {
    /* Reconectar aqui é o que mantém o loop vivo: a nova derruba esta,
     * esta derruba a nova, sem fim. */
    expect(decidirQueda(440, 1)).toBe("substituida");
  });

  it("403 e conta recusada: parar e avisar", () => {
    expect(decidirQueda(403, 1)).toBe("recusada");
  });

  it("401 tenta uma vez antes de apagar", () => {
    // foi este o caso que custou a sessão
    expect(decidirQueda(401, 1)).toBe("tentar");
    expect(decidirQueda(401, 2)).toBe("apagar");
  });

  it("500 NUNCA apaga a sessao, por mais que se repita", () => {
    /* Mudou em 31/12 depois de ler a documentacao oficial do Baileys, que e
     * explicita sobre o 500 (badSession): "An error at WhatsApp. The session
     * is not broken" -- e manda reconectar com espera crescente.
     *
     * Antes apagavamos na sexta vez seguida, trocando um problema do lado
     * deles por um pareamento manual do nosso. */
    for (const n of [1, 5, 6, 50, 999]) expect(decidirQueda(500, n)).toBe("tentar");
  });

  it("queda de rede nunca apaga, por mais que se repita", () => {
    // 408 connectionLost, 428 connectionClosed, 503 unavailableService
    for (const codigo of [408, 428, 503]) {
      for (const n of [1, 6, 999]) expect(decidirQueda(codigo, n), String(codigo)).toBe("tentar");
    }
  });

  it("411 PARA: nem reconectar nem apagar resolvem desencontro de dispositivo", () => {
    /* A doc oficial lista o 411 (multideviceMismatch) junto de 401, 403 e 440
     * como "parar, porque precisa de uma pessoa". Antes nos apagavamos a
     * sessao na sexta vez, o que nao resolve e ainda exige parear de novo. */
    for (const n of [1, 6, 99]) expect(decidirQueda(411, n)).toBe("recusada");
  });

  it("codigo desconhecido tenta de novo, nunca apaga", () => {
    for (const codigo of [null, undefined, 0, 999, 418]) {
      expect(decidirQueda(codigo, 99), String(codigo)).toBe("tentar");
    }
  });

  it("instabilidade comum so tenta de novo", () => {
    for (const codigo of [408, 428, 503, 500 - 1]) {
      expect(decidirQueda(codigo, 20)).toBe("tentar");
    }
  });

  it("sem codigo, tenta de novo", () => {
    // não saber o motivo não é razão para apagar a sessão
    expect(decidirQueda(null, 50)).toBe("tentar");
    expect(decidirQueda(undefined, 50)).toBe("tentar");
  });
});

describe("espera entre tentativas", () => {
  it("dobra a cada vez", () => {
    expect(esperaDaQueda(0)).toBe(2_000);
    expect(esperaDaQueda(1)).toBe(4_000);
    expect(esperaDaQueda(2)).toBe(8_000);
  });

  it("para de crescer em um minuto", () => {
    // sem teto, uma noite de instabilidade deixaria a espera em horas
    expect(esperaDaQueda(30)).toBe(60_000);
  });
});

describe("espera antes de avisar", () => {
  it("o render inicia com node direto, senão o SIGTERM não chega", () => {
    const yaml = readFileSync(new URL("../render.yaml", import.meta.url), "utf8");
    expect(yaml).toContain("startCommand: node dist/index.js");
    expect(yaml).not.toContain("startCommand: npm start");
  });

  it("o aviso de queda espera três minutos", () => {
    const fonte = readFileSync(new URL("./alerta.ts", import.meta.url), "utf8");
    expect(fonte).toContain("ESPERA_DO_AVISO_MS = 3 * 60 * 1000");
  });

  it("só 'conectado' cancela o aviso; 'conectando' não", () => {
    const fonte = readFileSync(new URL("./session.ts", import.meta.url), "utf8");
    /* A linha que cancela precisa testar "conectado", não "conectando":
     * se uma sequência de tentativas zerasse o relógio, o aviso nunca sairia. */
    expect(fonte).toContain('if (novo === "conectado") cancelarAvisoDeQueda();');
    expect(fonte).not.toContain('if (novo === "conectando") cancelarAvisoDeQueda();');
  });

  it("a queda marca o aviso em vez de disparar na hora", () => {
    const fonte = readFileSync(new URL("./session.ts", import.meta.url), "utf8");
    expect(fonte).toContain('marcarAvisoDeQueda({ tipo: "queda"');
    expect(fonte).not.toContain('void alertar({ tipo: "queda"');
  });
});

describe("rota de saúde", () => {
  /* O Anexo A da documentação decide manter ou desfazer uma publicação por
   * estes três campos. Sem eles, "publicado" é confundido com "funcionando". */
  it("devolve versão, conectado e conectadoHa", () => {
    const fonte = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    const rota = fonte.slice(fonte.indexOf('app.get("/saude"'), fonte.indexOf('app.get("/status"'));
    expect(rota).toContain("versao:");
    expect(rota).toContain("conectado:");
    expect(rota).toContain("conectadoHa:");
  });

  it("não revela o número pareado", () => {
    const fonte = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    const rota = fonte.slice(fonte.indexOf('app.get("/saude"'), fonte.indexOf('app.get("/status"'));
    expect(rota).not.toContain("numeroPareado");
    expect(rota).not.toMatch(/telefone/i);
  });

  it("conectadoHa é null quando não está conectado", () => {
    const fonte = readFileSync(new URL("./session.ts", import.meta.url), "utf8");
    expect(fonte).toContain('status === "conectado" && conectadoEm !== null');
  });
});

describe("QR só enquanto alguém espera", () => {
  const sessao = () => readFileSync(new URL("./session.ts", import.meta.url), "utf8");

  it("o vigia para quando ninguém está na tela", () => {
    expect(sessao()).toContain("if (!alguemEsperaOQr()) {");
  });

  it("um minuto é a janela de quem espera", () => {
    expect(sessao()).toContain("ESPERANDO_O_QR_MS = 60_000");
  });

  it("voltar à tela com código vencido reinicia na hora", () => {
    const f = sessao();
    const fn = f.slice(f.indexOf("export function marcarPedidoDeQr"), f.indexOf("const alguemEsperaOQr"));
    expect(fn).toContain("void iniciar();");
  });

  it("a rota do QR marca o pedido antes de responder", () => {
    const idx = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    const rota = idx.slice(idx.indexOf('app.get("/qr"'), idx.indexOf('app.get("/foto'));
    /* A ordem importa mais agora: a espera só termina se o gateway tiver
     * sido acordado. Marcar o pedido DEPOIS de esperar faria todo pedido
     * estourar o prazo de 12s e voltar sem código. */
    expect(rota.indexOf("marcarPedidoDeQr()")).toBeLessThan(rota.indexOf("esperarPeloQr("));
  });
});

describe("endereço do contato no WhatsApp", () => {
  const sessao = () => readFileSync(new URL("./session.ts", import.meta.url), "utf8");

  it("não monta o endereço na mão: pergunta ao WhatsApp", () => {
    const f = sessao();
    const fn = f.slice(f.indexOf("export async function fotoDoContato"), f.indexOf("export async function enderecoNoWhatsApp"));
    /* Montar `numero@s.whatsapp.net` erra sempre que o cadastro e o WhatsApp
     * discordam sobre o nono dígito — e o erro aparece como "sem foto". */
    expect(fn).toContain("await enderecoNoWhatsApp(telefone)");
    expect(fn).not.toMatch(/`\$\{telefone[^`]*@s\.whatsapp\.net`/);
  });

  it("guarda a resposta, para não perguntar a cada abertura de conversa", () => {
    expect(sessao()).toContain("enderecosConhecidos.set(numero, jid)");
  });

  it("pergunta em lote, porque rajada parece robô", () => {
    const f = sessao();
    /* 50 conversas davam 50 perguntas seguidas ao WhatsApp. O onWhatsApp
     * aceita a lista inteira numa chamada só. */
    expect(f).toContain("s.onWhatsApp(...faltando)");
  });

  it("falha de rede não vira resposta guardada", () => {
    const f = sessao();
    const fn = f.slice(f.indexOf("export async function enderecosNoWhatsApp"));
    const catchBlock = fn.slice(fn.indexOf("} catch (erro) {"), fn.indexOf("return numeros.map"));
    /* Guardar "não existe" por causa de uma falha de rede silencia o contato
     * para sempre: o cache responderia null em toda tentativa seguinte. */
    expect(catchBlock).not.toContain("guardarEndereco");
    expect(catchBlock).not.toContain("enderecosConhecidos.set");
  });

  it("a presença assina o endereço que o WhatsApp confirmou", () => {
    const f = sessao();
    /* Assinar o endereço montado na mão assina um contato que não existe:
     * nunca chega presença e a tela fica em "sem informação" para sempre. */
    expect(f).toContain("const enderecos = await enderecosNoWhatsApp(lista)");
  });

  it("o cache não cresce sem limite", () => {
    expect(sessao()).toContain("enderecosConhecidos.size >= 500");
  });

  it("'sem foto' deixou de ser indistinguível de 'deu erro'", () => {
    const f = sessao();
    const fn = f.slice(f.indexOf("export async function fotoDoContato"), f.indexOf("export async function enderecoNoWhatsApp"));
    expect(fn).toContain("[foto]");
  });
});

describe("saída do processo", () => {
  const idx = () => readFileSync(new URL("./index.ts", import.meta.url), "utf8");

  it("defeito não tratado também entrega a fila antes de sair", () => {
    const f = idx();
    /* Sem isto o Node encerra na hora: a mensagem que acabou de chegar se
     * perde e a sessão fica defasada, pedindo QR no próximo deploy. */
    expect(f).toContain('process.on("uncaughtException"');
    expect(f).toContain('process.on("unhandledRejection"');
  });

  it("depois de um defeito desconhecido o processo sai, não segue rodando", () => {
    const f = idx();
    const fn = f.slice(f.indexOf("function sair("), f.indexOf("for (const sinal of"));
    expect(fn).toContain("process.exit(codigo)");
  });

  it("um segundo defeito durante a saída não recomeça tudo", () => {
    expect(idx()).toContain("if (saindo) return;");
  });

  it("se algo prender a saída, sai mesmo assim", () => {
    const f = idx();
    const fn = f.slice(f.indexOf("function sair("), f.indexOf("for (const sinal of"));
    expect(fn).toContain("setTimeout(() => process.exit(codigo), 25_000)");
    /* `unref` para este relógio não segurar o processo quando tudo der certo. */
    expect(fn).toContain("desistir.unref?.()");
  });

  it("sair nunca desloga: isso removeria o aparelho do celular", () => {
    const f = idx();
    const fn = f.slice(f.indexOf("function sair("), f.indexOf("for (const sinal of"));
    expect(fn).not.toMatch(/logout/i);
  });
});

describe("não parecer robô para o WhatsApp", () => {
  const sessao = () => readFileSync(new URL("./session.ts", import.meta.url), "utf8");

  /**
   * Em 29/12/2026 o gateway reconectou 16 vezes por hora, 24h por dia, para
   * um QR que ninguém ia ler — e a Meta restringiu o número. Cada teste aqui
   * guarda uma das travas que faltaram.
   */
  it("sem sessão e sem ninguém na tela, para de tentar", () => {
    /* `restaurou` nao serve: vira true na primeira tentativa, mesmo sem
     * haver sessao. Quem diz a verdade e o estado. */
    expect(sessao()).toContain("const semSessao = status === \"aguardando_qr\"");
    expect(sessao()).toContain("if (semSessao && !alguemEsperaOQr())");
    expect(sessao()).not.toContain("if (!restaurou && !alguemEsperaOQr())");
  });

  it("e nessa hora NÃO agenda outra tentativa", () => {
    const f = sessao();
    const i = f.indexOf("if (semSessao && !alguemEsperaOQr())");
    const bloco = f.slice(i, i + 260);
    expect(bloco).toContain("return;");
    expect(bloco).not.toContain("setTimeout");
  });

  it("tem teto de tentativas por hora", () => {
    const f = sessao();
    expect(f).toMatch(/MAXIMO_DE_TENTATIVAS_POR_HORA = \d+/);
    const teto = Number(f.match(/MAXIMO_DE_TENTATIVAS_POR_HORA = (\d+)/)![1]);
    /* Nenhum celular de verdade reconecta dez vezes por hora. */
    expect(teto).toBeLessThanOrEqual(12);
  });

  it("passando do teto, a espera vira minutos, não segundos", () => {
    const f = sessao();
    expect(f).toContain("15 * 60_000");
  });

  it("conexão que firma zera a contagem da hora", () => {
    /* Senão um dia ruim de manhã silenciaria o gateway à tarde. */
    const f = sessao();
    const aoConectar = f.slice(f.indexOf('u.connection === "open"'), f.indexOf('mudar("conectado")'));
    expect(aoConectar).toContain("tentativasNaHora = 0");
  });

  it("quem pede o QR na tela destrava na hora", () => {
    /* A trava não pode virar um gateway que nunca mais conecta. */
    const f = sessao();
    const fn = f.slice(f.indexOf("export function marcarPedidoDeQr"), f.indexOf("const alguemEsperaOQr"));
    expect(fn).toContain("void iniciar()");
  });
});

describe("o que a documentação do sistema estável manda", () => {
  const sessao = () => readFileSync(new URL("./session.ts", import.meta.url), "utf8");

  /**
   * Três diferenças entre o nosso gateway e o que roda estável há meses,
   * achadas comparando o código dos dois. Cada uma, sozinha, explica parte
   * dos 408 constantes de 29/12/2026.
   */
  it("usa cache em memória para as chaves do Signal", () => {
    /* Sem isto, cada operação do Signal vai ao disco — muitas por minuto
     * numa conversa ativa. Disco lento trava o event loop, e conexão
     * travada vira timeout: o 408. Documentação, seção 3.9. */
    expect(sessao()).toContain("makeCacheableSignalKeyStore(state.keys");
  });

  it("agenda a cópia da sessão em vez de copiar a cada evento", () => {
    /* `creds.update` dispara muitas vezes por conversa, e cada cópia lê a
     * pasta inteira e manda ao CRM. A cada evento, o processo passa mais
     * tempo copiando do que conversando. Documentação, seção 3.3: "no
     * máximo uma a cada 20 segundos". */
    const f = sessao();
    expect(f).toContain("INTERVALO_DA_COPIA_MS = 20_000");

    const noCreds = f.slice(f.indexOf('sock.ev.on("creds.update"'), f.indexOf('sock.ev.on("connection.update"'));
    expect(noCreds).toContain("agendarCopia()");
    expect(noCreds).not.toContain("await guardarSessao()");
  });

  it("não reassina presença de quem já foi assinado há pouco", () => {
    /* Reassinávamos todas a cada conexão: com as 16 reconexões por hora de
     * 29/12, cerca de 800 chamadas por hora ao WhatsApp. */
    const f = sessao();
    expect(f).toContain("VALIDADE_DA_ASSINATURA_MS");
    expect(f).toContain("assinadosEm");
  });

  it("a cópia pendente não se perde ao desligar", () => {
    /* Desligar com cópia agendada perderia as chaves dos últimos 20s —
     * e aí o próximo deploy pediria QR. */
    const f = sessao();
    const encerrar = f.slice(f.indexOf("export async function encerrar"), f.indexOf("export function desconectar"));
    expect(encerrar).toContain("cancelarCopiaAgendada()");
  });
});
