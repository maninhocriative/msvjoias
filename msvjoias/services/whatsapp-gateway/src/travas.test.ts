import { beforeEach, describe, expect, it } from "vitest";
import { estadoDoRitmo, podeEnviar, registrarEnvio, registrarFalha, zerarRitmo } from "./ritmo";
import { conferirSpintax, girar } from "./spintax";
import { jidDe, tempoDigitando } from "./sender";
import { ehQuedaDeConexao } from "./fila";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

/**
 * Estas travas sao o que separa "sistema funcionando" de "numero bloqueado".
 * Cada caso aqui corresponde a um jeito conhecido de queimar o numero.
 */

beforeEach(() => zerarRitmo());

describe("ritmo", () => {
  it("deixa a primeira mensagem sair na hora", () => {
    expect(podeEnviar().pode).toBe(true);
  });

  it("segura a segunda mensagem: rajada e o que mais queima numero", () => {
    const t = Date.now();
    registrarEnvio(t);
    const v = podeEnviar(t + 1000);
    expect(v.pode).toBe(false);
    if (!v.pode) expect(v.motivo).toContain("Intervalo");
  });

  it("libera depois do intervalo maximo", () => {
    const t = Date.now();
    registrarEnvio(t);
    // 70s e o teto da faixa sorteada
    expect(podeEnviar(t + 71_000).pode).toBe(true);
  });

  it("respeita o teto por hora", () => {
    const t = Date.now();
    for (let i = 0; i < 30; i += 1) registrarEnvio(t - 60_000 * i);
    const v = podeEnviar(t + 80_000);
    expect(v.pode).toBe(false);
    if (!v.pode) expect(v.motivo).toContain("por hora");
  });

  it("para por uma hora depois de 3 falhas seguidas", () => {
    const t = Date.now();
    registrarFalha(t);
    registrarFalha(t);
    expect(podeEnviar(t + 100_000).pode).toBe(true); // 2 falhas ainda passa
    registrarFalha(t);
    const v = podeEnviar(t + 100_000);
    expect(v.pode).toBe(false);
    if (!v.pode) expect(v.motivo).toContain("falhas seguidas");
  });

  it("um envio bem-sucedido zera as falhas", () => {
    const t = Date.now();
    registrarFalha(t);
    registrarFalha(t);
    registrarEnvio(t);
    expect(estadoDoRitmo(t).falhas_seguidas).toBe(0);
  });

  it("conta o que saiu, para a tela poder mostrar", () => {
    const t = Date.now();
    registrarEnvio(t - 1000);
    registrarEnvio(t - 2000);
    const e = estadoDoRitmo(t);
    expect(e.na_hora).toBe(2);
    expect(e.no_dia).toBe(2);
  });
});

describe("spintax", () => {
  it("escolhe uma das opcoes", () => {
    expect(girar("{Oi|Olá|Bom dia}, tudo bem?", () => 0)).toBe("Oi, tudo bem?");
    expect(girar("{Oi|Olá|Bom dia}, tudo bem?", () => 0.99)).toBe("Bom dia, tudo bem?");
  });

  it("resolve spintax aninhado", () => {
    expect(girar("{Oi|{Olá|Opa}}!", () => 0.99)).toBe("Opa!");
  });

  it("deixa em paz chave que nao e spintax", () => {
    expect(girar("use {nome} aqui")).toBe("use {nome} aqui");
  });

  it("RECUSA numero dentro de spintax: preco sorteado seria desastre", () => {
    const problemas = conferirSpintax("Sai por R$ {100|200}");
    expect(problemas.length).toBeGreaterThan(0);
    expect(problemas[0]).toContain("número");
  });

  it("recusa opcao vazia e chave desbalanceada", () => {
    expect(conferirSpintax("{Oi|}").length).toBeGreaterThan(0);
    expect(conferirSpintax("{Oi|Olá").some((p) => p.includes("desbalanceadas"))).toBe(true);
  });

  it("aceita variacao normal de saudacao", () => {
    expect(conferirSpintax("{Oi|Olá|Bom dia}! Como posso ajudar?")).toEqual([]);
  });
});

