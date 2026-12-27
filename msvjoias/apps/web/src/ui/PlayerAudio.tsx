import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

/**
 * Player de áudio do chat.
 *
 * O player nativo do navegador é cinza, enorme e diferente em cada sistema —
 * dentro de um balão de conversa ele quebra a leitura. Este é do tamanho do
 * balão e usa as cores do tema.
 *
 * `preload="none"`: numa conversa com trinta áudios, o navegador baixaria os
 * trinta ao abrir. O arquivo só vem quando alguém aperta tocar.
 */

const VELOCIDADES = [1, 1.5, 2] as const;

/**
 * 38 barras.
 *
 * Com 65 cada barra ficava com cerca de 1 pixel numa largura normal, e a onda
 * virava um tracejado. Menos barras, mais grossas, leem como onda.
 */
const BARRAS = 38;

/**
 * Desenho da onda.
 *
 * O WhatsApp manda a onda real junto do áudio, mas só para mensagem de voz
 * gravada no aplicativo — e nós ainda não a guardamos. Até lá, um desenho
 * estável derivado da duração: o mesmo áudio tem sempre a mesma onda, em vez
 * de mudar a cada renderização, o que ficaria inquieto na tela.
 */
function ondaDe(semente: number): number[] {
  const barras: number[] = [];
  let x = Math.max(1, Math.floor(semente * 7919)) || 7;

  for (let i = 0; i < BARRAS; i += 1) {
    // gerador simples e determinístico: mesma semente, mesma onda
    x = (x * 1103515245 + 12345) % 2147483648;
    const sorteado = x / 2147483648;

    /**
     * Duas ondas sobrepostas, não ruído puro.
     *
     * Ruído sozinho dá uma serra uniforme, que não parece voz. Fala tem
     * blocos — sílabas altas, pausas baixas. A onda lenta cria esses blocos;
     * o sorteio dá a variação dentro deles.
     */
    const bloco = (Math.sin(i * 0.55) + 1) / 2;
    const altura = 0.22 + (bloco * 0.5 + sorteado * 0.5) * 0.78;

    // as pontas descem, como um áudio que começa e termina em silêncio
    const bordas = Math.min(1, Math.min(i, BARRAS - 1 - i) / 3 + 0.45);
    barras.push(Math.max(0.18, Math.min(1, altura * bordas)));
  }
  return barras;
}

const comoTempo = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function PlayerAudio({ url, segundos, deMim }: { url: string; segundos?: number | null; deMim?: boolean }) {
  const som = useRef<HTMLAudioElement>(null);
  const [tocando, setTocando] = useState(false);
  const [agora, setAgora] = useState(0);
  const [total, setTotal] = useState(segundos ?? 0);
  const [velocidade, setVelocidade] = useState<number>(1);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(false);

  const onda = useRef(ondaDe(segundos ?? 12)).current;
  const progresso = total > 0 ? Math.min(1, agora / total) : 0;

  useEffect(() => {
    // o áudio continua tocando se o balão sair da tela sem isto
    return () => { som.current?.pause(); };
  }, []);

  async function alternar() {
    const elemento = som.current;
    if (!elemento) return;
    if (tocando) { elemento.pause(); return; }
    setCarregando(true);
    try {
      await elemento.play();
    } catch {
      setErro(true);
    } finally {
      setCarregando(false);
    }
  }

  function trocarVelocidade() {
    const proxima = VELOCIDADES[(VELOCIDADES.indexOf(velocidade as never) + 1) % VELOCIDADES.length]!;
    setVelocidade(proxima);
    if (som.current) som.current.playbackRate = proxima;
  }

  /** Clicar na onda pula para aquele ponto. */
  function pular(evento: React.MouseEvent<HTMLDivElement>) {
    const elemento = som.current;
    if (!elemento || !total) return;
    const caixa = evento.currentTarget.getBoundingClientRect();
    const fracao = Math.min(1, Math.max(0, (evento.clientX - caixa.left) / caixa.width));
    elemento.currentTime = fracao * total;
    setAgora(fracao * total);
  }

  if (erro) return <span className="wa-audio-erro">Não foi possível tocar este áudio.</span>;

  return (
    <div className={deMim ? "wa-audio saiu" : "wa-audio"}>
      <audio
        onEnded={() => { setTocando(false); setAgora(0); }}
        onError={() => setErro(true)}
        onLoadedMetadata={(e) => {
          // áudio de voz costuma vir sem duração no cabeçalho; só confia se vier
          if (Number.isFinite(e.currentTarget.duration)) setTotal(e.currentTarget.duration);
        }}
        onPause={() => setTocando(false)}
        onPlay={() => setTocando(true)}
        onTimeUpdate={(e) => setAgora(e.currentTarget.currentTime)}
        preload="none"
        ref={som}
        src={url}
      />

      <button className="wa-audio-play" onClick={() => void alternar()} type="button"
              aria-label={tocando ? "Pausar" : "Tocar"} disabled={carregando}>
        {tocando ? <Pause size={15} /> : <Play size={15} />}
      </button>

      <div className="wa-audio-onda" onClick={pular} role="presentation">
        {onda.map((altura, i) => (
          <i
            className={i / BARRAS <= progresso ? "tocada" : undefined}
            key={i}
            style={{ height: `${Math.round(altura * 100)}%` }}
          />
        ))}
      </div>

      <span className="wa-audio-tempo">{comoTempo(agora || total)}</span>

      <button className="wa-audio-velocidade" onClick={trocarVelocidade} type="button"
              aria-label={`Velocidade ${velocidade}x`}>
        {String(velocidade).replace(".", ",")}×
      </button>
    </div>
  );
}
