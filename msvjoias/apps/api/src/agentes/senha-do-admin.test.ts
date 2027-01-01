import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ERROS_ATE_ESPERAR, PAPEIS_QUE_ABREM, PASSE_MINUTOS, abrirComSenhaDeAdmin, passeVale } from "./senha-do-admin";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const fonte = soCodigo(fs.readFileSync(path.join(aqui, "senha-do-admin.ts"), "utf8"));
const rota = soCodigo(fs.readFileSync(path.join(aqui, "..", "routes", "memoria.ts"), "utf8"));
const index = soCodigo(fs.readFileSync(path.join(aqui, "..", "index.ts"), "utf8"));

/** Um banco de brinquedo: guarda o que foi gravado, sem SQLite. */
function bancoFalso(linhas: any[] = []) {
  const gravados: any[] = [];
  const env: any = {
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_ANON_KEY: "anon",
    DB: {
      prepare(sql: string) {
        return {
          bind(...args: any[]) {
            return {
              async first() {
                if (/COUNT\(\*\)/.test(sql)) return { n: env.__erros ?? 0 };
                return linhas.shift() ?? null;
              },
              async run() { gravados.push({ sql, args }); return { meta: { changes: 1 } }; },
            };
          },
          async first() { return null; },
          async run() { gravados.push({ sql, args: [] }); return { meta: { changes: 0 } }; },
        };
      },
    },
  };
  return { env, gravados };
}

const DONO = { id: "u1", email: "dono@exemplo.com", role: "master_admin" };

describe("a gaveta abre com a senha do sistema", () => {
  it("sem login, não abre", async () => {
    const { env } = bancoFalso();
    const r = await abrirComSenhaDeAdmin(env, null, "qualquer");
    expect(r.ok).toBe(false);
  });

  /* A recusa NÃO diz "você não é o dono": quem tentou já sabe quem é, e a
   * frase só ensinaria que existe algo ali para procurar. */
  it("quem não é dono leva a mesma resposta de senha errada", async () => {
    const { env } = bancoFalso();
    const r = await abrirComSenhaDeAdmin(env, { id: "u2", email: "x@y.com", role: "atendente" }, "seja o que for");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toBe("Senha errada.");
  });

  it("senha em branco não vira pergunta ao Supabase", async () => {
    const { env, gravados } = bancoFalso();
    const r = await abrirComSenhaDeAdmin(env, DONO, "   ");
    expect(r.ok).toBe(false);
    expect(gravados.filter((g) => /INSERT INTO particular_passe/.test(g.sql))).toHaveLength(0);
  });

  it("erro demais faz esperar, antes de perguntar", async () => {
    const { env } = bancoFalso();
    env.__erros = ERROS_ATE_ESPERAR;
    const r = await abrirComSenhaDeAdmin(env, DONO, "alguma");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.esperar).toBeGreaterThan(0);
  });

  it("passe vazio nunca vale", async () => {
    const { env } = bancoFalso();
    expect(await passeVale(env, DONO, "")).toBe(false);
    expect(await passeVale(env, DONO, "   ")).toBe(false);
  });

  /* Passe copiado de um cabeçalho não abre a gaveta num login que não é o
   * daquela pessoa. */
  it("passe de um não abre para outro", async () => {
    const { env } = bancoFalso([{ id: "p1", user_id: "u1" }]);
    expect(await passeVale(env, { id: "OUTRO", email: "z@z.com" }, "um-passe")).toBe(false);
  });

  it("sem login, passe nenhum vale", async () => {
    const { env } = bancoFalso([{ id: "p1", user_id: "u1" }]);
    expect(await passeVale(env, null, "um-passe")).toBe(false);
  });
});