describe("digitando", () => {
  it("cresce com o texto, dentro do piso e do teto", () => {
    expect(tempoDigitando("oi", () => 0.5)).toBeGreaterThanOrEqual(1_800);
    expect(tempoDigitando("x".repeat(1000), () => 0.5)).toBeLessThanOrEqual(9_000);
    expect(tempoDigitando("x".repeat(100), () => 0.5)).toBeGreaterThan(tempoDigitando("oi", () => 0.5));
  });

  it("varia: tempo cravado e padrao facil de detectar", () => {
    const curto = tempoDigitando("x".repeat(100), () => 0);
    const longo = tempoDigitando("x".repeat(100), () => 1);
    expect(longo).toBeGreaterThan(curto);
  });
});

describe("endereco do WhatsApp", () => {
  it("monta o jid a partir do telefone", () => {
    expect(jidDe("5592991234567")).toBe("5592991234567@s.whatsapp.net");
    expect(jidDe("(92) 99123-4567 ")).toBe("92991234567@s.whatsapp.net");
  });

  it("NAO adivinha pais: isso ja mandou mensagem para a pessoa errada", () => {
    // 11 digitos sem DDI continuam 11 digitos; quem poe o 55 e o CRM
    expect(jidDe("92991234567")).toBe("92991234567@s.whatsapp.net");
  });

  it("recusa numero curto ou longo demais", () => {
    expect(() => jidDe("123")).toThrow(/inválido/i);
    expect(() => jidDe("1".repeat(20))).toThrow(/inválido/i);
  });
});

/**
 * O pareamento que parecia falhar.
 *
 * O código 515 é o que o WhatsApp manda LOGO DEPOIS de o QR ser lido com
 * sucesso: "pareou, agora reinicie a sessão". Tratá-lo como queda fazia duas
 * coisas ruins de uma vez — contava tentativa, então a espera subia até 60
 * segundos, e durante essa espera nenhum QR novo era gerado. Quem estava com
 * o celular na mão via o código vencer e concluía que não tinha funcionado,
 * quando na verdade tinha.
 */
describe("reinicio depois do pareamento", () => {
  const sessao = fs.readFileSync(path.join(aqui, "session.ts"), "utf8");

  it("515 reinicia na hora, sem contar tentativa", () => {
    /* A decisao agora vem da tabela em quedas.ts, que tem teste proprio.
     * Aqui so conferimos que a sessao a consulta e obedece. */
    expect(sessao).toContain("decidirQueda(codigo, seguidasDoCodigo)");
    const trecho = sessao.slice(sessao.indexOf('decisao === "reabrir"'));
    const ateORetorno = trecho.slice(0, trecho.indexOf("return;"));
    expect(ateORetorno).not.toContain("tentativas += 1");
    expect(ateORetorno).toContain("500");
  });

  it("o mesmo codigo repetido e contado", () => {
    // "aparelho removido" uma vez, em instabilidade, nao e o mesmo que duas
    expect(sessao).toContain("seguidasDoCodigo = codigo === ultimoCodigo ? seguidasDoCodigo + 1 : 1");
  });

  it("conectar de verdade zera o contador", () => {
    const aoAbrir = sessao.slice(sessao.indexOf('u.connection === "open"'));
    expect(aoAbrir.slice(0, 300)).toContain("seguidasDoCodigo = 0");
  });

  it("a espera crescente continua valendo para queda de verdade", () => {
    expect(sessao).toContain("tentativas += 1");
    expect(sessao).toContain("esperaDaTentativa()");
  });

  it("o QR guarda quando nasceu", () => {
    expect(sessao).toContain("qrEm = Date.now()");
    expect(sessao).toContain("getQrIdadeMs");
  });

  it("conectar limpa a idade junto com o QR", () => {
    /* Idade sobrando faria a tela calcular o tempo de um código que não
     * existe. Quem apaga agora é `limparQr()`, que some com os TRÊS lugares
     * de uma vez -- a variável, a idade e a fila de espera, que antes ficava
     * guardando o código morto. Que ele apague a idade está provado em
     * pareamento.test.ts, no caso "limparQr apaga os três lugares". */
    const aoAbrir = sessao.slice(sessao.indexOf('u.connection === "open"'));
    expect(aoAbrir.slice(0, 200)).toContain("limparQr()");
  });
});

