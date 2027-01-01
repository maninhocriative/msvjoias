import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const tela = soCodigo(fs.readFileSync(path.join(aqui, "AprovacoesView.tsx"), "utf8"));
const app = soCodigo(fs.readFileSync(path.join(aqui, "App.tsx"), "utf8"));

/**
 * "Ela prepara, ele confirma" é a regra central das duas agentes. A prévia e
 * o "sim" já funcionavam pelo WhatsApp; faltava a tela — e prévia que
 * ninguém vê vence calada depois de uma hora.
 */
describe("a fila de aprovações", () => {
  it("mostra a prévia INTEIRA, sem resumir", () => {
    /* Resumir o que vai ser feito é o jeito mais fácil de ele aprovar outra
     * coisa. Por isso <pre> com o texto cru, não um recorte. */
    expect(tela).toContain("{l.previa}");
    expect(tela).not.toMatch(/previa\.slice\(/);
  });

  /* No WhatsApp a prévia vencida some. Aqui ele vê o que deixou passar: é
   * assim que se descobre que a agente prepara coisa que ninguém quer. */
  it("mostra também as que venceram sem resposta", () => {
    expect(tela).toContain("Venceram sem resposta");
    expect(tela).toContain("l.vencida");
  });

  it("não deixa confirmar uma vencida, só descartar", () => {
    expect(tela).toContain("acoes && !l.vencida");
    expect(tela).toContain("Descartar");
  });

  it("olha sozinha de tempos em tempos", () => {
    /* Prévia que chega com ele na tela e só aparece depois de um F5 é
     * prévia que vence à toa. */
    expect(tela).toContain("refetchInterval");
  });

  it("não insiste quando falha", () => {
    expect(tela).toContain("retry: 1");
  });

  it("entra no menu, junto das agentes", () => {
    expect(app).toContain('id: "aprovacoes"');
    expect(app).toContain("<AprovacoesView />");
  });

  /* Permissão separada daria a chance de alguém ver a agente e NÃO ver o
   * que ela quer fazer — o contrário do que a fila existe para garantir. */
  it("quem vê a agente vê o que ela pediu", () => {
    expect(app).toContain('id === "aprovacoes" ? "agents" : id');
  });
});
