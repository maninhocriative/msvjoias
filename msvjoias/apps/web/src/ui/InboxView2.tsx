import { ArrowDown, ArrowLeft, Bot, Check, CheckCheck, CircleAlert, CircleHelp, Clock3, Download, Facebook, Gift, Hand, Image, LoaderCircle, MessageCircle, Mic, MoreVertical, Paperclip, Plus, Search, Send, ShoppingBag, Smile, Square, Tags, Trash2, TriangleAlert, X } from "lucide-react";
import { ErroDeEnvio, novoUid } from "../api/uid";
import { lerCentavos } from "./moeda";
import { lerCardProduto, type CardProduto } from "./cardProduto";
import { PlayerAudio } from "./PlayerAudio";
import { htmlParaWhatsApp, separarFormatacao } from "./formatoWhatsApp";
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiJson, API_URL, createLeadLabel, createSale, fetchCatalogProducts, fetchConversations, fetchLeadLabels, fetchMessagePage, fetchResource, sendConversationMessage, updateConversationState, updateConversationTags, uploadMedia, type Conversation, type LeadLabel, type Message, type MessagePage } from "../api/client";
import type { ViewId } from "./App";
import { supabase } from "../auth/supabase";
import { useRitmoDeBusca } from "../ds/useRitmo";
import { enviarEmFila } from "./enviarEmFila";

/** Mensagens da primeira leva: o bastante para encher a tela. */
const PAGINA_INICIAL = 40;
/** Quantas conversas do topo da lista deixamos prontas de antemao. */
const PREFETCH_INICIAL = 4;

const filters = [
  { id: "all", label: "Todas" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "facebook", label: "Facebook" },
  { id: "unread", label: "Nao lidas" },
  { id: "ai", label: "IA" },
  { id: "human", label: "Humano" },
  { id: "payment", label: "Pagamento" },
  { id: "order", label: "Pedido" },
  { id: "followup", label: "Follow-up" }
] as const;

type FilterId = (typeof filters)[number]["id"];
type CatalogProduct = { id?: string; name?: string; sku?: string; category?: string; category_slug?: string; price?: number | string; price_cents?: number; image_key?: string | null; image_url?: string | null; active?: boolean | number; material?: string | null; color?: string | null; sold_per_unit?: number; tamanhos?: string | null };
type CatalogBatch = { total: number; done: number; failed: number };
type RecordedAudio = { blob: Blob; url: string; fileName: string };

