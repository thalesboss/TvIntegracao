(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('ctrs', function (app) {
    var KEYS     = app.KEYS;
    var Security = app.Security;
    var Markers  = app.Markers;
    var Storage  = app.Storage;
    var EventBus = app.EventBus;
    var Session  = app.Session;
    var Store    = app.Store;
    var escapeHTML = Security.escapeHTML;

  function salvarRascunhoRelatorioTV(silencioso) {
    try {
      var dataEl  = document.getElementById('ctrs-data');
      var pracaEl = document.getElementById('ctrs-praca');
      var tipoEl  = document.getElementById('ctrs-tipo');
      var obsEl   = document.getElementById('ctrs-obs');
      var dados = {
        data:  dataEl  ? dataEl.value  : '',
        praca: pracaEl ? pracaEl.value : '',
        tipo:  tipoEl  ? tipoEl.value  : '',
        obs:   obsEl   ? obsEl.value   : '',
        transmissoes: []
      };
      var accBlocks = document.querySelectorAll('#page-ctrs .acc-block');
      accBlocks.forEach(function(acc) {
        var inputs = acc.querySelectorAll('input, select, textarea');
        dados.transmissoes.push({
          cidade:      inputs[0] ? inputs[0].value : '',
          infra:       inputs[1] ? inputs[1].value : '',
          horaAbert:   inputs[2] ? inputs[2].value : '',
          horaFim:     inputs[3] ? inputs[3].value : '',
          audioQ:      inputs[4] ? inputs[4].value : '',
          videoQ:      inputs[5] ? inputs[5].value : '',
          reporter:    inputs[6] ? inputs[6].value : '',
          entradas:    inputs[7] ? inputs[7].value : '',
          rc:          inputs[8] ? inputs[8].value : '',
          statusTx:    inputs[9] ? inputs[9].value : '',
          falhas:      inputs[10] ? inputs[10].value : ''
        });
      });
      Storage.setJSON('tv_ctrs_rascunho_v2', dados);
      if (!silencioso && typeof window.mostrarToast === 'function') {
        window.mostrarToast('Rascunho Salvo', 'Rascunho do Relatório CTRS salvo com sucesso no navegador!', 'success');
      }
    } catch (e) {
      console.warn('Erro ao salvar rascunho CTRS:', e);
    }
  }
  window.salvarRascunhoRelatorioTV = salvarRascunhoRelatorioTV;
  function obterOpcoesEquipamentosHTML(selectedVal) {
    var praca = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
    var isUberlandia = praca.indexOf('Uber') !== -1;
    var equips = [];
    if (typeof window.obterListaNomesEquipamentosOrdenados === 'function') {
      equips = window.obterListaNomesEquipamentosOrdenados(praca);
    } else if (Store.dashboardMetrics && Store.dashboardMetrics.equipamento) {
      equips = Object.keys(Store.dashboardMetrics.equipamento);
    }
    if (!isUberlandia && equips.length === 0) {
      equips = ['LIVE U1', 'LIVE U2', 'LIVE U3', 'LIVE U4', 'LIVE U SMART', 'REDAÇÃO', 'KMJ', 'NET PRAÇA', 'NET PORTARIA', 'FORMATOS NET', 'NET 2º ANDAR', 'NET 3º ANDAR', 'NET 4º ANDAR'];
    }
    var html = '<option value="">Selecione o equipamento...</option>';
    equips.forEach(function(eq) {
      var isSel = (eq === selectedVal) ? ' selected' : '';
      html += '<option value="' + escapeHTML(eq) + '"' + isSel + '>' + escapeHTML(eq) + '</option>';
    });
    html += '<option value="__novo__" style="color:var(--blue);font-weight:700;">➕ Cadastrar Novo Equipamento...</option>';
    return html;
  }
  window.obterOpcoesEquipamentosHTML = obterOpcoesEquipamentosHTML;
  function atualizarSelectsEquipamentosCTRS() {
    var selects = document.querySelectorAll('.ctrs-infra-select');
    selects.forEach(function(sel) {
      var currentVal = sel.value;
      sel.innerHTML = obterOpcoesEquipamentosHTML(currentVal);
      if (currentVal && currentVal !== '__novo__') {
        sel.value = currentVal;
      }
      if (!sel._hasNovoEqListener) {
        sel._hasNovoEqListener = true;
        sel.addEventListener('change', function() {
          if (this.value === '__novo__') {
            this.value = '';
            window._eqTriggeringSelect = this;
            if (typeof window.abrirModalCadastroEquipamento === 'function') window.abrirModalCadastroEquipamento();
            else if (typeof window.abrirModalNovoEquipamento === 'function') window.abrirModalNovoEquipamento();
          }
        });
      }
    });
  }
  window.atualizarSelectsEquipamentosCTRS = atualizarSelectsEquipamentosCTRS;
  var EQUIPE_STORAGE_KEY = KEYS.EQUIPE_JORNALISMO;
  var EQUIPE_PADRAO_JF = {
    reporteres: [
      'Ana Paula Cruzeiro',
      'Ariane',
      'Bruno',
      'Elton',
      'Ester',
      'Érica',
      'Gabriel',
      'Inácio',
      'Kailaine',
      'Landim',
      'Larissa',
      'Letícia Damasceno',
      'Letícia Nery',
      'Marcus',
      'Maria',
      'Nayara',
      '- (Sem Repórter)'
    ],
    rcs: [
      'Evandro',
      'Humberto',
      'Rodrigo Neves',
      'Rodrigo Soares',
      'Rodrigo Souza',
      'Sidney',
      'Wesley',
      '- (Sem Cinegrafista)'
    ]
  };
  function normalizarNomeProfissional(nome) {
    var n = (nome || '').trim();
    if (n.toLowerCase() === 'letícia nary' || n.toLowerCase() === 'leticia nary') {
      return 'Letícia Nery';
    }
    return n;
  }
  function ordenarListaProfissionais(lista, opSem) {
    var semItem = null;
    var normais = [];
    var vistos = {};
    (lista || []).forEach(function(it) {
      var nome = normalizarNomeProfissional(typeof it === 'string' ? it : (it.nome || it.titulo || ''));
      if (!nome) return;
      if (nome.indexOf('- (Sem ') === 0) {
        semItem = opSem || nome;
        return;
      }
      var chave = nome.toLowerCase();
      if (!vistos[chave]) {
        vistos[chave] = true;
        if (typeof it === 'object' && it !== null) {
          it.nome = nome;
          if (it.titulo) it.titulo = nome;
          normais.push(it);
        } else {
          normais.push(nome);
        }
      }
    });
    normais.sort(function(a, b) {
      var na = (typeof a === 'string' ? a : (a.nome || a.titulo || '')).toLowerCase();
      var nb = (typeof b === 'string' ? b : (b.nome || b.titulo || '')).toLowerCase();
      return na.localeCompare(nb, 'pt-BR');
    });
    if (semItem || opSem) {
      normais.push(semItem || opSem);
    }
    return normais;
  }
  function normalizarPracaEquipe(praca) {
    var p = (praca || '').toLowerCase();
    if (p.indexOf('uber') !== -1 || p.indexOf('udi') !== -1) {
      return 'Uberlândia';
    }
    return 'Juiz de Fora';
  }
  window.normalizarPracaEquipe = normalizarPracaEquipe;
  function carregarEquipeLocal() {
    var padrao = {
      'Juiz de Fora': {
        reporteres: EQUIPE_PADRAO_JF.reporteres.slice(),
        rcs: EQUIPE_PADRAO_JF.rcs.slice()
      },
      'Uberlândia': { reporteres: [], rcs: [] }
    };
    try {
      localStorage.removeItem('tv_equipe_jornalismo_v1');
      localStorage.removeItem('tv_equipe_jornalismo_v2');
      localStorage.removeItem('tv_equipe_jornalismo');
      var raw = localStorage.getItem(EQUIPE_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          var filtrarValidos = function(lista) {
            if (!Array.isArray(lista)) return [];
            return lista.filter(function(it) {
              var n = (typeof it === 'string' ? it : (it.nome || it.titulo || '')).trim();
              var low = n.toLowerCase();
              return n && low.indexOf('exclusivo') === -1 && low.indexOf('teste') === -1 && n.indexOf('Ã') === -1;
            });
          };
          if (parsed['Juiz de Fora']) {
            var jfRep = filtrarValidos(parsed['Juiz de Fora'].reporteres);
            var jfRC  = filtrarValidos(parsed['Juiz de Fora'].rcs);
            var repCombined = EQUIPE_PADRAO_JF.reporteres.concat(jfRep);
            padrao['Juiz de Fora'].reporteres = ordenarListaProfissionais(repCombined, '- (Sem Repórter)');
            var rcCombined = EQUIPE_PADRAO_JF.rcs.concat(jfRC);
            padrao['Juiz de Fora'].rcs = ordenarListaProfissionais(rcCombined, '- (Sem Cinegrafista)');
          }
          if (parsed['Uberlândia']) {
            padrao['Uberlândia'].reporteres = ordenarListaProfissionais(filtrarValidos(parsed['Uberlândia'].reporteres), '- (Sem Repórter)');
            padrao['Uberlândia'].rcs = ordenarListaProfissionais(filtrarValidos(parsed['Uberlândia'].rcs), '- (Sem Cinegrafista)');
          }
          return padrao;
        }
      }
    } catch(e) {}
    return padrao;
  }
  window.carregarEquipeLocal = carregarEquipeLocal;
  function salvarEquipeLocal(dados) {
    try {
      localStorage.setItem(EQUIPE_STORAGE_KEY, JSON.stringify(dados));
    } catch(e) {
      console.warn('Erro ao salvar equipe local:', e);
    }
  }
  window.salvarEquipeLocal = salvarEquipeLocal;
  function obterOpcoesReporteresHTML(selectedVal) {
    var praca = normalizarPracaEquipe(typeof window.getPracaAtual === 'function' ? window.getPracaAtual() : 'Juiz de Fora');
    var equipe = carregarEquipeLocal();
    var lista = (equipe[praca] && Array.isArray(equipe[praca].reporteres)) ? equipe[praca].reporteres : [];
    var html = '<option value="">Selecione o repórter...</option>';
    var jaSelecionado = false;
    lista.forEach(function(rep) {
      var nome = typeof rep === 'string' ? rep : (rep.nome || rep.titulo || '');
      if (!nome) return;
      var isSel = (nome === selectedVal);
      if (isSel) jaSelecionado = true;
      html += '<option value="' + escapeHTML(nome) + '"' + (isSel ? ' selected' : '') + '>' + escapeHTML(nome) + '</option>';
    });
    var outraPraca = (praca === 'Juiz de Fora') ? 'Uberlândia' : 'Juiz de Fora';
    var pertenceOutraPraca = equipe[outraPraca] && (
      (equipe[outraPraca].reporteres || []).some(function(r){ return (r.nome || r.titulo || r) === selectedVal; })
    );
    if (!pertenceOutraPraca && selectedVal && !jaSelecionado && selectedVal !== '__novo_reporter__') {
      html += '<option value="' + escapeHTML(selectedVal) + '" selected>' + escapeHTML(selectedVal) + '</option>';
    }
    html += '<option value="__novo_reporter__" style="color:var(--blue);font-weight:700;">➕ Cadastrar Novo Repórter...</option>';
    return html;
  }
  window.obterOpcoesReporteresHTML = obterOpcoesReporteresHTML;
  function obterOpcoesRCsHTML(selectedVal) {
    var praca = normalizarPracaEquipe(typeof window.getPracaAtual === 'function' ? window.getPracaAtual() : 'Juiz de Fora');
    var equipe = carregarEquipeLocal();
    var lista = (equipe[praca] && Array.isArray(equipe[praca].rcs)) ? equipe[praca].rcs : [];
    var html = '<option value="">Selecione o RC...</option>';
    var jaSelecionado = false;
    lista.forEach(function(rc) {
      var nome = typeof rc === 'string' ? rc : (rc.nome || rc.titulo || '');
      if (!nome) return;
      var isSel = (nome === selectedVal);
      if (isSel) jaSelecionado = true;
      html += '<option value="' + escapeHTML(nome) + '"' + (isSel ? ' selected' : '') + '>' + escapeHTML(nome) + '</option>';
    });
    var outraPraca = (praca === 'Juiz de Fora') ? 'Uberlândia' : 'Juiz de Fora';
    var pertenceOutraPraca = equipe[outraPraca] && (
      (equipe[outraPraca].rcs || []).some(function(r){ return (r.nome || r.titulo || r) === selectedVal; })
    );
    if (!pertenceOutraPraca && selectedVal && !jaSelecionado && selectedVal !== '__novo_rc__') {
      html += '<option value="' + escapeHTML(selectedVal) + '" selected>' + escapeHTML(selectedVal) + '</option>';
    }
    html += '<option value="__novo_rc__" style="color:var(--blue);font-weight:700;">➕ Cadastrar Novo RC...</option>';
    return html;
  }
  window.obterOpcoesRCsHTML = obterOpcoesRCsHTML;
  function atualizarSelectsProfissionaisCTRS() {
    var repSelects = document.querySelectorAll('.ctrs-reporter-select');
    repSelects.forEach(function(sel) {
      var currentVal = sel.value;
      sel.innerHTML = obterOpcoesReporteresHTML(currentVal);
      if (currentVal && currentVal !== '__novo_reporter__') {
        var match = Array.from(sel.options).some(function(o){ return o.value === currentVal; });
        sel.value = match ? currentVal : '';
      }
      if (!sel._hasNovoProfListener) {
        sel._hasNovoProfListener = true;
        sel.addEventListener('change', function() {
          if (this.value === '__novo_reporter__') {
            this.value = '';
            abrirModalNovoProfissional('reporter', this);
          }
        });
      }
    });
    var rcSelects = document.querySelectorAll('.ctrs-rc-select');
    rcSelects.forEach(function(sel) {
      var currentVal = sel.value;
      sel.innerHTML = obterOpcoesRCsHTML(currentVal);
      if (currentVal && currentVal !== '__novo_rc__') {
        var match = Array.from(sel.options).some(function(o){ return o.value === currentVal; });
        sel.value = match ? currentVal : '';
      }
      if (!sel._hasNovoProfListener) {
        sel._hasNovoProfListener = true;
        sel.addEventListener('change', function() {
          if (this.value === '__novo_rc__') {
            this.value = '';
            abrirModalNovoProfissional('rc', this);
          }
        });
      }
    });
  }
  window.atualizarSelectsProfissionaisCTRS = atualizarSelectsProfissionaisCTRS;
  function abrirModalNovoProfissional(tipo, triggeringSelect) {
    tipo = (tipo === 'rc') ? 'rc' : 'reporter';
    window._profTriggeringSelect = triggeringSelect || null;
    var pracaAtiva = normalizarPracaEquipe(typeof window.getPracaAtual === 'function' ? window.getPracaAtual() : 'Juiz de Fora');
    var tipoEl = document.getElementById('novo-prof-tipo');
    var catEl  = document.getElementById('novo-prof-categoria');
    var nomeEl = document.getElementById('novo-prof-nome');
    var titEl  = document.getElementById('novo-prof-title');
    var subEl  = document.getElementById('novo-prof-subtitle');
    if (tipoEl) tipoEl.value = tipo;
    if (catEl)  catEl.value = tipo;
    if (nomeEl) {
      nomeEl.value = '';
      setTimeout(function() { nomeEl.focus(); }, 150);
    }
    if (titEl) {
      titEl.textContent = (tipo === 'rc') ? 'Cadastrar Novo RC (' + pracaAtiva + ')' : 'Cadastrar Novo Repórter (' + pracaAtiva + ')';
    }
    if (subEl) {
      subEl.textContent = (tipo === 'rc')
        ? 'Cadastre o Repórter Cinematográfico para a praça ' + pracaAtiva
        : 'Cadastre o Repórter para a praça ' + pracaAtiva;
    }
    if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-novo-profissional');
  }
  window.abrirModalNovoProfissional = abrirModalNovoProfissional;
  async function salvarNovoProfissionalEquipe() {
    var tipoEl = document.getElementById('novo-prof-tipo');
    var nomeEl = document.getElementById('novo-prof-nome');
    var nome = (nomeEl ? nomeEl.value : '').trim();
    var tipo = (tipoEl ? tipoEl.value : 'reporter').toLowerCase();
    var pracaAtiva = normalizarPracaEquipe(typeof window.getPracaAtual === 'function' ? window.getPracaAtual() : 'Juiz de Fora');
    if (!nome) {
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Campo Obrigatório', 'Por favor, informe o nome do profissional.', 'warning');
      }
      if (nomeEl) nomeEl.focus();
      return;
    }
    var equipe = carregarEquipeLocal();
    var chaveLista = (tipo === 'rc') ? 'rcs' : 'reporteres';
    if (!equipe[pracaAtiva]) equipe[pracaAtiva] = { reporteres: [], rcs: [] };
    var existe = equipe[pracaAtiva][chaveLista].some(function(item) {
      var n = typeof item === 'string' ? item : (item.nome || item.titulo || '');
      return n.toLowerCase() === nome.toLowerCase();
    });
    if (existe) {
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Profissional Duplicado', 'Este profissional já está cadastrado em ' + pracaAtiva + '.', 'warning');
      }
      return;
    }
    var profId = 'prof_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    var novoItem = { id: profId, nome: nome, categoria: tipo, praca: pracaAtiva };
    equipe[pracaAtiva][chaveLista].push(novoItem);
    salvarEquipeLocal(equipe);
    var targetSelect = window._profTriggeringSelect;
    if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-novo-profissional');
    if (typeof window.mostrarToast === 'function') {
      window.mostrarToast('Profissional Cadastrado', nome + ' adicionado a ' + pracaAtiva + '.', 'success');
    }
    atualizarSelectsProfissionaisCTRS();
    if (targetSelect) {
      try {
        targetSelect.value = nome;
      } catch(e) {}
    }
    if (window.DBService && typeof window.DBService.upsert === 'function') {
      try {
        var payload = {
          id: profId,
          titulo: nome,
          categoria: tipo,
          operador_nome: pracaAtiva,
          padrao: false,
          concluido: false
        };
        var res = await window.DBService.upsert('checklist_itens', payload);
        if (!res.ok && res.status) {
          console.error('[Equipe Nuvem] Erro ao salvar profissional no banco:', res.status);
        }
      } catch(eNuvem) {
        console.warn('[Equipe Nuvem] Falha de conexão ao enviar para nuvem:', eNuvem);
      }
    }
  }
  window.salvarNovoProfissionalEquipe = salvarNovoProfissionalEquipe;
  async function sincronizarEquipeNuvem() {
    if (!window.DBService || typeof window.DBService.select !== 'function') return;
    try {
      var res = await window.DBService.select('checklist_itens', 'select=id,titulo,categoria,operador_nome&categoria=in.(reporter,rc)&order=titulo.asc&limit=1000');
      if (!res.ok || !Array.isArray(res.data)) return;
      var data = res.data;
      var repMap = {
        'Juiz de Fora': { reporteres: [], rcs: [] },
        'Uberlândia': { reporteres: [], rcs: [] }
      };
      data.forEach(function(item) {
        if (!item || !item.titulo) return;
        var titulo = item.titulo.trim();
        var low = titulo.toLowerCase();
        if (low.indexOf('exclusivo') !== -1 || low.indexOf('teste') !== -1 || titulo.indexOf('Ã') !== -1) return;
        var pNorm = normalizarPracaEquipe(item.operador_nome);
        var p = { id: item.id, nome: titulo, categoria: item.categoria, praca: pNorm };
        if (item.categoria === 'rc') {
          repMap[pNorm].rcs.push(p);
        } else {
          repMap[pNorm].reporteres.push(p);
        }
      });
      salvarEquipeLocal(repMap);
      atualizarSelectsProfissionaisCTRS();
    } catch(err) {
      console.warn('[Equipe Nuvem] Erro ao sincronizar equipe:', err);
    }
  }
  window.sincronizarEquipeNuvem = sincronizarEquipeNuvem;
  function adicionarTransmissaoCTRS(silencioso) {
    var container = document.getElementById('ctrs-acc-container');
    if (!container) return;
    var currentCount = container.querySelectorAll('.acc-block').length;
    var newNum = currentCount + 1;
    var div = document.createElement('div');
    div.className = 'acc-block';
    div.innerHTML =
      '<div class="acc-head open" onclick="togAcc(this)" aria-expanded="true">' +
        '<span class="acc-title-text">Transmissão Vivo ' + newNum + '</span>' +
        '<i data-lucide="chevron-down" class="acc-arrow" style="width:14px;height:14px;stroke-width:2;"></i>' +
      '</div>' +
      '<div class="acc-body open">' +
        '<div class="fg2">' +
          '<div class="frow"><label>Cidade / Bairro</label><input type="text" placeholder="Ex: Centro — Juiz de Fora"/></div>' +
          '<div class="frow">' +
            '<label>Infraestrutura da Transmissão</label>' +
            '<select class="ctrs-infra-select">' +
              obterOpcoesEquipamentosHTML() +
            '</select>' +
          '</div>' +
          '<div class="frow"><label>Hora Abertura Sinal</label><input type="time"/></div>' +
          '<div class="frow"><label>Hora Final (Teste OK)</label><input type="time"/></div>' +
          '<div class="frow"><label>Qualidade do Áudio</label><select><option value="" selected>Selecione...</option><option>C — Conforme</option><option>NC — Não Conforme</option><option>CA — Cancelado</option></select></div>' +
          '<div class="frow"><label>Qualidade do Vídeo</label><select><option value="" selected>Selecione...</option><option>C — Conforme</option><option>NC — Não Conforme</option><option>CA — Cancelado</option></select></div>' +
          '<div class="frow"><label>Repórter</label><select class="ctrs-reporter-select">' + obterOpcoesReporteresHTML() + '</select></div>' +
          '<div class="frow"><label>Entradas</label><input type="text" placeholder="Ex: 2 entradas conformes — externo"/></div>' +
          '<div class="frow"><label>Repórter Cinematográfico</label><select class="ctrs-rc-select">' + obterOpcoesRCsHTML() + '</select></div>' +
          '<div class="frow"><label>Status da Transmissão</label><select><option value="" selected>Selecione...</option><option>C — Conforme</option><option>NC — Não Conforme</option><option>CA — Cancelado</option></select></div>' +
        '</div>' +
        '<div class="frow"><label>Observações</label><textarea placeholder="Digite observações sobre a transmissão (opcional)."></textarea></div>' +
        '<div style="display:flex;justify-content:flex-end;padding-top:10px;border-top:1px solid var(--border-lt);margin-top:10px;">' +
          '<button type="button" class="btn btn-ghost btn-xs" onclick="removerTransmissaoCTRS(this);" style="color:var(--red);border-color:var(--red-border);display:inline-flex;align-items:center;gap:5px;padding:4px 10px;" title="Remover esta transmissão">' +
            '<i data-lucide="trash-2" style="width:13px;height:13px;stroke-width:2;"></i>' +
            '<span>Remover Transmissão</span>' +
          '</button>' +
        '</div>' +
      '</div>';
    container.appendChild(div);
    atualizarSelectsProfissionaisCTRS();
    atualizarSelectsEquipamentosCTRS();
    if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    if (!silencioso) {
      salvarRascunhoRelatorioTV(true);
    }
  }
  function removerTransmissaoCTRS(btn) {
    var block = btn.closest('.acc-block');
    if (!block) return;
    block.remove();
    var remaining = document.querySelectorAll('#page-ctrs .acc-block');
    remaining.forEach(function(b, idx) {
      var num = idx + 1;
      var titleSpan = b.querySelector('.acc-title-text');
      if (titleSpan) {
        titleSpan.textContent = 'Transmissão Vivo ' + num;
      } else {
        var head = b.querySelector('.acc-head');
        if (head) {
          for (var i = 0; i < head.childNodes.length; i++) {
            if (head.childNodes[i].nodeType === 3 && head.childNodes[i].textContent.indexOf('Transmissão Vivo') !== -1) {
              head.childNodes[i].textContent = 'Transmissão Vivo ' + num;
              break;
            }
          }
        }
      }
    });
    if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    salvarRascunhoRelatorioTV(true);
  }
  window.adicionarTransmissaoCTRS = adicionarTransmissaoCTRS;
  window.removerTransmissaoCTRS   = removerTransmissaoCTRS;
  function obterDataHojeISO() {
    var d = new Date();
    var ano = d.getFullYear();
    var mes = String(d.getMonth() + 1).padStart(2, '0');
    var dia = String(d.getDate()).padStart(2, '0');
    return ano + '-' + mes + '-' + dia;
  }
  function carregarRascunhoRelatorioTV() {
    try {
      var dataEl  = document.getElementById('ctrs-data');
      var pracaEl = document.getElementById('ctrs-praca');
      var tipoEl  = document.getElementById('ctrs-tipo');
      var obsEl   = document.getElementById('ctrs-obs');
      var pracaAtiva = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      if (pracaEl) pracaEl.value = pracaAtiva;
      if (dataEl)  dataEl.value = obterDataHojeISO();
      var dados = Storage.getJSON('tv_ctrs_rascunho_v2', null);
      if (!dados) return;
      if (tipoEl && dados.tipo)   tipoEl.value = dados.tipo;
      if (obsEl && dados.obs)     obsEl.value = dados.obs;
      if (Array.isArray(dados.transmissoes)) {
        var container = document.getElementById('ctrs-acc-container');
        var accBlocks = document.querySelectorAll('#page-ctrs .acc-block');
        while (accBlocks.length < dados.transmissoes.length && container) {
          adicionarTransmissaoCTRS(true);
          accBlocks = document.querySelectorAll('#page-ctrs .acc-block');
        }
        dados.transmissoes.forEach(function(tx, idx) {
          if (accBlocks[idx]) {
            var inputs = accBlocks[idx].querySelectorAll('input, select, textarea');
            var temDadosTx = !!(tx.cidade || tx.infra || tx.horaAbert || tx.horaFim || tx.reporter || tx.entradas || tx.rc || tx.falhas);
            if (inputs[0] && tx.cidade !== undefined)    inputs[0].value = tx.cidade;
            if (inputs[1] && tx.infra !== undefined)     inputs[1].value = tx.infra;
            if (inputs[2] && tx.horaAbert !== undefined) inputs[2].value = tx.horaAbert;
            if (inputs[3] && tx.horaFim !== undefined)   inputs[3].value = tx.horaFim;
            if (inputs[4] && tx.audioQ !== undefined) {
              if (idx === 0 || temDadosTx || (tx.audioQ !== 'C' && tx.audioQ !== '')) inputs[4].value = tx.audioQ;
            }
            if (inputs[5] && tx.videoQ !== undefined) {
              if (idx === 0 || temDadosTx || (tx.videoQ !== 'C' && tx.videoQ !== '')) inputs[5].value = tx.videoQ;
            }
            if (inputs[6] && tx.reporter !== undefined)  inputs[6].value = tx.reporter;
            if (inputs[7] && tx.entradas !== undefined)  inputs[7].value = tx.entradas;
            if (inputs[8] && tx.rc !== undefined)        inputs[8].value = tx.rc;
            if (inputs[9] && tx.statusTx !== undefined) {
              if (idx === 0 || temDadosTx || (tx.statusTx !== 'C' && tx.statusTx !== '')) inputs[9].value = tx.statusTx;
            }
            if (inputs[10] && tx.falhas !== undefined)   inputs[10].value = tx.falhas;
          }
        });
      }
    } catch (e) {
      console.warn('Erro ao carregar rascunho CTRS:', e);
    }
  }
  window.carregarRascunhoRelatorioTV = carregarRascunhoRelatorioTV;
  var LOGO_TV_INTEGRACAO_B64 = 'data:image/png;base64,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';
  function obterEndpointRelayEmailCTRS() {
    return typeof app.getEmailRelayUrl === 'function' ? app.getEmailRelayUrl() : '';
  }
  function getEstiloCelulaQualidadeEmail(codigo) {
    if (codigo === 'NC') {
      return {
        bg: '#FEF2F2',
        texto: '<strong style="color:#B91C1C;">&#9888; NC</strong> <span style="color:#991B1B; font-size:11px;">(N&atilde;o Conforme)</span>'
      };
    }
    if (codigo === 'NA') {
      return {
        bg: '#F8FAFC',
        texto: '<strong style="color:#475569;">NA</strong> <span style="color:#64748B; font-size:11px;">(N&atilde;o se Aplica)</span>'
      };
    }
    return {
      bg: '#F0FDF4',
      texto: '<strong style="color:#15803D;">&#10003; C</strong> <span style="color:#166534; font-size:11px;">(Conforme)</span>'
    };
  }
  function montarTabelaHTMLRelatorioCTRS(d) {
    var praca = escapeHTML(d.praca || 'Juiz de Fora');
    var isUberlandia = praca.indexOf('Uber') !== -1;
    var dataFmt = escapeHTML(d.dataFmt || '—');
    var tipo = String(d.tipo || 'INTEGRAÇÃO NOTÍCIA').toUpperCase();
    var inCheck = (tipo.indexOf('NOTÍCIA') !== -1 || tipo.indexOf('NOTICIA') !== -1 || tipo === 'IN') ? 'X' : '';
    var mg1Check = (tipo === 'MG1') ? 'X' : '';
    var mg2Check = (tipo === 'MG2') ? 'X' : '';
    var outrosCheck = (!inCheck && !mg1Check && !mg2Check) ? 'X' : '';
    var obs = escapeHTML(d.obs || '');
    var operadorAtual = escapeHTML(d.operador || 'Operador');
    var renderCelulaJornal = function(sigla, marcado) {
      if (marcado) {
        return '<td bgcolor="#DBEAFE" style="width:25%; border:1px solid #94A3B8; background-color:#DBEAFE; color:#1E3A8A; padding:8px 12px; text-align:center; font-weight:bold;">&#10004; <strong>' + sigla + ': X</strong></td>';
      }
      return '<td bgcolor="#FFFFFF" style="width:25%; border:1px solid #94A3B8; background-color:#FFFFFF; color:#64748B; padding:8px 12px; text-align:center;"><strong>' + sigla + ':</strong> &ndash;</td>';
    };
    var listaTx = Array.isArray(d.transmissoes) ? d.transmissoes : [];
    var transmissoesHTML = '';
    listaTx.forEach(function(tx, idx) {
      var num = idx + 1;
      var audioQ = tx.audioQ || 'C';
      var videoQ = tx.videoQ || 'C';
      var statusTx = tx.statusTx || 'C';
      var estAudio  = getEstiloCelulaQualidadeEmail(audioQ);
      var estVideo  = getEstiloCelulaQualidadeEmail(videoQ);
      var estStatus = getEstiloCelulaQualidadeEmail(statusTx);
      var temNaoConformidade = (audioQ === 'NC' || videoQ === 'NC' || statusTx === 'NC');
      var repSafe = escapeHTML(tx.reporter || '');
      var entSafe = escapeHTML(tx.entradas || '');
      var reporterCompleto = repSafe || '&mdash;';
      if (entSafe) {
        reporterCompleto = repSafe ? (repSafe + ' <strong style="color:#15803D;">(' + entSafe + ')</strong>') : ('<strong style="color:#15803D;">(' + entSafe + ')</strong>');
      }
      var cidadeCompleta = escapeHTML(tx.cidade || '') || '&mdash;';
      var infraSafe = escapeHTML(tx.infra || '') || '&mdash;';
      var rcSafe = escapeHTML(tx.rc || '') || '&mdash;';
      var horaAbSafe = escapeHTML(tx.horaAbert || '') || '&mdash;';
      var horaFmSafe = escapeHTML(tx.horaFim || '') || '&mdash;';
      var falhas = escapeHTML(tx.falhas || '');
      var headerBg    = temNaoConformidade ? '#FEE2E2' : '#DBEAFE';
      var headerColor = temNaoConformidade ? '#991B1B' : '#1E3A8A';
      var borderTable = temNaoConformidade ? '#FCA5A5' : '#94A3B8';
      var obsCellBg = (falhas && !falhas.toLowerCase().includes('sem ocorrência') && !falhas.toLowerCase().includes('sem ocorrencia') && !falhas.toLowerCase().includes('sem observação') && !falhas.toLowerCase().includes('sem observacao'))
        ? (temNaoConformidade ? '#FEF2F2' : '#FFFBEB')
        : '#FFFFFF';
      transmissoesHTML +=
        '<table cellpadding="5" cellspacing="0" style="width:100%; max-width:800px; border-collapse:collapse; font-family:Segoe UI, Arial, Helvetica, sans-serif; font-size:12px; color:#0F172A; border:1.5px solid ' + borderTable + '; margin-bottom:12px;">' +
          '<tr bgcolor="' + headerBg + '" style="background-color:' + headerBg + ';">' +
            '<td colspan="3" bgcolor="' + headerBg + '" style="background-color:' + headerBg + '; text-align:center; font-weight:bold; font-size:12.5px; color:' + headerColor + '; border:1px solid ' + borderTable + '; padding:8px 12px;">' +
              '<strong style="color:' + headerColor + ';">Informa&ccedil;&otilde;es da Transmiss&atilde;o ao Vivo ' + num +
              (temNaoConformidade ? ' &mdash; ATEN&Ccedil;&Atilde;O: N&Atilde;O CONFORMIDADE' : '') + '</strong>' +
            '</td>' +
          '</tr>' +
          '<tr bgcolor="#F8FAFC" style="background-color:#F8FAFC;">' +
            '<td colspan="3" bgcolor="#F8FAFC" style="background-color:#F8FAFC; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Cidade:</strong> <strong style="color:#0F2C59;">' + cidadeCompleta + '</strong>' +
            '</td>' +
          '</tr>' +
          '<tr>' +
            '<td bgcolor="#FFFFFF" style="width:38%; background-color:#FFFFFF; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Infraestrutura de Transmiss&atilde;o Utilizada:</strong> <strong style="color:#1E3A8A;">' + infraSafe + '</strong>' +
            '</td>' +
            '<td bgcolor="#FFFFFF" style="width:31%; background-color:#FFFFFF; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Hora Abertura Sinal:</strong> <strong>' + horaAbSafe + '</strong>' +
            '</td>' +
            '<td bgcolor="' + estAudio.bg + '" style="width:31%; background-color:' + estAudio.bg + '; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Qualidade &Aacute;udio:</strong> ' + estAudio.texto +
            '</td>' +
          '</tr>' +
          '<tr>' +
            '<td bgcolor="#FFFFFF" style="background-color:#FFFFFF; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Rep&oacute;rter:</strong> ' + reporterCompleto +
            '</td>' +
            '<td bgcolor="#FFFFFF" style="background-color:#FFFFFF; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Hora final (Teste OK):</strong> <strong>' + horaFmSafe + '</strong>' +
            '</td>' +
            '<td bgcolor="' + estVideo.bg + '" style="background-color:' + estVideo.bg + '; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Qualidade V&iacute;deo:</strong> ' + estVideo.texto +
            '</td>' +
          '</tr>' +
          '<tr>' +
            '<td bgcolor="#FFFFFF" style="background-color:#FFFFFF; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Rep&oacute;rter Cinematogr&aacute;fico:</strong> ' + rcSafe +
            '</td>' +
            '<td colspan="2" bgcolor="' + estStatus.bg + '" style="background-color:' + estStatus.bg + '; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Status da Transmiss&atilde;o:</strong> ' + estStatus.texto +
            '</td>' +
          '</tr>' +
          '<tr>' +
            '<td colspan="3" bgcolor="' + obsCellBg + '" style="background-color:' + obsCellBg + '; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Observa&ccedil;&otilde;es:</strong> ' +
              (falhas ? '<span style="color:#0F172A;">' + falhas + '</span>' : '<span style="color:#64748B;">Sem observa&ccedil;&otilde;es.</span>') +
            '</td>' +
          '</tr>' +
        '</table>';
    });
    return (
      '<div style="font-family:Segoe UI, Arial, Helvetica, sans-serif; color:#0F172A; max-width:800px; margin:0 auto; padding:10px; background-color:#FFFFFF;">' +
        '<table cellpadding="6" cellspacing="0" style="width:100%; max-width:800px; border-collapse:collapse; font-family:Segoe UI, Arial, sans-serif; font-size:12px; color:#0F172A; border:1.5px solid #475569; margin-bottom:12px;">' +
          '<tr>' +
            '<td bgcolor="#FFFFFF" style="width:150px; background-color:#FFFFFF; text-align:center; vertical-align:middle; border:1px solid #94A3B8; padding:8px;">' +
              '<img src="' + LOGO_TV_INTEGRACAO_B64 + '" width="105" height="73" alt="TV Integração" style="display:block; margin:0 auto; width:105px; height:73px; border:0;" />' +
            '</td>' +
            '<td bgcolor="#F8FAFC" style="background-color:#F8FAFC; text-align:center; vertical-align:middle; border:1px solid #94A3B8; padding:10px 14px; line-height:1.45;">' +
              '<div style="font-size:11px; color:#334155; font-weight:bold; text-transform:uppercase; letter-spacing:0.4px;"><strong style="color:#334155;">Processo Engenharia 1.1.1 &ndash; P02 &ndash; F02</strong></div>' +
              '<div style="font-size:15px; font-weight:bold; color:#0F172A; margin-top:4px;"><strong style="color:#0F172A;">' +
                (isUberlandia ? 'Relat&oacute;rio de Transmiss&atilde;o ao Vivo' : 'Checklist de Transmiss&atilde;o ao Vivo CTRS') +
              '</strong></div>' +
            '</td>' +
          '</tr>' +
        '</table>' +
        '<table cellpadding="5" cellspacing="0" style="width:100%; max-width:800px; border-collapse:collapse; font-family:Segoe UI, Arial, sans-serif; font-size:12px; color:#0F172A; border:1.5px solid #94A3B8; margin-bottom:12px;">' +
          '<tr bgcolor="#DBEAFE" style="background-color:#DBEAFE;">' +
            '<td colspan="4" bgcolor="#DBEAFE" style="background-color:#DBEAFE; text-align:center; font-weight:bold; color:#1E3A8A; border:1px solid #94A3B8; padding:8px 12px; font-size:12.5px;">' +
              '<strong style="color:#0F2C59;">Informa&ccedil;&otilde;es Principais</strong>' +
            '</td>' +
          '</tr>' +
          '<tr>' +
            '<td colspan="2" bgcolor="#FFFFFF" style="width:50%; background-color:#FFFFFF; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Data:</strong> <strong style="color:#0F2C59;">' + dataFmt + '</strong>' +
            '</td>' +
            '<td colspan="2" bgcolor="#FFFFFF" style="width:50%; background-color:#FFFFFF; border:1px solid #94A3B8; padding:8px 12px;">' +
              '<strong>Pra&ccedil;a:</strong> <strong style="color:#0F2C59;">' + praca + '</strong>' +
            '</td>' +
          '</tr>' +
          '<tr>' +
            renderCelulaJornal('IN', !!inCheck) +
            renderCelulaJornal('MG1', !!mg1Check) +
            renderCelulaJornal('MG2', !!mg2Check) +
            renderCelulaJornal('OUTROS', !!outrosCheck) +
          '</tr>' +
        '</table>' +
        transmissoesHTML +
        '<table cellpadding="5" cellspacing="0" style="width:100%; max-width:800px; border-collapse:collapse; font-family:Segoe UI, Arial, sans-serif; font-size:11.5px; color:#0F172A; border:1.5px solid #94A3B8; margin-bottom:12px;">' +
          '<tr bgcolor="#F1F5F9" style="background-color:#F1F5F9;">' +
            '<td colspan="3" bgcolor="#F1F5F9" style="background-color:#F1F5F9; text-align:center; font-weight:bold; color:#0F172A; border:1px solid #94A3B8; padding:5px;">' +
              '<strong style="color:#0F172A;">Legenda</strong>' +
            '</td>' +
          '</tr>' +
          '<tr style="text-align:center;">' +
            '<td bgcolor="#F0FDF4" style="width:33.3%; background-color:#F0FDF4; border:1px solid #94A3B8; padding:6px 8px; color:#15803D; font-weight:bold;">&#10003; C &ndash; Conforme</td>' +
            '<td bgcolor="#FEF2F2" style="width:33.3%; background-color:#FEF2F2; border:1px solid #94A3B8; padding:6px 8px; color:#B91C1C; font-weight:bold;">&#9888; NC &ndash; N&atilde;o Conforme</td>' +
            '<td bgcolor="#F8FAFC" style="width:33.3%; background-color:#F8FAFC; border:1px solid #94A3B8; padding:6px 8px; color:#475569; font-weight:bold;">NA &ndash; N&atilde;o se Aplica</td>' +
          '</tr>' +
        '</table>' +
        '<table cellpadding="5" cellspacing="0" style="width:100%; max-width:800px; border-collapse:collapse; font-family:Segoe UI, Arial, sans-serif; font-size:12px; color:#0F172A; border:1.5px solid #94A3B8; margin-bottom:8px;">' +
          '<tr bgcolor="#F1F5F9" style="background-color:#F1F5F9;">' +
            '<td bgcolor="#F1F5F9" style="background-color:#F1F5F9; text-align:center; font-weight:bold; color:#0F172A; border:1px solid #94A3B8; padding:5px;">' +
              '<strong style="color:#0F172A;">Observa&ccedil;&otilde;es</strong>' +
            '</td>' +
          '</tr>' +
          '<tr>' +
            '<td bgcolor="#FFFFFF" style="background-color:#FFFFFF; border:1px solid #94A3B8; padding:8px 10px; min-height:36px; white-space:pre-wrap;">' +
              (obs ? obs : '<span style="color:#64748B;">Sem observa&ccedil;&otilde;es.</span>') +
            '</td>' +
          '</tr>' +
        '</table>' +
        '<div style="font-size:10.5px; color:#64748B; text-align:right; padding-top:2px;">' +
          'Emitido por: <strong>' + operadorAtual + '</strong>' +
        '</div>' +
      '</div>'
    );
  }
  function gerarHTMLTemplateCTRS(destinatarioInformado) {
    var dataEl  = document.getElementById('ctrs-data');
    var pracaEl = document.getElementById('ctrs-praca');
    var tipoEl  = document.getElementById('ctrs-tipo');
    var obsEl   = document.getElementById('ctrs-obs');
    var praca = pracaEl ? pracaEl.value : 'Juiz de Fora';
    var dataRaw = dataEl && dataEl.value ? dataEl.value : '';
    var dataFmt = '';
    if (dataRaw) {
      var p = dataRaw.split('-');
      dataFmt = (p.length === 3) ? (p[2] + '/' + p[1] + '/' + p[0]) : dataRaw;
    } else {
      var dNow = new Date();
      dataFmt = String(dNow.getDate()).padStart(2, '0') + '/' + String(dNow.getMonth() + 1).padStart(2, '0') + '/' + dNow.getFullYear();
    }
    var tipo = tipoEl ? tipoEl.value : 'INTEGRAÇÃO NOTÍCIA';
    var tipoUpper = tipo.toUpperCase();
    var siglaAssunto = (tipoUpper.includes('NOTÍCIA') || tipoUpper.includes('IN')) ? 'IN' : (tipoUpper === 'MG1' ? 'MG1' : (tipoUpper === 'MG2' ? 'MG2' : 'OUTROS'));
    var obs = obsEl ? obsEl.value.trim() : '';
    var operadorAtual = Session.getUserName() || 'Equipe Operacional';
    var formatTimeVal = function(val) {
      if (!val) return '—';
      var parts = val.trim().split(':');
      return (parts.length === 2) ? (parts[0] + 'h' + parts[1] + "'") : val.trim();
    };
    var formatQualidade = function(val, defaultVal) {
      if (!val) return defaultVal || '';
      var v = val.trim();
      if (v.startsWith('NC') || v.startsWith('Não Conforme')) return 'NC';
      if (v.startsWith('CA') || v.startsWith('Cancelado')) return 'NA';
      if (v.startsWith('C') || v.startsWith('Conforme')) return 'C';
      return defaultVal || '';
    };
    var listaTx = [];
    var accBlocks = document.querySelectorAll('#page-ctrs .acc-block');
    accBlocks.forEach(function(acc, idx) {
      var inputs = acc.querySelectorAll('input, select, textarea');
      var cidade    = (inputs[0] && inputs[0].value.trim()) || '';
      var infra     = (inputs[1] && inputs[1].value.trim()) || '';
      if (infra === '__novo__') infra = '';
      var rawHoraAb = inputs[2] ? inputs[2].value.trim() : '';
      var rawHoraFm = inputs[3] ? inputs[3].value.trim() : '';
      var rawAudio  = inputs[4] ? inputs[4].value.trim() : '';
      var rawVideo  = inputs[5] ? inputs[5].value.trim() : '';
      var reporter  = (inputs[6] && inputs[6].value.trim()) || '';
      var entradas  = (inputs[7] && inputs[7].value.trim()) || '';
      var rc        = (inputs[8] && inputs[8].value.trim()) || '';
      var rawStatus = inputs[9] ? inputs[9].value.trim() : '';
      var falhas    = (inputs[10] && inputs[10].value.trim()) || '';
      var foiUtilizada = !!(cidade || infra || rawHoraAb || rawHoraFm || reporter || entradas || rc || falhas || rawAudio || rawVideo || rawStatus);
      if (idx > 0 && !foiUtilizada) return;
      listaTx.push({
        cidade: cidade,
        infra: infra,
        horaAbert: formatTimeVal(rawHoraAb),
        horaFim: formatTimeVal(rawHoraFm),
        audioQ: formatQualidade(rawAudio, 'C'),
        videoQ: formatQualidade(rawVideo, 'C'),
        reporter: reporter,
        entradas: entradas,
        rc: rc,
        statusTx: formatQualidade(rawStatus, 'C'),
        falhas: falhas
      });
    });
    var isUberlandia = praca.indexOf('Uber') !== -1;
    var htmlCompleto = montarTabelaHTMLRelatorioCTRS({
      praca: praca,
      dataFmt: dataFmt,
      tipo: tipo,
      obs: obs,
      operador: operadorAtual,
      transmissoes: listaTx
    });
    return {
      html: htmlCompleto,
      dataFmt: dataFmt,
      assunto: (isUberlandia ? 'Transmissão ao Vivo - ' : 'Transmissão ao Vivo - CTRS - ') + siglaAssunto + ' - ' + praca + ' - ' + dataFmt
    };
  }
  function gerarHTMLPreviewCTRSDados(dadosOuItem) {
    if (!dadosOuItem) return '';
    var d = dadosOuItem.dadosCTRS ||
            Markers.extract(dadosOuItem.descResolucao || '', 'CTRS') ||
            Markers.extract(dadosOuItem.descCriacao || '', 'CTRS') ||
            Markers.extract(dadosOuItem.desc || '', 'CTRS');
    if (d && Array.isArray(d.transmissoes) && d.transmissoes.length > 0) {
      return montarTabelaHTMLRelatorioCTRS(d);
    }
    if (dadosOuItem.htmlRelatorio && typeof dadosOuItem.htmlRelatorio === 'string') {
      var normalizedHtml = dadosOuItem.htmlRelatorio
        .replace(/<strong>Falhas ocorridas:<\/strong>/g, '<strong>Observa&ccedil;&otilde;es:</strong>')
        .replace(/Sem ocorr&ecirc;ncias\./g, 'Sem observa&ccedil;&otilde;es.');
      return Security.sanitizeReportHTML(normalizedHtml);
    }
    if (!d) {
      var tit = dadosOuItem.titulo || '';
      var tipoExtraido = 'INTEGRAÇÃO NOTÍCIA';
      if (tit.indexOf('MG1') !== -1) tipoExtraido = 'MG1';
      else if (tit.indexOf('MG2') !== -1) tipoExtraido = 'MG2';
      else if (tit.toUpperCase().indexOf('GIRO') !== -1) tipoExtraido = 'GIRO';
      var dataBase = (dadosOuItem.dataCriacao || '').split(' ')[0] || '';
      var eqBase = (dadosOuItem.equipamento && dadosOuItem.equipamento !== 'Equipamentos de Transmissão / CTRS')
        ? dadosOuItem.equipamento
        : 'LIVE U1';
      d = {
        dataFmt: dataBase || '—',
        praca: dadosOuItem.local || dadosOuItem.praca || 'Juiz de Fora',
        tipo: tipoExtraido,
        obs: Markers.strip(dadosOuItem.descCriacao || ''),
        operador: dadosOuItem.criadoPor || 'Operador',
        transmissoes: [{
          cidade: dadosOuItem.local || 'Juiz de Fora',
          infra: eqBase,
          horaAbert: '—',
          horaFim: '—',
          audioQ: 'C',
          videoQ: 'C',
          reporter: '—',
          entradas: '',
          rc: '—',
          statusTx: 'C',
          falhas: ''
        }]
      };
    }
    return montarTabelaHTMLRelatorioCTRS(d);
  }
  window.gerarHTMLPreviewCTRSDados = gerarHTMLPreviewCTRSDados;
  function limparFormularioCTRS(confirmar) {
    if (confirmar && !confirm('Deseja realmente limpar todos os campos preenchidos do relatório CTRS?')) {
      return;
    }
    try {
      Storage.remove('tv_ctrs_rascunho_v2');
      var dataEl = document.getElementById('ctrs-data');
      var obsEl  = document.getElementById('ctrs-obs');
      if (dataEl) dataEl.value = obterDataHojeISO();
      if (obsEl)  obsEl.value = '';
      var accBlocks = document.querySelectorAll('#page-ctrs .acc-block');
      accBlocks.forEach(function(acc) {
        var inputs = acc.querySelectorAll('input, select, textarea');
        inputs.forEach(function(inp) {
          if (inp.tagName === 'SELECT') inp.selectedIndex = 0;
          else inp.value = '';
        });
      });
      var container = document.getElementById('ctrs-acc-container');
      if (container) {
        var blocks = container.querySelectorAll('.acc-block');
        for (var i = 4; i < blocks.length; i++) {
          blocks[i].remove();
        }
      }
      if (confirmar && typeof window.mostrarToast === 'function') {
        window.mostrarToast('Formulário Limpo', 'Os campos do CTRS foram zerados para o próximo preenchimento.', 'info');
      }
    } catch (e) {
      console.warn('Erro ao limpar CTRS:', e);
    }
  }
  window.limparFormularioCTRS = limparFormularioCTRS;
  var _emailPadraoPorPracaMem = {};
  function obterPracaAtualCTRS() {
    var pracaEl = document.getElementById('ctrs-praca');
    var raw = (pracaEl && pracaEl.value) ? pracaEl.value : (typeof window.getPracaAtual === 'function' ? window.getPracaAtual() : 'Juiz de Fora');
    return String(raw || '').indexOf('Uber') !== -1 ? 'Uberlândia' : 'Juiz de Fora';
  }
  function buscarEmailPadraoPracaCTRS(praca) {
    if (typeof window.isEstacaoConectadaTV !== 'function' || !window.isEstacaoConectadaTV()) {
      return Promise.resolve('');
    }
    if (!window.DBService || typeof window.DBService.select !== 'function') {
      return Promise.resolve('');
    }
    if (Object.prototype.hasOwnProperty.call(_emailPadraoPorPracaMem, praca)) {
      return Promise.resolve(_emailPadraoPorPracaMem[praca] || '');
    }
    return window.DBService.select(
      'configuracoes_praca',
      'select=praca,email_relatorio_vivos&praca=eq.' + encodeURIComponent(praca) + '&limit=1'
    ).then(function (res) {
      if (!res || !res.ok || !Array.isArray(res.data) || !res.data.length) return '';
      var email = String(res.data[0].email_relatorio_vivos || '').trim();
      _emailPadraoPorPracaMem[praca] = email;
      return email;
    }).catch(function () {
      return '';
    });
  }
  function enviarRelatorioTV() {
    var pracaAtiva = obterPracaAtualCTRS();
    var conectada = typeof window.isEstacaoConectadaTV === 'function' && window.isEstacaoConectadaTV();
    var emailInicial = (conectada && Object.prototype.hasOwnProperty.call(_emailPadraoPorPracaMem, pracaAtiva))
      ? (_emailPadraoPorPracaMem[pracaAtiva] || '')
      : '';
    var resultado = gerarHTMLTemplateCTRS(emailInicial);
    var destInput = document.getElementById('enviar-ctrs-destinatario');
    var assuntoInput = document.getElementById('enviar-ctrs-assunto');
    var previewEl = document.getElementById('enviar-ctrs-preview');
    var usuarioDigitouDest = false;
    if (destInput) {
      destInput.value = emailInicial;
      destInput.oninput = function() {
        usuarioDigitouDest = true;
        if (previewEl) {
          previewEl.innerHTML = gerarHTMLTemplateCTRS(destInput.value).html;
        }
      };
    }
    if (assuntoInput) {
      assuntoInput.value = resultado.assunto;
    }
    if (previewEl) {
      previewEl.innerHTML = resultado.html;
    }
    if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-enviar-relatorio-ctrs');
    if (typeof window.lucide !== 'undefined' && window.lucide.createIcons) {
      try { window.lucide.createIcons(); } catch (e) {}
    }
    if (conectada && !emailInicial) {
      buscarEmailPadraoPracaCTRS(pracaAtiva).then(function (emailBanco) {
        if (!emailBanco || usuarioDigitouDest) return;
        if (destInput && !destInput.value.trim()) {
          destInput.value = emailBanco;
          if (previewEl) {
            previewEl.innerHTML = gerarHTMLTemplateCTRS(emailBanco).html;
          }
        }
      });
    }
    setTimeout(function() {
      if (destInput) destInput.focus();
    }, 80);
  }
  window.enviarRelatorioTV = enviarRelatorioTV;
  async function confirmarEnvioRelatorioCTRS() {
    var destInput = document.getElementById('enviar-ctrs-destinatario');
    var assuntoInput = document.getElementById('enviar-ctrs-assunto');
    var destinatario = destInput ? destInput.value.trim() : '';
    if (!destinatario || destinatario.indexOf('@') === -1) {
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('E-mail Inválido', 'Por favor, informe um e-mail de destinatário válido antes de enviar o relatório.', 'warning');
      }
      if (destInput) destInput.focus();
      return;
    }
    var resultado = gerarHTMLTemplateCTRS(destinatario);
    var assuntoFinal = (assuntoInput && assuntoInput.value.trim()) ? assuntoInput.value.trim() : resultado.assunto;
    var htmlFinal = resultado.html;
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        var blobHtml = new Blob([htmlFinal], { type: 'text/html' });
        var blobText = new Blob([assuntoFinal + '\n\n' + htmlFinal.replace(/<[^>]+>/g, ' ')], { type: 'text/plain' });
        navigator.clipboard.write([new ClipboardItem({ 'text/html': blobHtml, 'text/plain': blobText })]).catch(function() {});
      } catch (e) {}
    }
    var nowStr = typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal() : new Date().toLocaleString('pt-BR');
    var usuarioAtual = Session.getUserName();
    var pracaEl = document.getElementById('ctrs-praca');
    var tipoEl  = document.getElementById('ctrs-tipo');
    var obsEl   = document.getElementById('ctrs-obs');
    var praca = pracaEl ? pracaEl.value : 'Juiz de Fora';
    var tipo  = tipoEl ? tipoEl.value : 'INTEGRAÇÃO NOTÍCIA';
    var obs   = obsEl ? obsEl.value.trim() : '';
    var relayUrl = obterEndpointRelayEmailCTRS();
    var agoraEnvio = Date.now();
    var listaDestValidos = String(destinatario || '').split(/[,;]+/).map(function(e){ return e.trim(); }).filter(function(e){
      return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e);
    });
    if (relayUrl && listaDestValidos.length > 0 && (!window._ultimoDisparoRelayCTRS || (agoraEnvio - window._ultimoDisparoRelayCTRS > 10000))) {
      window._ultimoDisparoRelayCTRS = agoraEnvio;
      var htmlSanitizado = Security.sanitizeReportHTML(htmlFinal);
      try {
        fetch(relayUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8'
          },
          body: JSON.stringify({
            to: listaDestValidos.join(', '),
            subject: String(assuntoFinal || '').slice(0, 220),
            html: htmlSanitizado,
            senderName: usuarioAtual,
            senderEmail: Session.getUserEmail(),
            sessionToken: (Session && typeof Session.getAccessToken === 'function') ? Session.getAccessToken() : ''
          })
        }).then(function(res) {
          if (!res.ok) {
            throw new Error('HTTP ' + res.status);
          }
          return res.text().then(function(txt) {
            if (!txt) return;
            try {
              var j = JSON.parse(txt);
              if (j && j.ok === false) {
                throw new Error(j.error || j.message || 'Falha no relay de e-mail');
              }
            } catch (eParse) {
              if (eParse && eParse.message && eParse.name !== 'SyntaxError') throw eParse;
            }
          });
        }).catch(function(err) {
          window._ultimoDisparoRelayCTRS = 0;
          console.warn('Aviso no disparo de e-mail CTRS:', err);
          if (app && typeof app.notify === 'function') {
            app.notify('E-mail CTRS Não Enviado', 'O relatório foi salvo no histórico e copiado, mas o envio automático por e-mail falhou (' + (err && err.message ? err.message : 'rede') + ').', 'warning');
          }
        });
      } catch (e) {
        window._ultimoDisparoRelayCTRS = 0;
      }
    }
    var tipoUp = (tipo || 'INTEGRAÇÃO NOTÍCIA').trim().toUpperCase();
    var chaveJornal = 'INTEGRAÇÃO NOTÍCIA';
    if (tipoUp.indexOf('NOTÍCIA') !== -1 || tipoUp.indexOf('NOTICIA') !== -1 || tipoUp === 'IN') {
      chaveJornal = 'INTEGRAÇÃO NOTÍCIA';
    } else if (tipoUp === 'MG1') {
      chaveJornal = 'MG1';
    } else if (tipoUp === 'MG2') {
      chaveJornal = 'MG2';
    } else if (tipoUp.indexOf('GIRO') !== -1) {
      chaveJornal = 'GIRO MG2';
    } else {
      chaveJornal = tipoUp;
    }
    var metrics = Store.dashboardMetrics;
    if (metrics) {
      if (!metrics.telejornal) metrics.telejornal = {};
      if (!metrics.equipamento) metrics.equipamento = {};
      if (!metrics.telejornal[chaveJornal]) {
        metrics.telejornal[chaveJornal] = { conf: 0, nc: 0, canc: 0 };
      }
    }
    var ehCampoNC = function(val) {
      if (!val) return false;
      var v = String(val).trim().toUpperCase();
      return v.indexOf('NC') === 0 || v.indexOf('NÃO CONFORME') !== -1 || v.indexOf('NAO CONFORME') !== -1;
    };
    var ehCampoCancelado = function(val) {
      if (!val) return false;
      var v = String(val).trim().toUpperCase();
      return v.indexOf('CA') === 0 || v.indexOf('CANCELADO') !== -1;
    };
    var falhasEstruturadas = [];
    var accBlocksEnvio = document.querySelectorAll('#page-ctrs .acc-block');
    var contabilizouAlgumaTransmissao = false;
    var transmissoesSalvasHist = [];
    var equipamentosUsadosHist = [];
    var metricasContabilizadasHist = [];
    var fmtHoraCurta = function(val) {
      if (!val) return '—';
      var parts = val.trim().split(':');
      if (parts.length === 2) return parts[0] + 'h' + parts[1] + "'";
      return val.trim();
    };
    var fmtCodQual = function(val) {
      if (!val) return 'C';
      var v = val.trim().toUpperCase();
      if (v.indexOf('NC') === 0 || v.indexOf('NÃO CONFORME') !== -1) return 'NC';
      if (v.indexOf('CA') === 0 || v.indexOf('CANCELADO') !== -1) return 'NA';
      return 'C';
    };
    accBlocksEnvio.forEach(function(acc, idx) {
      var inputs = acc.querySelectorAll('input, select, textarea');
      var cidadeTx   = (inputs[0] && inputs[0].value.trim()) || '';
      var infraTx    = (inputs[1] && inputs[1].value.trim()) || '';
      if (infraTx === '__novo__') infraTx = '';
      var horaAbTx   = (inputs[2] && inputs[2].value.trim()) || '';
      var horaFmTx   = (inputs[3] && inputs[3].value.trim()) || '';
      var audioVal   = (inputs[4] && inputs[4].value.trim()) || '';
      var videoVal   = (inputs[5] && inputs[5].value.trim()) || '';
      var reporterTx = (inputs[6] && inputs[6].value.trim()) || '';
      var entradasTx = (inputs[7] && inputs[7].value.trim()) || '';
      var rcTx       = (inputs[8] && inputs[8].value.trim()) || '';
      var statusVal  = (inputs[9] && inputs[9].value.trim()) || '';
      var obsTx      = (inputs[10] && inputs[10].value.trim()) || '';
      var audioNC  = ehCampoNC(audioVal);
      var videoNC  = ehCampoNC(videoVal);
      var statusNC = ehCampoNC(statusVal);
      var temNCTx  = audioNC || videoNC || statusNC;
      var temCancTx = !temNCTx && (ehCampoCancelado(statusVal) || ehCampoCancelado(audioVal) || ehCampoCancelado(videoVal));
      var blocoAtivo = !!(infraTx || cidadeTx || horaAbTx || horaFmTx || reporterTx || entradasTx || rcTx || obsTx || temNCTx);
      if (idx > 0 && !blocoAtivo) return;
      if (idx === 0 && !blocoAtivo) {
        transmissoesSalvasHist.push({
          cidade: cidadeTx,
          infra: infraTx,
          horaAbert: fmtHoraCurta(horaAbTx),
          horaFim: fmtHoraCurta(horaFmTx),
          audioQ: fmtCodQual(audioVal),
          videoQ: fmtCodQual(videoVal),
          reporter: reporterTx,
          entradas: entradasTx,
          rc: rcTx,
          statusTx: fmtCodQual(statusVal),
          falhas: obsTx
        });
        return;
      }
      contabilizouAlgumaTransmissao = true;
      if (infraTx && equipamentosUsadosHist.indexOf(infraTx) === -1) {
        equipamentosUsadosHist.push(infraTx);
      }
      transmissoesSalvasHist.push({
        cidade: cidadeTx,
        infra: infraTx,
        horaAbert: fmtHoraCurta(horaAbTx),
        horaFim: fmtHoraCurta(horaFmTx),
        audioQ: fmtCodQual(audioVal),
        videoQ: fmtCodQual(videoVal),
        reporter: reporterTx,
        entradas: entradasTx,
        rc: rcTx,
        statusTx: fmtCodQual(statusVal),
        falhas: obsTx
      });
      var statusMetricaTx = temNCTx ? 'nc' : (temCancTx ? 'canc' : 'conf');
      metricasContabilizadasHist.push({
        telejornal: chaveJornal,
        equipamento: infraTx || '',
        status: statusMetricaTx
      });
      if (metrics && metrics.telejornal && metrics.telejornal[chaveJornal]) {
        metrics.telejornal[chaveJornal][statusMetricaTx] = (metrics.telejornal[chaveJornal][statusMetricaTx] || 0) + 1;
      }
      if (infraTx && metrics && metrics.equipamento) {
        if (!metrics.equipamento[infraTx]) {
          metrics.equipamento[infraTx] = { conf: 0, nc: 0, canc: 0 };
        }
        metrics.equipamento[infraTx][statusMetricaTx] = (metrics.equipamento[infraTx][statusMetricaTx] || 0) + 1;
      }
      if (temNCTx) {
        var itensNC = [];
        if (audioNC)  itensNC.push('Qualidade do Áudio: NC');
        if (videoNC)  itensNC.push('Qualidade do Vídeo: NC');
        if (statusNC) itensNC.push('Status da Transmissão: NC');
        var partesDesc = ['Transmissão Vivo ' + (idx + 1) + ' (' + chaveJornal + ')'];
        if (infraTx) partesDesc.push('Equipamento: ' + infraTx);
        if (cidadeTx) partesDesc.push('Local: ' + cidadeTx);
        if (itensNC.length > 0) partesDesc.push('Não Conformidade(s): ' + itensNC.join(' | '));
        if (obsTx) partesDesc.push('Observações: ' + obsTx);
        var tagsOc = ['Relatório TV', chaveJornal, 'Automática'];
        if (infraTx) tagsOc.push(infraTx);
        falhasEstruturadas.push({
          equipamento: infraTx || '',
          titulo: infraTx
            ? ('Falha em Transmissão — ' + infraTx + ' (' + chaveJornal + ')')
            : ('Falha em Relatório TV (' + chaveJornal + ')'),
          desc: partesDesc.join(' · '),
          tags: tagsOc
        });
      }
    });
    if (!contabilizouAlgumaTransmissao && metrics && metrics.telejornal && metrics.telejornal[chaveJornal]) {
      metrics.telejornal[chaveJornal].conf = (metrics.telejornal[chaveJornal].conf || 0) + 1;
      metricasContabilizadasHist.push({
        telejornal: chaveJornal,
        equipamento: '',
        status: 'conf'
      });
    }
    if (typeof window.salvarDashboardMetricsStore === 'function') {
      window.salvarDashboardMetricsStore();
    }
    if (typeof window.renderDashboards === 'function') {
      window.renderDashboards();
    }
    var falhasEncontradas = falhasEstruturadas.map(function(f) { return f.desc; });
    var novasOcorrenciasCriadas = 0;
    var isUberlandia = praca.indexOf('Uber') !== -1;
    var tituloRelatorio = isUberlandia ? ('Relatório de Transmissão — ' + tipo) : ('Checklist CTRS — ' + tipo + ' (' + praca + ')');
    var idsOcorrenciasGeradasHist = falhasEstruturadas.map(function(_, idx) {
      return 'oc_auto_' + Date.now() + '_' + idx;
    });
    var dadosCTRSHist = {
      dataFmt: resultado.dataFmt || '',
      praca: praca,
      tipo: tipo,
      chaveJornal: chaveJornal,
      obs: obs,
      operador: usuarioAtual,
      destinatario: destinatario,
      assunto: assuntoFinal,
      transmissoes: transmissoesSalvasHist,
      metricasContabilizadas: metricasContabilizadasHist,
      idsOcorrenciasGeradas: idsOcorrenciasGeradasHist
    };
    var marcadorJsonHist = Markers.encode('CTRS', dadosCTRSHist);
    falhasEstruturadas.forEach(function(fObj, idx) {
      novasOcorrenciasCriadas++;
      var eqIdVinc = '';
      if (fObj.equipamento && Array.isArray(Store.catalogoEquipamentos)) {
        var eqMatch = Store.catalogoEquipamentos.find(function(e) {
          return e && e.nome && e.nome.toUpperCase() === fObj.equipamento.toUpperCase();
        });
        if (eqMatch) eqIdVinc = eqMatch.id;
      }
      var ocIdNovo = idsOcorrenciasGeradasHist[idx] || ('oc_auto_' + Date.now() + '_' + idx);
      var novaOc = {
        id:             ocIdNovo,
        titulo:         fObj.titulo,
        equipamento:    fObj.equipamento || '',
        equipamento_id: eqIdVinc,
        telejornal:     chaveJornal,
        prio:           'Alta',
        cat:            'Telejornal / Transmissão ao Vivo',
        resp:           'Equipe do Turno (Todos)',
        criadoPor:      usuarioAtual,
        local:          praca,
        prazo:          '12:00',
        desc:           fObj.desc + marcadorJsonHist,
        mine:           false,
        tags:           fObj.tags,
        status:         'aberta',
        criado:         Date.now(),
        dataCriacao:    nowStr,
        resolucao:      { statusRes: 'Aberta', criadoPor: usuarioAtual },
        praca:          praca,
        htmlRelatorio:  htmlFinal,
        dadosCTRS:      dadosCTRSHist
      };
      Store.ocorrencias = [novaOc].concat(Store.ocorrencias || []);
    });
    if (novasOcorrenciasCriadas > 0 && typeof window.save === 'function') {
      window.save(Store.ocorrencias, null, true);
    }
    if (typeof window.renderCatalogoEquipamentos === 'function') {
      window.renderCatalogoEquipamentos();
    }
    var eqResumoHist = equipamentosUsadosHist.length > 0
      ? equipamentosUsadosHist.join(', ')
      : 'Equipamentos de Transmissão / CTRS';
    var novoHist = {
      id:            'h_ctrs_' + Date.now(),
      tipo:          'relatorio',
      subtipo:       isUberlandia ? 'Relatório Transmissão' : 'CTRS Transmissão',
      titulo:        tituloRelatorio,
      equipamento:   eqResumoHist,
      categoria:     'Transmissão CTRS',
      local:         praca,
      dataCriacao:   nowStr,
      criadoPor:     usuarioAtual,
      descCriacao:   'Relatório enviado para ' + destinatario + (equipamentosUsadosHist.length > 0 ? (' · Equipamento(s): ' + eqResumoHist) : '') + '. ' + (falhasEncontradas.length > 0 ? (falhasEncontradas.length + ' falha(s) identificada(s).') : 'Todas as transmissões em conformidade.'),
      status:        falhasEncontradas.length > 0 ? 'Com Não Conformidade' : 'Conforme',
      dataResolucao: nowStr,
      resolvidoPor:  usuarioAtual,
      descResolucao: 'Relatório emitido por ' + usuarioAtual + ' e enviado para ' + destinatario + '.' + marcadorJsonHist,
      praca:         praca,
      htmlRelatorio: htmlFinal,
      dadosCTRS:     dadosCTRSHist
    };
    Store.historicoSeedData = [novoHist].concat(Store.historicoSeedData || []);
    if (typeof window.saveHistorico === 'function') {
      window.saveHistorico(Store.historicoSeedData, novoHist);
    }
    if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-enviar-relatorio-ctrs');
    limparFormularioCTRS(false);
    app.requestRender(false);
    if (novasOcorrenciasCriadas > 0) {
      if (typeof window.adicionarNotificacao === 'function') {
        window.adicionarNotificacao('Relatório Enviado (Ocorrência Criada)', 'Relatório enviado para ' + destinatario + ' e ' + novasOcorrenciasCriadas + ' ocorrência(s) gerada(s) no Dashboard.', 'warning');
      }
    } else {
      if (typeof window.adicionarNotificacao === 'function') {
        window.adicionarNotificacao('Relatório TV Enviado', 'Relatório enviado para ' + destinatario + ' e registrado no Histórico.', 'success');
      }
    }
  }
  window.confirmarEnvioRelatorioCTRS = confirmarEnvioRelatorioCTRS;

  if (app.UI && typeof app.UI.registrarAutosaveListener === 'function') {
    app.UI.registrarAutosaveListener('page-ctrs', salvarRascunhoRelatorioTV);
  }
  EventBus.on('cloud:sync', sincronizarEquipeNuvem);
  });
})(window, document, window.TVApp);
