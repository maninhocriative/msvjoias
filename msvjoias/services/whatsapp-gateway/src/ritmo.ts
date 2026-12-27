import { config } from "./config.js";

/**
 * Ritmo de envio: a trava que protege o número.
 *
 * O WhatsApp não publica o que derruba um número, mas o padrão é conhecido:
 * volume alto, intervalo constante e insistência depois de falhar. Aqui os
 * três são tratados.
 *
 * Nada disso vale para resposta a quem acabou de escrever — conversa é
 * conversa. Vale para o que o sistema manda por conta própria.
 */

const historico: number[] = [];
let ultimoEnvio = 0;
let falhasSeguidas = 0;
let pausadoAte = 0;

/** Sorteia o intervalo. Cravar 45s é mais fácil de detectar que variar 20–70. */
function proximoIntervalo(): number {
  const { minMs, maxMs } = config.ritmo;
  return minMs + Math.floor(Math.random() * Math.max(1, maxMs - minMs));
}

function limpar(agora: number) {
  const umDia = agora - 24 * 60 * 60 * 1000;
  while (historico.length && historico[0]! < umDia) historico.shift();
}

export type Veredito =
  | { pode: true }
  | { pode: false; motivo: string; esperarMs: number };

/** Diz se pode enviar agora e, se não, quanto falta. */
export function podeEnviar(agora = Date.now()): Veredito {
  if (agora < pausadoAte) {
    return {
      pode: false,
      motivo: `Pausado após ${falhasSeguidas} falhas seguidas`,
      esperarMs: pausadoAte - agora,
    };
  }

  limpar(agora);

  const desdeUltimo = agora - ultimoEnvio;
  const intervalo = proximoIntervalo();
  if (ultimoEnvio && desdeUltimo < intervalo) {
    return { pode: false, motivo: "Intervalo entre mensagens", esperarMs: intervalo - desdeUltimo };
  }

  const umaHora = agora - 60 * 60 * 1000;
  const naHora = historico.filter((t) => t >= umaHora).length;
  if (naHora >= config.ritmo.porHora) {
    const maisAntigaDaHora = historico.find((t) => t >= umaHora)!;
    return {
      pode: false,
      motivo: `Teto de ${config.ritmo.porHora} por hora`,
      esperarMs: maisAntigaDaHora + 60 * 60 * 1000 - agora,
    };
  }

  if (historico.length >= config.ritmo.porDia) {
    return {
      pode: false,
      motivo: `Teto de ${config.ritmo.porDia} por dia`,
      esperarMs: historico[0]! + 24 * 60 * 60 * 1000 - agora,
    };
  }

  return { pode: true };
}

export function registrarEnvio(agora = Date.now()) {
  ultimoEnvio = agora;
  historico.push(agora);
  falhasSeguidas = 0;
}

/**
 * Falha seguida é sinal de que algo está errado do outro lado. Continuar
 * tentando é o que transforma um problema pequeno em número bloqueado.
 */
export function registrarFalha(agora = Date.now()) {
  falhasSeguidas += 1;
  if (falhasSeguidas >= config.ritmo.falhasAtePausar) {
    pausadoAte = agora + config.ritmo.pausaAposFalhasMs;
    console.warn(`[ritmo] ${falhasSeguidas} falhas seguidas: pausando até ${new Date(pausadoAte).toISOString()}`);
  }
}

export function estadoDoRitmo(agora = Date.now()) {
  limpar(agora);
  const umaHora = agora - 60 * 60 * 1000;
  return {
    na_hora: historico.filter((t) => t >= umaHora).length,
    no_dia: historico.length,
    teto_hora: config.ritmo.porHora,
    teto_dia: config.ritmo.porDia,
    falhas_seguidas: falhasSeguidas,
    pausado_ate: pausadoAte > agora ? new Date(pausadoAte).toISOString() : null,
    ultimo_envio: ultimoEnvio ? new Date(ultimoEnvio).toISOString() : null,
  };
}

/** Só para teste: zera o estado entre casos. */
export function zerarRitmo() {
  historico.length = 0;
  ultimoEnvio = 0;
  falhasSeguidas = 0;
  pausadoAte = 0;
}
