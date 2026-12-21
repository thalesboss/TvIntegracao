(function (window, document) {
  'use strict';

  var KEYS = Object.freeze({
    USER_NAME:          'tv_user_name_v1',
    USER_EMAIL:         'tv_user_email_v1',
    USER_TAG:           'tv_user_tag_v1',
    USER_CARGO:         'tv_user_cargo_v1',
    USER_PHOTO:         'tv_user_photo_v1',
    PRACA:              'tv_praca_ativa',
    TURNO_ATIVO:        'tv_turno_ativo_v1',
    OCORRENCIAS_CACHE:  'tv_ocorrencias_cache_v2',
    HISTORICO_CACHE:    'tv_historico_seed_v2',
    ORCAMENTO_CACHE:    'tv_orcamento_seed_v2',
    EQUIPAMENTOS_CACHE: 'tv_equipamentos_catalogo_v1',
    EQUIPAMENTOS_ORDEM: 'tv_equipamentos_ordem_custom_v1',
    CHECKLIST_CACHE:    'tv_checklist_itens_cache_v2',
    CHECKLIST_REC:      'tv_checklist_recorrencias_v1',
    NOTIF_CACHE:        'tv_notificacoes_v2',
    NOTIF_DISMISSED:    'tv_notificacoes_dismissed_v2',
    CONFIG_PREFS:       'tv_config_prefs_v1',
    EQUIPE_JORNALISMO:  'tv_equipe_jornalismo_v3',
    SUPABASE_URL:       'tv_supabase_url',
    SUPABASE_KEY:       'tv_supabase_key',
    AUTH_TOKEN:         'tv_auth_access_token_v1',
    AUTH_EXPIRES:       'tv_auth_expires_at_v1'
  });

  /* ─── 1. Camada de Segurança (XSS, Sanitização DOM, URLs e Impressão Segura) ─── */
  var Security = {
    escapeHTML: function (str) {
      if (str === null || str === undefined) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    },

    /* Segura para interpolar dentro de onclick="fn('...')" em atributos HTML */
    escapeJSString: function (str) {
      if (str === null || str === undefined) return '';
      var jsEscaped = String(str)
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '\\"')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
      return Security.escapeHTML(jsEscaped);
    },

    sanitizeIdAttr: function (id) {
      if (id === null || id === undefined) return '';
      return String(id).replace(/[^a-zA-Z0-9_.:-]/g, '');
    },

    sanitizeMediaUrl: function (urlStr) {
      if (!urlStr || typeof urlStr !== 'string') return '';
      var u = urlStr.trim();
      if (/^https?:\/\//i.test(u)) return Security.escapeHTML(u);
      if (/^data:(image\/(jpeg|jpg|png|gif|webp|bmp)|video\/(mp4|webm|ogg|quicktime)|application\/pdf);base64,[a-z0-9+/=\s]+$/i.test(u)) {
        return u.replace(/\s+/g, '');
      }
      if (/^blob:https?:\/\//i.test(u) || /^blob:null\//i.test(u)) return Security.escapeHTML(u);
      if (/^assets\/[a-z0-9_./-]+\.(png|jpe?g|webp|gif)(\?v=[a-z0-9._-]+)?$/i.test(u) && u.indexOf('..') === -1) {
        return Security.escapeHTML(u);
      }
      return '';
    },

    sanitizeCssBgUrl: function (rawCssUrl) {
      if (!rawCssUrl || typeof rawCssUrl !== 'string') return '';
      var m = rawCssUrl.trim().match(/^url\(\s*['"]?([^'")]+)['"]?\s*\)$/i);
      var inner = m ? m[1] : rawCssUrl.trim();
      var safe = Security.sanitizeMediaUrl(inner);
      if (!safe) return '';
      return 'url("' + safe.replace(/"/g, '') + '")';
    },

    sanitizeExternalUrl: function (urlStr) {
      if (!urlStr || typeof urlStr !== 'string') return '';
      var u = urlStr.trim();
      if (!u) return '';
      if (/^(javascript|vbscript|data|file|blob):/i.test(u)) return '';
      if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
      try {
        var parsed = new URL(u);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
        return parsed.href;
      } catch (e) {
        return '';
      }
    },

    /* Sanitiza HTML de relatórios persistidos removendo scripts, iframes e event handlers inline */
    sanitizeReportHTML: function (dirtyHtml) {
      if (!dirtyHtml || typeof dirtyHtml !== 'string') return '';
      if (typeof DOMParser === 'undefined') {
        return Security.escapeHTML(dirtyHtml);
      }
      try {
        var doc = new DOMParser().parseFromString(dirtyHtml, 'text/html');
        var blockedTags = doc.querySelectorAll('script, iframe, object, embed, applet, meta, link, base, form, svg, math');
        blockedTags.forEach(function (el) { el.remove(); });
        var allEls = doc.body ? doc.body.querySelectorAll('*') : [];
        allEls.forEach(function (el) {
          Array.prototype.slice.call(el.attributes).forEach(function (attr) {
            var name = attr.name.toLowerCase();
            var val = String(attr.value || '').trim();
            if (name.indexOf('on') === 0 || name === 'srcdoc') {
              el.removeAttribute(attr.name);
            } else if ((name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action') && /^(javascript|vbscript|data:text\/html)/i.test(val)) {
              el.removeAttribute(attr.name);
            } else if (name === 'style' && /(expression\s*\(|javascript:|url\s*\(\s*['"]?\s*javascript:)/i.test(val)) {
              el.removeAttribute(attr.name);
            }
          });
        });
        return doc.body ? doc.body.innerHTML : '';
      } catch (e) {
        return Security.escapeHTML(dirtyHtml);
      }
    },

    /* Abre janela isolada (sem acesso a window.opener) para impressão/PDF */
    openSafePrintWindow: function (htmlDoc, autoPrintDelayMs) {
      var w = window.open('', '_blank');
      if (!w) {
        notify('Pop-up Bloqueado', 'Permita pop-ups no navegador para visualizar e salvar o PDF.', 'warning');
        return null;
      }
      try { w.opener = null; } catch (e) {}
      w.document.open();
      w.document.write(htmlDoc);
      w.document.close();
      if (autoPrintDelayMs && autoPrintDelayMs > 0) {
        setTimeout(function () {
          try { w.focus(); w.print(); } catch (eP) {}
        }, autoPrintDelayMs);
      }
      return w;
    }
  };

  /* ─── 2. Utilitário Coeso de Marcadores JSON Legados (CTRS / RONDA / REC) ─── */
  var Markers = {
    REGEX_ALL: /<!--(?:CTRS|RONDA|REC)_JSON:[^>]+-->/g,

    strip: function (text) {
      if (text === null || text === undefined) return '';
      return String(text).replace(Markers.REGEX_ALL, '').trim();
    },

    encode: function (kind, obj) {
      if (!kind || !obj || typeof obj !== 'object') return '';
      try {
        return '<!--' + String(kind).toUpperCase() + '_JSON:' + encodeURIComponent(JSON.stringify(obj)) + '-->';
      } catch (e) {
        return '';
      }
    },

    extract: function (text, kind) {
      if (!text || typeof text !== 'string' || !kind) return null;
      var tag = '<!--' + String(kind).toUpperCase() + '_JSON:';
      if (text.indexOf(tag) === -1) return null;
      try {
        var re = new RegExp('<!--' + String(kind).toUpperCase() + '_JSON:([^>]+)-->');
        var m = text.match(re);
        return (m && m[1]) ? JSON.parse(decodeURIComponent(m[1])) : null;
      } catch (e) {
        return null;
      }
    }
  };

  /* ─── 3. Camada Segura de Persistência Local (localStorage) ─── */
  var Storage = {
    getText: function (key, fallback) {
      try {
        var val = localStorage.getItem(key);
        return (val !== null && val !== undefined) ? val : (fallback !== undefined ? fallback : '');
      } catch (e) {
        return fallback !== undefined ? fallback : '';
      }
    },
    setText: function (key, val) {
      try {
        localStorage.setItem(key, String(val));
        return true;
      } catch (e) {
        return false;
      }
    },
    getJSON: function (key, fallback) {
      try {
        var raw = localStorage.getItem(key);
        if (!raw) return fallback;
        var parsed = JSON.parse(raw);
        return (parsed !== null && parsed !== undefined) ? parsed : fallback;
      } catch (e) {
        return fallback;
      }
    },
    setJSON: function (key, val) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
        return true;
      } catch (e) {
        /* Fallback defensivo contra QuotaExceededError removendo dataUrls pesados em anexos */
        try {
          if (Array.isArray(val)) {
            var slim = Storage.stripHeavyMediaForCache(val);
            localStorage.setItem(key, JSON.stringify(slim));
            return true;
          }
        } catch (e2) {}
        return false;
      }
    },
    stripHeavyMediaForCache: function (list) {
      if (!Array.isArray(list)) return list;
      var stripAnx = function (arr) {
        if (!Array.isArray(arr)) return arr;
        return arr.map(function (a) {
          if (!a || typeof a !== 'object') return a;
          var copy = Object.assign({}, a);
          delete copy.fileObj;
          delete copy._uploading;
          delete copy._uploadPromise;
          if (copy.dataUrl && (String(copy.dataUrl).indexOf('blob:') === 0 || String(copy.dataUrl).length > 8192)) {
            delete copy.dataUrl;
          }
          return copy;
        });
      };
      return list.map(function (item) {
        if (!item || typeof item !== 'object') return item;
        var clone = Object.assign({}, item);
        if (Array.isArray(clone.anexos)) clone.anexos = stripAnx(clone.anexos);
        if (clone.resolucao && typeof clone.resolucao === 'object') {
          clone.resolucao = Object.assign({}, clone.resolucao);
          if (Array.isArray(clone.resolucao.anexos)) {
            clone.resolucao.anexos = stripAnx(clone.resolucao.anexos);
          }
        }
        if (clone.dadosRecebimento && typeof clone.dadosRecebimento === 'object') {
          clone.dadosRecebimento = Object.assign({}, clone.dadosRecebimento);
          if (Array.isArray(clone.dadosRecebimento.anexos)) {
            clone.dadosRecebimento.anexos = stripAnx(clone.dadosRecebimento.anexos);
          }
        }
        return clone;
      });
    },
    remove: function (key) {
      try {
        localStorage.removeItem(key);
      } catch (e) {}
    }
  };

  /* ─── 4. Barramento de Eventos (EventBus) para Baixo Acoplamento ─── */
  var _listeners = {};
  var EventBus = {
    on: function (event, fn) {
      if (!event || typeof fn !== 'function') return;
      if (!_listeners[event]) _listeners[event] = [];
      _listeners[event].push(fn);
    },
    off: function (event, fn) {
      if (!_listeners[event]) return;
      _listeners[event] = _listeners[event].filter(function (h) { return h !== fn; });
    },
    emit: function (event, payload) {
      var list = _listeners[event];
      if (!list || list.length === 0) return;
      list.slice().forEach(function (fn) {
        try { fn(payload); } catch (err) {
          console.warn('[TVApp.EventBus] Erro em listener de "' + event + '":', err);
        }
      });
    }
  };

  /* ─── 5. Sessão & Controle de Acesso Baseado em Perfil (RBAC) ─── */
  var Session = {
    getUserName: function () {
      var stored = Storage.getText(KEYS.USER_NAME, '').trim();
      if (stored) return stored;
      var upName = document.getElementById('up-name');
      if (upName && upName.textContent && upName.textContent.trim()) {
        return upName.textContent.trim();
      }
      return 'Operador';
    },
    getUserEmail: function () {
      return Storage.getText(KEYS.USER_EMAIL, '').trim();
    },
    getUserTag: function () {
      return Storage.getText(KEYS.USER_TAG, 'Tecnico').trim() || 'Tecnico';
    },
    getUserCargo: function () {
      return Storage.getText(KEYS.USER_CARGO, 'Técnico de Operações').trim();
    },
    getPracaAtual: function () {
      var salva = Storage.getText(KEYS.PRACA, '');
      if (salva === 'Juiz de Fora' || salva === 'Uberlândia' || salva === 'Uberlandia') {
        return salva === 'Uberlandia' ? 'Uberlândia' : salva;
      }
      return 'Juiz de Fora';
    },
    getAccessToken: function () {
      var token = Storage.getText(KEYS.AUTH_TOKEN, '').trim();
      if (!token) return '';
      var expRaw = Number(Storage.getText(KEYS.AUTH_EXPIRES, '0'));
      if (expRaw > 0 && Date.now() >= (expRaw - 30000)) {
        Storage.remove(KEYS.AUTH_TOKEN);
        Storage.remove(KEYS.AUTH_EXPIRES);
        return '';
      }
      return token;
    },
    setAccessToken: function (token, expiresAtMs) {
      if (!token) {
        Storage.remove(KEYS.AUTH_TOKEN);
        Storage.remove(KEYS.AUTH_EXPIRES);
        return;
      }
      Storage.setText(KEYS.AUTH_TOKEN, String(token).trim());
      if (expiresAtMs && Number(expiresAtMs) > 0) {
        Storage.setText(KEYS.AUTH_EXPIRES, String(Number(expiresAtMs)));
      } else {
        Storage.remove(KEYS.AUTH_EXPIRES);
      }
    },
    clearAccessToken: function () {
      Storage.remove(KEYS.AUTH_TOKEN);
      Storage.remove(KEYS.AUTH_EXPIRES);
    },
    hasRole: function (allowedRoles, actionLabel, silent) {
      var currentTag = Session.getUserTag();
      var list = Array.isArray(allowedRoles) ? allowedRoles : ['TI/ADM', 'Gestor'];
      var ok = list.some(function (r) { return String(r).toLowerCase() === currentTag.toLowerCase(); });
      if (!ok && !silent) {
        notify(
          'Permissão Restrita',
          'A ação "' + (actionLabel || 'solicitada') + '" requer perfil ' + list.join(' ou ') + ' (seu perfil: ' + currentTag + ').',
          'warning'
        );
      }
      return ok;
    },
    clearUserSession: function () {
      Storage.remove(KEYS.USER_NAME);
      Storage.remove(KEYS.USER_EMAIL);
      Storage.remove(KEYS.USER_TAG);
      Storage.remove(KEYS.USER_CARGO);
      Storage.remove(KEYS.TURNO_ATIVO);
      try { sessionStorage.removeItem(KEYS.TURNO_ATIVO); } catch (e) {}
      Storage.remove(KEYS.AUTH_TOKEN);
      Storage.remove(KEYS.AUTH_EXPIRES);
      Store.operadorUuidAtual = null;
      window._operadorLoginPendente = null;
    }
  };

  /* ─── 6. Estado Centralizado da Aplicação (Single Source of Truth) ─── */
  var Store = {
    ocorrencias: [],
    historicoSeedData: [],
    lixeiraData: [],
    notificacoesStore: [],
    notificacoesDispensadas: [],
    uploadedFilesStore: {},
    catalogoEquipamentos: [],
    orcamentoSeedData: [],
    checklistItems: [],
    itemDetalhesAtual: null,
    resolverAtualId: null,
    operadorUuidAtual: null,
    historicoFiltroCategoria: 'todos',
    dashboardMetrics: {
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
    }
  };

  /* Mantém compatibilidade bidirecional segura com referências legadas em window.* */
  [
    ['ocorrencias', 'ocorrencias'],
    ['historicoSeedData', 'historicoSeedData'],
    ['lixeiraData', 'lixeiraData'],
    ['notificacoesStore', 'notificacoesStore'],
    ['notificacoesDispensadas', 'notificacoesDispensadas'],
    ['uploadedFilesStore', 'uploadedFilesStore'],
    ['catalogoEquipamentos', 'catalogoEquipamentos'],
    ['orcamentoSeedData', 'orcamentoSeedData'],
    ['checklistItems', 'checklistItems'],
    ['dashboardMetrics', 'dashboardMetrics'],
    ['OPERADOR_UUID_ATUAL', 'operadorUuidAtual']
  ].forEach(function (pair) {
    var winProp = pair[0];
    var storeProp = pair[1];
    try {
      Object.defineProperty(window, winProp, {
        configurable: true,
        enumerable: true,
        get: function () { return Store[storeProp]; },
        set: function (v) { Store[storeProp] = v; }
      });
    } catch (e) {}
  });

  /* Pacote Criptografado Oficial da Estação (único ponto centralizado de fallback) */
  var DEFAULT_ENCRYPTED_CREDENTIALS = Object.freeze({
    salt: 'f37eefee9195919adb5b14e12f9bb900',
    iv: 'b0e029893d4f1f0ee49d624b',
    data: '8eeb4d7fd875a35c8abad781fcbe3e75f0dd0ed777735a5f79619486690b4a1c48951c48f6f7ee6d277195ada6873a13314618584d00b688c8e4096a39f687d74c7b815644a7e8e01497277b761991442ff16fdf10cf0722b1cfdb621a400ae045bbbfc5131d46e18539a6e2af19c2c8741a8a5bc48860751a'
  });

  window.ENCRYPTED_TV_CREDENTIALS = window.ENCRYPTED_TV_CREDENTIALS ||
    (window.ENV_CONFIG && window.ENV_CONFIG.ENCRYPTED_CREDENTIALS && window.ENV_CONFIG.ENCRYPTED_CREDENTIALS.data
      ? window.ENV_CONFIG.ENCRYPTED_CREDENTIALS
      : DEFAULT_ENCRYPTED_CREDENTIALS);

  /* ─── 7. Gerenciador de Módulos Independentes (Ciclo de Vida Desacoplado) ─── */
  var _modules = [];
  var _booted = false;

  function registerModule(name, initFn) {
    if (typeof initFn !== 'function') return;
    if (_booted) {
      try { initFn(TVApp); } catch (err) {
        console.error('[TVApp] Falha ao iniciar módulo tardio "' + name + '":', err);
      }
      return;
    }
    _modules.push({ name: name, init: initFn });
  }

  function boot() {
    if (_booted) return;
    _booted = true;
    for (var i = 0; i < _modules.length; i++) {
      try {
        _modules[i].init(TVApp);
      } catch (err) {
        console.error('[TVApp] Erro ao inicializar módulo "' + _modules[i].name + '":', err);
      }
    }
    if (typeof window.lucide !== 'undefined' && typeof window.lucide.createIcons === 'function') {
      try { window.lucide.createIcons(); } catch (e) {}
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    setTimeout(boot, 0);
  }

  var EMAIL_RELAY_CIPHER_HEX = '600372db75dd2608b049234b3e51191a07f1f6a9b4cd4abcfd46062c3db50ddd1d0be59ac4cde3e6a5f2d012fbc36b5bee9e2506e8389c1bf7c80845a8f28224c11271ee853839525eedfba4ddce7e8cfdaa66d4193bbfed73f816cdd5adf82819d7c810bc35faf7b6b02a3802dbd5306262';
  function getEmailRelayUrl() {
    var envRelay = (window.ENV_CONFIG && window.ENV_CONFIG.EMAIL_RELAY_URL) ? String(window.ENV_CONFIG.EMAIL_RELAY_URL).trim() : '';
    if (envRelay && envRelay.indexOf('https://') === 0) {
      var safeEnvRelay = Security.sanitizeExternalUrl(envRelay);
      if (safeEnvRelay && safeEnvRelay.indexOf('https://') === 0) return safeEnvRelay;
    }
    var k = 'TVI_Internal_Relay_Token_v2_2026';
    var hex = EMAIL_RELAY_CIPHER_HEX;
    var out = '';
    for (var idx = 0; idx < hex.length / 2; idx++) {
      var h = (2166136261 ^ idx) >>> 0;
      for (var j = 0; j < k.length; j++) {
        h = (h ^ k.charCodeAt(j)) >>> 0;
        h = Math.imul(h, 16777619) >>> 0;
      }
      h = (h ^ (h >>> 13)) >>> 0;
      h = Math.imul(h, 0x5bd1e995) >>> 0;
      var mask = ((h ^ (h >>> 15)) >>> 0) & 0xFF;
      var byteVal = parseInt(hex.substr(idx * 2, 2), 16);
      out += String.fromCharCode(byteVal ^ mask);
    }
    var safeOut = Security.sanitizeExternalUrl(out);
    return (safeOut && safeOut.indexOf('https://') === 0) ? safeOut : '';
  }

  /* ─── 8. Utilitários Puros de Data, Prioridade, Agrupamento e UI ─── */
  function formatDataHoraLocal(dateInput) {
    var d = (dateInput && (typeof dateInput === 'number' || typeof dateInput === 'string' || dateInput instanceof Date))
      ? new Date(dateInput)
      : new Date();
    if (isNaN(d.getTime())) d = new Date();
    var p2 = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }

  function prioLine(prio) { return prio === 'Alta' ? 'pl-r' : prio === 'Média' ? 'pl-y' : 'pl-g'; }
  function tagClass(prio) { return prio === 'Alta' ? 'tag-r' : prio === 'Média' ? 'tag-y' : 'tag-g'; }

  function isOcorrenciaVencida(oc) {
    if (!oc || oc.status !== 'aberta') return false;
    if (Array.isArray(oc.tags) && oc.tags.indexOf('Atrasada') !== -1) return true;
    if (oc.prazo) {
      var parts = String(oc.prazo).trim().split(':');
      if (parts.length === 2) {
        var hh = parseInt(parts[0], 10);
        var mm = parseInt(parts[1], 10);
        if (!isNaN(hh) && !isNaN(mm) && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
          var now = new Date();
          var base = parseDataSegura(oc.criado || oc.dataCriacao);
          var pTime = base ? new Date(base.getTime()) : new Date(now.getTime());
          pTime.setHours(hh, mm, 0, 0);
          /* Se o prazo (HH:mm) for anterior ao horário de criação no mesmo dia (ex.: turno noturno 23h -> 01h), vence no dia seguinte */
          if (base && pTime.getTime() < base.getTime()) {
            pTime.setDate(pTime.getDate() + 1);
          }
          if (now.getTime() > pTime.getTime()) return true;
        }
      }
    }
    return false;
  }

  function isOcorrenciaDiaAnterior(oc) {
    if (!oc || !oc.criado) return false;
    var dataOc = new Date(Number(oc.criado) || oc.criado);
    if (isNaN(dataOc.getTime())) return false;
    var hoje = new Date();
    var diaOc = new Date(dataOc.getFullYear(), dataOc.getMonth(), dataOc.getDate());
    var diaHoje = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    return diaOc < diaHoje;
  }

  function isOcorrenciaNova(oc) {
    if (!oc || !oc.criado) return false;
    var timestampCriacao = Number(oc.criado) || oc.criado;
    if (isNaN(timestampCriacao)) return false;
    var diffHoras = (Date.now() - timestampCriacao) / (1000 * 60 * 60);
    return diffHoras >= 0 && diffHoras < 24;
  }

  function parseDataSegura(val) {
    if (!val) return null;
    if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
    if (typeof val === 'number') {
      var dNum = new Date(val);
      return isNaN(dNum.getTime()) ? null : dNum;
    }
    if (typeof val === 'string') {
      var s = val.trim();
      if (!s) return null;
      if (/^\d+$/.test(s)) {
        var dTs = new Date(Number(s));
        return isNaN(dTs.getTime()) ? null : dTs;
      }
      var mBr = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[\s·]+(\d{2}):(\d{2}))?/);
      if (mBr) {
        var dBr = new Date(parseInt(mBr[3], 10), parseInt(mBr[2], 10) - 1, parseInt(mBr[1], 10), parseInt(mBr[4] || '0', 10), parseInt(mBr[5] || '0', 10), 0);
        return isNaN(dBr.getTime()) ? null : dBr;
      }
      var dIso = new Date(s.replace(' ', 'T'));
      if (!isNaN(dIso.getTime())) return dIso;
    }
    return null;
  }

  function formatarDataHoraBR(val, fallback) {
    var d = parseDataSegura(val);
    if (!d) return (fallback !== undefined ? fallback : (typeof val === 'string' ? val : ''));
    var p2 = function (n) { return n < 10 ? '0' + n : String(n); };
    return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear() + ' · ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }

  function formatarTempoEmAberto(oc) {
    if (!oc || oc.status !== 'aberta') return null;
    var d = parseDataSegura(oc.criado || oc.dataCriacao);
    if (!d) return null;
    var diffMs = Math.max(0, Date.now() - d.getTime());
    var diffMin = Math.floor(diffMs / 60000);
    var diffHoras = Math.floor(diffMs / 3600000);
    var diffDias = Math.floor(diffHoras / 24);
    var label = '';
    if (diffHoras < 1) {
      label = 'Aberta há ' + Math.max(1, diffMin) + ' min';
    } else if (diffHoras < 24) {
      label = 'Aberta há ' + diffHoras + 'h';
    } else if (diffDias < 7) {
      var remH = diffHoras % 24;
      label = 'Aberta há ' + diffDias + 'd' + (remH > 0 ? (' ' + remH + 'h') : '');
    } else {
      label = 'Aberta há ' + diffDias + 'd';
    }
    var vencida = isOcorrenciaVencida(oc);
    if (vencida || diffHoras >= 48) {
      return { label: label, color: '#B91C1C', bg: '#FEF2F2', border: '#FECACA', level: 'high' };
    }
    if (diffHoras >= 12) {
      return { label: label, color: '#B45309', bg: '#FFFBEB', border: '#FDE68A', level: 'med' };
    }
    return { label: label, color: '#1D4ED8', bg: '#EFF6FF', border: '#BFDBFE', level: 'low' };
  }

  function formatDataRelativa(timestampOrStr) {
    var dateObj = parseDataSegura(timestampOrStr);
    if (!dateObj) return '';
    var now = new Date();
    var hojeZero = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var itemZero = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()).getTime();
    var diffDays = Math.round((hojeZero - itemZero) / (1000 * 60 * 60 * 24));
    var p2 = function (n) { return n < 10 ? '0' + n : String(n); };
    var horaStr = p2(dateObj.getHours()) + ':' + p2(dateObj.getMinutes());
    if (diffDays === 0) return 'Hoje · ' + horaStr;
    if (diffDays === 1) return 'Ontem · ' + horaStr;
    return p2(dateObj.getDate()) + '/' + p2(dateObj.getMonth() + 1) + '/' + dateObj.getFullYear() + ' · ' + horaStr;
  }

  function agruparPorDias(itens, fnData) {
    var now = new Date();
    var hojeZero = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var grupos = { hoje: [], ontem: [], anteriores: [] };
    (itens || []).forEach(function (item) {
      var valData = fnData ? fnData(item) : (item.criado || item.dataCriacao || item.dataExclusao);
      var dParsed = parseDataSegura(valData);
      var ts = dParsed ? dParsed.getTime() : Date.now();
      var d = new Date(ts);
      var itemZero = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      var diffDays = Math.round((hojeZero - itemZero) / (1000 * 60 * 60 * 24));
      if (diffDays <= 0) grupos.hoje.push(item);
      else if (diffDays === 1) grupos.ontem.push(item);
      else grupos.anteriores.push(item);
    });
    return [
      { key: 'hoje', titulo: 'Hoje', icone: 'calendar', items: grupos.hoje },
      { key: 'ontem', titulo: 'Ontem', icone: 'history', items: grupos.ontem },
      { key: 'anteriores', titulo: 'Dias Anteriores', icone: 'archive', items: grupos.anteriores }
    ];
  }

  function renderSecoesComCards(secoes, fnRenderCard) {
    var html = '';
    (secoes || []).forEach(function (sec) {
      if (sec.items && sec.items.length > 0) {
        html +=
          '<div class="oc-section-header" style="margin-top:14px;margin-bottom:10px;">' +
            '<span class="oc-section-title"><i data-lucide="' + Security.escapeHTML(sec.icone) + '" style="width:13px;height:13px;stroke-width:2.2;"></i> ' + Security.escapeHTML(sec.titulo) + '</span>' +
            '<span class="oc-section-count">' + sec.items.length + '</span>' +
            '<div class="oc-section-line"></div>' +
          '</div>' +
          sec.items.map(fnRenderCard).join('');
      }
    });
    return html;
  }

  var Utils = {
    formatDataHoraLocal: formatDataHoraLocal,
    prioLine: prioLine,
    tagClass: tagClass,
    isOcorrenciaVencida: isOcorrenciaVencida,
    isOcorrenciaDiaAnterior: isOcorrenciaDiaAnterior,
    isOcorrenciaNova: isOcorrenciaNova,
    parseDataSegura: parseDataSegura,
    formatarDataHoraBR: formatarDataHoraBR,
    formatarTempoEmAberto: formatarTempoEmAberto,
    formatDataRelativa: formatDataRelativa,
    agruparPorDias: agruparPorDias,
    renderSecoesComCards: renderSecoesComCards
  };

  /* ─── 9. Helpers Desacoplados de UI (Ícones Coalescidos, Autosave, Toast & Render) ─── */
  var _iconRafId = null;
  var _iconFullNeeded = false;
  var _iconRoots = [];
  var _autosaveTimers = {};

  function flushIcons() {
    _iconRafId = null;
    if (typeof window.lucide === 'undefined' || typeof window.lucide.createIcons !== 'function') {
      _iconFullNeeded = false;
      _iconRoots = [];
      return;
    }
    try {
      if (_iconFullNeeded || _iconRoots.length === 0) {
        window.lucide.createIcons();
      } else {
        var uniqueRoots = _iconRoots.slice();
        uniqueRoots.forEach(function (root) {
          if (root && root.isConnected) {
            try {
              window.lucide.createIcons({ root: root });
            } catch (eScoped) {
              window.lucide.createIcons();
            }
          }
        });
      }
    } catch (e) {}
    _iconFullNeeded = false;
    _iconRoots = [];
  }

  var UI = {
    refreshIcons: function (rootEl) {
      if (rootEl && rootEl.nodeType === 1) {
        if (_iconRoots.indexOf(rootEl) === -1) _iconRoots.push(rootEl);
      } else {
        _iconFullNeeded = true;
      }
      if (!_iconRafId) {
        var sched = typeof window.requestAnimationFrame === 'function'
          ? window.requestAnimationFrame
          : function (fn) { return setTimeout(fn, 16); };
        _iconRafId = sched(flushIcons);
      }
    },
    registrarAutosaveListener: function (pageId, salvarFn) {
      var page = document.getElementById(pageId);
      if (!page || typeof salvarFn !== 'function') return;
      function acao() {
        clearTimeout(_autosaveTimers[pageId]);
        _autosaveTimers[pageId] = setTimeout(function () { salvarFn(true); }, 500);
      }
      page.addEventListener('input', acao);
      page.addEventListener('change', acao);
    }
  };

  function notify(titulo, mensagem, tipo) {
    EventBus.emit('ui:toast', { titulo: titulo, mensagem: mensagem, tipo: tipo || 'info' });
  }

  function requestRender(force) {
    EventBus.emit('app:render', { force: !!force });
  }

  var TVApp = {
    KEYS: KEYS,
    Security: Security,
    Markers: Markers,
    Storage: Storage,
    EventBus: EventBus,
    Session: Session,
    Store: Store,
    Utils: Utils,
    UI: UI,
    notify: notify,
    requestRender: requestRender,
    getEmailRelayUrl: getEmailRelayUrl,
    registerModule: registerModule,
    boot: boot
  };

  /* Aliases globais utilitários usados pelos templates e módulos */
  window.TVApp = TVApp;
  window.escapeHTML = Security.escapeHTML;
  window.escapeJSString = Security.escapeJSString;
  window.sanitizeIdAttr = Security.sanitizeIdAttr;
  window.sanitizeMediaUrl = Security.sanitizeMediaUrl;
  window.sanitizeReportHTML = Security.sanitizeReportHTML;
  window.openSafePrintWindow = Security.openSafePrintWindow;
  window.obterTagPerfilAtual = Session.getUserTag;
  window.verificarPermissaoPerfil = Session.hasRole;
  window.getUsuarioAtual = Session.getUserName;
  window.formatDataHoraLocal = formatDataHoraLocal;
  window.prioLine = prioLine;
  window.tagClass = tagClass;
  window.isOcorrenciaVencida = isOcorrenciaVencida;
  window.isOcorrenciaDiaAnterior = isOcorrenciaDiaAnterior;
  window.isOcorrenciaNova = isOcorrenciaNova;
  window.parseDataSegura = parseDataSegura;
  window.formatarDataHoraBR = formatarDataHoraBR;
  window.formatarTempoEmAberto = formatarTempoEmAberto;
  window.formatDataRelativa = formatDataRelativa;
  window.agruparPorDias = agruparPorDias;
  window.renderSecoesComCards = renderSecoesComCards;
  window.registrarAutosaveListener = UI.registrarAutosaveListener;
})(window, document);
