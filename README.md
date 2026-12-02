# Sistema Técnico & CTRS — TV Integração

Plataforma web operacional da Engenharia/TI da TV Integração para gestão de ocorrências técnicas, relatórios CTRS, checklists, rondas, compras, recebimentos, orçamento e catálogo de equipamentos por praça.

---

## Requisitos do Sistema

### Requisitos Funcionais
- **Autenticação por operador:** identificação por e-mail corporativo, criação de senha no primeiro acesso, recuperação de senha com código temporário de 6 dígitos enviado por e-mail e controle de acesso por perfil (`Tecnico`, `ADM`, `TI`, etc.).
- **Gestão de Ocorrências:** abertura, edição, anexos de mídia (IndexedDB/nuvem), indicador de tempo em aberto, resolução, histórico completo, arquivamento e lixeira.
- **Operação Diária:** relatórios CTRS com envio por e-mail, checklist recorrente, ronda técnica (UDI), controle de compras, recebimentos, orçamento e catálogo de equipamentos.
- **Multi-praça:** isolamento e alternância de visão por praça ativa.

### Requisitos Não-Funcionais
- **Zero bundler pesado:** aplicação estática (HTML/CSS/JS puro) compilada via `python build.py` para publicação direta em servidor estático / GitHub Pages.
- **Segurança:** política CSP restritiva em `index.html`, sanitização contra XSS (`TVApp.Security`), senhas com hash PBKDF2/SHA-256 e segredos sensíveis isolados fora do repositório (`config.js` e *Script Properties* do Google Apps Script).
- **Integridade garantida por CI:** validação automática de sintaxe JS, consistência de bundles, versão de cache-busting e fronteiras arquiteturais (`architecture.rules.json`) a cada push/PR na `main`.

---

## Estrutura do Projeto

```text
TvIntegracao/
├── .github/workflows/ci.yml   # Pipeline de validação automática (CI)
├── assets/                    # Ícones e recursos estáticos
├── css/                       # 15 módulos CSS fonte (compilados em style.css)
├── js/                        # 22 módulos JS fonte em camadas (compilados em script.js)
├── index.html                 # Shell HTML principal e modais
├── build.py                   # Compilador de bundles e validador de arquitetura
├── architecture.rules.json    # Regras declarativas de fronteiras entre módulos
├── config.example.js          # Modelo de configuração local (copiar para config.js)
├── AGENTS.md                  # Protocolo para agentes de IA e pré-review
├── ARCHITECTURE.md            # Mapa de camadas, módulos e integrações
├── CHANGELOG.md               # Histórico de versões
├── style.css                  # Bundle CSS gerado (não editar manualmente)
└── script.js                  # Bundle JS gerado (não editar manualmente)
```

> As pastas `database/` e arquivos `config.js` / `.env` / `docker-compose.yml` são ignorados propositalmente pelo `.gitignore` por conterem dados internos e credenciais.

---

## Setup Local

1. Copie o modelo de configuração (opcional caso utilize a chave padrão configurada na estação):
   ```bash
   cp config.example.js config.js
   ```
2. Preencha `SUPABASE_URL`, `SUPABASE_KEY` e (opcionalmente) `EMAIL_RELAY_URL` em `config.js`.
3. Sirva a pasta localmente (necessário para `crypto.subtle` / HTTPS ou `localhost`):
   ```bash
   python -m http.server 8000
   ```
4. Acesse `http://localhost:8000`.

---

## Fluxo de Build, Validação e Release

Sempre edite os arquivos fonte em `css/` e `js/` — nunca edite `style.css` ou `script.js` diretamente.

```bash
# 1. Compilar bundles CSS/JS e validar arquitetura + sintaxe + HTML
python build.py

# 2. Compilar e atualizar cache-busting (?v=...) no index.html para uma nova versão
python build.py --bump 20.2

# 3. Rodar apenas validação estrita (mesmo comando executado no CI)
python build.py --check
```

### Versionamento e Tags (Recomendado)
Para facilitar o isolamento rápido de regressões entre versões em produção, crie uma tag Git anotada a cada release na `main`:

```bash
git tag -a v0.20.1 -m "Beta 20.1 — Correção de cache e botões nativos na recuperação de senha"
git push origin v0.20.1
```

---

## Checklist de QA (Validação Externa / Client Agent)

Antes de publicar uma nova versão na `main`, valide no navegador (com console aberto, zero erros):

- [ ] `python build.py --check` passou com `[CHECK OK]`.
- [ ] **Login & Recuperação:** e-mail cadastrado reconhecido, primeiro acesso funciona, botão **Esqueci minha senha** abre o painel de código e reenvio respeita o cooldown.
- [ ] **Permissões:** perfil operacional não visualiza nem executa ações exclusivas de administração.
- [ ] **Ocorrências:** abrir, editar, anexar mídia, resolver e conferir tempo em aberto e datas no formato `dd/mm/aaaa · HH:mm`.
- [ ] **Módulos críticos alterados:** verificar CTRS, Checklist, Ronda, Compras, Recebimento, Orçamento ou Equipamentos conforme o escopo da mudança.
- [ ] **Cache:** versões `?v=` de `style.css` e `script.js` atualizadas e idênticas no `index.html`.
