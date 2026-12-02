# AGENTS.md — Guia de Engenharia Assistida por IA (TV Integração)

Este arquivo define o protocolo obrigatório para qualquer agente de IA (Antigravity, Codex, Claude Code, Cursor, etc.) ou desenvolvedor que atuar neste repositório.

---

## 1. Pré-Review de Contexto ("Antes e Depois")

Antes de implementar qualquer nova tela, mudança de arquitetura, alteração de fluxo de autenticação/banco ou criação de nova estrutura de dados:

1. Leia [ARCHITECTURE.md](ARCHITECTURE.md) e [architecture.rules.json](architecture.rules.json).
2. Mapeie **como funciona hoje** e **todos os arquivos/módulos impactados**.
3. Apresente um resumo objetivo de **Antes → Depois** antes de editar múltiplos arquivos, mantendo as mudanças cirúrgicas e evitando reescrever código não relacionado.

---

## 2. Regras de Arquitetura e Modularização

O projeto usa arquitetura em camadas enforçada automaticamente por `build.py` e CI (`.github/workflows/ci.yml`) com base em `architecture.rules.json`:

```
core (00-core.js)
  ↓
services (02-db-service.js, 07-media-idb.js)
  ↓
ui-shell (01-popups.js, 06-session-navigation.js, 15-notificacoes-toasts.js)
  ↓
features (03..17b)
  ↓
bootstrap (18-init.js)
```

### Regras obrigatórias:
- **Nunca** introduza dependência de camada inferior para camada superior (ex.: `core` não depende de `features`, nenhum módulo pode depender de `18-init.js`).
- **Nunca** crie novos acoplamentos diretos `window.<funcao>` entre módulos de `features`. Prefira comunicação via `TVApp.EventBus` ou estado compartilhado em `TVApp.Store`.
- **Nunca** sobrescreva uma propriedade `window.*` já exportada por outro módulo.
- Se uma nova exceção entre módulos for estritamente necessária, ela deve ser justificada e declarada explicitamente em `architecture.rules.json`.
- Sempre que refatorar um módulo legado, busque **remover** exceções existentes em `architecture.rules.json` em vez de adicionar novas.

---

## 3. Disciplina de Build, Cache e Versionamento

- **Nunca edite `script.js` ou `style.css` diretamente.** Eles são artefatos gerados por `build.py` a partir de `js/` e `css/`.
- Sempre que alterar qualquer arquivo em `js/` ou `css/`:
  1. Execute `python build.py` (ou `python build.py --bump <versao>` em releases).
  2. Execute `python build.py --check` e confirme `[CHECK OK]`.
- Em releases na `main`:
  - Mantenha `style.css?v=` e `script.js?v=` com a **mesma versão** no `index.html` (validado automaticamente pelo `build.py`).
  - Atualize o [CHANGELOG.md](CHANGELOG.md).
  - Crie uma tag Git anotada para rastrear regressões facilmente:
    ```bash
    git tag -a v0.<versao> -m "Beta <versao> — <resumo curto>"
    git push origin v0.<versao>
    ```

---

## 4. "Linha de Chegada" e Validação Externa (Client Agent)

Escrever código não é o fim da tarefa. Uma mudança só está pronta quando passa por:

1. **Validação estática:** `python build.py --check` retorna código `0` (sintaxe JS via Node, integridade de IDs e versões no `index.html`, arquitetura e sincronia de bundles).
2. **Validação funcional como operador real (Client Agent / navegador):**
   - Tela de login: reconhecimento de e-mail, primeiro acesso, senha incorreta, fluxo **Esqueci minha senha** (sem `javascript:void(0)` ou erro no console).
   - Permissões por perfil: ações administrativas bloqueadas para perfis não autorizados.
   - Fluxos críticos alterados (Ocorrências, CTRS, Checklist, Ronda, Compras, Recebimento, Orçamento, Equipamentos) verificados visualmente sem erros no console do navegador.
   - **Atenção:** nunca execute testes destrutivos contra dados reais de produção no Supabase.

---

## 5. Segurança e Higiene

- **Nunca** versione `config.js`, `.env`, chaves Supabase (`anon`, `service_role`, `sb_secret_*`), URLs privadas de webhook/Apps Script ou arquivos de `database/`.
- Toda interpolação de dados externos/usuário em HTML deve passar por `TVApp.Security.escapeHTML`, `escapeJSString`, `sanitizeMediaUrl` ou `sanitizeExternalUrl`.
- Respeite a política CSP definida no `<meta http-equiv="Content-Security-Policy">` de `index.html` — prefira `<button type="button">` em vez de `<a href="javascript:void(0)">`.
