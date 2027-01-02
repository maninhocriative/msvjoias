# MSV Joias / ACIUM — CRM

CRM com WhatsApp e duas agentes de IA. Dono: Thiago, joalheria em Manaus/AM.

## LEIA PRIMEIRO

**[docs/antes-de-codar.md](docs/antes-de-codar.md)** — as seis checagens que
evitam o erro que eu mais cometo aqui. Leia antes de escrever código neste
repositório, não depois.

**[docs/meus-erros.md](docs/meus-erros.md)** -- os erros que eu já cometi
aqui, um por um, com a consequência real e a trava que hoje impede a
repetição. Leia quando algo parecer familiar: provavelmente é.

**Não dá para melhorar o que eu nunca vi.** Para olhar uma tela sem entrar
no sistema: `cd apps/web && npx vite dev` e abrir `/vitrine.html`. Os
componentes de verdade, dados de mentira, sem login. Use ANTES de dizer que
um desenho está pronto.

O resumo, em uma frase: **não suponha o que o sistema faz — leia.** O defeito
que isso produz é o que falha CALADO: tabela que fica vazia, trava que não
prende, INSERT que cai num `catch`. Ninguém percebe hoje; percebe meses
depois, confiando numa resposta errada.

E **prove que cada trava falha**: quebre o código de propósito, veja o teste
vermelho, restaure. Teste que só confirma a minha suposição passa verde e não
protege nada.

## Onde as coisas moram

| O quê | Onde |
|---|---|
| API (Cloudflare Worker) | `apps/api` |
| Tela (React + Vite, Pages) | `apps/web` |
| Gateway do WhatsApp (Baileys, Render) | `services/whatsapp-gateway` |
| Migrações do D1 | `packages/db/d1/migrations` |
| O que falta construir | `docs/pendencias.md` |

**Operação e agentes ficam no D1.** O Supabase guarda o login e as 43 mil
mensagens antigas, só para consulta.

## As regras que não se quebram

1. **Todo envio passa por `apps/api/src/envio/porta.ts`.** Nunca escreva em
   `outbox_messages` direto. Foi por esse buraco que saíram dez avisos
   automáticos madrugada adentro e a Meta restringiu o número da loja.
2. **Só a loja vira combinado.** O que o cliente disse é pedido, não acordo.
   Ver `apps/api/src/agentes/ficha.ts`.
3. **Ela prepara, ele confirma.** Nenhuma ação que toca alguém de fora sai
   sem o "sim" dele. A ordem inicial não substitui o sim.
4. **Telefone brasileiro passa por `chaveTelefone`.** O nono dígito foi a
   causa de 25 contatos duplicados e de a agente avisá-lo sobre ele mesmo.
5. **O repositório é PÚBLICO.** Nenhum nome, telefone ou dado de cliente em
   código, migração, comentário ou teste.

## Rodar e publicar

```bash
# os três, e olhe o resultado ANTES de publicar
(cd apps/api && npx vitest run)
(cd apps/web && npx vitest run)
(cd services/whatsapp-gateway && npx vitest run)
```

Publicar: `npx wrangler deploy` em `apps/api`; `npx vite build` e
`npx wrangler pages deploy dist --project-name=msvjoias` em `apps/web`. O
gateway sobe sozinho pelo cron quando `services/whatsapp-gateway` muda.

**CI e cron só contam como prontos depois de rodarem no ambiente deles**, não
nesta máquina.

## Como ele trabalha

- **Leia TODA a documentação que ele passar.** Não metade, não um trecho.
  Regra dita por ele com essas palavras.
- **Exercite no navegador o que mudou** antes de dizer que corrigiu.
  Conferir string no bundle não prova nada.
- Escreva em **português do Brasil**, inclusive nos comentários, nos nomes e
  nas mensagens de commit.
- Diga o que **não** foi verificado. Ele prefere saber do buraco a descobrir
  sozinho depois.
