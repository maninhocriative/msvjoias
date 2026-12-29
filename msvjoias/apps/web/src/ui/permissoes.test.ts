import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * A tela de usuários não pode mentir sobre quem pode o quê.
 *
 * O servidor resolve o acesso assim: vale o padrão do papel, a menos que
 * exista uma exceção explícita para aquele módulo. Um `permissions` vazio
 * não quer dizer "não pode nada" — quer dizer "segue o papel".
 *
 * A tela mostrava o objeto cru: alguém com acesso a cinco módulos aparecia
 * sem nenhum. Ligar um módulo achando que está dando acesso novo, ou tirar
 * alguém do sistema achando que já estava fora, começa com uma tela que
 * mente sobre o estado.
 */
const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const tela = fs.readFileSync(path.join(aqui, "UserManagementView.tsx"), "utf8");
const auth = fs.readFileSync(
  path.join(aqui, "..", "..", "..", "api", "src", "middleware", "auth.ts"),
  "utf8",
);

/** Lê um mapa `papel: [modulos]` de um trecho de código. */
function lerPapeis(fonte: string, inicio: string): Record<string, string[]> {
  const i = fonte.indexOf(inicio);
  const trecho = fonte.slice(i, fonte.indexOf("};", i));
  const mapa: Record<string, string[]> = {};
  for (const linha of trecho.split("\n")) {
    const m = linha.match(/^\s*(\w+):\s*\[(.*)\],?\s*$/);
    if (!m) continue;
    mapa[m[1]] = m[2].split(",").map((s) => s.trim().replace(/["']/g, "")).filter(Boolean);
  }
  return mapa;
}

describe("a tela e o servidor concordam sobre os papeis", () => {
  const doServidor = lerPapeis(auth, "const rolePermissions");
  const daTela = lerPapeis(tela, "const PADRAO");

  it("os papeis sao os mesmos dos dois lados", () => {
    const naTela = Object.keys(daTela).filter((p) => p !== "master_admin").sort();
    const noServidor = Object.keys(doServidor).filter((p) => p !== "master_admin").sort();
    expect(naTela).toEqual(noServidor);
  });

  it("cada papel tem os mesmos modulos dos dois lados", () => {
    for (const papel of Object.keys(doServidor)) {
      if (papel === "master_admin") continue; // os dois usam "tudo"
      expect({ papel, modulos: [...(daTela[papel] ?? [])].sort() })
        .toEqual({ papel, modulos: [...doServidor[papel]].sort() });
    }
  });

  it("admin nao ve Configuracoes nem Usuarios", () => {
    /* O API Hub guarda as chaves de Cloudflare, Supabase, WhatsApp e
     * pagamento: quem as alcança alcança o sistema todo. */
    expect(doServidor.admin).not.toContain("settings");
    expect(doServidor.admin).not.toContain("users");
    expect(daTela.admin).not.toContain("settings");
    expect(daTela.admin).not.toContain("users");
  });
});

describe("o modal mostra o acesso efetivo", () => {
  it("permissions vazio cai no padrao do papel", () => {
    expect(tela).toContain('typeof excecoes[chave] === "boolean" ? excecoes[chave] : doPapel.includes(chave)');
  });

  it("marca o que foge do padrao do papel", () => {
    // para dar para saber se o acesso veio do cargo ou de uma exceção
    expect(tela).toContain("a mais que o papel");
    expect(tela).toContain("a menos que o papel");
  });

  it("trocar o papel reescreve os modulos", () => {
    /* Quem vira gerente espera ganhar o que gerente tem; manter a lista
     * antiga deixaria papel e acesso discordando. */
    expect(tela).toContain("function trocarPapel");
    expect(tela).toContain("setModulos(Object.fromEntries((PADRAO[novo]");
  });
});
