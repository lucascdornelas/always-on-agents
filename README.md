# Always On — MVP da Arquitetura de Bots Proativos

MVP interativo construído para apresentações técnicas sobre a arquitetura por trás de bots modernos e *always-on* (**Grok Bot**, **Muse AI**, **Dots**, **Claude Duet**), abrindo por padrão em uma **visão limpa de produto** (identidade visual Onfly) e escondendo o **Raio-X da Arquitetura** em uma aba de Dev oculta para apresentação dos módulos específicos.

> **Identidade Visual:** Construído integralmente sobre os tokens e receitas de [`docs/onfly-design-system.md`](./docs/onfly-design-system.md) (Onfly Design System).

---

## Visão de Produto vs Modo Dev (Oculto)

- **Visão de Produto (padrão em `/`):** mostra a logo da Onfly no header, sidebar espaçosa com busca, assistentes 1:1, sala compartilhada (`Duet Room`), criação simples de bots (`+ Novo Bot` com configurações avançadas recolhidas) e chat limpo com aprovações inline e `NO_OP` invisível.
- **Como destravar a aba de Dev (invisível para usuários comuns):**
  1. Atalho de teclado **`Ctrl + Shift + D`** (ou **`Cmd + Shift + D`** no macOS);
  2. **Easter Egg:** clicar **5 vezes rápidas** na logo da Onfly no header;
  3. Abrir diretamente com **`?dev=1`** na URL (`http://localhost:5173/?dev=1`).
- **Dentro do Modo Dev:**
  - Alterne entre **`Split-Screen`** (Chat + Raio-X) e **`Arquitetura Full`** (módulos ocupando a tela inteira no projetor);
  - Acesse **`Injetar Evento Externo`**, **`Settings LLM`**, **`Resetar Demo`**, os controles de palestra (pausar Worker/Outbox, falha simulada, Câmera Lenta) e o resumo didático de cada módulo clicado;
  - Clique em **`Ocultar Dev`** no header para voltar à tela de produto.

---

## Arquitetura do Backend (Mapa 1:1 com a Palestra)

```text
Handler ─► Eventbox ◄─► Worker ◄─► Agente ─► Tool Sender ─► Outbox
  ▲                        │           │            │           │
  │                        ▼           ▼            ▼           ▼
Background Job ◄─► Timers  Memória ◄───┘   Permissões & Credenciais
```

Cada bloco possui um módulo dedicado em `apps/server/src/`:
- **`handler/handler.ts`**: ponto único de entrada para mensagens do usuário, webhooks externos simulados, fan-out em sala compartilhada (com guarda `max_bot_hops`) e disparos de timers. Garante idempotência via `idempotency_key`.
- **`eventbox/repository.ts`**: fila durável em SQLite (`pending`, `processing`, `done`, `failed`, `dead_letter`) com tentativas e *lease* por `(bot_id, conversation_id)`.
- **`worker/worker.ts`**: loop contínuo com lock por conversa/bot para evitar *race condition*, carregando memória e invocando o Agente.
- **`agent/` (`agent.ts`, `providers.ts`, `simulator.ts`)**: modo híbrido com **LLM real multi-provider** (OpenAI, OpenRouter, Gemini, Anthropic) e **Simulador determinístico** offline para apresentações sem depender de chave ou internet.
- **`tool-sender/toolSender.ts`**: gateway único para tools (`send_message`, `schedule_timer`, `cancel_timer`, `save_memory`, `forget_memory`, `stay_silent`, `post_social`, `send_webhook`).
- **`permissions/service.ts`**: matriz `Allow | Require Approval | Deny`, *rate limit* por minuto e **Cofre de Credenciais** (segredos mascarados na UI, injetados somente no `Tool Sender / Outbox`, nunca expostos no prompt do LLM).
- **`outbox/repository.ts` & `outbox/dispatcher.ts`**: fila durável de efeitos colaterais com aprovação humana (`awaiting_approval`) e retry independente sem re-executar o LLM.
- **`memory/repository.ts`**: 2 camadas — janela de curto prazo da conversa e fatos/preferências/compromissos de longo prazo.
- **`timers/repository.ts` & `background-job/scheduler.ts`**: timers *one-shot* e *heartbeat* recorrente. Quando um timer vence, o `Background Job` injeta `timer.fired` no **`Handler`** (nunca chama o Agente direto).

