# Arquitetura do Sistema — TV Integração

Este documento descreve a organização modular, o fluxo de dados e as fronteiras arquiteturais enforçadas no projeto.

---

## 1. Visão Geral em Camadas

O frontend é uma aplicação estática (HTML + CSS + Vanilla JS modular) empacotada por `build.py` sem dependência de bundlers pesados, hospedada diretamente via servidor estático / GitHub Pages.

```mermaid
flowchart TD
    CORE["Camada core\n00-core.js\n(Security, Storage, EventBus, Session, Store)"]
    SVC["Camada services\n02-db-service.js · 07-media-idb.js\n(Supabase REST/RPC, IndexedDB)"]
    UI["Camada ui-shell\n01-popups.js · 06-session-navigation.js · 15-notificacoes-toasts.js\n(Modais, Navegação, Sessão, Toasts)"]
    FEAT["Camada features\n03..17b\n(Ocorrências, CTRS, Checklist, Ronda, Compras,\nRecebimento, Orçamento, Equipamentos, Dashboards, Config)"]
    BOOT["Camada bootstrap\n18-init.js\n(Inicialização e Loop de Sync)"]

    BOOT --> FEAT
    BOOT --> UI
    BOOT --> SVC
    BOOT --> CORE
    FEAT --> UI
    FEAT --> SVC
    FEAT --> CORE
    UI --> SVC
    UI --> CORE
    SVC --> CORE
```

> **Regra de ouro:** dependências fluem sempre **de cima para baixo** no diagrama. Nenhuma camada pode importar `bootstrap` (`18-init.js`), e `features` não devem acoplar diretamente entre si sem exceção explícita em `architecture.rules.json`.

---

## 2. Mapa de Módulos JavaScript (`js/`)

| Camada | Módulo | Responsabilidade Principal |
| :--- | :--- | :--- |
| `core` | `00-core.js` | Chaves de storage (`KEYS`), sanitização/XSS (`Security`), `EventBus`, `Session`, `Store`, URL do relay de e-mail (`getEmailRelayUrl`) e registro de módulos (`TVApp`). |
| `services` | `02-db-service.js` | Comunicação com Supabase REST/RPC (`DBService`), criptografia de credenciais de estação, sincronização de ocorrências/histórico e status de conexão. |
| `services` | `07-media-idb.js` | Armazenamento local de anexos/mídias em IndexedDB, compressão de imagens e previews de upload. |
| `ui-shell` | `01-popups.js` | Gerenciamento global de modais (`abrirPopup`/`fecharPopup`), QuickLook de mídia e modal de entrada/turno. |
| `ui-shell` | `06-session-navigation.js` | Navegação entre abas, controle de praça ativa, UI de sessão do operador e barra lateral/superior. |
| `ui-shell` | `15-notificacoes-toasts.js` | Central de notificações internas e avisos flutuantes (`mostrarToast`). |
| `features` | `03-ocorrencias-render.js` | Renderização de cards/fichas de ocorrências, indicadores de tempo em aberto e formatação de datas BR. |
| `features` | `04-historico-data.js` | Agregação, filtragem e persistência do histórico unificado de eventos. |
| `features` | `05-resolvidas-powerbi.js` | Aba de ocorrências resolvidas, integração Power BI e orquestração de re-renderização (`renderAll`). |
| `features` | `08-recebimento.js` | Fluxo de recebimento de equipamentos/materiais e rascunhos locais. |
| `features` | `09-compras.js` | Fluxo de solicitações de compras, anexos e rascunhos. |
| `features` | `10-ctrs.js` | Relatório CTRS, seleção de profissionais/equipamentos, preview e disparo de e-mail via relay. |
| `features` | `10b-checklist.js` | Checklist operacional diário e recorrências. |
| `features` | `10c-ronda-udi.js` | Ronda técnica (UDI), detecção de não conformidades e rascunhos. |
| `features` | `11-ocorrencias-actions.js` | Criação, edição, resolução e ações sobre ocorrências. |
| `features` | `12-lixeira-arquivados.js` | Lixeira, restauração e arquivamento de registros. |
| `features` | `13-configuracoes.js` | Autenticação de operador (PBKDF2/SHA-256), primeiro acesso, recuperação de senha por código, perfil e configurações do banco. |
| `features` | `14-historico-ui.js` | Interface visual da timeline de histórico, filtros por categoria e modais de visualização. |
| `features` | `16-dashboards-metricas.js` | Indicadores operacionais, métricas de equipamentos e painéis de resumo. |
| `features` | `17-orcamento.js` | Gestão e exportação de orçamento técnico. |
| `features` | `17b-equipamentos.js` | Catálogo de equipamentos, ordenação customizada e sincronização em nuvem. |
| `bootstrap` | `18-init.js` | Orquestração inicial no carregamento da página e timer de sincronização periódica. |

---

## 3. Integrações Externas

```mermaid
flowchart LR
    WEB["Frontend Estático\n(index.html + script.js + style.css)"]
    SUPA["Supabase\n(REST API + RPCs SECURITY DEFINER)"]
    GAS["Google Apps Script Relay\n(E-mail Relatório)"]
    MAIL["E-mail Corporativo\n(MailApp)"]

    WEB -- "HTTPS (anon key + RPC)" --> SUPA
    WEB -- "POST JSON (CTRS / recuperar_senha)" --> GAS
    GAS -- "service_role key (somente server-side)" --> SUPA
    GAS -- "Envio HTML / Código 6 dígitos" --> MAIL
```

- **Segurança da chave privilegiada:** a `SUPABASE_SERVICE_ROLE_KEY` nunca existe no frontend; ela fica isolada nas *Propriedades do Script* do Google Apps Script.
- **Redefinição de senha:** o Apps Script grava apenas o hash SHA-256 do código temporário (15 min) na tabela privada `public.operadores_reset_codigo`, e o frontend valida/atualiza a senha exclusivamente via RPC `public.redefinir_senha_por_codigo` (`SECURITY DEFINER`).

---

## 4. Como Funcionam as Regras em `architecture.rules.json`

O arquivo [architecture.rules.json](architecture.rules.json) define:
- `layers`: classificação obrigatória de cada arquivo em `js/`.
- `allowedLayerDeps`: quais camadas cada camada pode consumir.
- `allowedModuleExceptions`: dívidas técnicas legadas explicitamente permitidas hoje para evitar quebra imediata, mas **congeladas** — nenhum novo acoplamento fora dessa lista passa no `python build.py --check` ou no CI.
- `allowedDuplicateWindowExports`: estados globais compartilhados legados; impede sobrescritas acidentais de novas funções em `window.*`.

### Evolução recomendada (redução de dívida técnica)
Os principais alvos para eliminar exceções legadas ao longo do tempo são:
1. Mover utilitários puros de formatação (`formatDataHoraLocal`, `formatarDataHoraBR`, `formatarTempoEmAberto`, `tagClass`) de `03-ocorrencias-render.js` para `00-core.js`.
2. Desacoplar chamadas de atualização global (`renderAll`) usando `TVApp.EventBus.emit('app:render')`.
3. Consolidar `mostrarToast` em um canal de eventos no `core` para remover a única exceção de `00-core.js → 15-notificacoes-toasts.js`.
