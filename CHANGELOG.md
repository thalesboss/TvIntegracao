# Changelog

Todas as mudanças relevantes deste projeto são registradas neste arquivo.

O formato é inspirado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

---

## [Beta 22] - 2026-12-02

### Adicionado
- Preenchimento automático do destinatário padrão no **Relatório de Transmissões (Vivos)** a partir da tabela `configuracoes_praca` no Supabase somente quando a estação está conectada ao banco (em branco no modo offline e sem exposição de e-mails corporativos no código público).
- Botão **+ Nova Observação** na página **Observações**, permitindo criar observações diretamente com o mesmo formulário de Ocorrências, seletor opcional de tempo de acompanhamento e finalização direta como **Concluído** (tanto no card quanto na ficha de detalhes).

### Alterado
- Página *Em Observação* renomeada para **Observações** e reposicionada no menu lateral esquerdo logo abaixo de **Ocorrências**, mantendo o recebimento de ocorrências enviadas em monitoramento pós-reparo.

---

## [Beta 21] - 2026-12-02

### Adicionado
- `architecture.rules.json`: regras declarativas de camadas (`core`, `services`, `ui-shell`, `features`, `bootstrap`), exceções legadas explícitas e proteção contra duplicação de globais `window.*`.
- Validação arquitetural, checagem de arquivos órfãos em `css/`/`js/`, verificação de sincronia de bundles (`--check`) e validação de consistência de cache-busting (`?v=`) integradas ao `build.py`.
- `.github/workflows/ci.yml`: pipeline de CI automático em `push` e `pull_request` para `main`.
- Documentação profissional de engenharia: `README.md`, `ARCHITECTURE.md`, `AGENTS.md` e `CHANGELOG.md`.

### Removido
- Asset órfão `assets/images/logo-tv-integracao-relatorio.png` (20 KB, sem referências no projeto).
- Blocos JS mortos em `02-db-service.js`, `04-historico-data.js`, `06-session-navigation.js`, `10b-checklist.js`, `10c-ronda-udi.js` e `13-configuracoes.js` (lookups de IDs inexistentes no DOM, assinaturas de sync nunca lidas, aliases globais sem uso e função obsoleta `aplicarTemaSistema`).
- Regras e variáveis CSS sem uso em `cards.css`, `checklist.css`, `layouts.css`, `ocorrencias.css`, `quicklook.css`, `sidebar.css`, `topbar.css` e `variables.css`.

---

## [Beta 20.1] - 2026-11-30 (`48094df`)

### Corrigido
- Substituídos os links `javascript:void(0)` da tela de login (*Trocar e-mail*, *Esqueci minha senha*, *Voltar ao login* e *Reenviar código*) por `<button type="button">` nativos.
- Atualizado cache-busting de `style.css` e `script.js` para `?v=20.0` no `index.html`.

---

## [Beta 20] - 2026-11-30 (`67380dd`)

### Adicionado
- Fluxo de **Esqueci minha senha** por e-mail com código temporário de 6 dígitos (válido por 15 minutos) integrado ao Google Apps Script e validação segura via RPC no Supabase.
- Centralização do endpoint do relay de e-mail em `TVApp.getEmailRelayUrl()` (`js/00-core.js`).

### Alterado
- Removida a exigência da *Chave de Acesso da Estação* no primeiro acesso, permitindo criação da primeira senha diretamente de qualquer computador por operadores cadastrados.

---

## [Beta 19] - 2026-11-25 (`50b78a0`)

### Adicionado
- Indicador de tempo em aberto nos cards e na ficha de ocorrências com destaque visual para registros antigos ou vencidos.

### Alterado
- Modal de Ocorrências reformulado com layout mais limpo e botão rápido para *Resolver* direto pela ficha.
- Datas de abertura, fechamento e histórico padronizadas no formato brasileiro (`dd/mm/aaaa · HH:mm`).
- Reforço amplo de segurança (proteção contra XSS, bloqueio de uploads inseguros, limpeza completa de sessão ao sair, controle de perfil em ações administrativas e política CSP atualizada).
- Separação modular em modo estrito, unificação das chamadas ao banco e eliminação de disparos duplicados ao criar/resolver ocorrências.

---

## [Beta 18.1] - 2026-11-18 (`9b4daae`)
- Ajustes incrementais sobre a `Beta 18`.

## [Beta 18] - 2026-11-17 (`915f998`)
- Evoluções operacionais e ajustes de módulos.

## [Beta 17] - 2026-11-16 (`0fd6e65`)
- Melhorias gerais de interface e fluxos internos.

## [Beta 16] - 2026-11-13 (`e814577`)
- Atualizações de funcionalidades operacionais.

## [Beta 15] - 2026-11-10 (`0b172fc`)
- Interface Liquid Glass, suporte a links em ocorrências, autoria automática e melhorias de segurança.
