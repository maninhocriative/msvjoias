import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * A tela de Usuários tem uma cópia da tabela de papéis.
 *
 * Isso já fez a tela mentir sobre acesso: ela mostrava um módulo que o
 * servidor recusava. Enquanto houver duas listas, este teste garante que
 * elas digam a mesma coisa — quem mudar uma e esquecer a outra descobre
 * aqui, e não quando alguém perde acesso sem entender por quê.
 */
function papeisDe(arquivo: string, abre: string): Record<string, string[]> {
  const texto = readFileSync(new URL(arquivo, import.meta.url), "utf8");
  const bloco = texto.slice(texto.indexOf(abre));
  const fim = bloco.indexOf("};");
  const corpo = bloco.slice(0, fim);

  const papeis: Record<string, string[]> = {};
  for (const linha of corpo.split("\n")) {
    const m = linha.match(/^\s*(\w+):\s*\[([^\]]*)\]/);
    if (!m) continue;
    papeis[m[1]!] = [...m[2]!.matchAll(/"([a-z_]+)"/g)].map((x) => x[1]!);
  }
  return papeis;
}

describe("papéis: servidor e tela dizem o mesmo", () => {
  const servidor = papeisDe("./auth.ts", "const rolePermissions");
  const tela = papeisDe("../../../web/src/ui/UserManagementView.tsx", "const PADRAO");

  it("os dois arquivos foram lidos", () => {
    expect(Object.keys(servidor).length).toBeGreaterThan(3);
    expect(Object.keys(tela).length).toBeGreaterThan(3);
  });

  for (const papel of ["admin", "gerente", "gestor", "vendedor"]) {
    it(`${papel} tem os mesmos módulos nos dois lados`, () => {
      expect([...(tela[papel] ?? [])].sort()).toEqual([...(servidor[papel] ?? [])].sort());
    });
  }

  it("só administrador vê Agentes IA", () => {
    /* Quem edita a persona e as memórias decide o que a loja promete ao
     * cliente, em nome dela, sem ninguém no meio. */
    expect(servidor.admin).toContain("agents");
    expect(servidor.gerente).not.toContain("agents");
    expect(servidor.gestor).not.toContain("agents");
    expect(servidor.vendedor).not.toContain("agents");
  });

  it("Configurações continua só do master: é onde ficam os segredos", () => {
    expect(servidor.admin).not.toContain("settings");
    expect(servidor.gerente).not.toContain("settings");
  });
});