/**
 * O QR que morria sem substituto.
 *
 * O Baileys gera alguns códigos e desiste. Quando desistia, o estado
 * continuava "aguardando_qr" com um código já vencido — e quem estava com o
 * celular na mão apontava a câmera para um código morto, sem erro nenhum na
 * tela que explicasse. Medi em produção: o código entregue tinha 16 segundos
 * de vida, e 4 segundos depois estava vencido, sem outro nascer.
 */
describe("o QR na tela esta sempre vivo", () => {
  const sessao = fs.readFileSync(path.join(aqui, "session.ts"), "utf8");

  it("ha um vigia que reinicia quando o codigo vence", () => {
    expect(sessao).toContain("armarVigiaDoQr");
    expect(sessao).toContain("VALIDADE_DO_QR_MS");
  });

  it("a validade e menor que a vida do codigo no WhatsApp", () => {
    const m = sessao.match(/VALIDADE_DO_QR_MS = ([\d_]+)/);
    const ms = Number((m?.[1] ?? "0").replace(/_/g, ""));
    // o codigo do WhatsApp vive ~20s; esperar mais do que isso e tarde
    expect(ms).toBeGreaterThan(0);
    expect(ms).toBeLessThanOrEqual(30_000);
  });

  it("reiniciar por QR vencido nao conta como falha", () => {
    const trecho = sessao.slice(sessao.indexOf("function armarVigiaDoQr"));
    const corpo = trecho.slice(0, trecho.indexOf("export async function iniciar"));
    expect(corpo).not.toContain("tentativas += 1");
  });

  it("o vigia para quando conecta e quando desconecta", () => {
    const aoAbrir = sessao.slice(sessao.indexOf('u.connection === "open"'));
    expect(aoAbrir.slice(0, 220)).toContain("pararVigiaDoQr()");
    expect(sessao).toContain("pararVigiaDoQr();\n  restaurou = false;");
  });
});

/**
 * Pausa de proteção: para o perigo certo.
 *
 * A pausa de uma hora depois de três falhas existe para um perigo
 * específico: o WhatsApp recusando as mensagens, que é o aviso que vem antes
 * do número ser bloqueado. Insistir ali queima o número.
 *
 * Mas o gateway cair não diz nada sobre como o WhatsApp vê o número. No
 * primeiro teste de card a conexão oscilou, as três tentativas falharam com
 * "WhatsApp desconectado", e o envio ficou pausado por uma hora — com o
 * número perfeitamente saudável. A trava estava protegendo do que não era
 * ameaça e parando a loja.
 */
describe("queda de conexao nao e recusa do WhatsApp", () => {
  it("reconhece as quedas conhecidas", () => {
    for (const motivo of [
      "WhatsApp desconectado. Leia o QR Code no API Hub.",
      "Connection Closed",
      "socket hang up",
      "request timed out",
      "ECONNRESET",
      "fetch failed",
    ]) {
      expect(ehQuedaDeConexao(motivo)).toBe(true);
    }
  });

  it("recusa de verdade continua contando", () => {
    // na duvida, erra para o lado seguro: trata como recusa
    for (const motivo of [
      "rate-overlimit",
      "forbidden: number not allowed",
      "bad request: invalid jid",
      "erro desconhecido",
    ]) {
      expect(ehQuedaDeConexao(motivo)).toBe(false);
    }
  });

  it("a fila so chama registrarFalha quando nao e queda", () => {
    const fila = fs.readFileSync(path.join(aqui, "fila.ts"), "utf8");
    const trecho = fila.slice(fila.indexOf("} catch (erro) {"));
    const ateOFim = trecho.slice(0, trecho.indexOf("avisarResultado(pendente.id, false"));
    expect(ateOFim).toContain("if (ehQuedaDeConexao(motivo))");
    expect(ateOFim).toContain("} else {\n        registrarFalha();");
  });

  it("o CRM fica sabendo da falha de qualquer jeito", () => {
    // nao contar para a pausa nao e o mesmo que esconder: a mensagem
    // continua marcada como nao enviada
    const fila = fs.readFileSync(path.join(aqui, "fila.ts"), "utf8");
    expect(fila).toContain("await avisarResultado(pendente.id, false, motivo);");
  });
});

