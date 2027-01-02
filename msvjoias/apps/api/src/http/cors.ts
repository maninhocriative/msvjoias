/**
 * CORS da API.
 *
 * A lista de métodos não é decorativa: para PUT e DELETE o navegador faz um
 * preflight (OPTIONS) e, se o método não estiver aqui, cancela a requisição
 * antes de sair da máquina. O erro que chega na tela é um "Failed to fetch"
 * genérico, sem nada no log do servidor — porque o servidor nunca foi chamado.
 *
 * Faltava PUT, que é o método de salvar as etiquetas do lead, e DELETE.
 */
const METODOS = "GET,POST,PUT,PATCH,DELETE,OPTIONS";

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": METODOS,
  /* CADA cabecalho que a tela manda PRECISA estar aqui, nome por nome.
   *
   * `x-passe-particular` faltava, e foi o defeito que o deixou parado na
   * tela da gaveta: a senha estava CERTA, o servidor devolvia o passe, e a
   * busca seguinte -- a unica que manda esse cabecalho -- era cancelada
   * pelo navegador no preflight, antes de sair da maquina. A tela nao
   * mostrava erro nenhum porque o React guarda o dado anterior: ela so
   * redesenhava a mesma tranca. Do lado dele: "a senha nem entra".
   *
   * Ha um teste que le os cabecalhos que a tela manda e quebra quando um
   * deles nao esta nesta linha. */
  "access-control-allow-headers": "content-type,authorization,x-passe-particular",
  // evita um preflight por requisição: o navegador guarda a permissão por 24h
  "access-control-max-age": "86400"
};

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return Response.json(body, {
    ...init,
    headers: {
      ...corsHeaders,
      ...init.headers
    }
  });
}

export function optionsResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: corsHeaders
  });
}
