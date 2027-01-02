import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./ui/App";
import { AuthProvider } from "./auth/AuthContext";
import { ThemeProvider } from "./theme/ThemeContext";
import { ligarCapturaDeErros } from "./ds/erros";
import { ErrorBoundary } from "./ds/ErrorBoundary";
// theme.css vem primeiro: define os tokens que o resto do CSS consome
import "./theme.css";
import "./ds/ds.css";
import "./styles.css";
import "./commercial.css";
import "./unread.css";
import "./composer.css";
import "./presence.css";
import "./chat-fix.css";
import "./api-hub.css";
import "./catalog.css";
// por ultimo: o chat no padrao WhatsApp sobrepoe o layout antigo
import "./whatsapp.css";
// por ultimo de todos: converte as telas que ficaram com cor cravada
import "./theme-fixes.css";
// shell.css por ultimo: casca, barra do topo e barras de rolagem
import "./clientes.css";
import "./pedidos.css";
import "./shell.css";

/* O MOBILE VEM POR ULTIMO, E ISSO NAO E CAPRICHO.
 *
 * Ele estava em QUARTO lugar, com doze folhas carregando depois. Em CSS,
 * empate de especificidade e decidido pela ordem -- entao a folha de
 * celular perdia para as de desktop em toda regra de mesmo peso.
 *
 * Medido no navegador em 02/01: 0 dos 11 itens de navegacao apareciam na
 * barra de baixo, porque `.sidebar nav { flex-direction: row }` do mobile
 * perdia para a mesma regra em column do shell.css. No telefone nao dava
 * para trocar de tela -- e no computador nada indicava isso.
 *
 * Folha de sobreposicao so sobrepoe se vier depois. */
import "./mobile.css";

ligarCapturaDeErros();

const queryClient = new QueryClient();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ErrorBoundary><AuthProvider><App /></AuthProvider></ErrorBoundary>
      </QueryClientProvider>
    </ThemeProvider>
  </React.StrictMode>
);
