# Gateway do WhatsApp — MSV Joias

Fica entre o WhatsApp e o CRM. Só ele conhece o Baileys; o CRM fala por HTTP.

## Por que existe

O Worker da Cloudflare não mantém conexão aberta, e o WhatsApp Web exige uma.
Então o gateway roda num processo Node comum, com a sessão guardada (cifrada)
no CRM — no Render o disco some a cada deploy, e sem cópia todo deploy pediria
QR de novo.

## Travas que protegem o número

| trava | o que faz |
|---|---|
| fila | uma mensagem por vez; o CRM nunca envia direto |
| intervalo sorteado | 20–70s entre envios, não um valor cravado |
| "digitando" | ~45ms por caractere, ±25%, antes de cada mensagem |
| teto | 30/hora, 100/dia |
| pausa após falha | 3 falhas seguidas, para por 1 hora |
| spintax | varia a saudação; **recusa número dentro de spintax** |

Resposta a quem acabou de escrever não passa pelo teto diário: conversa é
conversa. O teto existe para o que o sistema manda por conta própria.

## Variáveis

| variável | para que |
|---|---|
| `API_TOKEN` | quem pode chamar este gateway (o CRM) |
| `CRM_URL` | a API do CRM |
| `CRM_TOKEN` | o que o CRM aceita deste gateway |
| `SESSION_KEY` | cifra a cópia da sessão **(sem ela, a cópia fica em claro)** |
| `ALERTA_WEBHOOK` | para onde avisar quando a conexão cair (opcional) |
| `CHANNEL_ACCOUNT_ID` | identifica este número quando houver mais de um |

## Rotas

Todas exigem `Authorization: Bearer <API_TOKEN>`, menos `/saude`.

- `GET /saude` — o Render consulta esta
- `GET /status` — estado da conexão e do ritmo
- `GET /qr` — QR Code para parear
- `POST /disconnect` — encerra e apaga a sessão
- `POST /enviar` — envio avulso `{telefone, texto}`
- `POST /fila/rodar` — faz a fila andar agora
