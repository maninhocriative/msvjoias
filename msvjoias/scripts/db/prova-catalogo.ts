/** Prova o cenario real do cliente contra o D1, sem agente nenhum no meio. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { interpretarPedido, montarConsulta, planejarCards, resumoPorMaterial, equilibrarPorMaterial, limiteDeBusca } from "../../packages/shared/src/index";

const RAIZ = resolve(import.meta.dirname, "../..");
const env: Record<string, string> = {};
for (const l of readFileSync(resolve(RAIZ, ".secrets/production.env"), "utf8").split(/\r?\n/)) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].replace(/^"|"$/g, "");
}

async function d1(sql: string, params: unknown[]) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/5ce001e4338854dda510f0df5001d1c1/d1/database/${env.CLOUDFLARE_D1_DATABASE_ID}/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ sql, params }),
  });
  const j: any = await r.json();
  if (!j.success) throw new Error(JSON.stringify(j.errors));
  return j.result[0].results ?? [];
}

const cenarios: Array<{ nome: string; msg: string; ctx?: any }> = [
  { nome: "1. cliente abre pedindo alianca", msg: "oi, quero ver aliança" },
  { nome: "2. cliente diz o orcamento", msg: "eu quero até R$500", ctx: { category: "aliancas" } },
  { nome: "3. cliente diz so 'dourado' (categoria vem do contexto)", msg: "dourado", ctx: { category: "aliancas" } },
  { nome: "4. plural: 'douradas'", msg: "quero as douradas", ctx: { category: "aliancas" } },
  { nome: "5. material explicito", msg: "alianca de tungstenio ate 600" },
  { nome: "6. erro de digitacao no material", msg: "tem aliansa de tungsteno?" },
  { nome: "7. pingente de coracao", msg: "tem pingente de coração?" },
  { nome: "8. orcamento impossivel", msg: "alianca ate 20 reais" },
  { nome: "9. mais barata", msg: "qual a aliança mais barata?" },
];

for (const c of cenarios) {
  const f = interpretarPedido(c.msg, c.ctx ?? {});
  const { sql, params } = montarConsulta(f, limiteDeBusca(6, f.material));
  const brutos: any[] = await d1(sql, params);
  const produtos: any[] = equilibrarPorMaterial(brutos, 6, f.material);
  console.log(`\n${c.nome}`);
  console.log(`   cliente: "${c.msg}"`);
  console.log(`   filtros: categoria=${f.category} cor=${f.color} material=${f.material} teto=${f.priceMaxCents ? "R$" + (f.priceMaxCents / 100).toFixed(0) : "-"} ordem=${f.sort ?? "-"}`);
  console.log(`   achou: ${produtos.length} produto(s)`);
  const resumo = resumoPorMaterial(produtos as any, f.priceMaxCents);
  if (resumo) console.log(`   agente diria: "${resumo}"`);
  if (!produtos.length) console.log(`   >> VAZIO, faltando: ${f.faltando.join(", ") || "nada"}`);
  produtos.slice(0, 3).forEach((p) => {
    console.log(`     - ${p.sku} | ${String(p.material ?? "?").padEnd(11)} | ${String(p.color ?? "?").padEnd(8)} | R$${(p.price_cents / 100).toFixed(2)} | img:${p.image_key ? "sim" : "NAO"} | tam:${p.sizes ?? "-"}`);
  });
  if (produtos.length) {
    const plano = planejarCards(produtos as any, { intervalMs: 3000 });
    console.log(`   envio: ${plano.totalCards} cards, 1 a cada ${plano.intervalMs / 1000}s, leva ${plano.duracaoTotalMs / 1000}s no total`);
  }
}