export function InboxView2({ onNavigate }: { onNavigate: (view: ViewId) => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<FilterId>("all");
  const [recording, setRecording] = useState(false);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [saleOpen, setSaleOpen] = useState(false);
  const [catalogBatch, setCatalogBatch] = useState<CatalogBatch | null>(null);
  const [mediaBatch, setMediaBatch] = useState<CatalogBatch | null>(null);
  const [recordedAudio, setRecordedAudio] = useState<RecordedAudio | null>(null);
  const [presenceNow, setPresenceNow] = useState(Date.now());
  const [messageSearchOpen, setMessageSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");
  // qual modal de acao esta aberto no cabecalho da conversa
  const [painel, setPainel] = useState<"etiquetas" | "dados" | null>(null);
  /**
   * Arquivos escolhidos, à espera de confirmação.
   *
   * Antes o arquivo saía no instante em que era escolhido: sem ver o que ia,
   * sem legenda, sem como desistir. Mandar a foto errada para um cliente não
   * tem desfazer.
   */
  const [previaMidia, setPreviaMidia] = useState<{ arquivos: File[]; tipo: "image" | "attachment"; legenda: string } | null>(null);
  const [efeitoEtiqueta, setEfeitoEtiqueta] = useState<{ stage: string | null; total: number } | null>(null);
  const [newMessageCount, setNewMessageCount] = useState(0);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const deferredSearch = useDeferredValue(search);
  const deferredMessageSearch = useDeferredValue(messageSearch);
  const wallRef = useRef<HTMLDivElement | null>(null);
  const conversationSearchRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  /** Gravação cancelada não vira prévia: o onstop precisa saber disso. */
  const canceladoRef = useRef(false);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastSelectedRef = useRef<string | null>(null);
  const nearBottomRef = useRef(true);
  const queryClient = useQueryClient();
  // o push esta de pe? decide o quanto a busca periodica precisa trabalhar
  const [tempoReal, setTempoReal] = useState(false);
  const ritmoConversas = useRitmoDeBusca(10_000, tempoReal);
  /* 30s de base virava 3 minutos com o push de pé — tempo demais para uma
   * rede de segurança numa tela de atendimento. */
  const ritmoMensagens = useRitmoDeBusca(10_000, tempoReal);

  useEffect(() => { const timer = window.setInterval(() => setPresenceNow(Date.now()), 15_000); return () => window.clearInterval(timer); }, []);

  useEffect(() => {
    const closeOverlays = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setEmojiOpen(false);
      setMessageSearchOpen(false);
    };
    window.addEventListener("keydown", closeOverlays);
    return () => window.removeEventListener("keydown", closeOverlays);
  }, []);

  const { data: conversations = [], isLoading } = useQuery({
    queryKey: ["conversations"],
    queryFn: fetchConversations,
    refetchInterval: ritmoConversas,
    refetchOnWindowFocus: true,
    staleTime: 5_000
  });

  const unreadCounts = useMemo(() => ({
    all: conversations.reduce((sum, item) => sum + Number(item.unread_count ?? 0), 0),
    whatsapp: conversations.filter((item) => item.channel === "whatsapp").reduce((sum, item) => sum + Number(item.unread_count ?? 0), 0),
    facebook: conversations.filter((item) => item.channel === "facebook").reduce((sum, item) => sum + Number(item.unread_count ?? 0), 0)
  }), [conversations]);

  const filteredConversations = useMemo(() => {
    const query = normalize(deferredSearch);
    return conversations.filter((conversation) => {
      const haystack = normalize(`${displayName(conversation)} ${conversation.customer_name ?? ""} ${conversation.channel_customer_id ?? ""} ${conversation.last_message_text ?? ""}`);
      // digitos: assim "(92) 9466" acha "559294668008"
      const digitosBusca = deferredSearch.replace(/\D/g, "");
      const digitosConversa = String(conversation.channel_customer_id ?? "").replace(/\D/g, "");
      const matchesSearch =
        !query ||
        haystack.includes(query) ||
        (digitosBusca.length >= 3 && digitosConversa.includes(digitosBusca));
      const statusText = normalize(`${conversation.stage ?? ""} ${conversation.status ?? ""}`);
      const matchesFilter =
        activeFilter === "all" ||
        (activeFilter === "whatsapp" && conversation.channel === "whatsapp") ||
        (activeFilter === "facebook" && conversation.channel === "facebook") ||
        (activeFilter === "ai" && !conversation.automation_paused && !conversation.human_required) ||
        (activeFilter === "human" && Boolean(conversation.automation_paused || conversation.human_required || conversation.status === "human_takeover")) ||
        (activeFilter === "payment" && statusText.includes("pagamento")) ||
        (activeFilter === "order" && statusText.includes("pedido")) ||
        (activeFilter === "followup" && Boolean(conversation.next_followup_at)) ||
        (activeFilter === "unread" && Number(conversation.unread_count ?? 0) > 0);
      return matchesSearch && matchesFilter;
    });
  }, [activeFilter, conversations, deferredSearch]);

  const selected = useMemo(() => {
    if (selectedId) return filteredConversations.find((conversation) => conversation.id === selectedId) ?? filteredConversations[0] ?? null;
    return filteredConversations[0] ?? null;
  }, [filteredConversations, selectedId]);

  /**
   * Pre-carrega as mensagens de uma conversa.
   *
   * Sem isso, a busca so comecava no clique e a pessoa via "Carregando" toda
   * vez. Chamamos no hover e no foco do teclado — quando ja ha intencao de
   * abrir — e nas primeiras linhas da lista, que sao as mais abertas.
   *
   * `staleTime` evita repetir: passar o mouse dez vezes na mesma linha nao
   * gera dez requisicoes.
   */
  const prefetchConversa = useCallback((id: string) => {
    if (!id) return;
    void queryClient.prefetchInfiniteQuery({
      queryKey: ["conversation-messages", id],
      queryFn: ({ pageParam }) => fetchMessagePage(id, { before: pageParam as string | null, limit: PAGINA_INICIAL }),
      initialPageParam: null as string | null,
      staleTime: 30_000
    });
  }, [queryClient]);

  // As primeiras conversas da lista sao as que mais se abre: deixa prontas.
  // Com atraso, para nao disputar banda com a propria busca da lista.
  useEffect(() => {
    if (!filteredConversations.length) return;
    const tempo = window.setTimeout(() => {
      filteredConversations.slice(0, PREFETCH_INICIAL).forEach((conversa) => prefetchConversa(conversa.id));
    }, 350);
    return () => window.clearTimeout(tempo);
  }, [filteredConversations, prefetchConversa]);

  const {
    data: messagePages,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading: loadingMessages
  } = useInfiniteQuery({
    queryKey: ["conversation-messages", selected?.id],
    // primeira pagina curta: enche a tela e aparece antes. As seguintes, que
    // so vem ao rolar para cima, sao grandes — menos idas ao servidor.
    queryFn: ({ pageParam }) => fetchMessagePage(selected!.id, { before: pageParam, limit: pageParam ? 80 : PAGINA_INICIAL }),
    enabled: Boolean(selected?.id),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => {
      if (!lastPage.hasMore) return undefined;
      return lastPage.messages[0]?.created_at ?? undefined;
    },
    refetchInterval: ritmoMensagens,
    refetchOnWindowFocus: false,
    staleTime: 8_000
  });

  const messages = useMemo(
    () => [...(messagePages?.pages ?? [])].reverse().flatMap((page) => page.messages),
    [messagePages]
  );

  const visibleMessages = useMemo(() => {
    const query = normalize(deferredMessageSearch);
    if (!query) return messages;
    return messages.filter((message) => normalize(`${message.body ?? ""} ${message.agent_name ?? ""}`).includes(query));
  }, [deferredMessageSearch, messages]);

  /**
   * O canal do inbox inteiro, aberto o tempo todo.
   *
   * O canal por conversa só alcança quem está com AQUELA conversa aberta.
   * Mensagem que chega noutra conversa não chegava a ninguém, e a lista só
   * descobria na busca periódica — até um minuto depois, que é tempo demais
   * para quem está esperando o cliente responder.
   *
   * Este fica de pé desde que a tela abre, sem depender de haver conversa
   * selecionada.
   */
  useEffect(() => {
    const url = new URL(API_URL);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.pathname = "/inbox/realtime";

    let socket: WebSocket | null = null;
    let vivo = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!vivo || !data.session?.access_token) return;
      url.searchParams.set("access_token", data.session.access_token);
      socket = new WebSocket(url);
      socket.onmessage = () => {
        /* O aviso não traz conteúdo: ele diz que algo mudou, e a tela busca.
         * Conteúdo de conversa é de quem atende aquela conversa. */
        queryClient.invalidateQueries({ queryKey: ["conversations"] });
      };
    });

    return () => { vivo = false; socket?.close(); };
  }, [queryClient]);

  useEffect(() => {
    if (!selected?.id) return;
    const url = new URL(API_URL);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.pathname = `/conversations/${encodeURIComponent(selected.id)}/realtime`;
    let socket: WebSocket | null = null;
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session?.access_token) return;
      url.searchParams.set("access_token", data.session.access_token);
      socket = new WebSocket(url);
      socket.onopen = () => setTempoReal(true);
      socket.onclose = () => setTempoReal(false);
      socket.onerror = () => setTempoReal(false);
      socket.onmessage = () => {
        queryClient.invalidateQueries({ queryKey: ["conversation-messages", selected.id] });
        queryClient.invalidateQueries({ queryKey: ["conversations"] });

        /**
         * A conversa está aberta na tela: a mensagem que acabou de chegar já
         * foi lida. Sem isto o contador de não lidas subia e nunca zerava,
         * porque só zerava ao CLICAR na conversa — e ninguém clica de novo
         * numa conversa que já está aberta.
         *
         * Só vale com a aba à vista: com o navegador minimizado, ninguém leu.
         */
        if (!document.hidden) {
          void updateConversationState(selected.id, "mark_read")
            .then(() => queryClient.invalidateQueries({ queryKey: ["conversations"] }))
            .catch(() => { /* zerar o contador não pode atrapalhar o chat */ });
        }
      };
    });
    return () => { setTempoReal(false); socket?.close(); };
  }, [queryClient, selected?.id]);

  /* Mensagens que podem ter saido, por identificador.
   *
   * Nao e erro e nao e sucesso: e "confira antes de mandar de novo". Fica na
   * tela ate a pessoa resolver, porque sumir com ela e o que faz o cliente
   * receber duas. */
  const [incertas, setIncertas] = useState<Record<string, string>>({});

  const sendMutation = useMutation({
    mutationFn: (input: { message: string; messageType?: string; mediaUrl?: string | null; uid: string }) =>
      sendConversationMessage({ conversation: selected!, ...input }),
    onMutate: async (input) => {
      if (!selected) return null;
      const key = ["conversation-messages", selected.id];
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData(key);
      const uid = input.uid;
      const optimistic: Message = {
        id: uid,
        conversation_id: selected.id,
        channel: selected.channel,
        direction: "outbound",
        sender_type: "human",
        sender_id: null,
        agent_name: "humano",
        body: input.message,
        message_type: input.messageType || "text",
        media_url: input.mediaUrl || null,
        media_mime_type: null,
        media_storage_key: null,
        status: "sending",
        created_at: new Date().toISOString()
      };
      queryClient.setQueryData(key, (current: { pages: MessagePage[]; pageParams: unknown[] } | undefined) => {
        if (!current?.pages.length) return current;
        const pages = [...current.pages];
        pages[pages.length - 1] = { ...pages[pages.length - 1], messages: [...pages[pages.length - 1].messages, optimistic] };
        return { ...current, pages };
      });
      setDraft("");
      return { key, previous };
    },
    onError: (error, input, context) => {
      /* Incerto: a mensagem FICA na conversa, marcada.
       *
       * Tirar da tela e o erro que duplica: a pessoa nao ve mais nada, acha
       * que nao foi, escreve de novo -- e o cliente recebe duas vezes. */
      if (error instanceof ErroDeEnvio && error.incerto) {
        setIncertas((atuais) => ({ ...atuais, [input.uid]: error.message }));
        return;
      }
      if (context) queryClient.setQueryData(context.key, context.previous);
    },
    onSuccess: async (_resultado, input) => {
      setDraft("");
      setIncertas(({ [input.uid]: _tirada, ...resto }) => resto);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["conversation-messages", selected?.id] }),
        queryClient.invalidateQueries({ queryKey: ["conversations"] })
      ]);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["conversation-messages", selected?.id] })
  });

  const actionMutation = useMutation({
    mutationFn: (action: "take_over" | "return_to_ai" | "close") => updateConversationState(selected!.id, action),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["conversations"] })
  });
  const tagMutation = useMutation({
    mutationFn: (tags: string[]) => updateConversationTags(selected!, tags),
    onSuccess: (efeito) => {
      queryClient.setQueryData<Conversation[]>(["conversations"], (current = []) =>
        current.map((item) => (item.id === selected?.id ? { ...item, tags: efeito.tags, stage: efeito.stage ?? item.stage } : item)));
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      // o cadastro do cliente mudou junto: a tela de Clientes precisa saber
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      setEfeitoEtiqueta(efeito.customerId ? { stage: efeito.stage, total: efeito.tags.length } : null);
    }
  });
  /**
   * Estado do WhatsApp, não do WebSocket do CRM.
   *
   * O indicador mostrava "Conectado" olhando só o WebSocket interno — que
   * continua de pé mesmo com o número desconectado. Quem atende via "verde",
   * mandava mensagem e ela não saía.
   *
   * 30s: o número não cai de minuto em minuto, e consultar mais seria bater
   * no gateway à toa.
   */
  const conexaoWhatsApp = useQuery({
    queryKey: ["whatsapp-conexao"],
    queryFn: () => apiJson<{ conectado: boolean; status: string; precisaQr: boolean; configurado: boolean }>("/whatsapp/connection"),
    refetchInterval: 30_000,
    staleTime: 20_000,
  });
  const whatsappOk = conexaoWhatsApp.data?.conectado === true;
  const whatsappSemConfig = conexaoWhatsApp.data?.configurado === false;

  const labelsQuery = useQuery({ queryKey: ["lead-labels"], queryFn: fetchLeadLabels, staleTime: 5 * 60_000 });
  const labels = labelsQuery.data ?? [];
  const criarLabel = useMutation({
    mutationFn: (nome: string) => createLeadLabel(nome),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["lead-labels"] })
  });
  const catalogQuery = useQuery({ queryKey: ["catalog", "ativos"], queryFn: () => fetchCatalogProducts(), enabled: catalogOpen || saleOpen, staleTime: 60_000 });
  const catalogProducts = (catalogQuery.data ?? []) as CatalogProduct[];
  function sendCatalogInBackground(products: CatalogProduct[]) {
    if (!selected || !products.length) return;
    const conversation = selected;
    setCatalogOpen(false); setCatalogBatch({ total: products.length, done: 0, failed: 0 });
    void (async () => {
      // um por vez, com 2 a 5s de intervalo: enviar 20 de uma vez queima o numero
      await enviarEmFila(
        products,
        (product) => sendConversationMessage({
          conversation,
          message: productCaption(product),
          messageType: "image",
          mediaUrl: product.image_url,
          uid: novoUid(),
        }),
        (p) => setCatalogBatch(p),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["conversation-messages", conversation.id] }),
        queryClient.invalidateQueries({ queryKey: ["conversations"] }),
      ]);
      window.setTimeout(() => setCatalogBatch(null), 4500);
    })();
  }

  /* useLayoutEffect, não useEffect: aqui está o "pulinho".
   *
   * useEffect roda DEPOIS da pintura — o navegador desenhava a conversa no
   * topo e só então ela saltava para o fim, e esse salto é o que se vê.
   * useLayoutEffect roda antes de pintar, então a conversa já nasce na
   * posição certa.
   *
   * Além disso, a lista fica invisível até o primeiro posicionamento: sem
   * isso, o quadro em que as mensagens existem mas a altura ainda não foi
   * medida aparece como um tremor. */
  useLayoutEffect(() => {
    const wall = wallRef.current;
    if (!wall) return;
    if (selected?.id !== lastSelectedRef.current) {
      wall.scrollTop = wall.scrollHeight;
      lastSelectedRef.current = selected?.id ?? null;
      nearBottomRef.current = true;
      setNewMessageCount(0);
    } else if (nearBottomRef.current) {
      wall.scrollTop = wall.scrollHeight;
      setNewMessageCount(0);
    } else {
      setNewMessageCount((count) => count + 1);
    }
  }, [messages.length, selected?.id]);

  /* Conversa aberta na tela é conversa lida.
   *
   * O contador subia quando chegava mensagem com o chat ABERTO, e nada o
   * zerava de novo: ficava a bolinha verde de "não lida" numa conversa que a
   * pessoa estava lendo naquele instante. Só marca quando a aba está à
   * vista e a rolagem está no fim — se a pessoa subiu para ler o histórico,
   * a mensagem nova de fato ainda não foi lida. */
  useEffect(() => {
    if (!selected?.id) return;
    if (!Number(selected.unread_count ?? 0)) return;
    if (document.hidden || !nearBottomRef.current) return;

    const id = selected.id;
    queryClient.setQueryData<Conversation[]>(["conversations"], (current = []) =>
      current.map((item) => (item.id === id ? { ...item, unread_count: 0 } : item)));
    void updateConversationState(id, "mark_read")
      .then(() => queryClient.invalidateQueries({ queryKey: ["conversations"] }))
      .catch(() => { /* o contador volta no próximo refetch; não trava a leitura */ });
  }, [selected?.id, selected?.unread_count, queryClient]);

  useEffect(() => {
    if (!selected?.id) return;
    setDraft(localStorage.getItem(`msv:draft:${selected.id}`) ?? "");
    setMessageSearch("");
    setMessageSearchOpen(false);
  }, [selected?.id]);

  useEffect(() => {
    if (!selected?.id) return;
    const key = `msv:draft:${selected.id}`;
    if (draft) localStorage.setItem(key, draft); else localStorage.removeItem(key);
  }, [draft, selected?.id]);

  function scrollToLatest() {
    const wall = wallRef.current;
    if (!wall) return;
    wall.scrollTo({ top: wall.scrollHeight, behavior: "smooth" });
    nearBottomRef.current = true;
    setNewMessageCount(0);
  }
  async function handleMessageScroll() {
    const wall = wallRef.current;
    if (wall) nearBottomRef.current = wall.scrollHeight - wall.scrollTop - wall.clientHeight < 120;
    if (!wall || wall.scrollTop > 80 || !hasNextPage || isFetchingNextPage) return;
    const previousHeight = wall.scrollHeight;
    await fetchNextPage();
    requestAnimationFrame(() => {
      if (!wallRef.current) return;
      wallRef.current.scrollTop = wallRef.current.scrollHeight - previousHeight + wall.scrollTop;
    });
  }

  /**
   * O que a setinha envia.
   *
   * Com áudio gravado, ela envia o áudio; sem, o texto. Um botão "Enviar"
   * separado para o áudio obrigava a pessoa a procurar outro lugar para a
   * mesma ação — e ficava flutuando sobre a conversa.
   */
  const temAudio = Boolean(recordedAudio);
  const canSend = Boolean(selected?.id && selected.channel_customer_id && (draft.trim() || temAudio)) && !sendMutation.isPending;

  function handleSend() {
    if (!canSend) return;
    if (recordedAudio) { void sendRecordedAudio(); return; }
    sendMutation.mutate({ message: draft.trim(), uid: novoUid() });
  }

  function selectConversation(conversation: Conversation) {
    setSelectedId(conversation.id);
    setMobileChatOpen(true);
    if (Number(conversation.unread_count ?? 0) > 0) {
      const previous = queryClient.getQueryData<Conversation[]>(["conversations"]);
      queryClient.setQueryData<Conversation[]>(["conversations"], (current = []) => current.map((item) => item.id === conversation.id ? { ...item, unread_count: 0 } : item));
      updateConversationState(conversation.id, "mark_read")
        .then(() => queryClient.invalidateQueries({ queryKey: ["conversations"] }))
        .catch(() => queryClient.setQueryData(["conversations"], previous));
    }
  }

  function handleFileChange(lista: FileList | null) {
    const arquivos = Array.from(lista ?? []).slice(0, 20);
    if (!arquivos.length || !selected) return;
    setPreviaMidia({ arquivos, tipo: "attachment", legenda: "" });
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleImageFiles(list: FileList | null) {
    const files = Array.from(list ?? []).filter((file) => file.type.startsWith("image/")).slice(0, 20);
    if (files.length) setPreviaMidia({ arquivos: files, tipo: "image", legenda: "" });
    if (imageInputRef.current) imageInputRef.current.value = "";
  }

  /**
   * Apagar não tem desfazer: confirma antes, e a confirmação diz o que vai
   * acontecer de verdade — mensagem recebida só sai do CRM, porque o WhatsApp
   * não deixa apagar do celular do cliente.
   */
  async function apagarMensagem(mensagem: Message) {
    if (!selected) return;
    const recebida = mensagem.direction === "inbound";
    const pergunta = recebida
      ? "Apagar esta mensagem do CRM?\n\nEla continuará no celular do cliente: o WhatsApp não permite apagar mensagem recebida."
      : "Apagar esta mensagem?\n\nSerá apagada também no WhatsApp do cliente, se ainda estiver no prazo.";
    if (!window.confirm(pergunta)) return;

    try {
      const r = await apiJson<{ aviso?: string | null }>(
        `/conversations/${encodeURIComponent(selected.id)}/messages/${encodeURIComponent(mensagem.id)}`,
        { method: "DELETE" },
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["conversation-messages", selected.id] }),
        queryClient.invalidateQueries({ queryKey: ["conversations"] }),
      ]);
      if (r.aviso) window.alert(r.aviso);
    } catch (erro) {
      window.alert(erro instanceof Error ? erro.message : "Não foi possível apagar.");
    }
  }

  /** Descarta o que está sendo gravado, sem virar prévia. */
  function cancelarGravacao() {
    const gravador = recorderRef.current;
    if (!gravador) return;
    // marca antes de parar: o onstop monta a prévia se não souber que foi cancelado
    canceladoRef.current = true;
    try { gravador.stop(); } catch { /* já parado */ }
  }

  function confirmarEnvioDeMidia() {
    if (!previaMidia) return;
    sendMediaInBackground(previaMidia.arquivos, previaMidia.tipo, previaMidia.legenda || undefined);
    setPreviaMidia(null);
  }

  function sendMediaInBackground(files: File[], kind: "image" | "attachment", legenda?: string) {
    if (!selected || !files.length) return;
    const conversation = selected;
    setMediaBatch({ total: files.length, done: 0, failed: 0 });
    void (async () => {
      // mesma fila dos produtos: um arquivo de cada vez, com intervalo
      await enviarEmFila(
        files,
        async (file) => {
          const uploaded = await uploadMedia({ conversationId: conversation.id, file, fileName: file.name, kind });
          const messageType = file.type.startsWith("image/")
            ? "image"
            : file.type.startsWith("video/")
              ? "video"
              : file.type.startsWith("audio/")
                ? "audio"
                : "document";
          // a legenda vale para o lote; sem ela, o nome do arquivo
          await sendConversationMessage({ conversation, message: legenda || file.name, messageType, mediaUrl: uploaded.url, uid: novoUid() });
        },
        (p) => setMediaBatch(p),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["conversation-messages", conversation.id] }),
        queryClient.invalidateQueries({ queryKey: ["conversations"] }),
      ]);
      window.setTimeout(() => setMediaBatch(null), 4500);
    })();
  }

  function discardRecordedAudio() {
    setRecordedAudio((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
  }

  function sendRecordedAudio() {
    if (!recordedAudio || !selected) return;
    const conversation = selected;
    const audio = recordedAudio;
    setRecordedAudio(null);
    setMediaBatch({ total: 1, done: 0, failed: 0 });
    void (async () => {
      try {
        const uploaded = await uploadMedia({ conversationId: conversation.id, file: audio.blob, fileName: audio.fileName, kind: "audio" });
        await sendConversationMessage({ conversation, message: "Audio", messageType: "audio", mediaUrl: uploaded.url });
        setMediaBatch({ total: 1, done: 1, failed: 0 });
        await Promise.all([queryClient.invalidateQueries({ queryKey: ["conversation-messages", conversation.id] }), queryClient.invalidateQueries({ queryKey: ["conversations"] })]);
      } catch {
        setMediaBatch({ total: 1, done: 1, failed: 1 });
      } finally {
        URL.revokeObjectURL(audio.url);
        window.setTimeout(() => setMediaBatch(null), 4500);
      }
    })();
  }

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    discardRecordedAudio();
    canceladoRef.current = false;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      // permissão negada ou sem microfone: calar aqui faria o botão parecer quebrado
      window.alert("Não consegui acessar o microfone. Verifique a permissão do navegador para este site.");
      return;
    }
    const preferredType = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, preferredType ? { mimeType: preferredType } : undefined);
    audioChunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) audioChunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      setRecording(false);
      // soltar o microfone é o que apaga o aviso de gravação do navegador
      stream.getTracks().forEach((track) => track.stop());

      if (canceladoRef.current) {
        canceladoRef.current = false;
        audioChunksRef.current = [];
        return;
      }

      const mimeType = recorder.mimeType || "audio/webm";
      const extension = mimeType.includes("mp4") ? "m4a" : "webm";
      const blob = new Blob(audioChunksRef.current, { type: mimeType });

      // toque sem querer no microfone: não vira prévia de um áudio mudo
      if (blob.size < 1200) {
        audioChunksRef.current = [];
        return;
      }
      setRecordedAudio({ blob, url: URL.createObjectURL(blob), fileName: `audio-${Date.now()}.${extension}` });
    };
    recorderRef.current = recorder;
    recorder.start();
    setRecording(true);
  }

  return (
    <section className={`wa-shell${mobileChatOpen ? " mobile-chat-open" : ""}`} aria-label="Inbox">
      <aside className="wa-chat-list">
        <header className="wa-list-top">
          <div>
            <strong>Conversas</strong>
          </div>
          <button onClick={() => conversationSearchRef.current?.focus()} type="button" aria-label="Buscar conversas"><Search size={19} /></button>
          {/* status da conexao em tempo real, como na referencia */}
          <span
            className="wa-conexao"
            data-online={whatsappOk}
            data-alerta={!whatsappOk && !conexaoWhatsApp.isLoading}
            title={whatsappOk
              ? "Número pareado e recebendo mensagens"
              : "Vá em Configurações › API Hub › WhatsApp para parear o número"}
          >
            <i />
            {conexaoWhatsApp.isLoading
              ? "Verificando..."
              : whatsappOk
                ? "Conectado"
                : whatsappSemConfig
                  ? "WhatsApp não configurado"
                  : "WhatsApp desconectado"}
          </span>
        </header>

        <div className="wa-search"><Search size={16} /><input ref={conversationSearchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar ou comecar uma conversa" /></div>

        <div className="wa-filter-strip">
          {filters.map((filter) => { const count = filter.id === "unread" ? unreadCounts.all : filter.id in unreadCounts ? unreadCounts[filter.id as keyof typeof unreadCounts] : 0; return <button className={filter.id === activeFilter ? "active" : ""} onClick={() => setActiveFilter(filter.id)} key={filter.id} type="button">{filter.label}{count > 0 ? <b className="filter-unread-badge">{count > 99 ? "99+" : count}</b> : null}</button>; })}
        </div>

        <div className="wa-list-scroll">
          {isLoading ? <div className="wa-empty-list">Carregando conversas...</div> : null}
          {!isLoading && filteredConversations.length === 0 ? <div className="wa-empty-list">Nenhuma conversa neste filtro.</div> : null}
          {filteredConversations.map((conversation) => (
            <button
              className={conversation.id === selected?.id ? "wa-chat-row selected" : "wa-chat-row"}
              key={conversation.id}
              onClick={() => selectConversation(conversation)}
              onMouseEnter={() => prefetchConversa(conversation.id)}
              onFocus={() => prefetchConversa(conversation.id)}
              type="button"
            >
              <Avatar conversation={conversation} />
              <span className="wa-chat-copy">
                <span className="wa-chat-title"><strong>{displayName(conversation)}</strong><time>{formatListTime(conversation.last_message_at)}</time></span>
                <span className="wa-channel-line"><ChannelIcon channel={conversation.channel} />{channelLabel(conversation.channel)}{conversation.human_required ? <em>Humano</em> : null}</span>
                <small>{conversation.last_message_text || "Sem mensagens"}</small>
              </span>
              {conversation.human_required ? <b className="wa-alert-dot">!</b> : null}
              {Number(conversation.unread_count ?? 0) > 0 ? <b className="wa-unread-badge">{Number(conversation.unread_count) > 99 ? "99+" : conversation.unread_count}</b> : null}
            </button>
          ))}
        </div>
      </aside>

      <section className="wa-conversation">
        {selected ? (
          <>
            <header className="wa-chat-top">
              <button className="wa-mobile-back" onClick={() => setMobileChatOpen(false)} type="button" aria-label="Voltar para conversas"><ArrowLeft size={21} /></button>
              <Avatar conversation={selected} />
              <div>
                <span className="wa-chat-nome">
                  <strong>{displayName(selected)}</strong>
                  {telefoneDe(selected) ? <em className="wa-chat-badge">Cliente</em> : null}
                </span>
                <span className="wa-chat-sub">
                  <Presence conversation={selected} now={presenceNow} />
                  {telefoneDe(selected) ? <span className="wa-chat-telefone">· {telefoneDe(selected)}</span> : null}
                </span>
              </div>
              <div className="wa-acoes-top">
                <button className={painel === "etiquetas" ? "ativo" : ""} onClick={() => setPainel(painel === "etiquetas" ? null : "etiquetas")} type="button" title="Etiquetas do lead">
                  <Tags size={16} />
                  <span>{etiquetaPrincipal(selected, labels) ?? "Marcar etapa"}</span>
                  {(selected.tags?.length ?? 0) > 1 ? <b>+{(selected.tags?.length ?? 0) - 1}</b> : null}
                </button>
                <button onClick={() => setSaleOpen(true)} type="button" title="Registrar venda desta conversa">
                  <ShoppingBag size={16} /><span>Venda</span>
                </button>
                <button onClick={() => setCatalogOpen(true)} type="button" title="Enviar produtos do catalogo">
                  <Gift size={16} /><span>Catálogo</span>
                </button>
                <button className={painel === "dados" ? "ativo" : ""} onClick={() => setPainel(painel === "dados" ? null : "dados")} type="button" title="Dados e atendimento">
                  <Hand size={16} /><span>Atendimento</span>
                </button>
              </div>
              <span className={selected.automation_paused ? "wa-mode human" : "wa-mode"}>{selected.automation_paused ? "Humano" : "IA ativa"}</span>
              <button className={messageSearchOpen ? "active" : ""} onClick={() => setMessageSearchOpen((open) => !open)} type="button" aria-label="Pesquisar na conversa"><Search size={20} /></button>
              {/* Os três pontinhos saíram com a coluna da direita: abriam a
                * mesma coisa que o botão "Dados e atendimento" aqui do lado. */}
            </header>

            {messageSearchOpen ? <div className="wa-message-search"><Search size={17} /><input autoFocus value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} placeholder="Pesquisar nesta conversa" /><span>{deferredMessageSearch ? `${visibleMessages.length} resultado${visibleMessages.length === 1 ? "" : "s"}` : ""}</span><button onClick={() => { setMessageSearch(""); setMessageSearchOpen(false); }} type="button" aria-label="Fechar busca"><X size={18} /></button></div> : null}

            <div className="wa-message-wall" ref={wallRef} onScroll={handleMessageScroll}>
              {isFetchingNextPage ? <div className="wa-load-older">Carregando mensagens antigas...</div> : null}
              {loadingMessages ? <div className="wa-load-older">Carregando mensagens...</div> : null}
              {messages.length === 0 ? <div className="wa-empty-chat">Sem mensagens carregadas para esta conversa.</div> : null}
              {deferredMessageSearch && visibleMessages.length === 0 ? <div className="wa-empty-chat">Nenhuma mensagem encontrada.</div> : null}
              <MessageTimeline
                messages={visibleMessages}
                onApagar={apagarMensagem}
                incertas={incertas}
                /* Reenviar leva O MESMO identificador: se a primeira tinha
                 * saído, a API reconhece e NAO manda outra. É isso que torna
                 * o botão seguro de apertar. */
                onReenviar={(m) => sendMutation.mutate({ message: m.body ?? "", uid: m.id })}
                onDispensar={(uid) => setIncertas(({ [uid]: _tirada, ...resto }) => resto)}
              />
              {newMessageCount > 0 ? <button className="wa-new-messages" onClick={scrollToLatest} type="button"><ArrowDown size={17} />{newMessageCount} nova{newMessageCount === 1 ? "" : "s"}</button> : null}
            </div>

            {!whatsappOk && !conexaoWhatsApp.isLoading ? (
              <div className="wa-desconectado">
                <TriangleAlert size={15} />
                <span>
                  <strong>WhatsApp desconectado.</strong>{" "}
                  {whatsappSemConfig
                    ? "O gateway ainda não foi configurado."
                    : "O que você enviar fica na fila e sai quando o número voltar."}
                </span>
                <button onClick={() => onNavigate?.("settings")} type="button">Parear número</button>
              </div>
            ) : null}
            {recording ? (
              <div className="wa-gravando">
                <span className="wa-gravando-ponto" />
                <strong>Gravando</strong>
                <TempoGravando />
                <span className="wa-gravando-dica">Toque no quadrado para parar</span>
                <button onClick={cancelarGravacao} type="button" aria-label="Cancelar gravação"><X size={16} /></button>
              </div>
            ) : null}
            {previaMidia ? (
              <PreviaDeMidia
                legenda={previaMidia.legenda}
                arquivos={previaMidia.arquivos}
                onLegenda={(texto) => setPreviaMidia((atual) => (atual ? { ...atual, legenda: texto } : atual))}
                onRemover={(indice) => setPreviaMidia((atual) => {
                  if (!atual) return atual;
                  const restantes = atual.arquivos.filter((_, i) => i !== indice);
                  return restantes.length ? { ...atual, arquivos: restantes } : null;
                })}
                onCancelar={() => setPreviaMidia(null)}
                onEnviar={confirmarEnvioDeMidia}
              />
            ) : null}
            {recordedAudio ? (
              <div className="wa-audio-draft">
                <span className="wa-audio-draft-rotulo">Áudio gravado</span>
                <PlayerAudio url={recordedAudio.url} segundos={null} />
                <button className="wa-audio-draft-apagar" type="button" onClick={discardRecordedAudio} aria-label="Descartar áudio">
                  <X size={17} />
                </button>
              </div>
            ) : null}
{emojiOpen ? <div className="wa-emoji-picker" role="dialog" aria-label="Escolher emoji">{["😀","😂","😍","🥰","😊","👍","👏","🙏","❤️","🔥","🎉","✅","👀","😉","🤝","💎"].map((emoji) => <button key={emoji} onClick={() => { setDraft((value) => value + emoji); setEmojiOpen(false); composerRef.current?.focus(); }} type="button">{emoji}</button>)}</div> : null}
                        <footer className="wa-composer">
              <input ref={fileInputRef} type="file" multiple hidden onChange={(event) => handleFileChange(event.target.files)} />
              <input ref={imageInputRef} type="file" accept="image/*" multiple hidden onChange={(event) => handleImageFiles(event.target.files)} />
              <button className={emojiOpen ? "active" : ""} onClick={() => setEmojiOpen((open) => !open)} type="button" aria-label="Emoji"><Smile size={22} /></button>
              <button type="button" aria-label="Anexar arquivos" onClick={() => fileInputRef.current?.click()}><Paperclip size={22} /></button>
              <button type="button" aria-label="Enviar ate 20 imagens" onClick={() => imageInputRef.current?.click()}><Image size={22} /></button>
              <textarea
                ref={composerRef}
                aria-label="Mensagem"
                rows={1}
                onChange={(event) => setDraft(event.target.value.slice(0, 4000))}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    handleSend();
                  }
                }}
                onPaste={(event) => {
                  // Colar de um documento perdia negrito, itálico e listas,
                  // porque <textarea> só guarda texto puro. Lemos o HTML da
                  // área de transferência e convertemos para a marcação do
                  // WhatsApp, que é o formato que o cliente vai receber.
                  const html = event.clipboardData.getData("text/html");
                  if (!html) return; // texto simples: deixa o navegador colar
                  const marcado = htmlParaWhatsApp(html);
                  if (!marcado) return;
                  event.preventDefault();
                  const campo = event.currentTarget;
                  const inicio = campo.selectionStart ?? campo.value.length;
                  const fim = campo.selectionEnd ?? inicio;
                  const texto = (campo.value.slice(0, inicio) + marcado + campo.value.slice(fim)).slice(0, 4000);
                  setDraft(texto);
                  const cursor = Math.min(inicio + marcado.length, 4000);
                  requestAnimationFrame(() => campo.setSelectionRange(cursor, cursor));
                }}
                placeholder="Digite uma mensagem"
                value={draft}
              />
              {/*
                * Um botão por vez, como no WhatsApp.
                *
                * Com dois verdes lado a lado, nada diz qual é a ação principal
                * naquele momento. Sem nada escrito, o microfone é o que faz
                * sentido; com texto ou áudio pronto, é enviar.
                */}
              {/*
                * A ordem importa, e eu já errei aqui: GRAVANDO vem primeiro.
                *
                * Antes a condição era `canSend || recording`, e durante a
                * gravação aparecia o botão de enviar (desabilitado, porque não
                * havia texto). O botão de PARAR sumia: começava a gravar e não
                * havia como terminar.
                */}
              {recording ? (
                <button className="gravar recording" type="button" onClick={toggleRecording} aria-label="Parar gravação">
                  <Square size={16} />
                </button>
              ) : canSend ? (
                <button
                  className={temAudio ? "send com-audio" : "send"}
                  onClick={handleSend}
                  type="button"
                  aria-label={temAudio ? "Enviar áudio" : "Enviar"}
                >
                  <Send size={19} />
                </button>
              ) : (
                <button className="gravar" type="button" onClick={toggleRecording} aria-label="Gravar áudio">
                  <Mic size={19} />
                </button>
              )}
            </footer>
            {sendMutation.isError ? <div className="wa-chat-error">{sendMutation.error.message}</div> : null}
          </>
        ) : (
          <div className="wa-no-chat">
            <strong>Inbox pronta para mensagens reais</strong>
            <span>Configure o webhook da Meta para WhatsApp e as conversas aparecerao aqui.</span>
          </div>
        )}
      </section>

      {/* A coluna da direita saiu.
        *
        * Tudo que vivia ali — etapa, agente, status, assumir, devolver para
        * a IA, pedido, cobrança, catálogo e etiquetas — já está no cabeçalho
        * da conversa, em botões que abrem o que a pessoa pediu. Manter os
        * dois era mostrar a mesma coisa duas vezes e roubar do chat a
        * largura que ele precisa para respirar. */}
      {painel === "etiquetas" && selected ? (
        <ModalEtiquetas
          conversa={selected}
          labels={labels}
          carregando={labelsQuery.isLoading}
          salvando={tagMutation.isPending}
          erro={tagMutation.error?.message}
          efeito={efeitoEtiqueta}
          onSalvar={(tags) => tagMutation.mutate(tags)}
          onCriar={(nome) => criarLabel.mutateAsync(nome)}
          onFechar={() => { setPainel(null); setEfeitoEtiqueta(null); }}
        />
      ) : null}
      {painel === "dados" && selected ? (
        <ModalAtendimento
          conversa={selected}
          pending={actionMutation.isPending}
          erro={actionMutation.error?.message}
          onAction={(action) => actionMutation.mutate(action)}
          onNavigate={onNavigate}
          onFechar={() => setPainel(null)}
        />
      ) : null}
      {catalogOpen && selected ? <CatalogPicker loading={catalogQuery.isLoading} products={catalogProducts} onClose={() => setCatalogOpen(false)} onSend={sendCatalogInBackground} /> : null}
      {saleOpen && selected ? <SaleModal conversation={selected} products={catalogProducts} onClose={() => setSaleOpen(false)} onSaved={async () => { setSaleOpen(false); await queryClient.invalidateQueries({ queryKey: ["resource", "sales"] }); }} /> : null}
      {catalogBatch ? <div className={`catalog-batch-toast${catalogBatch.done === catalogBatch.total ? " complete" : ""}`}><span>{catalogBatch.done < catalogBatch.total ? <LoaderCircle className="spin" size={18} /> : <Check size={18} />}</span><div><strong>{catalogBatch.done < catalogBatch.total ? "Enviando produtos em segundo plano" : catalogBatch.failed ? "Envio concluído com falhas" : "Produtos enviados"}</strong><small>{catalogBatch.done}/{catalogBatch.total} enviados{catalogBatch.failed ? ` · ${catalogBatch.failed} falharam` : ""}</small></div>{catalogBatch.done === catalogBatch.total ? <button onClick={() => setCatalogBatch(null)} type="button"><X size={16} /></button> : null}</div> : null}
      {mediaBatch ? <div className={`media-batch-toast${mediaBatch.done === mediaBatch.total ? " complete" : ""}`}><span>{mediaBatch.done < mediaBatch.total ? <LoaderCircle className="spin" size={18} /> : <Check size={18} />}</span><div><strong>{mediaBatch.done < mediaBatch.total ? "Enviando midias em segundo plano" : mediaBatch.failed ? "Envio concluido com falhas" : "Midias enviadas"}</strong><small>{mediaBatch.done}/{mediaBatch.total} enviados{mediaBatch.failed ? ` · ${mediaBatch.failed} falharam` : ""}</small></div>{mediaBatch.done === mediaBatch.total ? <button onClick={() => setMediaBatch(null)} type="button"><X size={16} /></button> : null}</div> : null}
    </section>
  );
}

