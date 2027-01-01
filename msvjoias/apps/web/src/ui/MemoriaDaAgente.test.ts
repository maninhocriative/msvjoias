import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const mem = soCodigo(fs.readFileSync(path.join(aqui, "MemoriaDaAgente.tsx"), "utf8"));

/**
 * Os dois defeitos que deixaram o sistema lento em 01/01, os dois meus.
 */
describe("a autorização não pode ser perdida", () => {
  it("usa o apiFetch do sistema, que põe o Bearer", () => {
    /* Eu tinha trocado por um fetch cru para pôr o cabeçalho da senha, e
     * perdi a autenticação junto: este sistema manda Bearer do Supabase,
     * não cookie. A tela passou a receber 401 e ficava rodando. */
    expect(mem).toContain("apiFetch(`${API_URL}");
  });

  it("não usa fetch cru em lugar nenhum", () => {
    expect(mem).not.toMatch(/(?<!api)\bfetch\(`\$\{API_URL\}/);
  });

  it("não insiste quando falha", () => {
    /* Três tentativas com espera deixam a tela rodando por segundos quando
     * a falha é de autorização, que não melhora tentando de novo. */
    expect(mem).toContain("retry: 1");
  });

  it("a senha vai no cabeçalho, junto do Bearer", () => {
    expect(mem).toContain('headers.set("x-senha-particular", senhaDaSessao)');
  });
});

describe("a lista não remonta a cada tecla", () => {
  it("o Item é componente de módulo, não declarado dentro do render", () => {
    /* Declarado dentro, ele ganha identidade nova a cada render e o React
     * desmonta e remonta a lista inteira a cada tecla digitada. */
    const ondeItem = mem.indexOf("function Item(");
    const ondeComponente = mem.indexOf("export function MemoriaDaAgente");
    expect(ondeItem).toBeGreaterThan(-1);
    expect(ondeItem).toBeLessThan(ondeComponente);
  });

  it("o Item recebe o estado pronto, não o calcula", () => {
    expect(mem).toContain("aberto: boolean; onAbrir: () => void;");
  });
});

describe("a senha não fica guardada", () => {
  it("vive só na aba aberta, nunca em localStorage", () => {
    expect(mem).toContain("let senhaDaSessao");
    expect(mem).not.toContain("localStorage");
    expect(mem).not.toContain("sessionStorage");
  });
});

/**
 * Criar a senha. Sem esta tela, a gaveta ficava aberta para sempre, porque
 * a única forma de definir uma senha era pelo banco.
 */
describe("criar e trocar a senha", () => {
  it("avisa quando não há senha, em vez de ficar aberto em silêncio", () => {
    /* Trancar antes de ele escolher uma o deixaria de fora da própria
     * memória, mas deixar aberto sem avisar é pior. */
    expect(mem).toContain("!d.particular.trancada && !criandoSenha");
    expect(mem).toContain("qualquer um com o");
  });

  it("trocar exige a senha de agora", () => {
    expect(mem).toContain("d.particular.trancada ? { atual } : {}");
  });

  it("confere se as duas são iguais antes de mandar", () => {
    expect(mem).toContain('if (nova !== repetida)');
  });

  it("avisa que senha esquecida não volta", () => {
    /* Sem este aviso, ele tranca e descobre o problema no pior momento. */
    expect(mem).toContain("não há como recuperar");
  });

  it("quem acabou de criar já fica com a gaveta aberta", () => {
    /* Pedir para ele digitar de novo o que acabou de escrever é ruído. */
    expect(mem).toContain("senhaDaSessao = n;");
  });

  it("diz o que a senha tranca e o que não tranca", () => {
    expect(mem).toContain("O resto da memória continua");
  });
});
