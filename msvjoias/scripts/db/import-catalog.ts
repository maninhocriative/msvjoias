/**
 * Importa o catalogo do Supabase para o D1 `msvjoias` e move as imagens
 * do Supabase Storage para o bucket R2 `msvjoias-media`, organizadas por SKU.
 *
 * Idempotente: pode rodar de novo que ele substitui o catalogo inteiro.
 *
 * Uso:
 *   pnpm catalog:import            (seco, so mostra o que faria)
 *   pnpm catalog:import --apply    (grava de verdade)
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { derivarAtributos, normalizeTerm, TERM_SEEDS } from "../../packages/shared/src/catalog/normalize";

const APPLY = process.argv.includes("--apply");
const RAIZ = resolve(import.meta.dirname, "../..");

function lerEnv(): Record<string, string> {
  const txt = readFileSync(resolve(RAIZ, ".secrets/production.env"), "utf8");
  const env: Record<string, string> = {};
  for (const linha of txt.split(/\r?\n/)) {
    const m = linha.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
  return env;
}

const env = lerEnv();
const CF = env.CLOUDFLARE_API_TOKEN;
const ACCOUNT = "5ce001e4338854dda510f0df5001d1c1";
const D1 = env.CLOUDFLARE_D1_DATABASE_ID;
const BUCKET = env.CLOUDFLARE_R2_BUCKET_NAME;
const SB_TOKEN = env.SUPABASE_ACCESS_TOKEN;
const SB_REF = "ahbjwpkpxqqrpvpzmqwa";

const agora = new Date().toISOString();

async function pg<T = any>(query: string): Promise<T[]> {
  const r = await fetch(`https://api.supabase.com/v1/projects/${SB_REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error(`Supabase: ${JSON.stringify(j).slice(0, 300)}`);
  return j as T[];
}

async function d1(sql: string): Promise<any> {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${D1}/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CF}`, "Content-Type": "application/json" },
    body: JSON.stringify({ sql }),
  });
  const j: any = await r.json();
  if (!j.success) throw new Error(`D1: ${JSON.stringify(j.errors).slice(0, 400)}`);
  return j.result[0];
}

const lit = (v: unknown) =>
  v === null || v === undefined || v === "" ? "NULL" : `'${String(v).replace(/'/g, "''")}'`;
const num = (v: unknown) => (v === null || v === undefined || v === "" ? "NULL" : String(Number(v)));

/** reais -> centavos, sem erro de ponto flutuante */
const paraCentavos = (preco: unknown) => Math.round(Number(preco) * 100);

