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

  it("o passe vai no cabeçalho, junto do Bearer", () => {
    expect(mem).toContain('headers.set("x-passe-particular", passeDaSessao)');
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

describe("a senha dele nunca fica guardada", () => {
  /**
   * Pedido em 01/01: *"a senha vai ser a mesma do sistema que eu uso como
   * admin para mim entrar"*. O servidor não lê essa senha; pergunta ao
   * Supabase se é dele e devolve um PASSE curto.
   *
   * O que a tela guarda é o passe, nunca a senha.
   */
  it("guarda o PASSE, não a senha, e só na aba aberta", () => {
    expect(mem).toContain("let passeDaSessao");
    expect(mem).not.toContain("senhaDaSessao");
    expect(mem).not.toContain("localStorage");
    expect(mem).not.toContain("sessionStorage");
  });

  it("a senha digitada é limpa assim que vira passe", () => {
    expect(mem).toContain("passeDaSessao = passe;");
    expect(mem).toContain('setSenha("");');
  });

  /* Antes, sem senha criada, a gaveta ficava ABERTA -- e ele nunca criou
   * uma, então o diário esteve aberto esse tempo todo. */
  it("não existe mais o caso de gaveta aberta por falta de senha", () => {
    expect(mem).not.toContain("criandoSenha");
    expect(mem).not.toContain("definirSenha");
    expect(mem).not.toContain("não há como recuperar");
  });

  it("a tela diz QUAL senha é, senão ele tenta adivinhar", () => {
    expect(mem).toContain("sua senha do sistema");
  });

  it("dá para fechar a gaveta na hora, sem esperar vencer", () => {
    expect(mem).toContain("Fechar agora");
    expect(mem).toContain('method: "DELETE"');
  });
});