/**
 * O diagnóstico é para problema.
 *
 * "WhatsApp reconectado" ia para a lista de erros abertos e apareceu 52
 * vezes numa tarde: a tela de problemas virou uma lista de "o sistema se
 * recuperou sozinho". Quando tudo é erro, nada é erro, e a queda de verdade
 * fica escondida no meio da boa notícia repetida.
 */
describe("boa noticia nao entra como erro", () => {
  const alerta = fs.readFileSync(path.join(aqui, "alerta.ts"), "utf8");

  it("recuperacao nao vai para o diagnostico", () => {
    expect(alerta).toContain("const BOA_NOTICIA");
    expect(alerta).toContain('BOA_NOTICIA.has(aviso.tipo)');
  });

  it("queda, deslogado e precisa_qr continuam indo", () => {
    // sao os que exigem alguem fazer alguma coisa
    const set = alerta.slice(alerta.indexOf("const BOA_NOTICIA"), alerta.indexOf("export async function alertar"));
    for (const tipo of ["queda", "deslogado", "precisa_qr"]) {
      expect(set).not.toContain(`"${tipo}"`);
    }
  });

  it("a boa noticia continua no log e no webhook", () => {
    // tirar do diagnostico nao e esconder de quem acompanha a conexao
    expect(alerta).toContain("console.log(`[alerta] ${texto}`)");
    const trecho = alerta.slice(alerta.indexOf("if (BOA_NOTICIA.has"));
    expect(trecho.slice(0, 200)).toContain("avisarWebhook");
  });
});

/**
 * O loop de código 440.
 *
 * No dia em que o chip da ACIUM foi pareado, a conexão caía a cada 4
 * segundos, sem parar. A causa: cada queda agendava `iniciar()`, que criava
 * um socket novo POR CIMA do antigo — e o antigo continua vivo, porque o
 * Baileys tenta reconectar sozinho. Duas conexões com as mesmas credenciais
 * fazem o WhatsApp derrubar uma com "Connection Replaced" (440), o que
 * agenda outra reconexão, que abre um terceiro socket.
 *
 * O loop se alimentava sozinho e nunca estabilizava.
 */
describe("reconexao nao abre socket por cima de socket", () => {
  const sessao = fs.readFileSync(path.join(aqui, "session.ts"), "utf8");

  it("fecha o anterior antes de abrir outro", () => {
    const abrir = sessao.slice(sessao.indexOf("async function abrirDeVerdade"));
    const ateOMakeSocket = abrir.slice(0, abrir.indexOf("makeWASocket"));
    expect(ateOMakeSocket).toContain("sock.end(undefined)");
    expect(ateOMakeSocket).toContain("sock = null");
  });

  it("tira os ouvintes do socket morto", () => {
    /* Sem isso os eventos do socket antigo continuam chegando e mexendo no
     * estado de quem está vivo. */
    const abrir = sessao.slice(sessao.indexOf("async function abrirDeVerdade"));
    const ateOMakeSocket = abrir.slice(0, abrir.indexOf("makeWASocket"));
    expect(ateOMakeSocket).toContain('removeAllListeners("connection.update")');
    expect(ateOMakeSocket).toContain('removeAllListeners("creds.update")');
  });

  it("conexao de poucos segundos nao zera a espera", () => {
    /* `tentativas` zerava toda vez que a conexão abria, mesmo durando dois
     * segundos — a espera voltava para 4s e o gateway batia no WhatsApp sem
     * parar. */
    expect(sessao).toContain("FIRMOU_MS");
    expect(sessao).toContain("conectadoEm");
  });

  it("a espera continua crescendo entre tentativas", () => {
    expect(sessao).toContain("esperaDaTentativa()");
    expect(sessao).toContain("Math.min(60_000");
  });
});

