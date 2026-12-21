(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('equipamentos', function (app) {
    var KEYS       = app.KEYS;
    var Security   = app.Security;
    var Markers    = app.Markers;
    var Storage    = app.Storage;
    var EventBus   = app.EventBus;
    var Session    = app.Session;
    var Store      = app.Store;
    var Utils      = app.Utils;
    var UI         = app.UI;
    var escapeHTML       = Security.escapeHTML;
    var escapeJSString   = Security.escapeJSString;
    var sanitizeMediaUrl = Security.sanitizeMediaUrl;

    function getPracaAtual() { return typeof window.getPracaAtual === 'function' ? window.getPracaAtual() : Session.getPracaAtual(); }
    function getUsuarioAtual() { return Session.getUserName(); }
    function formatDataHoraLocal(v) { return Utils.formatDataHoraLocal(v); }
    function abrirPopup(id) { if (typeof window.abrirPopup === 'function') window.abrirPopup(id); }
    function fecharPopup(id) { if (typeof window.fecharPopup === 'function') window.fecharPopup(id); }
    function mostrarToast(t, m, tp) { app.notify(t, m, tp); }
    function carregarDashboardMetricsStore() { if (typeof window.carregarDashboardMetricsStore === 'function') window.carregarDashboardMetricsStore(); }
    function salvarDashboardMetricsStore() { if (typeof window.salvarDashboardMetricsStore === 'function') window.salvarDashboardMetricsStore(); }
    function atualizarSelectsEquipamentosCTRS() { if (typeof window.atualizarSelectsEquipamentosCTRS === 'function') window.atualizarSelectsEquipamentosCTRS(); }
    function atualizarSelectEquipamentosNovaOc() { if (typeof window.atualizarSelectEquipamentosNovaOc === 'function') window.atualizarSelectEquipamentosNovaOc(); }
    function renderDashboards() { if (typeof window.renderDashboards === 'function') window.renderDashboards(); }
    function renderLixeira() { if (typeof window.renderLixeira === 'function') window.renderLixeira(); }
    function saveLixeira(l) { if (typeof window.saveLixeira === 'function') window.saveLixeira(l); }
    function salvarItemLixeiraNuvem(it) { return typeof window.salvarItemLixeiraNuvem === 'function' ? window.salvarItemLixeiraNuvem(it) : Promise.resolve(false); }
    function validarNova() { if (typeof window.validarNova === 'function') window.validarNova(); }
    function atualizarBotoesFiltroTimelineModal(a, b, c, d, e) { if (typeof window.atualizarBotoesFiltroTimelineModal === 'function') window.atualizarBotoesFiltroTimelineModal(a, b, c, d, e); }
    function renderCardsTimelineMistaHTML(a, b, c, d, e) { return typeof window.renderCardsTimelineMistaHTML === 'function' ? window.renderCardsTimelineMistaHTML(a, b, c, d, e) : ''; }

    var EQUIPAMENTOS_STORAGE_KEY = KEYS.EQUIPAMENTOS_CACHE;
    var ORDEM_EQUIPAMENTOS_STORAGE_KEY = KEYS.EQUIPAMENTOS_ORDEM || 'tv_equipamentos_ordem_custom_v1';
    var VIEW_MODE_KEY = 'tv_equipamentos_view_mode_v2';

    window._equipamentosSyncInicialConcluido = false;
    var _eqSchemaMode = 'auto'; // 'auto' | 'v2' | 'v1-compat'
    var _eqCriadoEmIso = false;
    var _eqAtualizadoEmIso = false;
    var _eqEventosTabelaIndisponivel = false;
    var _eqPendingSaveIds = {};
    var _eqSyncInFlight = null;

    var TAGS_PADRAO_EQUIPAMENTOS = ['LiveU', 'Transmissão', 'Estúdio', 'Áudio', 'Vídeo', 'RF', 'Rede/Fibra', 'TI', 'Satélite', 'Energia'];

    var EQUIPAMENTOS_SEED_JF = [
      { id: 'eq_jf_liveu1',   codigo_patrimonio: 'PAT-JF-001', numero_serie: 'SN-LU600-01',  nome: 'LIVE U1',      categoria: 'Mochilink / LiveU', fabricante_modelo: 'LiveU LU600 HEVC',        praca: 'Juiz de Fora', setor_local: 'Jornalismo Externo',   tags: ['LiveU', 'Transmissão'],       criticidade: 'critico', status_operacional: 'operacional', obs_tecnicas: 'Unidade móvel principal para entradas ao vivo externas.' },
      { id: 'eq_jf_liveu2',   codigo_patrimonio: 'PAT-JF-002', numero_serie: 'SN-LU600-02',  nome: 'LIVE U2',      categoria: 'Mochilink / LiveU', fabricante_modelo: 'LiveU LU600 HEVC',        praca: 'Juiz de Fora', setor_local: 'Jornalismo Externo',   tags: ['LiveU', 'Transmissão'],       criticidade: 'critico', status_operacional: 'operacional', obs_tecnicas: 'Unidade móvel de reportagem externa.' },
      { id: 'eq_jf_liveu3',   codigo_patrimonio: 'PAT-JF-003', numero_serie: 'SN-LU600-03',  nome: 'LIVE U3',      categoria: 'Mochilink / LiveU', fabricante_modelo: 'LiveU LU600 HEVC',        praca: 'Juiz de Fora', setor_local: 'Jornalismo Externo',   tags: ['LiveU', 'Transmissão'],       criticidade: 'alto',    status_operacional: 'operacional', obs_tecnicas: 'Unidade móvel de reportagem externa.' },
      { id: 'eq_jf_liveu4',   codigo_patrimonio: 'PAT-JF-004', numero_serie: 'SN-LU300-04',  nome: 'LIVE U4',      categoria: 'Mochilink / LiveU', fabricante_modelo: 'LiveU LU300 Compact',     praca: 'Juiz de Fora', setor_local: 'Jornalismo Externo',   tags: ['LiveU', 'Transmissão'],       criticidade: 'alto',    status_operacional: 'operacional', obs_tecnicas: 'Mochilink compacto para transmissões ágeis.' },
      { id: 'eq_jf_lusmart',  codigo_patrimonio: 'PAT-JF-005', numero_serie: 'SN-SMART-01',  nome: 'LIVE U SMART', categoria: 'Mochilink / LiveU', fabricante_modelo: 'LiveU Smart Mobile',      praca: 'Juiz de Fora', setor_local: 'Jornalismo Externo',   tags: ['LiveU', 'Transmissão'],       criticidade: 'normal',  status_operacional: 'operacional', obs_tecnicas: 'Licença de transmissão via smartphone para plantão.' },
      { id: 'eq_jf_redacao',  codigo_patrimonio: 'PAT-JF-006', numero_serie: 'SN-STUDIO-01', nome: 'REDAÇÃO',      categoria: 'Câmera / Estúdio',  fabricante_modelo: 'Ponto Fixo SDI Redação',  praca: 'Juiz de Fora', setor_local: 'Redação Jornalismo',   tags: ['Estúdio', 'Vídeo'],           criticidade: 'critico', status_operacional: 'operacional', obs_tecnicas: 'Ponto de câmera fixa e áudio no estúdio da redação.' },
      { id: 'eq_jf_kmj',      codigo_patrimonio: 'PAT-JF-007', numero_serie: 'SN-KMJ-001',   nome: 'KMJ',          categoria: 'Infraestrutura',    fabricante_modelo: 'Enlace Dedicado KMJ',     praca: 'Juiz de Fora', setor_local: 'Central Técnica / MCR',tags: ['Rede/Fibra', 'Transmissão'],  criticidade: 'critico', status_operacional: 'operacional', obs_tecnicas: 'Rota de contribuição e enlace dedicado.' },
      { id: 'eq_jf_netpraca', codigo_patrimonio: 'PAT-JF-008', numero_serie: 'SN-NET-001',   nome: 'NET PRAÇA',    categoria: 'Link de Internet',  fabricante_modelo: 'Fibra Dedicada Praça',    praca: 'Juiz de Fora', setor_local: 'Externo / Praça',      tags: ['Rede/Fibra'],                 criticidade: 'alto',    status_operacional: 'operacional', obs_tecnicas: 'Ponto de rede externa para transmissões na praça.' },
      { id: 'eq_jf_netport',  codigo_patrimonio: 'PAT-JF-009', numero_serie: 'SN-NET-002',   nome: 'NET PORTARIA', categoria: 'Link de Internet',  fabricante_modelo: 'Ponto Rede Portaria',     praca: 'Juiz de Fora', setor_local: 'Portaria Principal',   tags: ['Rede/Fibra'],                 criticidade: 'normal',  status_operacional: 'operacional', obs_tecnicas: 'Ponto de conectividade próximo à portaria.' },
      { id: 'eq_jf_fmtnet',   codigo_patrimonio: 'PAT-JF-010', numero_serie: 'SN-NET-003',   nome: 'FORMATOS NET', categoria: 'Link de Internet',  fabricante_modelo: 'Codec / Link IP Formatos',praca: 'Juiz de Fora', setor_local: 'Central Técnica',      tags: ['Rede/Fibra', 'Vídeo'],        criticidade: 'alto',    status_operacional: 'operacional', obs_tecnicas: 'Recepção e envio de formatos via rede IP.' },
      { id: 'eq_jf_net2',     codigo_patrimonio: 'PAT-JF-011', numero_serie: 'SN-SW-2AND',   nome: 'NET 2º ANDAR', categoria: 'Link de Internet',  fabricante_modelo: 'Switch / Ponto 2º Andar', praca: 'Juiz de Fora', setor_local: '2º Andar',             tags: ['Rede/Fibra'],                 criticidade: 'normal',  status_operacional: 'operacional', obs_tecnicas: 'Infraestrutura de rede do 2º andar.' },
      { id: 'eq_jf_net3',     codigo_patrimonio: 'PAT-JF-012', numero_serie: 'SN-SW-3AND',   nome: 'NET 3º ANDAR', categoria: 'Link de Internet',  fabricante_modelo: 'Switch / Ponto 3º Andar', praca: 'Juiz de Fora', setor_local: '3º Andar',             tags: ['Rede/Fibra'],                 criticidade: 'normal',  status_operacional: 'operacional', obs_tecnicas: 'Infraestrutura de rede do 3º andar.' },
      { id: 'eq_jf_net4',     codigo_patrimonio: 'PAT-JF-013', numero_serie: 'SN-SW-4AND',   nome: 'NET 4º ANDAR', categoria: 'Link de Internet',  fabricante_modelo: 'Switch / Ponto 4º Andar', praca: 'Juiz de Fora', setor_local: '4º Andar',             tags: ['Rede/Fibra'],                 criticidade: 'normal',  status_operacional: 'operacional', obs_tecnicas: 'Infraestrutura de rede do 4º andar.' }
    ];

    var catalogoEquipamentos = Store.catalogoEquipamentos || [];
    var filtroEquipamentoTag = 'todos';
    var filtroKpiAtivo = 'todos';
    var modoVisualizacaoEq = Storage.getText(VIEW_MODE_KEY, 'cards') === 'table' ? 'table' : 'cards';
    var tagsSelecionadasModalEq = [];
    var fotoUrlModalEq = '';
    var dadosTagsModalEq = {};
    var eqFichaAbertaId = null;
    var eqFichaAbaAtiva = 'resumo';
    var filtroTimelineFichaAtual = 'todos';
    var liveuModalTargetEqId = null;
    var liveuSlotsDraft = [];
    var redeModalTargetEqId = null;
    var csvParsedRowsDraft = [];

    /* ─── 1. Utilitários de Normalização, Datas e Sanitização ─── */
    function safeEqMedia(src) {
      if (!src || typeof src !== 'string') return '';
      return sanitizeMediaUrl(src);
    }

    function atualizarSyncPill(estado, texto) {
      var pill = document.getElementById('eq-sync-status-pill');
      if (!pill) return;
      pill.className = 'eq-sync-pill' + (estado ? (' ' + estado) : '');
      var ico = estado === 'synced' ? 'check-circle-2' : estado === 'saving' ? 'loader-2' : estado === 'error' ? 'alert-triangle' : 'database';
      pill.innerHTML = '<i data-lucide="' + ico + '" style="width:12px;height:12px;"></i> ' + escapeHTML(texto || 'Banco');
      if (UI) UI.refreshIcons(pill);
    }

    function normalizarDadosLiveU(raw) {
      if (!raw || typeof raw !== 'object') {
        return { chips_modens_tv: '', obs_geral: '', slots: [] };
      }
      var slotsArr = Array.isArray(raw.slots) ? raw.slots.map(function (s) {
        if (!s || typeof s !== 'object') return null;
        return {
          operadora: String(s.operadora || 'Vivo').trim(),
          numero_chip: String(s.numero_chip || '').trim(),
          telefone: String(s.telefone || '').trim(),
          imei: String(s.imei || '').trim(),
          inserido: String(s.inserido || 'Desconhecido').trim(),
          imagens: Array.isArray(s.imagens) ? s.imagens.filter(Boolean) : []
        };
      }).filter(Boolean) : [];
      return {
        chips_modens_tv: String(raw.chips_modens_tv || '').trim(),
        obs_geral: String(raw.obs_geral || '').trim(),
        slots: slotsArr
      };
    }

    function normalizarDadosRede(raw) {
      if (!raw || typeof raw !== 'object') {
        return { ip_gerencia: '', gateway_vlan: '', switch_porta: '', provedor_circuito: '', velocidade: '', obs_rede: '' };
      }
      return {
        ip_gerencia: String(raw.ip_gerencia || '').trim(),
        gateway_vlan: String(raw.gateway_vlan || '').trim(),
        switch_porta: String(raw.switch_porta || '').trim(),
        provedor_circuito: String(raw.provedor_circuito || '').trim(),
        velocidade: String(raw.velocidade || '').trim(),
        obs_rede: String(raw.obs_rede || '').trim()
      };
    }

    function normalizarDadosRF(raw) {
      if (!raw || typeof raw !== 'object') return { frequencia: '', potencia: '', site_torre: '', anatel_antena: '' };
      return {
        frequencia: String(raw.frequencia || '').trim(),
        potencia: String(raw.potencia || '').trim(),
        site_torre: String(raw.site_torre || '').trim(),
        anatel_antena: String(raw.anatel_antena || '').trim()
      };
    }

    function normalizarDadosEstudio(raw) {
      if (!raw || typeof raw !== 'object') return { sinal: '', resolucao_matriz: '', acessorios: '' };
      return {
        sinal: String(raw.sinal || '').trim(),
        resolucao_matriz: String(raw.resolucao_matriz || '').trim(),
        acessorios: String(raw.acessorios || '').trim()
      };
    }

    function normalizarAquisicao(raw) {
      if (!raw || typeof raw !== 'object') return { data: '', garantia_ate: '', nf: '', valor: '', fornecedor: '' };
      return {
        data: String(raw.data || '').trim(),
        garantia_ate: String(raw.garantia_ate || '').trim(),
        nf: String(raw.nf || '').trim(),
        valor: String(raw.valor || '').trim(),
        fornecedor: String(raw.fornecedor || '').trim()
      };
    }

    function normalizarTagsEquipamento(tagsRaw) {
      if (typeof tagsRaw === 'string') {
        tagsRaw = tagsRaw.split(/[,;|]+/);
      }
      if (!Array.isArray(tagsRaw)) return [];
      var vistos = {};
      var limpas = [];
      tagsRaw.forEach(function (t) {
        var limpa = String(t || '').replace(/^#+/, '').trim();
        if (!limpa) return;
        var chave = limpa.toLowerCase();
        if (!vistos[chave]) {
          vistos[chave] = true;
          limpas.push(limpa);
        }
      });
      return limpas;
    }

    function diasAteDataISO(isoDateStr) {
      if (!isoDateStr || !/^\d{4}-\d{2}-\d{2}/.test(String(isoDateStr))) return null;
      var parts = String(isoDateStr).slice(0, 10).split('-');
      var alvo = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)).getTime();
      var hoje = new Date();
      var hojeZero = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()).getTime();
      return Math.round((alvo - hojeZero) / (1000 * 60 * 60 * 24));
    }

    function formatarDataISOParaBR(isoStr) {
      if (!isoStr) return '—';
      var m = String(isoStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return m[3] + '/' + m[2] + '/' + m[1];
      return String(isoStr);
    }

    function adicionarDiasISO(dias) {
      var d = new Date();
      d.setDate(d.getDate() + Number(dias || 0));
      var p2 = function (n) { return n < 10 ? '0' + n : String(n); };
      return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
    }

    function sanitizarEquipamento(eq) {
      if (!eq || !eq.nome) return null;
      var nomeUp = String(eq.nome).trim().toUpperCase();
      var p = (eq.praca && String(eq.praca).indexOf('Uber') !== -1) ? 'Uberlândia' : 'Juiz de Fora';
      var tagsArr = normalizarTagsEquipamento(eq.tags);
      var metRaw = (eq.metricas && typeof eq.metricas === 'object') ? eq.metricas : { conf: 0, nc: 0, canc: 0 };

      var ordemVal = (typeof eq.ordem === 'number') ? eq.ordem : (typeof metRaw.ordem === 'number' ? metRaw.ordem : undefined);
      var exibirRel = (typeof eq.exibir_nos_relatorios === 'boolean')
        ? eq.exibir_nos_relatorios
        : ((typeof metRaw.exibir_nos_relatorios === 'boolean') ? metRaw.exibir_nos_relatorios : true);
      var fotoVal = String(eq.foto_url || metRaw.foto_url || '').trim();
      var rackVal = String(eq.rack_posicao || metRaw.rack_posicao || '').trim();
      var critVal = String(eq.criticidade || metRaw.criticidade || 'normal').toLowerCase().trim();
      if (critVal !== 'critico' && critVal !== 'alto' && critVal !== 'normal') critVal = 'normal';

      var specsRaw = (eq.specs && typeof eq.specs === 'object')
        ? eq.specs
        : ((eq.dados_tags && typeof eq.dados_tags === 'object')
          ? eq.dados_tags
          : ((metRaw.specs && typeof metRaw.specs === 'object')
            ? metRaw.specs
            : ((metRaw.dados_tags && typeof metRaw.dados_tags === 'object') ? metRaw.dados_tags : {})));

      var dadosTagsClean = {};
      if (specsRaw.liveu)   dadosTagsClean.liveu   = normalizarDadosLiveU(specsRaw.liveu);
      if (specsRaw.rede)    dadosTagsClean.rede    = normalizarDadosRede(specsRaw.rede);
      if (specsRaw.rf)      dadosTagsClean.rf      = normalizarDadosRF(specsRaw.rf);
      if (specsRaw.estudio) dadosTagsClean.estudio = normalizarDadosEstudio(specsRaw.estudio);

      var aqRaw = (eq.aquisicao && typeof eq.aquisicao === 'object')
        ? eq.aquisicao
        : ((metRaw.aquisicao && typeof metRaw.aquisicao === 'object') ? metRaw.aquisicao : {});
      var aquisicaoObj = normalizarAquisicao(aqRaw);

      var custodiaObj = (eq.custodia_atual && typeof eq.custodia_atual === 'object')
        ? eq.custodia_atual
        : ((metRaw.custodia_atual && typeof metRaw.custodia_atual === 'object') ? metRaw.custodia_atual : null);
      if (custodiaObj && !custodiaObj.responsavel) custodiaObj = null;

      var rmaObj = (eq.rma_ativo && typeof eq.rma_ativo === 'object')
        ? eq.rma_ativo
        : ((metRaw.rma_ativo && typeof metRaw.rma_ativo === 'object') ? metRaw.rma_ativo : null);
      if (rmaObj && !rmaObj.fornecedor) rmaObj = null;

      var prevDias = Number(eq.preventiva_dias !== undefined ? eq.preventiva_dias : (metRaw.preventiva_dias || 0)) || 0;
      var proxPrev = String(eq.proxima_preventiva || metRaw.proxima_preventiva || '').trim();

      var histEdRaw = Array.isArray(eq.historico_edicoes)
        ? eq.historico_edicoes
        : (Array.isArray(metRaw.historico_edicoes) ? metRaw.historico_edicoes : []);

      var eventosRaw = Array.isArray(eq.eventos)
        ? eq.eventos
        : (Array.isArray(metRaw.eventos) ? metRaw.eventos : []);

      var numMetAt = Number(metRaw.atualizado_em || 0);
      var numEqAt = (typeof eq.atualizado_em === 'number') ? eq.atualizado_em : (Date.parse(eq.atualizado_em || '') || 0);
      var atualizadoVal = Math.max(isNaN(numMetAt) ? 0 : numMetAt, isNaN(numEqAt) ? 0 : numEqAt);

      var criadoVal = (typeof eq.criado_em === 'number') ? eq.criado_em : (Date.parse(eq.criado_em || '') || Date.now());

      var metObj = {
        conf: metRaw.conf || 0,
        nc: metRaw.nc || 0,
        canc: metRaw.canc || 0,
        exibir_nos_relatorios: exibirRel,
        foto_url: (fotoVal.indexOf('http') === 0 || fotoVal.length < 40000) ? fotoVal : '',
        rack_posicao: rackVal,
        criticidade: critVal,
        dados_tags: dadosTagsClean,
        aquisicao: aquisicaoObj,
        custodia_atual: custodiaObj,
        rma_ativo: rmaObj,
        preventiva_dias: prevDias,
        proxima_preventiva: proxPrev,
        historico_edicoes: histEdRaw.slice(0, 30),
        eventos: eventosRaw.slice(0, 50),
        atualizado_em: atualizadoVal
      };
      if (typeof ordemVal === 'number') metObj.ordem = ordemVal;

      return {
        id: eq.id || ('eq_' + Date.now() + '_' + Math.floor(Math.random() * 1000)),
        codigo_patrimonio: (eq.codigo_patrimonio || eq.plaqueta || '').trim(),
        numero_serie: (eq.numero_serie || eq.serie || '').trim(),
        nome: nomeUp,
        categoria: eq.categoria || eq.tipo || 'Mochilink / LiveU',
        fabricante_modelo: (eq.fabricante_modelo || eq.modelo || '').trim(),
        praca: p,
        setor_local: (eq.setor_local || eq.local || 'Central Técnica').trim(),
        rack_posicao: rackVal,
        criticidade: critVal,
        tags: tagsArr,
        status_operacional: eq.status_operacional || 'operacional',
        exibir_nos_relatorios: exibirRel,
        foto_url: fotoVal,
        dados_tags: dadosTagsClean,
        specs: dadosTagsClean,
        aquisicao: aquisicaoObj,
        custodia_atual: custodiaObj,
        rma_ativo: rmaObj,
        preventiva_dias: prevDias,
        proxima_preventiva: proxPrev,
        historico_edicoes: histEdRaw.slice(0, 30),
        eventos: eventosRaw.slice(0, 50),
        atualizado_em: atualizadoVal,
        atualizado_por: eq.atualizado_por || metRaw.atualizado_por || '',
        obs_tecnicas: (eq.obs_tecnicas || eq.obs || '').trim(),
        ordem: ordemVal,
        metricas: metObj,
        _dirtyLocal: !!eq._dirtyLocal,
        criado_por: eq.criado_por || 'Sistema',
        criado_em: criadoVal
      };
    }

    /* ─── 2. Ordenação, Cache Local Seguro e Sincronização com PostgreSQL ─── */
    function salvarOrdemPersonalizadaEquipamentos(pracaAtiva, listaNomes) {
      try {
        var isUdi = String(pracaAtiva || '').indexOf('Uber') !== -1;
        var chavePraca = isUdi ? 'udi' : 'jf';
        var obj = Storage.getJSON(ORDEM_EQUIPAMENTOS_STORAGE_KEY, {});
        if (!obj || typeof obj !== 'object') obj = {};
        obj[chavePraca] = listaNomes;
        Storage.setJSON(ORDEM_EQUIPAMENTOS_STORAGE_KEY, obj);
      } catch (e) {}
    }

    function aplicarOrdemPersonalizadaNoCatalogo() {
      var posSeedJF = {};
      EQUIPAMENTOS_SEED_JF.forEach(function (s, i) { posSeedJF[s.nome] = i; });
      var temOrdemCustomJF = false;
      try {
        var obj = Storage.getJSON(ORDEM_EQUIPAMENTOS_STORAGE_KEY, null);
        if (obj && typeof obj === 'object') {
          ['jf', 'udi'].forEach(function (chavePraca) {
            var lista = obj[chavePraca];
            if (Array.isArray(lista) && lista.length > 0) {
              if (chavePraca === 'jf') temOrdemCustomJF = true;
              catalogoEquipamentos.forEach(function (eq) {
                if (!eq) return;
                var eqUdi = String(eq.praca || '').indexOf('Uber') !== -1;
                if ((chavePraca === 'udi') === eqUdi) {
                  var idx = lista.indexOf(eq.nome);
                  if (idx !== -1) {
                    eq.ordem = idx;
                    if (!eq.metricas || typeof eq.metricas !== 'object') eq.metricas = { conf: 0, nc: 0, canc: 0 };
                    eq.metricas.ordem = idx;
                  }
                }
              });
            }
          });
        }
      } catch (e) {}

      var itensJF = (catalogoEquipamentos || []).filter(function (eq) {
        return eq && String(eq.praca || '').indexOf('Uber') === -1;
      });
      var algumSemOrdemJF = itensJF.some(function (eq) { return typeof eq.ordem !== 'number'; });
      if (!temOrdemCustomJF && algumSemOrdemJF) {
        itensJF.forEach(function (eq) {
          if (posSeedJF[eq.nome] !== undefined) {
            eq.ordem = posSeedJF[eq.nome];
            if (!eq.metricas || typeof eq.metricas !== 'object') eq.metricas = { conf: 0, nc: 0, canc: 0 };
            eq.metricas.ordem = eq.ordem;
          }
        });
      }

      catalogoEquipamentos.sort(function (a, b) {
        if (!a || !b) return 0;
        var oa = (typeof a.ordem === 'number') ? a.ordem : (posSeedJF[a.nome] !== undefined ? posSeedJF[a.nome] : 999999);
        var ob = (typeof b.ordem === 'number') ? b.ordem : (posSeedJF[b.nome] !== undefined ? posSeedJF[b.nome] : 999999);
        if (oa !== ob) return oa - ob;
        return (a.criado_em || 0) - (b.criado_em || 0);
      });
    }

    function obterListaNomesEquipamentosOrdenados(pracaOpcional, incluirTodosCatalogo) {
      aplicarOrdemPersonalizadaNoCatalogo();
      var pracaAtiva = pracaOpcional || getPracaAtual();
      var isUdi = String(pracaAtiva).indexOf('Uber') !== -1;
      var ativos = (catalogoEquipamentos || []).filter(function (eq) {
        if (!eq || eq.status_operacional === 'lixeira' || eq.status_operacional === 'baixado') return false;
        if (!incluirTodosCatalogo && eq.exibir_nos_relatorios === false) return false;
        return isUdi ? (eq.praca === 'Uberlândia') : (eq.praca === 'Juiz de Fora');
      });
      if (ativos.length > 0) return ativos.map(function (eq) { return eq.nome; });
      if (!incluirTodosCatalogo && catalogoEquipamentos && catalogoEquipamentos.length > 0) return [];
      if (Store.dashboardMetrics && Store.dashboardMetrics.equipamento) {
        return Object.keys(Store.dashboardMetrics.equipamento);
      }
      return [];
    }
    window.obterListaNomesEquipamentosOrdenados = obterListaNomesEquipamentosOrdenados;

    function compactarEquipamentoParaCache(eq) {
      if (!eq) return eq;
      var copy = Object.assign({}, eq);
      if (copy.foto_url && copy.foto_url.indexOf('data:') === 0 && copy.foto_url.length > 16000) {
        copy.foto_url = '';
      }
      if (copy.metricas && typeof copy.metricas === 'object') {
        copy.metricas = Object.assign({}, copy.metricas);
        if (copy.metricas.foto_url && copy.metricas.foto_url.indexOf('data:') === 0 && copy.metricas.foto_url.length > 16000) {
          copy.metricas.foto_url = '';
        }
      }
      return copy;
    }

    function salvarCatalogoEquipamentosLocal() {
      Store.catalogoEquipamentos = catalogoEquipamentos;
      var ok = Storage.setJSON(EQUIPAMENTOS_STORAGE_KEY, (catalogoEquipamentos || []).map(compactarEquipamentoParaCache));
      if (!ok) {
        try {
          var ultraCompacto = (catalogoEquipamentos || []).map(function (eq) {
            var c = compactarEquipamentoParaCache(eq);
            if (c) {
              c.foto_url = (c.foto_url && c.foto_url.indexOf('http') === 0) ? c.foto_url : '';
              if (c.metricas) c.metricas.foto_url = c.foto_url;
            }
            return c;
          });
          localStorage.setItem(EQUIPAMENTOS_STORAGE_KEY, JSON.stringify(ultraCompacto));
        } catch (e2) {}
      }
      sincronizarDashboardMetricsComCatalogo();
    }

    function sincronizarDashboardMetricsComCatalogo() {
      var metrics = Store.dashboardMetrics;
      if (!metrics) return;
      if (!metrics.equipamento || Object.keys(metrics.equipamento).length === 0) {
        try { carregarDashboardMetricsStore(); } catch (eLoad) {}
        metrics = Store.dashboardMetrics;
        if (!metrics.equipamento) metrics.equipamento = {};
      }
      aplicarOrdemPersonalizadaNoCatalogo();
      var pracaAtiva = getPracaAtual();
      var isUdi = pracaAtiva.indexOf('Uber') !== -1;
      var ativosDaPraca = (catalogoEquipamentos || []).filter(function (eq) {
        if (!eq || eq.status_operacional === 'lixeira' || eq.status_operacional === 'baixado') return false;
        if (eq.exibir_nos_relatorios === false) return false;
        return isUdi ? (eq.praca === 'Uberlândia') : (eq.praca === 'Juiz de Fora');
      });
      var novoMapaEq = {};
      ativosDaPraca.forEach(function (eq) {
        var existente = metrics.equipamento[eq.nome];
        var metBanco = (eq.metricas && typeof eq.metricas === 'object') ? eq.metricas : {};
        var cConf = existente && typeof existente.conf === 'number' ? existente.conf : (metBanco.conf || 0);
        var cNc   = existente && typeof existente.nc   === 'number' ? existente.nc   : (metBanco.nc   || 0);
        var cCanc = existente && typeof existente.canc === 'number' ? existente.canc : (metBanco.canc || 0);
        if (!eq.metricas || typeof eq.metricas !== 'object') eq.metricas = {};
        eq.metricas.conf = cConf;
        eq.metricas.nc   = cNc;
        eq.metricas.canc = cCanc;
        novoMapaEq[eq.nome] = {
          conf: cConf, nc: cNc, canc: cCanc,
          id: eq.id, codigo_patrimonio: eq.codigo_patrimonio, numero_serie: eq.numero_serie,
          tipo: eq.categoria, obs: eq.obs_tecnicas
        };
      });
      metrics.equipamento = novoMapaEq;
      salvarDashboardMetricsStore();
      try {
        atualizarSelectsEquipamentosCTRS();
        atualizarSelectEquipamentosNovaOc();
      } catch (e) {}
    }
    window.sincronizarDashboardMetricsComCatalogo = sincronizarDashboardMetricsComCatalogo;

    /* Payloads v2 (schema completo) e v1-compat (fallback automático sem perda de dados!) */
    function montarPayloadV1Compat(eq, usarIsoDate) {
      var met = (eq.metricas && typeof eq.metricas === 'object') ? Object.assign({}, eq.metricas) : { conf: 0, nc: 0, canc: 0 };
      met.exibir_nos_relatorios = (eq.exibir_nos_relatorios !== false);
      met.foto_url = (eq.foto_url && (eq.foto_url.indexOf('http') === 0 || eq.foto_url.length < 40000)) ? eq.foto_url : '';
      met.rack_posicao = eq.rack_posicao || '';
      met.criticidade = eq.criticidade || 'normal';
      met.dados_tags = (eq.dados_tags && typeof eq.dados_tags === 'object') ? eq.dados_tags : {};
      met.aquisicao = normalizarAquisicao(eq.aquisicao);
      met.custodia_atual = eq.custodia_atual || null;
      met.rma_ativo = eq.rma_ativo || null;
      met.preventiva_dias = Number(eq.preventiva_dias || 0);
      met.proxima_preventiva = eq.proxima_preventiva || '';
      met.historico_edicoes = Array.isArray(eq.historico_edicoes) ? eq.historico_edicoes.slice(0, 30) : [];
      met.eventos = Array.isArray(eq.eventos) ? eq.eventos.slice(0, 50) : [];
      met.atualizado_em = eq.atualizado_em || Date.now();
      met.atualizado_por = eq.atualizado_por || getUsuarioAtual();
      if (typeof eq.ordem === 'number') met.ordem = eq.ordem;
      eq.metricas = met;

      var criadoVal = usarIsoDate
        ? new Date(Number(eq.criado_em) || Date.now()).toISOString()
        : (Number(eq.criado_em) || Date.now());

      return {
        id: eq.id,
        codigo_patrimonio: eq.codigo_patrimonio || '',
        numero_serie: eq.numero_serie || '',
        nome: eq.nome,
        categoria: eq.categoria || 'Transmissão',
        fabricante_modelo: eq.fabricante_modelo || '',
        praca: eq.praca || 'Juiz de Fora',
        setor_local: eq.setor_local || 'Central Técnica',
        tags: Array.isArray(eq.tags) ? eq.tags : [],
        status_operacional: eq.status_operacional || 'operacional',
        obs_tecnicas: eq.obs_tecnicas || '',
        metricas: met,
        criado_por: eq.criado_por || 'Operador',
        criado_em: criadoVal
      };
    }

    function montarPayloadV2(eq, opts) {
      var o = opts || {};
      var criadoIso = (o.criadoIso !== undefined) ? !!o.criadoIso : _eqCriadoEmIso;
      var atualizadoIso = (o.atualizadoIso !== undefined) ? !!o.atualizadoIso : _eqAtualizadoEmIso;
      var base = montarPayloadV1Compat(eq, criadoIso);
      var atTs = Number(eq.atualizado_em) || Date.now();
      return Object.assign({}, base, {
        rack_posicao: eq.rack_posicao || '',
        criticidade: eq.criticidade || 'normal',
        exibir_nos_relatorios: eq.exibir_nos_relatorios !== false,
        foto_url: eq.foto_url || '',
        specs: (eq.dados_tags && typeof eq.dados_tags === 'object') ? eq.dados_tags : {},
        aquisicao: normalizarAquisicao(eq.aquisicao),
        custodia_atual: eq.custodia_atual || null,
        rma_ativo: eq.rma_ativo || null,
        preventiva_dias: Number(eq.preventiva_dias || 0),
        proxima_preventiva: eq.proxima_preventiva || null,
        historico_edicoes: Array.isArray(eq.historico_edicoes) ? eq.historico_edicoes.slice(0, 30) : [],
        eventos: Array.isArray(eq.eventos) ? eq.eventos.slice(0, 50) : [],
        ordem: typeof eq.ordem === 'number' ? eq.ordem : 999,
        atualizado_em: atualizadoIso ? new Date(atTs).toISOString() : atTs,
        atualizado_por: eq.atualizado_por || getUsuarioAtual()
      });
    }

    function extrairErroSupabase(res) {
      if (!res) return 'Sem resposta do servidor.';
      if (res.data && typeof res.data === 'object') {
        return res.data.message || res.data.details || res.data.hint || res.data.error || ('HTTP ' + res.status);
      }
      return res.data ? String(res.data) : ('HTTP ' + (res.status || 0));
    }

    async function enviarPayloadEquipamento(eq, isEdicao, payload) {
      var patchPayload = Object.assign({}, payload);
      delete patchPayload.id;
      delete patchPayload.criado_em;
      if (isEdicao) {
        var resPatch = await window.DBService.patch('equipamentos', 'id=eq.' + encodeURIComponent(eq.id), patchPayload, 'return=representation');
        if (resPatch && resPatch.ok && Array.isArray(resPatch.data) && resPatch.data.length > 0) {
          return resPatch;
        }
        if (resPatch && !resPatch.ok && resPatch.status === 400) {
          return resPatch;
        }
      }
      return await window.DBService.upsert('equipamentos', payload, 'resolution=merge-duplicates,return=representation');
    }

    async function salvarEquipamentoPostgreSQL(eq, isEdicao, callback) {
      var finalizar = function (result) {
        if (typeof callback === 'function') {
          try { callback(!!result.ok, result); } catch (e) {}
        }
        return result;
      };
      if (!eq || !window.DBService || typeof window.DBService.upsert !== 'function') {
        return finalizar({ ok: false, offline: true, error: 'Serviço de banco indisponível.' });
      }
      if (typeof window.isEstacaoConectadaTV === 'function' && !window.isEstacaoConectadaTV()) {
        atualizarSyncPill('', 'Modo Local (Offline)');
        return finalizar({ ok: false, offline: true, error: 'Estação sem conexão configurada com o Supabase.' });
      }

      eq.atualizado_em = Date.now();
      eq.atualizado_por = getUsuarioAtual();
      _eqPendingSaveIds[eq.id] = Date.now();
      atualizarSyncPill('saving', 'Salvando no banco...');

      try {
        var isErroTipoData = function (r) {
          if (!r || r.ok || r.status !== 400) return false;
          var t = extrairErroSupabase(r).toLowerCase();
          return t.indexOf('timestamp') !== -1 || t.indexOf('date/time') !== -1 || t.indexOf('out of range') !== -1 || t.indexOf('type bigint') !== -1;
        };
        var res = null;
        if (_eqSchemaMode !== 'v1-compat') {
          res = await enviarPayloadEquipamento(eq, isEdicao, montarPayloadV2(eq));
          if (res && res.ok) {
            _eqSchemaMode = 'v2';
          } else if (res && res.status === 400) {
            var msg400 = extrairErroSupabase(res).toLowerCase();
            if (msg400.indexOf('column') !== -1 || msg400.indexOf('pgrst204') !== -1 || msg400.indexOf('schema cache') !== -1) {
              _eqSchemaMode = 'v1-compat';
              res = await enviarPayloadEquipamento(eq, isEdicao, montarPayloadV1Compat(eq, _eqCriadoEmIso));
            } else if (isErroTipoData(res)) {
              /* Descobre automaticamente a combinação exata (bigint vs timestamptz) de criado_em e atualizado_em */
              var combinacoes = [
                { criadoIso: false, atualizadoIso: true },
                { criadoIso: true,  atualizadoIso: true },
                { criadoIso: true,  atualizadoIso: false },
                { criadoIso: false, atualizadoIso: false }
              ];
              for (var ci = 0; ci < combinacoes.length; ci++) {
                var comb = combinacoes[ci];
                if (comb.criadoIso === _eqCriadoEmIso && comb.atualizadoIso === _eqAtualizadoEmIso) continue;
                var tentativa = await enviarPayloadEquipamento(eq, isEdicao, montarPayloadV2(eq, comb));
                res = tentativa;
                if (tentativa && tentativa.ok) {
                  _eqSchemaMode = 'v2';
                  _eqCriadoEmIso = comb.criadoIso;
                  _eqAtualizadoEmIso = comb.atualizadoIso;
                  break;
                }
                if (!isErroTipoData(tentativa)) break;
              }
            }
          }
        } else {
          res = await enviarPayloadEquipamento(eq, isEdicao, montarPayloadV1Compat(eq, _eqCriadoEmIso));
          if (isErroTipoData(res)) {
            var altIso = !_eqCriadoEmIso;
            var resAlt = await enviarPayloadEquipamento(eq, isEdicao, montarPayloadV1Compat(eq, altIso));
            res = resAlt;
            if (resAlt && resAlt.ok) _eqCriadoEmIso = altIso;
          }
        }

        delete _eqPendingSaveIds[eq.id];

        if (!res || !res.ok) {
          var errMsg = extrairErroSupabase(res);
          atualizarSyncPill('error', 'Erro ao gravar (' + (res ? res.status : 0) + ')');
          console.error('[Equipamentos DB] Falha ao gravar:', res && res.status, errMsg);
          return finalizar({ ok: false, status: res ? res.status : 0, error: errMsg });
        }

        eq._dirtyLocal = false;
        salvarCatalogoEquipamentosLocal();
        atualizarSyncPill('synced', _eqSchemaMode === 'v2' ? 'Sincronizado (v2)' : 'Sincronizado');
        return finalizar({ ok: true, status: res.status, mode: _eqSchemaMode, data: res.data });
      } catch (err) {
        delete _eqPendingSaveIds[eq.id];
        var netErr = (err && err.message) ? err.message : 'Falha de rede';
        atualizarSyncPill('error', 'Falha de rede');
        console.warn('[Equipamentos DB] Exceção ao gravar:', err);
        return finalizar({ ok: false, status: 0, error: netErr });
      }
    }
    window.salvarEquipamentoPostgreSQL = salvarEquipamentoPostgreSQL;

    async function registrarEventoEquipamento(eq, tipo, titulo, detalhes) {
      if (!eq) return;
      var ev = {
        id: 'ev_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        equipamento_id: eq.id,
        equipamento_nome: eq.nome,
        praca: eq.praca || getPracaAtual(),
        tipo: tipo || 'info',
        titulo: titulo || 'Evento registrado',
        detalhes: detalhes || {},
        operador: getUsuarioAtual(),
        criado_em: formatDataHoraLocal(),
        timestamp: Date.now()
      };
      if (!Array.isArray(eq.eventos)) eq.eventos = [];
      eq.eventos.unshift(ev);
      if (eq.eventos.length > 50) eq.eventos = eq.eventos.slice(0, 50);

      if (!_eqEventosTabelaIndisponivel && window.DBService && typeof window.DBService.upsert === 'function') {
        try {
          var resEv = await window.DBService.upsert('equipamentos_eventos', {
            id: ev.id,
            equipamento_id: ev.equipamento_id,
            praca: ev.praca,
            tipo: ev.tipo,
            titulo: ev.titulo,
            detalhes: ev.detalhes,
            operador: ev.operador,
            criado_em: new Date(ev.timestamp).toISOString()
          });
          if (resEv && resEv.status === 404) _eqEventosTabelaIndisponivel = true;
        } catch (e) {}
      }
    }

    function calcularAssinaturaListaEquipamentos(lista) {
      if (!Array.isArray(lista)) return '';
      return lista.map(function (e) {
        if (!e) return '';
        return [
          e.id, e.nome, e.status_operacional, e.codigo_patrimonio, e.numero_serie,
          e.fabricante_modelo, e.categoria, e.setor_local, e.rack_posicao, e.criticidade,
          (e.tags || []).join(','), e.exibir_nos_relatorios, e.atualizado_em || 0,
          e.custodia_atual ? e.custodia_atual.responsavel : '',
          e.rma_ativo ? e.rma_ativo.fornecedor : '',
          e.proxima_preventiva || '',
          (e.eventos || []).length
        ].join('|');
      }).join(';;');
    }

    function sincronizarEquipamentosPostgreSQL(forceManual) {
      if (!window.DBService || typeof window.DBService.select !== 'function') return Promise.resolve(false);
      if (typeof window.isEstacaoConectadaTV === 'function' && !window.isEstacaoConectadaTV()) {
        atualizarSyncPill('', 'Modo Local');
        return Promise.resolve(false);
      }
      if (_eqSyncInFlight && !forceManual) return _eqSyncInFlight;

      catalogoEquipamentos = Store.catalogoEquipamentos || catalogoEquipamentos;
      if (forceManual) atualizarSyncPill('saving', 'Sincronizando...');

      _eqSyncInFlight = window.DBService.select('equipamentos', 'select=*&order=criado_em.asc&limit=1000')
        .then(function (res) {
          _eqSyncInFlight = null;
          if (!res || !res.ok || !Array.isArray(res.data)) {
            var st = res ? res.status : 0;
            if (st === 404) {
              atualizarSyncPill('error', 'Tabela equipamentos ausente');
            } else if (st) {
              atualizarSyncPill('error', 'Erro sync (' + st + ')');
            }
            return false;
          }
          var remotos = res.data;
          window._equipamentosSyncInicialConcluido = true;
          atualizarSyncPill('synced', 'Sincronizado (' + remotos.length + ')');

          var mapaLocal = {};
          var mapaLocalOrdem = {};
          (catalogoEquipamentos || []).forEach(function (locEq) {
            if (locEq && locEq.id) {
              mapaLocal[locEq.id] = locEq;
              if (typeof locEq.ordem === 'number') mapaLocalOrdem[locEq.id] = locEq.ordem;
            }
          });

          var mapaRemoto = {};
          var listaRemota = [];
          var agoraMs = Date.now();

          remotos.forEach(function (rawRem) {
            var san = sanitizarEquipamento(rawRem);
            if (!san) return;
            san._dirtyLocal = false;
            var pendTs = _eqPendingSaveIds[san.id] || 0;
            var locExist = mapaLocal[san.id];
            /* Preserva alterações locais pendentes de gravação em vez de sobrescrever */
            if (locExist && ((pendTs && (agoraMs - pendTs) < 15000) || (locExist._dirtyLocal === true && (locExist.atualizado_em || 0) >= (san.atualizado_em || 0)))) {
              san = locExist;
              if (locExist._dirtyLocal === true && !pendTs) {
                salvarEquipamentoPostgreSQL(locExist, true);
              }
            }
            if (typeof san.ordem !== 'number' && typeof mapaLocalOrdem[san.id] === 'number') {
              san.ordem = mapaLocalOrdem[san.id];
              if (san.metricas) san.metricas.ordem = san.ordem;
            }
            listaRemota.push(san);
            mapaRemoto[san.id] = san;
          });

          /* Somente mantém e tenta enviar itens locais explicitamente pendentes (_dirtyLocal), evitando ressuscitar seeds ou itens removidos no banco */
          var pendentesLocais = (catalogoEquipamentos || []).filter(function (loc) {
            return loc && loc.id && !mapaRemoto[loc.id] && loc._dirtyLocal === true;
          });
          if (pendentesLocais.length > 0) {
            pendentesLocais.forEach(function (p) { salvarEquipamentoPostgreSQL(p, false); });
          }

          if (listaRemota.length > 0 || pendentesLocais.length > 0) {
            var novaLista = listaRemota.concat(pendentesLocais);
            var sigAntes = calcularAssinaturaListaEquipamentos(catalogoEquipamentos);
            catalogoEquipamentos = novaLista;
            Store.catalogoEquipamentos = catalogoEquipamentos;
            aplicarOrdemPersonalizadaNoCatalogo();
            var sigDepois = calcularAssinaturaListaEquipamentos(catalogoEquipamentos);
            if (sigAntes !== sigDepois || forceManual) {
              salvarCatalogoEquipamentosLocal();
              renderCatalogoEquipamentos();
              renderDashboards();
              if (EventBus && typeof EventBus.emit === 'function') {
                EventBus.emit('equipamentos:updated');
              }
              var fichaPop = document.getElementById('popup-ficha-vida-equipamento');
              if (eqFichaAbertaId && fichaPop && !fichaPop.hasAttribute('hidden')) {
                abrirFichaVidaEquipamento(eqFichaAbertaId, true);
              }
            }
          }
          if (forceManual) {
            mostrarToast('Catálogo Sincronizado', remotos.length + ' equipamento(s) atualizado(s) do PostgreSQL.', 'success');
          }
          return true;
        })
        .catch(function (err) {
          _eqSyncInFlight = null;
          atualizarSyncPill('error', 'Sem conexão');
          console.warn('[PostgreSQL Equipamentos] Erro na sincronização:', err);
          return false;
        });

      return _eqSyncInFlight;
    }
    window.sincronizarEquipamentosPostgreSQL = sincronizarEquipamentosPostgreSQL;

    function carregarEquipamentosStore() {
      var cached = Storage.getJSON(EQUIPAMENTOS_STORAGE_KEY, null);
      if (Array.isArray(cached) && cached.length > 0) {
        catalogoEquipamentos = cached.map(sanitizarEquipamento).filter(Boolean);
      }
      /* Seeds só entram se o cache estiver vazio E estação desconectada/primeiro boot */
      var temAlgum = catalogoEquipamentos.length > 0;
      if (!temAlgum) {
        catalogoEquipamentos = EQUIPAMENTOS_SEED_JF.map(sanitizarEquipamento).filter(Boolean);
      }
      Store.catalogoEquipamentos = catalogoEquipamentos;
      aplicarOrdemPersonalizadaNoCatalogo();
      salvarCatalogoEquipamentosLocal();
      atualizarBotoesModoVisualizacao();
      renderCatalogoEquipamentos();
      sincronizarEquipamentosPostgreSQL(false);
    }
    window.carregarEquipamentosStore = carregarEquipamentosStore;

    /* ─── 3. Integração com Recebimento de Materiais ─── */
    function registrarMateriaisRecebidosNoCatalogo(materiais, metaRec, silencioso) {
      if (!Array.isArray(materiais) || materiais.length === 0) return 0;
      var meta = metaRec || {};
      var pracaPadrao = meta.praca || getPracaAtual();
      var pracaNorm = (String(pracaPadrao).indexOf('Uber') !== -1) ? 'Uberlândia' : 'Juiz de Fora';
      var adicionados = [];
      materiais.forEach(function (item) {
        if (!item || !item.desc) return;
        var nomeUp = String(item.desc).trim().toUpperCase();
        if (!nomeUp) return;
        var plaqLimpa = (item.plaq && String(item.plaq).trim() !== '-') ? String(item.plaq).trim() : '';
        var serieLimpa = (item.serie && String(item.serie).trim() !== '-') ? String(item.serie).trim() : '';
        var slugPraca = (pracaNorm.indexOf('Uber') !== -1) ? 'udi' : 'jf';
        var slugNome = nomeUp.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'item';
        var slugSerie = serieLimpa ? ('_' + serieLimpa.toLowerCase().replace(/[^a-z0-9]+/g, '')) : '';
        var idDeterministico = 'eq_rec_' + slugPraca + '_' + slugNome + slugSerie;
        var jaExiste = (catalogoEquipamentos || []).some(function (e) {
          if (!e) return false;
          if (e.id === idDeterministico) return true;
          if (e.praca !== pracaNorm) return false;
          if (e.nome === nomeUp) return true;
          if (serieLimpa && e.numero_serie && String(e.numero_serie).trim().toUpperCase() === serieLimpa.toUpperCase()) return true;
          return false;
        });
        if (jaExiste) return;
        var exibirRel = (typeof item.exibirNosRelatorios === 'boolean') ? item.exibirNosRelatorios : false;
        var dataAq = String(meta.dataRecebimento || meta.dataCriacao || '').slice(0, 10);
        var obsRec = 'Recebido via Almoxarifado · N.F: ' + (meta.nf || 'S/N') + (meta.remetente ? (' · Remetente: ' + meta.remetente) : '');
        var novoEq = sanitizarEquipamento({
          id: idDeterministico,
          nome: nomeUp,
          codigo_patrimonio: plaqLimpa,
          numero_serie: serieLimpa,
          categoria: 'Infraestrutura',
          fabricante_modelo: '',
          praca: pracaNorm,
          setor_local: (item.local && String(item.local).trim()) ? String(item.local).trim() : 'Recebimento / Almoxarifado',
          status_operacional: 'operacional',
          exibir_nos_relatorios: exibirRel,
          obs_tecnicas: obsRec,
          aquisicao: { data: /^\d{4}-\d{2}-\d{2}$/.test(dataAq) ? dataAq : '', nf: meta.nf || '', valor: meta.valor || '', fornecedor: meta.remetente || '', garantia_ate: '' },
          tags: exibirRel ? ['Transmissão', 'Recebimento'] : ['Recebimento'],
          _dirtyLocal: true,
          criado_por: meta.recebedor || meta.criadoPor || getUsuarioAtual(),
          criado_em: Date.now()
        });
        if (novoEq) {
          catalogoEquipamentos.push(novoEq);
          adicionados.push(novoEq);
        }
      });
      if (adicionados.length > 0) {
        salvarCatalogoEquipamentosLocal();
        adicionados.forEach(function (eq) { salvarEquipamentoPostgreSQL(eq, false); });
        if (!silencioso) {
          renderCatalogoEquipamentos();
          renderDashboards();
        }
      }
      return adicionados.length;
    }
    window.registrarMateriaisRecebidosNoCatalogo = registrarMateriaisRecebidosNoCatalogo;

    function sincronizarRecebimentosExistentesNoCatalogo(evitarRender) {
      var listaHist = Array.isArray(Store.historicoSeedData) ? Store.historicoSeedData : [];
      var adicionadosTotal = 0;
      listaHist.forEach(function (h) {
        if (!h || h.tipo !== 'recebimento' || h.status === 'lixeira') return;
        var dRec = h.dadosRecebimento || Markers.extract(String(h.descResolucao || ''), 'REC');
        var materiais = (dRec && Array.isArray(dRec.materiais) && dRec.materiais.length > 0) ? dRec.materiais : [];
        if (materiais.length === 0) return;
        adicionadosTotal += registrarMateriaisRecebidosNoCatalogo(materiais, dRec, true);
      });
      if (adicionadosTotal > 0 && !evitarRender) {
        renderCatalogoEquipamentos();
        renderDashboards();
      }
    }
    window.sincronizarRecebimentosExistentesNoCatalogo = sincronizarRecebimentosExistentesNoCatalogo;

    /* ─── 4. Cálculo de Status, Alertas, Saúde (MTBF) e Relacionamentos ─── */
    function obterOcorrenciasDoEquipamento(eq) {
      if (!eq) return [];
      var nomeBusca = (eq.nome || '').toUpperCase();
      var idBusca = eq.id || '';
      var todasOcs = Array.isArray(Store.ocorrencias) ? Store.ocorrencias : [];
      return todasOcs.filter(function (oc) {
        if (!oc || oc.status === 'lixeira') return false;
        if (idBusca && oc.equipamento_id === idBusca) return true;
        if (oc.equipamento && String(oc.equipamento).toUpperCase() === nomeBusca) return true;
        if (Array.isArray(oc.tags) && oc.tags.some(function (t) { return String(t).toUpperCase() === nomeBusca; })) return true;
        if (oc.titulo && String(oc.titulo).toUpperCase().indexOf(nomeBusca) !== -1) return true;
        return false;
      });
    }
    window.obterOcorrenciasDoEquipamento = obterOcorrenciasDoEquipamento;

    function obterRelatoriosDoEquipamento(eq) {
      if (!eq) return [];
      var nomeBusca = (eq.nome || '').toUpperCase();
      var hist = Array.isArray(Store.historicoSeedData) ? Store.historicoSeedData : [];
      return hist.filter(function (h) {
        if (!h || h.status === 'lixeira' || h.tipo !== 'relatorio') return false;
        var eqH = String(h.equipamento || '').toUpperCase();
        var titH = String(h.titulo || '').toUpperCase();
        var descH = String(h.descCriacao || '').toUpperCase();
        return eqH.indexOf(nomeBusca) !== -1 || titH.indexOf(nomeBusca) !== -1 || descH.indexOf(nomeBusca) !== -1;
      });
    }

    function calcularStatusEquipamentoDinamico(eq) {
      if (!eq) return 'operacional';
      if (eq.status_operacional === 'baixado') return 'baixado';
      if (eq.status_operacional === 'rma' || (eq.rma_ativo && eq.rma_ativo.fornecedor)) return 'rma';
      if (eq.status_operacional === 'manutencao') return 'manutencao';
      if (eq.status_operacional === 'backup') return 'backup';
      var ocs = obterOcorrenciasDoEquipamento(eq);
      if (ocs.some(function (o) { return o.status === 'aberta'; })) return 'atencao';
      if (ocs.some(function (o) { return o.status === 'arquivada'; })) return 'observacao';
      return 'operacional';
    }

    function obterInfoStatusBadge(st) {
      switch (st) {
        case 'atencao':    return { label: '🟡 Com Ocorrência',  cls: 'tag-y', bar: 'st-atencao' };
        case 'observacao': return { label: '👁️ Em Observação',   cls: 'tag-b', bar: 'st-observacao' };
        case 'manutencao': return { label: '🔧 Manutenção',       cls: 'tag-r', bar: 'st-manutencao' };
        case 'rma':        return { label: '📦 Assistência RMA',  cls: 'tag-r', bar: 'st-rma' };
        case 'backup':     return { label: '⚪ Reserva / Backup', cls: 'tag-gray-soft', bar: 'st-backup' };
        case 'baixado':    return { label: '⛔ Baixado',          cls: 'tag-gray-soft', bar: 'st-backup' };
        default:           return { label: '🟢 Operacional',      cls: 'tag-g', bar: '' };
      }
    }

    function temAlertaPreventivaOuGarantia(eq) {
      if (!eq) return false;
      var dPrev = diasAteDataISO(eq.proxima_preventiva);
      if (dPrev !== null && dPrev <= 15) return true;
      var dGar = eq.aquisicao ? diasAteDataISO(eq.aquisicao.garantia_ate) : null;
      if (dGar !== null && dGar <= 30 && dGar >= -365) return true;
      if (eq.rma_ativo && eq.rma_ativo.previsao_retorno) {
        var dRma = diasAteDataISO(eq.rma_ativo.previsao_retorno);
        if (dRma !== null && dRma < 0) return true;
      }
      return false;
    }

    function calcularSaudeMTBF(eq) {
      var ocs = obterOcorrenciasDoEquipamento(eq);
      var rels = obterRelatoriosDoEquipamento(eq);
      var met = (eq.metricas && typeof eq.metricas === 'object') ? eq.metricas : {};
      var conf = Number(met.conf || 0);
      var nc = Number(met.nc || 0);
      var canc = Number(met.canc || 0);
      var totalTx = conf + nc + canc;
      var dispPct = totalTx > 0
        ? Math.round((conf / totalTx) * 100)
        : Math.max(0, 100 - (ocs.filter(function (o) { return o.status === 'aberta'; }).length * 15));

      var agora = Date.now();
      var noventaDiasMs = 90 * 24 * 60 * 60 * 1000;
      var falhas90d = ocs.filter(function (o) {
        var d = Utils.parseDataSegura(o.criado || o.dataCriacao);
        return d && (agora - d.getTime()) <= noventaDiasMs;
      }).length;
      var mtbfDias = falhas90d > 0 ? Math.max(1, Math.round(90 / falhas90d)) : 90;

      return {
        ocs: ocs,
        rels: rels,
        resolvidas: ocs.filter(function (o) { return o.status === 'resolvida'; }).length,
        abertas: ocs.filter(function (o) { return o.status === 'aberta'; }).length,
        totalTx: totalTx || rels.length,
        dispPct: dispPct,
        falhas90d: falhas90d,
        mtbfDias: mtbfDias
      };
    }

    function copiarTextoRapido(texto, label, ev) {
      if (ev) ev.stopPropagation();
      if (!texto) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(String(texto)).then(function () {
          mostrarToast('Copiado', (label || 'Valor') + ' "' + texto + '" copiado para a área de transferência.', 'success');
        }).catch(function () {});
      }
    }
    window.copiarTextoRapidoEquipamento = copiarTextoRapido;

    /* ─── 5. Filtros, KPIs, Modo Cards / Tabela e Drag-and-Drop ─── */
    function atualizarBotoesModoVisualizacao() {
      var bCards = document.getElementById('eq-view-btn-cards');
      var bTable = document.getElementById('eq-view-btn-table');
      if (bCards) bCards.classList.toggle('on', modoVisualizacaoEq === 'cards');
      if (bTable) bTable.classList.toggle('on', modoVisualizacaoEq === 'table');
    }

    function definirModoVisualizacaoEquipamentos(modo) {
      modoVisualizacaoEq = (modo === 'table') ? 'table' : 'cards';
      Storage.setText(VIEW_MODE_KEY, modoVisualizacaoEq);
      atualizarBotoesModoVisualizacao();
      renderCatalogoEquipamentos();
    }
    window.definirModoVisualizacaoEquipamentos = definirModoVisualizacaoEquipamentos;

    function filtrarEquipamentosPorKPI(kpiKey) {
      filtroKpiAtivo = kpiKey || 'todos';
      document.querySelectorAll('.eq-kpi-card').forEach(function (btn) {
        btn.classList.toggle('active-kpi', btn.getAttribute('data-eq-kpi') === filtroKpiAtivo);
      });
      var selSt = document.getElementById('eq-filtro-status');
      if (selSt) {
        if (kpiKey === 'todos') selSt.value = 'todos';
        else if (kpiKey === 'operacional') selSt.value = 'operacional';
        else if (kpiKey === 'atencao') selSt.value = 'atencao';
        else if (kpiKey === 'manutencao') selSt.value = 'manutencao';
        else if (kpiKey === 'externa') selSt.value = 'externa';
      }
      renderCatalogoEquipamentos();
    }
    window.filtrarEquipamentosPorKPI = filtrarEquipamentosPorKPI;

    function filtrarEquipamentosPorTag(tag, btn) {
      filtroEquipamentoTag = tag ? String(tag).replace(/^#+/, '').trim() : 'todos';
      if (btn && btn.closest('.pills')) {
        btn.closest('.pills').querySelectorAll('.pill').forEach(function (p) { p.classList.remove('on'); });
        btn.classList.add('on');
      }
      renderCatalogoEquipamentos();
    }
    window.filtrarEquipamentosPorTag = filtrarEquipamentosPorTag;

    function popularFiltroSetores(listaPraca) {
      var sel = document.getElementById('eq-filtro-setor');
      if (!sel) return;
      var atual = sel.value || 'todos';
      var setores = {};
      (listaPraca || []).forEach(function (eq) {
        var s = String(eq.setor_local || '').trim();
        if (s) setores[s] = true;
      });
      var ordenados = Object.keys(setores).sort();
      sel.innerHTML = '<option value="todos">Todos os Setores</option>' +
        ordenados.map(function (s) {
          return '<option value="' + escapeHTML(s) + '"' + (s === atual ? ' selected' : '') + '>' + escapeHTML(s) + '</option>';
        }).join('');
    }

    function obterEquipamentosFiltradosAtuais() {
      aplicarOrdemPersonalizadaNoCatalogo();
      var pracaAtiva = getPracaAtual();
      var isUdi = pracaAtiva.indexOf('Uber') !== -1;
      var doCatalogoPraca = (catalogoEquipamentos || []).filter(function (eq) {
        if (!eq || eq.status_operacional === 'lixeira') return false;
        return isUdi ? (eq.praca === 'Uberlândia') : (eq.praca === 'Juiz de Fora');
      });

      var buscaInput = document.getElementById('eq-catalogo-search');
      var termo = buscaInput ? buscaInput.value.trim().toLowerCase() : '';
      var fStatus = document.getElementById('eq-filtro-status') ? document.getElementById('eq-filtro-status').value : 'todos';
      var fCrit   = document.getElementById('eq-filtro-criticidade') ? document.getElementById('eq-filtro-criticidade').value : 'todos';
      var fSetor  = document.getElementById('eq-filtro-setor') ? document.getElementById('eq-filtro-setor').value : 'todos';

      var filtrados = doCatalogoPraca.filter(function (eq) {
        var st = calcularStatusEquipamentoDinamico(eq);

        if (filtroEquipamentoTag !== 'todos') {
          var tagsEq = Array.isArray(eq.tags) ? eq.tags : [];
          var catLow = String(eq.categoria || '').toLowerCase();
          var tagLow = filtroEquipamentoTag.toLowerCase();
          var matchTag = tagsEq.some(function (t) { return String(t).toLowerCase() === tagLow; }) || catLow.indexOf(tagLow) !== -1;
          if (!matchTag) return false;
        }

        if (fStatus === 'atencao') {
          if (st !== 'atencao' && st !== 'observacao') return false;
        } else if (fStatus === 'manutencao') {
          if (st !== 'manutencao' && st !== 'rma') return false;
        } else if (fStatus === 'externa') {
          if (!eq.custodia_atual && !temAlertaPreventivaOuGarantia(eq)) return false;
        } else if (fStatus === 'alerta_prev') {
          if (!temAlertaPreventivaOuGarantia(eq)) return false;
        } else if (fStatus !== 'todos') {
          if (st !== fStatus) return false;
        }

        if (fCrit !== 'todos' && (eq.criticidade || 'normal') !== fCrit) return false;
        if (fSetor !== 'todos' && String(eq.setor_local || '').trim() !== fSetor) return false;

        if (termo) {
          var lu = eq.dados_tags && eq.dados_tags.liveu;
          var rd = eq.dados_tags && eq.dados_tags.rede;
          var rf = eq.dados_tags && eq.dados_tags.rf;
          var slotsTxt = (lu && Array.isArray(lu.slots))
            ? lu.slots.map(function (s) { return [s.operadora, s.numero_chip, s.telefone, s.imei].join(' '); }).join(' ')
            : '';
          var blobBusca = [
            eq.nome, eq.codigo_patrimonio, eq.numero_serie, eq.fabricante_modelo, eq.categoria,
            eq.setor_local, eq.rack_posicao, eq.obs_tecnicas, (eq.tags || []).join(' '),
            slotsTxt,
            rd ? [rd.ip_gerencia, rd.gateway_vlan, rd.switch_porta, rd.provedor_circuito].join(' ') : '',
            rf ? [rf.frequencia, rf.site_torre].join(' ') : '',
            eq.custodia_atual ? [eq.custodia_atual.responsavel, eq.custodia_atual.pauta].join(' ') : '',
            eq.rma_ativo ? [eq.rma_ativo.fornecedor, eq.rma_ativo.numero_os].join(' ') : ''
          ].join(' ').toLowerCase();
          if (blobBusca.indexOf(termo) === -1) return false;
        }
        return true;
      });

      return { praca: pracaAtiva, todosDaPraca: doCatalogoPraca, filtrados: filtrados };
    }

    function renderCatalogoEquipamentos() {
      var grid = document.getElementById('equipamentos-catalogo-grid');
      if (!grid) return;
      var ctx = obterEquipamentosFiltradosAtuais();
      var pracaBadge = document.getElementById('eq-catalogo-praca-badge');
      if (pracaBadge) pracaBadge.textContent = ctx.praca;

      popularFiltroSetores(ctx.todosDaPraca);

      var totOp = 0, totAt = 0, totManut = 0, totExt = 0;
      ctx.todosDaPraca.forEach(function (eq) {
        var st = calcularStatusEquipamentoDinamico(eq);
        if (st === 'manutencao' || st === 'rma') totManut++;
        else if (st === 'atencao' || st === 'observacao') totAt++;
        else if (st === 'operacional') totOp++;
        if (eq.custodia_atual || temAlertaPreventivaOuGarantia(eq)) totExt++;
      });

      var elTot = document.getElementById('eq-kpi-total');
      var elOp  = document.getElementById('eq-kpi-operacional');
      var elAt  = document.getElementById('eq-kpi-atencao');
      var elMan = document.getElementById('eq-kpi-manutencao');
      var elExt = document.getElementById('eq-kpi-externa');
      if (elTot) elTot.textContent = ctx.todosDaPraca.length;
      if (elOp)  elOp.textContent  = totOp;
      if (elAt)  elAt.textContent  = totAt;
      if (elMan) elMan.textContent = totManut;
      if (elExt) elExt.textContent = totExt;

      var cntLbl = document.getElementById('eq-contador-filtrados');
      if (cntLbl) cntLbl.textContent = 'Exibindo ' + ctx.filtrados.length + ' de ' + ctx.todosDaPraca.length + ' equipamento(s)';

      if (ctx.filtrados.length === 0) {
        grid.className = '';
        grid.innerHTML =
          '<div style="text-align:center;padding:44px 16px;background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);">' +
            '<i data-lucide="cpu" style="width:34px;height:34px;color:var(--muted);stroke-width:1.5;margin-bottom:8px;"></i>' +
            '<p style="font-size:14px;font-weight:700;color:var(--txt);">Nenhum equipamento encontrado</p>' +
            '<p style="font-size:12px;color:var(--muted);margin-top:3px;">Ajuste os filtros ou cadastre um novo ativo no catálogo da praça.</p>' +
          '</div>';
        if (UI) UI.refreshIcons(grid);
        return;
      }

      if (modoVisualizacaoEq === 'table') {
        grid.className = 'eq-table-wrap';
        grid.innerHTML = renderTabelaEquipamentosHTML(ctx.filtrados);
      } else {
        grid.className = 'eq-grid-cards';
        grid.innerHTML = ctx.filtrados.map(renderCardEquipamentoHTML).join('');
      }
      if (UI) UI.refreshIcons(grid);
    }
    window.renderCatalogoEquipamentos = renderCatalogoEquipamentos;

    function renderCardEquipamentoHTML(eq) {
      var st = calcularStatusEquipamentoDinamico(eq);
      var stInfo = obterInfoStatusBadge(st);
      var saude = calcularSaudeMTBF(eq);
      var safeId = escapeJSString(eq.id);
      var safePhoto = safeEqMedia(eq.foto_url);
      var thumbHTML = safePhoto
        ? '<img src="' + safePhoto + '" alt="' + escapeHTML(eq.nome) + '" loading="lazy" />'
        : '<i data-lucide="cpu" style="width:20px;height:20px;stroke-width:2;"></i>';

      var critHTML = '';
      if (eq.criticidade === 'critico') critHTML = '<span class="eq-crit-badge eq-crit-critico">NO AR</span>';
      else if (eq.criticidade === 'alto') critHTML = '<span class="eq-crit-badge eq-crit-alto">ALTA</span>';

      var banners = '';
      if (eq.rma_ativo && eq.rma_ativo.fornecedor) {
        var dRma = diasAteDataISO(eq.rma_ativo.previsao_retorno);
        var atrasoRma = (dRma !== null && dRma < 0) ? (' · Atrasado ' + Math.abs(dRma) + 'd') : '';
        banners += '<div class="eq-banner-inline eq-banner-rma"><i data-lucide="package-open" style="width:12px;height:12px;"></i> RMA: ' + escapeHTML(eq.rma_ativo.fornecedor) + (eq.rma_ativo.numero_os ? (' (' + escapeHTML(eq.rma_ativo.numero_os) + ')') : '') + atrasoRma + '</div>';
      }
      if (eq.custodia_atual && eq.custodia_atual.responsavel) {
        banners += '<div class="eq-banner-inline eq-banner-custodia"><i data-lucide="briefcase" style="width:12px;height:12px;"></i> Externa: ' + escapeHTML(eq.custodia_atual.responsavel) + (eq.custodia_atual.pauta ? (' · ' + escapeHTML(eq.custodia_atual.pauta)) : '') + '</div>';
      }
      var dPrev = diasAteDataISO(eq.proxima_preventiva);
      if (dPrev !== null && dPrev <= 15) {
        banners += '<div class="eq-banner-inline eq-banner-prev"><i data-lucide="calendar-clock" style="width:12px;height:12px;"></i> Preventiva ' + (dPrev < 0 ? ('atrasada há ' + Math.abs(dPrev) + 'd') : (dPrev === 0 ? 'hoje' : ('em ' + dPrev + 'd'))) + '</div>';
      }

      var ipVal = (eq.dados_tags && eq.dados_tags.rede && eq.dados_tags.rede.ip_gerencia) ? eq.dados_tags.rede.ip_gerencia : '';
      var luSlots = (eq.dados_tags && eq.dados_tags.liveu && Array.isArray(eq.dados_tags.liveu.slots)) ? eq.dados_tags.liveu.slots.length : 0;

      var tagsHTML = (eq.tags || []).slice(0, 4).map(function (t) {
        return '<span class="tag tag-gray-soft" style="font-size:10px;padding:2px 6px;">' + escapeHTML(t) + '</span>';
      }).join('');
      if (luSlots > 0) tagsHTML += '<span class="tag tag-b" style="font-size:10px;padding:2px 6px;">' + luSlots + ' chip(s)</span>';
      if (ipVal) tagsHTML += '<span class="eq-copy-chip" onclick="copiarTextoRapidoEquipamento(\'' + escapeJSString(ipVal) + '\',\'IP\',event)" title="Copiar IP">' + escapeHTML(ipVal) + '</span>';

      var corSaude = saude.dispPct >= 90 ? '#15803D' : saude.dispPct >= 70 ? '#D97706' : '#DC2626';

      return (
        '<article class="eq-card" data-eq-id="' + escapeHTML(eq.id) + '" draggable="true" ondragstart="iniciarArrastoEquipamento(event,\'' + safeId + '\')" ondragover="event.preventDefault()" ondrop="soltarArrastoEquipamento(event,\'' + safeId + '\')" onclick="abrirFichaVidaEquipamento(\'' + safeId + '\')">' +
          '<div class="eq-card-top-bar ' + stInfo.bar + '"></div>' +
          '<div class="eq-card-body">' +
            '<div class="eq-card-head">' +
              '<div class="eq-card-thumb">' + thumbHTML + '</div>' +
              '<div class="eq-card-title-wrap">' +
                '<div style="display:flex;align-items:center;gap:6px;">' +
                  '<div class="eq-card-title">' + escapeHTML(eq.nome) + '</div>' +
                  critHTML +
                '</div>' +
                '<div class="eq-card-sub">' + escapeHTML(eq.categoria) + (eq.fabricante_modelo ? (' · ' + escapeHTML(eq.fabricante_modelo)) : '') + '</div>' +
                '<div style="margin-top:5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                  '<span class="tag ' + stInfo.cls + '" style="font-size:10.5px;">' + stInfo.label + '</span>' +
                  (eq._dirtyLocal ? '<span class="tag tag-y" style="font-size:9.5px;">Sync pendente</span>' : '') +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="eq-card-meta-grid">' +
              '<div class="eq-meta-cell"><span>Patrimônio</span><strong>' + escapeHTML(eq.codigo_patrimonio || '—') + '</strong></div>' +
              '<div class="eq-meta-cell"><span>Nº Série</span><strong>' + escapeHTML(eq.numero_serie || '—') + '</strong></div>' +
              '<div class="eq-meta-cell"><span>Setor / Local</span><strong style="font-family:inherit;">' + escapeHTML(eq.setor_local || '—') + '</strong></div>' +
              '<div class="eq-meta-cell"><span>Rack / Saúde</span><strong style="font-family:inherit;color:' + corSaude + ';">' + (eq.rack_posicao ? (escapeHTML(eq.rack_posicao) + ' · ') : '') + saude.dispPct + '%</strong></div>' +
            '</div>' +
            banners +
            (tagsHTML ? '<div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;">' + tagsHTML + '</div>' : '') +
          '</div>' +
          '<div class="eq-card-footer" onclick="event.stopPropagation();">' +
            '<span style="font-size:11px;color:var(--muted);font-weight:600;">' + saude.ocs.length + ' oc. · ' + saude.totalTx + ' tx</span>' +
            '<div style="display:flex;gap:4px;">' +
              '<button type="button" class="btn btn-ghost btn-xs" onclick="abrirModalCheckoutEquipamento(\'' + safeId + '\')" title="Empréstimo / Saída Externa" style="padding:4px 7px;color:#4F46E5;"><i data-lucide="briefcase" style="width:13px;height:13px;"></i></button>' +
              '<button type="button" class="btn btn-ghost btn-xs" onclick="abrirModalCadastroEquipamento(\'' + safeId + '\')" title="Editar Equipamento" style="padding:4px 7px;"><i data-lucide="edit-3" style="width:13px;height:13px;"></i></button>' +
              '<button type="button" class="btn btn-ghost btn-xs" onclick="excluirEquipamentoParaLixeira(\'' + safeId + '\')" title="Mover para a Lixeira" style="padding:4px 7px;color:var(--red);"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>' +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }

    function renderTabelaEquipamentosHTML(lista) {
      var rows = lista.map(function (eq) {
        var st = calcularStatusEquipamentoDinamico(eq);
        var stInfo = obterInfoStatusBadge(st);
        var saude = calcularSaudeMTBF(eq);
        var safeId = escapeJSString(eq.id);
        var ipVal = (eq.dados_tags && eq.dados_tags.rede && eq.dados_tags.rede.ip_gerencia) ? eq.dados_tags.rede.ip_gerencia : '';
        var custTxt = (eq.custodia_atual && eq.custodia_atual.responsavel)
          ? '<span class="tag" style="background:#EEF2FF;color:#3730A3;font-size:10px;">🎒 ' + escapeHTML(eq.custodia_atual.responsavel) + '</span>'
          : (eq.rma_ativo && eq.rma_ativo.fornecedor
            ? '<span class="tag tag-r" style="font-size:10px;">📦 ' + escapeHTML(eq.rma_ativo.fornecedor) + '</span>'
            : '<span style="color:var(--muted);font-size:11px;">Na base</span>');

        var patSnHTML = '';
        if (eq.codigo_patrimonio) {
          patSnHTML += '<div><span class="eq-copy-chip" onclick="copiarTextoRapidoEquipamento(\'' + escapeJSString(eq.codigo_patrimonio) + '\',\'Patrimônio\',event)" title="Copiar Patrimônio">PAT: ' + escapeHTML(eq.codigo_patrimonio) + '</span></div>';
        }
        if (eq.numero_serie) {
          patSnHTML += '<div style="margin-top:3px;"><span class="eq-copy-chip" onclick="copiarTextoRapidoEquipamento(\'' + escapeJSString(eq.numero_serie) + '\',\'Série\',event)" title="Copiar Nº Série">S/N: ' + escapeHTML(eq.numero_serie) + '</span></div>';
        }
        if (!patSnHTML) patSnHTML = '<span style="color:var(--muted);">—</span>';

        var localIpHTML = '<div>' + escapeHTML(eq.setor_local || '—') + (eq.rack_posicao ? (' · <span style="color:var(--muted);">' + escapeHTML(eq.rack_posicao) + '</span>') : '') + '</div>';
        if (ipVal) {
          localIpHTML += '<div style="margin-top:3px;"><span class="eq-copy-chip" onclick="copiarTextoRapidoEquipamento(\'' + escapeJSString(ipVal) + '\',\'IP\',event)" title="Copiar IP">' + escapeHTML(ipVal) + '</span></div>';
        }

        return (
          '<tr onclick="abrirFichaVidaEquipamento(\'' + safeId + '\')">' +
            '<td>' +
              '<div style="font-weight:800;color:var(--txt);display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                escapeHTML(eq.nome) +
                (eq.criticidade === 'critico' ? '<span class="eq-crit-badge eq-crit-critico">NO AR</span>' : '') +
              '</div>' +
              '<div style="font-size:11px;color:var(--muted);">' + escapeHTML(eq.categoria) + (eq.fabricante_modelo ? (' · ' + escapeHTML(eq.fabricante_modelo)) : '') + '</div>' +
            '</td>' +
            '<td>' + patSnHTML + '</td>' +
            '<td>' + localIpHTML + '</td>' +
            '<td><span class="tag ' + stInfo.cls + '" style="font-size:10.5px;white-space:nowrap;">' + stInfo.label + '</span></td>' +
            '<td>' + custTxt + '</td>' +
            '<td style="font-weight:700;white-space:nowrap;color:' + (saude.dispPct >= 90 ? '#15803D' : '#D97706') + ';">' + saude.dispPct + '% <span style="font-weight:500;color:var(--muted);font-size:10.5px;">(' + saude.ocs.length + ' oc.)</span></td>' +
            '<td onclick="event.stopPropagation();" style="white-space:nowrap;">' +
              '<button type="button" class="btn btn-ghost btn-xs" onclick="abrirModalCheckoutEquipamento(\'' + safeId + '\')" title="Empréstimo/Externa"><i data-lucide="briefcase" style="width:13px;height:13px;color:#4F46E5;"></i></button>' +
              '<button type="button" class="btn btn-ghost btn-xs" onclick="abrirModalCadastroEquipamento(\'' + safeId + '\')" title="Editar"><i data-lucide="edit-3" style="width:13px;height:13px;"></i></button>' +
              '<button type="button" class="btn btn-ghost btn-xs" onclick="excluirEquipamentoParaLixeira(\'' + safeId + '\')" title="Excluir"><i data-lucide="trash-2" style="width:13px;height:13px;color:var(--red);"></i></button>' +
            '</td>' +
          '</tr>'
        );
      }).join('');

      return (
        '<table class="eq-table">' +
          '<thead><tr>' +
            '<th>Equipamento / Modelo</th><th>Patrimônio / S/N</th><th>Local / Rack / IP</th><th>Status</th><th>Custódia / RMA</th><th>Saúde</th><th>Ações</th>' +
          '</tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>'
      );
    }

    var _eqDragSourceId = null;
    window._arrastandoEqAgora = false;
    function iniciarArrastoEquipamento(ev, id) {
      _eqDragSourceId = id;
      window._arrastandoEqAgora = true;
      if (ev && ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = 'move';
        try { ev.dataTransfer.setData('text/plain', id); } catch (e) {}
      }
    }
    window.iniciarArrastoEquipamento = iniciarArrastoEquipamento;

    function soltarArrastoEquipamento(ev, targetId) {
      if (ev) ev.preventDefault();
      window._arrastandoEqAgora = false;
      if (!_eqDragSourceId || _eqDragSourceId === targetId) return;
      var srcIdx = catalogoEquipamentos.findIndex(function (e) { return e && e.id === _eqDragSourceId; });
      var dstIdx = catalogoEquipamentos.findIndex(function (e) { return e && e.id === targetId; });
      if (srcIdx === -1 || dstIdx === -1) return;
      var moved = catalogoEquipamentos.splice(srcIdx, 1)[0];
      catalogoEquipamentos.splice(dstIdx, 0, moved);
      var pracaAtiva = getPracaAtual();
      var nomesPraca = catalogoEquipamentos
        .filter(function (e) { return e && e.praca === pracaAtiva && e.status_operacional !== 'lixeira'; })
        .map(function (e, idx) {
          e.ordem = idx;
          if (e.metricas) e.metricas.ordem = idx;
          return e.nome;
        });
      salvarOrdemPersonalizadaEquipamentos(pracaAtiva, nomesPraca);
      salvarCatalogoEquipamentosLocal();
      renderCatalogoEquipamentos();
      _eqDragSourceId = null;
    }
    window.soltarArrastoEquipamento = soltarArrastoEquipamento;

    /* ─── 6. Modal Cadastro / Edição 2.0 (3 Abas + Storage + Persistência Real com await) ─── */
    function alternarAbaFormEquipamento(aba, btn) {
      ['geral', 'tecnica', 'aquisicao'].forEach(function (k) {
        var el = document.getElementById('eq-form-tab-' + k);
        if (el) el.style.display = (k === aba) ? 'flex' : 'none';
      });
      document.querySelectorAll('#popup-novo-equipamento .eq-modal-tab').forEach(function (b) {
        b.classList.toggle('on', b.getAttribute('data-eq-form-tab') === aba);
      });
      if (btn) btn.classList.add('on');
      if (aba === 'tecnica') atualizarSecoesTecnicasFormEq();
    }
    window.alternarAbaFormEquipamento = alternarAbaFormEquipamento;

    function recalcularDataPreventivaFormEq() {
      var dias = Number(document.getElementById('novo-eq-prev-dias') ? document.getElementById('novo-eq-prev-dias').value : 0);
      var proxEl = document.getElementById('novo-eq-prev-proxima');
      if (proxEl && dias > 0 && !proxEl.value) {
        proxEl.value = adicionarDiasISO(dias);
      }
    }
    window.recalcularDataPreventivaFormEq = recalcularDataPreventivaFormEq;

    function atualizarSecoesTecnicasFormEq() {
      var cat = (document.getElementById('novo-eq-tipo') ? document.getElementById('novo-eq-tipo').value : '').toLowerCase();
      var hasTag = function (t) { return tagsSelecionadasModalEq.some(function (x) { return x.toLowerCase() === t.toLowerCase(); }); };

      var barLu = document.getElementById('eq-modal-tag-liveu-bar');
      var barRd = document.getElementById('eq-modal-tag-rede-bar');
      var boxRf = document.getElementById('eq-form-specs-rf');
      var boxEst = document.getElementById('eq-form-specs-estudio');

      if (barLu) barLu.style.display = (hasTag('LiveU') || cat.indexOf('liveu') !== -1) ? 'flex' : 'none';
      if (barRd) barRd.style.display = (hasTag('Rede/Fibra') || hasTag('TI') || cat.indexOf('internet') !== -1 || cat.indexOf('servidor') !== -1) ? 'flex' : 'none';
      if (boxRf) boxRf.style.display = (hasTag('RF') || hasTag('Satélite') || cat.indexOf('rf') !== -1) ? 'block' : 'none';
      if (boxEst) boxEst.style.display = (hasTag('Estúdio') || hasTag('Áudio') || hasTag('Vídeo') || cat.indexOf('estúdio') !== -1 || cat.indexOf('áudio') !== -1) ? 'block' : 'none';

      var resLu = document.getElementById('eq-modal-liveu-resumo');
      if (resLu) {
        var lu = dadosTagsModalEq.liveu ? normalizarDadosLiveU(dadosTagsModalEq.liveu) : null;
        resLu.textContent = (lu && lu.slots.length > 0) ? (lu.slots.length + ' slot(s) configurado(s)' + (lu.chips_modens_tv ? (' · ' + lu.chips_modens_tv) : '')) : 'Nenhum chip/modem configurado';
      }
      var resRd = document.getElementById('eq-modal-rede-resumo');
      if (resRd) {
        var rd = dadosTagsModalEq.rede ? normalizarDadosRede(dadosTagsModalEq.rede) : null;
        resRd.textContent = (rd && (rd.ip_gerencia || rd.provedor_circuito)) ? [rd.ip_gerencia, rd.provedor_circuito].filter(Boolean).join(' · ') : 'Nenhum dado de rede configurado';
      }
    }
    window.atualizarSecoesTecnicasFormEq = atualizarSecoesTecnicasFormEq;

    function renderSeletorTagsModalEq() {
      var wrap = document.getElementById('eq-modal-tags-selector');
      if (!wrap) return;
      wrap.innerHTML = TAGS_PADRAO_EQUIPAMENTOS.map(function (t) {
        var ativo = tagsSelecionadasModalEq.some(function (x) { return x.toLowerCase() === t.toLowerCase(); });
        return '<button type="button" class="pill' + (ativo ? ' on' : '') + '" onclick="toggleTagModalEquipamento(\'' + escapeJSString(t) + '\')" style="font-size:11.5px;padding:5px 11px;">' + escapeHTML(t) + '</button>';
      }).join('');
      atualizarSecoesTecnicasFormEq();
    }

    function toggleTagModalEquipamento(tag) {
      var idx = tagsSelecionadasModalEq.findIndex(function (x) { return x.toLowerCase() === tag.toLowerCase(); });
      if (idx === -1) tagsSelecionadasModalEq.push(tag);
      else tagsSelecionadasModalEq.splice(idx, 1);
      renderSeletorTagsModalEq();
    }
    window.toggleTagModalEquipamento = toggleTagModalEquipamento;

    function atualizarPreviewFotoModalEq(statusTxt) {
      var prev = document.getElementById('novo-eq-foto-preview');
      var btnRem = document.getElementById('btn-remover-foto-eq');
      var stEl = document.getElementById('novo-eq-foto-status');
      var safe = safeEqMedia(fotoUrlModalEq);
      if (prev) {
        prev.innerHTML = safe
          ? '<img src="' + safe + '" alt="Foto" style="width:100%;height:100%;object-fit:cover;" />'
          : '<i data-lucide="camera" style="width:22px;height:22px;"></i>';
      }
      if (btnRem) btnRem.style.display = safe ? 'inline-flex' : 'none';
      if (stEl && statusTxt) stEl.textContent = statusTxt;
      if (UI) UI.refreshIcons(prev);
    }

    function processarFotoEquipamentoInput(input) {
      var file = input && input.files && input.files[0];
      if (!file) return;
      if (!/^image\/(jpeg|jpg|png|webp|gif|bmp)$/i.test(file.type || '')) {
        mostrarToast('Formato Inválido', 'Envie uma imagem JPG, PNG ou WEBP.', 'warning');
        input.value = '';
        return;
      }
      atualizarPreviewFotoModalEq('Comprimindo e enviando imagem...');
      var reader = new FileReader();
      reader.onload = function (e) {
        var img = new Image();
        img.onload = function () {
          var maxDim = 900;
          var w = img.width || 600, h = img.height || 600;
          if (w > maxDim || h > maxDim) {
            if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          var cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          var dataUrl = cv.toDataURL('image/jpeg', 0.82);
          fotoUrlModalEq = dataUrl;
          atualizarPreviewFotoModalEq('Prévia pronta · enviando para o Storage...');
          if (typeof cv.toBlob === 'function' && window.DBService && typeof window.DBService.uploadMedia === 'function') {
            cv.toBlob(function (blob) {
              if (!blob) return;
              var slugPraca = getPracaAtual().indexOf('Uber') !== -1 ? 'udi' : 'jf';
              window.DBService.uploadMedia(blob, 'equipamentos/' + slugPraca, file.name || 'equipamento.jpg').then(function (up) {
                if (up && up.ok && up.url) {
                  fotoUrlModalEq = up.url;
                  atualizarPreviewFotoModalEq('Foto salva no Supabase Storage com sucesso!');
                } else {
                  atualizarPreviewFotoModalEq('Foto pronta (modo compacto local)');
                }
              }).catch(function () {
                atualizarPreviewFotoModalEq('Foto pronta (modo compacto local)');
              });
            }, 'image/jpeg', 0.82);
          }
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
      input.value = '';
    }
    window.processarFotoEquipamentoInput = processarFotoEquipamentoInput;

    function removerFotoEquipamentoModal() {
      fotoUrlModalEq = '';
      atualizarPreviewFotoModalEq('Foto removida');
    }
    window.removerFotoEquipamentoModal = removerFotoEquipamentoModal;

    function exibirErroFormEq(msg) {
      var el = document.getElementById('novo-eq-erro-msg');
      if (!el) return;
      if (!msg) {
        el.style.display = 'none';
        el.innerHTML = '';
        return;
      }
      el.style.display = 'block';
      el.innerHTML = '<strong>Não foi possível salvar no banco:</strong> ' + escapeHTML(msg);
    }

    function gerarDiffEquipamento(antes, depois) {
      var mudancas = [];
      var campos = [
        { k: 'nome', label: 'Nome' }, { k: 'codigo_patrimonio', label: 'Patrimônio' },
        { k: 'numero_serie', label: 'Nº Série' }, { k: 'fabricante_modelo', label: 'Modelo' },
        { k: 'categoria', label: 'Categoria' }, { k: 'setor_local', label: 'Setor/Local' },
        { k: 'rack_posicao', label: 'Rack/Posição' }, { k: 'criticidade', label: 'Criticidade' },
        { k: 'status_operacional', label: 'Status' }, { k: 'proxima_preventiva', label: 'Próxima Preventiva' }
      ];
      campos.forEach(function (c) {
        var vA = String(antes[c.k] || '').trim() || '—';
        var vD = String(depois[c.k] || '').trim() || '—';
        if (vA !== vD) mudancas.push({ campo: c.label, antes: vA, depois: vD });
      });
      if ((antes.tags || []).join(',') !== (depois.tags || []).join(',')) {
        mudancas.push({ campo: 'Tags', antes: (antes.tags || []).join(', ') || '—', depois: (depois.tags || []).join(', ') || '—' });
      }
      if (JSON.stringify(antes.dados_tags || {}) !== JSON.stringify(depois.dados_tags || {})) {
        mudancas.push({ campo: 'Ficha Técnica', antes: 'Anterior', depois: 'Especificações atualizadas' });
      }
      return mudancas;
    }

    function abrirModalCadastroEquipamento(idEdicao) {
      exibirErroFormEq('');
      alternarAbaFormEquipamento('geral');
      var eq = idEdicao ? (catalogoEquipamentos || []).find(function (e) { return e && (e.id === idEdicao || e.nome === idEdicao); }) : null;

      var setVal = function (id, v) { var el = document.getElementById(id); if (el) el.value = (v !== undefined && v !== null) ? v : ''; };
      var titleEl = document.getElementById('novo-eq-title');
      var exRelEl = document.getElementById('novo-eq-exibir-relatorios');

      if (eq) {
        if (titleEl) titleEl.textContent = 'Modificar Equipamento · ' + eq.nome;
        setVal('novo-eq-id', eq.id);
        setVal('novo-eq-nome', eq.nome);
        setVal('novo-eq-patrimonio', eq.codigo_patrimonio);
        setVal('novo-eq-serie', eq.numero_serie);
        setVal('novo-eq-modelo', eq.fabricante_modelo);
        setVal('novo-eq-tipo', eq.categoria || 'Mochilink / LiveU');
        setVal('novo-eq-setor', eq.setor_local);
        setVal('novo-eq-rack', eq.rack_posicao);
        setVal('novo-eq-criticidade', eq.criticidade || 'normal');
        setVal('novo-eq-status', eq.status_operacional || 'operacional');
        setVal('novo-eq-obs', eq.obs_tecnicas);
        if (exRelEl) exRelEl.checked = (eq.exibir_nos_relatorios !== false);

        var aq = normalizarAquisicao(eq.aquisicao);
        setVal('novo-eq-aq-data', aq.data);
        setVal('novo-eq-aq-garantia', aq.garantia_ate);
        setVal('novo-eq-aq-nf', aq.nf);
        setVal('novo-eq-aq-valor', aq.valor);
        setVal('novo-eq-aq-fornecedor', aq.fornecedor);
        setVal('novo-eq-prev-dias', String(eq.preventiva_dias || 0));
        setVal('novo-eq-prev-proxima', eq.proxima_preventiva || '');

        var rf = normalizarDadosRF(eq.dados_tags && eq.dados_tags.rf);
        setVal('novo-eq-rf-freq', rf.frequencia);
        setVal('novo-eq-rf-pot', rf.potencia);
        setVal('novo-eq-rf-site', rf.site_torre);
        setVal('novo-eq-rf-anatel', rf.anatel_antena);

        var est = normalizarDadosEstudio(eq.dados_tags && eq.dados_tags.estudio);
        setVal('novo-eq-est-sinal', est.sinal);
        setVal('novo-eq-est-resolucao', est.resolucao_matriz);
        setVal('novo-eq-est-acessorios', est.acessorios);

        tagsSelecionadasModalEq = Array.isArray(eq.tags) ? eq.tags.slice() : ['Transmissão'];
        fotoUrlModalEq = eq.foto_url || '';
        dadosTagsModalEq = JSON.parse(JSON.stringify(eq.dados_tags || {}));
      } else {
        if (titleEl) titleEl.textContent = 'Cadastrar Novo Equipamento';
        ['novo-eq-id','novo-eq-nome','novo-eq-patrimonio','novo-eq-serie','novo-eq-modelo','novo-eq-rack','novo-eq-obs',
         'novo-eq-aq-data','novo-eq-aq-garantia','novo-eq-aq-nf','novo-eq-aq-valor','novo-eq-aq-fornecedor','novo-eq-prev-proxima',
         'novo-eq-rf-freq','novo-eq-rf-pot','novo-eq-rf-site','novo-eq-rf-anatel','novo-eq-est-sinal','novo-eq-est-resolucao','novo-eq-est-acessorios'
        ].forEach(function (id) { setVal(id, ''); });
        setVal('novo-eq-tipo', 'Mochilink / LiveU');
        setVal('novo-eq-setor', 'Central Técnica');
        setVal('novo-eq-criticidade', 'normal');
        setVal('novo-eq-status', 'operacional');
        setVal('novo-eq-prev-dias', '0');
        if (exRelEl) exRelEl.checked = true;
        tagsSelecionadasModalEq = ['Transmissão'];
        fotoUrlModalEq = '';
        dadosTagsModalEq = {};
      }
      atualizarPreviewFotoModalEq(fotoUrlModalEq ? 'Foto carregada' : 'Aparece no catálogo, tabela e Ficha de Vida');
      renderSeletorTagsModalEq();
      abrirPopup('popup-novo-equipamento');
      var nomeEl = document.getElementById('novo-eq-nome');
      if (nomeEl) setTimeout(function () { nomeEl.focus(); }, 120);
    }
    window.abrirModalCadastroEquipamento = abrirModalCadastroEquipamento;
    window.abrirModalNovoEquipamento = abrirModalCadastroEquipamento;

    async function salvarNovoEquipamentoDashboard() {
      exibirErroFormEq('');
      var getVal = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; };
      var idEdicao = getVal('novo-eq-id');
      var nome = getVal('novo-eq-nome').toUpperCase();
      if (!nome) {
        exibirErroFormEq('Informe o Nome de Identificação do equipamento.');
        alternarAbaFormEquipamento('geral');
        var nomeEl = document.getElementById('novo-eq-nome');
        if (nomeEl) nomeEl.focus();
        return;
      }

      var praca = getPracaAtual();
      var duplicado = (catalogoEquipamentos || []).find(function (e) {
        return e && e.status_operacional !== 'lixeira' && e.praca === praca && e.nome === nome && e.id !== idEdicao;
      });
      if (duplicado) {
        exibirErroFormEq('Já existe um equipamento ativo chamado "' + nome + '" na praça de ' + praca + '.');
        return;
      }

      var btn = document.getElementById('btn-salvar-novo-eq');
      var txtOrig = btn ? btn.textContent : 'Salvar Equipamento';
      if (btn) { btn.disabled = true; btn.textContent = 'Salvando no banco...'; }

      var exRelEl = document.getElementById('novo-eq-exibir-relatorios');
      var exibirRelVal = exRelEl ? !!exRelEl.checked : true;
      var operadorAtual = getUsuarioAtual();

      var dadosTagsFinal = JSON.parse(JSON.stringify(dadosTagsModalEq || {}));
      if (dadosTagsFinal.liveu) dadosTagsFinal.liveu = normalizarDadosLiveU(dadosTagsFinal.liveu);
      if (dadosTagsFinal.rede)  dadosTagsFinal.rede  = normalizarDadosRede(dadosTagsFinal.rede);

      var rfObj = normalizarDadosRF({
        frequencia: getVal('novo-eq-rf-freq'),
        potencia: getVal('novo-eq-rf-pot'),
        site_torre: getVal('novo-eq-rf-site'),
        anatel_antena: getVal('novo-eq-rf-anatel')
      });
      if (rfObj.frequencia || rfObj.potencia || rfObj.site_torre || rfObj.anatel_antena) dadosTagsFinal.rf = rfObj;
      else delete dadosTagsFinal.rf;

      var estObj = normalizarDadosEstudio({
        sinal: getVal('novo-eq-est-sinal'),
        resolucao_matriz: getVal('novo-eq-est-resolucao'),
        acessorios: getVal('novo-eq-est-acessorios')
      });
      if (estObj.sinal || estObj.resolucao_matriz || estObj.acessorios) dadosTagsFinal.estudio = estObj;
      else delete dadosTagsFinal.estudio;

      var aqObj = normalizarAquisicao({
        data: getVal('novo-eq-aq-data'),
        garantia_ate: getVal('novo-eq-aq-garantia'),
        nf: getVal('novo-eq-aq-nf'),
        valor: getVal('novo-eq-aq-valor'),
        fornecedor: getVal('novo-eq-aq-fornecedor')
      });
      var prevDias = Number(getVal('novo-eq-prev-dias') || 0);
      var proxPrev = getVal('novo-eq-prev-proxima');

      var itemSalvo = null;
      var idxExist = idEdicao ? catalogoEquipamentos.findIndex(function (e) { return e && e.id === idEdicao; }) : -1;
      var snapshotAnterior = idxExist !== -1 ? JSON.parse(JSON.stringify(catalogoEquipamentos[idxExist])) : null;

      if (idxExist !== -1) {
        var e = catalogoEquipamentos[idxExist];
        var atualizado = sanitizarEquipamento(Object.assign({}, e, {
          nome: nome,
          codigo_patrimonio: getVal('novo-eq-patrimonio'),
          numero_serie: getVal('novo-eq-serie'),
          fabricante_modelo: getVal('novo-eq-modelo'),
          categoria: getVal('novo-eq-tipo') || 'Mochilink / LiveU',
          setor_local: getVal('novo-eq-setor') || 'Central Técnica',
          rack_posicao: getVal('novo-eq-rack'),
          criticidade: getVal('novo-eq-criticidade') || 'normal',
          status_operacional: getVal('novo-eq-status') || 'operacional',
          exibir_nos_relatorios: exibirRelVal,
          foto_url: fotoUrlModalEq || '',
          dados_tags: dadosTagsFinal,
          specs: dadosTagsFinal,
          aquisicao: aqObj,
          preventiva_dias: prevDias,
          proxima_preventiva: proxPrev,
          obs_tecnicas: getVal('novo-eq-obs'),
          tags: tagsSelecionadasModalEq.slice(),
          atualizado_em: Date.now(),
          atualizado_por: operadorAtual,
          _dirtyLocal: true
        }));
        var mudancas = gerarDiffEquipamento(snapshotAnterior, atualizado);
        if (mudancas.length > 0) {
          atualizado.historico_edicoes.unshift({ autor: operadorAtual, dataHora: formatDataHoraLocal(), mudancas: mudancas });
          atualizado.historico_edicoes = atualizado.historico_edicoes.slice(0, 30);
        }
        catalogoEquipamentos[idxExist] = atualizado;
        itemSalvo = atualizado;
      } else {
        itemSalvo = sanitizarEquipamento({
          id: 'eq_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
          nome: nome,
          codigo_patrimonio: getVal('novo-eq-patrimonio'),
          numero_serie: getVal('novo-eq-serie'),
          fabricante_modelo: getVal('novo-eq-modelo'),
          categoria: getVal('novo-eq-tipo') || 'Mochilink / LiveU',
          praca: praca,
          setor_local: getVal('novo-eq-setor') || 'Central Técnica',
          rack_posicao: getVal('novo-eq-rack'),
          criticidade: getVal('novo-eq-criticidade') || 'normal',
          status_operacional: getVal('novo-eq-status') || 'operacional',
          exibir_nos_relatorios: exibirRelVal,
          foto_url: fotoUrlModalEq || '',
          dados_tags: dadosTagsFinal,
          specs: dadosTagsFinal,
          aquisicao: aqObj,
          preventiva_dias: prevDias,
          proxima_preventiva: proxPrev,
          historico_edicoes: [],
          eventos: [],
          atualizado_em: Date.now(),
          atualizado_por: operadorAtual,
          obs_tecnicas: getVal('novo-eq-obs'),
          tags: tagsSelecionadasModalEq.slice(),
          _dirtyLocal: true,
          criado_por: operadorAtual,
          criado_em: Date.now()
        });
        catalogoEquipamentos.push(itemSalvo);
      }

      salvarCatalogoEquipamentosLocal();
      var resDb = await salvarEquipamentoPostgreSQL(itemSalvo, !!idEdicao);

      if (btn) { btn.disabled = false; btn.textContent = txtOrig; }

      if (!resDb.ok && !resDb.offline) {
        /* Mantém o modal aberto e informa o erro real do Supabase em vez de fingir sucesso! */
        exibirErroFormEq(resDb.error + ' (HTTP ' + (resDb.status || 0) + '). Os dados foram mantidos no cache local para não perder nada; corrija a tabela/permissão no Supabase e tente salvar novamente.');
        renderCatalogoEquipamentos();
        return;
      }

      window._ultimoEqAdicionado = nome;
      if (window._eqTriggeringSelect) {
        try { window._eqTriggeringSelect.value = nome; } catch (eSel) {}
        window._eqTriggeringSelect = null;
      }

      fecharPopup('popup-novo-equipamento');
      renderCatalogoEquipamentos();
      renderDashboards();
      if (eqFichaAbertaId && itemSalvo && eqFichaAbertaId === itemSalvo.id) {
        var fichaPop = document.getElementById('popup-ficha-vida-equipamento');
        if (fichaPop && !fichaPop.hasAttribute('hidden')) {
          abrirFichaVidaEquipamento(itemSalvo.id, true);
        }
      }

      mostrarToast(
        resDb.offline ? 'Salvo Localmente (Offline)' : (idEdicao ? 'Equipamento Atualizado' : 'Equipamento Cadastrado'),
        resDb.offline
          ? (nome + ' salvo neste computador. Será enviado ao banco quando conectar.')
          : (nome + ' confirmado no PostgreSQL com sucesso!'),
        resDb.offline ? 'warning' : 'success'
      );
    }
    window.salvarNovoEquipamentoDashboard = salvarNovoEquipamentoDashboard;

    /* ─── 7. Submodais Técnicos (LiveU & Rede/Fibra) ─── */
    function renderSlotsLiveUModal() {
      var cont = document.getElementById('liveu-slots-container');
      if (!cont) return;
      if (!Array.isArray(liveuSlotsDraft) || liveuSlotsDraft.length === 0) {
        cont.innerHTML = '<div style="text-align:center;padding:22px;background:#F8FAFC;border:1px dashed var(--border);border-radius:10px;color:var(--muted);font-size:12px;">Nenhum chip/modem adicionado. Clique em <strong>+ Adicionar Chip / Modem</strong> acima.</div>';
        return;
      }
      cont.innerHTML = liveuSlotsDraft.map(function (s, idx) {
        var imgs = (s.imagens || []).map(function (u, iIdx) {
          var safe = safeEqMedia(u);
          if (!safe) return '';
          return '<div style="position:relative;width:46px;height:46px;border-radius:6px;overflow:hidden;border:1px solid var(--border);"><img src="' + safe + '" style="width:100%;height:100%;object-fit:cover;cursor:pointer;" onclick="TVApp.EventBus.emit(\'ui:quicklook\',{src:\'' + escapeJSString(safe) + '\',name:\'Slot ' + (idx + 1) + '\'})" /><button type="button" onclick="removerFotoSlotLiveU(' + idx + ',' + iIdx + ')" style="position:absolute;top:1px;right:1px;background:rgba(0,0,0,0.65);color:#fff;border:none;border-radius:50%;width:15px;height:15px;font-size:10px;cursor:pointer;line-height:1;">&times;</button></div>';
        }).join('');
        return (
          '<div style="background:#F8FAFC;border:1px solid var(--border);border-radius:10px;padding:12px;">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
              '<strong style="font-size:12px;color:#1E3A8A;">Slot #' + (idx + 1) + '</strong>' +
              '<button type="button" class="btn btn-ghost btn-xs" onclick="removerSlotLiveU(' + idx + ')" style="color:var(--red);font-weight:700;">Remover Slot</button>' +
            '</div>' +
            '<div class="fg2">' +
              '<div class="frow"><label>Operadora</label><select onchange="atualizarCampoSlotLiveU(' + idx + ',\'operadora\',this.value)">' +
                ['Vivo','Claro','TIM','Algar','Starlink','Outra'].map(function (op) { return '<option value="' + op + '"' + (s.operadora === op ? ' selected' : '') + '>' + op + '</option>'; }).join('') +
              '</select></div>' +
              '<div class="frow"><label>Status no Slot</label><select onchange="atualizarCampoSlotLiveU(' + idx + ',\'inserido\',this.value)">' +
                ['Inserido (Ativo)','Reserva / Guardado','Bloqueado / Defeito','Desconhecido'].map(function (st) { return '<option value="' + st + '"' + (s.inserido === st ? ' selected' : '') + '>' + st + '</option>'; }).join('') +
              '</select></div>' +
            '</div>' +
            '<div class="fg2" style="margin-top:8px;">' +
              '<div class="frow"><label>Nº Chip (ICCID)</label><input type="text" value="' + escapeHTML(s.numero_chip || '') + '" oninput="atualizarCampoSlotLiveU(' + idx + ',\'numero_chip\',this.value)" placeholder="8955..." style="font-family:monospace;" /></div>' +
              '<div class="frow"><label>Telefone / Linha</label><input type="text" value="' + escapeHTML(s.telefone || '') + '" oninput="atualizarCampoSlotLiveU(' + idx + ',\'telefone\',this.value)" placeholder="(32) 99999-0000" /></div>' +
            '</div>' +
            '<div class="fg2" style="margin-top:8px;align-items:end;">' +
              '<div class="frow"><label>IMEI do Modem</label><input type="text" value="' + escapeHTML(s.imei || '') + '" oninput="atualizarCampoSlotLiveU(' + idx + ',\'imei\',this.value)" placeholder="35..." style="font-family:monospace;" /></div>' +
              '<div class="frow"><label>Foto do Chip / Modem</label><input type="file" accept="image/*" onchange="anexarFotoSlotLiveU(' + idx + ',this)" /></div>' +
            '</div>' +
            (imgs ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">' + imgs + '</div>' : '') +
          '</div>'
        );
      }).join('');
    }

    function abrirModalTagLiveU(eqIdDireto) {
      liveuModalTargetEqId = eqIdDireto || null;
      var base = null;
      if (liveuModalTargetEqId) {
        var eq = catalogoEquipamentos.find(function (e) { return e && e.id === liveuModalTargetEqId; });
        base = eq && eq.dados_tags ? eq.dados_tags.liveu : null;
      } else {
        base = dadosTagsModalEq.liveu || null;
      }
      var norm = normalizarDadosLiveU(base);
      var cEl = document.getElementById('liveu-chips-modens-tv');
      var oEl = document.getElementById('liveu-obs-geral');
      if (cEl) cEl.value = norm.chips_modens_tv;
      if (oEl) oEl.value = norm.obs_geral;
      liveuSlotsDraft = norm.slots.map(function (s) { return Object.assign({}, s, { imagens: (s.imagens || []).slice() }); });
      renderSlotsLiveUModal();
      abrirPopup('popup-eq-tag-liveu');
    }
    window.abrirModalTagLiveU = abrirModalTagLiveU;

    function adicionarSlotLiveU() {
      liveuSlotsDraft.push({ operadora: 'Vivo', numero_chip: '', telefone: '', imei: '', inserido: 'Inserido (Ativo)', imagens: [] });
      renderSlotsLiveUModal();
    }
    window.adicionarSlotLiveU = adicionarSlotLiveU;

    function removerSlotLiveU(idx) {
      liveuSlotsDraft.splice(idx, 1);
      renderSlotsLiveUModal();
    }
    window.removerSlotLiveU = removerSlotLiveU;

    function atualizarCampoSlotLiveU(idx, campo, valor) {
      if (liveuSlotsDraft[idx]) liveuSlotsDraft[idx][campo] = valor;
    }
    window.atualizarCampoSlotLiveU = atualizarCampoSlotLiveU;

    function anexarFotoSlotLiveU(idx, input) {
      var file = input && input.files && input.files[0];
      if (!file || !liveuSlotsDraft[idx]) return;
      var reader = new FileReader();
      reader.onload = function (e) {
        var img = new Image();
        img.onload = function () {
          var maxDim = 720, w = img.width || 600, h = img.height || 600;
          if (w > maxDim || h > maxDim) {
            if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          var cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          var dataUrl = cv.toDataURL('image/jpeg', 0.8);
          var slotObj = liveuSlotsDraft[idx];
          if (!Array.isArray(slotObj.imagens)) slotObj.imagens = [];
          var pos = slotObj.imagens.push(dataUrl) - 1;
          renderSlotsLiveUModal();
          if (typeof cv.toBlob === 'function' && window.DBService && typeof window.DBService.uploadMedia === 'function') {
            cv.toBlob(function (blob) {
              if (!blob) return;
              window.DBService.uploadMedia(blob, 'equipamentos/liveu', file.name || 'chip.jpg').then(function (up) {
                if (up && up.ok && up.url && slotObj.imagens[pos]) {
                  slotObj.imagens[pos] = up.url;
                  renderSlotsLiveUModal();
                }
              }).catch(function () {});
            }, 'image/jpeg', 0.8);
          }
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
      input.value = '';
    }
    window.anexarFotoSlotLiveU = anexarFotoSlotLiveU;

    function removerFotoSlotLiveU(slotIdx, imgIdx) {
      if (liveuSlotsDraft[slotIdx] && Array.isArray(liveuSlotsDraft[slotIdx].imagens)) {
        liveuSlotsDraft[slotIdx].imagens.splice(imgIdx, 1);
        renderSlotsLiveUModal();
      }
    }
    window.removerFotoSlotLiveU = removerFotoSlotLiveU;

    async function salvarDadosModalTagLiveU() {
      var luObj = normalizarDadosLiveU({
        chips_modens_tv: document.getElementById('liveu-chips-modens-tv') ? document.getElementById('liveu-chips-modens-tv').value : '',
        obs_geral: document.getElementById('liveu-obs-geral') ? document.getElementById('liveu-obs-geral').value : '',
        slots: liveuSlotsDraft
      });
      if (liveuModalTargetEqId) {
        var eq = catalogoEquipamentos.find(function (e) { return e && e.id === liveuModalTargetEqId; });
        if (eq) {
          eq.dados_tags = Object.assign({}, eq.dados_tags || {}, { liveu: luObj });
          eq.specs = eq.dados_tags;
          eq._dirtyLocal = true;
          salvarCatalogoEquipamentosLocal();
          var r = await salvarEquipamentoPostgreSQL(eq, true);
          mostrarToast(r.ok ? 'LiveU Atualizado' : 'Salvo Localmente', r.ok ? 'Chips e modens gravados no banco.' : ('Erro no banco: ' + r.error), r.ok ? 'success' : 'warning');
          if (eqFichaAbertaId === eq.id) abrirFichaVidaEquipamento(eq.id, true);
          renderCatalogoEquipamentos();
        }
      } else {
        dadosTagsModalEq.liveu = luObj;
        atualizarSecoesTecnicasFormEq();
      }
      fecharPopup('popup-eq-tag-liveu');
    }
    window.salvarDadosModalTagLiveU = salvarDadosModalTagLiveU;

    function abrirModalTagRede(eqIdDireto) {
      redeModalTargetEqId = eqIdDireto || null;
      var base = null;
      if (redeModalTargetEqId) {
        var eq = catalogoEquipamentos.find(function (e) { return e && e.id === redeModalTargetEqId; });
        base = eq && eq.dados_tags ? eq.dados_tags.rede : null;
      } else {
        base = dadosTagsModalEq.rede || null;
      }
      var rd = normalizarDadosRede(base);
      var setV = function (id, v) { var el = document.getElementById(id); if (el) el.value = v || ''; };
      setV('rede-ip-gerencia', rd.ip_gerencia);
      setV('rede-gateway-vlan', rd.gateway_vlan);
      setV('rede-switch-porta', rd.switch_porta);
      setV('rede-provedor-circuito', rd.provedor_circuito);
      setV('rede-velocidade', rd.velocidade);
      setV('rede-obs', rd.obs_rede);
      abrirPopup('popup-eq-tag-rede');
    }
    window.abrirModalTagRede = abrirModalTagRede;

    async function salvarDadosModalTagRede() {
      var getV = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; };
      var rdObj = normalizarDadosRede({
        ip_gerencia: getV('rede-ip-gerencia'),
        gateway_vlan: getV('rede-gateway-vlan'),
        switch_porta: getV('rede-switch-porta'),
        provedor_circuito: getV('rede-provedor-circuito'),
        velocidade: getV('rede-velocidade'),
        obs_rede: getV('rede-obs')
      });
      if (redeModalTargetEqId) {
        var eq = catalogoEquipamentos.find(function (e) { return e && e.id === redeModalTargetEqId; });
        if (eq) {
          eq.dados_tags = Object.assign({}, eq.dados_tags || {}, { rede: rdObj });
          eq.specs = eq.dados_tags;
          eq._dirtyLocal = true;
          salvarCatalogoEquipamentosLocal();
          var r = await salvarEquipamentoPostgreSQL(eq, true);
          mostrarToast(r.ok ? 'Rede/IP Atualizada' : 'Salvo Localmente', r.ok ? 'Dados de rede gravados no banco.' : ('Erro no banco: ' + r.error), r.ok ? 'success' : 'warning');
          if (eqFichaAbertaId === eq.id) abrirFichaVidaEquipamento(eq.id, true);
          renderCatalogoEquipamentos();
        }
      } else {
        dadosTagsModalEq.rede = rdObj;
        atualizarSecoesTecnicasFormEq();
      }
      fecharPopup('popup-eq-tag-rede');
    }
    window.salvarDadosModalTagRede = salvarDadosModalTagRede;

    /* ─── 8. Ficha de Vida 2.0 (5 Abas: Resumo, Técnica, Manutenção/RMA, Empréstimo, Histórico/MTBF) ─── */
    function alternarAbaFichaEquipamento(aba) {
      eqFichaAbaAtiva = aba || 'resumo';
      document.querySelectorAll('#popup-ficha-vida-equipamento .eq-ficha-tab').forEach(function (b) {
        b.classList.toggle('on', b.getAttribute('data-ficha-tab') === eqFichaAbaAtiva);
      });
      ['resumo', 'tecnica', 'manutencao', 'custodia', 'historico'].forEach(function (k) {
        var p = document.getElementById('ficha-panel-' + k);
        if (p) p.classList.toggle('on', k === eqFichaAbaAtiva);
      });
      if (UI) UI.refreshIcons(document.getElementById('popup-ficha-vida-equipamento'));
      if (eqFichaAbaAtiva === 'historico' && typeof window.atualizarTodosGlidersPills === 'function') {
        requestAnimationFrame(function () { window.atualizarTodosGlidersPills(false); });
        setTimeout(function () { window.atualizarTodosGlidersPills(false); }, 60);
      }
    }
    window.alternarAbaFichaEquipamento = alternarAbaFichaEquipamento;

    function abrirFichaVidaEquipamento(idOuNome, manterAba) {
      var eq = (catalogoEquipamentos || []).find(function (e) { return e && (e.id === idOuNome || e.nome === idOuNome); });
      if (!eq) return;
      eqFichaAbertaId = eq.id;
      if (!manterAba) eqFichaAbaAtiva = 'resumo';

      var st = calcularStatusEquipamentoDinamico(eq);
      var stInfo = obterInfoStatusBadge(st);
      var saude = calcularSaudeMTBF(eq);

      var fotoWrap = document.getElementById('ficha-eq-foto-wrap');
      var safePhoto = safeEqMedia(eq.foto_url);
      if (fotoWrap) {
        fotoWrap.innerHTML = safePhoto
          ? '<img src="' + safePhoto + '" alt="' + escapeHTML(eq.nome) + '" style="width:100%;height:100%;object-fit:cover;cursor:pointer;" onclick="TVApp.EventBus.emit(\'ui:quicklook\',{src:\'' + escapeJSString(safePhoto) + '\',name:\'' + escapeJSString(eq.nome) + '\'})" />'
          : '<i data-lucide="cpu" style="width:20px;height:20px;color:#fff;stroke-width:2;"></i>';
      }

      var setTxt = function (id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; };
      setTxt('ficha-eq-nome', eq.nome);
      setTxt('ficha-eq-sub', eq.categoria + ' · Praça: ' + eq.praca + (eq.atualizado_por ? (' · Últ. edição: ' + eq.atualizado_por) : ''));
      var badgeEl = document.getElementById('ficha-eq-status-badge');
      if (badgeEl) { badgeEl.className = 'tag ' + stInfo.cls; badgeEl.textContent = stInfo.label; }

      var critEl = document.getElementById('ficha-eq-crit-badge');
      if (critEl) {
        if (eq.criticidade === 'critico') { critEl.style.display = 'inline-flex'; critEl.className = 'eq-crit-badge eq-crit-critico'; critEl.textContent = 'CRÍTICO · NO AR'; }
        else if (eq.criticidade === 'alto') { critEl.style.display = 'inline-flex'; critEl.className = 'eq-crit-badge eq-crit-alto'; critEl.textContent = 'ALTA CRITICIDADE'; }
        else { critEl.style.display = 'none'; }
      }

      setTxt('ficha-eq-patrimonio', eq.codigo_patrimonio || 'Não cadastrado');
      setTxt('ficha-eq-serie', eq.numero_serie || 'Não cadastrado');
      setTxt('ficha-eq-modelo', eq.fabricante_modelo || 'Não informado');
      setTxt('ficha-eq-local', eq.setor_local || 'Central Técnica');
      setTxt('ficha-eq-rack', eq.rack_posicao || '—');
      setTxt('ficha-eq-custodia-resumo', (eq.custodia_atual && eq.custodia_atual.responsavel) ? ('Em externa com ' + eq.custodia_atual.responsavel) : 'Na Base / Emissora');
      setTxt('ficha-eq-obs', eq.obs_tecnicas || 'Sem observações técnicas registradas.');

      var tagsEl = document.getElementById('ficha-eq-tags');
      if (tagsEl) {
        tagsEl.innerHTML = (eq.tags || []).map(function (t) {
          return '<span class="tag tag-b" style="font-size:10.5px;">' + escapeHTML(t) + '</span>';
        }).join('');
      }

      /* Alertas no topo da Visão Geral */
      var alertasHTML = '';
      if (eq.rma_ativo && eq.rma_ativo.fornecedor) {
        alertasHTML += '<div class="eq-banner-inline eq-banner-rma"><i data-lucide="package-open" style="width:14px;height:14px;"></i> Em Assistência Externa: <strong>' + escapeHTML(eq.rma_ativo.fornecedor) + '</strong>' + (eq.rma_ativo.numero_os ? (' · OS: ' + escapeHTML(eq.rma_ativo.numero_os)) : '') + (eq.rma_ativo.previsao_retorno ? (' · Prev.: ' + formatarDataISOParaBR(eq.rma_ativo.previsao_retorno)) : '') + '</div>';
      }
      if (eq.custodia_atual && eq.custodia_atual.responsavel) {
        alertasHTML += '<div class="eq-banner-inline eq-banner-custodia"><i data-lucide="briefcase" style="width:14px;height:14px;"></i> Retirado por <strong>' + escapeHTML(eq.custodia_atual.responsavel) + '</strong> · Pauta: ' + escapeHTML(eq.custodia_atual.pauta || 'Externa') + '</div>';
      }
      var dPrev = diasAteDataISO(eq.proxima_preventiva);
      if (dPrev !== null && dPrev <= 15) {
        alertasHTML += '<div class="eq-banner-inline eq-banner-prev"><i data-lucide="calendar-clock" style="width:14px;height:14px;"></i> Preventiva ' + (dPrev < 0 ? ('atrasada há ' + Math.abs(dPrev) + ' dia(s)') : (dPrev === 0 ? 'agendada para hoje' : ('vence em ' + dPrev + ' dia(s)'))) + ' (' + formatarDataISOParaBR(eq.proxima_preventiva) + ')</div>';
      }
      var alertasWrap = document.getElementById('ficha-eq-alertas-topo');
      if (alertasWrap) {
        alertasWrap.style.display = alertasHTML ? 'flex' : 'none';
        alertasWrap.innerHTML = alertasHTML;
      }

      /* Bloco Aquisição & Garantia */
      var aq = normalizarAquisicao(eq.aquisicao);
      var dGar = diasAteDataISO(aq.garantia_ate);
      var garBadge = '';
      if (dGar !== null) {
        if (dGar < 0) garBadge = '<span class="tag tag-r" style="font-size:10px;margin-left:6px;">Expirada</span>';
        else if (dGar <= 30) garBadge = '<span class="tag tag-y" style="font-size:10px;margin-left:6px;">Vence em ' + dGar + 'd</span>';
        else garBadge = '<span class="tag tag-g" style="font-size:10px;margin-left:6px;">Em garantia</span>';
      }
      var aqSec = document.getElementById('ficha-eq-aquisicao-section');
      if (aqSec) {
        aqSec.innerHTML =
          '<div class="eq-section-box-title"><span>Aquisição, Nota Fiscal &amp; Garantia</span>' + garBadge + '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(140px, 1fr));gap:10px;font-size:12px;">' +
            '<div><span style="color:var(--muted);display:block;font-size:10.5px;">Data Aquisição</span><strong>' + formatarDataISOParaBR(aq.data) + '</strong></div>' +
            '<div><span style="color:var(--muted);display:block;font-size:10.5px;">Garantia Até</span><strong>' + formatarDataISOParaBR(aq.garantia_ate) + '</strong></div>' +
            '<div><span style="color:var(--muted);display:block;font-size:10.5px;">Nota Fiscal</span><strong style="font-family:monospace;">' + escapeHTML(aq.nf || '—') + '</strong></div>' +
            '<div><span style="color:var(--muted);display:block;font-size:10.5px;">Valor</span><strong>' + (aq.valor ? ('R$ ' + escapeHTML(aq.valor)) : '—') + '</strong></div>' +
            '<div><span style="color:var(--muted);display:block;font-size:10.5px;">Fornecedor</span><strong>' + escapeHTML(aq.fornecedor || '—') + '</strong></div>' +
          '</div>';
      }

      setTxt('ficha-kpi-ocs', String(saude.ocs.length));
      setTxt('ficha-kpi-resolvidas', String(saude.resolvidas));
      setTxt('ficha-kpi-tx', String(saude.totalTx));
      setTxt('ficha-kpi-saude', saude.dispPct + '%');

      renderAbaFichaTecnica(eq);
      renderAbaManutencaoRMA(eq);
      renderAbaCustodia(eq);
      renderAbaHistoricoMTBF(eq, saude);

      /* Botões do Rodapé */
      var btnEd  = document.getElementById('btn-ficha-editar');
      var btnSt  = document.getElementById('btn-ficha-toggle-status');
      var btnDel = document.getElementById('btn-ficha-excluir');
      var btnOc  = document.getElementById('btn-ficha-nova-oc');
      if (btnEd)  btnEd.onclick  = function () { abrirModalCadastroEquipamento(eq.id); };
      if (btnSt)  btnSt.onclick  = function () { alternarStatusManutencaoEquipamento(eq.id); };
      if (btnDel) btnDel.onclick = function () { excluirEquipamentoParaLixeira(eq.id); };
      if (btnOc)  btnOc.onclick  = function () { abrirOcorrenciaDiretaEquipamento(eq.id); };

      alternarAbaFichaEquipamento(eqFichaAbaAtiva);
      abrirPopup('popup-ficha-vida-equipamento');
      if (UI) UI.refreshIcons(document.getElementById('popup-ficha-vida-equipamento'));
    }
    window.abrirFichaVidaEquipamento = abrirFichaVidaEquipamento;

    function renderAbaFichaTecnica(eq) {
      var safeId = escapeJSString(eq.id);
      var temAlgo = false;

      /* LiveU */
      var luSec = document.getElementById('ficha-eq-liveu-section');
      var lu = (eq.dados_tags && eq.dados_tags.liveu) ? normalizarDadosLiveU(eq.dados_tags.liveu) : null;
      if (luSec) {
        if (lu && (lu.chips_modens_tv || lu.obs_geral || lu.slots.length > 0)) {
          temAlgo = true;
          luSec.style.display = 'block';
          var rowsLu = lu.slots.map(function (s, idx) {
            return '<tr><td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-weight:700;">#' + (idx + 1) + '</td><td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;">' + escapeHTML(s.operadora) + '</td><td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-family:monospace;">' + escapeHTML(s.numero_chip || '—') + '</td><td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-family:monospace;">' + escapeHTML(s.telefone || '—') + '</td><td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-family:monospace;">' + escapeHTML(s.imei || '—') + '</td><td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;">' + escapeHTML(s.inserido) + '</td></tr>';
          }).join('');
          luSec.innerHTML =
            '<div style="padding:10px 14px;background:#EFF6FF;border-bottom:1px solid #BFDBFE;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">' +
              '<strong style="font-size:12px;color:#1E40AF;">📡 Ficha Técnica LiveU — Chips &amp; Modens</strong>' +
              '<div style="display:flex;gap:6px;">' +
                '<button type="button" class="btn btn-ghost btn-xs" onclick="copiarDadosLiveUFicha()" style="background:#fff;border:1px solid #93C5FD;color:#1D4ED8;">Copiar Chips</button>' +
                '<button type="button" class="btn btn-ghost btn-xs" onclick="abrirModalTagLiveU(\'' + safeId + '\')" style="background:#0071E3;color:#fff;border:none;">Editar Slots</button>' +
              '</div>' +
            '</div>' +
            '<div style="padding:12px 14px;font-size:12px;">' +
              (lu.chips_modens_tv ? '<div style="margin-bottom:6px;"><strong>Kit / Modens:</strong> ' + escapeHTML(lu.chips_modens_tv) + '</div>' : '') +
              (lu.obs_geral ? '<div style="margin-bottom:8px;color:var(--muted);"><strong>Obs/Firmware:</strong> ' + escapeHTML(lu.obs_geral) + '</div>' : '') +
              (rowsLu ? '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:11.5px;"><thead><tr style="background:#F8FAFC;"><th style="text-align:left;padding:6px 10px;">Slot</th><th style="text-align:left;padding:6px 10px;">Operadora</th><th style="text-align:left;padding:6px 10px;">ICCID</th><th style="text-align:left;padding:6px 10px;">Telefone</th><th style="text-align:left;padding:6px 10px;">IMEI</th><th style="text-align:left;padding:6px 10px;">Status</th></tr></thead><tbody>' + rowsLu + '</tbody></table></div>' : '') +
            '</div>';
        } else {
          luSec.style.display = 'none';
        }
      }

      /* Rede / Fibra / TI */
      var rdSec = document.getElementById('ficha-eq-rede-section');
      var rd = (eq.dados_tags && eq.dados_tags.rede) ? normalizarDadosRede(eq.dados_tags.rede) : null;
      if (rdSec) {
        if (rd && (rd.ip_gerencia || rd.gateway_vlan || rd.switch_porta || rd.provedor_circuito || rd.velocidade || rd.obs_rede)) {
          temAlgo = true;
          rdSec.style.display = 'block';
          var linkGerencia = /^https?:\/\//i.test(rd.ip_gerencia) ? Security.sanitizeExternalUrl(rd.ip_gerencia) : (/^\d+\.\d+\.\d+\.\d+/.test(rd.ip_gerencia) ? ('http://' + rd.ip_gerencia.split('/')[0]) : '');
          rdSec.innerHTML =
            '<div style="padding:10px 14px;background:#ECFDF5;border-bottom:1px solid #A7F3D0;display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
              '<strong style="font-size:12px;color:#065F46;">🌐 Ficha Técnica — Rede, Fibra &amp; TI</strong>' +
              '<div style="display:flex;gap:6px;">' +
                (linkGerencia ? '<a href="' + escapeHTML(linkGerencia) + '" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs" style="background:#fff;border:1px solid #6EE7B7;color:#047857;text-decoration:none;">Abrir Gerência</a>' : '') +
                '<button type="button" class="btn btn-ghost btn-xs" onclick="abrirModalTagRede(\'' + safeId + '\')" style="background:#059669;color:#fff;border:none;">Editar Rede</button>' +
              '</div>' +
            '</div>' +
            '<div style="padding:12px 14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;font-size:12px;">' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">IP de Gerência</span><strong style="font-family:monospace;">' + escapeHTML(rd.ip_gerencia || '—') + '</strong></div>' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Gateway / VLAN</span><strong>' + escapeHTML(rd.gateway_vlan || '—') + '</strong></div>' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Switch / Porta / DIO</span><strong>' + escapeHTML(rd.switch_porta || '—') + '</strong></div>' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Provedor / Circuito</span><strong>' + escapeHTML(rd.provedor_circuito || '—') + '</strong></div>' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Velocidade</span><strong>' + escapeHTML(rd.velocidade || '—') + '</strong></div>' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Observações</span><strong>' + escapeHTML(rd.obs_rede || '—') + '</strong></div>' +
            '</div>';
        } else {
          rdSec.style.display = 'none';
        }
      }

      /* RF / Transmissor */
      var rfSec = document.getElementById('ficha-eq-rf-section');
      var rf = (eq.dados_tags && eq.dados_tags.rf) ? normalizarDadosRF(eq.dados_tags.rf) : null;
      if (rfSec) {
        if (rf && (rf.frequencia || rf.potencia || rf.site_torre || rf.anatel_antena)) {
          temAlgo = true;
          rfSec.style.display = 'block';
          rfSec.innerHTML =
            '<div style="padding:10px 14px;background:#FFFBEB;border-bottom:1px solid #FDE68A;"><strong style="font-size:12px;color:#92400E;">📻 Ficha Técnica — RF / Transmissor</strong></div>' +
            '<div style="padding:12px 14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;font-size:12px;">' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Frequência / Canal</span><strong>' + escapeHTML(rf.frequencia || '—') + '</strong></div>' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Potência Nominal</span><strong>' + escapeHTML(rf.potencia || '—') + '</strong></div>' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Site / Torre</span><strong>' + escapeHTML(rf.site_torre || '—') + '</strong></div>' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Anatel / Antena</span><strong>' + escapeHTML(rf.anatel_antena || '—') + '</strong></div>' +
            '</div>';
        } else {
          rfSec.style.display = 'none';
        }
      }

      /* Estúdio / Câmera / Áudio */
      var estSec = document.getElementById('ficha-eq-estudio-section');
      var est = (eq.dados_tags && eq.dados_tags.estudio) ? normalizarDadosEstudio(eq.dados_tags.estudio) : null;
      if (estSec) {
        if (est && (est.sinal || est.resolucao_matriz || est.acessorios)) {
          temAlgo = true;
          estSec.style.display = 'block';
          estSec.innerHTML =
            '<div style="padding:10px 14px;background:#F5F3FF;border-bottom:1px solid #DDD6FE;"><strong style="font-size:12px;color:#5B21B6;">🎥 Ficha Técnica — Estúdio / Câmera / Áudio</strong></div>' +
            '<div style="padding:12px 14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;font-size:12px;">' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Padrão de Sinal</span><strong>' + escapeHTML(est.sinal || '—') + '</strong></div>' +
              '<div><span style="color:var(--muted);font-size:10.5px;display:block;">Resolução / Matriz</span><strong>' + escapeHTML(est.resolucao_matriz || '—') + '</strong></div>' +
              '<div style="grid-column:1 / -1;"><span style="color:var(--muted);font-size:10.5px;display:block;">Acessórios Vinculados</span><strong>' + escapeHTML(est.acessorios || '—') + '</strong></div>' +
            '</div>';
        } else {
          estSec.style.display = 'none';
        }
      }

      var vaziaEl = document.getElementById('ficha-eq-tecnica-vazia');
      if (vaziaEl) vaziaEl.style.display = temAlgo ? 'none' : 'block';
    }

    function renderAbaManutencaoRMA(eq) {
      var safeId = escapeJSString(eq.id);
      var rmaBox = document.getElementById('ficha-eq-rma-box');
      if (rmaBox) {
        if (eq.rma_ativo && eq.rma_ativo.fornecedor) {
          var r = eq.rma_ativo;
          rmaBox.innerHTML =
            '<div class="eq-section-box" style="background:#FEF2F2;border-color:#FECACA;">' +
              '<div class="eq-section-box-title" style="color:#991B1B;"><span>📦 Em Assistência Externa / RMA Ativo</span>' +
                '<button type="button" class="btn btn-sm" onclick="concluirRetornoRMAEquipamento(\'' + safeId + '\')" style="background:#16A34A;color:#fff;border:none;font-weight:700;">✓ Registrar Retorno da Assistência</button>' +
              '</div>' +
              '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;font-size:12px;color:#7F1D1D;">' +
                '<div><span style="font-size:10px;display:block;opacity:.8;">Assistência</span><strong>' + escapeHTML(r.fornecedor) + '</strong></div>' +
                '<div><span style="font-size:10px;display:block;opacity:.8;">OS / RMA</span><strong style="font-family:monospace;">' + escapeHTML(r.numero_os || '—') + '</strong></div>' +
                '<div><span style="font-size:10px;display:block;opacity:.8;">Enviado em</span><strong>' + formatarDataISOParaBR(r.data_envio) + '</strong></div>' +
                '<div><span style="font-size:10px;display:block;opacity:.8;">Previsão Retorno</span><strong>' + formatarDataISOParaBR(r.previsao_retorno) + '</strong></div>' +
                '<div><span style="font-size:10px;display:block;opacity:.8;">Custo / NF</span><strong>' + escapeHTML([r.custo, r.nf_remessa].filter(Boolean).join(' · ') || '—') + '</strong></div>' +
              '</div>' +
              (r.motivo ? '<div style="margin-top:8px;font-size:12px;color:#7F1D1D;"><strong>Motivo:</strong> ' + escapeHTML(r.motivo) + '</div>' : '') +
            '</div>';
        } else {
          rmaBox.innerHTML =
            '<div class="eq-section-box" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">' +
              '<div><strong style="font-size:12.5px;color:var(--txt);">Assistência Externa / RMA</strong><div style="font-size:11.5px;color:var(--muted);">Nenhum envio externo aberto para este equipamento.</div></div>' +
              '<button type="button" class="btn btn-sm" onclick="abrirModalRMAEquipamento(\'' + safeId + '\')" style="background:#DC2626;color:#fff;border:none;font-weight:700;display:inline-flex;align-items:center;gap:5px;"><i data-lucide="package-open" style="width:13px;height:13px;"></i> Enviar para Assistência (RMA)</button>' +
            '</div>';
        }
      }

      var prevBox = document.getElementById('ficha-eq-preventiva-box');
      if (prevBox) {
        var dPrev = diasAteDataISO(eq.proxima_preventiva);
        var prevTxt = eq.proxima_preventiva
          ? ('Próxima em <strong>' + formatarDataISOParaBR(eq.proxima_preventiva) + '</strong>' + (eq.preventiva_dias ? (' (a cada ' + eq.preventiva_dias + ' dias)') : '') + (dPrev !== null && dPrev < 0 ? ' — <span style="color:#DC2626;font-weight:700;">ATRASADA</span>' : ''))
          : 'Sem manutenção preventiva periódica configurada (configure em Modificar → Aquisição & Preventiva).';
        prevBox.innerHTML =
          '<div class="eq-section-box" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">' +
            '<div><strong style="font-size:12.5px;color:var(--txt);">Manutenção Preventiva</strong><div style="font-size:11.5px;color:var(--muted);margin-top:2px;">' + prevTxt + '</div></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" onclick="registrarPreventivaConcluidaEquipamento(\'' + safeId + '\')" style="border:1px solid var(--border);background:#fff;font-weight:700;color:#15803D;">✓ Registrar Preventiva Hoje</button>' +
          '</div>';
      }

      var listaEl = document.getElementById('ficha-eq-manutencao-lista');
      if (listaEl) {
        var evs = (eq.eventos || []).filter(function (ev) { return ev && (ev.tipo === 'rma_envio' || ev.tipo === 'rma_retorno' || ev.tipo === 'preventiva' || ev.tipo === 'manutencao'); });
        if (evs.length === 0) {
          listaEl.innerHTML = '<div style="font-size:12px;color:var(--muted);text-align:center;padding:16px;">Nenhuma manutenção ou RMA registrado ainda.</div>';
        } else {
          listaEl.innerHTML = evs.map(function (ev) {
            return '<div class="eq-event-item"><div style="display:flex;justify-content:space-between;gap:8px;"><strong style="font-size:12px;">' + escapeHTML(ev.titulo) + '</strong><span style="font-size:10.5px;color:var(--muted);">' + escapeHTML(ev.criado_em || '') + ' · ' + escapeHTML(ev.operador || '') + '</span></div>' +
              (ev.detalhes && ev.detalhes.resumo ? '<div style="font-size:11.5px;color:var(--txt2);">' + escapeHTML(ev.detalhes.resumo) + '</div>' : '') + '</div>';
          }).join('');
        }
      }
    }

    function renderAbaCustodia(eq) {
      var safeId = escapeJSString(eq.id);
      var box = document.getElementById('ficha-eq-custodia-box');
      if (box) {
        if (eq.custodia_atual && eq.custodia_atual.responsavel) {
          var c = eq.custodia_atual;
          box.innerHTML =
            '<div class="eq-section-box" style="background:#EEF2FF;border-color:#C7D2FE;">' +
              '<div class="eq-section-box-title" style="color:#3730A3;"><span>🎒 Equipamento em Externa / Emprestado</span>' +
                '<button type="button" class="btn btn-sm" onclick="registrarDevolucaoEquipamento(\'' + safeId + '\')" style="background:#16A34A;color:#fff;border:none;font-weight:700;">✓ Registrar Devolução (Check-in)</button>' +
              '</div>' +
              '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;font-size:12px;color:#312E81;">' +
                '<div><span style="font-size:10px;display:block;opacity:.8;">Responsável</span><strong>' + escapeHTML(c.responsavel) + '</strong></div>' +
                '<div><span style="font-size:10px;display:block;opacity:.8;">Pauta / Destino</span><strong>' + escapeHTML(c.pauta || '—') + '</strong></div>' +
                '<div><span style="font-size:10px;display:block;opacity:.8;">Retirado em</span><strong>' + escapeHTML(c.saida_em || '—') + '</strong></div>' +
                '<div><span style="font-size:10px;display:block;opacity:.8;">Previsão Volta</span><strong>' + escapeHTML(c.previsao_volta || '—') + '</strong></div>' +
              '</div>' +
              (c.acessorios ? '<div style="margin-top:8px;font-size:12px;color:#312E81;"><strong>Acessórios levados:</strong> ' + escapeHTML(c.acessorios) + '</div>' : '') +
            '</div>';
        } else {
          box.innerHTML =
            '<div class="eq-section-box" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">' +
              '<div><strong style="font-size:12.5px;color:var(--txt);">Disponível na Base / Emissora</strong><div style="font-size:11.5px;color:var(--muted);">Registre quando o equipamento sair com repórter, RC ou equipe externa.</div></div>' +
              '<button type="button" class="btn btn-sm" onclick="abrirModalCheckoutEquipamento(\'' + safeId + '\')" style="background:#4F46E5;color:#fff;border:none;font-weight:700;display:inline-flex;align-items:center;gap:5px;"><i data-lucide="briefcase" style="width:13px;height:13px;"></i> Registrar Saída (Check-out)</button>' +
            '</div>';
        }
      }
      var lista = document.getElementById('ficha-eq-custodia-lista');
      if (lista) {
        var evs = (eq.eventos || []).filter(function (ev) { return ev && (ev.tipo === 'checkout' || ev.tipo === 'checkin'); });
        if (evs.length === 0) {
          lista.innerHTML = '<div style="font-size:12px;color:var(--muted);text-align:center;padding:16px;">Nenhuma saída ou devolução registrada ainda.</div>';
        } else {
          lista.innerHTML = evs.map(function (ev) {
            return '<div class="eq-event-item"><div style="display:flex;justify-content:space-between;gap:8px;"><strong style="font-size:12px;">' + escapeHTML(ev.titulo) + '</strong><span style="font-size:10.5px;color:var(--muted);">' + escapeHTML(ev.criado_em || '') + ' · ' + escapeHTML(ev.operador || '') + '</span></div>' +
              (ev.detalhes && ev.detalhes.resumo ? '<div style="font-size:11.5px;color:var(--txt2);">' + escapeHTML(ev.detalhes.resumo) + '</div>' : '') + '</div>';
          }).join('');
        }
      }
    }

    function renderAbaHistoricoMTBF(eq, saude) {
      var mtbfEl = document.getElementById('ficha-eq-mtbf-box');
      if (mtbfEl) {
        mtbfEl.innerHTML =
          '<div class="eq-section-box-title"><span>Saúde &amp; Confiabilidade (Últimos 90 dias)</span></div>' +
          '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;font-size:12px;text-align:center;">' +
            '<div><div style="font-size:18px;font-weight:800;color:' + (saude.dispPct >= 90 ? '#15803D' : '#D97706') + ';">' + saude.dispPct + '%</div><div style="font-size:10.5px;color:var(--muted);">Índice de Disponibilidade</div></div>' +
            '<div><div style="font-size:18px;font-weight:800;color:' + (saude.falhas90d === 0 ? '#15803D' : '#DC2626') + ';">' + saude.falhas90d + '</div><div style="font-size:10.5px;color:var(--muted);">Falhas nos últimos 90d</div></div>' +
            '<div><div style="font-size:18px;font-weight:800;color:#0071E3;">' + (saude.falhas90d === 0 ? '>90d' : (saude.mtbfDias + ' dias')) + '</div><div style="font-size:10.5px;color:var(--muted);">MTBF Estimado</div></div>' +
          '</div>';
      }

      var audSec = document.getElementById('ficha-eq-audit-section');
      if (audSec) {
        if (Array.isArray(eq.historico_edicoes) && eq.historico_edicoes.length > 0) {
          audSec.style.display = 'block';
          audSec.innerHTML =
            '<div style="padding:8px 12px;background:#F8FAFC;border-bottom:1px solid var(--border);font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;">Auditoria de Modificações (' + eq.historico_edicoes.length + ')</div>' +
            '<div style="padding:10px 12px;display:flex;flex-direction:column;gap:6px;max-height:140px;overflow-y:auto;font-size:11.5px;">' +
            eq.historico_edicoes.slice(0, 8).map(function (ed) {
              var itens = (ed.mudancas || []).map(function (m) { return '<strong>' + escapeHTML(m.campo) + ':</strong> ' + escapeHTML(m.antes) + ' → ' + escapeHTML(m.depois); }).join(' · ');
              return '<div style="padding-bottom:5px;border-bottom:1px dashed var(--border-lt);"><strong>' + escapeHTML(ed.autor || 'Operador') + '</strong> <span style="color:var(--muted);">(' + escapeHTML(ed.dataHora || '') + ')</span><div style="color:var(--txt2);margin-top:2px;">' + itens + '</div></div>';
            }).join('') + '</div>';
        } else {
          audSec.style.display = 'none';
        }
      }

      var cTodos = document.getElementById('ficha-eq-cnt-todos');
      var cOc    = document.getElementById('ficha-eq-cnt-oc');
      var cRel   = document.getElementById('ficha-eq-cnt-rel');
      if (cTodos) cTodos.textContent = String(saude.ocs.length + saude.rels.length);
      if (cOc)    cOc.textContent    = String(saude.ocs.length);
      if (cRel)   cRel.textContent   = String(saude.rels.length);

      filtrarTimelineFichaEquipamento(filtroTimelineFichaAtual || 'todos');
    }

    function filtrarTimelineFichaEquipamento(filtro) {
      filtroTimelineFichaAtual = filtro || 'todos';
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === eqFichaAbertaId; });
      if (!eq) return;
      var ocs = obterOcorrenciasDoEquipamento(eq);
      var rels = obterRelatoriosDoEquipamento(eq);
      atualizarBotoesFiltroTimelineModal(
        {
          btnTodos: 'btn-ficha-eq-todos',
          btnOc:    'btn-ficha-eq-oc',
          btnRel:   'btn-ficha-eq-rel',
          cntTodos: 'ficha-eq-cnt-todos',
          cntOc:    'ficha-eq-cnt-oc',
          cntRel:   'ficha-eq-cnt-rel'
        },
        filtroTimelineFichaAtual,
        ocs.length + rels.length,
        ocs.length,
        rels.length
      );
      var tlEl = document.getElementById('ficha-eq-timeline');
      if (tlEl) {
        tlEl.innerHTML = renderCardsTimelineMistaHTML(ocs, rels, filtroTimelineFichaAtual, 'popup-ficha-vida-equipamento', 'Nenhum registro de ocorrência ou CTRS vinculado a este equipamento ainda.');
        if (UI) UI.refreshIcons(tlEl);
      }
    }
    window.filtrarTimelineFichaEquipamento = filtrarTimelineFichaEquipamento;

    /* ─── 9. Fluxos Operacionais: RMA, Preventiva, Check-out/Check-in, Manutenção & Exclusão ─── */
    var _rmaTargetEqId = null;
    function abrirModalRMAEquipamento(idEq) {
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === (idEq || eqFichaAbertaId); });
      if (!eq) return;
      _rmaTargetEqId = eq.id;
      var setV = function (id, v) { var el = document.getElementById(id); if (el) el.value = v || ''; };
      setV('eq-rma-fornecedor', (eq.aquisicao && eq.aquisicao.fornecedor) ? eq.aquisicao.fornecedor : '');
      setV('eq-rma-os', '');
      setV('eq-rma-envio', adicionarDiasISO(0));
      setV('eq-rma-previsao', adicionarDiasISO(15));
      setV('eq-rma-custo', '');
      setV('eq-rma-nf-remessa', '');
      setV('eq-rma-motivo', '');
      var sub = document.getElementById('eq-rma-sub');
      if (sub) sub.textContent = eq.nome + ' (' + (eq.codigo_patrimonio || eq.numero_serie || eq.praca) + ')';
      abrirPopup('popup-eq-rma');
    }
    window.abrirModalRMAEquipamento = abrirModalRMAEquipamento;

    async function salvarEnvioRMAEquipamento() {
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === _rmaTargetEqId; });
      if (!eq) return;
      var getV = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; };
      var forn = getV('eq-rma-fornecedor');
      var mot  = getV('eq-rma-motivo');
      if (!forn || !mot) {
        mostrarToast('Campos Obrigatórios', 'Informe a Assistência/Fornecedor e o Defeito Relatado.', 'warning');
        return;
      }
      var rmaObj = {
        fornecedor: forn,
        numero_os: getV('eq-rma-os'),
        data_envio: getV('eq-rma-envio') || adicionarDiasISO(0),
        previsao_retorno: getV('eq-rma-previsao'),
        custo: getV('eq-rma-custo'),
        nf_remessa: getV('eq-rma-nf-remessa'),
        motivo: mot,
        enviado_por: getUsuarioAtual()
      };
      eq.rma_ativo = rmaObj;
      eq.status_operacional = 'rma';
      eq._dirtyLocal = true;
      await registrarEventoEquipamento(eq, 'rma_envio', 'Enviado para Assistência Externa (' + forn + ')', {
        rma: rmaObj,
        resumo: 'OS: ' + (rmaObj.numero_os || 'N/A') + ' · Previsão: ' + formatarDataISOParaBR(rmaObj.previsao_retorno) + ' · Defeito: ' + mot
      });
      salvarCatalogoEquipamentosLocal();
      var res = await salvarEquipamentoPostgreSQL(eq, true);
      fecharPopup('popup-eq-rma');
      renderCatalogoEquipamentos();
      if (eqFichaAbertaId === eq.id) abrirFichaVidaEquipamento(eq.id, true);
      mostrarToast(res.ok ? 'RMA Registrado' : 'Salvo Localmente', eq.nome + ' marcado como Em Assistência Externa.', res.ok ? 'success' : 'warning');
    }
    window.salvarEnvioRMAEquipamento = salvarEnvioRMAEquipamento;

    async function concluirRetornoRMAEquipamento(idEq) {
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === idEq; });
      if (!eq || !eq.rma_ativo) return;
      var laudo = prompt('Descreva o serviço executado / laudo no retorno da assistência:', 'Reparo concluído e equipamento testado na bancada.');
      if (laudo === null) return;
      var oldRma = Object.assign({}, eq.rma_ativo);
      eq.rma_ativo = null;
      eq.status_operacional = 'operacional';
      eq._dirtyLocal = true;
      await registrarEventoEquipamento(eq, 'rma_retorno', 'Retornou da Assistência (' + oldRma.fornecedor + ')', {
        rma: oldRma,
        laudo: laudo,
        resumo: 'OS: ' + (oldRma.numero_os || 'N/A') + ' · Laudo: ' + (laudo || 'Sem observações')
      });
      salvarCatalogoEquipamentosLocal();
      var res = await salvarEquipamentoPostgreSQL(eq, true);
      renderCatalogoEquipamentos();
      if (eqFichaAbertaId === eq.id) abrirFichaVidaEquipamento(eq.id, true);
      mostrarToast('Retorno Registrado', eq.nome + ' voltou para status Operacional.', res.ok ? 'success' : 'warning');
    }
    window.concluirRetornoRMAEquipamento = concluirRetornoRMAEquipamento;

    async function registrarPreventivaConcluidaEquipamento(idEq) {
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === idEq; });
      if (!eq) return;
      var obs = prompt('Observações da manutenção preventiva realizada hoje:', 'Limpeza, inspeção física e teste de operação OK.');
      if (obs === null) return;
      var dias = Number(eq.preventiva_dias || 90);
      eq.preventiva_dias = dias;
      eq.proxima_preventiva = adicionarDiasISO(dias);
      eq._dirtyLocal = true;
      await registrarEventoEquipamento(eq, 'preventiva', 'Manutenção Preventiva Concluída', {
        resumo: (obs || 'Preventiva executada') + ' · Próxima agendada para ' + formatarDataISOParaBR(eq.proxima_preventiva)
      });
      salvarCatalogoEquipamentosLocal();
      var res = await salvarEquipamentoPostgreSQL(eq, true);
      renderCatalogoEquipamentos();
      if (eqFichaAbertaId === eq.id) abrirFichaVidaEquipamento(eq.id, true);
      mostrarToast('Preventiva Registrada', 'Próxima preventiva de ' + eq.nome + ' agendada para ' + formatarDataISOParaBR(eq.proxima_preventiva) + '.', res.ok ? 'success' : 'warning');
    }
    window.registrarPreventivaConcluidaEquipamento = registrarPreventivaConcluidaEquipamento;

    var _checkoutTargetEqId = null;
    function abrirModalCheckoutEquipamento(idEq) {
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === (idEq || eqFichaAbertaId); });
      if (!eq) return;
      if (eq.custodia_atual && eq.custodia_atual.responsavel) {
        registrarDevolucaoEquipamento(eq.id);
        return;
      }
      _checkoutTargetEqId = eq.id;
      var setV = function (id, v) { var el = document.getElementById(id); if (el) el.value = v || ''; };
      setV('eq-co-responsavel', '');
      setV('eq-co-pauta', '');
      setV('eq-co-previsao', '');
      var acesPadrao = (eq.dados_tags && eq.dados_tags.estudio && eq.dados_tags.estudio.acessorios) ? eq.dados_tags.estudio.acessorios : '';
      setV('eq-co-acessorios', acesPadrao);
      var sub = document.getElementById('eq-co-sub');
      if (sub) sub.textContent = eq.nome + ' (' + (eq.codigo_patrimonio || eq.praca) + ')';
      abrirPopup('popup-eq-checkout');
    }
    window.abrirModalCheckoutEquipamento = abrirModalCheckoutEquipamento;

    async function salvarCheckoutEquipamento() {
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === _checkoutTargetEqId; });
      if (!eq) return;
      var getV = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; };
      var resp = getV('eq-co-responsavel');
      var pauta = getV('eq-co-pauta');
      if (!resp || !pauta) {
        mostrarToast('Campos Obrigatórios', 'Informe quem está retirando e a pauta/destino.', 'warning');
        return;
      }
      var prevRaw = getV('eq-co-previsao');
      var custObj = {
        responsavel: resp,
        pauta: pauta,
        acessorios: getV('eq-co-acessorios'),
        saida_em: formatDataHoraLocal(),
        previsao_volta: prevRaw ? Utils.formatarDataHoraBR(prevRaw, prevRaw) : 'Não informada',
        autorizado_por: getUsuarioAtual()
      };
      eq.custodia_atual = custObj;
      eq._dirtyLocal = true;
      await registrarEventoEquipamento(eq, 'checkout', 'Saída / Empréstimo para ' + resp, {
        custodia: custObj,
        resumo: 'Pauta: ' + pauta + (custObj.acessorios ? (' · Acessórios: ' + custObj.acessorios) : '')
      });
      salvarCatalogoEquipamentosLocal();
      var res = await salvarEquipamentoPostgreSQL(eq, true);
      fecharPopup('popup-eq-checkout');
      renderCatalogoEquipamentos();
      if (eqFichaAbertaId === eq.id) abrirFichaVidaEquipamento(eq.id, true);
      mostrarToast('Saída Registrada', eq.nome + ' sob responsabilidade de ' + resp + '.', res.ok ? 'success' : 'warning');
    }
    window.salvarCheckoutEquipamento = salvarCheckoutEquipamento;

    async function registrarDevolucaoEquipamento(idEq) {
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === idEq; });
      if (!eq || !eq.custodia_atual) return;
      var c = Object.assign({}, eq.custodia_atual);
      var conf = prompt('Confirmar devolução de ' + eq.nome + ' (estava com ' + c.responsavel + ')?\nObservação de conferência:', 'Devolvido completo e sem avarias.');
      if (conf === null) return;
      eq.custodia_atual = null;
      eq._dirtyLocal = true;
      await registrarEventoEquipamento(eq, 'checkin', 'Devolvido por ' + c.responsavel, {
        custodia: c,
        resumo: 'Pauta: ' + (c.pauta || 'Externa') + ' · Conferência: ' + (conf || 'OK')
      });
      salvarCatalogoEquipamentosLocal();
      var res = await salvarEquipamentoPostgreSQL(eq, true);
      renderCatalogoEquipamentos();
      if (eqFichaAbertaId === eq.id) abrirFichaVidaEquipamento(eq.id, true);
      mostrarToast('Devolução Confirmada', eq.nome + ' disponível novamente na base.', res.ok ? 'success' : 'warning');
    }
    window.registrarDevolucaoEquipamento = registrarDevolucaoEquipamento;

    async function alternarStatusManutencaoEquipamento(idEq) {
      var eq = catalogoEquipamentos.find(function (e) { return e && (e.id === idEq || e.nome === idEq); });
      if (!eq) return;
      eq.status_operacional = (eq.status_operacional === 'manutencao') ? 'operacional' : 'manutencao';
      eq._dirtyLocal = true;
      await registrarEventoEquipamento(eq, 'manutencao', eq.status_operacional === 'manutencao' ? 'Colocado em Manutenção Interna' : 'Retornou para Operacional', {
        resumo: 'Alteração manual de status operacional'
      });
      salvarCatalogoEquipamentosLocal();
      var res = await salvarEquipamentoPostgreSQL(eq, true);
      renderCatalogoEquipamentos();
      if (eqFichaAbertaId === eq.id) abrirFichaVidaEquipamento(eq.id, true);
      mostrarToast('Status Atualizado', eq.nome + ' agora está: ' + (eq.status_operacional === 'manutencao' ? 'Em Manutenção' : 'Operacional') + '.', res.ok ? 'info' : 'warning');
    }
    window.alternarStatusManutencaoEquipamento = alternarStatusManutencaoEquipamento;

    function excluirEquipamentoParaLixeira(idEq) {
      if (!Session.hasRole(['TI/ADM', 'Gestor'], 'mover equipamento do catálogo para a Lixeira')) return;
      var eq = (catalogoEquipamentos || []).find(function (e) { return e && (e.id === idEq || e.nome === idEq); });
      if (!eq) return;
      if (!confirm('Deseja mover o equipamento "' + eq.nome + '" para a Lixeira?\n\nEle deixará de aparecer nos novos relatórios, mas seu histórico será preservado na Lixeira por 7 dias.')) {
        return;
      }
      eq.status_operacional = 'lixeira';
      eq.atualizado_em = Date.now();
      eq._dirtyLocal = true;
      salvarCatalogoEquipamentosLocal();
      salvarEquipamentoPostgreSQL(eq, true);
      if (Array.isArray(Store.lixeiraData)) {
        var itemLixeira = {
          id: eq.id,
          dataExclusao: Date.now(),
          expiraEm: Date.now() + 7 * 24 * 60 * 60 * 1000,
          titulo: '[EQUIPAMENTO] ' + eq.nome + (eq.codigo_patrimonio ? ' (' + eq.codigo_patrimonio + ')' : ''),
          ocOriginal: null,
          histOriginal: {
            id: eq.id, tipo: 'equipamento', titulo: '[EQUIPAMENTO] ' + eq.nome,
            descCriacao: 'ID/Patrimônio: ' + (eq.codigo_patrimonio || 'N/A') + ' · Nº Série: ' + (eq.numero_serie || 'N/A') + ' · Modelo: ' + (eq.fabricante_modelo || eq.categoria),
            local: eq.setor_local || eq.praca, praca: eq.praca, eqOriginal: Object.assign({}, eq)
          },
          excluidoPor: getUsuarioAtual(), notificado24h: false, praca: eq.praca
        };
        Store.lixeiraData = [itemLixeira].concat(Store.lixeiraData.filter(function (i) { return i.id !== eq.id; }));
        saveLixeira(Store.lixeiraData);
        salvarItemLixeiraNuvem(itemLixeira);
      }
      fecharPopup('popup-ficha-vida-equipamento');
      renderCatalogoEquipamentos();
      renderDashboards();
      renderLixeira();
      mostrarToast('Equipamento na Lixeira', eq.nome + ' foi movido para a Lixeira.', 'info');
    }
    window.excluirEquipamentoParaLixeira = excluirEquipamentoParaLixeira;

    function abrirOcorrenciaDiretaEquipamento(idOuNome) {
      var eq = (catalogoEquipamentos || []).find(function (e) { return e && (e.id === idOuNome || e.nome === idOuNome); });
      fecharPopup('popup-ficha-vida-equipamento');
      abrirPopup('popup-nova-oc');
      if (eq) {
        var eqSel = document.getElementById('nova-equipamento');
        var locEl = document.getElementById('nova-local');
        var titEl = document.getElementById('nova-titulo');
        if (eqSel) eqSel.value = eq.nome;
        if (locEl && eq.setor_local) locEl.value = eq.setor_local;
        if (titEl) { titEl.value = '[' + eq.nome + '] '; titEl.focus(); }
        validarNova();
      }
    }
    window.abrirOcorrenciaDiretaEquipamento = abrirOcorrenciaDiretaEquipamento;

    /* ─── 10. Exportação / Importação CSV em Massa ─── */
    function exportarCSVEquipamentos() {
      var ctx = obterEquipamentosFiltradosAtuais();
      var cab = ['nome','categoria','codigo_patrimonio','numero_serie','fabricante_modelo','praca','setor_local','rack_posicao','status_operacional','criticidade','ip_gerencia','custodia_atual','proxima_preventiva','garantia_ate','tags','obs_tecnicas'];
      var escCsv = function (v) {
        var s = String(v || '').replace(/\r?\n/g, ' ');
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return '"' + s.replace(/"/g, '""') + '"';
      };
      var linhas = [cab.join(';')];
      ctx.filtrados.forEach(function (eq) {
        var ip = (eq.dados_tags && eq.dados_tags.rede && eq.dados_tags.rede.ip_gerencia) ? eq.dados_tags.rede.ip_gerencia : '';
        var cust = (eq.custodia_atual && eq.custodia_atual.responsavel) ? eq.custodia_atual.responsavel : '';
        var gar = (eq.aquisicao && eq.aquisicao.garantia_ate) ? eq.aquisicao.garantia_ate : '';
        linhas.push([
          eq.nome, eq.categoria, eq.codigo_patrimonio, eq.numero_serie, eq.fabricante_modelo,
          eq.praca, eq.setor_local, eq.rack_posicao, calcularStatusEquipamentoDinamico(eq),
          eq.criticidade, ip, cust, eq.proxima_preventiva, gar, (eq.tags || []).join(', '), eq.obs_tecnicas
        ].map(escCsv).join(';'));
      });
      var blob = new Blob(['\uFEFF' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'inventario_equipamentos_' + getPracaAtual().toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + adicionarDiasISO(0) + '.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      mostrarToast('CSV Exportado', ctx.filtrados.length + ' equipamento(s) exportado(s) para Excel/CSV.', 'success');
    }
    window.exportarCSVEquipamentos = exportarCSVEquipamentos;

    function baixarModeloCSVEquipamentos() {
      var modelo = [
        'nome;categoria;codigo_patrimonio;numero_serie;fabricante_modelo;setor_local;rack_posicao;criticidade;tags;obs_tecnicas',
        'LIVE U5;Mochilink / LiveU;PAT-JF-050;SN-LU800-50;LiveU LU800 PRO;Jornalismo Externo;;critico;LiveU,Transmissão;Kit 4 canais HEVC',
        'SWITCH MCR 02;TI / Servidor / Switch;PAT-JF-051;SN-CISCO-92;Cisco Catalyst 9200;Central Técnica;Rack MCR-01 U04;critico;Rede/Fibra,TI;Switch core redundante'
      ].join('\r\n');
      var blob = new Blob(['\uFEFF' + modelo], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'modelo_importacao_equipamentos.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
    window.baixarModeloCSVEquipamentos = baixarModeloCSVEquipamentos;

    function abrirModalImportarCSVEquipamentos() {
      csvParsedRowsDraft = [];
      var fEl = document.getElementById('eq-csv-file');
      var tEl = document.getElementById('eq-csv-text');
      var pEl = document.getElementById('eq-csv-preview');
      var bEl = document.getElementById('btn-confirmar-import-csv');
      if (fEl) fEl.value = '';
      if (tEl) tEl.value = '';
      if (pEl) pEl.innerHTML = 'Selecione um arquivo CSV ou cole os dados acima para pré-visualizar.';
      if (bEl) bEl.disabled = true;
      abrirPopup('popup-eq-import-csv');
    }
    window.abrirModalImportarCSVEquipamentos = abrirModalImportarCSVEquipamentos;

    function lerArquivoCSVEquipamentos(input) {
      var file = input && input.files && input.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (e) {
        var tEl = document.getElementById('eq-csv-text');
        if (tEl) tEl.value = String(e.target.result || '').replace(/^\uFEFF/, '');
        analisarPreviewCSVEquipamentos();
      };
      reader.readAsText(file, 'UTF-8');
    }
    window.lerArquivoCSVEquipamentos = lerArquivoCSVEquipamentos;

    function parseCsvLine(line, sep) {
      var out = [], cur = '', inQ = false;
      for (var i = 0; i < line.length; i++) {
        var ch = line[i];
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = !inQ;
        } else if (ch === sep && !inQ) {
          out.push(cur.trim()); cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    }

    function analisarPreviewCSVEquipamentos() {
      var raw = document.getElementById('eq-csv-text') ? document.getElementById('eq-csv-text').value.trim() : '';
      var prev = document.getElementById('eq-csv-preview');
      var btn = document.getElementById('btn-confirmar-import-csv');
      csvParsedRowsDraft = [];
      if (!raw) {
        if (prev) prev.textContent = 'Nenhum dado informado.';
        if (btn) btn.disabled = true;
        return;
      }
      var lines = raw.split(/\r?\n/).filter(function (l) { return l.trim().length > 0; });
      if (lines.length < 2) {
        if (prev) prev.textContent = 'Informe o cabeçalho e pelo menos 1 linha de equipamento.';
        if (btn) btn.disabled = true;
        return;
      }
      var sep = (lines[0].indexOf(';') !== -1) ? ';' : ',';
      var headers = parseCsvLine(lines[0], sep).map(function (h) { return h.toLowerCase().replace(/[^a-z0-9_]/g, ''); });
      var pracaAtiva = getPracaAtual();
      for (var i = 1; i < lines.length; i++) {
        var cols = parseCsvLine(lines[i], sep);
        var obj = {};
        headers.forEach(function (h, idx) { obj[h] = cols[idx] || ''; });
        var nome = String(obj.nome || '').trim().toUpperCase();
        if (!nome) continue;
        csvParsedRowsDraft.push({
          nome: nome,
          categoria: obj.categoria || 'Infraestrutura',
          codigo_patrimonio: obj.codigo_patrimonio || obj.patrimonio || '',
          numero_serie: obj.numero_serie || obj.serie || '',
          fabricante_modelo: obj.fabricante_modelo || obj.modelo || '',
          setor_local: obj.setor_local || obj.setor || 'Central Técnica',
          rack_posicao: obj.rack_posicao || obj.rack || '',
          criticidade: (obj.criticidade || 'normal').toLowerCase(),
          tags: normalizarTagsEquipamento(obj.tags || 'Transmissão'),
          obs_tecnicas: obj.obs_tecnicas || obj.obs || '',
          praca: pracaAtiva
        });
      }
      if (prev) {
        prev.innerHTML = csvParsedRowsDraft.length > 0
          ? '<strong style="color:#15803D;">✓ ' + csvParsedRowsDraft.length + ' equipamento(s) pronto(s) para importar em ' + escapeHTML(pracaAtiva) + ':</strong><div style="margin-top:6px;max-height:140px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:6px 10px;background:#F8FAFC;font-size:11.5px;">' +
            csvParsedRowsDraft.slice(0, 15).map(function (r) { return '• <strong>' + escapeHTML(r.nome) + '</strong> (' + escapeHTML(r.categoria) + (r.codigo_patrimonio ? (' · ' + escapeHTML(r.codigo_patrimonio)) : '') + ')'; }).join('<br/>') +
            (csvParsedRowsDraft.length > 15 ? '<br/><em>... e mais ' + (csvParsedRowsDraft.length - 15) + ' item(ns)</em>' : '') + '</div>'
          : '<span style="color:#DC2626;">Nenhuma linha válida encontrada. Verifique se existe a coluna <code>nome</code>.</span>';
      }
      if (btn) btn.disabled = csvParsedRowsDraft.length === 0;
    }
    window.analisarPreviewCSVEquipamentos = analisarPreviewCSVEquipamentos;

    async function executarImportacaoCSVEquipamentos() {
      if (!Session.hasRole(['TI/ADM', 'Gestor'], 'importar equipamentos em massa via CSV')) return;
      if (csvParsedRowsDraft.length === 0) return;
      var btn = document.getElementById('btn-confirmar-import-csv');
      if (btn) { btn.disabled = true; btn.textContent = 'Importando...'; }
      var okCount = 0, errCount = 0;
      for (var i = 0; i < csvParsedRowsDraft.length; i++) {
        var row = csvParsedRowsDraft[i];
        var existIdx = catalogoEquipamentos.findIndex(function (e) {
          return e && e.status_operacional !== 'lixeira' && e.praca === row.praca && e.nome === row.nome;
        });
        var isEd = existIdx !== -1;
        var eq = isEd
          ? sanitizarEquipamento(Object.assign({}, catalogoEquipamentos[existIdx], row, { atualizado_em: Date.now(), _dirtyLocal: true }))
          : sanitizarEquipamento(Object.assign({ id: 'eq_' + Date.now() + '_' + i, criado_por: getUsuarioAtual(), criado_em: Date.now(), _dirtyLocal: true }, row));
        if (isEd) catalogoEquipamentos[existIdx] = eq;
        else catalogoEquipamentos.push(eq);
        var r = await salvarEquipamentoPostgreSQL(eq, isEd);
        if (r.ok || r.offline) okCount++; else errCount++;
      }
      salvarCatalogoEquipamentosLocal();
      renderCatalogoEquipamentos();
      renderDashboards();
      if (btn) { btn.disabled = false; btn.textContent = 'Importar no Banco'; }
      fecharPopup('popup-eq-import-csv');
      mostrarToast('Importação Concluída', okCount + ' equipamento(s) gravado(s)' + (errCount > 0 ? (' · ' + errCount + ' erro(s)') : '.'), errCount > 0 ? 'warning' : 'success');
    }
    window.executarImportacaoCSVEquipamentos = executarImportacaoCSVEquipamentos;

    /* ─── 11. Cópia Rápida & Assinaturas EventBus ─── */
    function copiarDadosLiveUFicha() {
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === eqFichaAbertaId; });
      if (!eq || !eq.dados_tags || !eq.dados_tags.liveu) return;
      var lu = normalizarDadosLiveU(eq.dados_tags.liveu);
      var txt = 'LIVEU: ' + eq.nome + '\nKit: ' + (lu.chips_modens_tv || '—') + '\n' +
        lu.slots.map(function (s, i) { return 'Slot ' + (i + 1) + ' (' + s.operadora + '): Chip ' + (s.numero_chip || '—') + ' | Tel ' + (s.telefone || '—') + ' | IMEI ' + (s.imei || '—') + ' [' + s.inserido + ']'; }).join('\n');
      copiarTextoRapido(txt, 'Ficha LiveU');
    }
    window.copiarDadosLiveUFicha = copiarDadosLiveUFicha;

    function copiarFichaEquipamento() {
      var eq = catalogoEquipamentos.find(function (e) { return e && e.id === eqFichaAbertaId; });
      if (!eq) return;
      var linhas = [
        'TV INTEGRAÇÃO — FICHA DE EQUIPAMENTO',
        'Equipamento: ' + eq.nome + ' (' + eq.categoria + ')',
        'Praça: ' + eq.praca + ' | Setor: ' + (eq.setor_local || '—') + (eq.rack_posicao ? (' | Rack: ' + eq.rack_posicao) : ''),
        'Patrimônio: ' + (eq.codigo_patrimonio || '—') + ' | S/N: ' + (eq.numero_serie || '—'),
        'Modelo: ' + (eq.fabricante_modelo || '—') + ' | Status: ' + calcularStatusEquipamentoDinamico(eq)
      ];
      if (eq.dados_tags && eq.dados_tags.rede && eq.dados_tags.rede.ip_gerencia) {
        linhas.push('IP Gerência: ' + eq.dados_tags.rede.ip_gerencia);
      }
      if (eq.obs_tecnicas) linhas.push('Obs: ' + eq.obs_tecnicas);
      copiarTextoRapido(linhas.join('\n'), 'Ficha completa');
    }
    window.copiarFichaEquipamento = copiarFichaEquipamento;

    EventBus.on('cloud:sync', function () { sincronizarEquipamentosPostgreSQL(false); });
    EventBus.on('historico:synced', function () {
      try { sincronizarRecebimentosExistentesNoCatalogo(false); } catch (e) {}
    });
  });
})(window, document, window.TVApp);