/**
 * Presença: o que o WhatsApp informou, não o que dá para supor.
 *
 * Antes isto saía da última mensagem — quem escreveu às 14h aparecia como
 * "visto às 14h", mesmo tendo aberto o WhatsApp às 20h sem escrever. Era
 * uma hora inventada com cara de informação.
 *
 * Agora vem de `presence_at`, que o gateway recebe do WhatsApp. E só chega
 * de quem permite: a pessoa pode esconder "visto por último" na privacidade
 * dela. Quando não chega, a tela diz que não dá para saber — "não sei" é
 * uma resposta melhor do que um palpite com cara de certeza.
 */
function Presence({ conversation, now }: { conversation: Conversation; now: number }) {
  const presenceAt = conversation.presence_at;

  if (!presenceAt) {
    return <small className="wa-presence sem-dado" title="O WhatsApp só informa de quem permite ver">
      Sem informação de presença
    </small>;
  }

  const desde = Math.max(0, now - new Date(presenceAt).getTime());

  /* "online" com 2 minutos de idade ainda vale: o WhatsApp não manda um
   * evento por segundo, e exigir atualização recente faria a bolinha
   * piscar com a pessoa parada na conversa. */
  if (conversation.presence_status === "online" && desde <= 120_000) {
    return <small className="wa-presence online"><i />Online agora</small>;
  }

  return <small className="wa-presence">Visto por ultimo {relativeSeen(desde, presenceAt)}</small>;
}