---

## Pré-requisitos e Execução

Requer **Node.js >= 22** (usa `node:sqlite` nativo, sem compilação C++) e **pnpm**.

> No Windows PowerShell, se a política de execução bloquear `pnpm.ps1`, use `pnpm.cmd`.

```bash
pnpm.cmd install
cp .env.example .env   # opcional: adicione chaves de LLM se quiser testar modo real
pnpm.cmd dev
```

- **Frontend (Vite):** `http://localhost:5173`
- **Backend (Hono + SSE):** `http://localhost:3001`

### Scripts úteis
```bash
pnpm.cmd typecheck
pnpm.cmd build
pnpm.cmd test
```

---

## Roteiro de Demo ao Vivo (6 Atos)

> **Dica de palco:** comece mostrando o sistema na **Visão de Produto** limpa e destrave o **Modo Dev** com `Ctrl+Shift+D` (ou 5 cliques na logo da Onfly) quando for abrir a arquitetura nos bastidores.

1. **Ato 1 — O Pipeline Reativo & Câmera Lenta**
   - Destrave o Modo Dev (`Ctrl+Shift+D` ou `?dev=1`) e ative **Câmera Lenta: 650ms** na barra de controles.
   - Envie uma mensagem simples para **Muse**.
   - Mostre o fluxo acendendo bloco a bloco no diagrama: `Handler → Eventbox → Worker → Memória → Agente → Tool Sender → Outbox → Chat`.

2. **Ato 2 — Por que Eventbox + Outbox existem (Resiliência & Retry)**
   - Ative **Worker: Pausado** e envie 2 mensagens: mostre os eventos acumulando com segurança no `Eventbox` sem perder estado. Despause o Worker e observe o processamento ordenado.
   - Ative **Falha no Outbox: Simulada**, envie uma mensagem, e mostre que o `Eventbox` marcou `done` enquanto o `Outbox` ficou `failed`. Desligue a falha simulada e clique **Reenviar do Outbox** — entregando sem chamar o LLM novamente!

3. **Ato 3 — Memória de Longo Prazo**
   - Envie para **Muse**: `"Salve que prefiro deploys às sextas"`.
   - Abra a aba **Memória** e mostre o item salvo ao lado da janela de curto prazo; pergunte `"O que você lembra sobre mim?"`.

4. **Ato 4 — Proatividade Real (`Timers → Background Job → Handler`)**
   - Envie para **Muse**: `"Me lembre em 15s de revisar os slides"`.
   - Mostre o countdown na aba **Timers** (ou clique **Disparar agora**).
   - Observe o retorno no diagrama: `Timers → Background Job → Handler (timer.fired) → Eventbox → ...`.

5. **Ato 5 — Governança, Permissões & Cofre (`Tool Sender + Outbox`)**
   - Na conversa com **Grok Ops**, envie `"Dispare o webhook de ops"` e mostre o bloqueio imediato pela política `Deny`.
   - Depois envie `"Publique no social sobre a arquitetura Always On"`.
   - A ação pausa no Outbox como `awaiting_approval`. Clique **Aprovar e Enviar** na aba **Outbox** e mostre no trace que a credencial `X_OAUTH_TOKEN` foi injetada mascarada apenas no dispatch.

6. **Ato 6 — Sala Compartilhada (`Duet Room`) & `NO_OP`**
   - Selecione **Duet Room** e envie `"@Muse me lembre em 10s da demo ao vivo"`.
   - Mostre o **fan-out** do `Handler` para os 2 bots: **Muse** agenda o timer e responde, enquanto **Grok Ops** decide explicitamente **`stay_silent` (`NO_OP`)** para evitar ruído e loops infinitos.
