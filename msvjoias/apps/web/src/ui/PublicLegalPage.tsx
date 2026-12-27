import { ArrowLeft, FileText, Scale, ShieldCheck, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

export type PublicLegalPageId = "privacy" | "terms" | "deletion";
type Section = { title: string; content: ReactNode };
type Document = { label: string; title: string; description: string; icon: ReactNode; sections: Section[] };
const EMAIL = "contato.thiagordesigner@gmail.com";

const documents: Record<PublicLegalPageId, Document> = {
  privacy: { label: "Documento legal", title: "Política de Privacidade", description: "Como o MSV Acium coleta, utiliza, armazena e protege dados pessoais.", icon: <ShieldCheck size={26} />, sections: [
    { title: "1. Dados coletados", content: "Podemos coletar nome, telefone, e-mail, dados de cadastro, histórico de atendimento, mensagens de canais integrados e informações necessárias à operação comercial." },
    { title: "2. Uso dos dados", content: "Usamos os dados para autenticação, atendimento, gestão de vendas e produtos, organização de contatos, automações, relatórios, segurança e melhoria do serviço." },
    { title: "3. Compartilhamento", content: "Não vendemos dados pessoais. Informações são compartilhadas apenas com fornecedores essenciais à operação, sob medidas de proteção, ou por obrigação legal." },
    { title: "4. Segurança e retenção", content: "Adotamos medidas técnicas e administrativas contra acesso, perda, alteração ou divulgação indevida. Mantemos os dados somente pelo tempo necessário ou exigido por lei." },
    { title: "5. Direitos do titular", content: "Nos termos da LGPD, o titular pode solicitar confirmação, acesso, correção, portabilidade, anonimização, bloqueio ou exclusão dos dados, quando aplicável." },
    { title: "6. Contato", content: <>Para exercer seus direitos, escreva para <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.</> }
  ]},
  terms: { label: "Documento legal", title: "Termos de Serviço", description: "Condições para acesso e uso da plataforma comercial MSV Acium.", icon: <Scale size={26} />, sections: [
    { title: "1. Aceitação", content: "Ao acessar o MSV Acium, o usuário declara que leu e concorda com estes termos e com a Política de Privacidade." },
    { title: "2. Uso permitido", content: "A plataforma deve ser usada somente para atividades legítimas de gestão comercial, atendimento, vendas e acompanhamento operacional, conforme a legislação." },
    { title: "3. Conta e credenciais", content: "O usuário é responsável pela segurança das credenciais e pelas ações em sua conta. Acesso indevido ou compartilhamento não autorizado pode causar suspensão." },
    { title: "4. Conteúdo e dados", content: "O usuário deve possuir autorização para inserir e tratar dados e conteúdos na plataforma, mantendo-os corretos e respeitando direitos de terceiros." },
    { title: "5. Disponibilidade", content: "Buscamos manter o serviço seguro e disponível, mas podem ocorrer interrupções por manutenção, atualizações, integrações externas ou eventos fora do nosso controle." },
    { title: "6. Alterações e contato", content: <>Os termos podem ser atualizados conforme o serviço ou a lei. Dúvidas: <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.</> }
  ]},
  deletion: { label: "Instruções de privacidade", title: "Exclusão de Dados do Usuário", description: "Como solicitar a exclusão dos dados associados à sua conta e às integrações do MSV Acium.", icon: <Trash2 size={26} />, sections: [
    { title: "1. Envie a solicitação", content: <>Envie um e-mail para <a href={`mailto:${EMAIL}?subject=Solicitação de exclusão de dados`}>{EMAIL}</a> com o assunto “Solicitação de exclusão de dados”.</> },
    { title: "2. Informe seus dados", content: "Inclua nome completo, e-mail e telefone usados no cadastro e indique os dados ou integrações que deseja excluir. Não envie sua senha." },
    { title: "3. Confirmação de identidade", content: "Para proteger o titular, poderemos solicitar informações adicionais que comprovem sua identidade ou representação autorizada." },
    { title: "4. Processamento", content: "Após a validação, os dados elegíveis serão excluídos ou anonimizados e enviaremos uma confirmação ao canal informado." },
    { title: "5. Retenção legal", content: "Alguns registros podem ser conservados pelo período exigido por lei, para prevenção a fraudes, obrigações legais ou exercício regular de direitos." },
    { title: "6. Plataformas externas", content: "Quando aplicável, remova também a autorização do aplicativo nas configurações da plataforma externa, como Facebook ou Instagram." }
  ]}
};

export function getPublicLegalPage(pathname: string): PublicLegalPageId | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (["/privacidade", "/politica-de-privacidade"].includes(path)) return "privacy";
  if (["/termos-de-servico", "/termos"].includes(path)) return "terms";
  if (["/exclusao-de-dados", "/data-deletion"].includes(path)) return "deletion";
  return null;
}

export function PublicLegalPage({ page }: { page: PublicLegalPageId }) {
  const document = documents[page];
  return <main className="legal-shell">
    <header className="legal-header"><a href="/"><ArrowLeft size={17} /> Voltar ao login</a><strong>MSV</strong></header>
    <article className="legal-document">
      <div className="legal-hero"><span>{document.icon}</span><small>{document.label}</small><h1>{document.title}</h1><p>{document.description}</p><em>Última atualização: 20 de julho de 2026</em></div>
      <div className="legal-sections">{document.sections.map(section => <section key={section.title}><i><FileText size={18} /></i><div><h2>{section.title}</h2><p>{section.content}</p></div></section>)}</div>
    </article>
    <footer className="legal-footer">© 2026 MSV Acium · Todos os direitos reservados.</footer>
  </main>;
}