function relativeSeen(elapsed: number, seenAt: string) {
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `ha ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `ha ${hours} h`;
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(seenAt));
}


/**
 * O que vai ser enviado, antes de ir.
 *
 * Mostra cada arquivo, deixa tirar um da lista e escrever a legenda. Enter
 * envia, Esc cancela — como no WhatsApp.
 */
function PreviaDeMidia({ arquivos, legenda, onLegenda, onRemover, onCancelar, onEnviar }: {
  arquivos: File[];
  legenda: string;
  onLegenda: (texto: string) => void;
  onRemover: (indice: number) => void;
  onCancelar: () => void;
  onEnviar: () => void;
}) {
  const [urls, setUrls] = useState<string[]>([]);

  useEffect(() => {
    const criadas = arquivos.map((a) => (a.type.startsWith("image/") ? URL.createObjectURL(a) : ""));
    setUrls(criadas);
    // sem revogar, cada escolha de arquivo deixa um blob preso na memória
    return () => criadas.forEach((u) => u && URL.revokeObjectURL(u));
  }, [arquivos]);

  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => { if (evento.key === "Escape") onCancelar(); };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onCancelar]);

  const peso = arquivos.reduce((soma, a) => soma + a.size, 0);

  return (
    <div className="wa-previa">
      <header>
        <strong>{arquivos.length} arquivo{arquivos.length === 1 ? "" : "s"}</strong>
        <small>{(peso / 1024 / 1024).toFixed(1)} MB</small>
        <button onClick={onCancelar} type="button" aria-label="Cancelar envio"><X size={18} /></button>
      </header>

      <div className="wa-previa-itens">
        {arquivos.map((arquivo, indice) => (
          <div className="wa-previa-item" key={`${arquivo.name}-${indice}`}>
            {urls[indice]
              ? <img alt={arquivo.name} src={urls[indice]} />
              : <span className="wa-previa-arquivo"><Paperclip size={18} />{arquivo.name.slice(0, 18)}</span>}
            <button onClick={() => onRemover(indice)} type="button" aria-label={`Tirar ${arquivo.name}`}>
              <X size={13} />
            </button>
          </div>
        ))}
      </div>

      <div className="wa-previa-acoes">
        <input
          autoFocus
          onChange={(evento) => onLegenda(evento.target.value)}
          onKeyDown={(evento) => { if (evento.key === "Enter") { evento.preventDefault(); onEnviar(); } }}
          placeholder="Legenda (opcional)"
          value={legenda}
        />
        <button className="wa-previa-enviar" onClick={onEnviar} type="button">
          <Send size={17} />Enviar
        </button>
      </div>
    </div>
  );
}

/**
 * Cronômetro da gravação.
 *
 * Sem ele não há sinal de que o microfone está aberto — e foi exatamente o
 * que aconteceu: dava para começar a gravar sem nenhum retorno na tela.
 */
function TempoGravando() {
  const [segundos, setSegundos] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <time className="wa-gravando-tempo">
      {Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, "0")}
    </time>
  );
}

/** Qual etiqueta mostrar no botao: a etapa do funil vem antes das livres. */
function etiquetaPrincipal(conversa: Conversation, labels: LeadLabel[]): string | null {
  const marcadas = conversa.tags ?? [];
  if (!marcadas.length) return null;
  const etapa = labels.find((l) => l.kind === "etapa" && marcadas.includes(l.slug));
  if (etapa) return etapa.name;
  const livre = labels.find((l) => marcadas.includes(l.slug));
  return livre?.name ?? marcadas[0];
}

/**
 * Etiquetas do lead.
 *
 * O que marca aqui chega ao cadastro do cliente, nao fica so na conversa.
 * Por isso o rodape diz o efeito real ("etapa do cliente agora e Interesse")
 * em vez de um "salvo" generico: quem marca precisa saber o que mudou.
 */
function ModalEtiquetas({ conversa, labels, carregando, salvando, erro, efeito, onSalvar, onCriar, onFechar }: {
  conversa: Conversation;
  labels: LeadLabel[];
  carregando: boolean;
  salvando: boolean;
  erro?: string;
  efeito: { stage: string | null; total: number } | null;
  onSalvar: (tags: string[]) => void;
  onCriar: (nome: string) => Promise<LeadLabel>;
  onFechar: () => void;
}) {
  const marcadas = conversa.tags ?? [];
  const [nova, setNova] = useState("");
  const [criando, setCriando] = useState(false);
  const etapas = labels.filter((l) => l.kind === "etapa");
  const livres = labels.filter((l) => l.kind === "livre");

  function alternar(label: LeadLabel) {
    if (salvando) return;
    const tem = marcadas.includes(label.slug);
    if (tem) return onSalvar(marcadas.filter((t) => t !== label.slug));
    // etapa e exclusiva: o lead esta em uma de cada vez
    const limpa = label.kind === "etapa"
      ? marcadas.filter((t) => !etapas.some((e) => e.slug === t))
      : marcadas;
    onSalvar([...limpa, label.slug]);
  }

  async function criar() {
    const nome = nova.trim();
    if (!nome || criando) return;
    setCriando(true);
    try {
      const label = await onCriar(nome);
      setNova("");
      if (!marcadas.includes(label.slug)) onSalvar([...marcadas, label.slug]);
    } finally {
      setCriando(false);
    }
  }

  return (
    <ModalChat titulo="Etiquetas do lead" subtitulo={displayName(conversa)} icone={<Tags size={19} />} onFechar={onFechar}>
      {carregando ? <p className="wa-modal-vazio">Carregando etiquetas...</p> : null}

      <section className="wa-modal-secao">
        <h4>Etapa do funil<small>só uma por vez</small></h4>
        <div className="wa-chip-grade">
          {etapas.map((label) => (
            <button
              className={marcadas.includes(label.slug) ? "wa-chip marcado" : "wa-chip"}
              disabled={salvando}
              key={label.id}
              onClick={() => alternar(label)}
              style={{ "--chip": label.color } as React.CSSProperties}
              type="button"
            >
              <i />{label.name}
            </button>
          ))}
        </div>
      </section>

      <section className="wa-modal-secao">
        <h4>Etiquetas<small>pode marcar várias</small></h4>
        <div className="wa-chip-grade">
          {livres.map((label) => (
            <button
              className={marcadas.includes(label.slug) ? "wa-chip marcado" : "wa-chip"}
              disabled={salvando}
              key={label.id}
              onClick={() => alternar(label)}
              style={{ "--chip": label.color } as React.CSSProperties}
              type="button"
            >
              <i />{label.name}
            </button>
          ))}
          {!livres.length && !carregando ? <small className="wa-modal-vazio">Nenhuma etiqueta livre ainda.</small> : null}
        </div>
      </section>

      <div className="wa-modal-nova">
        <input
          maxLength={40}
          onChange={(event) => setNova(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void criar(); } }}
          placeholder="Criar nova etiqueta"
          value={nova}
        />
        <button disabled={!nova.trim() || criando} onClick={() => void criar()} type="button">
          {criando ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}Criar
        </button>
      </div>

      {erro ? <p className="wa-modal-erro">{erro}</p> : null}
      <footer className="wa-modal-rodape">
        {salvando ? (
          <span><LoaderCircle className="spin" size={14} /> Gravando no cliente...</span>
        ) : efeito ? (
          <span className="ok"><Check size={14} /> {efeito.stage ? `Etapa do cliente agora é "${efeito.stage}"` : "Etiquetas gravadas no cadastro do cliente"}</span>
        ) : (
          <span>O que marcar aqui vale também no cadastro do cliente.</span>
        )}
      </footer>
    </ModalChat>
  );
}

/** Dados da conversa e controle do atendimento, que antes viviam na lateral. */
function ModalAtendimento({ conversa, pending, erro, onAction, onNavigate, onFechar }: {
  conversa: Conversation;
  pending: boolean;
  erro?: string;
  onAction: (action: "take_over" | "return_to_ai" | "close") => void;
  onNavigate: (view: ViewId) => void;
  onFechar: () => void;
}) {
  return (
    <ModalChat titulo="Atendimento" subtitulo={displayName(conversa)} icone={<Hand size={19} />} onFechar={onFechar}>
      <CustomerPanel
        conversation={conversa}
        pending={pending}
        error={erro}
        onAction={onAction}
        onNavigate={onNavigate}
        onOpenCatalog={() => {}}
        onOpenSale={() => {}}
      />
    </ModalChat>
  );
}

/** Casca comum dos modais do chat: fecha no Esc, no fundo e no botao. */
function ModalChat({ titulo, subtitulo, icone, children, onFechar }: {
  titulo: string;
  subtitulo?: string;
  icone: React.ReactNode;
  children: React.ReactNode;
  onFechar: () => void;
}) {
  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => { if (evento.key === "Escape") onFechar(); };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onFechar]);

  return (
    <div className="wa-modal-fundo" onMouseDown={(event) => { if (event.target === event.currentTarget) onFechar(); }}>
      <section className="wa-modal" role="dialog" aria-modal="true" aria-label={titulo}>
        <header>
          <span className="wa-modal-icone">{icone}</span>
          <span className="wa-modal-titulo"><strong>{titulo}</strong>{subtitulo ? <small>{subtitulo}</small> : null}</span>
          <button onClick={onFechar} type="button" aria-label="Fechar"><X size={20} /></button>
        </header>
        <div className="wa-modal-corpo">{children}</div>
      </section>
    </div>
  );
}

function ConversationTags({ tags, pending, onChange }: { tags: string[]; pending: boolean; onChange: (tags: string[]) => void }) {
  const [value, setValue] = useState("");
  function add() { const tag = value.trim(); if (!tag || tags.some((item) => item.toLowerCase() === tag.toLowerCase())) return; onChange([...tags, tag]); setValue(""); }
  return <section className="conversation-tags"><header><Tags size={17} /><strong>Etiquetas</strong></header><div className="conversation-tag-list">{tags.map((tag) => <span key={tag}>{tag}<button disabled={pending} onClick={() => onChange(tags.filter((item) => item !== tag))} type="button" aria-label={`Remover ${tag}`}><X size={13} /></button></span>)}{!tags.length ? <small>Nenhuma etiqueta</small> : null}</div><div className="conversation-tag-add"><input maxLength={32} value={value} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} placeholder="Nova etiqueta" /><button disabled={pending || !value.trim()} onClick={add} type="button"><Plus size={16} /></button></div></section>;
}

function CatalogPicker({ loading, products, onClose, onSend }: { loading: boolean; products: CatalogProduct[]; onClose: () => void; onSend: (products: CatalogProduct[]) => void }) {
  const [search, setSearch] = useState(""); const [selected, setSelected] = useState<string[]>([]); const [sending, setSending] = useState(false); const [progress, setProgress] = useState(0); const [error, setError] = useState("");
  const filtered = useMemo(() => { const query = normalize(search); return products.filter((p) => !query || normalize(`${p.name ?? ""} ${p.sku ?? ""} ${p.category ?? ""}`).includes(query)); }, [products, search]);
  const keyFor = (p: CatalogProduct, index: number) => p.id || p.sku || `${p.name || "produto"}-${index}`;
  function toggle(key: string, enabled: boolean) { if (!enabled || sending) return; setError(""); setSelected((current) => { if (current.includes(key)) return current.filter((item) => item !== key); if (current.length >= 20) { setError("Você pode selecionar no máximo 20 produtos por envio."); return current; } return [...current, key]; }); }
  function sendProducts() { const chosen = products.map((product, index) => ({ product, key: keyFor(product, index) })).filter(({ product, key }) => selected.includes(key) && product.image_url).map(({ product }) => product); if (chosen.length) onSend(chosen); }
  return <div className="catalog-picker-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !sending) onClose(); }}><section className="catalog-picker" role="dialog" aria-modal="true"><header><div><span className="catalog-picker-icon"><Image size={21} /></span><span><strong>Enviar produtos</strong><small>Escolha até 20 imagens para esta conversa</small></span></div><button disabled={sending} onClick={onClose} type="button"><X size={21} /></button></header><div className="catalog-picker-toolbar"><label><Search size={17} /><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome, SKU ou categoria" /></label><strong>{selected.length}/20 selecionados</strong></div><div className="catalog-picker-grid">{loading ? <div className="catalog-picker-state"><LoaderCircle className="spin" />Carregando catálogo...</div> : null}{!loading && !filtered.length ? <div className="catalog-picker-state">Nenhum produto encontrado.</div> : null}{filtered.map((product, index) => { const key = keyFor(product, index); const checked = selected.includes(key); const enabled = Boolean(product.image_url && product.active !== false); return <button className={`catalog-picker-card${checked ? " selected" : ""}${!enabled ? " disabled" : ""}`} key={key} onClick={() => toggle(key, enabled)} type="button"><span className="catalog-picker-check">{checked ? <Check size={15} /> : null}</span><span className="catalog-picker-photo">{product.image_url ? <img src={product.image_url} alt={product.name || "Produto"} /> : <span><Image size={25} />Sem foto</span>}</span><span className="catalog-picker-copy"><strong>{product.name || "Produto sem nome"}</strong><small>{product.sku || product.category || "Sem referência"}</small><b>{currency(Number(product.price || 0))}</b></span></button>; })}</div>{error ? <p className="catalog-picker-error">{error}</p> : null}<footer><button className="catalog-picker-cancel" disabled={sending} onClick={onClose} type="button">Cancelar</button><button className="catalog-picker-send" disabled={!selected.length || sending} onClick={sendProducts} type="button">{sending ? <><LoaderCircle className="spin" size={18} />Enviando {progress}/{selected.length}</> : <><Send size={18} />Enviar {selected.length || ""} produto{selected.length === 1 ? "" : "s"}</>}</button></footer></section></div>;
}

function productCaption(product: CatalogProduct) { const price = Number(product.price || 0); return `${product.name || "Produto"}\\nCódigo: ${product.sku || "Sem código"}${price > 0 ? `\\nValor: ${currency(price)}` : ""}`; }
function currency(value: number) { return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value); }

function SaleModal({ conversation, products, onClose, onSaved }: { conversation: Conversation; products: CatalogProduct[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState({ customer_name: conversation.customer_name || "", customer_cpf: "", product_id: "", product_name: "", product_sku: "", total_price: "" }); const [saving, setSaving] = useState(false); const [error, setError] = useState("");
  // 5% de cashback, calculado em centavos inteiros
  const cashback = Math.max(0, Math.round((lerCentavos(form.total_price) ?? 0) * 0.05)) / 100;
  function chooseProduct(id: string) { const product=products.find((item)=>item.id===id); setForm((current)=>({ ...current, product_id:id, product_name:product?.name || "", product_sku:product?.sku || "", total_price:String(product?.price || "") })); }
  async function submit(event: React.FormEvent) { event.preventDefault(); setSaving(true); setError(""); try { await createSale({
        clienteNome: form.customer_name,
        clienteTelefone: conversation.channel_customer_id,
        clienteDocumento: form.customer_cpf,
        produtoNome: form.product_name,
        produtoSku: form.product_sku || undefined,
        valorCents: lerCentavos(form.total_price) ?? 0,
        canal: "whatsapp",
        origem: "trafego",
        conversationId: conversation.id,
      }); await onSaved(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao registrar venda"); } finally { setSaving(false); } }
  return <div className="sale-modal-backdrop"><form className="sale-modal" onSubmit={submit}><header><div><strong>Registrar venda</strong><small>A venda será concluída e o cashback creditado automaticamente.</small></div><button onClick={onClose} type="button"><X /></button></header><div className="sale-form"><label>Nome do cliente<input required value={form.customer_name} onChange={(e)=>setForm({...form,customer_name:e.target.value})} /></label><label>CPF<input inputMode="numeric" maxLength={14} required placeholder="000.000.000-00" value={form.customer_cpf} onChange={(e)=>setForm({...form,customer_cpf:e.target.value})} /></label><label className="wide">Produto<select required value={form.product_id} onChange={(e)=>chooseProduct(e.target.value)}><option value="">Selecione um produto</option>{products.map((p)=><option key={p.id || p.sku} value={p.id}>{p.name} · {p.sku || "sem código"}</option>)}</select></label><label>Código<input value={form.product_sku} onChange={(e)=>setForm({...form,product_sku:e.target.value})} /></label><label>Valor da venda<input inputMode="decimal" required value={form.total_price} onChange={(e)=>setForm({...form,total_price:e.target.value})} /></label><div className="sale-cashback"><Gift size={21}/><span>Cashback do comprador<strong>{currency(cashback)}</strong><small>5% creditados após o registro</small></span></div></div>{error?<p className="catalog-picker-error">{error}</p>:null}<footer><button className="catalog-picker-cancel" onClick={onClose} type="button">Cancelar</button><button className="catalog-picker-send" disabled={saving} type="submit">{saving?<LoaderCircle className="spin"/>:<ShoppingBag size={18}/>}Registrar venda</button></footer></form></div>;
}

const MessageTimeline = memo(function MessageTimeline(
  { messages, onApagar, incertas, onReenviar, onDispensar }: {
    messages: Message[];
    onApagar?: (m: Message) => void;
    incertas?: Record<string, string>;
    onReenviar?: (m: Message) => void;
    onDispensar?: (uid: string) => void;
  },
) {
  const visible = messages.filter((m) => m.message_type !== "internal_note");
  let previousDay = "";
  return <>{visible.map((message) => {
    const day = dayKey(message.created_at);
    const showDay = day !== previousDay;
    previousDay = day;
    return <span className="wa-message-group" key={message.id}>
      {showDay ? <time className="wa-day-separator">{formatDay(message.created_at)}</time> : null}
      <MessageBubble message={message} onApagar={onApagar} />
      {incertas?.[message.id] ? (
        <p className="wa-incerta" role="status">
          {incertas[message.id]}
          <button onClick={() => onReenviar?.(message)} type="button">Conferi, enviar de novo</button>
          <button onClick={() => onDispensar?.(message.id)} type="button">Já está lá, tirar o aviso</button>
        </p>
      ) : null}
    </span>;
  })}</>;
});
function MessageBubble({ message, onApagar }: { message: Message; onApagar?: (m: Message) => void }) {
  const outbound = message.direction === "outbound";
  const card = lerCardProduto(message.body);
  const temFoto = Boolean(message.media_url) && message.message_type === "image";
  const classes = ["wa-bubble", outbound ? "outbound" : "inbound"];
  if (temFoto) classes.push("com-foto");
  if (card && temFoto) classes.push("card-produto");

  return (
    <article className={classes.join(" ")}>
      <MediaPreview message={message} />
      {card && temFoto ? (
        <CardProdutoCorpo card={card} />
      ) : (
        <span>{message.body ? <TextoFormatado texto={message.body} /> : labelForMessageType(message.message_type)}</span>
      )}
      <small>{formatTime(message.created_at)} {outbound ? <DeliveryStatus status={message.status} /> : null}</small>
      {onApagar ? <AcoesDaMensagem message={message} onApagar={() => onApagar(message)} /> : null}
    </article>
  );
}

/** Mostra negrito, italico, riscado e mono em vez dos asteriscos crus. */
function TextoFormatado({ texto }: { texto: string }) {
  return (
    <>
      {separarFormatacao(texto).map((trecho, i) => {
        if (trecho.tipo === "negrito") return <strong key={i}>{trecho.valor}</strong>;
        if (trecho.tipo === "italico") return <em key={i}>{trecho.valor}</em>;
        if (trecho.tipo === "riscado") return <s key={i}>{trecho.valor}</s>;
        if (trecho.tipo === "mono") return <code key={i}>{trecho.valor}</code>;
        return <span key={i}>{trecho.valor}</span>;
      })}
    </>
  );
}

/** Card do catalogo: campos separados, mesma altura em todos. */
function CardProdutoCorpo({ card }: { card: CardProduto }) {
  return (
    <span className="wa-card-corpo">
      <strong className="wa-card-nome">{card.nome}</strong>
      {card.preco ? <b className="wa-card-preco">{card.preco}</b> : null}
      {card.nota ? <em className="wa-card-nota">{card.nota}</em> : null}
      {card.descricao ? <span className="wa-card-descricao">{card.descricao}</span> : null}
      {card.atributos || card.tamanhos || card.sku ? (
        <span className="wa-card-ficha">
          {card.atributos ? <i>{card.atributos}</i> : null}
          {card.tamanhos ? <i>Tamanhos: {card.tamanhos}</i> : null}
          {card.sku ? <i className="wa-card-sku">{card.sku}</i> : null}
        </span>
      ) : null}
    </span>
  );
}

function DeliveryStatus({ status }: { status: string | null }) {
  if (status === "sending") return <Clock3 size={13} />;
  /* Incerta: pode ter saido. Nao leva tique (seria mentira) nem o alerta
   * vermelho de falha (mandaria a pessoa reenviar). */
  if (status === "uncertain") return <CircleHelp className="wa-message-uncertain" size={14} />;
  if (status === "failed") return <CircleAlert className="wa-message-failed" size={14} />;
  if (status === "read") return <CheckCheck className="wa-message-read" size={14} />;
  if (status === "delivered") return <CheckCheck size={14} />;
  return <Check size={13} />;
}

function MediaPreview({ message }: { message: Message }) {
  // o anexo ainda está sendo baixado do WhatsApp: a mensagem já apareceu,
  // o arquivo chega em seguida
  if (!message.media_url) {
    if (message.message_type === "text") return null;
    return <span className="wa-media-chip"><LoaderCircle className="spin" size={13} />Baixando anexo...</span>;
  }

  /**
   * `aspectRatio` com a medida real reserva o espaço ANTES de a imagem
   * chegar. Sem isso a conversa pula quando a foto carrega, porque até ali o
   * navegador não sabe a altura.
   */
  const medida = message.media_width && message.media_height
    ? { aspectRatio: `${message.media_width} / ${message.media_height}` }
    : undefined;

  if (message.message_type === "image" || message.message_type === "sticker") {
    return (
      <a className="wa-media-link" href={message.media_url} target="_blank" rel="noreferrer">
        <img className="wa-media-preview" src={message.media_url} alt="" loading="lazy" style={medida} />
      </a>
    );
  }
  if (isAudioMessage(message)) {
    return <PlayerAudio url={message.media_url} segundos={message.media_seconds} deMim={message.direction === "outbound"} />;
  }
  if (message.message_type === "video") {
    return <video className="wa-media-preview" src={message.media_url} controls preload="metadata" style={medida} />;
  }
  return <a className="wa-media-chip" href={message.media_url} target="_blank" rel="noreferrer"><Paperclip size={13} />Abrir anexo</a>;
}

/**
 * Baixar e apagar, no canto do balão.
 *
 * O `download` precisa do `fetch` porque o arquivo vem de outro domínio: o
 * atributo sozinho é ignorado entre origens e o navegador só abriria numa aba.
 */
function AcoesDaMensagem({ message, onApagar }: { message: Message; onApagar: () => void }) {
  const [ocupado, setOcupado] = useState(false);

  async function baixar() {
    if (!message.media_url || ocupado) return;
    setOcupado(true);
    try {
      const resposta = await fetch(message.media_url);
      const blob = await resposta.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = nomeDoAnexo(message);
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      // bloqueado ou fora do ar: abrir em aba ainda resolve para o usuário
      window.open(message.media_url, "_blank", "noopener");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <span className="wa-bolha-acoes">
      {message.media_url ? (
        <button onClick={() => void baixar()} title="Baixar" type="button" disabled={ocupado}>
          {ocupado ? <LoaderCircle className="spin" size={13} /> : <Download size={13} />}
        </button>
      ) : null}
      <button onClick={onApagar} title="Apagar mensagem" type="button"><Trash2 size={13} /></button>
    </span>
  );
}

/** Nome com extensão, para o arquivo não cair como "download" sem tipo. */
function nomeDoAnexo(message: Message): string {
  const porTipo: Record<string, string> = {
    image: ".jpg", sticker: ".webp", video: ".mp4", audio: ".ogg", ptt: ".ogg",
  };
  const daChave = (message.media_storage_key ?? "").match(/(\.[A-Za-z0-9]{1,6})$/)?.[1];
  const extensao = daChave ?? porTipo[message.message_type] ?? "";
  const quando = new Date(message.created_at).toISOString().slice(0, 16).replace(/[:T]/g, "-");
  return `msvjoias-${quando}${extensao}`;
}

function isAudioMessage(message: Message) { return ["audio", "voice", "ptt", "voice_message"].includes(message.message_type) || /\\.(mp3|ogg|oga|wav|m4a|aac|webm)(\\?|$)/i.test(message.media_url || ""); }

function CustomerPanel({
  conversation,
  pending,
  error,
  onAction
  ,onNavigate,
  onOpenCatalog
  ,onOpenSale
}: {
  conversation: Conversation;
  pending: boolean;
  error?: string;
  onAction: (action: "take_over" | "return_to_ai" | "close") => void;
  onNavigate: (view: ViewId) => void;
  onOpenCatalog: () => void;
  onOpenSale: () => void;
}) {
  return (
    <>
      <header className="wa-side-head">
        <Avatar conversation={conversation} />
        <strong>{displayName(conversation)}</strong>
        <span><ChannelIcon channel={conversation.channel} />{channelLabel(conversation.channel)}</span>
      </header>
      <dl className="wa-facts">
        <div><dt>Identificador</dt><dd>{conversation.channel_customer_id || "Sem identificador"}</dd></div>
        <div><dt>Etapa</dt><dd>{conversation.stage || "new_lead"}</dd></div>
        <div><dt>Agente</dt><dd>{conversation.current_agent || "auto_router"}</dd></div>
        <div><dt>Status</dt><dd>{conversation.status || "ai_active"}</dd></div>
        <div><dt>Follow-up</dt><dd>{conversation.next_followup_at ? formatTime(conversation.next_followup_at) : "Sem follow-up"}</dd></div>
        <div><dt>Espera por vendedor</dt><dd className={conversation.waiting_for_seller_active ? "waiting-active" : ""}>{formatWaitingTime(conversation.waiting_for_seller_seconds)}</dd></div>
      </dl>
      <div className="wa-actions">
        <button disabled={pending || Boolean(conversation.human_takeover)} onClick={() => onAction("take_over")} type="button"><Hand size={16} />Assumir conversa</button>
        <button disabled={pending || !conversation.automation_paused} onClick={() => onAction("return_to_ai")} type="button"><Bot size={16} />Devolver para IA</button>
        <button disabled={pending || conversation.status === "closed"} onClick={() => onAction("close")} type="button"><CircleAlert size={16} />Encerrar conversa</button>
        {error ? <span className="wa-action-error">{error}</span> : null}
        <button className="secondary" onClick={onOpenSale} type="button">Criar pedido</button>
        <button className="secondary" onClick={() => onNavigate("sales")} type="button">Gerar cobrança</button>
        <button className="secondary" onClick={onOpenCatalog} type="button">Ver catálogo</button>
      </div>
    </>
  );
}

/**
 * Avatar do contato: foto do WhatsApp e ponto de presença.
 *
 * A foto vem de `/whatsapp/foto/:telefone`, que guarda o ARQUIVO no R2 — o
 * endereço que o WhatsApp devolve expira, e apontar para ele faz a foto
 * sumir horas depois sem ninguém entender. Está na documentação do sistema
 * que já roda, entre as armadilhas que mais custaram lá.
 *
 * O ponto diz online (verde), offline (vermelho) ou desconhecido (apagado).
 * Nem todo contato informa presença: quem esconde "visto por último" na
 * privacidade nunca manda esse dado, e inventar verde ou vermelho ali seria
 * afirmar o que não se sabe.
 */
function Avatar({ conversation }: { conversation: Conversation }) {
  const name = displayName(conversation);
  const [semFoto, setSemFoto] = useState(false);

  const telefone = (conversation.channel_customer_id ?? "").replace(/\D/g, "");
  const foto = conversation.customer_avatar_url
    ?? (telefone && conversation.channel === "whatsapp" ? `${API_URL}/whatsapp/foto/${telefone}` : null);

  const presenca = conversation.presence_at
    ? (conversation.presence_status === "online" ? "online" : "offline")
    : "nao-sei";

  return (
    <span className="wa-avatar-wrap">
      {foto && !semFoto ? (
        <img className="wa-avatar" src={foto} alt="" onError={() => setSemFoto(true)} />
      ) : (
        <span className={`wa-avatar fallback ${conversation.channel}`}>{name.slice(0, 1).toUpperCase()}</span>
      )}
      {/* Sem informação de presença, nenhuma bolinha.
        *
        * Antes havia um ponto cinza apagado aqui, que não dizia nada e ficava
        * mal encaixado: num avatar redondo, o canto do quadrado cai FORA do
        * círculo. O ícone do canal também saiu do avatar — o canal já está
        * escrito logo abaixo do nome, e duas bolinhas num avatar de 49px
        * disputavam o mesmo espaço. */}
      {presenca !== "nao-sei" ? (
        <span
          className={`wa-presenca-ponto ${presenca}`}
          title={presenca === "online" ? "Online agora" : "Offline"}
        />
      ) : null}
    </span>
  );
}

function ChannelIcon({ channel }: { channel: string }) {
  if (channel === "facebook") return <Facebook size={13} />;
  return <MessageCircle size={13} />;
}

/**
 * Formata telefone brasileiro: 559294668008 -> (92) 9466-8008
 * Numero de fora do Brasil sai com "+" e os digitos, sem inventar formato.
 */
function formatarTelefone(bruto: string): string | null {
  const d = bruto.replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4);
    const resto = d.slice(4);
    const meio = resto.length === 9 ? resto.slice(0, 5) : resto.slice(0, 4);
    return `(${ddd}) ${meio}-${resto.slice(-4)}`;
  }
  if (d.length >= 8 && d.length <= 15) return `+${d}`;
  return null;
}

/**
 * Titulo da conversa.
 *
 * Nunca mostra identificador interno da Meta (14 a 17 digitos) como se fosse
 * nome: aquilo nao e telefone nem nome, e so polui a lista.
 */
/** Telefone formatado para o cabecalho. Vazio quando nao e um numero de verdade. */
function telefoneDe(conversation: Conversation): string {
  const id = String(conversation.channel_customer_id ?? "").trim();
  if (/^\d{14,17}$/.test(id)) return "";   // identificador interno da Meta, nao telefone
  return formatarTelefone(id) ?? "";
}

function displayName(conversation: Conversation): string {
  const nome = (conversation.customer_name ?? "").trim();
  const id = (conversation.channel_customer_id ?? "").trim();
  const ehIdInterno = /^\d{14,17}$/.test(id);

  // nome que e so uma copia do identificador nao conta como nome
  if (nome && nome !== id) return nome;
  if (ehIdInterno) return "Contato sem número";
  return formatarTelefone(id) ?? (nome || "Cliente");
}

function channelLabel(channel: string): string {
  if (channel === "whatsapp") return "WhatsApp";
  if (channel === "facebook") return "Facebook";
  return channel;
}

function labelForMessageType(type: string): string {
  if (type === "image") return "Imagem recebida";
  if (type === "audio") return "Audio recebido";
  if (type === "video") return "Video recebido";
  if (type === "document") return "Documento recebido";
  return "Mensagem sem texto";
}

function dayKey(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatDay(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(value) === dayKey(today.toISOString())) return "Hoje";
  if (dayKey(value) === dayKey(yesterday.toISOString())) return "Ontem";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" }).format(date);
}
function formatTime(value: string | null): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

/**
 * Horario na LISTA de conversas.
 *
 * So a hora fazia conversa de junho parecer de hoje as 20:33. Aqui segue a
 * regra do proprio WhatsApp: hoje mostra a hora, ontem mostra "Ontem",
 * na semana mostra o dia, e o resto mostra a data.
 */
function formatListTime(value: string | null): string {
  if (!value) return "";
  const data = new Date(value);
  if (Number.isNaN(data.getTime())) return "";

  const hoje = new Date();
  const soDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diasAtras = Math.round((soDia(hoje) - soDia(data)) / 86_400_000);

  if (diasAtras <= 0) {
    return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(data);
  }
  if (diasAtras === 1) return "Ontem";
  if (diasAtras < 7) {
    const dia = new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(data);
    return dia.replace(".", "").replace(/^./, (c) => c.toUpperCase());
  }
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: data.getFullYear() === hoje.getFullYear() ? undefined : "2-digit",
  }).format(data);
}

function formatWaitingTime(seconds?: number | null) { if (seconds === null || seconds === undefined) return "Não medido"; if (seconds < 60) return `${seconds}s`; const minutes=Math.floor(seconds/60); if(minutes<60)return `${minutes} min`; return `${Math.floor(minutes/60)}h ${minutes%60}min`; }

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
