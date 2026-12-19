(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('session-navigation', function (app) {
    var KEYS           = app.KEYS;
    var Security       = app.Security;
    var Storage        = app.Storage;
    var Session        = app.Session;
    var EventBus       = app.EventBus;
    var escapeHTML     = Security.escapeHTML;
    var escapeJSString = Security.escapeJSString;

    function markDone(id, el) {
      var item = document.getElementById(id);
      if (item && el) item.classList.toggle('done', el.checked);
    }
    window.markDone = markDone;

    function confirmarLogout() {
      var obs = document.getElementById('obs-logout');
      window.fecharPopup('popup-logout');
      if (obs) obs.value = '';
      limparTurnoSessaoAtual();
      /* Limpa completamente todos os dados e permissões da sessão anterior */
      Session.clearUserSession();

      var upEm = document.getElementById('up-email'); if (upEm) upEm.textContent = '—';
      var cfEm = document.getElementById('cfg-email'); if (cfEm) cfEm.value = '';
      var upRl = document.getElementById('up-role'); if (upRl) upRl.textContent = 'Operações';
      var sRl  = document.querySelector('.s-user-role'); if (sRl) sRl.textContent = 'Operações';
      var cfCg = document.getElementById('cfg-cargo'); if (cfCg) cfCg.value = 'Operações';

      if (typeof window.atualizarNomeOperadorUI === 'function') {
        window.atualizarNomeOperadorUI('Operador', false);
      }
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Sessão Encerrada', 'Turno finalizado com sucesso. Identifique o próximo operador.', 'info');
      }
      window.fecharPopup('popup-entrada');
      var identEmail = document.getElementById('ident-operador-email');
      if (identEmail) identEmail.value = '';
      var chaveEstInput = document.getElementById('ident-chave-estacao-input');
      if (chaveEstInput) chaveEstInput.value = '';
      if (typeof window.resetarFluxoEmailIdentificacao === 'function') {
        window.resetarFluxoEmailIdentificacao();
      }
      if (typeof window.atualizarUIIdentificacaoOperador === 'function') {
        window.atualizarUIIdentificacaoOperador();
      }
      window.abrirPopup('popup-identificacao-operador');
      setTimeout(function () {
        if (identEmail && identEmail.offsetParent !== null) identEmail.focus();
      }, 150);
    }
    window.confirmarLogout = confirmarLogout;

    function pad(n) { return n < 10 ? '0' + n : String(n); }

    var TURNOS_OFICIAIS_TV = [
      { id: 'T1',     escala: 'semana',  codigo: '1',   horario: '00:00 ~ 03:00 / 03:15 ~ 06:15', inicioMin: 0,    fimMin: 375,  flexivel: false },
      { id: 'T2',     escala: 'semana',  codigo: '2',   horario: '06:00 ~ 09:00 / 09:15 ~ 12:15', inicioMin: 360,  fimMin: 735,  flexivel: false },
      { id: 'T2_AST', escala: 'semana',  codigo: '2*',  horario: '06:00 ~ 10:00 / 11:00 ~ 13:00', inicioMin: 360,  fimMin: 780,  flexivel: false },
      { id: 'T3_M',   escala: 'semana',  codigo: '3',   horario: '08:00 ~ 11:00 / 11:15 ~ 14:15', inicioMin: 480,  fimMin: 855,  flexivel: false },
      { id: 'T3_T',   escala: 'semana',  codigo: '3',   horario: '11:45 ~ 13:45 / 14:00 ~ 18:00', inicioMin: 705,  fimMin: 1080, flexivel: false },
      { id: 'T4',     escala: 'semana',  codigo: '4',   horario: '17:45 ~ 20:45 / 21:00 ~ 00:00', inicioMin: 1065, fimMin: 1440, flexivel: false },
      { id: 'A1',     escala: 'semana',  codigo: 'A1',  horario: '07:30 ~ 11:00 / 11:15 ~ 13:45', inicioMin: 450,  fimMin: 825,  flexivel: true, inicioPadrao: '07:30', p1Min: 210, intMin: 15, p2Min: 150 },
      { id: 'A2',     escala: 'semana',  codigo: 'A2',  horario: '13:45 ~ 16:45 / 17:00 ~ 20:00', inicioMin: 825,  fimMin: 1200, flexivel: true, inicioPadrao: '13:45', p1Min: 180, intMin: 15, p2Min: 180 },
      { id: 'PL1',    escala: 'plantao', codigo: 'PL1', horario: '00:00 ~ 05:00 / 06:00 ~ 08:00', inicioMin: 0,    fimMin: 480,  flexivel: false },
      { id: 'PL2',    escala: 'plantao', codigo: 'PL2', horario: '08:00 ~ 13:00 / 14:00 ~ 16:00', inicioMin: 480,  fimMin: 960,  flexivel: false },
      { id: 'PL3',    escala: 'plantao', codigo: 'PL3', horario: '16:00 ~ 20:00 / 21:00 ~ 00:00', inicioMin: 960,  fimMin: 1440, flexivel: false },
      { id: 'PA',     escala: 'plantao', codigo: 'PA',  horario: '11:00 ~ 13:30 / 14:30 ~ 20:00', inicioMin: 660,  fimMin: 1200, flexivel: false }
    ];
    var escalaTurnoEntradaAtiva = 'semana';
    var turnoSelecionadoEntradaId = 'T2';
    var horaEntradaFlexPorTurno = { A1: '07:30', A2: '13:45' };
    var turnoAtivoSessao = null;

    function getDateKeyHoje() {
      var d = new Date();
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }
    function ehFimDeSemanaHoje() {
      var dia = new Date().getDay();
      return dia === 0 || dia === 6;
    }
    function minutosParaHHMM(totalMin) {
      var mNorm = ((Math.round(totalMin) % 1440) + 1440) % 1440;
      return pad(Math.floor(mNorm / 60)) + ':' + pad(mNorm % 60);
    }

    function calcularFaixaHorarioFlexivel(turnoObj, horaEntradaStr) {
      if (!turnoObj) return '';
      if (!turnoObj.flexivel) return turnoObj.horario;
      var raw = String(horaEntradaStr || turnoObj.inicioPadrao || '').trim();
      var m = raw.match(/^(\d{1,2}):(\d{2})$/);
      var hh = m ? parseInt(m[1], 10) : parseInt(String(turnoObj.inicioPadrao || '07:30').split(':')[0], 10);
      var mm = m ? parseInt(m[2], 10) : parseInt(String(turnoObj.inicioPadrao || '07:30').split(':')[1], 10);
      if (isNaN(hh) || isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
        return turnoObj.horario;
      }
      var mIni = hh * 60 + mm;
      var mP1Fim = mIni + (turnoObj.p1Min || 210);
      var mP2Ini = mP1Fim + (turnoObj.intMin || 15);
      var mFim = mP2Ini + (turnoObj.p2Min || 150);
      return minutosParaHHMM(mIni) + ' ~ ' + minutosParaHHMM(mP1Fim) + ' / ' + minutosParaHHMM(mP2Ini) + ' ~ ' + minutosParaHHMM(mFim);
    }

    function sugerirTurnoPorEscala(escala) {
      var lista = TURNOS_OFICIAIS_TV.filter(function (t) { return t.escala === escala; });
      if (lista.length === 0) return null;
      var agora = new Date();
      var nowMin = agora.getHours() * 60 + agora.getMinutes();
      var dentro = lista.filter(function (t) { return nowMin >= t.inicioMin && nowMin < t.fimMin; });
      if (dentro.length > 0) {
        dentro.sort(function (a, b) {
          if (!!a.flexivel !== !!b.flexivel) return a.flexivel ? 1 : -1;
          return Math.abs(nowMin - a.inicioMin) - Math.abs(nowMin - b.inicioMin);
        });
        return dentro[0];
      }
      return lista.slice().sort(function (a, b) {
        return Math.abs(nowMin - a.inicioMin) - Math.abs(nowMin - b.inicioMin);
      })[0];
    }

    function atualizarBoxTurnoFlexivel() {
      var boxEl = document.getElementById('entrada-turno-flex-box');
      var inputEl = document.getElementById('entrada-turno-flex-hora');
      var resumoEl = document.getElementById('entrada-turno-flex-resumo');
      if (!boxEl) return;
      var turnoObj = TURNOS_OFICIAIS_TV.find(function (t) { return t.id === turnoSelecionadoEntradaId; });
      if (!turnoObj || !turnoObj.flexivel) {
        boxEl.style.display = 'none';
        return;
      }
      var horaAtual = horaEntradaFlexPorTurno[turnoObj.id] || turnoObj.inicioPadrao || '07:30';
      boxEl.style.display = 'flex';
      if (inputEl && inputEl.value !== horaAtual) inputEl.value = horaAtual;
      if (resumoEl) resumoEl.textContent = calcularFaixaHorarioFlexivel(turnoObj, horaAtual);
    }

    function renderGridTurnosEntrada() {
      var sel = document.getElementById('entrada-turno-select');
      if (!sel) return;
      var lista = TURNOS_OFICIAIS_TV.filter(function (t) { return t.escala === escalaTurnoEntradaAtiva; });
      var atualValido = lista.some(function (t) { return t.id === turnoSelecionadoEntradaId; });
      if (!atualValido) {
        var sug = sugerirTurnoPorEscala(escalaTurnoEntradaAtiva);
        if (sug) turnoSelecionadoEntradaId = sug.id;
      }
      var agora = new Date();
      var nowMin = agora.getHours() * 60 + agora.getMinutes();
      var isPlantao = (escalaTurnoEntradaAtiva === 'plantao');
      sel.innerHTML = lista.map(function (t) {
        var ativo = (t.id === turnoSelecionadoEntradaId);
        var proximo = (nowMin >= (t.inicioMin - 30) && nowMin < t.fimMin);
        var horarioExibir = t.flexivel
          ? calcularFaixaHorarioFlexivel(t, horaEntradaFlexPorTurno[t.id] || t.inicioPadrao)
          : t.horario;
        var prefixo = isPlantao ? 'Plantão ' : 'Turno ';
        var sufixo = t.flexivel ? ' (Horário flexível)' : (proximo ? ' (Horário atual)' : '');
        return '<option value="' + escapeHTML(t.id) + '"' + (ativo ? ' selected' : '') + '>' + escapeHTML(prefixo + t.codigo + ' — ' + horarioExibir + sufixo) + '</option>';
      }).join('');
      if (turnoSelecionadoEntradaId) sel.value = turnoSelecionadoEntradaId;
      sel.style.borderColor = isPlantao ? '#FCA5A5' : 'var(--blue-border)';
      atualizarBoxTurnoFlexivel();
    }

    function atualizarPillsEscalaEntrada() {
      var pillSem = document.getElementById('pill-escala-semana');
      var pillPla = document.getElementById('pill-escala-plantao');
      if (pillSem) pillSem.classList.toggle('on', escalaTurnoEntradaAtiva === 'semana');
      if (pillPla) pillPla.classList.toggle('on', escalaTurnoEntradaAtiva === 'plantao');
      requestAnimationFrame(function () { atualizarTodosGlidersPills(true); });
    }

    function alternarEscalaTurnoEntrada(escala) {
      escalaTurnoEntradaAtiva = (escala === 'plantao') ? 'plantao' : 'semana';
      var atualPertence = TURNOS_OFICIAIS_TV.some(function (t) {
        return t.id === turnoSelecionadoEntradaId && t.escala === escalaTurnoEntradaAtiva;
      });
      if (!atualPertence) {
        var sug = sugerirTurnoPorEscala(escalaTurnoEntradaAtiva);
        if (sug) turnoSelecionadoEntradaId = sug.id;
      }
      atualizarPillsEscalaEntrada();
      renderGridTurnosEntrada();
    }
    window.alternarEscalaTurnoEntrada = alternarEscalaTurnoEntrada;

    function selecionarTurnoEntrada(idTurno) {
      var t = TURNOS_OFICIAIS_TV.find(function (x) { return x.id === idTurno; });
      if (!t) return;
      turnoSelecionadoEntradaId = t.id;
      escalaTurnoEntradaAtiva = t.escala;
      renderGridTurnosEntrada();
    }
    window.selecionarTurnoEntrada = selecionarTurnoEntrada;

    function recalcularHorarioTurnoFlexivel(horaStr) {
      var t = TURNOS_OFICIAIS_TV.find(function (x) { return x.id === turnoSelecionadoEntradaId; });
      if (!t || !t.flexivel) return;
      if (horaStr) horaEntradaFlexPorTurno[t.id] = horaStr;
      var faixa = calcularFaixaHorarioFlexivel(t, horaEntradaFlexPorTurno[t.id] || t.inicioPadrao);
      var resumoEl = document.getElementById('entrada-turno-flex-resumo');
      if (resumoEl) resumoEl.textContent = faixa;
      var selOpt = document.querySelector('#entrada-turno-select option[value="' + Security.sanitizeIdAttr(t.id) + '"]');
      if (selOpt) {
        var prefixo = (t.escala === 'plantao') ? 'Plantão ' : 'Turno ';
        selOpt.textContent = prefixo + t.codigo + ' — ' + faixa + ' (Horário flexível)';
      }
    }
    window.recalcularHorarioTurnoFlexivel = recalcularHorarioTurnoFlexivel;

    function inicializarSeletorTurnoEntrada() {
      var hojeKey = getDateKeyHoje();
      var restaurado = false;
      var obj = Storage.getJSON(KEYS.TURNO_ATIVO, null);
      if (obj && obj.dateKey === hojeKey && obj.id) {
        var tObj = TURNOS_OFICIAIS_TV.find(function (x) { return x.id === obj.id; });
        if (tObj) {
          escalaTurnoEntradaAtiva = tObj.escala;
          turnoSelecionadoEntradaId = tObj.id;
          if (tObj.flexivel && obj.entradaFlex) {
            horaEntradaFlexPorTurno[tObj.id] = obj.entradaFlex;
          }
          restaurado = true;
        }
      }
      if (!restaurado) {
        escalaTurnoEntradaAtiva = ehFimDeSemanaHoje() ? 'plantao' : 'semana';
        var sug = sugerirTurnoPorEscala(escalaTurnoEntradaAtiva);
        if (sug) turnoSelecionadoEntradaId = sug.id;
      }
      atualizarPillsEscalaEntrada();
      renderGridTurnosEntrada();
    }
    window.inicializarSeletorTurnoEntrada = inicializarSeletorTurnoEntrada;

    function atualizarUITurnoAtivo() {
      var upTurno = document.getElementById('up-turno');
      if (!upTurno) return;
      if (!turnoAtivoSessao) {
        upTurno.textContent = 'Não selecionado';
        upTurno.style.color = 'var(--blue)';
        upTurno.removeAttribute('title');
        return;
      }
      var prefixo = turnoAtivoSessao.escala === 'plantao' ? 'Plantão ' : 'Turno ';
      upTurno.textContent = turnoAtivoSessao.horario;
      upTurno.style.color = turnoAtivoSessao.escala === 'plantao' ? '#DC2626' : 'var(--blue)';
      upTurno.setAttribute('title', prefixo + turnoAtivoSessao.codigo + ' (' + turnoAtivoSessao.horario + ')');
    }

    var _sessaoIniciadaMs = Date.now();

    function salvarTurnoSessaoAtual() {
      var tObj = TURNOS_OFICIAIS_TV.find(function (x) { return x.id === turnoSelecionadoEntradaId; }) || sugerirTurnoPorEscala(escalaTurnoEntradaAtiva);
      if (!tObj) return;
      var entradaFlex = tObj.flexivel ? (horaEntradaFlexPorTurno[tObj.id] || tObj.inicioPadrao) : '';
      var horarioFinal = tObj.flexivel ? calcularFaixaHorarioFlexivel(tObj, entradaFlex) : tObj.horario;
      var inicioAnterior = (turnoAtivoSessao && turnoAtivoSessao.dateKey === getDateKeyHoje() && Number(turnoAtivoSessao.iniciadoEm) > 0)
        ? Number(turnoAtivoSessao.iniciadoEm)
        : Date.now();
      turnoAtivoSessao = {
        dateKey: getDateKeyHoje(),
        id: tObj.id,
        escala: tObj.escala,
        codigo: tObj.codigo,
        horario: horarioFinal,
        entradaFlex: entradaFlex,
        iniciadoEm: inicioAnterior
      };
      _sessaoIniciadaMs = inicioAnterior;
      Storage.setJSON(KEYS.TURNO_ATIVO, turnoAtivoSessao);
      atualizarUITurnoAtivo();
    }
    window.salvarTurnoSessaoAtual = salvarTurnoSessaoAtual;

    function limparTurnoSessaoAtual() {
      turnoAtivoSessao = null;
      _sessaoIniciadaMs = Date.now();
      Storage.remove(KEYS.TURNO_ATIVO);
      atualizarUITurnoAtivo();
    }

    function getTempoLogadoStr() {
      var baseMs = (turnoAtivoSessao && Number(turnoAtivoSessao.iniciadoEm) > 0)
        ? Number(turnoAtivoSessao.iniciadoEm)
        : _sessaoIniciadaMs;
      var diffMin = Math.max(1, Math.floor((Date.now() - baseMs) / 60000));
      if (diffMin < 60) return diffMin + ' min';
      var horas = Math.floor(diffMin / 60);
      var mins = diffMin % 60;
      return horas + 'h' + (mins > 0 ? (' ' + mins + 'min') : '');
    }
    window.getTempoLogadoStr = getTempoLogadoStr;

    function obterLabelTurnoAtivoCurto() {
      if (!turnoAtivoSessao) return '';
      var prefixo = turnoAtivoSessao.escala === 'plantao' ? 'Plantão ' : 'Turno ';
      return prefixo + turnoAtivoSessao.codigo + ' (' + turnoAtivoSessao.horario + ')';
    }
    window.obterLabelTurnoAtivoCurto = obterLabelTurnoAtivoCurto;

    function abrirSeletorTurnoRapido() {
      var popover = document.getElementById('user-popover');
      if (popover) popover.setAttribute('hidden', '');
      var chk = document.getElementById('chk-entrada');
      if (chk) {
        chk.checked = true;
        if (typeof window.toggleBtnIniciarSessao === 'function') window.toggleBtnIniciarSessao(true);
      }
      window.abrirPopup('popup-entrada');
    }
    window.abrirSeletorTurnoRapido = abrirSeletorTurnoRapido;

    (function restoreShiftOnBoot() {
      var parsedTurnoBoot = Storage.getJSON(KEYS.TURNO_ATIVO, null);
      if (parsedTurnoBoot && parsedTurnoBoot.dateKey === getDateKeyHoje() && parsedTurnoBoot.id) {
        turnoAtivoSessao = parsedTurnoBoot;
        atualizarUITurnoAtivo();
      }
    })();

    function toggleUserPopover(e) {
      if (e) e.stopPropagation();
      var popover = document.getElementById('user-popover');
      if (!popover) return;
      if (popover.hasAttribute('hidden')) {
        popover.removeAttribute('hidden');
        atualizarUITurnoAtivo();
      } else {
        popover.setAttribute('hidden', '');
      }
    }
    window.toggleUserPopover = toggleUserPopover;

    document.addEventListener('click', function (e) {
      var popover = document.getElementById('user-popover');
      var userBlock = document.getElementById('s-user-block');
      if (popover && !popover.hasAttribute('hidden')) {
        if (!popover.contains(e.target) && (!userBlock || !userBlock.contains(e.target))) {
          popover.setAttribute('hidden', '');
        }
      }
    });

    /* ─── Roteador de Páginas (SPA Router) ─── */
    var pageMap = {
      recebimento:            { page: 'page-recebimento',           title: 'Recebimento de Materiais' },
      dashboard:              { page: 'page-dashboard',             title: 'Ocorrências' },
      checklist:              { page: 'page-checklist',             title: 'Rotinas & Lembretes' },
      ctrs:                   { page: 'page-ctrs',                  title: 'Relatório de Transmissões' },
      arquivados:             { page: 'page-arquivados',            title: 'Observações' },
      historico:              { page: 'page-historico',             title: 'Histórico Geral de Registros' },
      lixeira:                { page: 'page-lixeira',               title: 'Lixeira' },
      resolvidas:             { page: 'page-resolvidas',            title: 'Dashboard Ocorrências — Resolução & Desempenho (Power BI)' },
      dashboard_ocorrencias:  { page: 'page-resolvidas',            title: 'Dashboard Ocorrências — Resolução & Desempenho (Power BI)' },
      dashboard_transmissoes: { page: 'page-dashboard-ocorrencias', title: 'Dashboard Transmissões — Transmissões ao Vivo' },
      compras_vendas:         { page: 'page-compras-vendas',        title: 'Solicitação de Compras' },
      orcamento:              { page: 'page-orcamento',             title: 'Orçamento Anual' },
      equipamentos:           { page: 'page-equipamentos',          title: 'Catálogo de Equipamentos & Ficha de Vida' },
      ronda:                  { page: 'page-ronda',                 title: 'Relatório Diário — Tecnologia UDI' },
      config:                 { page: 'page-config',                title: 'Configurações' }
    };

    function irPara(name, el) {
      var cfg = pageMap[name];
      if (!cfg) return;
      document.querySelectorAll('.page').forEach(function (p) { p.classList.remove('active'); });
      document.querySelectorAll('.s-btn').forEach(function (b) { b.classList.remove('active'); });
      var pageEl = document.getElementById(cfg.page);
      if (pageEl) pageEl.classList.add('active');
      var titleEl = document.getElementById('page-title');
      if (titleEl) titleEl.textContent = cfg.title;
      if (el) el.classList.add('active');

      EventBus.emit('route:changed', { route: name });

      if (name === 'config' && typeof window.atualizarUIStatusBancoConfig === 'function') {
        try { window.atualizarUIStatusBancoConfig(); } catch (e) {}
      }
      if (name === 'ctrs' || name === 'relatorio') {
        var ctrsPraca = document.getElementById('ctrs-praca');
        if (ctrsPraca) ctrsPraca.value = getPracaAtual();
        if (typeof window.atualizarSelectsProfissionaisCTRS === 'function') {
          try { window.atualizarSelectsProfissionaisCTRS(); } catch (e) {}
        }
        if (typeof window.atualizarSelectsEquipamentosCTRS === 'function') {
          try { window.atualizarSelectsEquipamentosCTRS(); } catch (e) {}
        }
      }
      if (name === 'ronda') {
        if (typeof window.carregarRascunhoRonda === 'function') try { window.carregarRascunhoRonda(); } catch (e) {}
        if (typeof window.verificarNaoConformidadesRonda === 'function') try { window.verificarNaoConformidadesRonda(); } catch (e) {}
      }
      if (name === 'orcamento') {
        if (typeof window.renderOrcamento === 'function') try { window.renderOrcamento(); } catch (e) {}
        if (typeof window.sincronizarOrcamentoNuvem === 'function') try { window.sincronizarOrcamentoNuvem(); } catch (e) {}
      }
      if (name === 'equipamentos') {
        if (typeof window.renderCatalogoEquipamentos === 'function') try { window.renderCatalogoEquipamentos(); } catch (e) {}
        if (typeof window.sincronizarEquipamentosPostgreSQL === 'function') try { window.sincronizarEquipamentosPostgreSQL(); } catch (e) {}
      }
      verificarDicaBuscaGlobal(name);
    }
    window.irPara = irPara;

    function togAcc(head) {
      if (!head) return;
      var isOpen = head.classList.contains('open');
      head.classList.toggle('open', !isOpen);
      head.setAttribute('aria-expanded', String(!isOpen));
      if (head.nextElementSibling) head.nextElementSibling.classList.toggle('open', !isOpen);
    }
    window.togAcc = togAcc;

    function filtrar(elOrTipo, tipo) {
      var el = (elOrTipo && typeof elOrTipo === 'object' && elOrTipo.nodeType) ? elOrTipo : null;
      var tipoFinal = typeof elOrTipo === 'string' ? elOrTipo : tipo;
      if (el && typeof el.closest === 'function') {
        var pills = el.closest('.pills');
        if (pills) {
          pills.querySelectorAll('.pill').forEach(function (p) { p.classList.remove('on'); });
          el.classList.add('on');
        }
      } else if (tipoFinal) {
        document.querySelectorAll('#page-dashboard .pills .pill').forEach(function (p) {
          var pText = p.textContent.trim().toLowerCase();
          if (pText === tipoFinal.toLowerCase() || (tipoFinal.toLowerCase() === 'todas' && pText === 'todas')) {
            p.classList.add('on');
          } else {
            p.classList.remove('on');
          }
        });
      }
      var novoFiltro = (tipoFinal || (el ? el.textContent.trim().toLowerCase() : 'todas')).toLowerCase();
      if (typeof window.setFiltroOcorrenciasAtivo === 'function') {
        window.setFiltroOcorrenciasAtivo(novoFiltro);
      }
      if (typeof window.renderCards === 'function') window.renderCards();
    }
    window.filtrar = filtrar;

    /* ─── Gestão de Praça (Juiz de Fora / Uberlândia) ─── */
    function getPracaAtual() {
      var salval = Storage.getText(KEYS.PRACA, '');
      if (salval === 'Juiz de Fora' || salval === 'Uberlândia' || salval === 'Uberlandia') {
        return salval === 'Uberlandia' ? 'Uberlândia' : salval;
      }
      return 'Juiz de Fora';
    }
    window.getPracaAtual = getPracaAtual;

    function setPracaAtual(praca) {
      if (!praca) return;
      var norm = String(praca).indexOf('Uber') !== -1 ? 'Uberlândia' : 'Juiz de Fora';
      Storage.setText(KEYS.PRACA, norm);
      aplicarModoPraca(norm);
    }
    window.setPracaAtual = setPracaAtual;

    function aplicarModoPraca(praca) {
      var p = praca || getPracaAtual();
      var isUberlandia = p.indexOf('Uber') !== -1;
      var ctrsLabel = document.getElementById('sidebar-label-ctrs');
      if (ctrsLabel) ctrsLabel.textContent = 'Relatório Transmissões';
      if (pageMap && pageMap.ctrs) {
        pageMap.ctrs.title = isUberlandia ? 'Relatório de Transmissões' : 'Relatório de Transmissões (CTRS)';
      }
      var ctrsPageHeader = document.querySelector('#page-ctrs .sec-header h2');
      if (ctrsPageHeader) {
        ctrsPageHeader.textContent = isUberlandia ? 'Relatório de Transmissões' : 'Relatório de Transmissões (CTRS)';
      }
      var btnRec = document.getElementById('sidebar-btn-recebimento');
      if (btnRec) btnRec.style.display = isUberlandia ? 'none' : '';
      var btnRonda = document.getElementById('sidebar-btn-ronda');
      if (btnRonda) btnRonda.style.display = isUberlandia ? '' : 'none';
      var secCompras = document.getElementById('sidebar-section-compras');
      if (secCompras) {
        secCompras.style.display = '';
        secCompras.textContent = isUberlandia ? 'Compras & Orçamento' : 'Suprimentos & Compras';
      }
      var histPillRec = document.getElementById('hist-pill-recebimento');
      if (histPillRec) histPillRec.style.display = isUberlandia ? 'none' : '';
      if (isUberlandia && app.Store.historicoFiltroCategoria === 'recebimento') {
        if (typeof window.filtrarCategoriaHistorico === 'function') {
          var pillTodos = document.querySelector('#hist-pills button[data-cat="todos"]');
          window.filtrarCategoriaHistorico('todos', pillTodos);
        }
      }
      var activePage = document.querySelector('.page.active');
      if (isUberlandia && activePage && activePage.id === 'page-recebimento') irPara('dashboard');
      if (!isUberlandia && activePage && activePage.id === 'page-ronda') irPara('dashboard');

      var pracaVal = isUberlandia ? 'Uberlândia' : 'Juiz de Fora';
      ['cfg-praca', 'ctrs-praca', 'req-praca', 'orc-modal-praca'].forEach(function (id) {
        var elP = document.getElementById(id);
        if (elP) elP.value = pracaVal;
      });
      ['dash-trans-praca', 'dash-resolvidas-praca', 'up-praca'].forEach(function (id) {
        var elT = document.getElementById(id);
        if (elT) elT.textContent = p;
      });

      EventBus.emit('praca:changed', { praca: pracaVal, isUberlandia: isUberlandia });

      try {
        if (typeof window.atualizarSelectsEquipamentosCTRS === 'function') window.atualizarSelectsEquipamentosCTRS();
        if (Array.isArray(app.Store.ocorrencias) && typeof window.sanitizeOcorrencia === 'function') {
          app.Store.ocorrencias = app.Store.ocorrencias.map(window.sanitizeOcorrencia).filter(Boolean);
        }
        if (typeof window.carregarDashboardMetricsStore === 'function') window.carregarDashboardMetricsStore();
        if (typeof window.sincronizarDashboardMetricsComCatalogo === 'function') window.sincronizarDashboardMetricsComCatalogo();
        if (typeof window.renderCatalogoEquipamentos === 'function') window.renderCatalogoEquipamentos();
        app.requestRender(true);
        if (typeof window.renderChecklist === 'function') window.renderChecklist();
        if (typeof window.atualizarBadgesNotificacoes === 'function') window.atualizarBadgesNotificacoes();
      } catch (e) {
        console.warn('Erro ao atualizar views após troca de praça:', e);
      }
    }
    window.aplicarModoPraca = aplicarModoPraca;

    function trocarPracaConfig(novaPraca) {
      setPracaAtual(novaPraca);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Praça Alterada', 'Ambiente de trabalho alternado para ' + novaPraca + '. Dados isolados carregados.', 'info');
      }
    }
    window.trocarPracaConfig = trocarPracaConfig;

    /* ─── Efeito Visual Liquid Glass (Pills Glider) ─── */
    function gerarMapaSDFBevelLiquidGL(w, h, radiusPx, bevelWidth, bevelDepth, refraction) {
      var cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      var ctx = cv.getContext('2d');
      var img = ctx.createImageData(w, h);
      var data = img.data;
      var bx = 0.5 * w;
      var by = 0.5 * h;
      var bevelPx = bevelWidth * Math.min(w, h);
      var aspect = w / h;

      function smoothstep(e0, e1, x) {
        var t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
        return t * t * (3 - 2 * t);
      }

      for (var y = 0; y < h; y++) {
        var uvY = (y + 0.5) / h;
        var py = (uvY - 0.5) * h;
        for (var x = 0; x < w; x++) {
          var uvX = (x + 0.5) / w;
          var px = (uvX - 0.5) * w;
          var mx = Math.max(Math.abs(px) - bx + radiusPx, 0);
          var my = Math.max(Math.abs(py) - by + radiusPx, 0);
          var lenM = Math.hypot(mx, my);
          var d = -(lenM - radiusPx);
          var edge = 1.0 - smoothstep(0.0, bevelPx, d);
          var offsetAmt = edge * refraction + Math.pow(edge, 10.0) * bevelDepth;
          var pNormX = (uvX - 0.5) * aspect;
          var pNormY = uvY - 0.5;
          var pLen = Math.hypot(pNormX, pNormY);
          var centreBlend = smoothstep(0.15, 0.45, pLen);
          var fbLen = pLen > 1e-5 ? pLen : 1.0;
          var dirX = pNormX / fbLen;
          var dirY = pNormY / fbLen;
          if (lenM > 0) {
            var wCorner = smoothstep(0.0, Math.max(radiusPx * 0.5, 1.0), Math.min(mx, my));
            if (wCorner > 0) {
              var cx = (px < 0 ? -1.0 : 1.0) * (mx / lenM);
              var cy = (py < 0 ? -1.0 : 1.0) * (my / lenM);
              var mixX = dirX * (1 - wCorner) + cx * wCorner;
              var mixY = dirY * (1 - wCorner) + cy * wCorner;
              var mixLen = Math.hypot(mixX, mixY) || 1.0;
              dirX = mixX / mixLen;
              dirY = mixY / mixLen;
            }
          }
          var scaleNorm = offsetAmt * centreBlend / Math.max(bevelDepth + refraction, 0.001);
          var idx = (y * w + x) * 4;
          data[idx] = Math.round(Math.max(0, Math.min(255, 128 + dirX * scaleNorm * 127)));
          data[idx + 1] = Math.round(Math.max(0, Math.min(255, 128 + dirY * scaleNorm * 127)));
          data[idx + 2] = 128;
          data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      return cv.toDataURL('image/png');
    }

    function inicializarMapasLiquidGL() {
      try {
        var fePill = document.getElementById('liquidgl-map-pill');
        if (fePill) {
          var pillMapUrl = gerarMapaSDFBevelLiquidGL(192, 56, 28, 0.211, 0.052, 0.02);
          fePill.setAttribute('href', pillMapUrl);
          fePill.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', pillMapUrl);
        }
      } catch (e) {}
    }

    function posicionarGliderEmPills(pillsEl, animarStretch) {
      if (!pillsEl) return;
      var activePill = pillsEl.querySelector('.pill.on');
      var glider = pillsEl.querySelector('.expo-glass-glider');
      if (!activePill) {
        if (glider) glider.style.opacity = '0';
        return;
      }
      if (!glider) {
        glider = document.createElement('span');
        glider.className = 'expo-glass-glider';
        glider.setAttribute('aria-hidden', 'true');
        pillsEl.insertBefore(glider, pillsEl.firstChild);
      }
      var w = activePill.offsetWidth;
      var x = activePill.offsetLeft;
      if (w <= 0) return;
      pillsEl.classList.add('has-glider');
      glider.style.opacity = '1';
      glider.style.width = w + 'px';
      if (animarStretch) {
        glider.classList.add('glider-moving');
        glider.style.transform = 'translate3d(' + x + 'px, 0, 0) scaleX(1.06) scaleY(1.12)';
        clearTimeout(glider._stretchTimer);
        glider._stretchTimer = setTimeout(function () {
          glider.style.transform = 'translate3d(' + x + 'px, 0, 0) scaleX(1) scaleY(1)';
          glider.classList.remove('glider-moving');
        }, 280);
      } else {
        glider.style.transform = 'translate3d(' + x + 'px, 0, 0) scaleX(1) scaleY(1)';
      }
    }

    function atualizarTodosGlidersPills(animarStretch) {
      var lista = document.querySelectorAll('.pills');
      for (var i = 0; i < lista.length; i++) {
        posicionarGliderEmPills(lista[i], animarStretch);
      }
    }
    window.atualizarTodosGlidersPills = atualizarTodosGlidersPills;

    var _lqglStartTime = Date.now();
    var _lqglLastUpdate = 0;
    function atualizarLuzEspecularLiquidGL() {
      if (document.hidden) return;
      var uTime = (Date.now() - _lqglStartTime) / 1000;
      var root = document.documentElement.style;
      root.setProperty('--lqgl-lp1-x', ((Math.sin(uTime * 0.2) * 0.6 + 0.5) * 100).toFixed(1) + '%');
      root.setProperty('--lqgl-lp1-y', ((Math.cos(uTime * 0.3) * 0.6 + 0.5) * 100).toFixed(1) + '%');
      root.setProperty('--lqgl-lp2-x', ((Math.sin(uTime * -0.4 + 1.5) * 0.6 + 0.5) * 100).toFixed(1) + '%');
      root.setProperty('--lqgl-lp2-y', ((Math.cos(uTime * 0.25 - 0.5) * 0.6 + 0.5) * 100).toFixed(1) + '%');
    }

    var _activeDragPills = null;
    document.addEventListener('pointerdown', function (e) {
      var pillsEl = e.target && e.target.closest ? e.target.closest('.pills') : null;
      if (!pillsEl) return;
      _activeDragPills = pillsEl;
      var glider = pillsEl.querySelector('.expo-glass-glider');
      if (glider) glider.classList.add('glider-moving');
    });

    document.addEventListener('pointermove', function (e) {
      if (!_activeDragPills) return;
      var elUnder = document.elementFromPoint(e.clientX, e.clientY);
      var pillOver = elUnder && elUnder.closest ? elUnder.closest('.pill') : null;
      if (pillOver && _activeDragPills.contains(pillOver) && !pillOver.classList.contains('on')) {
        pillOver.click();
      }
    }, { passive: true });

    document.addEventListener('pointerup', function () {
      if (_activeDragPills) {
        var p = _activeDragPills;
        _activeDragPills = null;
        posicionarGliderEmPills(p, false);
        var glider = p.querySelector('.expo-glass-glider');
        if (glider) glider.classList.remove('glider-moving');
      }
    });

    document.addEventListener('click', function (e) {
      var pillBtn = e.target && e.target.closest ? e.target.closest('.pill') : null;
      if (pillBtn) {
        var parentPills = pillBtn.closest('.pills');
        requestAnimationFrame(function () { posicionarGliderEmPills(parentPills, true); });
        return;
      }
      var navItem = e.target && e.target.closest ? e.target.closest('.s-item') : null;
      if (navItem) {
        setTimeout(function () { atualizarTodosGlidersPills(false); }, 40);
      }
    });

    window.addEventListener('resize', function () {
      atualizarTodosGlidersPills(false);
    });

    setTimeout(function () {
      inicializarMapasLiquidGL();
      atualizarLuzEspecularLiquidGL();
      atualizarTodosGlidersPills(false);
    }, 80);

    /* ─── Busca Global Rápida (Ctrl + K) + Dica Educativa Espaçada ─── */
    var DICA_CTRLK_KEY = 'tv_dica_ctrl_k_v1';
    var DICA_CTRLK_INTERVALO_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias entre lembretes
    var DICA_CTRLK_MAX_EXIBICOES = 3;
    var ABAS_DICA_CTRLK = ['equipamentos', 'dashboard', 'historico', 'orcamento'];
    var _dicaCtrlKMostradaSessao = false;
    var _dicaCtrlKTimer = null;
    var _buscaGlobalCatAtiva = 'todos';
    var _buscaGlobalResultadosAtuais = [];
    var _buscaGlobalIndiceAtivo = 0;

    function isPopupAberto(id) {
      var el = document.getElementById(id);
      return Boolean(el && !el.hidden && el.style.display !== 'none' && !el.classList.contains('is-closing'));
    }

    function lerEstadoDicaCtrlK() {
      var st = Storage.getJSON(DICA_CTRLK_KEY, null);
      if (!st || typeof st !== 'object') {
        return { usado: false, exibicoes: 0, ultimaExibicao: 0 };
      }
      return {
        usado: Boolean(st.usado),
        exibicoes: Number(st.exibicoes || 0),
        ultimaExibicao: Number(st.ultimaExibicao || 0)
      };
    }

    function marcarBuscaGlobalComoUsada() {
      var st = lerEstadoDicaCtrlK();
      if (!st.usado) {
        st.usado = true;
        Storage.setJSON(DICA_CTRLK_KEY, st);
      }
    }

    function verificarDicaBuscaGlobal(pageName) {
      var pagina = String(pageName || '').toLowerCase();
      if (ABAS_DICA_CTRLK.indexOf(pagina) === -1) return;
      if (_dicaCtrlKMostradaSessao || _dicaCtrlKTimer) return;
      if (isPopupAberto('popup-identificacao-operador')) return;

      var st = lerEstadoDicaCtrlK();
      if (st.usado || st.exibicoes >= DICA_CTRLK_MAX_EXIBICOES) return;
      var agora = Date.now();
      if (st.exibicoes > 0 && (agora - st.ultimaExibicao) < DICA_CTRLK_INTERVALO_MS) return;

      _dicaCtrlKTimer = setTimeout(function () {
        _dicaCtrlKTimer = null;
        if (isPopupAberto('popup-identificacao-operador')) return;
        var stAtual = lerEstadoDicaCtrlK();
        if (stAtual.usado || _dicaCtrlKMostradaSessao) return;
        _dicaCtrlKMostradaSessao = true;
        stAtual.exibicoes = (stAtual.exibicoes || 0) + 1;
        stAtual.ultimaExibicao = Date.now();
        Storage.setJSON(DICA_CTRLK_KEY, stAtual);
        var msg = (pagina === 'equipamentos')
          ? 'Pressione Ctrl + K a qualquer momento para pesquisar equipamentos, ocorrências, histórico e orçamento em segundos!'
          : 'Dica: pressione Ctrl + K (ou clique em "Buscar" no topo) para encontrar equipamentos, ocorrências e relatórios rapidamente.';
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Busca Rápida disponível (Ctrl + K)', msg, 'info');
        }
      }, 1400);
    }
    window.verificarDicaBuscaGlobal = verificarDicaBuscaGlobal;

    function normalizarTextoBusca(str) {
      return String(str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    }

    function abrirBuscaGlobal(origem) {
      if (isPopupAberto('popup-identificacao-operador')) return;
      marcarBuscaGlobalComoUsada();
      if (typeof window.abrirPopup === 'function') {
        window.abrirPopup('popup-busca-global');
      }
      var input = document.getElementById('busca-global-input');
      if (input) {
        input.value = '';
        setTimeout(function () { input.focus(); }, 40);
      }
      _buscaGlobalIndiceAtivo = 0;
      executarBuscaGlobal();
      if (app.UI) app.UI.refreshIcons(document.getElementById('popup-busca-global'));
    }
    window.abrirBuscaGlobal = abrirBuscaGlobal;

    function fecharBuscaGlobal() {
      if (typeof window.fecharPopup === 'function') {
        window.fecharPopup('popup-busca-global');
      }
    }
    window.fecharBuscaGlobal = fecharBuscaGlobal;

    function definirFiltroBuscaGlobal(cat, btnEl) {
      _buscaGlobalCatAtiva = cat || 'todos';
      var wrap = document.getElementById('busca-global-filtros');
      if (wrap) {
        wrap.querySelectorAll('.cmdk-chip').forEach(function (b) {
          b.classList.toggle('on', b.getAttribute('data-cat') === _buscaGlobalCatAtiva);
        });
      }
      _buscaGlobalIndiceAtivo = 0;
      executarBuscaGlobal();
      var input = document.getElementById('busca-global-input');
      if (input) input.focus();
    }
    window.definirFiltroBuscaGlobal = definirFiltroBuscaGlobal;

    function coletarItensBuscaGlobal(termoNorm) {
      var pracaAtiva = getPracaAtual();
      var isUdi = pracaAtiva.indexOf('Uber') !== -1;
      var daPraca = function (p) {
        var s = String(p || '').trim();
        return isUdi ? (s.indexOf('Uber') !== -1) : (!s || s.indexOf('Juiz') !== -1);
      };
      var lista = [];

      function pontuar(titulo, extra) {
        if (!termoNorm) return 1;
        var tNorm = normalizarTextoBusca(titulo);
        var eNorm = normalizarTextoBusca(extra);
        if (tNorm === termoNorm) return 100;
        if (tNorm.indexOf(termoNorm) === 0) return 80;
        if (tNorm.indexOf(termoNorm) !== -1) return 60;
        if (eNorm.indexOf(termoNorm) !== -1) return 35;
        return 0;
      }

      if (_buscaGlobalCatAtiva === 'todos' || _buscaGlobalCatAtiva === 'equipamentos') {
        (Array.isArray(app.Store.catalogoEquipamentos) ? app.Store.catalogoEquipamentos : []).forEach(function (eq) {
          if (!eq || !eq.id || String(eq.status_operacional || '').toLowerCase() === 'lixeira') return;
          var extra = [eq.codigo_patrimonio, eq.numero_serie, eq.fabricante_modelo, eq.setor_local, eq.categoria, eq.praca, (eq.tags || []).join(' '), eq.obs_tecnicas].join(' ');
          var score = pontuar(eq.nome || '', extra);
          if (score > 0) {
            if (daPraca(eq.praca)) score += 10;
            lista.push({
              cat: 'equipamentos',
              id: String(eq.id),
              score: score,
              ico: 'cpu',
              icoBg: '#EFF6FF',
              icoColor: '#1D4ED8',
              badge: 'Equipamento',
              titulo: eq.nome || 'Equipamento',
              sub: [eq.fabricante_modelo || eq.categoria, eq.setor_local, eq.praca || pracaAtiva, eq.codigo_patrimonio].filter(Boolean).join(' · ')
            });
          }
        });
      }

      if (_buscaGlobalCatAtiva === 'todos' || _buscaGlobalCatAtiva === 'ocorrencias') {
        (Array.isArray(app.Store.ocorrencias) ? app.Store.ocorrencias : []).forEach(function (oc) {
          if (!oc || !oc.id || oc.status === 'lixeira') return;
          var extra = [oc.desc, oc.local, oc.resp, oc.prio, oc.status, oc.praca, oc.equipamento].join(' ');
          var score = pontuar(oc.titulo || '', extra);
          if (score > 0) {
            if (daPraca(oc.praca)) score += 10;
            if (oc.status === 'aberta') score += 8;
            lista.push({
              cat: 'ocorrencias',
              id: String(oc.id),
              score: score,
              ico: oc.status === 'aberta' ? 'alert-circle' : 'check-circle-2',
              icoBg: oc.status === 'aberta' ? '#FEF2F2' : '#F0FDF4',
              icoColor: oc.status === 'aberta' ? '#DC2626' : '#15803D',
              badge: oc.status === 'aberta' ? 'Ocorrência Aberta' : 'Ocorrência Resolvida',
              titulo: oc.titulo || 'Ocorrência',
              sub: [oc.prio || 'Média', oc.local, oc.resp || 'Equipe', oc.praca || pracaAtiva].filter(Boolean).join(' · ')
            });
          }
        });
      }

      if (_buscaGlobalCatAtiva === 'todos' || _buscaGlobalCatAtiva === 'historico') {
        (Array.isArray(app.Store.historicoSeedData) ? app.Store.historicoSeedData : []).forEach(function (h) {
          if (!h || !h.id || h.status === 'lixeira') return;
          var autorHist = h.criadoPor || h.resolvidoPor || h.autor || '';
          var dataRaw = h.dataCriacao || h.dataResolucao || h.data || '';
          var dataFmt = (app.Utils && typeof app.Utils.formatarDataHoraBR === 'function')
            ? app.Utils.formatarDataHoraBR(dataRaw, dataRaw)
            : dataRaw;
          var descCriLimpa = app.Markers ? app.Markers.strip(h.descCriacao || '') : (h.descCriacao || '');
          var descResLimpa = app.Markers ? app.Markers.strip(h.descResolucao || '') : (h.descResolucao || '');
          var extra = [autorHist, h.categoria, h.subtipo, h.equipamento, dataRaw, dataFmt, h.praca, h.local, descCriLimpa, descResLimpa, h.resumo, h.subtitulo].join(' ');
          var score = pontuar(h.titulo || '', extra);
          if (score > 0) {
            if (daPraca(h.praca || h.local)) score += 10;
            lista.push({
              cat: 'historico',
              id: String(h.id),
              score: score,
              ico: 'clock',
              icoBg: '#F1F5F9',
              icoColor: '#334155',
              badge: h.subtipo || h.categoria || 'Histórico',
              titulo: h.titulo || 'Registro',
              sub: [dataFmt, autorHist, h.praca || h.local].filter(Boolean).join(' · ')
            });
          }
        });
      }

      if (_buscaGlobalCatAtiva === 'todos' || _buscaGlobalCatAtiva === 'orcamento') {
        (Array.isArray(app.Store.orcamentoSeedData) ? app.Store.orcamentoSeedData : []).forEach(function (o) {
          if (!o || !o.id) return;
          var tit = o.desc || o.descricao || 'Item de Orçamento';
          var extra = [o.tipo, o.status, o.praca, o.prioridade || o.prio, o.justificativa].join(' ');
          var score = pontuar(tit, extra);
          if (score > 0) {
            if (daPraca(o.praca)) score += 10;
            lista.push({
              cat: 'orcamento',
              id: String(o.id),
              score: score,
              ico: 'wallet',
              icoBg: '#FFFBEB',
              icoColor: '#B45309',
              badge: 'Orçamento · ' + (o.tipo || 'CAPEX'),
              titulo: tit,
              sub: [o.status || 'Proposto', o.praca || pracaAtiva, 'R$ ' + Number(o.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })].filter(Boolean).join(' · ')
            });
          }
        });
      }

      lista.sort(function (a, b) { return b.score - a.score; });
      return lista.slice(0, 24);
    }

    function executarBuscaGlobal() {
      var input = document.getElementById('busca-global-input');
      var resEl = document.getElementById('busca-global-resultados');
      var cntEl = document.getElementById('busca-global-contador');
      if (!resEl) return;
      var termo = (input ? input.value : '').trim();
      var termoNorm = normalizarTextoBusca(termo);
      var itens = coletarItensBuscaGlobal(termoNorm);
      _buscaGlobalResultadosAtuais = itens;
      if (_buscaGlobalIndiceAtivo >= itens.length) _buscaGlobalIndiceAtivo = 0;

      if (cntEl) {
        cntEl.textContent = termo
          ? (itens.length + ' resultado' + (itens.length === 1 ? '' : 's'))
          : ('Sugestões rápidas (' + itens.length + ')');
      }
      if (itens.length === 0) {
        resEl.innerHTML =
          '<div style="text-align:center;padding:30px 16px;color:var(--muted);font-size:12.5px;">' +
            'Nenhum resultado encontrado para <strong>"' + escapeHTML(termo) + '"</strong>.' +
          '</div>';
        return;
      }

      resEl.innerHTML = itens.map(function (it, idx) {
        var ativo = (idx === _buscaGlobalIndiceAtivo);
        return (
          '<button type="button" class="cmdk-item' + (ativo ? ' active' : '') + '" data-cmdk-idx="' + idx + '" onclick="selecionarResultadoBuscaGlobal(' + idx + ')">' +
            '<div class="cmdk-item-ico" style="background:' + it.icoBg + ';color:' + it.icoColor + ';">' +
              '<i data-lucide="' + it.ico + '" style="width:15px;height:15px;"></i>' +
            '</div>' +
            '<div style="flex:1;min-width:0;">' +
              '<div class="cmdk-item-title">' + escapeHTML(it.titulo) + '</div>' +
              '<div class="cmdk-item-sub">' + escapeHTML(it.sub) + '</div>' +
            '</div>' +
            '<span class="cfg-op-badge" style="background:#F1F5F9;color:#475569;flex-shrink:0;">' + escapeHTML(it.badge) + '</span>' +
          '</button>'
        );
      }).join('');
      if (app.UI) app.UI.refreshIcons(resEl);
    }
    window.executarBuscaGlobal = executarBuscaGlobal;

    function atualizarItemAtivoBuscaGlobal() {
      var resEl = document.getElementById('busca-global-resultados');
      if (!resEl) return;
      var botoes = resEl.querySelectorAll('.cmdk-item');
      var ativoEl = null;
      for (var i = 0; i < botoes.length; i++) {
        var ehAtivo = (i === _buscaGlobalIndiceAtivo);
        botoes[i].classList.toggle('active', ehAtivo);
        if (ehAtivo) ativoEl = botoes[i];
      }
      if (ativoEl && ativoEl.scrollIntoView) {
        ativoEl.scrollIntoView({ block: 'nearest' });
      }
    }

    function selecionarResultadoBuscaGlobal(idx) {
      var it = _buscaGlobalResultadosAtuais[idx];
      if (!it) return;
      fecharBuscaGlobal();
      if (it.cat === 'equipamentos') {
        irPara('equipamentos');
        setTimeout(function () {
          if (typeof window.abrirFichaVidaEquipamento === 'function') window.abrirFichaVidaEquipamento(it.id);
        }, 80);
      } else if (it.cat === 'ocorrencias') {
        irPara('dashboard');
        setTimeout(function () {
          if (typeof window.verDetalhesOcorrencia === 'function') window.verDetalhesOcorrencia(it.id);
        }, 80);
      } else if (it.cat === 'historico') {
        irPara('historico');
        setTimeout(function () {
          if (typeof window.verDetalhesHistorico === 'function') window.verDetalhesHistorico(it.id);
        }, 80);
      } else if (it.cat === 'orcamento') {
        irPara('orcamento');
        setTimeout(function () {
          if (typeof window.abrirDetalhesItemOrcamento === 'function') window.abrirDetalhesItemOrcamento(it.id);
        }, 80);
      }
    }
    window.selecionarResultadoBuscaGlobal = selecionarResultadoBuscaGlobal;

    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault();
        if (isPopupAberto('popup-busca-global')) {
          fecharBuscaGlobal();
        } else {
          abrirBuscaGlobal('atalho');
        }
        return;
      }
      if (!isPopupAberto('popup-busca-global')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        fecharBuscaGlobal();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (_buscaGlobalResultadosAtuais.length > 0) {
          _buscaGlobalIndiceAtivo = (_buscaGlobalIndiceAtivo + 1) % _buscaGlobalResultadosAtuais.length;
          atualizarItemAtivoBuscaGlobal();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (_buscaGlobalResultadosAtuais.length > 0) {
          _buscaGlobalIndiceAtivo = (_buscaGlobalIndiceAtivo - 1 + _buscaGlobalResultadosAtuais.length) % _buscaGlobalResultadosAtuais.length;
          atualizarItemAtivoBuscaGlobal();
        }
      } else if (e.key === 'Enter') {
        var ativoEl = document.activeElement;
        if (ativoEl && ativoEl.id === 'busca-global-input' && _buscaGlobalResultadosAtuais.length > 0) {
          e.preventDefault();
          selecionarResultadoBuscaGlobal(_buscaGlobalIndiceAtivo);
        }
      }
    });

    /* Primeira checagem suave na aba inicial (Ocorrências) após o login/boot */
    setTimeout(function () {
      var activePage = document.querySelector('.page.active');
      if (activePage && activePage.id === 'page-dashboard') {
        verificarDicaBuscaGlobal('dashboard');
      }
    }, 2600);
  });
})(window, document, window.TVApp);
