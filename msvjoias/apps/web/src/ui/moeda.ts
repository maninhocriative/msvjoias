/**
 * Leitura de valor em dinheiro.
 *
 * A regra vive em `@msvjoias/shared` porque o servidor precisa da mesma:
 * se a tela e a API lessem "218.00" de formas diferentes, o valor gravado nao
 * seria o que a pessoa digitou.
 */
export { lerCentavos, centavosParaCampo, centavosParaReais } from "@msvjoias/shared";