async function enviarParaR2(key: string, body: Buffer, contentType: string) {
  const r = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/r2/buckets/${BUCKET}/objects/${encodeURIComponent(key)}`,
    { method: "PUT", headers: { Authorization: `Bearer ${CF}`, "Content-Type": contentType }, body },
  );
  if (!r.ok) throw new Error(`R2 PUT ${key}: ${r.status} ${await r.text()}`);
}

async function main() {
  console.log(APPLY ? "=== IMPORTACAO REAL ===" : "=== SIMULACAO (use --apply para gravar) ===");

  // ---------- 1. ler do Supabase ----------
  const categorias = await pg(
    `SELECT slug, label, agent_line, active FROM categories ORDER BY slug`,
  );
  const produtos = await pg(
    `SELECT id, sku, name, description, price, category, color, image_url, active,
            included_items, restrictions, recommended_when, avoid_when, commercial_notes,
            agent_line, ai_description, search_aliases
       FROM products WHERE active ORDER BY category, price`,
  );
  const variantes = await pg(
    `SELECT product_id, size, stock FROM product_variants ORDER BY product_id, size`,
  );
  console.log(`  Supabase: ${categorias.length} categorias, ${produtos.length} produtos, ${variantes.length} tamanhos`);

  // ---------- 2. derivar atributos ----------
  // 8 oculos estao sem SKU no cadastro antigo. O schema novo exige SKU unico,
  // entao geramos um a partir do nome e marcamos para revisao.
  const skusGerados: string[] = [];
  const comSku = produtos.map((p) => {
    if (p.sku && String(p.sku).trim()) return p;
    const base = normalizeTerm(p.name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").toUpperCase();
    const sku = `TMP-${base || "SEM-NOME"}`;
    skusGerados.push(`${sku} (${p.name})`);
    return { ...p, sku, _sku_gerado: true };
  });
  if (skusGerados.length) {
    console.log(`  SKU gerado para ${skusGerados.length} produto(s) sem codigo:`);
    skusGerados.forEach((s) => console.log(`    ${s}`));
  }

  const enriquecidos = comSku.map((p) => {
    const attr = derivarAtributos(p.name, p.description ?? p.ai_description, p.sku);
    return {
      ...p,
      ...attr,
      // a cor cadastrada manualmente tem prioridade sobre a derivada do texto
      color: p.color ? normalizeTerm(p.color) : attr.color,
      price_cents: paraCentavos(p.price),
      // alianca e vendida por unidade: o par sai pelo dobro
      sold_per_unit: p.category === "aliancas" ? 1 : 0,
    };
  });

  // duplicidade de SKU quebraria o indice unico: detectar antes de gravar
  const contagem: Record<string, number> = {};
  enriquecidos.forEach((p) => { contagem[p.sku] = (contagem[p.sku] ?? 0) + 1; });
  const duplicados = Object.entries(contagem).filter(([, n]) => n > 1);
  if (duplicados.length) {
    console.log(`  ATENCAO: SKU duplicado -> ${duplicados.map(([s, n]) => `${s} x${n}`).join(", ")}`);
  }

  const semMaterial = enriquecidos.filter((p) => !p.material);
  const semCor = enriquecidos.filter((p) => !p.color);
  console.log(`  derivados: material em ${enriquecidos.length - semMaterial.length}/${enriquecidos.length}, cor em ${enriquecidos.length - semCor.length}/${enriquecidos.length}`);
  if (semMaterial.length) console.log(`    sem material: ${semMaterial.map((p) => p.sku).join(", ")}`);
  if (semCor.length) console.log(`    sem cor: ${semCor.map((p) => p.sku).join(", ")}`);

  const porMaterial: Record<string, number> = {};
  enriquecidos.forEach((p) => { const k = p.material ?? "(nenhum)"; porMaterial[k] = (porMaterial[k] ?? 0) + 1; });
  console.log(`  por material: ${JSON.stringify(porMaterial)}`);

  if (!APPLY) {
    console.log("\n  simulacao encerrada, nada foi gravado.");
    return;
  }

  // ---------- 3. gravar no D1 ----------
  console.log("\n  limpando catalogo antigo no D1...");
  for (const t of ["catalog_product_aliases", "catalog_product_images", "catalog_product_sizes", "catalog_products", "catalog_categories", "catalog_terms"]) {
    await d1(`DELETE FROM ${t}`);
  }

  const cats = categorias.map((c, i) =>
    `(${lit(c.slug)},${lit(c.label)},${lit(c.agent_line)},${i},${c.active ? 1 : 0},${lit(agora)},${lit(agora)})`,
  );
  await d1(`INSERT INTO catalog_categories (slug,label,agent_line,sort_order,active,created_at,updated_at) VALUES ${cats.join(",")}`);
  console.log(`  categorias: ${cats.length}`);

  const idPorSku = new Map<string, string>();
  const idPorLegacy = new Map<string, string>();
  for (let i = 0; i < enriquecidos.length; i += 40) {
    const vals = enriquecidos.slice(i, i + 40).map((p) => {
      const id = randomUUID();
      idPorSku.set(p.sku, id);
      idPorLegacy.set(p.id, id);
      return `(${lit(id)},${lit(p.sku)},${lit(p.category)},${lit(p.name)},${lit(p.description ?? p.ai_description)},${lit(p.material)},${lit(p.color)},${num(p.thickness_mm)},${lit(p.finish)},${lit(p.shape)},${lit(p.feature)},${p.price_cents},${p.sold_per_unit},${lit(p.category === "aliancas" ? "unidade" : null)},${lit(p.included_items)},${lit(p.restrictions)},${lit(p.recommended_when)},${lit(p.avoid_when)},${lit(p.commercial_notes)},${lit(p.agent_line)},1,${lit(p.id)},${lit(agora)},${lit(agora)})`;
    });
    await d1(`INSERT INTO catalog_products (id,sku,category_slug,name,description,material,color,thickness_mm,finish,shape,feature,price_cents,sold_per_unit,unit_label,included_items,restrictions,recommended_when,avoid_when,commercial_notes,agent_line,active,legacy_id,created_at,updated_at) VALUES ${vals.join(",")}`);
  }
  console.log(`  produtos: ${idPorSku.size}`);

  // tamanhos
  const tamanhos = variantes.filter((v) => idPorLegacy.has(v.product_id));
  for (let i = 0; i < tamanhos.length; i += 60) {
    const vals = tamanhos.slice(i, i + 60).map((v) =>
      `(${lit(randomUUID())},${lit(idPorLegacy.get(v.product_id))},${lit(String(v.size))},${Number(v.stock) || 0},${lit(agora)},${lit(agora)})`,
    );
    await d1(`INSERT OR IGNORE INTO catalog_product_sizes (id,product_id,size,stock,created_at,updated_at) VALUES ${vals.join(",")}`);
  }
  console.log(`  tamanhos: ${tamanhos.length}`);

  // dicionario de termos
  for (let i = 0; i < TERM_SEEDS.length; i += 80) {
    const vals = TERM_SEEDS.slice(i, i + 80).map((s) =>
      `(${lit(randomUUID())},${lit(s.term)},${lit(s.kind)},${lit(s.canonical)},1,${lit(agora)})`,
    );
    await d1(`INSERT OR IGNORE INTO catalog_terms (id,term,kind,canonical,weight,created_at) VALUES ${vals.join(",")}`);
  }
  console.log(`  termos no dicionario: ${TERM_SEEDS.length}`);

  // aliases por produto (nome, sku e os aliases que ja existiam)
  const aliases: string[] = [];
  for (const p of enriquecidos) {
    const id = idPorSku.get(p.sku)!;
    const lista = new Set<string>([normalizeTerm(p.name), normalizeTerm(p.sku)]);
    for (const a of (p.search_aliases ?? []) as string[]) {
      const n = normalizeTerm(a);
      if (n) lista.add(n);
    }
    for (const a of lista) if (a) aliases.push(`(${lit(randomUUID())},${lit(id)},${lit(a)},${lit(agora)})`);
  }
  for (let i = 0; i < aliases.length; i += 80) {
    await d1(`INSERT OR IGNORE INTO catalog_product_aliases (id,product_id,alias,created_at) VALUES ${aliases.slice(i, i + 80).join(",")}`);
  }
  console.log(`  aliases: ${aliases.length}`);

  // ---------- 4. imagens: Supabase Storage -> R2 por SKU ----------
  console.log("\n  movendo imagens para o R2...");
  let imgOk = 0, imgFalha = 0, imgBytes = 0;
  const linhasImg: string[] = [];
  for (const p of enriquecidos) {
    const url: string = p.image_url ?? "";
    if (!url.startsWith("http")) { imgFalha++; continue; }
    try {
      const r = await fetch(url);
      if (!r.ok) { imgFalha++; continue; }
      const buf = Buffer.from(await r.arrayBuffer());
      const ct = r.headers.get("content-type") ?? "image/jpeg";
      const ext = ct.includes("png") ? ".png" : ct.includes("webp") ? ".webp" : ".jpg";
      const key = `catalogo/${p.sku}/principal${ext}`;
      await enviarParaR2(key, buf, ct);
      linhasImg.push(`(${lit(randomUUID())},${lit(idPorSku.get(p.sku))},${lit(key)},${lit(url)},${lit(ct)},${buf.length},0,1,${lit(agora)})`);
      imgOk++; imgBytes += buf.length;
      process.stdout.write(`    imagens: ${imgOk}\r`);
    } catch { imgFalha++; }
  }
  for (let i = 0; i < linhasImg.length; i += 40) {
    await d1(`INSERT OR IGNORE INTO catalog_product_images (id,product_id,r2_key,source_url,content_type,bytes,position,is_primary,created_at) VALUES ${linhasImg.slice(i, i + 40).join(",")}`);
  }
  console.log(`\n  imagens: ${imgOk} enviadas (${(imgBytes / 1048576).toFixed(2)} MB), ${imgFalha} sem imagem`);

  // ---------- 5. conferencia ----------
  const chk = await d1(`SELECT
      (SELECT COUNT(*) FROM catalog_categories) AS categorias,
      (SELECT COUNT(*) FROM catalog_products) AS produtos,
      (SELECT COUNT(*) FROM catalog_product_sizes) AS tamanhos,
      (SELECT COUNT(*) FROM catalog_product_images) AS imagens,
      (SELECT COUNT(*) FROM catalog_terms) AS termos,
      (SELECT COUNT(*) FROM catalog_product_aliases) AS aliases`);
  console.log("\n=== CONFERENCIA NO D1 ===");
  console.log(JSON.stringify(chk.results[0], null, 2));
}

main().catch((e) => { console.error("FALHOU:", e); process.exit(1); });
