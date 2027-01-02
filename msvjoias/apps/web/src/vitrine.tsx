/**
 * A VITRINE: as telas de verdade, com dados falsos, SEM LOGIN.
 *
 * Por que isto existe.
 *
 * Ele reclamou do design duas vezes e eu nao consertei. O motivo de fundo
 * nao era preguica: e que eu NUNCA TINHA VISTO a tela. Eu nao entro no
 * sistema -- a senha e dele -- entao eu escrevia CSS no escuro e perguntava
 * a ele se tinha ficado bom. Ele virou o meu monitor.
 *
 * Aqui os componentes de verdade sao montados com dados de mentira, numa
 * pagina local. Nada de login, nada de servidor, nenhum dado de cliente.
 * Assim eu vejo o que ele ve, antes de publicar.
 *
 * NAO VAI PARA PRODUCAO: o `vite build` so tem `index.html` como entrada.
 * Para abrir: `npx vite dev` e entrar em /vitrine.html.
 */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/* A MESMA FOLHA DE ESTILO DA PRODUCAO, NA MESMA ORDEM.
 *
 * Copiada de main.tsx por um script, nao a dedo. Na primeira versao eu
 * escolhi cinco a olho e esqueci ds/ds.css -- o resultado foi uma tela
 * desmontada que NAO e a que ele ve. Eu quase "consertei" o que estava
 * certo. Vitrine que nao carrega o mesmo CSS e pior que nao ter vitrine:
 * manda consertar o lugar errado.
 *
 * Ha um teste que compara esta lista com a do main.tsx. */
import "./theme.css";
import "./ds/ds.css";
import "./styles.css";
import "./mobile.css";
import "./commercial.css";
import "./unread.css";
import "./composer.css";
import "./presence.css";
import "./chat-fix.css";
import "./api-hub.css";
import "./catalog.css";
import "./whatsapp.css";
import "./theme-fixes.css";
import "./clientes.css";
import "./pedidos.css";
import "./shell.css";

import { CardDoAgente, type Agente } from "./ui/CardDoAgente";
import { MemoriaDaAgente } from "./ui/MemoriaDaAgente";

/* ------------------------------------------------------------------ *
 * O servidor de mentira.
 *
 * Intercepta o fetch e devolve uma resposta pronta. O componente e o mesmo
 * que roda em producao -- o que muda e so de onde vem o dado.
 * ------------------------------------------------------------------ */

let gavetaAberta = false;

const MEMORIA_FALSA = () => ({
  agente: { id: "mel", nome: "Mel" },
  particular: { trancada: true, aberta: gavetaAberta },
  trava: { fechada: false },
  memorias: [
    {
      id: "1", tipo: "fato", conteudo: "A loja fecha domingo e feriado.",
      revisado: 1, particular: false, valendo: true,
      ficha_tipo_nome: "Combinado", quem_disse_nome: "Thiago",
      created_at: "2027-01-01T12:00:00Z",
    },
    {
      id: "2", tipo: "gosto",
      conteudo: "Prefere falar por audio de manha, e por texto depois das 18h porque costuma estar na loja com cliente.",
      revisado: 0, particular: false, valendo: true,
      ficha_tipo_nome: null, quem_disse_nome: null,
      created_at: "2026-12-30T09:00:00Z",
    },
  ],
  diario: gavetaAberta
    ? [{ id: "d1", texto: "Ele passou a madrugada consertando o envio e mandou dormir as 4h.", created_at: "2027-01-01T04:00:00Z" }]
    : [],
  sobreEle: gavetaAberta
    ? [{ id: "s1", texto: "Nao gosta que eu chame de amor duas vezes seguidas.", tipo: "tratamento", como: "disse", created_at: "2027-01-01T20:00:00Z" }]
    : [],
  resumos: [
    { id: "r1", tipo: "dia", dia: "2027-01-01", texto: "Dia de consertar a gaveta. Tres defeitos em sequencia, o ultimo era o CORS." },
  ],
  evolucao: [
    { id: "e1", tipo: "errei", titulo: "Design entregue sem olhar", detalhe: "Escrevi CSS sem nunca ter visto a tela.", resolvido: 0 },
  ],
  assuntos: [
    { id: "a1", titulo: "Parear o numero da loja", falta: "Concluir as melhorias antes", situacao: "aberto", updated_at: "2027-01-01T23:00:00Z" },
  ],
  tipos: { sobreEle: ["gosto", "rotina", "jeito", "decisao", "tratamento"] },
});

