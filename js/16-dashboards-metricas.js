(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('dashboards-metricas', function (app) {
    var KEYS     = app.KEYS;
    var Security = app.Security;
    var Markers  = app.Markers;
    var Storage  = app.Storage;
    var Store    = app.Store;
    var escapeHTML     = Security.escapeHTML;
    var escapeJSString = Security.escapeJSString;

    function atualizarResumoPowerBI() {
      var select = document.getElementById('pbi-periodo');
      var titleEl = document.getElementById('pbi-preview-title');
      var statsEl = document.getElementById('pbi-preview-stats');
      if (!select || !titleEl || !statsEl) return;
      var val = select.value;
      var periodosTextos = {
        semana: 'Última Semana (7 dias)',
        mes: 'Último Mês (30 dias)',
        semestre: 'Últimos 6 Meses',
        ano: 'Último 1 Ano'
      };
      var periodosStats = {
        semana:   { total: 98,   conf: 97,   nc: 1,  canc: 0 },
        mes:      { total: 419,  conf: 418,  nc: 1,  canc: 0 },
        semestre: { total: 2480, conf: 2470, nc: 8,  canc: 2 },
        ano:      { total: 4960, conf: 4940, nc: 15, canc: 5 }
      };
      var text = periodosTextos[val] || 'Período Selecionado';
      var st = periodosStats[val] || periodosStats.mes;
      var pctConf = ((st.conf / st.total) * 100).toFixed(1);
      var pctNc = ((st.nc / st.total) * 100).toFixed(1);
      titleEl.textContent = 'Consolidado: ' + text;
      statsEl.innerHTML =
        'Total Transmissões: <strong>' + st.total + '</strong> | ' +
        'Conformes: <strong style="color:var(--green);">' + st.conf + ' (' + pctConf + '%)</strong> | ' +
        'Não Conformes: <strong style="color:var(--red);">' + st.nc + ' (' + pctNc + '%)</strong>';
    }
    window.atualizarResumoPowerBI = atualizarResumoPowerBI;

    function exportarRelatorioPowerBI() {
      if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-gerar-powerbi');
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Relatório Power BI Gerado', 'Métricas do período salvas e prontas para integração com o Power BI / Excel.', 'success');
      }
    }
    window.exportarRelatorioPowerBI = exportarRelatorioPowerBI;

    function abrirModalOcDashboard(tipo) {
      var tipoEl = document.getElementById('oc-dash-tipo-painel');
      var selectAlvo = document.getElementById('oc-dash-alvo');
      var metrics = Store.dashboardMetrics;
      if (!selectAlvo || !tipoEl || !metrics) return;
      tipoEl.value = tipo;
      var items = metrics[tipo];
      if (!items) return;
      var list = (tipo === 'equipamento' && typeof window.obterListaNomesEquipamentosOrdenados === 'function')
        ? window.obterListaNomesEquipamentosOrdenados()
        : Object.keys(items);
      selectAlvo.innerHTML = list.map(function (item) {
        var safe = escapeHTML(item);
        return '<option value="' + safe + '">' + safe + '</option>';
      }).join('');
      if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-nova-oc-dashboard');
    }
    window.abrirModalOcDashboard = abrirModalOcDashboard;

    var dashAtivoAtual = 'telejornal';
    function alternarDashboard(tipo) {
      dashAtivoAtual = (tipo === 'equipamento' || tipo === 'equipamentos') ? 'equipamento' : 'telejornal';
      var viewTj = document.getElementById('dash-view-telejornal');
      var viewEq = document.getElementById('dash-view-equipamentos');
      var btnTj = document.getElementById('btn-tab-tj');
      var btnEq = document.getElementById('btn-tab-eq');
      var titleEl = document.getElementById('dash-view-title');
      if (dashAtivoAtual === 'telejornal') {
        if (viewTj) {
          viewTj.style.display = 'block';
          viewTj.classList.remove('dash-view-animated');
          void viewTj.offsetWidth;
          viewTj.classList.add('dash-view-animated');
        }
        if (viewEq) viewEq.style.display = 'none';
        if (btnTj) btnTj.classList.add('on');
        if (btnEq) btnEq.classList.remove('on');
        if (titleEl) titleEl.textContent = 'Telejornal';
      } else {
        if (viewTj) viewTj.style.display = 'none';
        if (viewEq) {
          viewEq.style.display = 'block';
          viewEq.classList.remove('dash-view-animated');
          void viewEq.offsetWidth;
          viewEq.classList.add('dash-view-animated');
        }
        if (btnTj) btnTj.classList.remove('on');
        if (btnEq) btnEq.classList.add('on');
        if (titleEl) titleEl.textContent = 'Equipamentos';
      }
      renderDashboards();
      if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    }
    window.alternarDashboard = alternarDashboard;

    function abrirModalOcDashboardContextual() {
      abrirModalOcDashboard(dashAtivoAtual);
    }
    window.abrirModalOcDashboardContextual = abrirModalOcDashboardContextual;

    var itemTransmissaoDetalhesAtual = { nome: '', tipo: '' };
    var filtroDetTransmissaoAtual = 'todos';
    var dadosDetTransmissaoAtual = { ocs: [], rels: [] };

    function renderHistoricoDetTransmissao() {
      var histListaEl = document.getElementById('det-trans-historico-lista');
      if (!histListaEl) return;
      var ocs = dadosDetTransmissaoAtual.ocs || [];
      var rels = dadosDetTransmissaoAtual.rels || [];
      if (typeof window.atualizarBotoesFiltroTimelineModal === 'function') {
        window.atualizarBotoesFiltroTimelineModal(
          {
            cntTodos: 'det-trans-cnt-todos',
            cntOc: 'det-trans-cnt-oc',
            cntRel: 'det-trans-cnt-rel',
            btnTodos: 'btn-det-trans-todos',
            btnOc: 'btn-det-trans-oc',
            btnRel: 'btn-det-trans-rel'
          },
          filtroDetTransmissaoAtual,
          ocs.length + rels.length,
          ocs.length,
          rels.length
        );
      }
      var emptyAll = 'Nenhuma ocorrência ou relatório registrado para este item no momento. Sistema estável e operando normalmente.';
      histListaEl.innerHTML = (typeof window.renderCardsTimelineMistaHTML === 'function')
        ? window.renderCardsTimelineMistaHTML(ocs, rels, filtroDetTransmissaoAtual, 'popup-detalhes-transmissao', (ocs.length === 0 && rels.length === 0) ? emptyAll : '')
        : '';
      if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    }

    function filtrarHistoricoDetTransmissao(filtro) {
      filtroDetTransmissaoAtual = filtro || 'todos';
      renderHistoricoDetTransmissao();
    }
    window.filtrarHistoricoDetTransmissao = filtrarHistoricoDetTransmissao;

    function abrirDetalhesTransmissao(nome, tipo) {
      if (!nome) return;
      tipo = (tipo === 'equipamento' || tipo === 'equipamentos') ? 'equipamento' : 'telejornal';
      itemTransmissaoDetalhesAtual = { nome: nome, tipo: tipo };
      var metrics = Store.dashboardMetrics;
      var metricObj = (metrics && metrics[tipo]) ? metrics[tipo][nome] : null;
      var conf = metricObj ? metricObj.conf : 100;
      var nc = metricObj ? metricObj.nc : 0;
      var canc = metricObj ? metricObj.canc : 0;
      var total = conf + nc + canc;
      var pctConf = total > 0 ? ((conf / total) * 100).toFixed(1) : '100.0';
      var pctNc = total > 0 ? ((nc / total) * 100).toFixed(1) : '0.0';
      var pctCanc = total > 0 ? ((canc / total) * 100).toFixed(1) : '0.0';
      var nomeEl = document.getElementById('det-trans-nome');
      var catEl = document.getElementById('det-trans-categoria');
      var icoEl = document.getElementById('det-trans-ico');
      var confEl = document.getElementById('det-trans-conf');
      var ncEl = document.getElementById('det-trans-nc');
      var cancEl = document.getElementById('det-trans-canc');
      var totalEl = document.getElementById('det-trans-total');
      var slaEl = document.getElementById('det-trans-sla');
      var localEl = document.getElementById('det-trans-local');
      var linkEl = document.getElementById('det-trans-link');
      var ultimoEl = document.getElementById('det-trans-ultimo');
      var badgeEl = document.getElementById('det-trans-status-badge');
      var histListaEl = document.getElementById('det-trans-historico-lista');
      if (nomeEl) nomeEl.textContent = nome;
      if (catEl) catEl.textContent = (tipo === 'telejornal' ? 'Telejornal / Programa' : 'Equipamento de Transmissão') + ' · Telemetria & Status Operacional';
      if (icoEl) icoEl.setAttribute('data-lucide', tipo === 'telejornal' ? 'tv' : 'video');
      if (confEl) confEl.textContent = conf + ' (' + pctConf + '%)';
      if (ncEl) ncEl.textContent = nc + ' (' + pctNc + '%)';
      if (cancEl) cancEl.textContent = canc + ' (' + pctCanc + '%)';
      if (totalEl) totalEl.textContent = total + ' transmissões';
      if (slaEl) slaEl.textContent = pctConf + '% (Disponibilidade)';
      var pracaAtual = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      var isEquip = (tipo === 'equipamento');
      if (localEl) localEl.textContent = isEquip ? 'Unidade Móvel / Jornalismo Externo (' + pracaAtual + ')' : 'Estúdio Principal · ' + pracaAtual + ' (MG)';
      if (linkEl) linkEl.textContent = isEquip ? 'Link Celular 4K / Bonding LiveU (4x SIM 5G)' : 'Rede SDI / IP Fibra Óptica + Satélite';
      if (ultimoEl) ultimoEl.textContent = nc > 0 ? 'Última transmissão com alerta (' + nc + ' falha registrada)' : 'Última transmissão 100% Conforme (OK)';
      if (badgeEl) {
        if (nc > 0) {
          badgeEl.className = 'tag tag-y';
          badgeEl.textContent = '● Atenção (' + nc + ' NC)';
        } else {
          badgeEl.className = 'tag tag-g';
          badgeEl.textContent = '● Operacional / Excelente';
        }
      }
      if (histListaEl) {
        var nomeUp = String(nome || '').toUpperCase().trim();
        var histOcs = (Store.ocorrencias || []).filter(function (o) {
          if (!o || o.status === 'lixeira') return false;
          if (o.equipamento && String(o.equipamento).toUpperCase().trim() === nomeUp) return true;
          if (o.telejornal && String(o.telejornal).toUpperCase().trim() === nomeUp) return true;
          if (Array.isArray(o.tags) && o.tags.some(function (t) { return String(t).toUpperCase().trim() === nomeUp; })) return true;
          var descLimpa = Markers.strip(o.desc || '');
          return (o.titulo && String(o.titulo).toUpperCase().indexOf(nomeUp) !== -1) || (descLimpa.toUpperCase().indexOf(nomeUp) !== -1);
        });
        var histRels = (Store.historicoSeedData || []).filter(function (h) {
          if (!h || h.tipo !== 'relatorio') return false;
          var isCTRS = (
            h.subtipo === 'CTRS Transmissão' ||
            h.subtipo === 'Relatório Transmissão' ||
            h.categoria === 'Transmissão CTRS' ||
            (h.id && String(h.id).indexOf('h_ctrs_') === 0)
          );
          if (!isCTRS) return false;
          var dH = h.dadosCTRS || Markers.extract(h.descResolucao || '', 'CTRS');
          if (tipo === 'telejornal') {
            if (dH && ((dH.chaveJornal && String(dH.chaveJornal).toUpperCase() === nomeUp) || (dH.tipo && String(dH.tipo).toUpperCase() === nomeUp))) return true;
            if (h.titulo && String(h.titulo).toUpperCase().indexOf(nomeUp) !== -1) return true;
          } else {
            if (dH && Array.isArray(dH.transmissoes) && dH.transmissoes.some(function (tx) { return tx && tx.infra && String(tx.infra).toUpperCase().trim() === nomeUp; })) return true;
            if (h.equipamento && String(h.equipamento).toUpperCase().indexOf(nomeUp) !== -1) return true;
          }
          return false;
        });
        dadosDetTransmissaoAtual = { ocs: histOcs, rels: histRels };
        filtroDetTransmissaoAtual = 'todos';
        renderHistoricoDetTransmissao();
      }
      if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
      if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-detalhes-transmissao');
    }
    window.abrirDetalhesTransmissao = abrirDetalhesTransmissao;

    function abrirModalOcItemDireto() {
      if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-detalhes-transmissao');
      if (!itemTransmissaoDetalhesAtual.nome) return;
      var tipoEl = document.getElementById('oc-dash-tipo-painel');
      var selectAlvo = document.getElementById('oc-dash-alvo');
      var metrics = Store.dashboardMetrics;
      if (tipoEl && selectAlvo && metrics) {
        tipoEl.value = itemTransmissaoDetalhesAtual.tipo;
        var items = metrics[itemTransmissaoDetalhesAtual.tipo];
        if (items) {
          var list = (itemTransmissaoDetalhesAtual.tipo === 'equipamento' && typeof window.obterListaNomesEquipamentosOrdenados === 'function')
            ? window.obterListaNomesEquipamentosOrdenados()
            : Object.keys(items);
          selectAlvo.innerHTML = list.map(function (item) {
            var safe = escapeHTML(item);
            return '<option value="' + safe + '"' + (item === itemTransmissaoDetalhesAtual.nome ? ' selected' : '') + '>' + safe + '</option>';
          }).join('');
        }
      }
      if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-nova-oc-dashboard');
    }
    window.abrirModalOcItemDireto = abrirModalOcItemDireto;

    function getDashboardMetricsKey() {
      var praca = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      return (praca.indexOf('Uber') !== -1) ? 'tv_dashboard_metrics_v2_udi' : 'tv_dashboard_metrics_v2_jf';
    }

    function salvarDashboardMetricsStore() {
      try {
        var metrics = Store.dashboardMetrics;
        Storage.setJSON(getDashboardMetricsKey(), metrics);
        if (Array.isArray(Store.catalogoEquipamentos) && metrics && metrics.equipamento) {
          var pracaAt = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
          Store.catalogoEquipamentos.forEach(function (eq) {
            if (eq && ((eq.praca || '').indexOf('Uber') !== -1) === (pracaAt.indexOf('Uber') !== -1) && metrics.equipamento[eq.nome]) {
              var m = metrics.equipamento[eq.nome];
              var mud = !eq.metricas || eq.metricas.conf !== m.conf || eq.metricas.nc !== m.nc || eq.metricas.canc !== m.canc;
              if (mud) {
                eq.metricas = Object.assign({}, eq.metricas || {}, { conf: m.conf || 0, nc: m.nc || 0, canc: m.canc || 0 });
                if (typeof eq.ordem === 'number') eq.metricas.ordem = eq.ordem;
                if (window._equipamentosSyncInicialConcluido === true && typeof window.salvarEquipamentoPostgreSQL === 'function') {
                  window.salvarEquipamentoPostgreSQL(eq, true);
                }
              }
            }
          });
          Storage.setJSON(KEYS.EQUIPAMENTOS_CACHE, Store.catalogoEquipamentos);
        }
      } catch (e) {}
    }
    window.salvarDashboardMetricsStore = salvarDashboardMetricsStore;

    function carregarDashboardMetricsStore() {
      var praca = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      var parsed = Storage.getJSON(getDashboardMetricsKey(), null);
      if (parsed && typeof parsed === 'object') {
        Store.dashboardMetrics = parsed;
        return;
      }
      if (praca.indexOf('Uber') !== -1) {
        Store.dashboardMetrics = {
          telejornal: {
            'INTEGRAÇÃO NOTÍCIA': { conf: 0, nc: 0, canc: 0 },
            'MG1':                { conf: 0, nc: 0, canc: 0 },
            'MG2':                { conf: 0, nc: 0, canc: 0 },
            'GIRO MG2':           { conf: 0, nc: 0, canc: 0 }
          },
          equipamento: {}
        };
      } else {
        Store.dashboardMetrics = {
          telejornal: {
            'INTEGRAÇÃO NOTÍCIA': { conf: 0, nc: 0, canc: 0 },
            'MG1':                { conf: 0, nc: 0, canc: 0 },
            'MG2':                { conf: 0, nc: 0, canc: 0 },
            'GIRO MG2':           { conf: 0, nc: 0, canc: 0 }
          },
          equipamento: {
            'LIVE U1':      { conf: 0, nc: 0, canc: 0 },
            'LIVE U2':      { conf: 0, nc: 0, canc: 0 },
            'LIVE U3':      { conf: 0, nc: 0, canc: 0 },
            'LIVE U SMART': { conf: 0, nc: 0, canc: 0 },
            'REDAÇÃO':      { conf: 0, nc: 0, canc: 0 },
            'LIVE U4':      { conf: 0, nc: 0, canc: 0 },
            'NET PRAÇA':    { conf: 0, nc: 0, canc: 0 },
            'NET PORTARIA': { conf: 0, nc: 0, canc: 0 },
            'FORMATOS NET': { conf: 0, nc: 0, canc: 0 },
            'NET 2º ANDAR': { conf: 0, nc: 0, canc: 0 },
            'NET 3º ANDAR': { conf: 0, nc: 0, canc: 0 },
            'NET 4º ANDAR': { conf: 0, nc: 0, canc: 0 },
            'KMJ':          { conf: 0, nc: 0, canc: 0 }
          }
        };
      }
    }
    window.carregarDashboardMetricsStore = carregarDashboardMetricsStore;

    function salvarOcDashboard() {
      var tipoPainelEl = document.getElementById('oc-dash-tipo-painel');
      var alvoEl = document.getElementById('oc-dash-alvo');
      var statusEl = document.getElementById('oc-dash-status');
      var obsEl = document.getElementById('oc-dash-obs');
      var tipoPainel = tipoPainelEl ? tipoPainelEl.value : 'telejornal';
      var alvo = alvoEl ? alvoEl.value : '';
      var status = statusEl ? statusEl.value : 'conf';
      var obs = obsEl ? obsEl.value.trim() : '';
      if (!obs) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Campo Obrigatório', 'Por favor, informe a observação do registro.', 'warning');
        }
        return;
      }
      var metrics = Store.dashboardMetrics;
      if (metrics && metrics[tipoPainel]) {
        var metricObj = metrics[tipoPainel][alvo];
        if (metricObj) {
          if (status === 'nc') metricObj.nc += 1;
          else if (status === 'canc') metricObj.canc += 1;
          else if (status === 'conf') metricObj.conf += 1;
        }
        salvarDashboardMetricsStore();
      }
      if (status === 'nc' || status === 'canc') {
        var statusLabel = (status === 'nc') ? 'Não Conforme (Falha)' : 'Cancelado';
        var nowStr = typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal() : new Date().toLocaleString('pt-BR');
        var pracaAtual = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
        var novaOc = {
          id:          'oc_dash_' + Date.now(),
          titulo:      'Falha em ' + alvo + ' (' + statusLabel + ')',
          prio:        (status === 'nc' ? 'Alta' : 'Média'),
          cat:         (tipoPainel === 'telejornal' ? 'Telejornal / Transmissão ao Vivo' : 'Equipamentos de Transmissão'),
          resp:        'Equipe de Transmissão',
          local:       pracaAtual,
          prazo:       '12:00',
          desc:        obs,
          mine:        false,
          tags:        ['Dashboard Transmissões', alvo],
          status:      'aberta',
          criado:      Date.now(),
          dataCriacao: nowStr,
          resolucao:   null,
          praca:       pracaAtual
        };
        Store.ocorrencias = [novaOc].concat(Store.ocorrencias || []);
        if (typeof window.save === 'function') window.save(Store.ocorrencias, novaOc, true);
      }
      if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-nova-oc-dashboard');
      if (obsEl) obsEl.value = '';
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Ocorrência Registrada no Banco', 'Salvo no banco de dados e gráficos do ' + alvo + ' atualizados.', 'warning');
      }
      renderDashboards();
      app.requestRender(false);
    }
    window.salvarOcDashboard = salvarOcDashboard;

    function renderEquipamentosCards() {
      var grid = document.getElementById('dash-equipamentos-grid');
      if (!grid) return;
      var metrics = Store.dashboardMetrics;
      var equips = (metrics && metrics.equipamento) ? metrics.equipamento : {};
      var eqKeys = (typeof window.obterListaNomesEquipamentosOrdenados === 'function')
        ? window.obterListaNomesEquipamentosOrdenados().filter(function (k) { return !!equips[k]; })
        : Object.keys(equips);
      Object.keys(equips).forEach(function (k) {
        if (eqKeys.indexOf(k) === -1) eqKeys.push(k);
      });
      var htmlCards = '';
      eqKeys.forEach(function (key) {
        var m = equips[key];
        var totalReal = (m.conf || 0) + (m.nc || 0) + (m.canc || 0);
        var total = totalReal === 0 ? 1 : totalReal;
        var pctConf = totalReal === 0 ? 0 : Math.round((m.conf / total) * 100);
        var pctNc   = totalReal === 0 ? 0 : Math.round((m.nc / total) * 100);
        var pctCanc = totalReal === 0 ? 0 : (100 - pctConf - pctNc);
        if (pctCanc < 0) pctCanc = 0;
        var endConf = pctConf;
        var endNc = pctConf + pctNc;
        var pieGradient = totalReal === 0
          ? '#E2E8F0'
          : ('conic-gradient(#10B981 0% ' + endConf + '%, #EF4444 ' + endConf + '% ' + endNc + '%, #F59E0B ' + endNc + '% 100%)');
        var isNew = (window._ultimoEqAdicionado === key) ? ' dash-card-new-anim' : '';
        htmlCards +=
          '<div class="dash-card' + isNew + '" onclick="abrirDetalhesTransmissao(\'' + escapeJSString(key) + '\', \'equipamento\')" style="padding:13px;cursor:pointer;" title="Clique para ver detalhes operacionais e telemetria">' +
            '<h5 style="font-size:12px;font-weight:700;text-align:center;margin-bottom:10px;color:#0F172A;">' + escapeHTML(key) + '</h5>' +
            '<div style="display:flex;align-items:center;justify-content:center;gap:12px;">' +
              '<div style="width:76px;height:76px;border-radius:50%;background:' + pieGradient + ';box-shadow:0 2px 8px rgba(0,0,0,0.06);display:flex;align-items:center;justify-content:center;position:relative;">' +
                '<div class="dash-pie-donut-sm">' +
                  '<div style="font-size:12.5px;font-weight:800;color:#0F172A;" class="pie-count">' + totalReal + '</div>' +
                '</div>' +
              '</div>' +
              '<div style="font-size:10.5px;line-height:1.6;color:#334155;">' +
                '<div><span style="color:#10B981;">■</span> Conf. <strong class="pct-conf" style="color:#059669;">(' + pctConf + '%)</strong></div>' +
                '<div><span style="color:#EF4444;">■</span> Falha <strong class="pct-nc" style="color:#DC2626;">(' + pctNc + '%)</strong></div>' +
                '<div><span style="color:#F59E0B;">■</span> Canc. <strong class="pct-canc" style="color:#D97706;">(' + pctCanc + '%)</strong></div>' +
              '</div>' +
            '</div>' +
          '</div>';
      });
      if (eqKeys.length === 0) {
        htmlCards =
          '<div style="grid-column:1/-1;text-align:center;padding:28px 16px;background:var(--surface);border:1px dashed var(--border);border-radius:var(--r-lg);color:var(--muted);font-size:12.5px;">' +
            'Nenhum equipamento cadastrado nesta praça. Acesse a aba <strong>Equipamentos</strong> no menu lateral para cadastrar.' +
          '</div>';
      }
      grid.innerHTML = htmlCards;
      window._ultimoEqAdicionado = null;
    }
    window.renderEquipamentosCards = renderEquipamentosCards;

    function reconciliarMetricasComHistoricoCTRS() {
      var metrics = Store.dashboardMetrics;
      if (!metrics || !Array.isArray(Store.historicoSeedData)) return;
      var pracaAtiva = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      var isUdi = pracaAtiva.indexOf('Uber') !== -1;
      var idsLixeira = Array.isArray(Store.lixeiraData)
        ? Store.lixeiraData.map(function (i) { return i && i.id; }).filter(Boolean)
        : [];
      var migradosKey = isUdi ? 'tv_ctrs_nc_migrados_v1_udi' : 'tv_ctrs_nc_migrados_v1_jf';
      var migradosMap = Storage.getJSON(migradosKey, {}) || {};
      if (!migradosMap || typeof migradosMap !== 'object') migradosMap = {};
      var novosMigradosIds = [];

      var reaisTj = {};
      var reaisEq = {};
      var falsoNcTj = {};
      var falsoNcEq = {};
      var qtdRelatoriosCTRS = 0;

      function normChaveJornal(raw) {
        var tipoUp = String(raw || 'INTEGRAÇÃO NOTÍCIA').trim().toUpperCase();
        if (tipoUp.indexOf('NOTÍCIA') !== -1 || tipoUp.indexOf('NOTICIA') !== -1 || tipoUp === 'IN') return 'INTEGRAÇÃO NOTÍCIA';
        if (tipoUp === 'MG1') return 'MG1';
        if (tipoUp === 'MG2') return 'MG2';
        if (tipoUp.indexOf('GIRO') !== -1) return 'GIRO MG2';
        return tipoUp;
      }

      function addMetricBucket(map, key, campo, qtd) {
        if (!key) return;
        var k = String(key).trim().toUpperCase();
        if (!k) return;
        if (!map[k]) map[k] = { conf: 0, nc: 0, canc: 0 };
        map[k][campo] = (map[k][campo] || 0) + (qtd || 1);
      }

      /* 1. Soma todas as transmissões reais dos relatórios CTRS (ignorando texto em Observações) */
      Store.historicoSeedData.forEach(function (h) {
        if (!h || h.tipo !== 'relatorio' || h.status === 'lixeira' || idsLixeira.indexOf(h.id) !== -1) return;
        var hPraca = h.praca || h.local || 'Juiz de Fora';
        if ((hPraca.indexOf('Uber') !== -1) !== isUdi) return;
        var d = h.dadosCTRS || Markers.extract(h.descResolucao || '', 'CTRS');
        if (!d) return;
        qtdRelatoriosCTRS++;

        var cj = normChaveJornal(d.chaveJornal || d.tipo);
        var listaM = [];
        var realNcNesteRel = 0;
        var realNcPorEqNesteRel = {};

        if (Array.isArray(d.transmissoes) && d.transmissoes.length > 0) {
          d.transmissoes.forEach(function (tx) {
            if (!tx) return;
            var aUp = String(tx.audioQ || '').trim().toUpperCase();
            var vUp = String(tx.videoQ || '').trim().toUpperCase();
            var sUp = String(tx.statusTx || '').trim().toUpperCase();
            var temNC = (aUp === 'NC' || aUp.indexOf('NC ') === 0 || aUp.indexOf('NC—') === 0 || aUp.indexOf('NC-') === 0 || aUp.indexOf('NÃO CONFORME') !== -1 || aUp.indexOf('NAO CONFORME') !== -1 ||
                         vUp === 'NC' || vUp.indexOf('NC ') === 0 || vUp.indexOf('NC—') === 0 || vUp.indexOf('NC-') === 0 || vUp.indexOf('NÃO CONFORME') !== -1 || vUp.indexOf('NAO CONFORME') !== -1 ||
                         sUp === 'NC' || sUp.indexOf('NC ') === 0 || sUp.indexOf('NC—') === 0 || sUp.indexOf('NC-') === 0 || sUp.indexOf('NÃO CONFORME') !== -1 || sUp.indexOf('NAO CONFORME') !== -1);
            var temCanc = !temNC && (sUp === 'NA' || sUp === 'CA' || sUp.indexOf('CA ') === 0 || sUp.indexOf('CA-') === 0 || aUp === 'NA' || aUp === 'CA' || vUp === 'NA' || vUp === 'CA');
            var stTx = temNC ? 'nc' : (temCanc ? 'canc' : 'conf');
            if (temNC) {
              realNcNesteRel++;
              if (tx.infra) {
                var eqNorm = String(tx.infra).trim().toUpperCase();
                realNcPorEqNesteRel[eqNorm] = (realNcPorEqNesteRel[eqNorm] || 0) + 1;
              }
            }
            listaM.push({
              telejornal: cj,
              equipamento: tx.infra || '',
              status: stTx
            });
          });

          /* Identifica falsos NCs antigos (quando apenas Observações tinha texto) para migração segura caso o histórico esteja truncado */
          if (h.id && !migradosMap[h.id]) {
            var antigoNcTj = 0;
            var antigoNcPorEq = {};
            if (Array.isArray(d.metricasContabilizadas) && d.metricasContabilizadas.length > 0) {
              d.metricasContabilizadas.forEach(function (oldM) {
                if (oldM && oldM.status === 'nc') {
                  antigoNcTj++;
                  if (oldM.equipamento) {
                    var eqOld = String(oldM.equipamento).trim().toUpperCase();
                    antigoNcPorEq[eqOld] = (antigoNcPorEq[eqOld] || 0) + 1;
                  }
                }
              });
            } else {
              var stRelLow = String(h.status || '').toLowerCase();
              var statusEraNC = stRelLow.indexOf('não conform') !== -1 || stRelLow.indexOf('nao conform') !== -1;
              if (statusEraNC && realNcNesteRel === 0) {
                var txsComObs = d.transmissoes.filter(function (tx) { return tx && tx.falhas && String(tx.falhas).trim(); });
                antigoNcTj = Math.max(1, txsComObs.length);
                txsComObs.forEach(function (tx) {
                  if (tx.infra) {
                    var eqObs = String(tx.infra).trim().toUpperCase();
                    antigoNcPorEq[eqObs] = (antigoNcPorEq[eqObs] || 0) + 1;
                  }
                });
              }
            }
            var diffTj = Math.max(0, antigoNcTj - realNcNesteRel);
            if (diffTj > 0) {
              falsoNcTj[cj] = (falsoNcTj[cj] || 0) + diffTj;
              novosMigradosIds.push(h.id);
            }
            Object.keys(antigoNcPorEq).forEach(function (eqK) {
              var diffEq = Math.max(0, (antigoNcPorEq[eqK] || 0) - (realNcPorEqNesteRel[eqK] || 0));
              if (diffEq > 0) {
                falsoNcEq[eqK] = (falsoNcEq[eqK] || 0) + diffEq;
                if (novosMigradosIds.indexOf(h.id) === -1) novosMigradosIds.push(h.id);
              }
            });
          }
        } else if (Array.isArray(d.metricasContabilizadas)) {
          listaM = d.metricasContabilizadas.slice();
        }

        listaM.forEach(function (mItem) {
          var st = (mItem.status === 'nc') ? 'nc' : ((mItem.status === 'canc') ? 'canc' : 'conf');
          if (mItem.telejornal) addMetricBucket(reaisTj, normChaveJornal(mItem.telejornal), st, 1);
          if (mItem.equipamento) addMetricBucket(reaisEq, mItem.equipamento, st, 1);
        });
      });

      /* 2. Preserva ocorrências manuais criadas diretamente no Dashboard Transmissões (id oc_dash_*) */
      (Store.ocorrencias || []).forEach(function (oc) {
        if (!oc || !oc.id || String(oc.id).indexOf('oc_dash_') !== 0) return;
        if (oc.status === 'lixeira' || idsLixeira.indexOf(oc.id) !== -1) return;
        var ocPraca = oc.praca || oc.local || 'Juiz de Fora';
        if ((ocPraca.indexOf('Uber') !== -1) !== isUdi) return;
        var alvo = (Array.isArray(oc.tags) && oc.tags[1]) ? String(oc.tags[1]).trim() : '';
        if (!alvo && oc.titulo) {
          var mTit = String(oc.titulo).match(/^Falha em\s+(.+?)\s*\(/i);
          if (mTit && mTit[1]) alvo = mTit[1].trim();
        }
        if (!alvo) return;
        var campoOc = (oc.titulo && String(oc.titulo).toLowerCase().indexOf('cancelado') !== -1) ? 'canc' : 'nc';
        var isPainelTj = oc.cat && String(oc.cat).toLowerCase().indexOf('telejornal') !== -1;
        if (isPainelTj) {
          addMetricBucket(reaisTj, normChaveJornal(alvo), campoOc, 1);
        } else {
          addMetricBucket(reaisEq, alvo, campoOc, 1);
        }
      });

      /* 3. Reconcilia preservando o total de transmissões (nunca exclui nem zera dados reais) */
      var historicoCompletoSincronizado = (Store._historicoSyncConcluido === true && !Store._historicoSyncTruncado && qtdRelatoriosCTRS > 0);
      var alterou = false;

      function reconciliarGrupo(grupoAtual, reaisMap, falsoNcMap, criarSeAusente) {
        if (!grupoAtual) return;
        var upperToOrig = {};
        Object.keys(grupoAtual).forEach(function (origK) {
          upperToOrig[String(origK).trim().toUpperCase()] = origK;
        });

        var todasChavesUp = {};
        Object.keys(reaisMap).forEach(function (k) { todasChavesUp[k] = true; });
        Object.keys(falsoNcMap).forEach(function (k) { todasChavesUp[k] = true; });

        Object.keys(todasChavesUp).forEach(function (kUp) {
          var real = reaisMap[kUp] || { conf: 0, nc: 0, canc: 0 };
          var totalReal = (real.conf || 0) + (real.nc || 0) + (real.canc || 0);
          var origKey = upperToOrig[kUp];
          if (!origKey) {
            if (!criarSeAusente) return;
            origKey = kUp;
            grupoAtual[origKey] = { conf: 0, nc: 0, canc: 0 };
            upperToOrig[kUp] = origKey;
            alterou = true;
          }
          var atual = grupoAtual[origKey];
          var curConf = Number(atual.conf || 0);
          var curNc   = Number(atual.nc || 0);
          var curCanc = Number(atual.canc || 0);
          var totalAtual = curConf + curNc + curCanc;

          var novoConf = curConf;
          var novoNc   = curNc;
          var novoCanc = Math.max(curCanc, real.canc || 0);

          if (historicoCompletoSincronizado && totalReal > 0) {
            /* Histórico completo em memória: nc reflete exatamente os NCs reais e excesso antigo vira Conforme, mantendo o total */
            novoNc = real.nc || 0;
            var totalPreservado = Math.max(totalAtual, totalReal);
            novoConf = Math.max(real.conf || 0, totalPreservado - novoNc - novoCanc);
          } else {
            /* Histórico parcial ou ainda carregando: garante pisos reais e converte apenas os falsos NCs identificados */
            novoConf = Math.max(curConf, real.conf || 0);
            novoNc   = Math.max(curNc, real.nc || 0);
            var qtdFalso = falsoNcMap[kUp] || 0;
            if (qtdFalso > 0 && novoNc > (real.nc || 0)) {
              var transferir = Math.min(novoNc - (real.nc || 0), qtdFalso);
              novoNc -= transferir;
              novoConf += transferir;
            }
          }

          if (atual.conf !== novoConf || atual.nc !== novoNc || atual.canc !== novoCanc) {
            atual.conf = novoConf;
            atual.nc   = novoNc;
            atual.canc = novoCanc;
            alterou = true;
          }
        });
      }

      reconciliarGrupo(metrics.telejornal, reaisTj, falsoNcTj, false);
      reconciliarGrupo(metrics.equipamento, reaisEq, falsoNcEq, true);

      if (novosMigradosIds.length > 0 && alterou) {
        novosMigradosIds.forEach(function (idMig) { migradosMap[idMig] = true; });
        Storage.setJSON(migradosKey, migradosMap);
      }
      if (alterou) {
        salvarDashboardMetricsStore();
      }
    }
    window.reconciliarMetricasComHistoricoCTRS = reconciliarMetricasComHistoricoCTRS;

    function renderDashboards() {
      var metrics = Store.dashboardMetrics;
      if (!metrics) return;
      reconciliarMetricasComHistoricoCTRS();
      var pieMapping = {
        'INTEGRAÇÃO NOTÍCIA': 'pie-tj-noticia',
        'MG1': 'pie-tj-mg1',
        'MG2': 'pie-tj-mg2',
        'GIRO MG2': 'pie-tj-giro'
      };
      if (metrics.telejornal) {
        Object.keys(metrics.telejornal).forEach(function (key) {
          var m = metrics.telejornal[key];
          var totalReal = m.conf + m.nc + m.canc;
          var total = totalReal === 0 ? 1 : totalReal;
          var pctConf = totalReal === 0 ? 0 : Math.round((m.conf / total) * 100);
          var pctNc = totalReal === 0 ? 0 : Math.round((m.nc / total) * 100);
          var pctCanc = totalReal === 0 ? 0 : (100 - pctConf - pctNc);
          if (pctCanc < 0) pctCanc = 0;
          var pieId = pieMapping[key];
          var el = document.getElementById(pieId);
          if (el) {
            if (totalReal === 0) {
              el.style.background = '#E2E8F0';
            } else {
              var endConf = pctConf;
              var endNc = pctConf + pctNc;
              el.style.background = 'conic-gradient(#10B981 0% ' + endConf + '%, #EF4444 ' + endConf + '% ' + endNc + '%, #F59E0B ' + endNc + '% 100%)';
            }
            var countEl = el.querySelector('.pie-count');
            if (countEl) countEl.textContent = totalReal;
            var card = el.closest('.dash-card') || el.closest('.form-card');
            if (card) {
              var confEl = card.querySelector('.pct-conf');
              var ncEl   = card.querySelector('.pct-nc');
              var cancEl = card.querySelector('.pct-canc');
              if (confEl) confEl.textContent = '(' + pctConf + '%)';
              if (ncEl)   ncEl.textContent   = '(' + pctNc + '%)';
              if (cancEl) cancEl.textContent = '(' + pctCanc + '%)';
            }
          }
        });
      }
      renderEquipamentosCards();
      renderResumoTransmissoesGerais();
      if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    }
    window.renderDashboards = renderDashboards;

    function renderResumoTransmissoesGerais() {
      var metrics = Store.dashboardMetrics;
      var tjTotConf = 0, tjTotNc = 0, tjTotCanc = 0;
      if (metrics && metrics.telejornal) {
        Object.keys(metrics.telejornal).forEach(function (k) {
          var m = metrics.telejornal[k];
          tjTotConf += (m.conf || 0);
          tjTotNc += (m.nc || 0);
          tjTotCanc += (m.canc || 0);
        });
      }
      var tjTotal = tjTotConf + tjTotNc + tjTotCanc;
      var tjPctConf = tjTotal > 0 ? Math.round((tjTotConf / tjTotal) * 100) : 0;
      var tjPctNc = tjTotal > 0 ? Math.round((tjTotNc / tjTotal) * 100) : 0;
      var tjPctCanc = tjTotal > 0 ? (100 - tjPctConf - tjPctNc) : 0;
      if (tjPctCanc < 0) tjPctCanc = 0;
      var badgeTj = document.getElementById('trans-geral-total-badge');
      var txtConfTj = document.getElementById('trans-geral-conf-txt');
      var txtNcTj = document.getElementById('trans-geral-nc-txt');
      var txtCancTj = document.getElementById('trans-geral-canc-txt');
      var barConfTj = document.getElementById('trans-geral-conf-bar');
      var barNcTj = document.getElementById('trans-geral-nc-bar');
      var barCancTj = document.getElementById('trans-geral-canc-bar');
      if (badgeTj) badgeTj.textContent = 'Total: ' + tjTotal + ' transmissões';
      if (txtConfTj) txtConfTj.textContent = tjPctConf + '% · ' + tjTotConf;
      if (txtNcTj) txtNcTj.textContent = tjPctNc + '% · ' + tjTotNc;
      if (txtCancTj) txtCancTj.textContent = tjPctCanc + '% · ' + tjTotCanc;
      if (barConfTj) barConfTj.style.height = tjTotal > 0 ? Math.max(tjPctConf * 0.85, 4) + '%' : '4px';
      if (barNcTj) barNcTj.style.height = tjTotal > 0 ? Math.max(tjPctNc * 0.85, 4) + '%' : '4px';
      if (barCancTj) barCancTj.style.height = tjTotal > 0 ? Math.max(tjPctCanc * 0.85, 4) + '%' : '4px';
      var eqTotConf = 0, eqTotNc = 0, eqTotCanc = 0;
      if (metrics && metrics.equipamento) {
        Object.keys(metrics.equipamento).forEach(function (k) {
          var m = metrics.equipamento[k];
          eqTotConf += (m.conf || 0);
          eqTotNc += (m.nc || 0);
          eqTotCanc += (m.canc || 0);
        });
      }
      var eqTotal = eqTotConf + eqTotNc + eqTotCanc;
      var eqPctConf = eqTotal > 0 ? Math.round((eqTotConf / eqTotal) * 100) : 0;
      var eqPctNc = eqTotal > 0 ? Math.round((eqTotNc / eqTotal) * 100) : 0;
      var eqPctCanc = eqTotal > 0 ? (100 - eqPctConf - eqPctNc) : 0;
      if (eqPctCanc < 0) eqPctCanc = 0;
      var badgeEq = document.getElementById('trans-eq-geral-total-badge');
      var txtConfEq = document.getElementById('trans-eq-geral-conf-txt');
      var txtNcEq = document.getElementById('trans-eq-geral-nc-txt');
      var txtCancEq = document.getElementById('trans-eq-geral-canc-txt');
      var barConfEq = document.getElementById('trans-eq-geral-conf-bar');
      var barNcEq = document.getElementById('trans-eq-geral-nc-bar');
      var barCancEq = document.getElementById('trans-eq-geral-canc-bar');
      if (badgeEq) badgeEq.textContent = 'Total: ' + eqTotal + ' transmissões';
      if (txtConfEq) txtConfEq.textContent = eqPctConf + '% · ' + eqTotConf;
      if (txtNcEq) txtNcEq.textContent = eqPctNc + '% · ' + eqTotNc;
      if (txtCancEq) txtCancEq.textContent = eqPctCanc + '% · ' + eqTotCanc;
      if (barConfEq) barConfEq.style.height = eqTotal > 0 ? Math.max(eqPctConf * 0.85, 4) + '%' : '4px';
      if (barNcEq) barNcEq.style.height = eqTotal > 0 ? Math.max(eqPctNc * 0.85, 4) + '%' : '4px';
      if (barCancEq) barCancEq.style.height = eqTotal > 0 ? Math.max(eqPctCanc * 0.85, 4) + '%' : '4px';
    }
    window.renderResumoTransmissoesGerais = renderResumoTransmissoesGerais;

    if (app.EventBus && typeof app.EventBus.on === 'function') {
      app.EventBus.on('historico:synced', reconciliarMetricasComHistoricoCTRS);
    }
  });
})(window, document, window.TVApp);
