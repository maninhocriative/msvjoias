import { useEffect, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, Star, Trash2, TriangleAlert } from "lucide-react";
import { API_URL, apiJson } from "../api/client";
import { supabase } from "../auth/supabase";
import { FOTO_PRINCIPAL, arquivoEhImagem, pesoLegivel, prepararFoto } from "./processarImagem";

/**
 * Fotos do produto.
 *
 * Estas fotos não são enfeite da tela: são elas que o agente dispara no
 * WhatsApp quando o cliente pede o catálogo. Por isso toda foto é convertida
 * para o mesmo quadrado 1080×1080 antes de subir — assim os cards saem todos
 * do mesmo tamanho na conversa, em vez de cada um com uma proporção.
 *
 * O tratamento acontece no navegador: sobe ~150 KB em vez dos 5 MB da foto
 * original, o que no 4G da loja é a diferença entre funcionar e travar.
 */

type Imagem = {
  id: string;
  r2_key: string;
  content_type: string;
  bytes: number;
  position: number;
  is_primary: number;
};

const urlDe = (chave: string) => `${API_URL}/media/${encodeURIComponent(chave)}`;

export function GaleriaProduto({ produtoId, onMudou }: { produtoId: string; onMudou?: () => void }) {
  const [imagens, setImagens] = useState<Imagem[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(0);
  const [erro, setErro] = useState("");
  const entrada = useRef<HTMLInputElement>(null);

  async function recarregar() {
    try {
      const dados = await apiJson<{ imagens: Imagem[] }>(`/catalog/products/${produtoId}/imagens`);
      setImagens(dados.imagens ?? []);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar as fotos.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { void recarregar(); /* eslint-disable-next-line */ }, [produtoId]);

  async function enviar(arquivos: FileList | null) {
    if (!arquivos?.length) return;
    setErro("");

    const lista = [...arquivos];
    const invalido = lista.find((a) => !arquivoEhImagem(a));
    if (invalido) {
      setErro(`"${invalido.name}" não é uma imagem.`);
      return;
    }
    if (imagens.length + lista.length > 8) {
      setErro(`Máximo de 8 fotos por produto. Você já tem ${imagens.length}.`);
      return;
    }

    setEnviando(lista.length);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;

    // uma de cada vez: subir oito em paralelo no 4G da loja só faz todas
    // falharem juntas
    for (const arquivo of lista) {
      try {
        const pronta = await prepararFoto(arquivo, FOTO_PRINCIPAL);
        const forma = new FormData();
        const extensao = pronta.tipo === "image/webp" ? "webp" : "jpg";
        forma.append("arquivo", new File([pronta.blob], `foto.${extensao}`, { type: pronta.tipo }));

        const resposta = await fetch(`${API_URL}/catalog/products/${produtoId}/imagens`, {
          method: "POST",
          headers: token ? { authorization: `Bearer ${token}` } : {},
          body: forma,
        });
        if (!resposta.ok) {
          const corpo = (await resposta.json().catch(() => null)) as { error?: string } | null;
          throw new Error(corpo?.error || "Falha ao enviar a foto.");
        }
      } catch (e) {
        setErro(e instanceof Error ? e.message : "Falha ao enviar a foto.");
        break;
      } finally {
        setEnviando((n) => n - 1);
      }
    }

    await recarregar();
    onMudou?.();
    if (entrada.current) entrada.current.value = "";
  }

  async function apagar(imagem: Imagem) {
    setErro("");
    try {
      await apiJson(`/catalog/products/${produtoId}/imagens/${imagem.id}`, { method: "DELETE" });
      await recarregar();
      onMudou?.();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao apagar.");
    }
  }

  async function marcarPrincipal(imagem: Imagem) {
    if (imagem.is_primary) return;
    setErro("");
    try {
      await apiJson(`/catalog/products/${produtoId}/imagens/${imagem.id}`, { method: "PATCH" });
      await recarregar();
      onMudou?.();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao marcar como principal.");
    }
  }

  const principal = imagens.find((i) => i.is_primary);
  const secundarias = imagens.filter((i) => !i.is_primary);

  return (
    <section className="cat-galeria">
      <h4>
        Fotos
        <small>{imagens.length}/8 · a principal é a que vai no WhatsApp</small>
      </h4>

      <input
        accept="image/*"
        hidden
        multiple
        onChange={(evento) => void enviar(evento.target.files)}
        ref={entrada}
        type="file"
      />

      <div className="cat-galeria-grade">
        <div className="cat-foto principal">
          {principal ? (
            <>
              <img alt="Foto principal" src={urlDe(principal.r2_key)} />
              <span className="cat-foto-marca"><Star size={11} />Principal</span>
              <button
                className="cat-foto-apagar"
                onClick={() => void apagar(principal)}
                title="Apagar foto"
                type="button"
              >
                <Trash2 size={14} />
              </button>
              <small className="cat-foto-peso">{pesoLegivel(principal.bytes)}</small>
            </>
          ) : (
            <button className="cat-foto-vazia" onClick={() => entrada.current?.click()} type="button">
              <ImagePlus size={26} />
              <strong>Foto principal</strong>
              <small>É esta que o agente envia no WhatsApp</small>
            </button>
          )}
        </div>

        <div className="cat-galeria-lado">
          {secundarias.map((imagem) => (
            <div className="cat-foto" key={imagem.id}>
              <img alt="" src={urlDe(imagem.r2_key)} />
              <button
                className="cat-foto-estrela"
                onClick={() => void marcarPrincipal(imagem)}
                title="Usar como principal"
                type="button"
              >
                <Star size={13} />
              </button>
              <button
                className="cat-foto-apagar"
                onClick={() => void apagar(imagem)}
                title="Apagar foto"
                type="button"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}

          {imagens.length < 8 ? (
            <button className="cat-foto adicionar" onClick={() => entrada.current?.click()} type="button">
              {enviando > 0 ? <LoaderCircle className="spin" size={20} /> : <ImagePlus size={20} />}
              <small>{enviando > 0 ? `Enviando ${enviando}...` : "Adicionar"}</small>
            </button>
          ) : null}
        </div>
      </div>

      {carregando ? <p className="cat-galeria-aviso"><LoaderCircle className="spin" size={13} /> Carregando fotos...</p> : null}
      {erro ? <p className="cat-galeria-erro"><TriangleAlert size={13} />{erro}</p> : null}
      {!carregando && !imagens.length ? (
        <p className="cat-galeria-aviso">
          Produto sem foto não vira card no WhatsApp — o agente só consegue citá-lo por texto.
        </p>
      ) : (
        <p className="cat-galeria-aviso">
          Toda foto vira um quadrado de 1080×1080 em WebP antes de subir, para os cards saírem iguais na conversa.
        </p>
      )}
    </section>
  );
}
