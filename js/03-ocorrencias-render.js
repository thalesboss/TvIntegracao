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
  });
})(window, document, window.TVApp);