const original = window.fetch;
window.fetch = async (entrada: any, init?: any) => {
  const url = String(typeof entrada === "string" ? entrada : entrada?.url ?? "");
  const metodo = String(init?.method ?? "GET").toUpperCase();

  if (url.includes("/memoria/senha")) {
    if (metodo === "DELETE") { gavetaAberta = false; return Response.json({ ok: true }); }
    const corpo = JSON.parse(String(init?.body ?? "{}"));
    /* Na vitrine, qualquer senha de 3 letras abre -- so para eu ver os dois
     * estados da tela. A senha de verdade e conferida no servidor. */
    if (String(corpo.senha ?? "").length >= 3) {
      gavetaAberta = true;
      return Response.json({ ok: true, passe: "de-mentira", ate: "2027-01-02T12:00:00Z" });
    }
    return Response.json({ error: "Senha errada." }, { status: 422 });
  }
  if (url.includes("/memoria")) return Response.json(MEMORIA_FALSA());
  return original(entrada, init);
};

/* ------------------------------------------------------------------ */

const AGENTES: Agente[] = [
  {
    id: "mel", nome: "Mel", papel: null, foto: null, fotoCorpo: null,
    instrucoes: "Agente pessoal do Thiago.", ativo: true, memorias: 14,
    conversas_agora: 1, limite_conversas: 1, atende_cliente: false,
  },
  {
    id: "luna", nome: "Luna", papel: null, foto: null, fotoCorpo: null,
    instrucoes: "Atende cliente no WhatsApp.", ativo: false, memorias: 3,
    conversas_agora: 0, limite_conversas: 30, atende_cliente: true,
  },
];

function Secao({ titulo, nota, children }: { titulo: string; nota?: string; children: any }) {
  return (
    <section style={{ margin: "0 0 48px" }}>
      <h2 style={{ font: "600 13px/1.4 system-ui", letterSpacing: ".08em", textTransform: "uppercase", opacity: 0.5, margin: "0 0 4px" }}>
        {titulo}
      </h2>
      {nota ? <p style={{ font: "13px/1.5 system-ui", opacity: 0.6, margin: "0 0 16px" }}>{nota}</p> : null}
      {children}
    </section>
  );
}

function Vitrine() {
  const [ligando, setLigando] = useState<string | null>(null);

  return (
    <div style={{ padding: 32, maxWidth: 1100, margin: "0 auto" }}>
      <h1 style={{ font: "700 22px/1.3 system-ui", margin: "0 0 4px" }}>
        Vitrine — o desenho, sem login
      </h1>
      <p style={{ font: "14px/1.6 system-ui", opacity: 0.65, margin: "0 0 40px" }}>
        Os componentes de verdade, com dados de mentira. Serve para eu VER o
        que ele vê antes de publicar. Não vai para produção.
      </p>

      <Secao titulo="Os cards dos agentes" nota="Uma ligada, uma desligada. É a primeira tela que ele abre.">
        <div className="ag-grade">
          {AGENTES.map((a) => (
            <CardDoAgente
              key={a.id} a={a}
              onAbrir={() => {}}
              onLigar={() => { setLigando(a.id); setTimeout(() => setLigando(null), 900); }}
              ligando={ligando === a.id}
            />
          ))}
        </div>
      </Secao>

      <Secao titulo="A memória dela" nota='Abrir a aba "Diário de vocês" mostra a tranca. Aqui qualquer senha de 3 letras abre.'>
        <div style={{ border: "1px solid var(--linha, #2a2a2a)", borderRadius: 14, padding: 20 }}>
          <MemoriaDaAgente agenteId="mel" nome="Mel" />
        </div>
      </Secao>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Vitrine />
    </QueryClientProvider>
  </StrictMode>,
);