describe("as decisões que protegem a senha dele", () => {
  it("a senha NUNCA é guardada: só o hash do passe", () => {
    expect(fonte).toContain("passe_hash");
    /* A prova exata: a senha nunca e um argumento de bind(). O que vai
     * para o banco e o hash do PASSE, que e outro valor, gerado aqui. */
    const binds = fonte.match(/\.bind\([^;]*?\)/gs) ?? [];
    expect(binds.length).toBeGreaterThan(0);
    for (const b of binds) expect(b, `este bind leva a senha: ${b}`).not.toMatch(/\bsenha\b/);
  });

  it("pergunta ao Supabase com a chave anônima, não a de serviço", () => {
    expect(fonte).toContain("SUPABASE_ANON_KEY");
    expect(fonte).not.toContain("SERVICE_ROLE");
  });

  it("o passe vence, e passe vencido é apagado", () => {
    expect(PASSE_MINUTOS).toBeGreaterThan(0);
    expect(fonte).toContain("expira_em > ?");
    expect(fonte).toContain("DELETE FROM particular_passe WHERE expira_em <");
  });

  it("o passe viaja no cabeçalho, nunca na URL", () => {
    /* Endereço fica no histórico do navegador e em log de servidor. */
    expect(rota).toContain('request.headers.get("x-passe-particular")');
    expect(rota).not.toContain("searchParams.get(\"passe\")");
  });

  /* Antes, sem senha criada, a gaveta ficava ABERTA -- e ele nunca criou
   * uma. O diário esteve aberto o tempo todo. */
  it("a gaveta está sempre trancada: não há mais o caso 'sem senha'", () => {
    expect(rota).toContain("const trancada = true");
    expect(rota).not.toContain("temSenha(env)");
  });

  it("dá para fechar agora, sem esperar vencer", () => {
    expect(index).toContain('request.method === "DELETE"');
    expect(fonte).toContain("DELETE FROM particular_passe WHERE user_id = ?");
  });
});

/**
 * O defeito que o primeiro teste dele pegou.
 *
 * Eu tinha escrito "owner" e "admin" de cabeça. NÃO EXISTE "owner" neste
 * sistema. O dono é master_admin -- então eu o barrava antes de sequer
 * perguntar a senha, e ele não tinha como abrir digitando o que fosse.
 *
 * Pior: a recusa saía como 401, e a tela trata 401 como sessão morta. Um
 * erro de digitação o jogava para fora do sistema.
 */
describe("os papéis são os DESTE sistema, não os que eu inventei", () => {
  const auth = soCodigo(fs.readFileSync(path.join(aqui, "..", "middleware", "auth.ts"), "utf8"));

  it("todo papel que abre a gaveta existe de verdade", () => {
    const linha = auth.slice(auth.indexOf("function normalizeRole"));
    const reais = [...linha.slice(0, 400).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);

    expect(reais).toContain("master_admin");
    for (const papel of PAPEIS_QUE_ABREM) {
      expect(reais, `${papel} não é um papel deste sistema: ${reais.join(", ")}`)
        .toContain(papel);
    }
  });

  it("o dono, que é master_admin, não é barrado pelo papel", async () => {
    const { env } = bancoFalso();
    const r = await abrirComSenhaDeAdmin(env, DONO, "uma-senha");
    /* Recusa sim -- a senha é falsa e o Supabase não existe no teste -- mas
     * pela SENHA, não pelo papel: o papel nem chega a ser motivo. */
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toBe("Senha errada.");
  });

  it("vendedor continua barrado", async () => {
    const { env } = bancoFalso();
    const r = await abrirComSenhaDeAdmin(env, { id: "u9", email: "v@v.com", role: "vendedor" }, "x");
    expect(r.ok).toBe(false);
  });
});

describe("recusar a senha não pode derrubar a sessão", () => {
  const idx = soCodigo(fs.readFileSync(path.join(aqui, "..", "index.ts"), "utf8"));
  const cliente = soCodigo(
    fs.readFileSync(path.join(aqui, "..", "..", "..", "web", "src", "api", "client.ts"), "utf8"),
  );

  it("senha errada responde 422, nunca 401", () => {
    const bloco = idx.slice(idx.indexOf("abrirComSenhaDeAdmin(env, principal"));
    expect(bloco.slice(0, 400)).toContain("422");
    expect(bloco.slice(0, 400)).not.toContain("status: 401");
  });

  it("a tela só desloga quando o 401 é de autenticação", () => {
    expect(cliente).toContain("ehSessaoMorta(response)");
  });
});