(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('ocorrencias-render', function (app) {
    var Security       = app.Security;
    var Markers        = app.Markers;
    var Session        = app.Session;
    var Utils          = app.Utils;
    var escapeHTML     = Security.escapeHTML;
    var escapeJSString = Security.escapeJSString;
    var sanitizeIdAttr = Security.sanitizeIdAttr;

    var prioLine              = Utils.prioLine;
    var tagClass              = Utils.tagClass;
    var isOcorrenciaVencida   = Utils.isOcorrenciaVencida;
    var isOcorrenciaNova      = Utils.isOcorrenciaNova;
    var formatarTempoEmAberto = Utils.formatarTempoEmAberto;
    var formatDataRelativa    = Utils.formatDataRelativa;
    var agruparPorDias        = Utils.agruparPorDias;
    var renderSecoesComCards  = Utils.renderSecoesComCards;

    var filtroOcorrenciasAtivo = 'todas';
    window.setFiltroOcorrenciasAtivo = function (val) {
      filtroOcorrenciasAtivo = val || 'todas';
    };

    function renderCards() {
      var container = document.getElementById('oc-list');
      if (!container) return;
      var lista = window.getAbertas();
      if (filtroOcorrenciasAtivo === 'alta') {
        lista = lista.filter(function (o) { return (o.prio || '').toLowerCase() === 'alta'; });
      } else if (filtroOcorrenciasAtivo === 'media') {
        lista = lista.filter(function (o) { return (o.prio || '').toLowerCase() === 'média' || (o.prio || '').toLowerCase() === 'media'; });
      } else if (filtroOcorrenciasAtivo === 'baixa') {
        lista = lista.filter(function (o) { return (o.prio || '').toLowerCase() === 'baixa'; });
      } else if (filtroOcorrenciasAtivo === 'atrasadas') {
        lista = lista.filter(function (o) { return isOcorrenciaVencida(o); });
      }
      if (lista.length === 0) {
        container.innerHTML =
          '<p style="color:var(--muted);font-size:13px;text-align:center;padding:28px 0;">' +
          'Nenhuma ocorrência encontrada para o filtro selecionado.</p>';
        if (app.UI) app.UI.refreshIcons(container);
        return;
      }
      var secoes = agruparPorDias(lista, function (oc) { return oc.criado || oc.dataCriacao; });

      function renderCardHTML(oc) {
        var isVencida = isOcorrenciaVencida(oc);
        var isParcial = (oc.resolucao && oc.resolucao.statusRes === 'Parcialmente resolvido') || (oc.tags || []).indexOf('Parcialmente Resolvida') !== -1;
        var isNova = isOcorrenciaNova(oc);
        var tagsHTML = '<span class="tag ' + tagClass(oc.prio) + '">' + escapeHTML(oc.prio || 'Média') + '</span>';
        if (oc.mine) {
          tagsHTML += '<span class="tag" style="background:#EEF2FF;color:#4F46E5;border:1px solid #C7D2FE;font-weight:600;"><i data-lucide="user-check" style="width:11px;height:11px;stroke-width:2.5;margin-right:3px;"></i>Atribuída a você</span>';
        }
        if (isParcial) {
          tagsHTML += '<span class="tag" style="background:#FFFBEB;color:#D97706;border:1px solid #FDE68A;font-weight:600;">Parcialmente Resolvida</span>';
        }
        if (isVencida) {
          tagsHTML += '<span class="tag" style="background:#FEF2F2;color:#DC2626;border:1px solid #FECACA;font-weight:600;"><i data-lucide="alert-circle" style="width:11px;height:11px;stroke-width:2.5;margin-right:3px;"></i>Atrasada</span>';
        }
        if (isNova) {
          tagsHTML += '<span class="tag" style="background:#F8FAFC;color:#475569;border:1px solid #E2E8F0;font-weight:600;">Nova</span>';
        }
        var tempoAberto = formatarTempoEmAberto(oc);
        if (tempoAberto) {
          tagsHTML += '<span class="tag" style="background:' + tempoAberto.bg + ';color:' + tempoAberto.color + ';border:1px solid ' + tempoAberto.border + ';font-weight:700;display:inline-flex;align-items:center;gap:3px;"><i data-lucide="hourglass" style="width:10.5px;height:10.5px;stroke-width:2.3;"></i>' + escapeHTML(tempoAberto.label) + '</span>';
        }
        (oc.tags || []).forEach(function (t) {
          if (t === 'Reincidente') {
            tagsHTML += '<span class="tag tag-r" style="font-weight:700;display:inline-flex;align-items:center;gap:3px;"><i data-lucide="rotate-ccw" style="width:11px;height:11px;stroke-width:2.4;"></i>Reincidente</span>';
          } else if (t !== 'Nova' && t !== 'Atrasada' && t !== 'Turno anterior' && t !== 'Parcialmente Resolvida' && t !== 'Só para você' && t !== 'Dia Anterior' && t !== 'Em Observação' && t !== 'Arquivada') {
            tagsHTML += '<span class="tag tag-y">' + escapeHTML(t) + '</span>';
          }
        });
        var respExibido = typeof window.formatarAtribuicaoResp === 'function' ? window.formatarAtribuicaoResp(oc.resp) : (oc.resp || 'Equipe do Turno (Todos)');
        var respIco  = (respExibido === 'Equipe do Turno (Todos)' || oc.resp === 'Todos do turno') ? 'users' : 'user';
        var criadorNome = typeof window.obterCriadorOcorrencia === 'function' ? window.obterCriadorOcorrencia(oc) : (oc.criadoPor || Session.getUserName());
        var criadorH = '<span class="oc-meta-item" title="Criado pelo operador conectado"><i data-lucide="user-check" style="width:12px;height:12px;stroke-width:2;color:var(--blue);"></i>Criado por: <strong style="color:var(--txt);font-weight:600;">' + escapeHTML(criadorNome) + '</strong></span>';
        var timeRel  = formatDataRelativa(oc.criado || oc.dataCriacao);
        var timeH    = timeRel ? '<span class="oc-meta-item" style="color:var(--muted);"><i data-lucide="clock" style="width:11.5px;height:11.5px;stroke-width:2;color:var(--dim);"></i>' + escapeHTML(timeRel) + '</span>' : '';
        var prazoH   = '';
        if (oc.prazo) {
          prazoH = isVencida
            ? '<span class="oc-meta-item" style="color:#DC2626;font-weight:600;"><i data-lucide="timer" style="width:12px;height:12px;stroke-width:2.5;color:#DC2626;"></i>Prazo: ' + escapeHTML(oc.prazo) + ' (Expirado)</span>'
            : '<span class="oc-meta-item"><i data-lucide="timer" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i>Prazo: ' + escapeHTML(oc.prazo) + '</span>';
        }
        var localH   = oc.local ? '<span class="oc-meta-item"><i data-lucide="map-pin" style="width:11.5px;height:11.5px;stroke-width:2;color:var(--dim);"></i>' + escapeHTML(oc.local) + '</span>' : '';
        var cardClasses = 'oc-card';
        if (isVencida) cardClasses += ' vencida';
        else if (isParcial) cardClasses += ' parcialmente-resolvida';
        else if (oc.mine) cardClasses += ' mine';
        var safeId = sanitizeIdAttr(oc.id);
        var safeJsId = escapeJSString(safeId);
        var cleanDesc = Markers.strip(oc.desc || '');
        return (
          '<article class="' + cardClasses + '" data-id="' + safeId + '" tabindex="0" role="button" onclick="verDetalhesOcorrencia(\'' + safeJsId + '\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();verDetalhesOcorrencia(\'' + safeJsId + '\');}" style="margin-bottom:10px;" title="Clique para ver detalhes">' +
            '<div class="prio-line ' + prioLine(oc.prio) + '"></div>' +
            '<div class="oc-body">' +
              '<div class="oc-header"><h3>' + escapeHTML(oc.titulo || 'Sem título') + '</h3>' + tagsHTML + '</div>' +
              '<p class="oc-desc">' + (typeof window.formatarTextoComLinks === 'function' ? window.formatarTextoComLinks(cleanDesc, true) : escapeHTML(cleanDesc)) + '</p>' +
              ((oc.link || (oc.resolucao && oc.resolucao.link)) && typeof window.renderBotaoLinkExterno === 'function'
                ? '<div style="margin-top:4px;margin-bottom:6px;">' + window.renderBotaoLinkExterno(oc.link || (oc.resolucao && oc.resolucao.link), null, true) + '</div>'
                : '') +
              ((oc.htmlRelatorio || oc.dadosCTRS || (oc.desc && String(oc.desc).indexOf('<!--CTRS_JSON:') !== -1) || (oc.tags && oc.tags.indexOf('Relatório TV') !== -1))
                ? '<div style="margin-top:6px;padding:5px 10px;background:#EFF6FF;border:1px solid #BFDBFE;border-left:3px solid #0071E3;border-radius:6px;font-size:11px;color:#1E3A8A;display:inline-flex;align-items:center;gap:6px;font-weight:700;"><i data-lucide="file-text" style="width:12px;height:12px;color:#0071E3;"></i> Contém Preview do Relatório CTRS na Descrição — Clique para visualizar</div>'
                : '') +
              '<div class="oc-meta">' +
                criadorH +
                '<span class="oc-meta-item" title="Atribuído para"><i data-lucide="' + respIco + '" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i>' + escapeHTML(respExibido) + '</span>' +
                timeH + prazoH + localH +
              '</div>' +
            '</div>' +
            '<div class="oc-actions" onclick="event.stopPropagation();">' +
              '<button class="btn-card-action btn-card-resolve" onclick="event.stopPropagation(); abrirResolver(\'' + safeJsId + '\')" title="Resolver ocorrência">' +
                '<i data-lucide="check-circle-2" style="width:13px;height:13px;stroke-width:2.2;"></i> Resolver' +
              '</button>' +
            '</div>' +
          '</article>'
        );
      }

      container.innerHTML = renderSecoesComCards(secoes, renderCardHTML);
      if (app.UI) app.UI.refreshIcons(container);
    }
    window.renderCards = renderCards;

    function renderAside(containerId) {
      var container = document.getElementById(containerId);
      if (!container) return;
      var abertas    = window.getAbertas();
      var resolvidas = window.getResolvidas();
      var abertasHTML = '';
      if (abertas.length === 0) {
        abertasHTML = '<p style="font-size:11.5px;color:var(--muted);padding:8px 0;">Nenhuma ocorrência ativa.</p>';
      } else {
        abertasHTML = abertas.map(function (oc) {
          var dotClass = oc.prio === 'Alta' ? 'md-r' : oc.prio === 'Média' ? 'md-y' : 'md-g';
          var tagsPrio = '<span class="tag ' + tagClass(oc.prio) + '">' + escapeHTML(oc.prio || 'Média') + '</span>';
          if (isOcorrenciaNova(oc)) tagsPrio += '<span class="tag tag-y">Nova</span>';
          (oc.tags || []).forEach(function (t) {
            if (t !== 'Nova' && t !== 'Atrasada' && t !== 'Turno anterior' && t !== 'Parcialmente Resolvida' && t !== 'Dia Anterior') {
              tagsPrio += '<span class="tag tag-y">' + escapeHTML(t) + '</span>';
            }
          });
          if (oc.mine) tagsPrio += '<span class="tag" style="background:#EEF2FF;color:#4F46E5;border:1px solid #C7D2FE;font-weight:600;">Atribuída a você</span>';
          var meta = escapeHTML(oc.resp || 'Todos do turno');
          if (oc.prazo) meta += ' · ' + escapeHTML(oc.prazo);
          if (oc.local) meta += ' · ' + escapeHTML(oc.local);
          var safeOcId = escapeJSString(sanitizeIdAttr(oc.id));
          return (
            '<div class="mini-oc' + (oc.mine ? ' mine' : '') + '" onclick="abrirResolver(\'' + safeOcId + '\')">' +
              '<div class="mini-top"><div class="mini-dot ' + dotClass + '"></div>' +
              '<div class="mini-title">' + escapeHTML(oc.titulo || 'Ocorrência') + '</div></div>' +
              '<div style="margin-bottom:3px;">' + tagsPrio + '</div>' +
              '<div class="mini-info">' + meta + '</div>' +
            '</div>'
          );
        }).join('');
      }
      var resolvidasHTML = '';
      if (resolvidas.length > 0) {
        resolvidasHTML =
          '<div class="aside-divider"></div>' +
          '<div class="aside-lbl">Resolvidas (' + resolvidas.length + ')</div>' +
          resolvidas.slice(0, 5).map(function (oc) {
            var statusLabel = oc.resolucao ? oc.resolucao.statusRes : 'Resolvido';
            return (
              '<div class="resolved-item">' +
                '<div class="ri-title">' + escapeHTML(oc.titulo || '') + '</div>' +
                '<div class="ri-meta">' + escapeHTML(statusLabel) + ' · ' + escapeHTML(oc.resp || 'Todos do turno') + '</div>' +
              '</div>'
            );
          }).join('');
      }
      container.innerHTML =
        '<div class="aside-lbl">Ocorrências (' + abertas.length + ')</div>' +
        abertasHTML +
        resolvidasHTML;
    }
    window.renderAside = renderAside;

    /* ─── Passagem de Plantão em 1 Clique (Resumo do Turno · Cópia + PDF) ─── */
    function pertencePracaPassagem(itemPraca, pracaAtiva) {
      var isUdi = String(pracaAtiva || '').indexOf('Uber') !== -1;
      var p = String(itemPraca || '').trim();
      if (isUdi) return p.indexOf('Uber') !== -1;
      return !p || p.indexOf('Juiz') !== -1;
    }

    function obterTimestampItemPassagem(val) {
      if (!val) return 0;
      if (typeof val === 'number') return val;
      if (typeof Utils.parseDataSegura === 'function') {
        var d = Utils.parseDataSegura(val);
        return d ? d.getTime() : 0;
      }
      var dt = new Date(val);
      return isNaN(dt.getTime()) ? 0 : dt.getTime();
    }

    function labelStatusEquipamentoPassagem(st) {
      var s = String(st || '').toLowerCase();
      if (s === 'fora_do_ar' || s === 'indisponivel') return 'Fora do Ar';
      if (s === 'atencao') return 'Com Ocorrência';
      if (s === 'observacao') return 'Em Observação';
      if (s === 'manutencao' || s === 'em_manutencao') return 'Em Manutenção';
      if (s === 'rma') return 'Em RMA / Assistência';
      if (s === 'externa' || s === 'emprestado' || s === 'em_campo') return 'Em Externa (Check-out)';
      return st || 'Atenção';
    }

    function obterTimestampResolucaoPassagem(oc) {
      if (!oc) return 0;
      return obterTimestampItemPassagem(
        (oc.resolucao && (oc.resolucao.data || oc.resolucao.resolvidoEm)) ||
        oc.ultimaEdicaoEm || oc.atualizadoEm || oc.criado
      );
    }

    function coletarDadosPassagemPlantao() {
      var praca = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : Session.getPracaAtual();
      var operador = Session.getUserName();
      var agora = Date.now();
      var selJanela = document.getElementById('pp-janela-horas');
      var janelaHoras = selJanela ? (parseInt(selJanela.value, 10) || 12) : 12;
      var corteMs = agora - (janelaHoras * 3600 * 1000);

      var todasOc = Array.isArray(app.Store.ocorrencias) ? app.Store.ocorrencias : [];
      var abertas = todasOc.filter(function (oc) {
        return oc && oc.status === 'aberta' && pertencePracaPassagem(oc.praca, praca);
      }).sort(function (a, b) {
        var pa = String(a.prio || '').toLowerCase() === 'alta' ? 0 : (isOcorrenciaVencida(a) ? 1 : 2);
        var pb = String(b.prio || '').toLowerCase() === 'alta' ? 0 : (isOcorrenciaVencida(b) ? 1 : 2);
        if (pa !== pb) return pa - pb;
        return obterTimestampItemPassagem(b.criado) - obterTimestampItemPassagem(a.criado);
      });

      var resolvidas = todasOc.filter(function (oc) {
        if (!oc || oc.status !== 'resolvida' || !pertencePracaPassagem(oc.praca, praca)) return false;
        return obterTimestampResolucaoPassagem(oc) >= corteMs;
      }).sort(function (a, b) {
        return obterTimestampResolucaoPassagem(b) - obterTimestampResolucaoPassagem(a);
      });

      var emObservacao = todasOc.filter(function (oc) {
        return oc && (oc.status === 'arquivada' || oc.status === 'observacao') && pertencePracaPassagem(oc.praca, praca);
      });

      var checklistTodos = Array.isArray(app.Store.checklistItems) ? app.Store.checklistItems : [];
      var checklistPendentes = checklistTodos.filter(function (it) {
        return it && !it.concluido && (!it.praca || pertencePracaPassagem(it.praca, praca));
      });

      var eqTodos = Array.isArray(app.Store.catalogoEquipamentos) ? app.Store.catalogoEquipamentos : [];
      var eqComOcAberta = {};
      var eqComOcObs = {};
      abertas.forEach(function (oc) {
        if (oc.equipamento_id) eqComOcAberta['id:' + oc.equipamento_id] = true;
        if (oc.equipamento) eqComOcAberta['nm:' + String(oc.equipamento).trim().toUpperCase()] = true;
      });
      emObservacao.forEach(function (oc) {
        if (oc.equipamento_id) eqComOcObs['id:' + oc.equipamento_id] = true;
        if (oc.equipamento) eqComOcObs['nm:' + String(oc.equipamento).trim().toUpperCase()] = true;
      });

      var eqAtencao = [];
      eqTodos.forEach(function (eq) {
        if (!eq || !pertencePracaPassagem(eq.praca, praca)) return;
        var st = String(eq.status_operacional || 'operacional').toLowerCase();
        /* Ignora itens na lixeira, baixados e reservas/backups inativos */
        if (st === 'lixeira' || st === 'baixado' || st === 'backup' || st === 'reserva') return;
        var temOcAberta = Boolean((eq.id && eqComOcAberta['id:' + eq.id]) || (eq.nome && eqComOcAberta['nm:' + String(eq.nome).trim().toUpperCase()]));
        var temOcObs = Boolean((eq.id && eqComOcObs['id:' + eq.id]) || (eq.nome && eqComOcObs['nm:' + String(eq.nome).trim().toUpperCase()]));
        var emExterna = Boolean(eq.custodia_atual && eq.custodia_atual.responsavel);
        var stEfetivo = st;
        if (st === 'operacional' || st === 'ativo') {
          if (temOcAberta) stEfetivo = 'atencao';
          else if (emExterna) stEfetivo = 'externa';
          else if (temOcObs) stEfetivo = 'observacao';
          else return;
        }
        eqAtencao.push(Object.assign({}, eq, { _statusEfetivoPassagem: stEfetivo }));
      });

      var recadoEl = document.getElementById('pp-recado-manual');
      var recado = recadoEl ? recadoEl.value.trim() : '';
      var dataHoraStr = typeof Utils.formatDataHoraLocal === 'function'
        ? Utils.formatDataHoraLocal(new Date(agora))
        : new Date(agora).toLocaleString('pt-BR');

      return {
        praca: praca,
        operador: operador,
        dataHoraStr: dataHoraStr,
        janelaHoras: janelaHoras,
        abertas: abertas,
        abertasCriticas: abertas.filter(function (o) { return String(o.prio || '').toLowerCase() === 'alta' || isOcorrenciaVencida(o); }).length,
        emObservacao: emObservacao,
        resolvidas: resolvidas,
        checklistPendentes: checklistPendentes,
        eqAtencao: eqAtencao,
        recado: recado
      };
    }

    function renderConteudoPassagemPlantao() {
      var d = coletarDadosPassagemPlantao();
      var titleEl = document.getElementById('pp-modal-title');
      var subEl   = document.getElementById('pp-modal-subtitle');
      var metaEl  = document.getElementById('pp-meta-info');
      var kpiEl   = document.getElementById('pp-kpi-grid');
      var secEl   = document.getElementById('pp-secoes-preview');

      if (titleEl) titleEl.textContent = 'Passagem de Plantão — ' + d.praca;
      if (subEl)   subEl.textContent   = 'Selecione seu turno e confira o resumo completo de ' + d.praca + ' antes de iniciar';
      if (metaEl)  metaEl.textContent  = 'Operador: ' + d.operador + ' · Atualizado em ' + d.dataHoraStr;

      if (kpiEl) {
        var abCor = d.abertas.length > 0 ? '#DC2626' : '#15803D';
        var abBg  = d.abertas.length > 0 ? '#FEF2F2' : '#F0FDF4';
        var ckCor = d.checklistPendentes.length > 0 ? '#B45309' : '#475569';
        var ckBg  = d.checklistPendentes.length > 0 ? '#FFFBEB' : '#F1F5F9';
        var eqCor = d.eqAtencao.length > 0 ? '#C2410C' : '#475569';
        var eqBg  = d.eqAtencao.length > 0 ? '#FFF7ED' : '#F1F5F9';
        var critLbl = d.abertasCriticas > 0 ? (' · ' + d.abertasCriticas + (d.abertasCriticas === 1 ? ' crítica' : ' críticas')) : '';
        kpiEl.innerHTML =
          '<div class="pp-kpi-card">' +
            '<div class="pp-kpi-top">' +
              '<div class="pp-kpi-num" style="color:' + abCor + ';">' + d.abertas.length + '</div>' +
              '<div class="pp-kpi-ico" style="background:' + abBg + ';color:' + abCor + ';"><i data-lucide="alert-circle" style="width:14px;height:14px;"></i></div>' +
            '</div>' +
            '<div class="pp-kpi-lbl">Ocorrências Abertas' + critLbl + '</div>' +
          '</div>' +
          '<div class="pp-kpi-card">' +
            '<div class="pp-kpi-top">' +
              '<div class="pp-kpi-num" style="color:#15803D;">' + d.resolvidas.length + '</div>' +
              '<div class="pp-kpi-ico" style="background:#F0FDF4;color:#15803D;"><i data-lucide="check-circle-2" style="width:14px;height:14px;"></i></div>' +
            '</div>' +
            '<div class="pp-kpi-lbl">Resolvidas (' + d.janelaHoras + 'h)</div>' +
          '</div>' +
          '<div class="pp-kpi-card">' +
            '<div class="pp-kpi-top">' +
              '<div class="pp-kpi-num" style="color:' + ckCor + ';">' + d.checklistPendentes.length + '</div>' +
              '<div class="pp-kpi-ico" style="background:' + ckBg + ';color:' + ckCor + ';"><i data-lucide="list-checks" style="width:14px;height:14px;"></i></div>' +
            '</div>' +
            '<div class="pp-kpi-lbl">Rotinas Pendentes</div>' +
          '</div>' +
          '<div class="pp-kpi-card">' +
            '<div class="pp-kpi-top">' +
              '<div class="pp-kpi-num" style="color:' + eqCor + ';">' + d.eqAtencao.length + '</div>' +
              '<div class="pp-kpi-ico" style="background:' + eqBg + ';color:' + eqCor + ';"><i data-lucide="cpu" style="width:14px;height:14px;"></i></div>' +
            '</div>' +
            '<div class="pp-kpi-lbl">Equip. em Atenção</div>' +
          '</div>';
      }

      if (secEl) {
        var htmlAbertas = d.abertas.length === 0
          ? '<div class="pp-empty-ok"><i data-lucide="check-circle-2" style="width:14px;height:14px;"></i><span>Nenhuma ocorrência em aberto nesta praça.</span></div>'
          : d.abertas.map(function (oc) {
              var descLimpa = Markers.strip(oc.desc || '').trim();
              var prioLower = String(oc.prio || 'Média').toLowerCase();
              var atras = isOcorrenciaVencida(oc);
              var isCrit = (prioLower === 'alta' || atras);
              var accent = isCrit ? '#EF4444' : (prioLower === 'baixa' ? '#22C55E' : '#F59E0B');
              var pillBg = isCrit ? '#FEE2E2' : (prioLower === 'baixa' ? '#DCFCE7' : '#FEF3C7');
              var pillCor = isCrit ? '#B91C1C' : (prioLower === 'baixa' ? '#15803D' : '#B45309');
              var badgeTxt = escapeHTML(oc.prio || 'Média') + (atras ? ' · Atrasada' : '');
              return (
                '<div class="pp-item-row" style="--pp-accent:' + accent + ';">' +
                  '<div class="pp-item-head">' +
                    '<div class="pp-item-title">' + escapeHTML(oc.titulo || 'Ocorrência') + '</div>' +
                    '<span class="pp-item-pill" style="background:' + pillBg + ';color:' + pillCor + ';">' + badgeTxt + '</span>' +
                  '</div>' +
                  '<div class="pp-item-meta">Resp.: ' + escapeHTML(oc.resp || 'Equipe do Turno') + (oc.local ? (' · Local: ' + escapeHTML(oc.local)) : '') + (oc.prazo ? (' · Prazo: ' + escapeHTML(oc.prazo)) : '') + '</div>' +
                  (descLimpa ? '<div class="pp-item-desc">' + escapeHTML(descLimpa) + '</div>' : '') +
                '</div>'
              );
            }).join('');

        var htmlObs = '';
        if (d.emObservacao.length > 0) {
          htmlObs =
            '<div class="pp-sec-box" style="border-color:#C7D2FE;">' +
              '<div class="pp-sec-title">' +
                '<span class="pp-sec-title-left"><span class="pp-sec-ico" style="background:#EEF2FF;color:#4F46E5;"><i data-lucide="eye" style="width:13px;height:13px;"></i></span><span>Em Observação (validar neste turno)</span></span>' +
                '<span class="pp-sec-count" style="background:#EEF2FF;color:#4338CA;">' + d.emObservacao.length + '</span>' +
              '</div>' +
              d.emObservacao.slice(0, 8).map(function (oc) {
                return (
                  '<div class="pp-item-row" style="--pp-accent:#6366F1;">' +
                    '<div class="pp-item-head">' +
                      '<div class="pp-item-title">' + escapeHTML(oc.titulo || 'Ocorrência') + '</div>' +
                      '<span class="pp-item-pill" style="background:#EEF2FF;color:#4338CA;">Observação</span>' +
                    '</div>' +
                    '<div class="pp-item-meta">' + escapeHTML(oc.equipamento || oc.local || oc.cat || 'Sistema') + ' · Em acompanhamento</div>' +
                  '</div>'
                );
              }).join('') +
            '</div>';
        }

        var htmlResolvidas = d.resolvidas.length === 0
          ? '<div style="font-size:12px;color:var(--muted);padding:2px 2px;">Nenhuma ocorrência resolvida nas últimas ' + d.janelaHoras + 'h.</div>'
          : d.resolvidas.slice(0, 12).map(function (oc) {
              var resTxtRaw = (oc.resolucao && (oc.resolucao.descRes || oc.resolucao.descricao)) || '';
              var resTxt = Markers.strip(resTxtRaw).trim();
              var por = (oc.resolucao && oc.resolucao.resolvidoPor) || oc.resp || 'Equipe';
              return (
                '<div class="pp-item-row" style="--pp-accent:#22C55E;">' +
                  '<div class="pp-item-head">' +
                    '<div class="pp-item-title">' + escapeHTML(oc.titulo || 'Ocorrência') + '</div>' +
                    '<span class="pp-item-pill" style="background:#DCFCE7;color:#15803D;">Resolvida</span>' +
                  '</div>' +
                  '<div class="pp-item-meta">Por: ' + escapeHTML(por) + '</div>' +
                  (resTxt ? '<div class="pp-item-desc">' + escapeHTML(resTxt) + '</div>' : '') +
                '</div>'
              );
            }).join('');

        var htmlChecklist = d.checklistPendentes.length === 0
          ? '<div class="pp-empty-ok"><i data-lucide="check-circle-2" style="width:14px;height:14px;"></i><span>Todas as rotinas do checklist estão concluídas.</span></div>'
          : d.checklistPendentes.slice(0, 12).map(function (it) {
              return (
                '<div class="pp-item-row" style="--pp-accent:#F59E0B;">' +
                  '<div class="pp-item-head" style="margin-bottom:0;">' +
                    '<div class="pp-item-title" style="font-weight:600;">' + escapeHTML(it.texto || it.titulo || 'Rotina') + '</div>' +
                    (it.categoria ? ('<span class="pp-item-pill" style="background:#FEF3C7;color:#B45309;">' + escapeHTML(it.categoria) + '</span>') : '') +
                  '</div>' +
                '</div>'
              );
            }).join('');

        var htmlEq = d.eqAtencao.length === 0
          ? '<div class="pp-empty-ok"><i data-lucide="check-circle-2" style="width:14px;height:14px;"></i><span>Todos os equipamentos cadastrados estão operacionais.</span></div>'
          : d.eqAtencao.map(function (eq) {
              return (
                '<div class="pp-item-row" style="--pp-accent:#EA580C;">' +
                  '<div class="pp-item-head">' +
                    '<div class="pp-item-title">' + escapeHTML(eq.nome || 'Equipamento') + '</div>' +
                    '<span class="pp-item-pill" style="background:#FFEDD5;color:#C2410C;">' + escapeHTML(labelStatusEquipamentoPassagem(eq._statusEfetivoPassagem || eq.status_operacional)) + '</span>' +
                  '</div>' +
                  '<div class="pp-item-meta">' + escapeHTML(eq.setor_local || eq.categoria || 'Equipamento técnico') + '</div>' +
                  (eq.obs_tecnicas ? '<div class="pp-item-desc">' + escapeHTML(String(eq.obs_tecnicas).trim()) + '</div>' : '') +
                '</div>'
              );
            }).join('');

        secEl.innerHTML =
          '<div class="pp-sec-box">' +
            '<div class="pp-sec-title">' +
              '<span class="pp-sec-title-left"><span class="pp-sec-ico" style="background:#FEF2F2;color:#DC2626;"><i data-lucide="alert-circle" style="width:13px;height:13px;"></i></span><span>Ocorrências em Aberto</span></span>' +
              '<span class="pp-sec-count">' + d.abertas.length + '</span>' +
            '</div>' + htmlAbertas +
          '</div>' +
          htmlObs +
          '<div class="pp-sec-box">' +
            '<div class="pp-sec-title">' +
              '<span class="pp-sec-title-left"><span class="pp-sec-ico" style="background:#FFF7ED;color:#C2410C;"><i data-lucide="cpu" style="width:13px;height:13px;"></i></span><span>Equipamentos em Atenção / Manutenção</span></span>' +
              '<span class="pp-sec-count">' + d.eqAtencao.length + '</span>' +
            '</div>' + htmlEq +
          '</div>' +
          '<div class="pp-sec-box">' +
            '<div class="pp-sec-title">' +
              '<span class="pp-sec-title-left"><span class="pp-sec-ico" style="background:#FFFBEB;color:#B45309;"><i data-lucide="list-checks" style="width:13px;height:13px;"></i></span><span>Rotinas Pendentes do Checklist</span></span>' +
              '<span class="pp-sec-count">' + d.checklistPendentes.length + '</span>' +
            '</div>' + htmlChecklist +
          '</div>' +
          '<div class="pp-sec-box">' +
            '<div class="pp-sec-title">' +
              '<span class="pp-sec-title-left"><span class="pp-sec-ico" style="background:#F0FDF4;color:#15803D;"><i data-lucide="check-circle-2" style="width:13px;height:13px;"></i></span><span>Resolvidas nas últimas ' + d.janelaHoras + 'h</span></span>' +
              '<span class="pp-sec-count">' + d.resolvidas.length + '</span>' +
            '</div>' + htmlResolvidas +
          '</div>';
      }
      if (app.UI) app.UI.refreshIcons(document.getElementById('popup-entrada'));
    }
    window.renderConteudoPassagemPlantao = renderConteudoPassagemPlantao;

    function abrirModalPassagemPlantao() {
      renderConteudoPassagemPlantao();
      if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-entrada');
      if (app.UI) app.UI.refreshIcons(document.getElementById('popup-entrada'));
    }
    window.abrirModalPassagemPlantao = abrirModalPassagemPlantao;

    if (app.EventBus && typeof app.EventBus.on === 'function') {
      app.EventBus.on('popup:opened', function (ev) {
        if (ev && ev.id === 'popup-entrada') {
          renderConteudoPassagemPlantao();
          if (app.UI) app.UI.refreshIcons(document.getElementById('popup-entrada'));
        }
      });
    }

    function copiarPassagemPlantaoTexto() {
      var d = coletarDadosPassagemPlantao();
      var linhas = [
        '*PASSAGEM DE PLANTÃO — TV INTEGRAÇÃO (' + d.praca.toUpperCase() + ')*',
        '📅 ' + d.dataHoraStr + ' | 👤 Operador: ' + d.operador,
        '----------------------------------------',
        '🚨 *OCORRÊNCIAS EM ABERTO (' + d.abertas.length + ')*'
      ];
      if (d.abertas.length === 0) {
        linhas.push('• Nenhuma pendência em aberto.');
      } else {
        d.abertas.forEach(function (oc, idx) {
          var atras = isOcorrenciaVencida(oc) ? ' [ATRASADA]' : '';
          var desc = Markers.strip(oc.desc || '').replace(/\s+/g, ' ').slice(0, 140);
          linhas.push((idx + 1) + '. [' + (oc.prio || 'Média') + ']' + atras + ' ' + (oc.titulo || 'Ocorrência') + (oc.local ? (' — ' + oc.local) : '') + ' (Resp.: ' + (oc.resp || 'Equipe') + ')');
          if (desc) linhas.push('   ↳ ' + desc);
        });
      }
      linhas.push('');
      linhas.push('📡 *EQUIPAMENTOS EM ATENÇÃO (' + d.eqAtencao.length + ')*');
      if (d.eqAtencao.length === 0) {
        linhas.push('• Todos os equipamentos operacionais.');
      } else {
        d.eqAtencao.forEach(function (eq) {
          linhas.push('• ' + (eq.nome || 'Equipamento') + ' — ' + labelStatusEquipamentoPassagem(eq._statusEfetivoPassagem || eq.status_operacional) + (eq.setor_local ? (' (' + eq.setor_local + ')') : ''));
        });
      }
      linhas.push('');
      linhas.push('📋 *CHECKLIST PENDENTE (' + d.checklistPendentes.length + ')*');
      if (d.checklistPendentes.length === 0) {
        linhas.push('• Todas as rotinas concluídas.');
      } else {
        d.checklistPendentes.slice(0, 12).forEach(function (it) {
          linhas.push('• [ ] ' + (it.texto || it.titulo || 'Rotina'));
        });
      }
      linhas.push('');
      linhas.push('✅ *RESOLVIDAS NAS ÚLTIMAS ' + d.janelaHoras + 'H (' + d.resolvidas.length + ')*');
      if (d.resolvidas.length === 0) {
        linhas.push('• Nenhuma ocorrência resolvida neste período.');
      } else {
        d.resolvidas.slice(0, 12).forEach(function (oc) {
          var por = (oc.resolucao && oc.resolucao.resolvidoPor) || oc.resp || 'Equipe';
          linhas.push('• ' + (oc.titulo || 'Ocorrência') + ' (Por: ' + por + ')');
        });
      }
      if (d.recado) {
        linhas.push('');
        linhas.push('📝 *RECADO PARA O PRÓXIMO TURNO:*');
        linhas.push(d.recado);
      }

      var textoFinal = linhas.join('\n');
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(textoFinal).then(function () {
          app.notify('Passagem Copiada', 'Resumo do plantão copiado! Cole direto no WhatsApp ou Teams.', 'success');
        }).catch(function () {
          copiarTextoFallbackPassagem(textoFinal);
        });
      } else {
        copiarTextoFallbackPassagem(textoFinal);
      }
    }
    window.copiarPassagemPlantaoTexto = copiarPassagemPlantaoTexto;

    function copiarTextoFallbackPassagem(txt) {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        app.notify('Passagem Copiada', 'Resumo do plantão copiado para a área de transferência.', 'success');
      } catch (e) {
        app.notify('Aviso', 'Não foi possível copiar automaticamente. Use Imprimir / PDF.', 'warning');
      }
    }

    function imprimirPassagemPlantaoPDF() {
      var d = coletarDadosPassagemPlantao();
      var secAbertas = d.abertas.length === 0
        ? '<p class="ok">Nenhuma ocorrência em aberto nesta praça.</p>'
        : d.abertas.map(function (oc) {
            var desc = Markers.strip(oc.desc || '');
            return '<div class="item"><strong>' + escapeHTML(oc.titulo || 'Ocorrência') + '</strong> <span class="badge">' + escapeHTML(oc.prio || 'Média') + (isOcorrenciaVencida(oc) ? ' · ATRASADA' : '') + '</span><div class="meta">Resp.: ' + escapeHTML(oc.resp || 'Equipe') + (oc.local ? (' · Local: ' + escapeHTML(oc.local)) : '') + (oc.prazo ? (' · Prazo: ' + escapeHTML(oc.prazo)) : '') + '</div>' + (desc ? '<div class="desc">' + escapeHTML(desc) + '</div>' : '') + '</div>';
          }).join('');
      var secEq = d.eqAtencao.length === 0
        ? '<p class="ok">Todos os equipamentos cadastrados estão operacionais.</p>'
        : d.eqAtencao.map(function (eq) {
            return '<div class="item"><strong>' + escapeHTML(eq.nome || 'Equipamento') + '</strong> — <span class="badge-warn">' + escapeHTML(labelStatusEquipamentoPassagem(eq._statusEfetivoPassagem || eq.status_operacional)) + '</span><div class="meta">' + escapeHTML(eq.setor_local || eq.categoria || '') + (eq.obs_tecnicas ? (' · ' + escapeHTML(eq.obs_tecnicas)) : '') + '</div></div>';
          }).join('');
      var secCheck = d.checklistPendentes.length === 0
        ? '<p class="ok">Todas as rotinas do checklist estão concluídas.</p>'
        : '<ul>' + d.checklistPendentes.map(function (it) { return '<li>' + escapeHTML(it.texto || it.titulo || 'Rotina') + '</li>'; }).join('') + '</ul>';
      var secRes = d.resolvidas.length === 0
        ? '<p class="muted">Nenhuma ocorrência resolvida nas últimas ' + d.janelaHoras + 'h.</p>'
        : d.resolvidas.map(function (oc) {
            var por = (oc.resolucao && oc.resolucao.resolvidoPor) || oc.resp || 'Equipe';
            var resDescRaw = (oc.resolucao && (oc.resolucao.descRes || oc.resolucao.descricao)) || '';
            var resDesc = Markers.strip(resDescRaw).trim();
            return '<div class="item"><strong>✓ ' + escapeHTML(oc.titulo || 'Ocorrência') + '</strong><div class="meta">Resolvido por: ' + escapeHTML(por) + '</div>' + (resDesc ? '<div class="desc">' + escapeHTML(resDesc) + '</div>' : '') + '</div>';
          }).join('');

      var htmlDoc =
        '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"/><title>Passagem de Plantão — ' + escapeHTML(d.praca) + '</title>' +
        '<style>body{font-family:Segoe UI,Arial,sans-serif;color:#0F172A;margin:24px;background:#fff}header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #1D4ED8;padding-bottom:12px;margin-bottom:18px}h1{margin:0;font-size:20px;color:#0F172A}.sub{font-size:12px;color:#475569;margin-top:4px}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}.kpi{border:1px solid #E2E8F0;border-radius:10px;padding:10px 12px;background:#F8FAFC}.kpi b{display:block;font-size:20px;color:#1D4ED8}.kpi span{font-size:11px;color:#475569}section{margin-bottom:16px;page-break-inside:avoid}h2{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#1E3A8A;border-bottom:1px solid #E2E8F0;padding-bottom:4px;margin:0 0 8px}.item{padding:8px 10px;border:1px solid #E2E8F0;border-radius:8px;margin-bottom:6px;background:#F8FAFC}.meta{font-size:11px;color:#64748B;margin-top:2px}.desc{font-size:12px;color:#334155;margin-top:4px}.badge{font-size:10px;background:#FEE2E2;color:#B91C1C;padding:1px 6px;border-radius:99px;font-weight:700}.badge-warn{font-size:10px;background:#FFEDD5;color:#C2410C;padding:1px 6px;border-radius:99px;font-weight:700}.ok{color:#15803D;font-size:12px;font-weight:600;margin:4px 0}.muted{color:#64748B;font-size:12px;margin:4px 0}.recado{background:#EFF6FF;border:1px solid #BFDBFE;border-radius:8px;padding:10px 12px;font-size:12.5px;white-space:pre-wrap}ul{margin:4px 0 0 18px;font-size:12px;color:#334155}@media print{body{margin:12mm}}</style>' +
        '</head><body>' +
        '<header><div><h1>Passagem de Plantão — TV Integração</h1><div class="sub">Praça: <strong>' + escapeHTML(d.praca) + '</strong> · Operador: <strong>' + escapeHTML(d.operador) + '</strong></div></div><div class="sub">' + escapeHTML(d.dataHoraStr) + '</div></header>' +
        '<div class="kpis">' +
          '<div class="kpi"><b>' + d.abertas.length + '</b><span>Ocorrências Abertas</span></div>' +
          '<div class="kpi"><b>' + d.resolvidas.length + '</b><span>Resolvidas (' + d.janelaHoras + 'h)</span></div>' +
          '<div class="kpi"><b>' + d.checklistPendentes.length + '</b><span>Rotinas Pendentes</span></div>' +
          '<div class="kpi"><b>' + d.eqAtencao.length + '</b><span>Equip. em Atenção</span></div>' +
        '</div>' +
        (d.recado ? '<section><h2>Recado para o Próximo Turno</h2><div class="recado">' + escapeHTML(d.recado) + '</div></section>' : '') +
        '<section><h2>Ocorrências em Aberto (' + d.abertas.length + ')</h2>' + secAbertas + '</section>' +
        '<section><h2>Equipamentos em Atenção / Manutenção (' + d.eqAtencao.length + ')</h2>' + secEq + '</section>' +
        '<section><h2>Pendências do Checklist (' + d.checklistPendentes.length + ')</h2>' + secCheck + '</section>' +
        '<section><h2>Resolvidas nas Últimas ' + d.janelaHoras + 'h (' + d.resolvidas.length + ')</h2>' + secRes + '</section>' +
        '</body></html>';

      Security.openSafePrintWindow(htmlDoc, 300);
    }
    window.imprimirPassagemPlantaoPDF = imprimirPassagemPlantaoPDF;
  });
})(window, document, window.TVApp);