/**
 * Duas instâncias brigando pela sessão.
 *
 * Está na documentação do sistema que já roda, e faltava aqui: "quando uma
 * conexão nova assume a sessão, a antiga marca substituída e para de
 * gravar. Sem isso, o deploy novo e o velho sobrescreveriam a sessão um do
 * outro e os dois cairiam."
 *
 * O Render mantém a instância velha no ar enquanto a nova sobe. As duas
 * conectam com as MESMAS credenciais; o WhatsApp derruba uma com 440, que
 * agenda reconexão, que derruba a outra. Era por isso que a queda voltava
 * depois de cada deploy.
 */
/** O corpo inteiro de uma função, até o `}` na coluna zero. */
function corpoDe(texto: string, assinatura: string): string {
  const inicio = texto.indexOf(assinatura);
  if (inicio < 0) throw new Error(`nao achei: ${assinatura}`);
  const fim = texto.indexOf("\n}", inicio);
  return texto.slice(inicio, fim < 0 ? undefined : fim);
}

describe("so uma instancia e dona da sessao", () => {
  const backup = fs.readFileSync(path.join(aqui, "auth-backup.ts"), "utf8");
  const sessao = fs.readFileSync(path.join(aqui, "session.ts"), "utf8");

  it("cada instancia se identifica", () => {
    expect(backup).toContain("const ESTA_INSTANCIA");
    expect(backup).toContain("instancia: ESTA_INSTANCIA");
  });

  it("a instancia nova assume ao subir", () => {
    expect(backup).toContain("export async function assumirSessao");
    expect(sessao).toContain("await assumirSessao()");
  });

  it("409 do CRM faz a velha se recolher", () => {
    expect(backup).toContain("resposta.status === 409");
    expect(backup).toContain("marcarComoSubstituida()");
  });

  it("instancia substituida para de gravar", () => {
    const fn = backup.slice(backup.indexOf("export async function guardarSessao"));
    expect(fn.slice(0, 300)).toContain("if (fuiSubstituida) return");
  });

  it("instancia substituida para de RECONECTAR", () => {
    /* Só parar de gravar não basta: enquanto ela reconectar, continua
     * derrubando a instância nova com 440.
     *
     * O corte vai até o fim do corpo da função, e não a 400 caracteres: a
     * trava de punição entrou antes desta e empurrou a linha para fora da
     * janela, quebrando um teste sem que a garantia tivesse mudado. */
    const fn = corpoDe(sessao, "export async function iniciar");
    expect(fn).toContain("souAInstanciaAtual()");
  });

  it("numero punido pelo WhatsApp nao tenta reconectar", () => {
    /* A documentação oficial do Baileys avisa que `loginFailure` NÃO muda a
     * política de reconexão dela. Sem esta trava, o gateway insistiria num
     * número recém-banido — o jeito mais rápido de uma restrição temporária
     * virar permanente. */
    const fn = corpoDe(sessao, "export async function iniciar");
    expect(fn).toContain("punicaoAtiva()");
    // e tem de vir ANTES de abrir qualquer coisa
    expect(fn.indexOf("punicaoAtiva()")).toBeLessThan(fn.indexOf("abrirDeVerdade"));
  });

  it("ser substituida nao volta atras", () => {
    // se voltasse, a velha retomaria a briga ao primeiro erro de rede
    expect(backup).toContain("if (fuiSubstituida) return;\n  fuiSubstituida = true;");
  });
});
