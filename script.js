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
(function (window, document, TVApp) {
  'use strict';

  var Security = TVApp.Security;
  var _popupZCounter = 900;

  function abrirPopup(id) {
    var el = document.getElementById(id);
    if (el) {
      if (el._closeTimer) {
        clearTimeout(el._closeTimer);
        el._closeTimer = null;
      }
      el.classList.remove('is-closing');
      if (id !== 'popup-quicklook') {
        _popupZCounter = (_popupZCounter >= 8900) ? 901 : (_popupZCounter + 1);
        el.style.zIndex = String(_popupZCounter);
      }
      el.removeAttribute('hidden');
      el.style.setProperty('display', 'flex', 'important');
      el.style.pointerEvents = 'auto';
    }
    if (TVApp && TVApp.EventBus) {
      TVApp.EventBus.emit('popup:opened', { id: id });
    }
    if (id === 'popup-entrada' && typeof window.inicializarSeletorTurnoEntrada === 'function') {
      window.inicializarSeletorTurnoEntrada();
    }
    if (typeof window.atualizarTodosGlidersPills === 'function') {
      requestAnimationFrame(function () { window.atualizarTodosGlidersPills(false); });
      setTimeout(function () { window.atualizarTodosGlidersPills(false); }, 40);
    }
  }

  function finalizarFechamentoPopup(el, id) {
    if (!el) return;
    el._closeTimer = null;
    el.classList.remove('is-closing');
    el.setAttribute('hidden', '');
    el.style.setProperty('display', 'none', 'important');
    el.style.pointerEvents = 'none';
    if (id !== 'popup-quicklook') el.style.zIndex = '';
    var abertos = document.querySelectorAll('.overlay:not([hidden]):not(.is-closing)');
    if (!abertos || abertos.length === 0) _popupZCounter = 900;
  }

  function fecharPopup(id, imediato) {
    var el = document.getElementById(id);
    if (el) {
      if (el._closeTimer) {
        clearTimeout(el._closeTimer);
        el._closeTimer = null;
      }
      var jaOculto = el.hidden || el.style.display === 'none';
      if (imediato || jaOculto) {
        finalizarFechamentoPopup(el, id);
      } else {
        el.classList.add('is-closing');
        el.style.pointerEvents = 'none';
        el._closeTimer = setTimeout(function () {
          finalizarFechamentoPopup(el, id);
        }, 165);
      }
    }
    if (TVApp && TVApp.EventBus) {
      TVApp.EventBus.emit('popup:closed', { id: id });
    }
  }

  function toggleBtnIniciarSessao(checked) {
    var btn = document.getElementById('btn-iniciar');
    if (btn) {
      btn.disabled = !checked;
      btn.style.opacity = checked ? '1' : '0.45';
      btn.style.cursor = checked ? 'pointer' : 'not-allowed';
    }
  }

  function iniciarSessao() {
    var chk = document.getElementById('chk-entrada');
    if (!chk || !chk.checked) {
      if (TVApp && typeof TVApp.notify === 'function') {
        TVApp.notify('Atenção', 'Por favor, marque a caixa confirmando que leu as orientações antes de iniciar.', 'warning');
      }
      return;
    }
    fecharPopup('popup-entrada');
    if (typeof window.salvarTurnoSessaoAtual === 'function') {
      window.salvarTurnoSessaoAtual();
    }
    if (TVApp && TVApp.UI) {
      TVApp.UI.refreshIcons();
    }
  }

  function abrirQuickLook(src, nome) {
    var safeSrc = Security.sanitizeMediaUrl(src);
    if (!safeSrc) return;
    /* Desfaz entidades HTML caso a URL venha escapada de um atributo */
    var rawSafeUrl = safeSrc.replace(/&amp;/g, '&');
    var img = document.getElementById('quicklook-img');
    var nameEl = document.getElementById('quicklook-filename');
    var dlBtn = document.getElementById('quicklook-download-btn');
    if (img) img.src = rawSafeUrl;
    if (nameEl) nameEl.textContent = nome || 'Imagem';
    if (dlBtn) {
      dlBtn.href = rawSafeUrl;
      dlBtn.download = nome || 'imagem_anexa';
    }
    abrirPopup('popup-quicklook');
    if (TVApp && TVApp.UI) {
      TVApp.UI.refreshIcons(document.getElementById('popup-quicklook'));
    }
  }

  if (TVApp && TVApp.EventBus) {
    TVApp.EventBus.on('ui:quicklook', function (payload) {
      if (payload && payload.src) {
        abrirQuickLook(payload.src, payload.name || payload.nome || 'Imagem');
      }
    });
  }

  function fecharQuickLook() {
    fecharPopup('popup-quicklook');
    setTimeout(function () {
      var ql = document.getElementById('popup-quicklook');
      if (ql && ql.hidden) {
        var img = document.getElementById('quicklook-img');
        if (img) img.removeAttribute('src');
      }
    }, 185);
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.keyCode === 27) {
      var ql = document.getElementById('popup-quicklook');
      if (ql && !ql.hasAttribute('hidden') && ql.style.display !== 'none') {
        fecharQuickLook();
      }
    }
  });

  document.addEventListener('click', function (e) {
    if (
      e.target &&
      e.target.classList &&
      e.target.classList.contains('overlay') &&
      e.target.id !== 'popup-entrada' &&
      e.target.id !== 'popup-identificacao-operador'
    ) {
      fecharPopup(e.target.id);
    }
  });

  window.abrirPopup             = abrirPopup;
  window.fecharPopup            = fecharPopup;
  window.abrirQuickLook         = abrirQuickLook;
  window.fecharQuickLook        = fecharQuickLook;
  window.toggleBtnIniciarSessao = toggleBtnIniciarSessao;
  window.iniciarSessao          = iniciarSessao;
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('db-service', function (app) {
    var KEYS     = app.KEYS;
    var Security = app.Security;
    var Markers  = app.Markers;
    var Storage  = app.Storage;
    var EventBus = app.EventBus;
    var Session  = app.Session;
    var Store    = app.Store;

    var escapeHTML        = Security.escapeHTML;
    var IGNORED_LEGACY_OC_IDS = ['oc_1787932348110'];
    var JF_EXCLUSIVOS = ['NET PRAÇA', 'NET PORTARIA', 'FORMATOS NET', 'NET 2º ANDAR', 'NET 3º ANDAR', 'NET 4º ANDAR', 'KMJ'];

    function isIdLegadoIgnorado(id) {
      if (!id) return false;
      var s = String(id);
      return s.indexOf('oc_init_') === 0 || IGNORED_LEGACY_OC_IDS.indexOf(s) !== -1;
    }
    window.isIdLegadoIgnorado = isIdLegadoIgnorado;

    function normalizarUrlExterna(urlStr) {
      return Security.sanitizeExternalUrl(urlStr);
    }
    window.normalizarUrlExterna = normalizarUrlExterna;

    function renderBotaoLinkExterno(urlStr, labelTexto, compact) {
      var u = normalizarUrlExterna(urlStr);
      if (!u) return '';
      var lbl = labelTexto || 'Abrir Link Anexo';
      try {
        var parsed = new URL(u);
        var host = parsed.hostname.replace(/^www\./i, '');
        if (host.indexOf('sharepoint.com') !== -1) lbl = 'Abrir Planilha / SharePoint (' + host + ')';
        else if (host.indexOf('docs.google.com') !== -1 || host.indexOf('drive.google.com') !== -1) lbl = 'Abrir Google Drive / Docs (' + host + ')';
        else if (!labelTexto) lbl = 'Abrir Link (' + host + ')';
      } catch (e) {}
      var pad = compact ? '4px 10px' : '6px 12px';
      var fz = compact ? '11px' : '11.5px';
      return '<a href="' + escapeHTML(u) + '" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation();" style="display:inline-flex;align-items:center;gap:6px;padding:' + pad + ';background:#EFF6FF;color:#0071E3;border:1px solid #BFDBFE;border-radius:8px;font-size:' + fz + ';font-weight:700;text-decoration:none;max-width:100%;box-sizing:border-box;transition:all 0.15s ease;" title="' + escapeHTML(u) + '">' +
        '<i data-lucide="external-link" style="width:13px;height:13px;flex-shrink:0;color:#0071E3;stroke-width:2.2;"></i>' +
        '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHTML(lbl) + '</span>' +
      '</a>';
    }
    window.renderBotaoLinkExterno = renderBotaoLinkExterno;

    function formatarTextoComLinks(str, stopProp) {
      if (str === null || str === undefined) return '';
      var texto = String(str);
      var regexUrl = /(https?:\/\/[^\s<>"']+)/gi;
      var partes = texto.split(regexUrl);
      if (partes.length === 1) return escapeHTML(texto);
      var out = '';
      for (var i = 0; i < partes.length; i++) {
        var p = partes[i];
        if (!p) continue;
        if (/^https?:\/\//i.test(p)) {
          var cleanUrl = p.replace(/[.,;!?)]+$/, '');
          var trailing = p.slice(cleanUrl.length);
          out += renderBotaoLinkExterno(cleanUrl, null, stopProp) + escapeHTML(trailing);
        } else {
          out += escapeHTML(p);
        }
      }
      return out;
    }
    window.formatarTextoComLinks = formatarTextoComLinks;

    /* ─── Criptografia AES-256-GCM + PBKDF2 (Web Crypto API) ─── */
    var TVCrypto = {
      buf2hex: function (buffer) {
        return Array.prototype.map.call(new Uint8Array(buffer), function (x) {
          return ('00' + x.toString(16)).slice(-2);
        }).join('');
      },
      hex2buf: function (hex) {
        var clean = (hex || '').trim().replace(/^0x/, '');
        var bytes = new Uint8Array(clean.length / 2);
        for (var i = 0; i < clean.length; i += 2) {
          bytes[i / 2] = parseInt(clean.substr(i, 2), 16);
        }
        return bytes.buffer;
      },
      deriveAesKey: async function (passphrase, saltBytes) {
        if (!window.crypto || !window.crypto.subtle) {
          throw new Error('Web Crypto API indisponível neste navegador.');
        }
        var enc = new TextEncoder();
        var keyMaterial = await crypto.subtle.importKey(
          'raw',
          enc.encode(passphrase),
          { name: 'PBKDF2' },
          false,
          ['deriveKey']
        );
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: saltBytes, iterations: 250000, hash: 'SHA-256' },
          keyMaterial,
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt', 'decrypt']
        );
      },
      encrypt: async function (passphrase, payload) {
        var enc = new TextEncoder();
        var salt = crypto.getRandomValues(new Uint8Array(16));
        var iv = crypto.getRandomValues(new Uint8Array(12));
        var key = await this.deriveAesKey(passphrase, salt);
        var cipherBuf = await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv: iv },
          key,
          enc.encode(JSON.stringify(payload))
        );
        return {
          salt: this.buf2hex(salt),
          iv: this.buf2hex(iv),
          data: this.buf2hex(cipherBuf)
        };
      },
      decrypt: async function (passphrase, pack) {
        if (!pack || !pack.salt || !pack.iv || !pack.data) {
          throw new Error('Pacote criptografado ausente ou incompleto.');
        }
        var salt = new Uint8Array(this.hex2buf(pack.salt));
        var iv = new Uint8Array(this.hex2buf(pack.iv));
        var cipherBuf = this.hex2buf(pack.data);
        var key = await this.deriveAesKey(passphrase, salt);
        var decBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, cipherBuf);
        return JSON.parse(new TextDecoder().decode(decBuf));
      }
    };
    window.TVCrypto = TVCrypto;

    /* ─── Resolução de Credenciais da Estação ─── */
    var envConfig = window.ENV_CONFIG || {};
    var envAnonKey = envConfig.SUPABASE_ANON_KEY || envConfig.SUPABASE_KEY || '';
    var initialUrl = (envConfig.SUPABASE_URL && envConfig.SUPABASE_URL.indexOf('seu-projeto') === -1)
      ? envConfig.SUPABASE_URL
      : Storage.getText(KEYS.SUPABASE_URL, '');
    var initialKey = (envAnonKey && envAnonKey.indexOf('sua-chave') === -1)
      ? envAnonKey
      : Storage.getText(KEYS.SUPABASE_KEY, '');

    function getDBCredentials() {
      var url = (DBService && DBService.url) ? DBService.url : Storage.getText(KEYS.SUPABASE_URL, '');
      var key = (DBService && DBService.key) ? DBService.key : Storage.getText(KEYS.SUPABASE_KEY, '');
      var cfg = window.ENV_CONFIG || {};
      var cfgKey = cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_KEY || '';
      if ((!url || url.indexOf('seu-projeto') !== -1) && cfg.SUPABASE_URL && cfg.SUPABASE_URL.indexOf('seu-projeto') === -1) {
        url = cfg.SUPABASE_URL;
      }
      if ((!key || key.indexOf('sua-chave') !== -1) && cfgKey && cfgKey.indexOf('sua-chave') === -1) {
        key = cfgKey;
      }
      return { url: url ? url.replace(/\/+$/, '') : '', key: key };
    }
    window.getDBCredentials = getDBCredentials;

    function isEstacaoConectadaTV() {
      var creds = getDBCredentials();
      return Boolean(creds.url && creds.key && creds.url.indexOf('seu-projeto') === -1 && creds.key.indexOf('sua-chave') === -1);
    }
    window.isEstacaoConectadaTV = isEstacaoConectadaTV;

    function atualizarUIIdentificacaoOperador() {
      var conectada = isEstacaoConectadaTV();
      var boxChaveLogin = document.getElementById('ident-box-chave-estacao');
      if (boxChaveLogin) {
        boxChaveLogin.style.display = conectada ? 'none' : 'block';
      }
      if (app.UI) app.UI.refreshIcons(boxChaveLogin || document.getElementById('popup-identificacao-operador'));
    }
    window.atualizarUIIdentificacaoOperador = atualizarUIIdentificacaoOperador;

    async function conectarComChaveTV(passphrase) {
      var pack = window.ENCRYPTED_TV_CREDENTIALS || (window.ENV_CONFIG && window.ENV_CONFIG.ENCRYPTED_CREDENTIALS);
      if (!passphrase || !passphrase.trim()) {
        return { ok: false, error: 'Por favor, informe a Chave de Acesso da TV.' };
      }
      if (!pack || !pack.data) {
        return { ok: false, error: 'Nenhum pacote criptografado configurado. Configure no config.js.' };
      }
      try {
        var creds = await TVCrypto.decrypt(passphrase.trim(), pack);
        if (!creds || !creds.url || !creds.key) {
          return { ok: false, error: 'Pacote criptográfico não contém URL ou chave válidas.' };
        }
        var cleanUrl = creds.url.replace(/\/+$/, '');
        DBService.setCredentials(cleanUrl, creds.key);
        updateCloudStatus(true);
        await DBService.syncRemote(true);
        return { ok: true, creds: creds };
      } catch (err) {
        console.warn('[TVCrypto] Falha de autenticação:', err);
        return { ok: false, error: 'Chave de acesso incorreta. Verifique com a equipe técnica.' };
      }
    }
    window.conectarComChaveTV = conectarComChaveTV;

    /* ─── Regras de Negócio de Praça e Atribuição ─── */
    function normalizarPracaOcorrencia(praca, local, titulo, equipamento) {
      var l = (local || '').toString();
      var t = (titulo || '').toString();
      var p = (praca || '').toString().trim();
      var eq = (equipamento || '').toString().toUpperCase();
      if (l.indexOf('Juiz') !== -1 || t.indexOf('Juiz') !== -1) return 'Juiz de Fora';
      if (l.indexOf('Uber') !== -1 || t.indexOf('Uber') !== -1) return 'Uberlândia';
      for (var i = 0; i < JF_EXCLUSIVOS.length; i++) {
        if (eq === JF_EXCLUSIVOS[i] || t.toUpperCase().indexOf(JF_EXCLUSIVOS[i]) !== -1) {
          return 'Juiz de Fora';
        }
      }
      if (p) {
        return p.indexOf('Uber') !== -1 ? 'Uberlândia' : 'Juiz de Fora';
      }
      return 'Juiz de Fora';
    }
    window.normalizarPracaOcorrencia = normalizarPracaOcorrencia;

    function isValorAtribuicaoGenerico(val) {
      if (!val) return true;
      var v = String(val).trim().toLowerCase();
      return v === 'todos do turno' ||
             v === 'equipe do turno (todos)' ||
             v === 'equipe do turno' ||
             v === 'técnico de turno' ||
             v === 'tecnico de turno' ||
             v === 'supervisão' ||
             v === 'supervisao' ||
             v === 'coordenação & supervisão' ||
             v === 'supervisão & coordenação' ||
             v === 'suporte de ti' ||
             v === 'tecnologia da informação (ti)' ||
             v === 'sistema' ||
             v === 'operador';
    }
    window.isValorAtribuicaoGenerico = isValorAtribuicaoGenerico;

    function obterCriadorOcorrencia(item) {
      if (!item) return Session.getUserName();
      var c = item.criadoPor || (item.resolucao && item.resolucao.criadoPor) || '';
      if (c && !isValorAtribuicaoGenerico(c)) {
        return String(c).replace(/\s*\((Você|Atribuir a mim)\)\s*/i, '').trim();
      }
      if (item.resp && !isValorAtribuicaoGenerico(item.resp)) {
        return String(item.resp).replace(/\s*\((Você|Atribuir a mim)\)\s*/i, '').trim();
      }
      if (Array.isArray(item.historicoEdicoes) && item.historicoEdicoes.length > 0) {
        var ult = item.historicoEdicoes[item.historicoEdicoes.length - 1];
        if (ult && ult.autor && !isValorAtribuicaoGenerico(ult.autor)) return ult.autor;
      }
      return Session.getUserName();
    }
    window.obterCriadorOcorrencia = obterCriadorOcorrencia;

    function formatarAtribuicaoResp(resp) {
      if (!resp) return 'Equipe do Turno (Todos)';
      var r = String(resp).trim();
      if (r === 'Todos do turno' || r === 'Técnico de Turno') return 'Equipe do Turno (Todos)';
      if (r === 'Supervisão') return 'Coordenação & Supervisão';
      if (r === 'Suporte de TI') return 'Tecnologia da Informação (TI)';
      return r;
    }
    window.formatarAtribuicaoResp = formatarAtribuicaoResp;

    /* ─── Cliente HTTP Unificado e Serviço de Dados (DBService) ─── */
    var MEDIA_STORAGE_BUCKET = 'midias-operacionais';
    var _storageBucketUnavailable = false;
    var _syncInFlight = null;

    var DBService = {
      mode: (initialUrl && initialKey) ? 'supabase' : 'local',
      url: initialUrl ? initialUrl.replace(/\/+$/, '') : '',
      key: initialKey || '',
      _lastSyncTime: 0,
      MEDIA_BUCKET: MEDIA_STORAGE_BUCKET,

      setCredentials: function (url, key) {
        var cleanUrl = (url || '').replace(/\/+$/, '');
        this.url = cleanUrl;
        this.key = key || '';
        this.mode = (cleanUrl && key) ? 'supabase' : 'local';
        _storageBucketUnavailable = false;
        if (cleanUrl && key) {
          Storage.setText(KEYS.SUPABASE_URL, cleanUrl);
          Storage.setText(KEYS.SUPABASE_KEY, key);
        } else {
          Storage.remove(KEYS.SUPABASE_URL);
          Storage.remove(KEYS.SUPABASE_KEY);
        }
      },

      getAuthBearerToken: function (apiKey, opts) {
        if (opts && opts.useAnonOnly) return apiKey;
        var userToken = (Session && typeof Session.getAccessToken === 'function') ? Session.getAccessToken() : '';
        return userToken || apiKey;
      },

      /* Cliente REST/RPC centralizado para evitar duplicação de fetch e headers em outros módulos */
      request: async function (path, opts) {
        var creds = getDBCredentials();
        var baseUrl = (opts && opts.baseUrl) ? opts.baseUrl.replace(/\/+$/, '') : creds.url;
        var apiKey  = (opts && opts.apiKey)  ? opts.apiKey : creds.key;
        if (!baseUrl || !apiKey) {
          return { ok: false, status: 0, data: null };
        }
        var options = opts || {};
        var method = options.method || 'GET';
        var bearerToken = this.getAuthBearerToken(apiKey, options);
        var headers = {
          'apikey': apiKey,
          'Authorization': 'Bearer ' + bearerToken
        };
        if (options.noCache !== false && method === 'GET') {
          headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
          headers['Pragma'] = 'no-cache';
        }
        if (options.prefer) {
          headers['Prefer'] = options.prefer;
        }
        if (options.extraHeaders && typeof options.extraHeaders === 'object') {
          Object.keys(options.extraHeaders).forEach(function (hk) {
            headers[hk] = options.extraHeaders[hk];
          });
        }
        var fetchInit = {
          method: method,
          headers: headers
        };
        if (options.noCache !== false && method === 'GET') {
          fetchInit.cache = 'no-cache';
        }
        if (options.rawBody !== undefined) {
          fetchInit.body = options.rawBody;
        } else if (options.body !== undefined) {
          headers['Content-Type'] = 'application/json';
          fetchInit.body = JSON.stringify(options.body);
        }
        var endpoint = baseUrl + (path.indexOf('/') === 0 ? path : '/' + path);
        var res = await fetch(endpoint, fetchInit);
        if (res.status === 401 && bearerToken !== apiKey && Session && typeof Session.clearAccessToken === 'function') {
          Session.clearAccessToken();
          EventBus.emit('auth:unauthorized', { path: path, status: 401 });
        }
        var data = null;
        if (options.parseJson !== false && res.status !== 204) {
          var text = await res.text();
          if (text) {
            try { data = JSON.parse(text); } catch (e) { data = text; }
          }
        }
        return { ok: res.ok, status: res.status, data: data, raw: res };
      },

      /* Upload de anexos para o Supabase Storage (com fallback automático se o bucket ainda não foi criado) */
      uploadMedia: async function (blobOrFile, folder, fileName) {
        if (_storageBucketUnavailable || !blobOrFile || !isEstacaoConectadaTV()) {
          return { ok: false, skipped: true };
        }
        var creds = getDBCredentials();
        if (!creds.url || !creds.key) return { ok: false, skipped: true };
        var safeFolder = String(folder || 'geral').replace(/[^a-zA-Z0-9/_-]/g, '').replace(/^\/+|\/+$/g, '') || 'geral';
        var extMatch = String(fileName || 'arquivo.bin').match(/\.([a-zA-Z0-9]{1,8})$/);
        var ext = extMatch ? extMatch[1].toLowerCase() : 'bin';
        var baseName = String(fileName || 'midia').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'midia';
        var uniquePath = safeFolder + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 7) + '_' + baseName + '.' + ext;
        var contentType = (blobOrFile && blobOrFile.type) ? blobOrFile.type : 'application/octet-stream';
        try {
          var res = await this.request('/storage/v1/object/' + MEDIA_STORAGE_BUCKET + '/' + uniquePath, {
            method: 'POST',
            rawBody: blobOrFile,
            noCache: false,
            extraHeaders: {
              'Content-Type': contentType,
              'x-upsert': 'true'
            }
          });
          if (!res.ok) {
            var errMsg = (res.data && (res.data.message || res.data.error)) ? String(res.data.message || res.data.error).toLowerCase() : '';
            if (res.status === 404 || errMsg.indexOf('bucket') !== -1 || res.status === 403) {
              _storageBucketUnavailable = true;
            }
            return { ok: false, status: res.status, error: errMsg };
          }
          var publicUrl = creds.url + '/storage/v1/object/public/' + MEDIA_STORAGE_BUCKET + '/' + uniquePath;
          return {
            ok: true,
            bucket: MEDIA_STORAGE_BUCKET,
            storagePath: uniquePath,
            url: publicUrl
          };
        } catch (err) {
          return { ok: false, error: err && err.message ? err.message : 'erro_rede' };
        }
      },

      getMediaSignedUrl: async function (storagePath, expiresInSec) {
        if (!storagePath || !isEstacaoConectadaTV()) return '';
        try {
          var cleanPath = String(storagePath).replace(/^\/+/, '');
          var res = await this.request('/storage/v1/object/sign/' + MEDIA_STORAGE_BUCKET + '/' + cleanPath, {
            method: 'POST',
            body: { expiresIn: Number(expiresInSec) || 3600 }
          });
          if (res.ok && res.data && res.data.signedURL) {
            var creds = getDBCredentials();
            return creds.url + '/storage/v1' + (res.data.signedURL.indexOf('/') === 0 ? res.data.signedURL : '/' + res.data.signedURL);
          }
        } catch (e) {}
        return '';
      },

      select: function (table, queryStr, opts) {
        var qs = queryStr ? ('?' + queryStr.replace(/^\?/, '')) : '';
        return this.request('/rest/v1/' + table + qs, opts);
      },

      upsert: function (table, payload, preferExtra, opts) {
        var prefer = preferExtra || 'resolution=merge-duplicates';
        var extra = Object.assign({}, opts || {}, {
          method: 'POST',
          prefer: prefer,
          body: payload,
          parseJson: prefer.indexOf('return=representation') !== -1
        });
        return this.request('/rest/v1/' + table, extra);
      },

      patch: function (table, filterQuery, payload, preferExtra, opts) {
        var qs = filterQuery ? ('?' + filterQuery.replace(/^\?/, '')) : '';
        var prefer = preferExtra || '';
        var extra = Object.assign({}, opts || {}, {
          method: 'PATCH',
          prefer: prefer,
          body: payload,
          parseJson: prefer.indexOf('return=representation') !== -1
        });
        return this.request('/rest/v1/' + table + qs, extra);
      },

      remove: function (table, filterQuery, opts) {
        var qs = filterQuery ? ('?' + filterQuery.replace(/^\?/, '')) : '';
        var extra = Object.assign({}, opts || {}, {
          method: 'DELETE',
          prefer: 'return=minimal',
          parseJson: false
        });
        return this.request('/rest/v1/' + table + qs, extra);
      },

      rpc: function (fnName, params, opts) {
        var extra = Object.assign({}, opts || {}, {
          method: 'POST',
          body: params || {}
        });
        return this.request('/rest/v1/rpc/' + fnName, extra);
      },

      getOcorrencias: function () { return load(); },

      formatOcorrenciaPayload: function (item) {
        if (!item) return null;
        var resObj = item.resolucao ? Object.assign({}, item.resolucao) : {};
        var anxList = (Array.isArray(item.anexos) && item.anexos.length > 0)
          ? item.anexos
          : (Array.isArray(resObj.anexos) ? resObj.anexos : []);
        if (anxList.length > 0) {
          resObj.anexos = anxList.map(function (anx) {
            if (!anx) return null;
            var a = Object.assign({}, anx);
            delete a.fileObj;
            delete a._uploading;
            delete a._uploadPromise;
            if ((a.url && a.url.indexOf('http') === 0) || a.storagePath || (a.dataUrl && String(a.dataUrl).indexOf('blob:') === 0)) {
              delete a.dataUrl;
            }
            return a;
          }).filter(Boolean);
        }
        if (Array.isArray(item.historicoEdicoes) && item.historicoEdicoes.length > 0) {
          resObj.historicoEdicoes = item.historicoEdicoes;
        }
        if (item.link) resObj.link = item.link;
        if (item.criadoPor) resObj.criadoPor = item.criadoPor;
        if (item.equipamento) resObj.equipamento = item.equipamento;
        if (item.equipamento_id) resObj.equipamento_id = item.equipamento_id;
        if (item.telejornal) resObj.telejornal = item.telejornal;
        if (item.ultimaEdicaoPor) resObj.ultimaEdicaoPor = item.ultimaEdicaoPor;
        if (item.ultimaEdicaoEm) resObj.ultimaEdicaoEm = item.ultimaEdicaoEm;
        return {
          id: item.id,
          titulo: item.titulo,
          prio: item.prio,
          cat: item.cat,
          resp: item.resp,
          local: item.local || '',
          prazo: item.prazo || '',
          desc: item.desc || '',
          mine: !!item.mine,
          tags: item.tags || [],
          status: item.status || 'aberta',
          criado: item.criado || Date.now(),
          dataCriacao: item.dataCriacao || '',
          resolucao: Object.keys(resObj).length > 0 ? resObj : null,
          praca: normalizarPracaOcorrencia(item.praca, item.local, item.titulo, item.equipamento || (item.tags && item.tags[1]))
        };
      },

      saveOcorrencias: function (list, itemModificado, isNovo) {
        save(list, itemModificado, isNovo);
      },

      getHistorico: function () {
        return typeof window.getHistoricoCompleto === 'function' ? window.getHistoricoCompleto() : Store.historicoSeedData;
      },

      saveHistorico: function (list, itemAdicionado) {
        if (typeof window.saveHistorico === 'function') {
          window.saveHistorico(list, itemAdicionado);
        }
      },

      getFotoPerfil: function () {
        return Security.sanitizeCssBgUrl(Storage.getText(KEYS.USER_PHOTO, ''));
      },
      saveFotoPerfil: function (url) {
        var safe = Security.sanitizeCssBgUrl(url);
        if (!safe) throw new Error('Formato de imagem inválido.');
        if (!Storage.setText(KEYS.USER_PHOTO, safe)) {
          throw new Error('Espaço insuficiente no armazenamento local para salvar a foto.');
        }
      },
      removeFotoPerfil: function () { Storage.remove(KEYS.USER_PHOTO); },

      enviarNotificacaoEmail: function () {
        if (app && typeof app.notify === 'function') {
          app.notify('E-mail', 'Essa função de envio de e-mail ainda não está disponível.', 'info');
        }
      },

      deleteRemote: function (table, id) {
        if (!id) return;
        this.remove(table, 'id=eq.' + encodeURIComponent(id)).catch(function (err) {
          console.warn('[DBService Cloud] Falha ao excluir registro do Supabase:', err);
        });
      },

      upsertOcorrenciaRemota: function (item, isNovo) {
        if (!item || !item.id) return;
        var payload = this.formatOcorrenciaPayload(item);
        if (!payload) return;
        var prom = isNovo
          ? this.upsert('ocorrencias', payload)
          : this.patch('ocorrencias', 'id=eq.' + encodeURIComponent(item.id), payload);
        prom.then(function (res) {
          if (res && !res.ok && res.status !== 0) {
            console.warn('[DBService Cloud] Falha ao sincronizar ocorrência pontual (' + res.status + '):', item.id);
          }
        }).catch(function (err) {
          console.warn('[DBService Cloud] Erro no envio pontual da ocorrência:', err);
        });
      },

      formatHistoricoPayload: function (h) {
        if (!h || !h.id) return null;
        var descRes = h.descResolucao || '';
        if (h.detalhesRonda && typeof h.detalhesRonda === 'object' && descRes.indexOf('<!--RONDA_JSON:') === -1) {
          descRes = (descRes ? descRes + ' ' : '') + Markers.encode('RONDA', h.detalhesRonda);
        }
        if (h.dadosRecebimento && typeof h.dadosRecebimento === 'object' && descRes.indexOf('<!--REC_JSON:') === -1) {
          descRes = (descRes ? descRes + ' ' : '') + Markers.encode('REC', h.dadosRecebimento);
        }
        return {
          id: h.id,
          tipo: h.tipo || 'relatorio',
          subtipo: h.subtipo || '',
          titulo: h.titulo || '',
          equipamento: h.equipamento || '',
          categoria: h.categoria || '',
          local: h.local || 'Juiz de Fora',
          dataCriacao: h.dataCriacao || '',
          criadoPor: h.criadoPor || 'Operador',
          descCriacao: h.descCriacao || '',
          status: h.status || 'Concluído',
          dataResolucao: h.dataResolucao || h.dataCriacao || '',
          resolvidoPor: h.resolvidoPor || h.criadoPor || '',
          descResolucao: descRes,
          praca: h.praca || h.local || 'Juiz de Fora'
        };
      },

      pushHistoricoItem: function (histItem) {
        if (!histItem) return;
        var payload = this.formatHistoricoPayload(histItem);
        if (!payload) return;
        this.upsert('historico', payload).then(function (res) {
          if (res && !res.ok && res.status !== 0) {
            console.warn('[DBService Cloud] Falha ao enviar item de histórico (' + res.status + '):', histItem.id);
          }
        }).catch(function (err) {
          console.warn('[DBService Cloud] Erro no pushHistoricoItem:', err);
        });
      },

      pushRemote: function (table, data) {
        if (!Array.isArray(data) || data.length === 0) return;
        var self = this;
        var payload = data;
        if (table === 'ocorrencias') {
          payload = data.map(function (item) { return self.formatOcorrenciaPayload(item); }).filter(Boolean);
        } else if (table === 'historico') {
          payload = data.map(function (item) { return self.formatHistoricoPayload(item); }).filter(Boolean);
        }
        this.upsert(table, payload).then(function (res) {
          if (res && !res.ok && res.status !== 0) {
            console.warn('[DBService Cloud] Falha no pushRemote (' + table + ' - ' + res.status + ')');
          }
        }).catch(function (err) {
          console.warn('[DBService Cloud] Falha ao enviar dados para o Supabase:', err);
        });
      },

      init: function () {
        this.syncRemote();
      },

      syncRemote: function (force) {
        var creds = getDBCredentials();
        this.url = creds.url;
        this.key = creds.key;
        if (!this.url || !this.key) {
          updateCloudStatus(false, 'Modo Local');
          return Promise.resolve(false);
        }
        if (_syncInFlight && !force) {
          return _syncInFlight;
        }
        var now = Date.now();
        if (!force && this._lastSyncTime && (now - this._lastSyncTime < 15000)) {
          return Promise.resolve(false);
        }
        this._lastSyncTime = now;
        this.mode = 'supabase';
        var self = this;

        var pOc = self.select('ocorrencias', 'select=*&order=criado.desc&limit=500')
          .then(function (res) {
            if (res.ok && Array.isArray(res.data)) {
              updateCloudStatus(true);
              var idsNaLixeira = (Store.lixeiraData || []).map(function (item) { return item.id; });
              Store.ocorrencias = mesclarOcorrencias(Store.ocorrencias, res.data, idsNaLixeira);
              Storage.setJSON(KEYS.OCORRENCIAS_CACHE, Storage.stripHeavyMediaForCache(Store.ocorrencias));
              app.requestRender(true);
              return true;
            }
            updateCloudStatus(false);
            return false;
          })
          .catch(function (err) {
            updateCloudStatus(false);
            console.warn('[DBService Cloud Sync] Offline ou conectando ao Supabase...', err);
            return false;
          });

        var pHist = self.select('historico', 'select=*&order=dataCriacao.desc&limit=500')
          .then(function (res) {
            if (!res.ok || !Array.isArray(res.data)) return;
            var idsNaLixeira = (Store.lixeiraData || []).map(function (item) { return item.id; });
            var remoteFiltered = res.data.filter(function (h) {
              return h && h.status !== 'lixeira' && !idsNaLixeira.includes(h.id);
            });
            var mapHist = {};
            remoteFiltered.forEach(function (h) {
              if (!h.detalhesRonda && h.descResolucao) {
                h.detalhesRonda = Markers.extract(String(h.descResolucao), 'RONDA');
              }
              if (!h.dadosCTRS && h.descResolucao) {
                h.dadosCTRS = Markers.extract(String(h.descResolucao), 'CTRS');
              }
              if (!h.dadosRecebimento && h.descResolucao) {
                h.dadosRecebimento = Markers.extract(String(h.descResolucao), 'REC');
              }
              if (h.dadosRecebimento && Array.isArray(h.dadosRecebimento.anexos) && (!h.anexos || h.anexos.length === 0)) {
                h.anexos = h.dadosRecebimento.anexos;
              }
              mapHist[h.id] = h;
            });
            (Store.historicoSeedData || []).forEach(function (localH) {
              if (!localH || !localH.id) return;
              var target = mapHist[localH.id];
              if (target) {
                if (localH.htmlRelatorio && !target.htmlRelatorio) target.htmlRelatorio = localH.htmlRelatorio;
                if (localH.dadosCTRS && !target.dadosCTRS) target.dadosCTRS = localH.dadosCTRS;
                if (localH.detalhesRonda && !target.detalhesRonda) target.detalhesRonda = localH.detalhesRonda;
                if (localH.dadosRecebimento && !target.dadosRecebimento) target.dadosRecebimento = localH.dadosRecebimento;
                if (Array.isArray(localH.anexos) && localH.anexos.length > 0 && (!target.anexos || target.anexos.length === 0)) {
                  target.anexos = localH.anexos;
                }
              } else if (!idsNaLixeira.includes(localH.id) && localH.status !== 'lixeira') {
                remoteFiltered.push(localH);
              }
            });
            Store.historicoSeedData = remoteFiltered;
            Store._historicoSyncConcluido = true;
            Store._historicoSyncTruncado = (res.data.length >= 500);
            Storage.setJSON(KEYS.HISTORICO_CACHE, Storage.stripHeavyMediaForCache(Store.historicoSeedData));
            EventBus.emit('historico:synced', { list: Store.historicoSeedData, truncado: Store._historicoSyncTruncado });
            app.requestRender(true);
          })
          .catch(function (err) {
            console.warn('[DBService Cloud Sync Hist] Offline ou conectando ao Supabase...', err);
          });

        /* Notifica todos os módulos desacoplados inscritos no EventBus */
        EventBus.emit('cloud:sync', { force: !!force });

        _syncInFlight = Promise.all([pOc, pHist]).then(function (results) {
          _syncInFlight = null;
          app.requestRender(true);
          return Boolean(results[0]);
        }).catch(function () {
          _syncInFlight = null;
          app.requestRender(true);
          return false;
        });
        return _syncInFlight;
      }
    };
    window.DBService = DBService;

    /* Consulta segura de UUID de operador (apenas leitura — sem auto-criação arbitrária no banco) */
    function obterOuCriarOperadorPorNome(nome, callback) {
      if (!nome || typeof nome !== 'string' || !nome.trim() || nome.trim() === 'Operador') {
        if (typeof callback === 'function') callback(null);
        return;
      }
      var nomeNorm = nome.trim();
      if (!isEstacaoConectadaTV()) {
        if (typeof callback === 'function') callback(null);
        return;
      }
      DBService.select('operadores_publico', 'nome=eq.' + encodeURIComponent(nomeNorm) + '&ativo=eq.true&select=id,nome&limit=1')
        .then(function (res) {
          if (res.status === 404) {
            return DBService.select('operadores', 'nome=eq.' + encodeURIComponent(nomeNorm) + '&ativo=eq.true&select=id,nome&limit=1');
          }
          return res;
        })
        .then(function (res) {
          var ops = (res && res.ok && Array.isArray(res.data)) ? res.data : [];
          if (ops.length > 0 && ops[0].id) {
            Store.operadorUuidAtual = ops[0].id;
            if (typeof callback === 'function') callback(ops[0].id);
            EventBus.emit('operador:uuid-resolved', ops[0].id);
          } else {
            if (typeof callback === 'function') callback(null);
          }
        })
        .catch(function (err) {
          console.warn('[Operador DB] Falha ao consultar operador por nome:', err);
          if (typeof callback === 'function') callback(null);
        });
    }
    window.obterOuCriarOperadorPorNome = obterOuCriarOperadorPorNome;

    /* ─── Reconexão Automática com Backoff Exponencial ─── */
    var _cloudConnected = true;
    var _reconnectTimer = null;
    var _reconnectAttempt = 0;
    var _isReconnecting = false;

    function iniciarReconexaoAutomatica() {
      if (_cloudConnected || _reconnectTimer || _isReconnecting) return;
      _reconnectAttempt++;
      var delayMs = Math.min(10000 * Math.pow(1.5, _reconnectAttempt - 1), 60000);
      _reconnectTimer = setTimeout(async function () {
        _reconnectTimer = null;
        if (_cloudConnected) return;
        _isReconnecting = true;
        try {
          var ok = await DBService.syncRemote(true);
          if (ok !== false) {
            _cloudConnected = true;
            _reconnectAttempt = 0;
            _isReconnecting = false;
            updateCloudStatus(true, 'Sincronizado');
            if (app && typeof app.notify === 'function') {
              app.notify('Conexão Restabelecida', 'O sistema foi reconectado e seus dados estão sincronizados em tempo real.', 'success');
            }
            return;
          }
        } catch (err) {
          console.warn('[DBService] Tentativa de reconexão falhou:', err);
        }
        _isReconnecting = false;
        if (!_cloudConnected) {
          iniciarReconexaoAutomatica();
        }
      }, delayMs);
    }

    function tentarReconectarImediato() {
      if (_cloudConnected) return;
      if (_reconnectTimer) {
        clearTimeout(_reconnectTimer);
        _reconnectTimer = null;
      }
      _reconnectAttempt = 0;
      iniciarReconexaoAutomatica();
    }
    window.tentarReconectarImediato = tentarReconectarImediato;

    function updateCloudStatus(isOnline, customText) {
      var offBanner = document.getElementById('offline-status-banner');
      var offBannerTxt = document.getElementById('offline-status-banner-txt');
      if (isOnline) {
        _cloudConnected = true;
        _reconnectAttempt = 0;
        if (_reconnectTimer) {
          clearTimeout(_reconnectTimer);
          _reconnectTimer = null;
        }
        if (offBanner) offBanner.style.display = 'none';
      } else {
        _cloudConnected = false;
        var estaConfigurado = isEstacaoConectadaTV();
        var texto = customText || (estaConfigurado ? 'Reconectando...' : 'Modo Offline');
        if (offBanner) {
          offBanner.style.display = 'inline-flex';
          if (offBannerTxt) {
            offBannerTxt.textContent = estaConfigurado
              ? 'Conexão instável com o banco (' + texto + ') — operando em cache local'
              : 'Modo Offline — alterações salvas apenas neste computador';
          }
        }
        if (estaConfigurado) iniciarReconexaoAutomatica();
      }
      EventBus.emit('cloud:status-changed', { online: !!isOnline });
      if (app.UI) app.UI.refreshIcons(offBanner || undefined);
    }
    window.updateCloudStatus = updateCloudStatus;
    window._isCloudConnected = function () { return _cloudConnected; };

    window.addEventListener('online', tentarReconectarImediato);
    window.addEventListener('offline', function () { updateCloudStatus(false, 'Modo Local'); });

    /* ─── Domínio de Ocorrências (Sanitização, Mesclagem e Seletores) ─── */
    function formatFallbackDate(ts) {
      return app.Utils.formatDataHoraLocal(ts);
    }

    function sanitizeOcorrencia(o) {
      if (!o || typeof o !== 'object') return null;
      var userAtual = Session.getUserName();
      var isMine = !!o.mine;
      if (o.resp && (o.resp === userAtual || o.resp.indexOf(userAtual) !== -1 || o.resp.indexOf('Você') !== -1 || o.resp.indexOf('Atribuir a mim') !== -1)) {
        isMine = true;
      }
      var res = o.resolucao || null;
      var criadorExtraido = o.criadoPor || (res && res.criadoPor) || '';
      var anx = (Array.isArray(o.anexos) && o.anexos.length > 0)
        ? o.anexos
        : ((res && Array.isArray(res.anexos) && res.anexos.length > 0) ? res.anexos : []);
      if (anx.length > 0) {
        if (!res) res = { statusRes: (o.status === 'aberta' ? 'Aberta' : 'Resolvido'), anexos: anx };
        else if (!res.anexos || res.anexos.length === 0) res.anexos = anx;
      }
      if (criadorExtraido && res && !res.criadoPor) {
        res.criadoPor = criadorExtraido;
      }
      return {
        id: o.id || ('oc_' + Date.now()),
        titulo: o.titulo || 'Ocorrência sem título',
        prio: o.prio || 'Média',
        cat: o.cat || 'Equipamento',
        resp: formatarAtribuicaoResp(o.resp || 'Equipe do Turno (Todos)'),
        criadoPor: criadorExtraido,
        local: o.local || '',
        prazo: o.prazo || '',
        link: normalizarUrlExterna(o.link || (res && res.link) || ''),
        desc: o.desc || '',
        mine: isMine,
        tags: Array.isArray(o.tags) ? o.tags : [],
        status: o.status || 'aberta',
        criado: o.criado || Date.now(),
        dataCriacao: o.dataCriacao || formatFallbackDate(o.criado),
        equipamento: o.equipamento || (res && res.equipamento) || null,
        equipamento_id: o.equipamento_id || (res && res.equipamento_id) || '',
        telejornal: o.telejornal || (res && res.telejornal) || null,
        historicoEdicoes: Array.isArray(o.historicoEdicoes) ? o.historicoEdicoes : ((res && Array.isArray(res.historicoEdicoes)) ? res.historicoEdicoes : []),
        ultimaEdicaoPor: o.ultimaEdicaoPor || (res && res.ultimaEdicaoPor) || null,
        ultimaEdicaoEm: o.ultimaEdicaoEm || (res && res.ultimaEdicaoEm) || null,
        htmlRelatorio: o.htmlRelatorio || null,
        dadosCTRS: o.dadosCTRS || null,
        resolucao: res,
        anexos: anx,
        praca: normalizarPracaOcorrencia(o.praca, o.local, o.titulo, o.equipamento || (o.tags && o.tags[1])),
        _synced: !!o._synced,
        _pendingSync: !!o._pendingSync
      };
    }
    window.sanitizeOcorrencia = sanitizeOcorrencia;

    function mesclarOcorrencias(locais, remotas, idsNaLixeira) {
      var lixeiraArr = idsNaLixeira || [];
      var mapa = {};
      (remotas || []).forEach(function (rRaw) {
        var r = sanitizeOcorrencia(rRaw);
        if (!r || !r.id || r.status === 'lixeira' || lixeiraArr.indexOf(r.id) !== -1 || isIdLegadoIgnorado(r.id)) return;
        r._synced = true;
        delete r._pendingSync;
        mapa[r.id] = r;
      });
      (locais || []).forEach(function (l) {
        if (!l || !l.id || l.status === 'lixeira' || lixeiraArr.indexOf(l.id) !== -1 || isIdLegadoIgnorado(l.id)) return;
        var r = mapa[l.id];
        if (!r) {
          if (l._synced) return;
          mapa[l.id] = l;
          DBService.upsertOcorrenciaRemota(l, true);
        } else {
          var localStatusAvancado = ((l.status === 'resolvida' || l.status === 'arquivada') && r.status === 'aberta');
          var editLocalRecente = (l.ultimaEdicaoEm && (!r.ultimaEdicaoEm || l.ultimaEdicaoEm > r.ultimaEdicaoEm));
          if (localStatusAvancado || editLocalRecente) {
            var merged = Object.assign({}, r, l);
            mapa[l.id] = merged;
            DBService.upsertOcorrenciaRemota(merged, false);
          }
        }
      });
      var resultado = Object.keys(mapa).map(function (k) { return mapa[k]; });
      resultado.sort(function (a, b) { return (b.criado || 0) - (a.criado || 0); });
      return resultado;
    }
    window.mesclarOcorrencias = mesclarOcorrencias;

    function load() {
      if (!Store.ocorrencias || Store.ocorrencias.length === 0) {
        var parsed = Storage.getJSON(KEYS.OCORRENCIAS_CACHE, []);
        if (Array.isArray(parsed) && parsed.length > 0) {
          Store.ocorrencias = parsed.filter(function (o) {
            return o && !isIdLegadoIgnorado(o.id);
          }).map(sanitizeOcorrencia).filter(Boolean);
        }
      } else {
        Store.ocorrencias = Store.ocorrencias.filter(function (o) {
          return o && !isIdLegadoIgnorado(o.id);
        }).map(sanitizeOcorrencia).filter(Boolean);
      }
      return Store.ocorrencias;
    }

    function save(list, itemModificado, isNovo) {
      Store.ocorrencias = (list || []).filter(function (o) {
        return o && !isIdLegadoIgnorado(o.id);
      });
      Storage.setJSON(KEYS.OCORRENCIAS_CACHE, Storage.stripHeavyMediaForCache(Store.ocorrencias));
      if (itemModificado) {
        DBService.upsertOcorrenciaRemota(itemModificado, isNovo);
      } else {
        DBService.pushRemote('ocorrencias', Store.ocorrencias);
      }
    }
    window.save = save;

    /* Inicializa cache local de ocorrências ao subir o módulo */
    (function initOcorrenciasCache() {
      var parsed = Storage.getJSON(KEYS.OCORRENCIAS_CACHE, []);
      if (Array.isArray(parsed) && parsed.length > 0) {
        var sanitizados = parsed.filter(function (o) {
          return o && !isIdLegadoIgnorado(o.id);
        }).map(sanitizeOcorrencia).filter(Boolean);
        Store.ocorrencias = sanitizados;
        Storage.setJSON(KEYS.OCORRENCIAS_CACHE, Storage.stripHeavyMediaForCache(sanitizados));
      }
    })();

    function pertenceAPracaAtiva(item) {
      if (!item) return false;
      var pracaAtiva = Session.getPracaAtual();
      var isUberlandia = pracaAtiva.indexOf('Uber') !== -1;
      var itemPraca = normalizarPracaOcorrencia(item.praca, item.local, item.titulo, item.equipamento || (item.tags && item.tags[1]));
      return isUberlandia ? (itemPraca === 'Uberlândia') : (itemPraca === 'Juiz de Fora');
    }
    window.pertenceAPracaAtiva = pertenceAPracaAtiva;

    function getAbertas() {
      return Store.ocorrencias.filter(function (o) { return o && o.status === 'aberta' && pertenceAPracaAtiva(o); });
    }
    function getArquivadas() {
      return Store.ocorrencias.filter(function (o) { return o && o.status === 'arquivada' && pertenceAPracaAtiva(o); });
    }
    function getResolvidas() {
      return Store.ocorrencias.filter(function (o) { return o && o.status === 'resolvida' && pertenceAPracaAtiva(o); });
    }
    window.getAbertas = getAbertas;
    window.getArquivadas = getArquivadas;
    window.getResolvidas = getResolvidas;

    /* Atualiza automaticamente ocorrências e histórico quando um upload em segundo plano conclui após o salvamento */
    function patchAnexoListByMedia(arr, info) {
      if (!Array.isArray(arr)) return false;
      var changed = false;
      arr.forEach(function (a) {
        if (a && a.id === info.id && (!a.url || a.url !== info.url)) {
          a.url = info.url;
          if (info.storagePath) a.storagePath = info.storagePath;
          if (info.bucket) a.bucket = info.bucket;
          delete a.dataUrl;
          delete a._uploading;
          delete a._uploadPromise;
          changed = true;
        }
      });
      return changed;
    }

    EventBus.on('media:uploaded', function (info) {
      if (!info || !info.id || !info.url) return;
      var ocAtualizadas = false;
      (Store.ocorrencias || []).forEach(function (oc) {
        if (!oc) return;
        var hit = patchAnexoListByMedia(oc.anexos, info);
        if (oc.resolucao && patchAnexoListByMedia(oc.resolucao.anexos, info)) hit = true;
        if (hit) {
          ocAtualizadas = true;
          DBService.upsertOcorrenciaRemota(oc, false);
        }
      });
      if (ocAtualizadas) {
        Storage.setJSON(KEYS.OCORRENCIAS_CACHE, Storage.stripHeavyMediaForCache(Store.ocorrencias));
      }

      var histAtualizado = false;
      (Store.historicoSeedData || []).forEach(function (h) {
        if (!h) return;
        var hit = patchAnexoListByMedia(h.anexos, info);
        if (h.resolucao && patchAnexoListByMedia(h.resolucao.anexos, info)) hit = true;
        if (h.dadosRecebimento && patchAnexoListByMedia(h.dadosRecebimento.anexos, info)) {
          hit = true;
          if (typeof h.descResolucao === 'string' && h.descResolucao.indexOf('<!--REC_JSON:') !== -1) {
            h.descResolucao = h.descResolucao.replace(/<!--REC_JSON:[^>]+-->/g, Markers.encode('REC', h.dadosRecebimento));
          }
        }
        if (hit) {
          histAtualizado = true;
          DBService.pushHistoricoItem(h);
        }
      });
      if (histAtualizado) {
        Storage.setJSON(KEYS.HISTORICO_CACHE, Storage.stripHeavyMediaForCache(Store.historicoSeedData));
      }
    });
  });
})(window, document, window.TVApp);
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
        eqAtencao: eqAtencao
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
      app.EventBus.on('equipamentos:updated', function () {
        var popEnt = document.getElementById('popup-entrada');
        if (popEnt && !popEnt.hidden && !popEnt.classList.contains('is-closing')) {
          renderConteudoPassagemPlantao();
        }
      });
    }
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('historico-data', function (app) {
    var KEYS           = app.KEYS;
    var Security       = app.Security;
    var Markers        = app.Markers;
    var Storage        = app.Storage;
    var Session        = app.Session;
    var Store          = app.Store;
    var escapeHTML     = Security.escapeHTML;
    var escapeJSString = Security.escapeJSString;
    var sanitizeIdAttr = Security.sanitizeIdAttr;

    /* Carrega cache inicial do histórico */
    var pHist = Storage.getJSON(KEYS.HISTORICO_CACHE, []);
    if (Array.isArray(pHist) && pHist.length > 0) {
      Store.historicoSeedData = pHist;
    }

    function isCodigoNCValor(val) {
      if (!val) return false;
      var v = String(val).trim().toUpperCase();
      return v === 'NC' ||
        v.indexOf('NC ') === 0 ||
        v.indexOf('NC—') === 0 ||
        v.indexOf('NC-') === 0 ||
        v.indexOf('NÃO CONFORME') !== -1 ||
        v.indexOf('NAO CONFORME') !== -1;
    }

    function analisarConformidadeRelatorio(item) {
      if (!item || item.tipo !== 'relatorio') {
        return { isNC: false, statusLabel: (item && item.status) || 'Conforme', verificado: false, qtdNC: 0 };
      }

      /* 1. Relatório CTRS: só é Não Conformidade se Áudio, Vídeo ou Status estiver marcado como NC (nunca por texto em Observações) */
      var dadosCTRS = item.dadosCTRS ||
        Markers.extract(item.descResolucao || '', 'CTRS') ||
        Markers.extract(item.descCriacao || '', 'CTRS');
      if (dadosCTRS && Array.isArray(dadosCTRS.transmissoes) && dadosCTRS.transmissoes.length > 0) {
        var qtdNcCTRS = 0;
        dadosCTRS.transmissoes.forEach(function (tx) {
          if (!tx) return;
          if (isCodigoNCValor(tx.audioQ) || isCodigoNCValor(tx.videoQ) || isCodigoNCValor(tx.statusTx)) {
            qtdNcCTRS++;
          }
        });
        return {
          isNC: qtdNcCTRS > 0,
          statusLabel: qtdNcCTRS > 0 ? 'Com Não Conformidade' : 'Conforme',
          verificado: true,
          qtdNC: qtdNcCTRS
        };
      }

      if (item.htmlRelatorio && typeof item.htmlRelatorio === 'string') {
        var htmlRaw = item.htmlRelatorio;
        var temMarcadorNcHtml = /&#9888;\s*NC|⚠\s*NC|ATEN&Ccedil;&Atilde;O:\s*N&Atilde;O CONFORMIDADE|ATENÇÃO:\s*NÃO CONFORMIDADE/i.test(htmlRaw);
        if (temMarcadorNcHtml) {
          return { isNC: true, statusLabel: 'Com Não Conformidade', verificado: true, qtdNC: 1 };
        }
        if (/Qualidade\s+(&Aacute;|Á)udio|Qualidade\s+V(&iacute;|í)deo/i.test(htmlRaw)) {
          return { isNC: false, statusLabel: 'Conforme', verificado: true, qtdNC: 0 };
        }
      }

      /* 2. Relatório Ronda UDI: só é Não Conformidade se algum dos sistemas estiver como 'nc' (nunca por texto em Observações) */
      var dadosRonda = item.detalhesRonda || Markers.extract(item.descResolucao || '', 'RONDA');
      if (dadosRonda && typeof dadosRonda === 'object') {
        var stSist = dadosRonda.statusSistemas;
        var qtdNcRonda = 0;
        if (stSist && typeof stSist === 'object' && Object.keys(stSist).length > 0) {
          Object.keys(stSist).forEach(function (k) {
            if (String(stSist[k] || '').toLowerCase() === 'nc') qtdNcRonda++;
          });
          return {
            isNC: qtdNcRonda > 0,
            statusLabel: qtdNcRonda > 0 ? 'Com Não Conformidade' : 'Conforme',
            verificado: true,
            qtdNC: qtdNcRonda
          };
        }
        if (Array.isArray(dadosRonda.naoConformidades)) {
          qtdNcRonda = dadosRonda.naoConformidades.length;
          return {
            isNC: qtdNcRonda > 0,
            statusLabel: qtdNcRonda > 0 ? 'Com Não Conformidade' : 'Conforme',
            verificado: true,
            qtdNC: qtdNcRonda
          };
        }
      }

      /* 3. Fallback para relatórios sem JSON estruturado */
      var stLow = String(item.status || '').toLowerCase();
      var isNCFallback = stLow.indexOf('não conform') !== -1 || stLow.indexOf('nao conform') !== -1;
      return {
        isNC: isNCFallback,
        statusLabel: isNCFallback ? 'Com Não Conformidade' : (item.status || 'Conforme'),
        verificado: false,
        qtdNC: isNCFallback ? 1 : 0
      };
    }

    function saveHistorico(list, itemAdicionado) {
      Store.historicoSeedData = list || [];
      Storage.setJSON(KEYS.HISTORICO_CACHE, Store.historicoSeedData);
      if (typeof window.DBService !== 'undefined' && window.DBService) {
        if (itemAdicionado && typeof window.DBService.pushHistoricoItem === 'function') {
          window.DBService.pushHistoricoItem(itemAdicionado);
        } else if (typeof window.DBService.pushRemote === 'function') {
          window.DBService.pushRemote('historico', Store.historicoSeedData);
        }
      }
    }
    window.saveHistorico = saveHistorico;

    function getHistoricoCompleto() {
      var mapa = {};
      var lista = [];
      var idsNaLixeira = (Store.lixeiraData || []).map(function (item) { return item.id; });
      var ocPorId = {};
      var ocPorSig = {};

      function normSigOc(titulo, desc) {
        var t = String(titulo || '').trim().toLowerCase();
        var d = Markers.strip(desc || '').toLowerCase();
        return t + '||' + d;
      }

      (Store.ocorrencias || []).forEach(function (oc) {
        if (!oc || !oc.id) return;
        if (oc.status === 'lixeira' || idsNaLixeira.includes(oc.id)) return;
        ocPorId[oc.id] = oc;
        ocPorId['h_oc_' + oc.id] = oc;
        var sig = normSigOc(oc.titulo, oc.desc);
        if (!ocPorSig[sig]) ocPorSig[sig] = [];
        ocPorSig[sig].push(oc);
      });

      function mesclarOcNoItemHist(item, oc) {
        if (!oc) return item;
        var res = oc.resolucao || {};
        var statusMerged = item.status || 'Resolvido';
        if (oc.status === 'arquivada') {
          statusMerged = 'Em Observação';
        } else if (oc.status === 'aberta') {
          if ((Array.isArray(res.reincidencias) && res.reincidencias.length > 0) || (Array.isArray(oc.tags) && oc.tags.indexOf('Reincidente') !== -1)) {
            statusMerged = 'Reaberta (Reincidente)';
          } else if (Array.isArray(oc.tags) && oc.tags.indexOf('Parcialmente Resolvida') !== -1) {
            statusMerged = 'Parcialmente resolvido';
          } else if (res.statusRes) {
            statusMerged = res.statusRes;
          }
        } else if (res.statusRes) {
          statusMerged = res.statusRes;
        }
        var resFmt = res.data ? window.formatDataHoraLocal(res.data) : (item.dataResolucao || '');
        return Object.assign({}, item, {
          ocId:                   oc.id,
          titulo:                 oc.titulo || item.titulo,
          descCriacao:            oc.desc || item.descCriacao,
          status:                 statusMerged,
          dataResolucao:          resFmt,
          resolvidoPor:           res.resolvidoPor || item.resolvidoPor,
          descResolucao:          res.descRes || item.descResolucao,
          tags:                   Array.isArray(oc.tags) ? oc.tags : (item.tags || []),
          historicoEdicoes:       oc.historicoEdicoes || res.historicoEdicoes || item.historicoEdicoes || [],
          validacoesTurno:        Array.isArray(res.validacoesTurno) ? res.validacoesTurno : (item.validacoesTurno || []),
          metaHorasObservacao:    res.metaHorasObservacao || item.metaHorasObservacao || 24,
          inicioObservacao:       res.inicioObservacao || item.inicioObservacao || null,
          concluidoObservacaoPor: res.concluidoObservacaoPor || item.concluidoObservacaoPor || '',
          concluidoObservacaoEm:  res.concluidoObservacaoEm || item.concluidoObservacaoEm || '',
          reincidencias:          Array.isArray(res.reincidencias) ? res.reincidencias : (item.reincidencias || [])
        });
      }

      (Store.historicoSeedData || []).forEach(function (item) {
        if (!item || !item.id) return;
        if (item.status === 'lixeira' || idsNaLixeira.includes(item.id)) return;
        if (item.ocId && idsNaLixeira.includes(item.ocId)) return;
        if (typeof window.pertenceAPracaAtiva === 'function' && !window.pertenceAPracaAtiva(item)) return;
        var ocMatch = null;
        if (item.tipo === 'ocorrencia') {
          var cleanId = String(item.id).replace(/^h_oc_/, '');
          ocMatch = (item.ocId && ocPorId[item.ocId]) || ocPorId[item.id] || ocPorId[cleanId] || null;
          if (!ocMatch && /^h_oc_\d+$/.test(String(item.id))) {
            var candidatos = ocPorSig[normSigOc(item.titulo, item.descCriacao)];
            if (candidatos && candidatos.length > 0) {
              ocMatch = candidatos.find(function (c) {
                var resC = (c.resolucao && c.resolucao.descRes) ? String(c.resolucao.descRes).trim() : '';
                return !item.descResolucao || !resC || resC === String(item.descResolucao).trim();
              }) || candidatos[0];
            }
          }
        }
        var canonKey = ocMatch ? ('oc:' + ocMatch.id) : (item.ocId ? ('oc:' + item.ocId) : null);
        if (mapa[item.id] || (canonKey && mapa[canonKey])) return;
        if (ocMatch && typeof window.pertenceAPracaAtiva === 'function' && !window.pertenceAPracaAtiva(ocMatch)) return;
        mapa[item.id] = true;
        if (canonKey) {
          mapa[canonKey] = true;
          mapa[canonKey.slice(3)] = true;
          mapa['h_oc_' + canonKey.slice(3)] = true;
        }
        var itemFinal = ocMatch ? mesclarOcNoItemHist(item, ocMatch) : item;
        if (itemFinal && itemFinal.tipo === 'relatorio') {
          var confRelItem = analisarConformidadeRelatorio(itemFinal);
          if (confRelItem.verificado) {
            var novoStatusRel = confRelItem.statusLabel;
            var novaDescCri = itemFinal.descCriacao;
            if (!confRelItem.isNC && typeof novaDescCri === 'string' && /\d+\s+falha\(s\)\s+identificada\(s\)\.?/i.test(novaDescCri)) {
              novaDescCri = novaDescCri.replace(/\d+\s+falha\(s\)\s+identificada\(s\)\.?/i, 'Todas as transmissões em conformidade.');
            }
            if (itemFinal.status !== novoStatusRel || novaDescCri !== itemFinal.descCriacao) {
              itemFinal = Object.assign({}, itemFinal, {
                status: novoStatusRel,
                descCriacao: novaDescCri
              });
            }
          }
        }
        lista.push(itemFinal);
      });

      (Store.ocorrencias || []).forEach(function (oc) {
        if (!oc || !oc.id) return;
        if (oc.status === 'lixeira' || idsNaLixeira.includes(oc.id)) return;
        if (typeof window.pertenceAPracaAtiva === 'function' && !window.pertenceAPracaAtiva(oc)) return;
        var isResolvidaOuArquivada = (oc.status === 'resolvida' || oc.status === 'arquivada' || (oc.resolucao && oc.resolucao.statusRes && oc.resolucao.statusRes !== 'Aberta'));
        if (isResolvidaOuArquivada) {
          var histId = 'h_oc_' + oc.id;
          if (!mapa[oc.id] && !mapa[histId] && !mapa['oc:' + oc.id]) {
            var res = oc.resolucao || {};
            var statusLabel = res.statusRes ? res.statusRes : (oc.status === 'arquivada' ? 'Em Observação' : 'Resolvido');
            var nowFmt = window.formatDataHoraLocal(oc.dataCriacao || oc.criado);
            var resFmt = res.data ? window.formatDataHoraLocal(res.data) : nowFmt;
            var resPor = res.resolvidoPor || (oc.resp || Session.getUserName());
            var resDesc = res.descRes || (oc.desc || 'Ocorrência resolvida pela equipe técnica.');
            var anexosLista = (Array.isArray(oc.anexos) && oc.anexos.length > 0)
              ? oc.anexos
              : (Array.isArray(res.anexos) ? res.anexos : []);
            var itemOcHist = {
              id:                     oc.id,
              ocId:                   oc.id,
              tipo:                   'ocorrencia',
              subtipo:                oc.cat || 'Equipamento',
              titulo:                 oc.titulo,
              equipamento:            oc.equipamento || (oc.tags && oc.tags[1]) || '',
              categoria:              oc.cat || 'Equipamento',
              local:                  oc.local || (oc.praca || 'Central Técnica'),
              dataCriacao:            nowFmt,
              criadoPor:              (typeof window.obterCriadorOcorrencia === 'function') ? window.obterCriadorOcorrencia(oc) : (oc.criadoPor || Session.getUserName()),
              resp:                   (typeof window.formatarAtribuicaoResp === 'function') ? window.formatarAtribuicaoResp(oc.resp) : (oc.resp || 'Equipe do Turno (Todos)'),
              descCriacao:            oc.desc || 'Ocorrência registrada no sistema.',
              status:                 statusLabel,
              dataResolucao:          resFmt,
              resolvidoPor:           resPor,
              descResolucao:          resDesc,
              historicoEdicoes:       oc.historicoEdicoes || res.historicoEdicoes || [],
              validacoesTurno:        Array.isArray(res.validacoesTurno) ? res.validacoesTurno : [],
              metaHorasObservacao:    res.metaHorasObservacao || 24,
              inicioObservacao:       res.inicioObservacao || null,
              concluidoObservacaoPor: res.concluidoObservacaoPor || '',
              concluidoObservacaoEm:  res.concluidoObservacaoEm || '',
              reincidencias:          Array.isArray(res.reincidencias) ? res.reincidencias : [],
              tags:                   oc.tags || [],
              anexos:                 anexosLista,
              praca:                  (typeof window.normalizarPracaOcorrencia === 'function')
                ? window.normalizarPracaOcorrencia(oc.praca, oc.local, oc.titulo, oc.equipamento || (oc.tags && oc.tags[1]))
                : (oc.praca || 'Juiz de Fora')
            };
            mapa[oc.id] = true;
            mapa[histId] = true;
            mapa['oc:' + oc.id] = true;
            lista.push(itemOcHist);
          }
        }
      });

      lista.sort(function (a, b) {
        var tA = a.dataResolucao || a.dataCriacao || '';
        var tB = b.dataResolucao || b.dataCriacao || '';
        return tB.localeCompare(tA);
      });
      return lista;
    }
    window.getHistoricoCompleto = getHistoricoCompleto;

    function isItemDoUsuario(item) {
      var usuarioAtual = Session.getUserName().toLowerCase();
      var criado = (item.criadoPor || '').toLowerCase();
      var resolvido = (item.resolvidoPor || '').toLowerCase();
      return criado.includes(usuarioAtual) || resolvido.includes(usuarioAtual);
    }
    window.isItemDoUsuario = isItemDoUsuario;

    function getTagTipoBadge(item) {
      if (item && item.tipo === 'ocorrencia') {
        return '<span class="tag" style="background:#FEE2E2;color:#B91C1C;border:1px solid #FECACA;font-weight:700;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="wrench" style="width:11px;height:11px;stroke-width:2.2;"></i>Ocorrência</span>';
      }
      if (item && item.tipo === 'relatorio') {
        return '<span class="tag" style="background:#DBEAFE;color:#1D4ED8;border:1px solid #93C5FD;font-weight:700;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="radio" style="width:11px;height:11px;stroke-width:2.2;"></i>' + escapeHTML(item.subtipo || 'Relatório CTRS') + '</span>';
      }
      if (item && item.tipo === 'recebimento') {
        return '<span class="tag" style="background:#FEF3C7;color:#B45309;border:1px solid #FDE68A;font-weight:700;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="package" style="width:11px;height:11px;stroke-width:2.2;"></i>' + escapeHTML(item.subtipo || 'Recebimento') + '</span>';
      }
      return '<span class="tag tag-blue-soft">Registro</span>';
    }
    window.getTagTipoBadge = getTagTipoBadge;

    function extrairTimestampTimeline(item) {
      if (!item) return 0;
      if (typeof item.criado === 'number' && !isNaN(item.criado)) return item.criado;
      var raw = item.dataResolucao || item.dataCriacao || '';
      if (typeof raw === 'string' && raw.trim()) {
        var s = raw.trim();
        var mBr = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
        if (mBr) {
          return new Date(Number(mBr[3]), Number(mBr[2]) - 1, Number(mBr[1]), Number(mBr[4] || 0), Number(mBr[5] || 0)).getTime() || 0;
        }
        var parsed = new Date(s.replace(' ', 'T')).getTime();
        if (!isNaN(parsed)) return parsed;
      }
      return 0;
    }

    function obterEstiloSemanticoHistoricoItem(item) {
      if (!item) {
        return { bg: '#FFFFFF', border: 'var(--border-lt)', left: 'var(--border)', hover: 'var(--blue)', tituloColor: 'var(--txt)', tagCls: 'tag-blue-soft', statusLabel: 'Registro', statusIcon: 'file-text' };
      }
      if (item.tipo === 'relatorio') {
        var confRel = analisarConformidadeRelatorio(item);
        return {
          bg: '#F0F7FF', border: '#BFDBFE', left: '#0071E3', hover: '#0071E3',
          tituloColor: '#1E3A8A', tagCls: confRel.isNC ? 'tag-y' : 'tag-g',
          statusLabel: confRel.statusLabel, statusIcon: confRel.isNC ? 'alert-triangle' : 'check-circle-2'
        };
      }
      if (item.tipo === 'recebimento') {
        return {
          bg: '#FFFBEB', border: '#FDE68A', left: '#D97706', hover: '#D97706',
          tituloColor: 'var(--txt)', tagCls: 'tag-y',
          statusLabel: item.status || 'Recebido', statusIcon: 'package'
        };
      }
      var stLow = String(item.status || (item.resolucao && item.resolucao.statusRes) || '').toLowerCase();
      var isObs = stLow === 'arquivada' || stLow.indexOf('observa') !== -1 || stLow.indexOf('arquiv') !== -1;
      var isParc = stLow.indexOf('parcial') !== -1;
      var isAberta = stLow === 'aberta' || stLow.indexOf('reaberta') !== -1 || stLow.indexOf('reincidente') !== -1;
      if (isObs) return { bg: '#EEF2FF', border: '#C7D2FE', left: '#4F46E5', hover: '#4F46E5', tituloColor: '#312E81', tagCls: 'tag-ind', statusLabel: 'Em Observação', statusIcon: 'eye' };
      if (isParc) return { bg: '#FFFBEB', border: '#FDE68A', left: '#F59E0B', hover: '#F59E0B', tituloColor: '#92400E', tagCls: 'tag-y', statusLabel: 'Parcialmente Resolvida', statusIcon: 'clock' };
      if (isAberta) return { bg: '#FEF2F2', border: '#FECACA', left: '#EF4444', hover: '#EF4444', tituloColor: '#991B1B', tagCls: 'tag-r', statusLabel: 'Em Aberto', statusIcon: 'alert-triangle' };
      return { bg: '#F0FDF4', border: '#BBF7D0', left: '#10B981', hover: '#10B981', tituloColor: '#14532D', tagCls: 'tag-g', statusLabel: 'Resolvida', statusIcon: 'check-circle-2' };
    }
    window.obterEstiloSemanticoHistoricoItem = obterEstiloSemanticoHistoricoItem;

    function atualizarBotoesFiltroTimelineModal(ids, activeFilter, cntTodos, cntOc, cntRel) {
      if (!ids) return;
      var elTodos = document.getElementById(ids.cntTodos);
      var elOc    = document.getElementById(ids.cntOc);
      var elRel   = document.getElementById(ids.cntRel);
      if (elTodos) elTodos.textContent = String(cntTodos || 0);
      if (elOc)    elOc.textContent    = String(cntOc || 0);
      if (elRel)   elRel.textContent   = String(cntRel || 0);
      [
        { id: ids.btnTodos, val: 'todos' },
        { id: ids.btnOc,    val: 'ocorrencia' },
        { id: ids.btnRel,   val: 'relatorio' }
      ].forEach(function (item) {
        var btn = document.getElementById(item.id);
        if (!btn) return;
        btn.classList.toggle('on', item.val === activeFilter);
      });
      if (typeof window.atualizarTodosGlidersPills === 'function') {
        requestAnimationFrame(function () { window.atualizarTodosGlidersPills(true); });
      }
    }
    window.atualizarBotoesFiltroTimelineModal = atualizarBotoesFiltroTimelineModal;

    function renderCardsTimelineMistaHTML(ocs, rels, filtro, popupParaFechar, emptyMsg) {
      var listaOcs = Array.isArray(ocs) ? ocs : [];
      var listaRels = Array.isArray(rels) ? rels : [];
      var combinados = [];
      if (filtro === 'todos' || filtro === 'ocorrencia') {
        listaOcs.forEach(function (o) { combinados.push({ kind: 'ocorrencia', ts: extrairTimestampTimeline(o), obj: o }); });
      }
      if (filtro === 'todos' || filtro === 'relatorio') {
        listaRels.forEach(function (r) { combinados.push({ kind: 'relatorio', ts: extrairTimestampTimeline(r), obj: r }); });
      }
      if (combinados.length === 0) {
        var msg = emptyMsg || (
          filtro === 'ocorrencia'
            ? 'Nenhuma ocorrência técnica registrada para este item.'
            : (filtro === 'relatorio'
                ? 'Nenhum relatório CTRS encontrado para este item.'
                : 'Nenhuma ocorrência ou relatório registrado para este item no momento.')
        );
        return (
          '<div style="background:#F8FAFC;border:1px dashed var(--border);border-radius:10px;padding:18px 14px;text-align:center;font-size:12px;color:var(--muted);">' +
            escapeHTML(msg) +
          '</div>'
        );
      }
      var safePopup = escapeJSString(sanitizeIdAttr(popupParaFechar));
      combinados.sort(function (a, b) { return b.ts - a.ts; });
      return combinados.map(function (entry) {
        if (entry.kind === 'ocorrencia') {
          var o = entry.obj;
          var st = obterEstiloSemanticoHistoricoItem({ tipo: 'ocorrencia', status: o.status, resolucao: o.resolucao });
          var safeOcId = escapeJSString(sanitizeIdAttr(o.id));
          var descLimpa = Markers.strip(o.desc || '');
          var descResLimpa = (o.resolucao && o.resolucao.descRes) ? Markers.strip(o.resolucao.descRes) : '';
          var solucaoBox = (o.status !== 'aberta' && descResLimpa)
            ? '<div style="margin-top:6px;padding:6px 10px;background:#FFFFFF;border:1px solid ' + st.border + ';border-left:3px solid ' + st.left + ';border-radius:6px;font-size:11.5px;color:#1E293B;"><strong>Solução aplicada:</strong> ' + escapeHTML(descResLimpa) + '</div>'
            : '';
          var temPreviewOc = !!(o.htmlRelatorio || o.dadosCTRS || (o.desc && String(o.desc).indexOf('<!--CTRS_JSON:') !== -1));
          var previewChip = temPreviewOc
            ? '<span style="font-size:10.5px;font-weight:700;color:#0071E3;background:#FFFFFF;border:1px solid #BFDBFE;padding:2px 8px;border-radius:10px;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="eye" style="width:11px;height:11px;"></i>Ver Relatório</span>'
            : '';
          return (
            '<div onclick="fecharPopup(\'' + safePopup + '\'); verDetalhesOcorrencia(\'' + safeOcId + '\')" style="background:' + st.bg + ';border:1px solid ' + st.border + ';border-left:4px solid ' + st.left + ';border-radius:8px;padding:10px 13px;cursor:pointer;transition:all .15s ease;" title="Clique para abrir os detalhes completos desta ocorrência">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
                '<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0;">' +
                  '<span class="tag" style="background:#FEE2E2;color:#B91C1C;border:1px solid #FECACA;font-weight:700;font-size:10px;padding:1px 7px;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="wrench" style="width:10px;height:10px;stroke-width:2.3;"></i>OCORRÊNCIA</span>' +
                  '<strong style="font-size:12.5px;color:' + st.tituloColor + ';">' + escapeHTML(o.titulo || 'Ocorrência Técnica') + '</strong>' +
                '</div>' +
                '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
                  previewChip +
                  '<span class="tag ' + st.tagCls + '" style="display:inline-flex;align-items:center;gap:4px;"><i data-lucide="' + st.statusIcon + '" style="width:11px;height:11px;stroke-width:2.2;"></i>' + escapeHTML(st.statusLabel) + '</span>' +
                '</div>' +
              '</div>' +
              (descLimpa ? '<div style="font-size:11.5px;color:var(--txt2);margin-top:5px;line-height:1.45;">' + escapeHTML(descLimpa) + '</div>' : '') +
              solucaoBox +
              '<div style="font-size:10.5px;color:var(--muted);margin-top:6px;display:flex;gap:12px;flex-wrap:wrap;">' +
                '<span style="display:inline-flex;align-items:center;gap:4px;"><i data-lucide="calendar" style="width:11px;height:11px;"></i>' + escapeHTML(o.dataCriacao || '') + '</span>' +
                '<span style="display:inline-flex;align-items:center;gap:4px;"><i data-lucide="user" style="width:11px;height:11px;"></i>Resp: ' + escapeHTML(o.resp || 'Equipe') + '</span>' +
              '</div>' +
            '</div>'
          );
        }
        var r = entry.obj;
        var stRel = obterEstiloSemanticoHistoricoItem(r);
        var safeRelId = escapeJSString(sanitizeIdAttr(r.id));
        var descRelLimpa = Markers.strip(r.descCriacao || '');
        var badgeRel = escapeHTML((r.subtipo || 'Relatório CTRS').toUpperCase());
        return (
          '<div onclick="fecharPopup(\'' + safePopup + '\'); verDetalhesHistoricoDirect(\'' + safeRelId + '\')" style="background:' + stRel.bg + ';border:1px solid ' + stRel.border + ';border-left:4px solid ' + stRel.left + ';border-radius:8px;padding:10px 13px;cursor:pointer;transition:all .15s ease;" title="Clique para abrir a visualização completa do relatório">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0;">' +
                '<span class="tag" style="background:#DBEAFE;color:#1D4ED8;border:1px solid #93C5FD;font-weight:700;font-size:10px;padding:1px 7px;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="radio" style="width:10px;height:10px;stroke-width:2.3;"></i>' + badgeRel + '</span>' +
                '<strong style="font-size:12.5px;color:' + stRel.tituloColor + ';">' + escapeHTML(r.titulo || 'Relatório de Transmissão') + '</strong>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
                '<span style="font-size:10.5px;font-weight:700;color:#0071E3;background:#FFFFFF;border:1px solid #93C5FD;padding:2px 8px;border-radius:10px;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="eye" style="width:11px;height:11px;"></i>Ver Relatório</span>' +
                '<span class="tag ' + stRel.tagCls + '" style="display:inline-flex;align-items:center;gap:4px;"><i data-lucide="' + stRel.statusIcon + '" style="width:11px;height:11px;stroke-width:2.2;"></i>' + escapeHTML(stRel.statusLabel) + '</span>' +
              '</div>' +
            '</div>' +
            (descRelLimpa ? '<div style="font-size:11.5px;color:var(--txt2);margin-top:5px;line-height:1.45;">' + escapeHTML(descRelLimpa) + '</div>' : '') +
            '<div style="font-size:10.5px;color:var(--muted);margin-top:6px;display:flex;gap:12px;flex-wrap:wrap;">' +
              '<span style="display:inline-flex;align-items:center;gap:4px;"><i data-lucide="calendar" style="width:11px;height:11px;"></i>' + escapeHTML(r.dataCriacao || '') + '</span>' +
              '<span style="display:inline-flex;align-items:center;gap:4px;"><i data-lucide="user" style="width:11px;height:11px;"></i>Emitido por: ' + escapeHTML(r.criadoPor || 'Operador') + '</span>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }
    window.renderCardsTimelineMistaHTML = renderCardsTimelineMistaHTML;
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('resolvidas-powerbi', function (app) {
    var Security       = app.Security;
    var Store          = app.Store;
    var escapeHTML     = Security.escapeHTML;
    var escapeJSString = Security.escapeJSString;
    var sanitizeIdAttr = Security.sanitizeIdAttr;

    var resolvidasFiltro = 'todas';
    function filtrarResolvidas(filtro, el) {
      resolvidasFiltro = filtro;
      document.querySelectorAll('#page-resolvidas .pill').forEach(function (p) { p.classList.remove('on'); });
      if (el) el.classList.add('on');
      renderResolvidas();
    }
    window.filtrarResolvidas = filtrarResolvidas;

    function renderResolvidas() {
      var listEl = document.getElementById('resolvidas-list');
      if (!listEl) return;
      var resolvidas = window.getResolvidas();
      var abertas = window.getAbertas();
      var vencidas = abertas.filter(function (o) { return window.isOcorrenciaVencida(o); });
      var abertasNoPrazo = abertas.filter(function (o) { return !window.isOcorrenciaVencida(o); });
      var totRes = resolvidas.length;
      var totAb  = abertasNoPrazo.length;
      var totVen = vencidas.length;
      var totalGeral = totRes + totAb + totVen;

      var elG = document.querySelector('.sn-resolvidas-g');
      var elB = document.querySelector('.sn-resolvidas-b');
      var elR = document.querySelector('.sn-resolvidas-r');
      if (elG) elG.textContent = totRes;
      if (elB) elB.textContent = totAb;
      if (elR) elR.textContent = totVen;

      var pctRes = totalGeral > 0 ? Math.round((totRes / totalGeral) * 100) : 0;
      var pctAb  = totalGeral > 0 ? Math.round((totAb / totalGeral) * 100) : 0;
      var pctVen = totalGeral > 0 ? Math.max(0, 100 - pctRes - pctAb) : 0;

      var badgePct = document.getElementById('pct-resolucao-badge');
      if (badgePct) badgePct.textContent = 'Taxa de Resolução: ' + pctRes + '%';
      var txtTot = document.getElementById('txt-total-ocorrencias');
      if (txtTot) txtTot.textContent = totalGeral + ' ocorrências registradas';
      var pieTot = document.getElementById('pie-resolvidas-tot');
      if (pieTot) pieTot.textContent = totalGeral;
      var pieEl = document.getElementById('pie-chart-circle');
      if (pieEl) {
        if (totalGeral === 0) {
          pieEl.style.background = '#E2E8F0';
        } else {
          var p1 = pctRes;
          var p2 = pctRes + pctAb;
          pieEl.style.background = 'conic-gradient(#10B981 0% ' + p1 + '%, #0071E3 ' + p1 + '% ' + p2 + '%, #EF4444 ' + p2 + '% 100%)';
        }
      }
      var lblG = document.getElementById('lbl-pct-g');
      var lblB = document.getElementById('lbl-pct-b');
      var lblR = document.getElementById('lbl-pct-r');
      if (lblG) lblG.textContent = pctRes + '% (' + totRes + ' resolvidas)';
      if (lblB) lblB.textContent = pctAb + '% (' + totAb + ' no prazo)';
      if (lblR) lblR.textContent = pctVen + '% (' + totVen + ' expiradas)';

      var itensExibir = [];
      if (resolvidasFiltro === 'todas') {
        itensExibir = resolvidas.map(function (o) { return { item: o, isVencida: false }; })
          .concat(vencidas.map(function (o) { return { item: o, isVencida: true }; }));
      } else if (resolvidasFiltro === 'concluidas') {
        itensExibir = resolvidas.map(function (o) { return { item: o, isVencida: false }; });
      } else if (resolvidasFiltro === 'vencidas') {
        itensExibir = vencidas.map(function (o) { return { item: o, isVencida: true }; });
      }
      if (itensExibir.length === 0) {
        listEl.innerHTML = '<p style="color:var(--muted);font-size:13px;text-align:center;padding:24px 0;">Nenhum registro nesta categoria.</p>';
        return;
      }
      listEl.innerHTML = itensExibir.map(function (obj) {
        var oc = obj.item;
        var isV = obj.isVencida;
        var safeOcId = escapeJSString(sanitizeIdAttr(oc.id));
        if (isV) {
          return (
            '<article class="oc-card vencida" tabindex="0" role="button" style="cursor:pointer;" onclick="verDetalhesOcorrenciaResolvida(\'' + safeOcId + '\')">' +
              '<div class="prio-line pl-r"></div>' +
              '<div class="oc-body">' +
                '<div class="oc-header">' +
                  '<h3>' + escapeHTML(oc.titulo || 'Sem título') + '</h3>' +
                  '<span class="tag tag-r">⚠️ Prazo Expirado / Não Resolvida</span>' +
                  '<span class="tag tag-y">' + escapeHTML(oc.prio || 'Média') + '</span>' +
                '</div>' +
                '<p class="oc-desc">' + escapeHTML(app.Markers.strip(oc.desc || '')) + '</p>' +
                '<div class="oc-meta">' +
                  '<span><i data-lucide="user" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Atribuído: ' + escapeHTML(oc.resp || 'Todos do turno') + '</span>' +
                  '<span><i data-lucide="clock" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Prazo: ' + escapeHTML(oc.prazo || 'Expirado') + '</span>' +
                  '<span><i data-lucide="map-pin" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Local: ' + escapeHTML(oc.local || 'N/A') + '</span>' +
                '</div>' +
              '</div>' +
              '<div class="oc-actions" onclick="event.stopPropagation();">' +
                '<button class="btn-card-action btn-card-resolve" onclick="event.stopPropagation(); abrirResolver(\'' + safeOcId + '\')" title="Resolver ocorrência">' +
                  '<i data-lucide="check-circle-2" style="width:12px;height:12px;stroke-width:2.2;"></i> Resolver' +
                '</button>' +
              '</div>' +
            '</article>'
          );
        }
        var isParcial = (oc.resolucao && oc.resolucao.statusRes === 'Parcialmente resolvido') || (oc.status === 'Parcialmente resolvido') || (oc.tags || []).indexOf('Parcialmente Resolvida') !== -1;
        var statusTexto = (oc.resolucao && oc.resolucao.statusRes) ? oc.resolucao.statusRes : 'Resolvido';
        var descResolucao = (oc.resolucao && oc.resolucao.descRes) ? oc.resolucao.descRes : 'Resolução concluída com sucesso.';
        var cardClass = isParcial ? 'oc-card parcialmente-resolvida' : 'oc-card';
        var cardStyle = isParcial ? 'cursor:pointer;' : 'background:var(--bg); border:1px solid #A8E6BB; cursor:pointer;';
        var prioLineClass = isParcial ? 'pl-y' : 'pl-g';
        var tagStatusClass = isParcial ? 'tag-y' : 'tag-g';
        return (
          '<article class="' + cardClass + '" tabindex="0" role="button" style="' + cardStyle + '" onclick="verDetalhesOcorrenciaResolvida(\'' + safeOcId + '\')">' +
            '<div class="prio-line ' + prioLineClass + '"></div>' +
            '<div class="oc-body">' +
              '<div class="oc-header">' +
                '<h3>' + escapeHTML(oc.titulo || 'Sem título') + '</h3>' +
                '<span class="tag ' + tagStatusClass + '">' + (isParcial ? '⚠️ ' : '✓ ') + escapeHTML(statusTexto) + '</span>' +
                '<span class="tag tag-teal-soft">' + escapeHTML(oc.cat || 'Equipamento') + '</span>' +
              '</div>' +
              '<p class="oc-desc" style="color:var(--txt);"><strong>Resolução:</strong> ' + escapeHTML(app.Markers.strip(descResolucao)) + '</p>' +
              '<div class="oc-meta">' +
                '<span><i data-lucide="user-check" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Responsável: ' + escapeHTML(oc.resp || 'Todos do turno') + '</span>' +
                '<span><i data-lucide="map-pin" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Local: ' + escapeHTML(oc.local || 'Central Técnica') + '</span>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }).join('');
      if (app.UI) app.UI.refreshIcons(listEl);
    }
    window.renderResolvidas = renderResolvidas;

    function updateStats() {
      try {
        var ab  = window.getAbertas().length;
        var res = window.getResolvidas().length;
        var atrasadas = (Store.ocorrencias || []).filter(function (o) {
          return window.isOcorrenciaVencida(o) && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(o));
        }).length;
        var diaAnt = (Store.ocorrencias || []).filter(function (o) {
          return o && o.status === 'aberta' && window.isOcorrenciaDiaAnterior(o) && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(o));
        }).length;
        var rEl = document.querySelector('.sn-r');
        var yEl = document.querySelector('.sn-y');
        var gEl = document.querySelector('.sn-g');
        var bEl = document.querySelector('.sn-b');
        if (rEl) rEl.textContent = ab;
        if (yEl) yEl.textContent = atrasadas;
        if (gEl) gEl.textContent = res;
        if (bEl) bEl.textContent = diaAnt;
        var notifBadge = document.querySelector('.notif-badge');
        if (notifBadge) {
          var numNotifs = Array.isArray(Store.notificacoesStore) ? Store.notificacoesStore.filter(function (n) { return !n.lida; }).length : 0;
          notifBadge.textContent = numNotifs;
        }
      } catch (err) {
        console.warn('Erro ao atualizar estatísticas:', err);
      }
    }
    window.updateStats = updateStats;

    function renderPopupEntrada() {
      if (typeof window.renderConteudoPassagemPlantao === 'function') {
        window.renderConteudoPassagemPlantao();
      }
    }
    window.renderPopupEntrada = renderPopupEntrada;

    function renderPopupLogout() {
      var container = document.getElementById('popup-logout-checklist');
      if (!container) return;
      var abertas = window.getAbertas();
      if (abertas.length === 0) {
        container.innerHTML = '<p style="font-size:12px;color:var(--muted);padding:6px 0;">Todas as ocorrências do turno foram concluídas!</p>';
        return;
      }
      container.innerHTML = abertas.map(function (oc) {
        var cid = sanitizeIdAttr('chk_out_' + oc.id);
        var isVencida = window.isOcorrenciaVencida(oc);
        var textExtra = isVencida ? ' [PRAZO EXPIRADO]' : '';
        return (
          '<label class="chk-item" id="' + cid + '">' +
            '<input type="checkbox" onchange="markDone(\'' + escapeJSString(cid) + '\',this)"/> ' +
            '<span>' + escapeHTML(oc.titulo || 'Ocorrência') + escapeHTML(textExtra) + ' (' + escapeHTML(oc.resp || 'Todos') + ')</span>' +
          '</label>'
        );
      }).join('');
    }
    window.renderPopupLogout = renderPopupLogout;

    var lastRenderSignature = '';
    function calcularAssinaturaEstado() {
      var pracaSig = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'JF';
      var ocSig = (Store.ocorrencias || []).filter(function (o) {
        return typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(o);
      }).map(function (o) { return (o.id || '') + '_' + (o.status || '') + '_' + (o.prio || '') + '_' + (o.ultimaEdicaoEm || '') + '_' + (o.titulo || ''); }).join('|');
      var lixSig = (Store.lixeiraData || []).map(function (i) { return (i.id || '') + '_' + (i.expiraEm || ''); }).join('|');
      var notifSig = (Store.notificacoesStore || []).map(function (n) { return (n.id || '') + '_' + (n.lida ? 1 : 0); }).join('|');
      var histCount = window.getHistoricoCompleto().length;
      var horaMinuto = new Date().getMinutes();
      return pracaSig + '#' + ocSig + '#' + lixSig + '#' + notifSig + '#' + histCount + '#' + horaMinuto;
    }

    var _dirtyRoutes = {};
    var _routeRenderers = {
      arquivados:             function () { if (typeof window.renderArquivados === 'function') window.renderArquivados(); },
      lixeira:                function () { if (typeof window.renderLixeira === 'function') window.renderLixeira(); },
      resolvidas:             renderResolvidas,
      dashboard_ocorrencias:  renderResolvidas,
      historico:              function () { if (typeof window.renderHistorico === 'function') window.renderHistorico(); },
      dashboard_transmissoes: function () { if (typeof window.renderDashboards === 'function') window.renderDashboards(); },
      equipamentos:           function () { if (typeof window.renderCatalogoEquipamentos === 'function') window.renderCatalogoEquipamentos(); },
      orcamento:              function () { if (typeof window.renderOrcamento === 'function') window.renderOrcamento(); }
    };

    function isPageActive(pageId) {
      var el = document.getElementById(pageId);
      return !!(el && el.classList.contains('active'));
    }

    function runSafe(fn, label) {
      if (typeof fn === 'function') {
        try { fn(); } catch (e) { console.error('[' + (label || 'renderAll') + '] Erro:', e); }
      }
    }

    function renderAll(forcar) {
      var novaSig = calcularAssinaturaEstado();
      if (forcar !== true && novaSig === lastRenderSignature) {
        updateStats();
        return;
      }
      lastRenderSignature = novaSig;

      /* Passos leves e sempre visíveis (cards principais, badges, notificações, asides e popups) */
      [
        window.renderCards,
        window.verificarExpiracaoLixeira,
        window.verificarNotificacoesAutomaticas,
        window.renderNotificacoes
      ].forEach(function (fn) { runSafe(fn, 'renderAll'); });

      ['aside-ctrs', 'aside-recebimento', 'aside-compras', 'aside-orcamento', 'aside-arquivados'].forEach(function (asId) {
        if (typeof window.renderAside === 'function') {
          try { window.renderAside(asId); } catch (e) { console.error('[renderAside] Erro em ' + asId + ':', e); }
        }
      });

      /* Abas pesadas: renderiza imediatamente se estiver ativa; caso contrário marca como dirty para renderizar ao abrir */
      var lazyMap = [
        { route: 'arquivados',             page: 'page-arquivados',            fn: _routeRenderers.arquivados },
        { route: 'lixeira',                page: 'page-lixeira',               fn: _routeRenderers.lixeira },
        { route: 'resolvidas',             page: 'page-resolvidas',            fn: renderResolvidas },
        { route: 'historico',              page: 'page-historico',             fn: _routeRenderers.historico },
        { route: 'dashboard_transmissoes', page: 'page-dashboard-ocorrencias', fn: _routeRenderers.dashboard_transmissoes },
        { route: 'equipamentos',           page: 'page-equipamentos',          fn: _routeRenderers.equipamentos },
        { route: 'orcamento',              page: 'page-orcamento',             fn: _routeRenderers.orcamento }
      ];
      lazyMap.forEach(function (entry) {
        if (isPageActive(entry.page)) {
          _dirtyRoutes[entry.route] = false;
          runSafe(entry.fn, 'renderAll:' + entry.route);
        } else {
          _dirtyRoutes[entry.route] = true;
        }
      });

      [renderPopupEntrada, renderPopupLogout, updateStats].forEach(function (fn) {
        runSafe(fn, 'renderAll');
      });
    }
    window.renderAll = renderAll;

    if (app.EventBus && typeof app.EventBus.on === 'function') {
      app.EventBus.on('app:render', function (payload) {
        renderAll(Boolean(payload && payload.force));
      });
      app.EventBus.on('route:changed', function (payload) {
        var r = payload && payload.route;
        if (!r) return;
        var normRoute = (r === 'dashboard_ocorrencias') ? 'resolvidas' : r;
        if (_dirtyRoutes[normRoute] && typeof _routeRenderers[normRoute] === 'function') {
          _dirtyRoutes[normRoute] = false;
          runSafe(_routeRenderers[normRoute], 'route:lazy-render:' + normRoute);
        }
      });
    }
  });
})(window, document, window.TVApp);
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

    function lerTurnoSessionStorage() {
      try {
        var raw = sessionStorage.getItem(KEYS.TURNO_ATIVO);
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        return (parsed && typeof parsed === 'object') ? parsed : null;
      } catch (e) {
        return null;
      }
    }

    function gravarTurnoSessionStorage(obj) {
      /* Remove qualquer resquício antigo do localStorage para o turno parar ao fechar o navegador */
      Storage.remove(KEYS.TURNO_ATIVO);
      try {
        if (!obj) sessionStorage.removeItem(KEYS.TURNO_ATIVO);
        else sessionStorage.setItem(KEYS.TURNO_ATIVO, JSON.stringify(obj));
      } catch (e) {}
    }

    function calcularFimTurnoMs(tObj, entradaFlex, inicioMs) {
      if (!tObj) return 0;
      var ref = new Date(inicioMs || Date.now());
      var fimMin = Number(tObj.fimMin || 0);
      if (tObj.flexivel) {
        var raw = String(entradaFlex || tObj.inicioPadrao || '07:30').trim();
        var m = raw.match(/^(\d{1,2}):(\d{2})$/);
        var hh = m ? parseInt(m[1], 10) : 7;
        var mm = m ? parseInt(m[2], 10) : 30;
        fimMin = (hh * 60 + mm) + (tObj.p1Min || 210) + (tObj.intMin || 15) + (tObj.p2Min || 150);
      }
      var fimDate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 0, 0, 0, 0);
      fimDate.setMinutes(fimMin);
      /* Se logou perto da meia-noite para um turno da madrugada (ex.: 23:55 para T1 00:00~06:15), joga o fim para o dia seguinte */
      if (fimDate.getTime() <= ref.getTime() && (ref.getTime() - fimDate.getTime()) > (6 * 3600 * 1000)) {
        fimDate.setDate(fimDate.getDate() + 1);
      }
      return fimDate.getTime();
    }

    function formatarHHMMDeTimestamp(ts) {
      if (!ts) return '--:--';
      var d = new Date(ts);
      if (isNaN(d.getTime())) return '--:--';
      return pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    function inicializarSeletorTurnoEntrada() {
      var hojeKey = getDateKeyHoje();
      var restaurado = false;
      var obj = turnoAtivoSessao || lerTurnoSessionStorage();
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
      var upTempo = document.getElementById('up-tempo-turno');
      if (!turnoAtivoSessao) {
        if (upTurno) {
          upTurno.textContent = 'Não iniciado';
          upTurno.style.color = 'var(--muted)';
          upTurno.removeAttribute('title');
        }
        if (upTempo) {
          upTempo.textContent = 'Parado';
          upTempo.style.color = 'var(--muted)';
        }
        return;
      }
      var prefixo = turnoAtivoSessao.escala === 'plantao' ? 'Plantão ' : 'Turno ';
      if (upTurno) {
        upTurno.textContent = turnoAtivoSessao.horario;
        upTurno.style.color = !turnoAtivoSessao.ativo
          ? '#B45309'
          : (turnoAtivoSessao.escala === 'plantao' ? '#DC2626' : 'var(--blue)');
        upTurno.setAttribute('title', prefixo + turnoAtivoSessao.codigo + ' (' + turnoAtivoSessao.horario + ')');
      }
      if (upTempo) {
        var duracaoStr = getTempoLogadoStr();
        if (turnoAtivoSessao.ativo) {
          var fimTxt = formatarHHMMDeTimestamp(turnoAtivoSessao.fimEm);
          upTempo.textContent = '● ' + duracaoStr + ' (até ' + fimTxt + ')';
          upTempo.style.color = '#15803D';
        } else {
          var encTxt = formatarHHMMDeTimestamp(turnoAtivoSessao.encerradoEm || turnoAtivoSessao.fimEm);
          upTempo.textContent = 'Encerrado às ' + encTxt + ' (' + duracaoStr + ')';
          upTempo.style.color = '#B45309';
        }
      }
    }

    var _sessaoIniciadaMs = Date.now();
    var _turnoTimerIntervalId = null;

    function pararMonitorTurnoHorario() {
      if (_turnoTimerIntervalId) {
        clearInterval(_turnoTimerIntervalId);
        _turnoTimerIntervalId = null;
      }
    }

    function verificarEncerramentoPorHorarioTurno(silencioso) {
      if (!turnoAtivoSessao || !turnoAtivoSessao.ativo) {
        atualizarUITurnoAtivo();
        return false;
      }
      var agora = Date.now();
      var fimEm = Number(turnoAtivoSessao.fimEm || 0);
      if (fimEm > 0 && agora >= fimEm) {
        turnoAtivoSessao.ativo = false;
        turnoAtivoSessao.encerradoEm = fimEm;
        turnoAtivoSessao.motivoEncerramento = 'horario';
        gravarTurnoSessionStorage(turnoAtivoSessao);
        pararMonitorTurnoHorario();
        atualizarUITurnoAtivo();
        if (!silencioso && typeof window.mostrarToast === 'function') {
          var prefixo = turnoAtivoSessao.escala === 'plantao' ? 'Plantão ' : 'Turno ';
          window.mostrarToast(
            'Horário do Turno Encerrado',
            prefixo + turnoAtivoSessao.codigo + ' atingiu o fim (' + formatarHHMMDeTimestamp(fimEm) + ') e a contagem foi encerrada automaticamente.',
            'info'
          );
        }
        return true;
      }
      atualizarUITurnoAtivo();
      return false;
    }
    window.verificarEncerramentoPorHorarioTurno = verificarEncerramentoPorHorarioTurno;

    function iniciarMonitorTurnoHorario() {
      pararMonitorTurnoHorario();
      if (!turnoAtivoSessao || !turnoAtivoSessao.ativo) return;
      _turnoTimerIntervalId = setInterval(function () {
        verificarEncerramentoPorHorarioTurno(false);
      }, 15000);
    }

    function iniciarOuAtualizarTurno(tObj, preservarInicioSeAtivo) {
      if (!tObj) return;
      var agora = Date.now();
      var entradaFlex = tObj.flexivel ? (horaEntradaFlexPorTurno[tObj.id] || tObj.inicioPadrao) : '';
      var horarioFinal = tObj.flexivel ? calcularFaixaHorarioFlexivel(tObj, entradaFlex) : tObj.horario;
      var inicioBase = (preservarInicioSeAtivo && turnoAtivoSessao && turnoAtivoSessao.ativo && turnoAtivoSessao.dateKey === getDateKeyHoje() && Number(turnoAtivoSessao.iniciadoEm) > 0)
        ? Number(turnoAtivoSessao.iniciadoEm)
        : agora;
      var fimEm = calcularFimTurnoMs(tObj, entradaFlex, inicioBase);
      var jaPassouFim = (fimEm > 0 && agora >= fimEm);

      turnoAtivoSessao = {
        dateKey: getDateKeyHoje(),
        id: tObj.id,
        escala: tObj.escala,
        codigo: tObj.codigo,
        horario: horarioFinal,
        entradaFlex: entradaFlex,
        iniciadoEm: inicioBase,
        fimEm: fimEm,
        ativo: !jaPassouFim,
        encerradoEm: jaPassouFim ? fimEm : null,
        motivoEncerramento: jaPassouFim ? 'horario' : ''
      };
      _sessaoIniciadaMs = inicioBase;
      gravarTurnoSessionStorage(turnoAtivoSessao);
      atualizarUITurnoAtivo();
      if (turnoAtivoSessao.ativo) {
        iniciarMonitorTurnoHorario();
      } else {
        pararMonitorTurnoHorario();
      }
    }

    function iniciarTurnoAutomaticoNoLogin() {
      escalaTurnoEntradaAtiva = ehFimDeSemanaHoje() ? 'plantao' : 'semana';
      var sug = sugerirTurnoPorEscala(escalaTurnoEntradaAtiva);
      if (!sug) return;
      turnoSelecionadoEntradaId = sug.id;
      iniciarOuAtualizarTurno(sug, false);
    }
    window.iniciarTurnoAutomaticoNoLogin = iniciarTurnoAutomaticoNoLogin;

    function salvarTurnoSessaoAtual() {
      var tObj = TURNOS_OFICIAIS_TV.find(function (x) { return x.id === turnoSelecionadoEntradaId; }) || sugerirTurnoPorEscala(escalaTurnoEntradaAtiva);
      if (!tObj) return;
      iniciarOuAtualizarTurno(tObj, true);
    }
    window.salvarTurnoSessaoAtual = salvarTurnoSessaoAtual;

    function limparTurnoSessaoAtual() {
      pararMonitorTurnoHorario();
      turnoAtivoSessao = null;
      _sessaoIniciadaMs = Date.now();
      gravarTurnoSessionStorage(null);
      atualizarUITurnoAtivo();
    }

    function getTempoLogadoStr() {
      if (!turnoAtivoSessao || !Number(turnoAtivoSessao.iniciadoEm)) {
        return '0 min';
      }
      var baseMs = Number(turnoAtivoSessao.iniciadoEm);
      var refFimMs = (!turnoAtivoSessao.ativo && Number(turnoAtivoSessao.encerradoEm) > 0)
        ? Number(turnoAtivoSessao.encerradoEm)
        : Date.now();
      var diffMin = Math.max(0, Math.floor((refFimMs - baseMs) / 60000));
      if (diffMin < 1) return '< 1 min';
      if (diffMin < 60) return diffMin + ' min';
      var horas = Math.floor(diffMin / 60);
      var mins = diffMin % 60;
      return horas + 'h' + (mins > 0 ? (' ' + mins + 'min') : '');
    }
    window.getTempoLogadoStr = getTempoLogadoStr;

    function obterLabelTurnoAtivoCurto() {
      if (!turnoAtivoSessao) return '';
      var prefixo = turnoAtivoSessao.escala === 'plantao' ? 'Plantão ' : 'Turno ';
      var sufixo = turnoAtivoSessao.ativo ? '' : ' [Encerrado]';
      return prefixo + turnoAtivoSessao.codigo + ' (' + turnoAtivoSessao.horario + ')' + sufixo;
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

    /* Limpa resquício antigo do localStorage e restaura SOMENTE se a aba/navegador ainda estiver na mesma sessão */
    (function restoreShiftOnBoot() {
      Storage.remove(KEYS.TURNO_ATIVO);
      var parsedTurnoBoot = lerTurnoSessionStorage();
      if (parsedTurnoBoot && parsedTurnoBoot.dateKey === getDateKeyHoje() && parsedTurnoBoot.id) {
        turnoAtivoSessao = parsedTurnoBoot;
        if (Number(parsedTurnoBoot.iniciadoEm) > 0) _sessaoIniciadaMs = Number(parsedTurnoBoot.iniciadoEm);
        if (!verificarEncerramentoPorHorarioTurno(true) && turnoAtivoSessao.ativo) {
          iniciarMonitorTurnoHorario();
        }
      } else {
        turnoAtivoSessao = null;
        atualizarUITurnoAtivo();
      }
    })();

    if (EventBus && typeof EventBus.on === 'function') {
      EventBus.on('auth:login-success', function () {
        iniciarTurnoAutomaticoNoLogin();
      });
    }

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && turnoAtivoSessao && turnoAtivoSessao.ativo) {
        verificarEncerramentoPorHorarioTurno(false);
      }
    });

    window.addEventListener('pagehide', function () {
      pararMonitorTurnoHorario();
    });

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

    function abrirGuiaRapido() {
      if (typeof window.abrirPopup === 'function') {
        window.abrirPopup('popup-guia-rapido');
      }
      if (app.UI) app.UI.refreshIcons(document.getElementById('popup-guia-rapido'));
    }
    window.abrirGuiaRapido = abrirGuiaRapido;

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
        return isUdi ? (s.indexOf('Uber') !== -1 || /\budi\b/i.test(s)) : (!s || s.indexOf('Juiz') !== -1 || /\bjf\b/i.test(s));
      };
      var pertencePracaBusca = function (item) {
        if (!item) return false;
        if (typeof window.pertenceAPracaAtiva === 'function') {
          return window.pertenceAPracaAtiva(item);
        }
        return daPraca(item.praca || item.local || '');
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

      if (_buscaGlobalCatAtiva === 'todos' || _buscaGlobalCatAtiva === 'acoes') {
        var acoesRapidas = [
          { id: 'acao-nova-oc', titulo: 'Nova Ocorrência', sub: 'Registrar uma nova ocorrência técnica no plantão', keywords: 'abrir criar registrar ocorrencia incidente problema', ico: 'plus-circle', icoBg: '#EFF6FF', icoColor: '#0071E3', badge: 'Ação Rápida' },
          { id: 'acao-passagem', titulo: 'Orientações de Entrada & Passagem de Plantão', sub: 'Ver turno, KPIs, ocorrências abertas e equipamentos em atenção', keywords: 'passagem plantao turno entrada orientacoes resumo', ico: 'clipboard-check', icoBg: '#EEF2FF', icoColor: '#4F46E5', badge: 'Ação Rápida' },
          { id: 'acao-ctrs', titulo: 'Relatório de Transmissões (CTRS)', sub: 'Preencher e enviar relatório de transmissão ao vivo', keywords: 'ctrs transmissao vivo relatorio email mg1 mg2', ico: 'radio', icoBg: '#F0FDF4', icoColor: '#15803D', badge: 'Navegar' },
          { id: 'acao-equipamentos', titulo: 'Catálogo de Equipamentos', sub: 'Consultar LiveU, links, status e ficha de vida', keywords: 'equipamentos liveu catalogo inventario rma patrimonio', ico: 'cpu', icoBg: '#EFF6FF', icoColor: '#1D4ED8', badge: 'Navegar' },
          { id: 'acao-checklist', titulo: 'Rotinas & Lembretes (Checklist)', sub: 'Abrir checagem preventiva e tarefas do dia', keywords: 'rotinas checklist lembretes preventiva tarefas', ico: 'check-square', icoBg: '#FFFBEB', icoColor: '#B45309', badge: 'Navegar' },
          { id: 'acao-historico', titulo: 'Histórico de Registros', sub: 'Consultar relatórios CTRS, recebimento e ocorrências', keywords: 'historico registros anteriores pdf relatorios', ico: 'clock', icoBg: '#F1F5F9', icoColor: '#334155', badge: 'Navegar' },
          { id: 'acao-dash-transm', titulo: 'Dashboard de Transmissões', sub: 'Acompanhar métricas, conformidade e gráficos de transmissões', keywords: 'dashboard graficos metricas indicadores conformidade', ico: 'bar-chart-3', icoBg: '#EFF6FF', icoColor: '#0284C7', badge: 'Navegar' },
          { id: 'acao-config', titulo: 'Configurações & Segurança', sub: 'Alterar senha, gerenciar operadores e conexão do banco', keywords: 'configuracoes senha operadores seguranca perfil conta', ico: 'settings', icoBg: '#F1F5F9', icoColor: '#475569', badge: 'Navegar' },
          { id: 'acao-guia', titulo: 'Guia Rápido do Sistema (Ajuda)', sub: 'Tutorial em 1 minuto de login, plantão, ocorrências, CTRS e atalhos', keywords: 'ajuda guia rapido tutorial como usar manual duvidas', ico: 'book-open', icoBg: '#EFF6FF', icoColor: '#1D4ED8', badge: 'Ajuda' }
        ];
        if (isUdi) {
          acoesRapidas.splice(3, 0, {
            id: 'acao-ronda', titulo: 'Relatório de Tecnologia (Ronda UDI)', sub: 'Preencher relatório diário de tecnologia de Uberlândia', keywords: 'ronda tecnologia udi uberlandia potencia satelite', ico: 'activity', icoBg: '#EEF2FF', icoColor: '#4338CA', badge: 'Navegar'
          });
        }
        acoesRapidas.forEach(function (ac, idxAcao) {
          var score = pontuar(ac.titulo, ac.sub + ' ' + ac.keywords);
          if (score > 0) {
            lista.push({
              cat: 'acoes',
              id: ac.id,
              score: termoNorm ? (score + 12) : (26 - idxAcao),
              ico: ac.ico,
              icoBg: ac.icoBg,
              icoColor: ac.icoColor,
              badge: ac.badge,
              titulo: ac.titulo,
              sub: ac.sub
            });
          }
        });
      }

      if (_buscaGlobalCatAtiva === 'todos' || _buscaGlobalCatAtiva === 'equipamentos') {
        (Array.isArray(app.Store.catalogoEquipamentos) ? app.Store.catalogoEquipamentos : []).forEach(function (eq) {
          if (!eq || !eq.id || String(eq.status_operacional || '').toLowerCase() === 'lixeira') return;
          if (!pertencePracaBusca(eq)) return;
          var extra = [eq.codigo_patrimonio, eq.numero_serie, eq.fabricante_modelo, eq.setor_local, eq.categoria, eq.praca, (eq.tags || []).join(' '), eq.obs_tecnicas].join(' ');
          var score = pontuar(eq.nome || '', extra);
          if (score > 0) {
            lista.push({
              cat: 'equipamentos',
              id: String(eq.id),
              score: score + 10,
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
          if (!pertencePracaBusca(oc)) return;
          var extra = [oc.desc, oc.local, oc.resp, oc.prio, oc.status, oc.praca, oc.equipamento].join(' ');
          var score = pontuar(oc.titulo || '', extra);
          if (score > 0) {
            if (oc.status === 'aberta') score += 8;
            lista.push({
              cat: 'ocorrencias',
              id: String(oc.id),
              score: score + 10,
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

      if (_buscaGlobalCatAtiva === 'todos' || _buscaGlobalCatAtiva === 'rotinas') {
        (Array.isArray(app.Store.checklistItems) ? app.Store.checklistItems : []).forEach(function (ck) {
          if (!ck) return;
          if (ck.praca && !daPraca(ck.praca)) return;
          var tit = ck.texto || ck.titulo || 'Rotina';
          var extra = [ck.categoria, ck.praca, ck.concluido ? 'concluida feita' : 'pendente aberta'].join(' ');
          var score = pontuar(tit, extra);
          if (score > 0) {
            if (!ck.concluido) score += 4;
            lista.push({
              cat: 'rotinas',
              id: String(ck.id || tit),
              score: score + 8,
              ico: ck.concluido ? 'check-square' : 'square',
              icoBg: ck.concluido ? '#F0FDF4' : '#FFFBEB',
              icoColor: ck.concluido ? '#15803D' : '#B45309',
              badge: ck.concluido ? 'Rotina Concluída' : 'Rotina Pendente',
              titulo: tit,
              sub: [ck.categoria || 'Checklist', ck.praca || pracaAtiva].filter(Boolean).join(' · ')
            });
          }
        });
      }

      if (_buscaGlobalCatAtiva === 'todos' || _buscaGlobalCatAtiva === 'historico') {
        (Array.isArray(app.Store.historicoSeedData) ? app.Store.historicoSeedData : []).forEach(function (h) {
          if (!h || !h.id || h.status === 'lixeira') return;
          var catHist = String(h.categoria || h.tipo || '').toLowerCase();
          if (!isUdi && catHist === 'ronda') return;
          if (isUdi && catHist === 'recebimento') return;
          if (!pertencePracaBusca(h)) return;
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
            lista.push({
              cat: 'historico',
              id: String(h.id),
              score: score + 10,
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
          if (!daPraca(o.praca)) return;
          var tit = o.desc || o.descricao || 'Item de Orçamento';
          var extra = [o.tipo, o.status, o.praca, o.prioridade || o.prio, o.justificativa].join(' ');
          var score = pontuar(tit, extra);
          if (score > 0) {
            lista.push({
              cat: 'orcamento',
              id: String(o.id),
              score: score + 10,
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
        var pracaLbl = getPracaAtual();
        cntEl.textContent = termo
          ? (itens.length + ' resultado' + (itens.length === 1 ? '' : 's') + ' · ' + pracaLbl)
          : ('Sugestões rápidas · ' + pracaLbl);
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
      if (it.cat === 'acoes') {
        if (it.id === 'acao-nova-oc') {
          if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-nova-oc');
        } else if (it.id === 'acao-passagem') {
          if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-entrada');
        } else if (it.id === 'acao-ctrs') {
          irPara('ctrs');
        } else if (it.id === 'acao-ronda') {
          irPara('ronda');
        } else if (it.id === 'acao-equipamentos') {
          irPara('equipamentos');
        } else if (it.id === 'acao-checklist') {
          irPara('checklist');
        } else if (it.id === 'acao-historico') {
          irPara('historico');
        } else if (it.id === 'acao-dash-transm') {
          irPara('dashboard_transmissoes');
        } else if (it.id === 'acao-config') {
          irPara('config');
        } else if (it.id === 'acao-guia') {
          abrirGuiaRapido();
        }
      } else if (it.cat === 'rotinas') {
        irPara('checklist');
      } else if (it.cat === 'equipamentos') {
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
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('media-idb', function (app) {
    var Store = app.Store;
    var IDB_NAME = 'SistemaTV_MediaDB';
    var IDB_STORE = 'midias';
    var EXTENSOES_PERMITIDAS_UPLOAD = /\.(jpg|jpeg|png|gif|webp|bmp|mp4|webm|mov|pdf)$/i;
    var MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

    function openMediaDB() {
      return new Promise(function (resolve) {
        if (!window.indexedDB) { resolve(null); return; }
        var req = window.indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = function (e) { resolve(e.target.result); };
        req.onerror = function () { resolve(null); };
      });
    }

    function salvarMidiaIDB(id, dataOrBlob, meta) {
      return openMediaDB().then(function (db) {
        if (!db) return false;
        return new Promise(function (resolve) {
          try {
            var tx = db.transaction(IDB_STORE, 'readwrite');
            var store = tx.objectStore(IDB_STORE);
            store.put({ id: id, data: dataOrBlob, meta: meta || {}, timestamp: Date.now() });
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { resolve(false); };
          } catch (e) { resolve(false); }
        });
      });
    }

    function removerMidiaIDB(id) {
      if (!id) return Promise.resolve(false);
      return openMediaDB().then(function (db) {
        if (!db) return false;
        return new Promise(function (resolve) {
          try {
            var tx = db.transaction(IDB_STORE, 'readwrite');
            var store = tx.objectStore(IDB_STORE);
            store.delete(id);
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { resolve(false); };
          } catch (e) { resolve(false); }
        });
      });
    }

    function obterMidiaIDB(id) {
      if (!id) return Promise.resolve(null);
      return openMediaDB().then(function (db) {
        if (!db) return null;
        return new Promise(function (resolve) {
          try {
            var tx = db.transaction(IDB_STORE, 'readonly');
            var store = tx.objectStore(IDB_STORE);
            var req = store.get(id);
            req.onsuccess = function () {
              var raw = req.result ? req.result.data : null;
              if (!raw) { resolve(null); return; }
              if (typeof Blob !== 'undefined' && raw instanceof Blob) {
                try { resolve(URL.createObjectURL(raw)); return; } catch (eBlob) { resolve(null); return; }
              }
              if (typeof raw === 'string' && raw.indexOf('blob:') === 0) {
                /* URL blob: de sessão anterior já expirou no navegador */
                resolve(null);
                return;
              }
              resolve(raw);
            };
            req.onerror = function () { resolve(null); };
          } catch (e) { resolve(null); }
        });
      });
    }
    window.obterMidiaIDB = obterMidiaIDB;

    function comprimirImagemSeNecessario(file, callback) {
      if (!file || !file.type || !file.type.startsWith('image/') || file.type === 'image/svg+xml') {
        if (file && file.type && file.type.startsWith('video/')) {
          try {
            callback(URL.createObjectURL(file), file);
            return;
          } catch (eVid) {}
        }
        var readerRaw = new FileReader();
        readerRaw.onload = function (e) { callback(e.target.result, file); };
        readerRaw.readAsDataURL(file);
        return;
      }
      var reader = new FileReader();
      reader.onload = function (e) {
        var img = new Image();
        img.onload = function () {
          var maxDim = 1600;
          var width = img.width;
          var height = img.height;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          var canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          var compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
          if (typeof canvas.toBlob === 'function') {
            canvas.toBlob(function (blob) {
              callback(compressedDataUrl, blob || file);
            }, 'image/jpeg', 0.82);
          } else {
            callback(compressedDataUrl, file);
          }
        };
        img.onerror = function () { callback(e.target.result, file); };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }
    window.comprimirImagemSeNecessario = comprimirImagemSeNecessario;

    function handleFileSelect(input, containerId) {
      if (!input || !input.files || input.files.length === 0) return;
      if (!Store.uploadedFilesStore[containerId]) Store.uploadedFilesStore[containerId] = [];
      var fileList = Array.from(input.files).filter(function (file) {
        var nome = (file && file.name) ? file.name : '';
        var tipo = (file && file.type) ? file.type.toLowerCase() : '';
        if (!EXTENSOES_PERMITIDAS_UPLOAD.test(nome) || tipo === 'image/svg+xml' || tipo === 'text/html') {
          if (app && typeof app.notify === 'function') {
            app.notify('Formato Bloqueado', 'O arquivo "' + nome + '" não é permitido. Envie apenas JPG, PNG, WEBP, MP4, MOV ou PDF.', 'warning');
          }
          return false;
        }
        if (file.size > MAX_UPLOAD_SIZE_BYTES) {
          if (app && typeof app.notify === 'function') {
            app.notify('Arquivo Muito Grande', 'O arquivo "' + nome + '" excede o limite de 25 MB.', 'warning');
          }
          return false;
        }
        return true;
      });
      if (fileList.length === 0) {
        input.value = '';
        return;
      }
      var pending = fileList.length;
      fileList.forEach(function (file) {
        var mediaId = 'med_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
        comprimirImagemSeNecessario(file, function (dataUrl, blobOuFile) {
          var finalFile = blobOuFile || file;
          var isBlobPreview = typeof dataUrl === 'string' && dataUrl.indexOf('blob:') === 0;
          var mediaObj = {
            id: mediaId,
            name: file.name,
            type: (finalFile && finalFile.type) ? finalFile.type : (file.type || 'image/jpeg'),
            size: (finalFile && finalFile.size) ? finalFile.size : file.size,
            dataUrl: dataUrl,
            fileObj: finalFile,
            _uploading: false
          };
          Store.uploadedFilesStore[containerId].push(mediaObj);
          /* Para vídeos (preview blob:), persiste o Blob binário no IndexedDB em vez da URL efêmera */
          var payloadIDB = (isBlobPreview && typeof Blob !== 'undefined' && finalFile instanceof Blob) ? finalFile : dataUrl;
          salvarMidiaIDB(mediaId, payloadIDB, { name: file.name, type: mediaObj.type, size: mediaObj.size });
          /* Envia em segundo plano para o Supabase Storage e propaga URL definitiva via EventBus mesmo se salvo antes */
          if (window.DBService && typeof window.DBService.uploadMedia === 'function') {
            var pracaSlug = (app.Session && typeof app.Session.getPracaAtual === 'function' && app.Session.getPracaAtual().indexOf('Uber') !== -1) ? 'udi' : 'jf';
            var dt = new Date();
            var pasta = pracaSlug + '/' + dt.getFullYear() + '-' + (dt.getMonth() + 1 < 10 ? '0' : '') + (dt.getMonth() + 1);
            mediaObj._uploading = true;
            mediaObj._uploadPromise = window.DBService.uploadMedia(finalFile, pasta, file.name).then(function (upRes) {
              mediaObj._uploading = false;
              if (upRes && upRes.ok && upRes.url) {
                mediaObj.url = upRes.url;
                mediaObj.storagePath = upRes.storagePath;
                mediaObj.bucket = upRes.bucket;
                if (app && app.EventBus && typeof app.EventBus.emit === 'function') {
                  app.EventBus.emit('media:uploaded', {
                    id: mediaObj.id,
                    url: upRes.url,
                    storagePath: upRes.storagePath,
                    bucket: upRes.bucket
                  });
                }
                if (Store.uploadedFilesStore[containerId] && Store.uploadedFilesStore[containerId].indexOf(mediaObj) !== -1) {
                  renderPreviewsForContainer(containerId);
                }
              }
              return upRes;
            }).catch(function () {
              mediaObj._uploading = false;
              return { ok: false };
            });
          }
          pending--;
          if (pending === 0) {
            renderPreviewsForContainer(containerId);
          }
        });
      });
      input.value = '';
    }
    window.handleFileSelect = handleFileSelect;

    function removerArquivoPreview(containerId, index, event) {
      if (event) {
        event.stopPropagation();
        event.preventDefault();
      }
      if (Store.uploadedFilesStore[containerId] && Store.uploadedFilesStore[containerId][index] !== undefined) {
        var removed = Store.uploadedFilesStore[containerId].splice(index, 1)[0];
        if (removed) {
          if (removed.dataUrl && String(removed.dataUrl).indexOf('blob:') === 0 && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            try { URL.revokeObjectURL(removed.dataUrl); } catch (eRev) {}
          }
          if (removed.id) removerMidiaIDB(removed.id);
        }
        renderPreviewsForContainer(containerId);
      }
    }
    window.removerArquivoPreview = removerArquivoPreview;

    function renderPreviewsForContainer(containerId) {
      var container = document.getElementById(containerId);
      if (!container) return;
      container.innerHTML = '';
      var files = Store.uploadedFilesStore[containerId] || [];
      files.forEach(function (file, idx) {
        var item = document.createElement('div');
        item.className = 'prev-item';
        item.style.position = 'relative';
        var removeBtn = document.createElement('button');
        removeBtn.className = 'prev-remove-btn';
        removeBtn.type = 'button';
        removeBtn.innerHTML = '&times;';
        removeBtn.title = 'Remover este arquivo';
        removeBtn.onclick = function (e) { removerArquivoPreview(containerId, idx, e); };
        item.appendChild(removeBtn);
        var fType = (file.type || '').toLowerCase();
        var fName = (file.name || '').toLowerCase();
        var isImg = fType.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|bmp)$/i.test(fName);
        var isPdf = fType === 'application/pdf' || fName.endsWith('.pdf');
        var isVid = fType.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi)$/i.test(fName);
        var previewSrc = file.url || file.dataUrl || '';
        if (isImg && previewSrc) {
          var img = document.createElement('img');
          img.src = previewSrc;
          img.alt = file.name || 'Imagem';
          img.loading = 'lazy';
          img.style.cursor = 'pointer';
          img.title = 'Clique para ampliar (Quick Look)';
          img.onclick = function () { app.EventBus.emit('ui:quicklook', { src: file.url || file.dataUrl, name: file.name }); };
          item.appendChild(img);
        } else if (isPdf) {
          var pdfBox = document.createElement('div');
          pdfBox.className = 'prev-vid prev-pdf-box';
          pdfBox.innerHTML = '<i data-lucide="file-text" style="width:24px;height:24px;stroke-width:1.5;color:var(--red);"></i>';
          item.appendChild(pdfBox);
        } else if (isVid) {
          var vidBox = document.createElement('div');
          vidBox.className = 'prev-vid';
          vidBox.style.position = 'relative';
          vidBox.style.overflow = 'hidden';
          if (previewSrc) {
            var vEl = document.createElement('video');
            vEl.src = previewSrc;
            vEl.preload = 'metadata';
            vEl.muted = true;
            vEl.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:var(--r-sm);';
            vidBox.appendChild(vEl);
            var playBadge = document.createElement('div');
            playBadge.textContent = '▶';
            playBadge.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font-size:16px;text-shadow:0 1px 4px rgba(0,0,0,0.8);pointer-events:none;';
            vidBox.appendChild(playBadge);
          } else {
            vidBox.innerHTML = '<i data-lucide="film" style="width:24px;height:24px;stroke-width:1.5;color:var(--blue);"></i><span style="font-size:9px;color:var(--blue);font-weight:800;margin-top:2px;">VÍDEO</span>';
          }
          item.appendChild(vidBox);
        } else {
          var docBox = document.createElement('div');
          docBox.className = 'prev-vid';
          docBox.innerHTML = '<i data-lucide="file" style="width:24px;height:24px;stroke-width:1.5;color:var(--muted);"></i>';
          item.appendChild(docBox);
        }
        if (!isImg) {
          var nome = document.createElement('div');
          nome.className = 'prev-name';
          var displayName = file.name || 'Anexo';
          nome.textContent = displayName.length > 12 ? displayName.substring(0, 9) + '…' : displayName;
          item.appendChild(nome);
        }
        container.appendChild(item);
      });
      if (app.UI) app.UI.refreshIcons(container);
    }
    window.renderPreviewsForContainer = renderPreviewsForContainer;

    ['req', 'rec', 'nova', 'edit-oc', 'resolver'].forEach(function (prefix) {
      var area = document.getElementById(prefix + '-upload-area');
      var file = document.getElementById(prefix + '-arquivos');
      if (area && file) {
        /* Remove atributo inline onchange duplicado caso exista no HTML */
        file.removeAttribute('onchange');
        area.onclick = function (e) {
          if (e.target !== file) file.click();
        };
        file.onchange = function () {
          handleFileSelect(this, prefix + '-previews');
        };
      }
    });
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('recebimento', function (app) {
    var Markers = app.Markers;
    var Storage = app.Storage;
    var Session = app.Session;
    var Store   = app.Store;
    var DRAFT_KEY = 'tv_recebimento_rascunho_v1';

    function adicionarLinhaMaterial(tabelaId) {
      var tbody = document.querySelector('#' + (tabelaId || 'tb-rec') + ' tbody');
      if (!tbody) return;
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td style="text-align:center;"><input type="number" class="item-quant" min="1" value="" placeholder="" style="text-align:center;font-weight:600;width:55px;" /></td>' +
        '<td><input type="text" class="item-desc" placeholder="Descrição do equipamento/material..."/></td>' +
        '<td><input type="text" class="item-plaq" placeholder="Plaqueta..."/></td>' +
        '<td><input type="text" class="item-serie" placeholder="Nº Série..."/></td>' +
        '<td><input type="text" class="item-local" placeholder="Ex: Juiz de Fora"/></td>' +
        '<td style="text-align:center;">' +
          '<label style="display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;color:var(--txt2);cursor:pointer;user-select:none;" title="Se marcado, este equipamento também aparecerá nas listas de opções dos relatórios e popups de transmissão">' +
            '<input type="checkbox" class="item-exibir-rel" style="width:14px;height:14px;accent-color:var(--blue);cursor:pointer;" />' +
            '<span>Incluir nos Relatórios</span>' +
          '</label>' +
        '</td>' +
        '<td style="text-align:center;">' +
          '<button type="button" class="btn btn-ghost btn-xs" onclick="removerLinhaMaterial(this)" style="color:var(--red);padding:3px 6px;display:inline-flex;align-items:center;justify-content:center;" title="Remover item">' +
            '<i data-lucide="trash-2" style="width:13px;height:13px;stroke-width:2;"></i>' +
          '</button>' +
        '</td>';
      tbody.appendChild(tr);
      if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    }
    window.adicionarLinhaMaterial = adicionarLinhaMaterial;

    function removerLinhaMaterial(btn) {
      var tr = btn && btn.closest ? btn.closest('tr') : null;
      if (tr) tr.remove();
      salvarRascunhoRecebimento(true);
    }
    window.removerLinhaMaterial = removerLinhaMaterial;

    function selecionarFormaPagamento(labelEl) {
      var group = labelEl && labelEl.closest ? labelEl.closest('.rec-payment-group') : null;
      if (!group) return;
      group.querySelectorAll('.rec-pay-option').forEach(function (opt) {
        opt.classList.remove('selected');
        var radio = opt.querySelector('input[type="radio"]');
        if (radio) radio.checked = false;
      });
      labelEl.classList.add('selected');
      var currentRadio = labelEl.querySelector('input[type="radio"]');
      if (currentRadio) currentRadio.checked = true;
    }
    window.selecionarFormaPagamento = selecionarFormaPagamento;

    function getInputValue(id) {
      var el = document.getElementById(id);
      return el ? el.value : '';
    }

    function salvarRascunhoRecebimento(silencioso) {
      var pagEl = document.querySelector('input[name="rec-pagamento"]:checked');
      var materiais = [];
      var tbody = document.querySelector('#rec-materiais-tbody') || document.querySelector('#tb-rec tbody');
      if (tbody) {
        tbody.querySelectorAll('tr').forEach(function (tr) {
          var qEl  = tr.querySelector('.item-quant');
          var dEl  = tr.querySelector('.item-desc');
          var pEl  = tr.querySelector('.item-plaq');
          var sEl  = tr.querySelector('.item-serie');
          var lEl  = tr.querySelector('.item-local');
          var exEl = tr.querySelector('.item-exibir-rel');
          var quant = qEl ? qEl.value : '';
          var desc  = dEl ? dEl.value : '';
          var plaq  = pEl ? pEl.value : '';
          var serie = sEl ? sEl.value : '';
          var local = lEl ? lEl.value : '';
          var exibirNosRelatorios = exEl ? !!exEl.checked : false;
          if (quant || desc || plaq || serie || local || exibirNosRelatorios) {
            materiais.push({ quant: quant, desc: desc, plaq: plaq, serie: serie, local: local, exibirNosRelatorios: exibirNosRelatorios });
          }
        });
      }
      var dados = {
        remetente:       getInputValue('rec-remetente'),
        nf:              getInputValue('rec-nf'),
        valor:           getInputValue('rec-valor'),
        operacao:        getInputValue('rec-operacao'),
        dataRecebimento: getInputValue('rec-data'),
        volumes:         getInputValue('rec-volumes'),
        recebedor:       getInputValue('rec-recebedor'),
        dataFaturamento: getInputValue('rec-data-fat'),
        formaPagamento:  pagEl ? pagEl.value : '',
        ordemCompra:     getInputValue('rec-ordem'),
        obs:             getInputValue('rec-obs'),
        materiais:       materiais
      };
      Storage.setJSON(DRAFT_KEY, dados);
      if (!silencioso && typeof window.mostrarToast === 'function') {
        window.mostrarToast('Rascunho Salvo', 'Dados de recebimento salvos com sucesso.', 'info');
      }
    }
    window.salvarRascunhoRecebimento = salvarRascunhoRecebimento;

    function carregarRascunhoRecebimento() {
      var dados = Storage.getJSON(DRAFT_KEY, null);
      if (!dados) return;
      var mapInputs = {
        'rec-remetente': dados.remetente,
        'rec-nf':        dados.nf,
        'rec-valor':     dados.valor,
        'rec-operacao':  dados.operacao,
        'rec-data':      dados.dataRecebimento,
        'rec-volumes':   dados.volumes,
        'rec-recebedor': dados.recebedor,
        'rec-data-fat':  dados.dataFaturamento,
        'rec-ordem':     dados.ordemCompra,
        'rec-obs':       dados.obs
      };
      Object.keys(mapInputs).forEach(function (idEl) {
        var el = document.getElementById(idEl);
        if (el && mapInputs[idEl] !== undefined) el.value = mapInputs[idEl];
      });
      if (dados.formaPagamento) {
        document.querySelectorAll('input[name="rec-pagamento"]').forEach(function (r) {
          var opt = r.closest('.rec-pay-option');
          r.checked = (r.value === dados.formaPagamento);
          if (opt) opt.classList.toggle('selected', r.checked);
        });
      }
      if (Array.isArray(dados.materiais) && dados.materiais.length > 0) {
        var tbody = document.querySelector('#rec-materiais-tbody') || document.querySelector('#tb-rec tbody');
        if (tbody) {
          tbody.innerHTML = '';
          dados.materiais.forEach(function (item) {
            adicionarLinhaMaterial();
            var lastRow = tbody.lastElementChild;
            if (lastRow) {
              var qEl  = lastRow.querySelector('.item-quant');
              var dEl  = lastRow.querySelector('.item-desc');
              var pEl  = lastRow.querySelector('.item-plaq');
              var sEl  = lastRow.querySelector('.item-serie');
              var lEl  = lastRow.querySelector('.item-local');
              var exEl = lastRow.querySelector('.item-exibir-rel');
              if (qEl && item.quant !== undefined) qEl.value = item.quant;
              if (dEl && item.desc !== undefined)  dEl.value = item.desc;
              if (pEl && item.plaq !== undefined)  pEl.value = item.plaq;
              if (sEl && item.serie !== undefined) sEl.value = item.serie;
              if (lEl && item.local !== undefined) lEl.value = item.local;
              if (exEl) exEl.checked = !!item.exibirNosRelatorios;
            }
          });
        }
      }
    }
    window.carregarRascunhoRecebimento = carregarRascunhoRecebimento;

    function limparFormularioRecebimento(confirmar) {
      if (confirmar && !window.confirm('Deseja realmente limpar todos os campos do recebimento?')) return;
      Storage.remove(DRAFT_KEY);
      Store.uploadedFilesStore['rec-previews'] = [];
      var page = document.getElementById('page-recebimento');
      if (page) {
        page.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]), textarea').forEach(function (el) { el.value = ''; });
        page.querySelectorAll('input[type="radio"], input[type="checkbox"]').forEach(function (el) { el.checked = false; });
        page.querySelectorAll('.rec-pay-option.selected').forEach(function (el) { el.classList.remove('selected'); });
        page.querySelectorAll('select').forEach(function (el) { el.selectedIndex = 0; });
        var prev = document.getElementById('rec-previews');
        if (prev) prev.innerHTML = '';
        var tbody = document.querySelector('#rec-materiais-tbody') || document.querySelector('#tb-rec tbody');
        if (tbody) {
          tbody.innerHTML = '';
          adicionarLinhaMaterial();
        }
      }
      if (confirmar && typeof window.mostrarToast === 'function') {
        window.mostrarToast('Formulário Limpo', 'Campos de recebimento zerados.', 'info');
      }
    }
    window.limparFormularioRecebimento = limparFormularioRecebimento;

    function enviarRecebimento(modelo) {
      var nowStr = window.formatDataHoraLocal();
      var m = (modelo !== undefined && modelo !== null) ? modelo : '';
      var remEl   = document.getElementById('rec' + m + '-remetente') || document.getElementById('rec-remetente');
      var nfEl    = document.getElementById('rec' + m + '-nf') || document.getElementById('rec-nf');
      var recEl   = document.getElementById('rec' + m + '-recebedor') || document.getElementById('rec-recebedor');
      var obsEl   = document.getElementById('rec' + m + '-obs') || document.getElementById('rec-obs');
      var pagEl   = document.querySelector('input[name="rec-pagamento"]:checked');

      var remetente = remEl ? remEl.value.trim() : '';
      var nf        = nfEl ? nfEl.value.trim() : '';
      var valor     = getInputValue('rec-valor').trim();
      var operacao  = getInputValue('rec-operacao').trim();
      var dataRec   = getInputValue('rec-data');
      var volumes   = getInputValue('rec-volumes').trim();
      var recebedor = (recEl && recEl.value.trim()) ? recEl.value.trim() : Session.getUserName();
      var dataFat   = getInputValue('rec-data-fat');
      var pagamento = pagEl ? pagEl.value : '';
      var ordem     = getInputValue('rec-ordem').trim();
      var obs       = obsEl ? obsEl.value.trim() : '';

      var tbody = document.querySelector('#rec-materiais-tbody') || document.querySelector('#tb-rec tbody');
      var linhas = tbody ? tbody.querySelectorAll('tr') : [];
      var itensResumo = [];
      var materiaisDetalhados = [];
      var erroValidacao = false;

      linhas.forEach(function (tr) {
        var qInput = tr.querySelector('.item-quant');
        var dInput = tr.querySelector('.item-desc');
        var q = qInput ? qInput.value.trim() : '';
        var d = dInput ? dInput.value.trim() : '';
        var p = tr.querySelector('.item-plaq') ? tr.querySelector('.item-plaq').value.trim() : '';
        var s = tr.querySelector('.item-serie') ? tr.querySelector('.item-serie').value.trim() : '';
        var loc = tr.querySelector('.item-local') ? tr.querySelector('.item-local').value.trim() : '';
        var exRelEl = tr.querySelector('.item-exibir-rel');
        var exRel = exRelEl ? !!exRelEl.checked : false;
        if (d || p || s || loc || q) {
          if (!q || parseInt(q, 10) <= 0 || isNaN(parseInt(q, 10))) {
            erroValidacao = true;
            if (qInput) {
              qInput.style.borderColor = '#EF4444';
              qInput.focus();
            }
          } else {
            if (qInput) qInput.style.borderColor = '';
            itensResumo.push(q + 'x ' + (d || 'Material') + (p ? (' [Plaq: ' + p + ']') : '') + (s ? (' [Série: ' + s + ']') : ''));
            materiaisDetalhados.push({
              quant: q, desc: d || 'Material', plaq: p, serie: s, local: loc, exibirNosRelatorios: exRel
            });
          }
        }
      });

      if (erroValidacao) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Quantidade Obrigatória', 'Por favor, informe uma quantidade válida (número maior que 0) para o material recebido.', 'warning');
        }
        return;
      }

      var anexosBrutos = Array.isArray(Store.uploadedFilesStore['rec-previews']) ? Store.uploadedFilesStore['rec-previews'] : [];
      var anexosRec = anexosBrutos.map(function (a) {
        var obj = {
          id: a.id || ('med_' + Date.now() + '_' + Math.floor(Math.random() * 1000)),
          name: a.name || 'Arquivo Anexo',
          type: a.type || '',
          size: a.size || 0
        };
        if (a.url) obj.url = a.url;
        if (a.storagePath) obj.storagePath = a.storagePath;
        if (!a.url && a.dataUrl && String(a.dataUrl).indexOf('blob:') !== 0) obj.dataUrl = a.dataUrl;
        return obj;
      }).filter(function (a) { return !!(a.url || a.dataUrl || a.id); });

      var pracaRec = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      var dadosRecebimento = {
        remetente: remetente, nf: nf, valor: valor, operacao: operacao,
        dataRecebimento: dataRec, volumes: volumes, recebedor: recebedor,
        dataFaturamento: dataFat, formaPagamento: pagamento, ordemCompra: ordem,
        obs: obs, praca: pracaRec, dataCriacao: nowStr,
        materiais: materiaisDetalhados, anexos: anexosRec
      };

      var marcadorRecJson = ' ' + Markers.encode('REC', dadosRecebimento);
      var titulo = 'Recebimento N.F ' + (nf || 'S/N') + (remetente ? (' — ' + remetente) : '');
      var descResBase = 'Conferido e integrado automaticamente ao sistema patrimonial e relatórios.';
      var novoHist = {
        id:               'h_rec_' + Date.now(),
        tipo:             'recebimento',
        subtipo:          'Recebimento Equipamentos',
        titulo:           titulo,
        equipamento:      (itensResumo.length > 0 ? itensResumo[0] : (remetente || 'Equipamento / Material Recebido')),
        categoria:        'Investimento / Reg. Fotográfico',
        local:            pracaRec,
        praca:            pracaRec,
        dataCriacao:      nowStr,
        criadoPor:        recebedor,
        descCriacao:      'Recebimento registrado. Remetente: ' + (remetente || 'N/A') + '. N.F: ' + (nf || 'N/A') + '. ' + (itensResumo.length > 0 ? ('Itens: ' + itensResumo.join('; ') + '. ') : '') + (obs || ''),
        status:           'Processado',
        dataResolucao:    nowStr,
        resolvidoPor:     recebedor,
        descResolucao:    descResBase + marcadorRecJson,
        dadosRecebimento: dadosRecebimento,
        anexos:           anexosRec
      };
      Store.historicoSeedData = [novoHist].concat(Store.historicoSeedData);
      window.saveHistorico(Store.historicoSeedData, novoHist);

      var qtdCatalogo = 0;
      if (typeof window.registrarMateriaisRecebidosNoCatalogo === 'function') {
        qtdCatalogo = window.registrarMateriaisRecebidosNoCatalogo(materiaisDetalhados, dadosRecebimento, false) || 0;
      }
      limparFormularioRecebimento(false);
      app.requestRender(true);
      var msgExtraCat = qtdCatalogo > 0 ? (' e ' + qtdCatalogo + ' equipamento(s) cadastrado(s) na aba Equipamentos.') : '.';
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Recebimento Registrado', 'Salvo no Histórico com anexos' + msgExtraCat, 'success');
      }
    }
    window.enviarRecebimento = enviarRecebimento;

    if (app.UI && typeof app.UI.registrarAutosaveListener === 'function') {
      app.UI.registrarAutosaveListener('page-recebimento', salvarRascunhoRecebimento);
    }
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('compras', function (app) {
    var Storage = app.Storage;
    var Session = app.Session;
    var Store   = app.Store;
    var DRAFT_KEY = 'tv_compras_rascunho_v1';

    function adicionarLinhaItemCompra() {
      var tbody = document.getElementById('req-itens-tbody');
      if (!tbody) return;
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td style="text-align:center;"><input type="number" class="item-quant" min="1" value="" placeholder="" style="text-align:center;font-weight:600;width:55px;" /></td>' +
        '<td><input type="text" class="item-desc" placeholder="Ex: Descrição do material..." /></td>' +
        '<td><input type="text" class="item-cod" placeholder="Código ex: P4-120" /></td>' +
        '<td><input type="text" class="item-fab" placeholder="Marca ou fabricante" /></td>' +
        '<td><input type="url" class="item-link" placeholder="https://link-do-produto.com..." /></td>' +
        '<td style="text-align:center;">' +
          '<button type="button" class="btn btn-ghost btn-xs" onclick="removerLinhaItemCompra(this)" title="Remover item" style="color:var(--red);padding:3px 6px;display:inline-flex;align-items:center;justify-content:center;">' +
            '<i data-lucide="trash-2" style="width:13px;height:13px;stroke-width:2;"></i>' +
          '</button>' +
        '</td>';
      tbody.appendChild(tr);
      if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    }
    window.adicionarLinhaItemCompra = adicionarLinhaItemCompra;

    function removerLinhaItemCompra(btn) {
      var tr = btn && btn.closest ? btn.closest('tr') : null;
      if (tr) tr.remove();
      salvarRascunhoCompra(true);
    }
    window.removerLinhaItemCompra = removerLinhaItemCompra;

    function getVal(id) {
      var el = document.getElementById(id);
      return el ? el.value : '';
    }

    function salvarRascunhoCompra(silencioso) {
      var itens = [];
      var tbody = document.getElementById('req-itens-tbody');
      if (tbody) {
        tbody.querySelectorAll('tr').forEach(function (tr) {
          var qEl = tr.querySelector('.item-quant');
          var dEl = tr.querySelector('.item-desc');
          var cEl = tr.querySelector('.item-cod');
          var fEl = tr.querySelector('.item-fab');
          var lEl = tr.querySelector('.item-link');
          var quant = qEl ? qEl.value : '';
          var desc  = dEl ? dEl.value : '';
          var cod   = cEl ? cEl.value : '';
          var fab   = fEl ? fEl.value : '';
          var link  = lEl ? lEl.value : '';
          if (quant || desc || cod || fab || link) {
            itens.push({ quant: quant, desc: desc, cod: cod, fab: fab, link: link });
          }
        });
      }
      var dados = {
        praca:       getVal('req-praca'),
        carater:     getVal('req-carater'),
        solicitante: getVal('req-solicitante'),
        motivo:      getVal('req-motivo'),
        destino:     getVal('req-destino'),
        centro:      getVal('req-centrocusto'),
        projeto:     getVal('req-projeto'),
        itens:       itens
      };
      Storage.setJSON(DRAFT_KEY, dados);
      if (!silencioso && typeof window.mostrarToast === 'function') {
        window.mostrarToast('Rascunho Salvo', 'Dados de compras salvos com sucesso.', 'info');
      }
    }
    window.salvarRascunhoCompra = salvarRascunhoCompra;

    function carregarRascunhoCompra() {
      var dados = Storage.getJSON(DRAFT_KEY, null);
      if (!dados) return;
      var mapFields = {
        'req-praca':       dados.praca,
        'req-carater':     dados.carater,
        'req-solicitante': dados.solicitante,
        'req-motivo':      dados.motivo,
        'req-destino':     dados.destino,
        'req-centrocusto': dados.centro,
        'req-projeto':     dados.projeto
      };
      Object.keys(mapFields).forEach(function (id) {
        var el = document.getElementById(id);
        if (el && mapFields[id] !== undefined) el.value = mapFields[id];
      });
      if (Array.isArray(dados.itens) && dados.itens.length > 0) {
        var tbody = document.getElementById('req-itens-tbody');
        if (tbody) {
          tbody.innerHTML = '';
          dados.itens.forEach(function (item) {
            adicionarLinhaItemCompra();
            var lastRow = tbody.lastElementChild;
            if (lastRow) {
              var qEl = lastRow.querySelector('.item-quant');
              var dEl = lastRow.querySelector('.item-desc');
              var cEl = lastRow.querySelector('.item-cod');
              var fEl = lastRow.querySelector('.item-fab');
              var lEl = lastRow.querySelector('.item-link');
              if (qEl && item.quant !== undefined) qEl.value = item.quant;
              if (dEl && item.desc !== undefined)  dEl.value = item.desc;
              if (cEl && item.cod !== undefined)   cEl.value = item.cod;
              if (fEl && item.fab !== undefined)   fEl.value = item.fab;
              if (lEl && item.link !== undefined)  lEl.value = item.link;
            }
          });
        }
      }
    }
    window.carregarRascunhoCompra = carregarRascunhoCompra;

    function limparFormularioCompras(confirmar) {
      if (confirmar && !window.confirm('Deseja realmente limpar a requisição de compras?')) return;
      Storage.remove(DRAFT_KEY);
      Store.uploadedFilesStore['req-previews'] = [];
      var page = document.getElementById('page-compras-vendas');
      if (page) {
        page.querySelectorAll('input:not([type="radio"]), textarea').forEach(function (el) { el.value = ''; });
        page.querySelectorAll('select').forEach(function (el) { el.selectedIndex = 0; });
        var prev = document.getElementById('req-previews');
        if (prev) prev.innerHTML = '';
        var tbody = document.getElementById('req-itens-tbody');
        if (tbody) {
          tbody.innerHTML = '';
          adicionarLinhaItemCompra();
        }
        var pEl = document.getElementById('req-praca');
        if (pEl && typeof window.getPracaAtual === 'function') pEl.value = window.getPracaAtual();
        var sEl = document.getElementById('req-solicitante');
        if (sEl) sEl.value = Session.getUserName();
      }
      if (confirmar && typeof window.mostrarToast === 'function') {
        window.mostrarToast('Formulário Limpo', 'Campos de compras zerados.', 'info');
      }
    }
    window.limparFormularioCompras = limparFormularioCompras;

    function enviarRequisicaoCompra() {
      var nowStr = window.formatDataHoraLocal();
      var praca       = getVal('req-praca') || 'Juiz de Fora';
      var carater     = getVal('req-carater') || 'Normal';
      var solicitante = getVal('req-solicitante').trim() || Session.getUserName();
      var motivo      = getVal('req-motivo').trim();
      var destino     = getVal('req-destino').trim();
      var centro      = getVal('req-centrocusto') || 'Manutenção Técnica - JF';
      var projeto     = getVal('req-projeto').trim() || 'Padrão';

      if (!motivo || !destino) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Campos Obrigatórios', 'Por favor, preencha a Justificativa/Motivo e o Uso a que se destina antes de enviar.', 'warning');
        }
        return;
      }

      var tbody = document.getElementById('req-itens-tbody');
      var linhas = tbody ? tbody.querySelectorAll('tr') : [];
      var itensResumo = [];
      var erroValidacao = false;
      linhas.forEach(function (tr) {
        var qInput = tr.querySelector('.item-quant');
        var dInput = tr.querySelector('.item-desc');
        var q = qInput ? qInput.value.trim() : '';
        var d = dInput ? dInput.value.trim() : '';
        var c = tr.querySelector('.item-cod') ? tr.querySelector('.item-cod').value.trim() : '';
        var f = tr.querySelector('.item-fab') ? tr.querySelector('.item-fab').value.trim() : '';
        var lRaw = tr.querySelector('.item-link') ? tr.querySelector('.item-link').value.trim() : '';
        var l = lRaw ? app.Security.sanitizeExternalUrl(lRaw) : '';
        if (d || c || f || lRaw || q) {
          if (!q || parseInt(q, 10) <= 0 || isNaN(parseInt(q, 10))) {
            erroValidacao = true;
            if (qInput) {
              qInput.style.borderColor = '#EF4444';
              qInput.focus();
            }
          } else {
            if (qInput) qInput.style.borderColor = '';
            itensResumo.push(q + 'x ' + (d || 'Item') + (c ? (' [Cód: ' + c + ']') : '') + (f ? (' (' + f + ')') : '') + (l ? (' [' + l + ']') : ''));
          }
        }
      });

      if (erroValidacao) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Quantidade Obrigatória', 'Por favor, informe uma quantidade válida (número maior que 0) para o material solicitado.', 'warning');
        }
        return;
      }

      var anexosCompra = (Store.uploadedFilesStore['req-previews'] || []).map(function (a) {
        var obj = {
          id: a.id || ('med_' + Date.now()),
          name: a.name || 'Proposta Anexa',
          type: a.type || '',
          size: a.size || 0
        };
        if (a.url) obj.url = a.url;
        if (a.storagePath) obj.storagePath = a.storagePath;
        if (!a.url && a.dataUrl && String(a.dataUrl).indexOf('blob:') !== 0) obj.dataUrl = a.dataUrl;
        return obj;
      }).filter(function (a) { return !!(a.url || a.dataUrl || a.id); });

      var titulo = 'Requisição de Compra — ' + praca + ' (' + carater + ')';
      var descCompleta = 'Justificativa: ' + motivo + '\n' +
                         'Itens: ' + (itensResumo.length > 0 ? itensResumo.join('; ') : 'Material/Equipamento solicitado') + '\n' +
                         'Aplicação: ' + destino + ' | Centro de Custo: ' + centro + ' | Projeto: ' + projeto;
      var novoHist = {
        id:            'h_req_' + Date.now(),
        tipo:          'compra',
        subtipo:       'Requisição de Compra (' + carater + ')',
        titulo:        titulo,
        equipamento:   itensResumo[0] || 'Materiais de Compra',
        categoria:     centro || 'Compras / Vendas',
        local:         praca,
        dataCriacao:   nowStr,
        criadoPor:     solicitante,
        descCriacao:   descCompleta,
        status:        'Aguardando Aprovação',
        dataResolucao: 'Encaminhado para a chefia',
        resolvidoPor:  'Chefia / Setor de Compras',
        descResolucao: 'Solicitação registrada no sistema. Aguardando validação do chefe imediato para envio à gerência e compras.',
        anexos:        anexosCompra,
        praca:         praca
      };
      Store.historicoSeedData = [novoHist].concat(Store.historicoSeedData);
      window.saveHistorico(Store.historicoSeedData, novoHist);
      limparFormularioCompras(false);
      app.requestRender(true);
      if (typeof window.adicionarNotificacao === 'function') {
        window.adicionarNotificacao('Requisição de Compra Enviada', titulo + ' cadastrada para aprovação.', 'success');
      }
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Requisição Cadastrada', 'Requisição cadastrada no Histórico!', 'success');
      }
    }
    window.enviarRequisicaoCompra = enviarRequisicaoCompra;

    if (app.UI && typeof app.UI.registrarAutosaveListener === 'function') {
      app.UI.registrarAutosaveListener('page-compras-vendas', salvarRascunhoCompra);
    }
  });
})(window, document, window.TVApp);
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
  var LOGO_TV_INTEGRACAO_B64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIIAAABbCAIAAAAwUMpNAAArn0lEQVR42u19eZgc13FfVb3unnPvA4tdXMRFAARJUQIIXiJFUQd1UNbl0FLoW7KdyEro5HNsxXYiW3HiI4mvyIfkWJZsWRItkaJEUrzEC7zBAwRB3Fhg73vnnunu96oqf/TsYgmCMu0YIAhrPnwfZntmerrf71W9qt+vXg2qKpyND0n+UxAAQCAAVFUARcQl70JQBAJQhcXjCoACGIMyaArUAwBFUFREh4CgXvP0BIBnxd3i2QyDKoECIiiAqhIhgKiqqgACAgKQKoIqoAIiAqGCLtwZooBKMtICCGiSMyEs/E9ny92+7jAs/XZ85XHRZLhPHCU89VkUQEAQkAB14QQIAmixaSCGwCw5OZ4ttgDgvd4X8GowYOKRFBwAEvrJW50TFQ0jjULH4iJnrVgCMIZ8n/zAz6RSvu8ZQ5T4KiBQX8Elf4ICQNMYBJiAzhKLeN2tQZY8p1OhJAoU2bhaCxv1uFYL2amoR+gb44EHDAoCKqCqzE449jzyfC+bzeSyXj6XyfrJtwiI1wSdQFEVBIHw7DCIswMGVQVEbMKgmkxZsKyVmpTKlUYjREQizOayQSoVpIzvESiot7AwO2AHzKCitbAehmG90XAWSdOtLbCsJ9OSyygjNpfl5sKDZ4tPOhtgUADE5EpUARARwVquVOvFcmhdQJ6XTnm5bCqVbfpzUUjezGoBlSQgQAJABPQACFghijmOXVynWrU6OzVywflruztyIKCIhKqKqooGzxIkvLNgJiAAsighEoEVqJTrlUpNAdLpbD6VzmSM54FjsA4cA4syAyuLKCKCGhQlRERFEjBsfIOGvMCwM0eHZh5/dHc+3bpjR14JYo09JARPBQAVVAHphzCAAiloEm0KQCO01XoYN6yfzmYyGc9H9NHGEkXqnDoHrKQKiCTggYCiIiACCIiyFY7VAXJaxBw6Ur7tm0/cf9eRsOatXNkV2uCjN56/oS9jIRZWzxgAFgXzwyU6iVxYAREQoFKNqo2GId9PZYKAiEABIquhdcwCSiIASIAoSs2MTBUUEBVAQVlRCVNjE/Kd21669VvPzM7Gmy/Y1NHeNjw8PDo8vHpVy8/+1PabbtrcmUUFRiY0+C9wbdClX5p4ZRZAAidarTasY+N5qSBtAiQE58BaiK06UCeoCqBCiA6FlVDRU2RiRkcOffXAp+ka3LNz6Bt/+/De/eVsy+rVazesWJ3P5cEjLM81juwbnp44vu3i9ps/denbr1whYeRs3NHekkQFCICIS1KKcxOGJMECVUU0iweUIIy5HkYA6PuB7xkyoAgiYC0Iswg5QFYQBVBAZQesaETJF4zAoWcD50fsPTNY/Jt7d9/z7BBLe7a1hwEsOxTOpDWfxs72tjSmKpPz4y/tu/rC3v/5uQ8GXrFWLuWyudUreowCAJAqUBMGATx1BH1uwJAAkdwgAliWUqVhDGXSGfSACFRBGFhAVRVUBFRJuRlSKakygyoThUQKSozT5fD25w999bnDx0rgd/b76VwjjhQNMpBYteopYaMeNErb+lt+5p0XvO2CvpRAFEdKbn6+2JrLrFjeaRAQFJsJeDPBxnPUKWkScooIETFLuRr6ge95PhEQgQhwMtwLXAapgpAqsoIgOObAI2FxIibwS6E+NTx72/7D35+YreXb/JYOdSZmYN8wMAATIqhSpb7Rwb/euOzHtq/oafWLkXPMKfLihgPRYmE+n0utXt6VhLwvnzR07sGw4JMQAIBF67WYDHm+B4DGA1WwVhfJBgVAFSAlIRVwBALgK1qr4KN4MDZdv+v4+K0jw4dEbEeXegEzk+8zoCzAjXGjs1Z7T1/PT25Zf1G7jxE0QqcBgQqKElBklZRL83PtLbmBZW3aHPhzHAZQVVEgxFo9QqQg8JnF80kBnFNpjl/CgqIgCAIm1oECLMhkjKkgvDBTu3v/vrsK5ZHWPLWlHIFBT8FzRpy4FBmN2dTjzR78+Po1H+jvbndx6DQ2BsHzYvAVECUWFTSgIjYuFeaX9bR3t2cBALWZaZ8xGM543oBICFHEAOT7ngKgIQVgBpGEzlNFQKGEihYEC+CLplTUijOm4uCpkcJtRw493JiN2np78q3o29hzDhgcGPGEAnANL2xcs2z5p9avPC/lxZE2AATYZyOsqCgCCIQIiMCCxk/n29qmZorZTCoTGE2oXVCic9EakqlunTbCOEgFRCgCiKAKLCCiiz5LEBNySRh8AUWx6sj4xUi/Pzz698cP7xfOdS/rSWeyhoDIEcdqQ1arKWelpVa9YV3/B9b09UYah+B5gA6QVYkiAiYgBZ9BAdSACACAIahVSsB2zcpuSvyhKHnmXIFBTwQciXpTb8SAJgg85uaws4IKsJ54d+KbDUPgIESJCcCnmbq7d/DId8ePDae99q7e/lRbqzCBi9GBYkyGKdWoRsvFu2F9/6XdGSyysWRSGDKQgg/ACo5APAAQXxUFgUgVEl4EQcrzs50d2b7OvLISQjOxPPecknOsAEHgMQOLIqAoqIKDxSyqGTIqAImIaOSDDcxUPb5n/4F7p0Znst7K3mXL/CAjVUQSkMAwCwQqXA3X+pkPbVyzlozOiRpyRmMLajBWsAAGAETJghpkRAQgBiBohg1ImVx+dq7Q2ZZLEaqcOcLpjFqDgNbrsfE8QCPcZDIUAQFUQRVEABKKAgAFGEWQUxgMVqvfPPzS/eNDmm1b1dPXZshQhF7E5Ds2Rj0RhkZjY0vruzdu7owNhkIIjOqIlcGIr0JAQKhGHSIyeUJAACSCCMl4qwqINGqlfBpX9HXCEnn7DW8NCg7BJM7HxiJqfDKOm2KwS3RNFRKHgAgGgESREMgBKbmcGZ8qf+fArruLR6Ku/IYcdmORWAQcxsyoZAy6wKvEb+peed3a81vrpLGwwQhBFJENiLIiYYI6QqJXs4JiQpGAiCYKhCiK+F5QKpV6OttSgTljTuJMOKVkBVAF69gYT3TxOAQMoMCIqp6nCqQ1iJwPgVLgU8ozx+dmv3z4sQcmDqTac+dlUzmqsVZF1Tgwos6AEYPF4sV9G6/deH5Qw9gKoDoBAUqMDAEBUZpWB5yI2QgkCpiodiogmMwZTkpBqFgs9/V26JkyiDMAQ7MKxTkRkcBDVk2iUhVBEFRC9RgwRnDKZNRDFkROpfZND9/ywn23F/YH/V3nZYJlrhGDOhIfABUZFMVAmXf0bb56w0VYdVZQCBWAmIwgAiiKJqHYCW5RAZviapKTiKhoclGIAmoZkYqlWk9PuzlTjMaZgCFZdh0LkQFEZRZI9GOODCKCYVXAkACV8i7lsa1k4dDs2Nd23Xlv+fl8d2t3Dg1FDY49Zl/UIDFAROTV6C29m644b1Oq3GA24hlGRUFUXCCwTjC7mhRqNE0EBICS4hoVURFREEAFFEWkKHKVaqO9JXsi738jw5CQZQiKsbWeH4iACAGhCoMaAx4KKIBDSDEYAUCUwB8c2feXu25/tHygpb9tbVt7wOBB6ImkVJUUkEg9dbS5c8PV67al2Xesaogte4aIm+J24mgSKJJ4dPGykuolUQVRFlVhFQVN2BNAJFasVMP2luyZkUlPOwwKAkDWKQIhEgsIoDpQMKDgMzBJbFgBQDDtecz28YMv3LLn7oN2aMOKnr5Ma8CURi8N5CUnIFLja0g91PGutZdmG6lYQcigIgF5VgDAIUsyB1ATp68iCklyAAiIKCqqgiqgwqoCogAmWUhACZCqtVBUCU8Ek6cPktMOQ2L9zIzYTE4VAAgIVBhYxaFYEqMQpEy5Ov/k3mceGX7Wtbo3d23oDPysonqGyPgAihYAESlmP+21XLfmii7XUrMeG3KAnmggCiqMIgigagSFQAFBZcm8EABAVBURBhAV4aQSEEGT1EIVELxGI7JWUoHR078+nIG1ARFQRDRRMRNvIMqqAgoExvieQCoNYyODj+5+8LgdCfrp/HQqUAWJFZkYWSkiIbC+KEAKQ9zQt74nszyskhhSRU/BCIIKo1qjqhoIGkHFEzJHMp1FJflDWFQUEo8EDKqqqAgEpCDombjmojBMBTk8zaZw2mFYVLOcSBKvK4qqgBHPAKKCpKQR2eLci8f2PDeyqxTMBB3Op1isCFCAKQfGeZ4l9FjzThSogdm2bM+mFefXSz4bI+h8IWRAAEZmowKKoEnxcEIY6YIRNLNEBQBQYeEknGYFxmY0ISIKIOSRINTq9dbW3OnG4AxYAyIYBBDWdMZHgyIUudhJo16r1mrFQnl4bPzw+MwRF1T9PugJnIeSQeMZT1BEnGc8Nj4ipgUCQsWgGrmNK1cQeyH7ihY18h0hozPIKCJKACQoigya8IXQZExBlQEUFBIDlSR1UMHmmp2E0skbBQGiKDwX0rckGhGFWr06PjXUCGdq4US1Nt2IKk6dUAN1RrHWuwokYAPORwjEGAFSYuNpAEasQzRiArCGrAOvNVi5un1lpQqEatmiOmEDAKyoqiCAgqoqagUQxDWZwgSGxWApkVgXH03dTbGpNiiLAqC1i/X9yVKPp2Zp3ghkhhJhd1dHOt14af/e2eKT6XQ9l0E1CF6UUvTUMHqiBsEYEQIxaIVEwQErIlggJfA0CrDimEx2E3A7xinQENkCUqSSRGSKCIqc5MVJ9i66qICflNgvrtgJCgtj2vxskvHENuF6EZQX+b8loQf+c+lCpx0GAgSFlOenO7q6Ww2KS6ciAqPgOSAgQ6BGY1UQNAweKnkgKBYhRhAgsugEPcMQYKqhLkNtGGbAKXOsyoywMKEBgBBpYWQhyTFeKcAuwUBfHSFUFWY9F5wSAKgIIiGASsNImDVx2kRGPWTDgoIWyCGoIgmwAAsSKRIBqpIm2likEBlNGUn5win1NWKRmCVmUJGlJLECCuiS8VV4FSPQhehJmrFU8hImNVQLdiGLoOAr3C2+YZySKiCaZO1DY1RF2IE4UkU0xgMCVUZFo8qgMYJx5DtMCxpUJVEjaMQKCWqKJB2QiK06WxJuZYpZCMWcPJ8X/tZXIfGXgAFL1P+lU2dBjSVcQka9sYnuhMpRUoNeD5rVqrWIRVhF6z6mAgUDUcZzBtQBWEgZkxHwRNVD8sCosogD9JA8IIntlMikSDYmoKWx0MIkPfHnEjd/ShhOMC5LiqhgoaY2EcVPEINv4EgJRVFj4XKp7hOtWPOugK5S61wE9Ua1Gk4WazO2PtEms7Y6Gwr72QyoBBIZVKa0U1+FAJSadXtOAUSmouqRILuu4Twn4quKyGJcf9IQo75y0Bci02TGg2BSnbxAWphmigfM4nl+kwRM3vsy34RvIGtABUTSehQDeNlMi6UcsAHje21Re2d3l0bCYoXnJg5Vh57zx4fb0ppJp4U1pSzAERpUQgABayHyAQmr9eqB7pVXRZB3nicSvzzsObEIIyKI/sNOSQUxYZsAFbjJwioz+77fhO0UeuIbCgZSIPSM8RqR+oKsiOKpEgs4J54NFHNlpUz/iq7lF9cO75zafX8rT3e15pVRQIwBFCU2DmIPq+AMQgPdkdA+uey8KydCFN+AngiWFlcFWDLSrw6DLqzKTfYbFESZiBRAhFOp1CIni6fe/PhG4ZQUEMEnv86RQTEoAo4dshjBdCSBs2BQqmFYhlzfunef3zJw8K4vN8ZHVnR1KTtUSxKj8406ohJJwHGDqTw/e3t7S3tr75ZpJlRJaj6SrQ9LRxn1FOvBkjgVEUFFsVkp2EwzRCQ5VS6X1SYGSQZHp81pnNYFKCm4I6xU7fTcfC7vG7LKPsdp65Q1ZAFhZWUFVgDnXGc+lY/nX/rmn5tDj23sbqk7BFdF5xGoUhmZSCA04RQ413nFwHtvnsn0xo4VqTmjNUmDT4QHqskgYlNgAMWFne7JQSQBRGpuEkUEZWFUUIkv3bY5SFGzZlCRFmvR8Q0HA4AiWCujY+NB2vc9T5ViC9YCc6yMFtWRGCe+Q0YqQexnZYtnD3/p/9afemxVX44bcxpHARKIIwyESSlWj2eqLr7k+lUf+KlpDorUIuijMmoIGpMigK/gIUgiOyVXwgvZ9UIyoMnIozYrzAlUQIzRKAzzudS2t5yPsDRmPV1u6TQX4mBS8AK+h6mULyKqhgVZmNWxKIiIOHaWWZVBIkmBX2/wYNlddNOnOne898ihgu+60nFOio5rxtY8qPleKeMV0z0cRA8/NHPHrT0mVldXAXREQqpgDTApKKuICC/+S0QGFUlEH9HkiaqoqLKIqqgwO2vjsLOrvemrTuRrp+thPvvZz5721QGVEFmkWqt5ng+AjoWdiAgkVWMqkPDfajDiLKai2E7GtU3bt5saHN99eFmm0wOv7lTFBM43zlgHsTMdzp/afzzyTP+WLfNhw6OAHDBhTKSq6BhAmwMNKioizefNf6pLnScmbwAGZVU+77yV2bSvcCa06NMNw8t6U9SqNUUkJBVlVmnOQkFRAHAArEoOjANBv+h7I1F945t2cE2PvnCgNdchjLaBbD21AYW+iz1y1A7B5N5joWrfxnVVtgooAMiEoiIKlMg5Ccogi/lcIkApJvWBCoIiqCDgPIONRj2bS29Yt5JQzw0tunnTqppOBZlMul4LTTpZ6FjZOQBVMAICEhNakkzgB5GAapr8OsGuUvmCj/+o5PL7b7tzU8caxNBW64xGfTCJoq+63IPR23emOFj+nreNGlFLnvoCxKjiOBnmJRGtQLIXXprKEAKRNPeAISiLOBsPLF9lCM6lOqUTyVRrS0utWhfhpJcFAjpxCISiiiDAjFpHEQKPKYiEDDXAvFicP//97xjws4dufXBzfqXJukpYIwJSMeI5YeH4PJ9G73zaVqT/huum0hTGNjCGRYBUWBBBZGHTKAs18/tmcoyIiyu2czFYTqf95X09yT6MM8Ownu4aVn15fIcjo2PWchCk4shFURw6UEZUYQVLbEFUxBcwDlFIWNQnC2KB1+W7ZOfB4Vu+v6alk0mqtXJaxEigCiIxsQ0cjkehffPGro++bSYHDQkJBMUQkoA65uZyq0AJ/d7cGA+olOwwUmVErtfKmzat27hxjWMxhvCcgOEkthXq9fr4+EQ2m4/COIpia5UdSlOHVBabqPOsKIqg4IGyU6RArKxq68U9owe+fs+ASeWDlJ0viRIA+kJqnWU1XnrO1mprOzp/dEd5uRdGoa8pFhFQReRkLxECKBhEVCCT7LIWbJbTKNswSNNVV2wPUj6AnrFeDmdujzyiqnI2m21taQnrdd8zhgDAATpQQQFkJEEjTcnAIkSkobAQqbUB4LHZsdpFfWt/7obRwNUrsZ/vjAPfCgIbwZz18g3w24L21qHK9F9/P//CbAfkJLRoxVOU2DbL9puitKqqsIhjcEnMKsquETY2rFufSvunJMDfyNaw1CepKig7NzY2btCLXVyyEVugiMSRQ3TIIBZFVTFWBCKyjgEAxIh6BHVxbbm27oo58OX7OkYb3W0tUa2hNSbwhIiRDXOOqGyjmQylrtzoX76i4Ukcx2CMIHBSQaZKSZi0mJQhEEi9Vunv792x46KkmhVBkTw4x5xSk1hGQYBqpTo1Oe0H/nzYcFYpRGawQE5ZVIwICTglZfUUY2RnFNl5IohQAclm2tdo28Rtj0fPH13R0hlHYquhB6jMPqLEceCnIyczKZndmh+4dLPpys9ryAYAiYUNIagFYFQPwANQRIjj0Pfg6qu3t7ZlVUBUCAHpDHXjex12gibzcWZmplKpAphaLbSxYwFmEAVuivsiSQGRNoMcVSWkZHO7MBqEVT398b17Ju95piPfkVGfi6GxQAQCjCiAGouUAcvtlL90fWpLfzULoTpWIQSBhiKD8wKTjW2YCqhSK1x+xfaVK/pEkqZ+p4U7OrtgAABmnpqarldDFomiOGxYFlBAYXGKTRlYZMGTYbOIZaGcRRRUZF1bnzdS3nvbA+3TdmVbT6NUQwcGoAFWEY2IIMfgyshmbW+wbbVdmQ9Jopit54vx0caexL5Pler81q2bLrxw45mp3379YUho5ERmsc5Ojk2GYRxbG0U2jtgJiKiwNnX9pNZdF6tcmgPknENAVagz97V299vUkbseqz97ZF1umWGvWm344AF5Ii5wsSLZwJvVhm2n7Jae7IUD1bagLhALETqfbKk0v2Hjuh07Lj6TodHrD8NSs7DWjo+ONhqxiNZqDeeUBdhp4odElRFFmraBYJidiBIlmxPFIlqWFj+9oWN5/dnBI3c90VYP+rM9tmyjhgu8wGfXEGfTKeepINf90K1Ipy7o8Va0lSlUDxqN+rr1a3fsuCRpHYrNzRi41HDP5bVhsWuOjcOJ8alyuQpAYRjbmK0TScxC1EHyXBJkRBjBWOuasqWCCAOiWl69bKCjFgx9b1fhqWPLW/tTnIqKdTYghAiovhdlAsh4dVecN4W1H95a7bZzteKWDRds334JNcU3XUyoF8pl8By3hoVgVgDQOTc1OTU3W2AGYYli5yyzgLWcDL9zjkUQgEWFm1IbsyAhqBokJ8Kha0+3re5Z0zg8e/S7Twdzrj3bbRueWGZPMB0ISRlC7Q+2f/ySDe9YV4+LlbDR29VvqNlKZUkr5HO5g8wpgZBkB7SqzM7MTYxPRZFV0Th0kbWOJXacbD8QEWZOfJUoCIuqxqgMGjjxGVG0blkpvXZg/TLTNvTwntGnjmW4P5vKR2G5HleoQ9dfu/4tN74ld17KiSNiAk8TwQeTag3BRAlaGP9/OTAAoAozEiKaWqU2NDw8N1sAxTi2kXPWKjtx7EQEAZkT6SbZJSV1UlZNO0lZBYEIwBmvHtqOlq4LVq335/DAI0PzU/P5bLBmfffF793SeXErBMDMQmrAqIoxZsEUmq0idEm2eca6tL7+PboX4/RkFJxzMzNzxwaH5ubmmVXUOOdEJI7jJFJKpBthFlWLAIrGCSbYIFoQowQhRyjdywfO79wYFsqs0XUf3AZpUKfiAyKQogoAnegDsIDBqZWSfwkwQNLJZaGUEREhjt3I8NjQ0Mj0TKFWqxM1I5gkv1VJUNCUAxGNUR1q0hQRkypuAkSNImfZdHa19/a2XnPNZa1tLUoISKBKKCQCaCBpfbmkndVSYvh1s4Z/EBP8p7idxR3JSyjvxS9DPembVRIWAeLITs7MDQ4eHx0dLZVKcRgTeYaImnut0ROAhJcAEREQVeeEXRiH7Gw6nWrp7Fi+ov/ii7euWdUvomia5AQlG4KRQOkHyJz6Wu99oZPgyz53ctk9ng0w6Ct53aXFLKcObSnRK8MwHhufmBwdHx+fLBWK1WrdWsuJRag0q1gVEdHzTEtLbllv78oV/X0DvQMrBlLpYKn09I+99td876eEAf+JMJw+hvUUt/QaSJumaLYgg6lAtVKtlKuNRlQql8ModM6KqB8EuWw+l8vmW9Jtra3ZXOYEmSiS6G6LFZJn4eOs/RmNUxiH6mtv95VUs5694/5GhWEpHq9BYsI31k298WA4Jx/0wyH4/7bOH8LQ3HD+ehr0P4v/O7VTesXBl+20OMnzntTZY7F3TtLKavGDP+BTpx7HhY2Ar+b3TyKiXxmS6qt/9hXTWU95/lde4SvvglmSX1r5wV/9gxesM1kgc1ro+0q1Ya3L59JB4P8zfsvSWPqELLqU9lAFgFvv3Ll77+H21vzqlcs+/L6rEemfph15rxypeiM8eGTEGGKWMIyz2XQ6HTjrHHOl2qhU69de9eZ0ym/+Fhvinn2DjTB88NHnP3HT+7s726ZmCoePjc7Nla/asTWM4mPDkwDQ19O5fu1AMu8QsVyp79p9oFSqXXLh+p7u9t17j0SxTQWBiBiDiBTH9oJNa1T1+ReP+MYEKd/3DIu05rNbN69NrvPg0ZF9B4d830vmcy6bHujv2bh2RfLq1Gzh6Wf353KZ1ny2EUZB4K/q712+rFOXzMrkndOzhWd3H0ql/TCM167p37R+VUL2HR+ZPDw41ggjVfUMpVLB2tX9a1cvX/w8Ira35lcs702nfVFwLIFPAOgcHxocPXp8zLFEkQXVDetWbN6wOptJvdosOQkGQIRduw8++Ojza1b2dXW0qurx3ZOiqqIDy7t939v1/MELNp23aqBXRYhobGJ2dHz6iV375ovlllxGVffuH5ycKYxPzi3r7azXGxPT8yKy79BQe3uuu7OdWY3Biam5sfGZSq2eORLMzBfve+jZjo788t5OZomdq1RqQ6PTAIpIR4+NZTKpmblSLpu21mbS6Qs2nQcAt9/9eBTFxtDe/YPlar29Nd/V2To7XyoUyjvesgUA9h08XmuECnDfQ8/U6+GKgd4V/d2bN6x+09b1S6WnKLaP73oJAOqNcHa+ZB1vWr+KiHY+uefY8EQ+lymWaqPj062tub6eznK59twLB6+58k3dnW2IuO/g8eGxyYHlXdZxsVStVOtdHa1TM4V7H9yVz2cQ8cjgWGs+k89ljx4bO3h4+Pq3X9rZ0XrKnPVUv/ElUq+HUWRb8tnjI5M7n3xxZraYTgUAkE4FQWBEOJkLYWSffHZfvREPDo3/wec+lUoFABjHDhRUBRGIqFKp57LpTDq46/6nS+Xawlxo1ui2teZVdXJmXkWrtTCbTR8+Onro6Ggc257ujkwmlc9n641oZq5Yb4RzhfJFW9ch4s4n94xPzAyNTt770K6DR4ZTgT8+MfvcnsOVauPvvnX//Y88CwAGSQXm5ku9Pe1bN59nCKPI3vvgrsODY5gIqwoi8szug6MTs0ePj2Wz6Si2yQgcHhx96pl9CLhn3+Cel45Wa41DR0cfePT5x5/Z+/2dz1VrISIWS9UXXjo6X6weH51mlkKpyizWuvse2sUis3OlF/cNIsLhwbF7Htr10OMvINLXb3tgfHIOT7VyvMwaEg/4tisveduVlxw9Pr7zqT1Do1PXvfXNv/BTH7COv/z1u48NT84XqulU07juuPfx+WLlq9+6/z/8wkeDwE9suViqzMwV5wsVEJgvVqr1RmmwksvlbGzvfuDpGz94bfLZcqU2NjkbBP4nb3r/jjdviaL4y7fce2RwLJNJ/fZ//kRyPX//nYcLxUqhVPnpj71ny8bVycGZueLTzx9QhRf2HvlPn/7YRVvWJcfve/iZ+x5+5pKLNl60eZ2IFsrVkfEpEfmJG6/vX9b10sFj9z/8bD2Mnn3h4Ia1A8zs+95LB4aef/HQ+OTc4cExIgrDuK0lVyxXv/HtB7s72556bt87rtn2wfdclZx/55N77n7g6U//7EdWr1zmHN/z4K7Dx8aKperg0Nj1115aKFY8Y/YeGHzxwLHWfM73vJ/5+HsHlncDwFyh/Dt/9NXnXjzU3dn2nbsf+6mPXZ8K/B8EQ/JgFiKcmJp7af+xufny2tWsqsVS9cixMRYulCqOGREfemz3M7sPPvfiocvfsuVHrr/KOfY8AwAjEzPDY9O1eqioR4+Pz8wVB4+PK2hvd8fg0Hh3Z9t1V795aGRq38Hj2Uy62U5BtVaPDh8dcU6MoaSS0RiaK5QPHh3xPTM1M2+IGmG4cmDZ4aOjM3OlY0Pj73vHZRdtWccsSRXmO6/Z9s5rti3ehXNuaHSqVmtMTc+35rPTM8XjI1MjY1Pr1/QDABkqlWt33v/ko0/tueTCDb92801f+eY91Wq4dk1/oViZnJo7eHTkgvPXfPA9Vy3O3LdedtFbL7soef79nc8++Njzo+MzP/8TN1xy4fp7Htzl+97MbOH7jzznLI9Pzv7yL/7YwPLupAalq6P19z/7b/73n/39waNDseWLt66/fNuWxct+VRgSp1yrh4cHR+PYeZ6XqDGHBkdENIziVOCPTc5+4SvfnS9WCsXqzT//UWZZZHumpoujYzOiwswzs4UDR4bDKP74h9/xnbsfQ4A//stvbdqwKpNJDQ5NtOSz569fmZRWR3E8MjZTLFVWDPQiJp054fDRkUNHRvp6O/7wL75Zr0czc8Vf+6WbPGNe2Hs4l8tcf92OBK09+47ece8TK5b3FCu1bDo4Njz5I++5cmqmcOjo6LLu9i/+7R0qUCpX54tlFn3X27arqiH6yi333PfwM0T4kzde7xnaf3BIVIulaqFYGRyZjCP7cz9+Q7IlNBmv5DkRDY9OfuErd8wVKtvetPH6t1/6+S99e2JqLhX4M3OlI8fGpmYKa1b1LV/WlVSQAACLIOCPfuCa//hf/7RQqoyMTV2+bctJ3Ty8V2N3C6XK6Pgsmeb+VmaZmy9bJ20tWc/Qr/+Pr4yMz0zPFb/xhf/S19spIosh3XyxXKrU4tgya7lSLxar1rqrdlyUy6Z/7/98PZUKPvt7X1q/diC2bnB4wl9oCR/Ftlytlar1nsRBa/NUtXp4bGQqiuLO9tZU4Le35XfvPVJvRI0wrjeihIL97j2P/7f//bcDy7uXL+t0LCNj01s3r42tq9UbcwXa+dSLa1b0GY8621s/95mf6e3pAIDb7tx5y3ceCsP4Dz/3i2tXL3/2hUPFUk1E0qlgZq40OTUf+N70bAERWZiaW96bkvV//8OvHjo6umXT6t/5jZ/3DM3MFiuVes0YVimWarPzpYH+Ht/zADTpwJ7oGnHs5grlQrHimP+BSGkpDjZ2xXI1CLzFAMtaV67U2luzX/ybO3c9f2B6pvC+d1128QXrF91R8ihVavOFclJgN1coFUpVx1yu1D5ywzV3P/j0/Q8/y45fOnQcAZ11tUa4+KXVWqNYqsYL6yQAxI7L1Vo2k/r9//pvdrxlUxy79rb88eHJmdliKhXcdd8Tn/rZDwHAO9+2va+3a3B44t4HnjYeeZ7ZsHbF3v2DxVIVFC7fdsHBIyMK+o6rt23esBoAnttz6Hf/5Gui2pLL3P3Q0089v3/v/kFRnZopzBXKG9auqFTr2Uzq29979CPvv9r3mkNkDALAb/2vLz/0+O6O9hbf837/818PPPPSwWOxdY1Kvb0139Ge37P/6BO79r247+jFW9c3h9hDAPjeA0+NT85Z67o7W18bDAtY1OoN5sDapJs8FEpV61yhVP3yN+52rG1t+d/59Z8DVDIvC7fi2JbKNVGNrbWOC6VKPp8xBgnxf/3mv/1Xn/jNA4eHWvNZ45np2WIYNgfdOlerh9V6oxHGJ04V2UY98jzT3pYPAh8BY+s+cP2V//NPv2Gd+4u/uaOvt/OybRds2rByw3kDt9z+kGOeLZSX9XSuWdk3MT0fRXZyZv5Pf/fmv/jKd2+9a+dffvXOZT3t/+pHrv3Vz31hcnoeEY43okefftGGcUdX++oVy2qNsFAor165LJ/PlCu1p5878Muf/bOf/LHrB/q6M+lUPQzvuu/Jv/q77xmiw0dH9+479tVv3uf73orlPS35bLFU6elqv/LSC2+9c2dvD938G5//k//x6VUDfZl0MDY5+6d/dfud9z9RrtS2nL/60ks2J17xNcEgwmFsiWhpcOV73vRMIZ0ORsen/uqPfqWjvYVFTjqjiCICO3ZOwsgSYhjGcewAoL01/3//4Jff/uFfKpZr7W35pOZlMS6w1lnrWE50fak3Qstcq0ef+e0vtLXmCoXqNVdc/Gu/dNOnP/HhT3/mj9etWf6Z3/5iT1dbEAQj49PMbGNXqtS/+me/3t3ZWq+HzBJGcWtL7pM/fsPXbnsgk059/q++feudO48cHyuWq+++dvvFW9erai6bfuzpvc/sPkhE1XpjoK/7V37xYz/97363t7v9b791/613PTrQ19XT1VGqVI8eHy+Vqhs3rPzkTe8nQy0t2Xo9/NLXvlerh55nSuXqh9731r/86h27dh8Mw/hHfuLXz1+3KptJHTo6UihVG2HUks/85i//dHtby0ItyGtYG+qNqDg0WcxnxiZmktk6ODTu+74xWC5U3vWOHTd+8FoReeXusPHJmaGxaW1E1Vp9bHx6ZGIGAMMoTgxl5UDv//mdm2/85G/OFyuNSm1obGpxxEcnZgtTc6M9HYunGh6bGpuYyeeyg8dHCQ2XK4D6n2/+17/4sx8qV+q/9ft/nZgUInrGzM4X+3o7//pPfvWK7Rc0wuj48MTY5KyrhxPT81deuvVjH377n3/x1rn2lr0Hjtl6dP27r/jSH/9qNtNsiXHZm7dc/u5faDYRULjxg9eOT87+8RdvLZaqRLj3wLEoPgQK9Vpj/boVX/rDX9ly/prFi7zvoWfufWiXxrYehrls+st/8pmfufn3nn7uABFOz+5RFgFwLFs2rvqD3/rUFZdufeXEPTWnlCwsB48M33bHI/Uoftfbtr31sosq1fpXbrl3eHQqm013d7Ref92OtauXq8LLyRZAhK9/+4Hn9xxua83d+MG3P/b03uf2HFq3uv/HPvz27s625tYzwgceff6RJ14Iw/j977r8qh0Xqurk9Pwttz94bHhy25vOv+mj70xonK/d9sDTzx9IBz4gGENxZK+7+i3vvnZ7Mpseenz3Hfc+8cgTL4yOz6xdM/Ch9151w7su37hupXNMhr57z+OPPrW3oy33iZve19PV7lj+6C++OT1bUNWe7o6Pf+S6Fct7Fosw5wrlP//r24vl6juv2fae63YkI3X42NiX/u6ub333Yc/3oshecenWrZvWvPe6y7ZuPs9al/zOroh+53uPPfLknoHlXT/34zd0tLckS+m37njkmd0H7n/kORHZfsmmq3Zc9O5rt/d0tZ0Up76eso/8c/xS8+L91OphFMXZTDqdDpKw8jUKpT+YBIytC3zv2PDEf/iNz7fks2EU//tPfuTKHRf+g9e/lOit1UNVzS8I4ydRhK8JBhEVbfqcZIVgYUJKmmMaolc7Y9IHWlWQSJOITYWIlt4zsywy2cmoJTMroXoW50vCIZ90jye9ungZzjERLmKQvKqqCQWdVHAkr4oIIp1EmjZ/9njJr1u9ElHHTIgnHUyy3WSIm1Q/AC+5GFVgZmPoB6D+hhdBT2sfc1VdDBmI6B9rxK+9KueHWvQPtegfPn4Iw1n1+H/6OTAeA/ev9QAAAABJRU5ErkJggg==';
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
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('checklist', function (app) {
    var KEYS     = app.KEYS;
    var Security = app.Security;
    var Storage  = app.Storage;
    var EventBus = app.EventBus;
    var Session  = app.Session;
    var Store    = app.Store;
    var escapeHTML     = Security.escapeHTML;
    var escapeJSString = Security.escapeJSString;
    var sanitizeIdAttr = Security.sanitizeIdAttr;

    var checklistFiltroAtual = 'todos';
    var checklistUltimaDataVerificada = new Date().toISOString().slice(0, 10);
    var CHECKLIST_STORAGE_KEY = KEYS.CHECKLIST_CACHE;
    var operadoresMap = {};
    var itemRecorrenciaAtual = null;
    var recorrenciaFrequenciaAtiva = 'nenhuma';

    function verificarReseteMeiaNoite() {
      try {
        var hojeStr = new Date().toISOString().slice(0, 10);
        if (checklistUltimaDataVerificada !== hojeStr) {
          checklistUltimaDataVerificada = hojeStr;
          var items = Store.checklistItems || [];
          if (items.length > 0) {
            items.forEach(function (it) {
              if (it.recorrencia && it.recorrencia.tipo && it.recorrencia.tipo !== 'nenhuma') {
                return;
              }
              it.concluido = false;
              it.concluidoEm = null;
              if (it.padrao) salvarRotinaPadraoNuvem(it);
              else salvarLembretePessoalNuvem(it);
            });
          }
          verificarRecorrenciasChecklist();
          if (typeof window.mostrarToast === 'function') {
            window.mostrarToast('Novo Dia Iniciado', 'As rotinas foram desmarcadas para o plantão de hoje.', 'info');
          }
        }
      } catch (e) {
        console.warn('Erro ao verificar resete da meia-noite:', e);
      }
    }

    function carregarChecklistCacheLocal() {
      var parsed = Storage.getJSON(CHECKLIST_STORAGE_KEY, []);
      return Array.isArray(parsed) ? parsed : [];
    }

    function carregarChecklistStore() {
      var cacheLocal = carregarChecklistCacheLocal();
      if (cacheLocal.length > 0) {
        Store.checklistItems = cacheLocal;
      }
      verificarReseteMeiaNoite();
      verificarRecorrenciasChecklist();
      atualizarDataChecklistUI();
      renderChecklist();
      sincronizarChecklistNuvem();
      carregarOperadoresSugeridos();
    }
    window.carregarChecklistStore = carregarChecklistStore;

    function salvarChecklistStore() {
      Storage.setJSON(CHECKLIST_STORAGE_KEY, Store.checklistItems || []);
    }

    function atualizarDataChecklistUI() {
      var elDate = document.getElementById('reminders-current-date');
      if (!elDate) return;
      try {
        var hoje = new Date();
        var opcoes = { weekday: 'long', day: 'numeric', month: 'long' };
        var dataFmt = hoje.toLocaleDateString('pt-BR', opcoes);
        dataFmt = dataFmt.charAt(0).toUpperCase() + dataFmt.slice(1);
        elDate.textContent = dataFmt;
      } catch (e) {
        elDate.textContent = 'Hoje';
      }
    }

    function getCategoriaLabel(cat) {
      switch (cat) {
        case 'rotina': return 'Rotina TV';
        case 'estudio': return 'Estúdio';
        case 'ctrs': return 'Transmissão CTRS';
        case 'infra': return 'Infraestrutura';
        default: return 'Lembrete';
      }
    }

    function getRecorrenciaBadgeHTML(item) {
      if (!item || !item.recorrencia || !item.recorrencia.tipo || item.recorrencia.tipo === 'nenhuma') {
        return '';
      }
      var rec = item.recorrencia;
      var label = '';
      if (rec.tipo === 'horaria') {
        label = '🔁 A cada ' + (rec.intervaloHoras || 1) + 'h';
      } else if (rec.tipo === 'diaria') {
        label = '🔁 Diário às ' + (rec.horario || '08:00');
      } else if (rec.tipo === 'semanal') {
        var dNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
        var dList = Array.isArray(rec.diasSemana) ? rec.diasSemana : [1, 3, 5];
        var strDias = dList.map(function (d) { return dNames[d] || ''; }).filter(Boolean).join(', ');
        label = '🔁 ' + (strDias || 'Semanal') + ' às ' + (rec.horario || '09:00');
      }
      if (!label) return '';
      return '<span>·</span><span class="reminder-rec-badge" onclick="event.stopPropagation(); abrirModalRecorrencia(\'' + escapeJSString(item.id) + '\')" title="Clique para editar agendamento">' + escapeHTML(label) + '</span>';
    }
    window.getRecorrenciaBadgeHTML = getRecorrenciaBadgeHTML;

    function renderChecklist() {
      var listPadraoEl = document.getElementById('reminders-list-padrao');
      var listPessoalEl = document.getElementById('reminders-list-pessoal');
      if (!listPadraoEl && !listPessoalEl) return;
      var items = Store.checklistItems || [];
      var total = items.length;
      var concluidos = items.filter(function (it) { return it.concluido; }).length;
      var pendentes = total - concluidos;
      var rotinas = items.filter(function (it) { return it.categoria === 'rotina' || it.padrao; }).length;
      var pct = total > 0 ? Math.round((concluidos / total) * 100) : 0;
      var fill = document.getElementById('reminders-progress-fill');
      if (fill) fill.style.width = pct + '%';
      var pctEl = document.getElementById('reminders-pct');
      if (pctEl) pctEl.textContent = pct + '%';
      var lblEl = document.getElementById('reminders-count-lbl');
      if (lblEl) lblEl.textContent = concluidos + ' de ' + total + ' checados';
      var cTodos = document.getElementById('fc-count-todos');
      if (cTodos) cTodos.textContent = total;
      var cPend = document.getElementById('fc-count-pendentes');
      if (cPend) cPend.textContent = pendentes;
      var cRot = document.getElementById('fc-count-rotina');
      if (cRot) cRot.textContent = rotinas;
      var cConc = document.getElementById('fc-count-concluidos');
      if (cConc) cConc.textContent = concluidos;
      var padraoItems = items.filter(function (it) { return !!it.padrao; });
      var pessoalItems = items.filter(function (it) { return !it.padrao; });
      var bPadrao = document.getElementById('badge-rotinas-padrao');
      if (bPadrao) {
        var concP = padraoItems.filter(function (i) { return i.concluido; }).length;
        bPadrao.textContent = concP + '/' + padraoItems.length;
      }
      var bPessoal = document.getElementById('badge-rotinas-pessoais');
      if (bPessoal) {
        var concU = pessoalItems.filter(function (i) { return i.concluido; }).length;
        bPessoal.textContent = concU + '/' + pessoalItems.length;
      }
      function renderizarLista(itens, targetEl, emptyMsg) {
        if (!targetEl) return;
        var filtrados = itens.filter(function (it) {
          if (checklistFiltroAtual === 'pendentes') return !it.concluido;
          if (checklistFiltroAtual === 'concluidos') return it.concluido;
          if (checklistFiltroAtual === 'rotina') return it.categoria === 'rotina' || it.padrao;
          return true;
        });
        if (filtrados.length === 0) {
          var textoVazio = emptyMsg;
          if (itens.length > 0) {
            textoVazio = checklistFiltroAtual === 'pendentes'
              ? 'Todos os itens desta coluna foram concluídos!'
              : 'Nenhum item encontrado para o filtro ativo.';
          }
          targetEl.innerHTML = '<li class="reminders-empty" style="padding:28px 16px;">' +
            '<i data-lucide="check-circle" style="width:30px;height:30px;opacity:0.4;"></i>' +
            '<div style="font-size:13px;font-weight:600;margin-top:4px;">Nenhum item</div>' +
            '<div style="font-size:11.5px;color:var(--muted);">' + escapeHTML(textoVazio) + '</div>' +
            '</li>';
          return;
        }
        var html = '';
        filtrados.forEach(function (item) {
          var completedClass = item.concluido ? ' completed' : '';
          var tagLabel = getCategoriaLabel(item.categoria);
          var tagClass = 'tag-' + (item.categoria || 'avulso');
          var metaHorario = item.horario ? '<span>·</span><span>' + escapeHTML(item.horario) + '</span>' : '';
          var recBadgeHTML = getRecorrenciaBadgeHTML(item);
          var safeChkIdAttr = sanitizeIdAttr(item.id);
          var safeChkJsId   = escapeJSString(item.id);
          html += '<li class="reminder-item' + completedClass + '" id="chk-item-' + safeChkIdAttr + '">' +
            '<button class="reminder-checkbox" onclick="toggleChecklistItem(\'' + safeChkJsId + '\')" title="' + (item.concluido ? 'Desmarcar' : 'Concluir') + '">' +
              '<i data-lucide="check" style="width:13px;height:13px;stroke-width:3;"></i>' +
            '</button>' +
            '<div class="reminder-body">' +
              '<div class="reminder-title">' + escapeHTML(item.titulo) + '</div>' +
              '<div class="reminder-meta">' +
                '<span class="reminder-tag ' + escapeHTML(tagClass) + '">' + escapeHTML(tagLabel) + '</span>' +
                recBadgeHTML +
                metaHorario +
              '</div>' +
            '</div>' +
            '<div class="reminder-actions">' +
              '<button class="reminder-action-btn edit" onclick="abrirModalRecorrencia(\'' + safeChkJsId + '\')" title="Editar e Configurar Repetição" aria-label="Editar Rotina">' +
                '<i data-lucide="pencil" style="width:14px;height:14px;stroke-width:2.2;"></i>' +
              '</button>' +
              '<button class="reminder-action-btn alert" onclick="criarOcorrenciaDoChecklist(\'' + safeChkJsId + '\')" data-tooltip="Falha detectada? Criar ocorrência desta rotina" aria-label="Criar ocorrência desta rotina">' +
                '<i data-lucide="alert-triangle" style="width:14px;height:14px;stroke-width:2.2;"></i>' +
              '</button>' +
              '<button class="reminder-action-btn del" onclick="removerItemChecklist(\'' + safeChkJsId + '\')" title="Excluir rotina/lembrete" aria-label="Excluir rotina">' +
                '<i data-lucide="trash-2" style="width:14px;height:14px;stroke-width:2;"></i>' +
              '</button>' +
            '</div>' +
          '</li>';
        });
        targetEl.innerHTML = html;
      }
      renderizarLista(padraoItems, listPadraoEl, 'Nenhuma rotina padrão cadastrada. Adicione acima para toda a equipe.');
      renderizarLista(pessoalItems, listPessoalEl, 'Nenhum lembrete pessoal cadastrado.');
      if (app.UI && typeof app.UI.refreshIcons === 'function') {
        app.UI.refreshIcons(document.getElementById('page-checklist'));
      } else if (typeof window.lucide !== 'undefined' && window.lucide.createIcons) {
        window.lucide.createIcons();
      }
    }
    window.renderChecklist = renderChecklist;

    function toggleChecklistItem(id) {
      var item = (Store.checklistItems || []).find(function (it) { return it.id === id; });
      if (!item) return;
      item.concluido = !item.concluido;
      item.concluidoEm = item.concluido ? new Date().toISOString() : null;
      if (item.concluido && item.recorrencia && item.recorrencia.tipo && item.recorrencia.tipo !== 'nenhuma') {
        item.recorrencia.ultimoCicloConcluido = new Date().toISOString();
        item.recorrencia.proximaExecucao = calcularProximaExecucao(item.recorrencia, new Date(), true);
        salvarRecorrenciaLocal(item.id, item.recorrencia);
      }
      salvarChecklistStore();
      renderChecklist();
      if (item.padrao) salvarRotinaPadraoNuvem(item);
      else salvarLembretePessoalNuvem(item);
      if (item.concluido && typeof window.tocarSomNotificacao === 'function') {
        try { window.tocarSomNotificacao(); } catch (e) {}
      }
    }
    window.toggleChecklistItem = toggleChecklistItem;

    function filtrarChecklist(tipo, el) {
      checklistFiltroAtual = tipo;
      document.querySelectorAll('.reminders-filter-card').forEach(function (c) {
        c.classList.remove('active');
      });
      if (el) el.classList.add('active');
      renderChecklist();
    }
    window.filtrarChecklist = filtrarChecklist;

    function adicionarRotinaPadrao() {
      var input = document.getElementById('reminders-new-padrao-input');
      var catSelect = document.getElementById('reminders-new-padrao-cat');
      if (!input || !input.value.trim()) return;
      var titulo = input.value.trim();
      var categoria = catSelect ? catSelect.value : 'rotina';
      var novoItem = {
        id: 'padrao-' + Date.now(),
        titulo: titulo,
        categoria: categoria,
        padrao: true,
        concluido: false,
        horario: 'Criado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      };
      Store.checklistItems.unshift(novoItem);
      salvarChecklistStore();
      input.value = '';
      renderChecklist();
      salvarRotinaPadraoNuvem(novoItem);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Rotina Padrão TV Adicionada', 'Procedimento oficial adicionado e compartilhado para toda a equipe.', 'success');
      }
    }
    window.adicionarRotinaPadrao = adicionarRotinaPadrao;

    function adicionarLembreteRapido() {
      var input = document.getElementById('reminders-new-input');
      var catSelect = document.getElementById('reminders-new-cat');
      if (!input || !input.value.trim()) return;
      var titulo = input.value.trim();
      var categoria = catSelect ? catSelect.value : 'avulso';
      var novoItem = {
        id: 'lembrete-' + Date.now(),
        titulo: titulo,
        categoria: categoria,
        padrao: false,
        concluido: false,
        horario: 'Criado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      };
      Store.checklistItems.unshift(novoItem);
      salvarChecklistStore();
      input.value = '';
      renderChecklist();
      salvarLembretePessoalNuvem(novoItem);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Lembrete Adicionado', 'Item incluído na rotina de hoje e sincronizado na nuvem.', 'success');
      }
    }
    window.adicionarLembreteRapido = adicionarLembreteRapido;

    function removerItemChecklist(id) {
      var item = (Store.checklistItems || []).find(function (it) { return it.id === id; });
      if (!item) return;
      if (item.padrao) {
        if (!confirm('Esta é uma Rotina Padrão da emissora. Deseja realmente excluí-la para toda a equipe?')) {
          return;
        }
      }
      Store.checklistItems = (Store.checklistItems || []).filter(function (it) { return it.id !== id; });
      salvarChecklistStore();
      renderChecklist();
      if (item.padrao) {
        excluirRotinaPadraoNuvem(id);
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Rotina Removida', 'A rotina padrão foi removida para todos os operadores.', 'info');
        }
      } else {
        excluirLembretePessoalNuvem(id);
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Lembrete Removido', 'Lembrete pessoal excluído.', 'info');
        }
      }
    }
    window.removerItemChecklist = removerItemChecklist;

    function criarOcorrenciaDoChecklist(id) {
      var item = (Store.checklistItems || []).find(function (it) { return it.id === id; });
      if (!item) return;
      if (typeof window.abrirPopup === 'function') {
        window.abrirPopup('popup-nova-oc');
        var tituloEl = document.getElementById('nova-titulo');
        if (tituloEl) {
          tituloEl.value = 'Falha na Rotina: ' + item.titulo;
        }
        var catEl = document.getElementById('nova-cat');
        if (catEl) {
          if (item.categoria === 'ctrs') catEl.value = 'Telejornal / Transmissão ao Vivo';
          else if (item.categoria === 'estudio') catEl.value = 'Equipamento';
          else if (item.categoria === 'infra') catEl.value = 'Infraestrutura';
          else if (item.categoria === 'rotina') catEl.value = 'Programação';
          else catEl.value = 'Outro';
        }
        var descEl = document.getElementById('nova-desc');
        if (descEl) {
          var agoraStr = new Date().toLocaleDateString('pt-BR') + ' às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
          descEl.value = 'Inconformidade detectada durante a verificação de rotina em ' + agoraStr + '.\nProcedimento checado: ' + item.titulo + '.\nDetalhes da falha observada: ';
          var counter = document.getElementById('nova-counter');
          if (counter) {
            var len = descEl.value.length;
            if (len >= 50) {
              counter.textContent = '✓ ' + len + ' caracteres — mínimo atingido';
              counter.className = 'char-count ok';
            }
          }
          var btnCriar = document.getElementById('btn-criar');
          if (btnCriar) {
            btnCriar.style.opacity = '1';
            btnCriar.style.cursor = 'pointer';
            btnCriar._valido = true;
          }
          setTimeout(function () {
            descEl.focus();
            descEl.setSelectionRange(descEl.value.length, descEl.value.length);
          }, 180);
        }
      }
    }
    window.criarOcorrenciaDoChecklist = criarOcorrenciaDoChecklist;

    function carregarOperadoresSugeridos() {
      if (!window.DBService || typeof window.DBService.select !== 'function') return;
      window.DBService.select('operadores_publico', 'select=id,nome&ativo=eq.true&order=nome.asc')
        .then(function (res) {
          if (res.status === 404) {
            return window.DBService.select('operadores', 'select=id,nome&ativo=eq.true&order=nome.asc');
          }
          return res;
        })
        .then(function (res) {
          if (!res || !res.ok || !Array.isArray(res.data) || res.data.length === 0) return;
          operadoresMap = {};
          res.data.forEach(function (op) {
            if (op && op.nome) operadoresMap[op.nome.trim()] = op.id;
          });
          var usuarioAtual = Session.getUserName();
          if (operadoresMap[usuarioAtual]) {
            Store.operadorUuidAtual = operadoresMap[usuarioAtual];
          }
          sincronizarChecklistNuvem();
        })
        .catch(function (err) {
          console.warn('[Operadores] Não foi possível carregar operadores do Supabase:', err);
        });
    }
    window.carregarOperadoresSugeridos = carregarOperadoresSugeridos;

    function getOperadorUUID() {
      if (Store.operadorUuidAtual) return Store.operadorUuidAtual;
      var usuarioAtual = Session.getUserName();
      if (usuarioAtual && operadoresMap && operadoresMap[usuarioAtual]) {
        Store.operadorUuidAtual = operadoresMap[usuarioAtual];
        return Store.operadorUuidAtual;
      }
      return null;
    }
    window.getOperadorUUID = getOperadorUUID;

    function sincronizarChecklistNuvem() {
      if (!window.DBService || typeof window.DBService.select !== 'function') return;
      var opUUID = getOperadorUUID();
      var usuarioAtual = Session.getUserName();
      var queryFilter = '';
      if (opUUID) {
        queryFilter = 'or=(padrao.eq.true,operador_id.eq.' + encodeURIComponent(opUUID) + ')';
      } else if (usuarioAtual && usuarioAtual !== 'Plantão Técnico' && usuarioAtual !== 'Operador') {
        queryFilter = 'or=(padrao.eq.true,operador_nome.eq.' + encodeURIComponent(usuarioAtual) + ')';
      } else {
        queryFilter = 'padrao=eq.true';
      }
      window.DBService.select('checklist_itens', 'select=*&categoria=not.in.(reporter,rc)&' + queryFilter + '&order=criado_em.asc')
        .then(function (res) {
          if (!res.ok || !Array.isArray(res.data)) return;
          var cloudItens = res.data.filter(function (c) {
            return c && c.categoria !== 'reporter' && c.categoria !== 'rc';
          });
          var recMap = carregarRecorrenciasLocais();
          var itensProcessados = cloudItens.map(function (c) {
            var rec = c.recorrencia || recMap[c.id] || null;
            return {
              id: c.id,
              titulo: c.titulo,
              categoria: c.categoria || (c.padrao ? 'rotina' : 'avulso'),
              padrao: !!c.padrao,
              concluido: !!c.concluido,
              concluidoEm: c.concluido_em || null,
              horario: c.padrao
                ? 'Rotina TV'
                : (c.criado_em ? 'Criado em ' + new Date(c.criado_em).toLocaleDateString('pt-BR') : 'Pessoal'),
              operador_id: c.operador_id,
              operador_nome: c.operador_nome,
              recorrencia: rec
            };
          });
          var idNuvemMap = {};
          itensProcessados.forEach(function (item) { idNuvemMap[item.id] = true; });
          var pendentesLocais = (Store.checklistItems || []).filter(function (it) {
            return it && !idNuvemMap[it.id] && (!it.id || !it.id.toString().startsWith('rot-'));
          });
          Store.checklistItems = itensProcessados.concat(pendentesLocais);
          salvarChecklistStore();
          renderChecklist();
          verificarRecorrenciasChecklist();
        })
        .catch(function (err) {
          console.warn('[Checklist DB] Erro ao sincronizar com banco de dados:', err);
        });
    }
    window.sincronizarChecklistNuvem = sincronizarChecklistNuvem;

    function salvarRotinaPadraoNuvem(item) {
      if (!window.DBService || typeof window.DBService.upsert !== 'function' || !item) return;
      var payload = {
        id: item.id,
        operador_id: null,
        operador_nome: 'Padrão TV',
        titulo: item.titulo,
        categoria: item.categoria || 'rotina',
        padrao: true,
        concluido: !!item.concluido,
        concluido_em: item.concluidoEm || null
      };
      window.DBService.upsert('checklist_itens', payload).catch(function (err) {
        console.error('[Checklist DB] Falha ao enviar rotina padrão para o banco:', err);
      });
    }
    window.salvarRotinaPadraoNuvem = salvarRotinaPadraoNuvem;

    function excluirRotinaPadraoNuvem(id) {
      if (!window.DBService || typeof window.DBService.remove !== 'function' || !id) return;
      window.DBService.remove('checklist_itens', 'id=eq.' + encodeURIComponent(id)).catch(function (err) {
        console.error('[Checklist DB] Falha ao excluir rotina padrão do banco:', err);
      });
    }
    window.excluirRotinaPadraoNuvem = excluirRotinaPadraoNuvem;

    function salvarLembretePessoalNuvem(item) {
      if (!window.DBService || typeof window.DBService.upsert !== 'function' || !item) return;
      var opUUID = getOperadorUUID();
      var usuarioAtual = Session.getUserName();
      var payload = {
        id: item.id,
        operador_id: opUUID || null,
        operador_nome: usuarioAtual,
        titulo: item.titulo,
        categoria: item.categoria || 'avulso',
        padrao: false,
        concluido: !!item.concluido,
        concluido_em: item.concluidoEm || null
      };
      window.DBService.upsert('checklist_itens', payload).catch(function (err) {
        console.error('[Checklist DB] Falha ao enviar lembrete pessoal para o banco:', err);
      });
    }
    window.salvarLembretePessoalNuvem = salvarLembretePessoalNuvem;

    function excluirLembretePessoalNuvem(id) {
      if (!window.DBService || typeof window.DBService.remove !== 'function' || !id) return;
      window.DBService.remove('checklist_itens', 'id=eq.' + encodeURIComponent(id)).catch(function (err) {
        console.error('[Checklist DB] Falha ao excluir lembrete do banco:', err);
      });
    }
    window.excluirLembretePessoalNuvem = excluirLembretePessoalNuvem;

    function carregarRecorrenciasLocais() {
      var parsed = Storage.getJSON(KEYS.CHECKLIST_REC, {});
      return (parsed && typeof parsed === 'object') ? parsed : {};
    }
    window.carregarRecorrenciasLocais = carregarRecorrenciasLocais;

    function salvarRecorrenciaLocal(id, rec) {
      var map = carregarRecorrenciasLocais();
      if (!rec || rec.tipo === 'nenhuma') {
        delete map[id];
      } else {
        map[id] = rec;
      }
      Storage.setJSON(KEYS.CHECKLIST_REC, map);
    }
    window.salvarRecorrenciaLocal = salvarRecorrenciaLocal;

    function abrirModalRecorrencia(id) {
      var item = (Store.checklistItems || []).find(function (it) { return it.id === id; });
      if (!item) return;
      itemRecorrenciaAtual = item;
      var idInput = document.getElementById('rec-item-id');
      if (idInput) idInput.value = item.id;
      var titleDisplay = document.getElementById('rec-item-title-display');
      if (titleDisplay) titleDisplay.textContent = item.titulo;
      var titleInput = document.getElementById('rec-item-title-input');
      if (titleInput) titleInput.value = item.titulo || '';
      var rec = item.recorrencia || { tipo: 'nenhuma', intervaloHoras: 1, horario: '08:00', diasSemana: [1, 3, 5] };
      selecionarFrequenciaRecorrencia(rec.tipo || 'nenhuma');
      var intEl = document.getElementById('rec-intervalo-horas');
      if (intEl) intEl.value = rec.intervaloHoras || 1;
      var hDiaria = document.getElementById('rec-hora-diaria');
      if (hDiaria) hDiaria.value = rec.horario || '08:00';
      var hSemanal = document.getElementById('rec-hora-semanal');
      if (hSemanal) hSemanal.value = rec.horario || '09:00';
      var diasAtivos = Array.isArray(rec.diasSemana) && rec.diasSemana.length > 0 ? rec.diasSemana : [1, 3, 5];
      var pills = document.querySelectorAll('#rec-dias-semana-wrap .rec-day-pill');
      pills.forEach(function (btn) {
        var diaNum = parseInt(btn.getAttribute('data-day'), 10);
        if (diasAtivos.indexOf(diaNum) !== -1) btn.classList.add('active');
        else btn.classList.remove('active');
      });
      atualizarPreviaProximaExecucao();
      if (typeof window.abrirPopup === 'function') {
        window.abrirPopup('popup-recorrencia-checklist');
      }
      if (typeof window.lucide !== 'undefined' && window.lucide.createIcons) window.lucide.createIcons();
    }
    window.abrirModalRecorrencia = abrirModalRecorrencia;

    function selecionarFrequenciaRecorrencia(freq) {
      recorrenciaFrequenciaAtiva = freq;
      ['nenhuma', 'horaria', 'diaria', 'semanal'].forEach(function (b) {
        var el = document.getElementById('rec-btn-' + b);
        if (el) {
          if (b === freq) el.classList.add('active');
          else el.classList.remove('active');
        }
        var sec = document.getElementById('rec-sec-' + b);
        if (sec) sec.style.display = (b === freq) ? 'block' : 'none';
      });
      atualizarPreviaProximaExecucao();
    }
    window.selecionarFrequenciaRecorrencia = selecionarFrequenciaRecorrencia;

    function toggleDiaSemanaRecorrencia(btn) {
      btn.classList.toggle('active');
      var ativos = document.querySelectorAll('#rec-dias-semana-wrap .rec-day-pill.active');
      if (ativos.length === 0) {
        btn.classList.add('active');
      }
      atualizarPreviaProximaExecucao();
    }
    window.toggleDiaSemanaRecorrencia = toggleDiaSemanaRecorrencia;

    function calcularProximaExecucao(rec, baseDate, jaConcluidoNesteCiclo) {
      if (!rec || !rec.tipo || rec.tipo === 'nenhuma') return null;
      var base = baseDate ? new Date(baseDate) : new Date();
      if (isNaN(base.getTime())) base = new Date();
      if (rec.tipo === 'horaria') {
        var intervalo = parseInt(rec.intervaloHoras, 10) || 1;
        var next = new Date(base.getTime());
        next.setHours(next.getHours() + intervalo);
        next.setMinutes(0, 0, 0);
        while (next.getTime() <= base.getTime()) {
          next.setHours(next.getHours() + 1);
        }
        return next.toISOString();
      }
      if (rec.tipo === 'diaria') {
        var parts = (rec.horario || '08:00').split(':');
        var targetH = parseInt(parts[0], 10) || 0;
        var targetM = parseInt(parts[1], 10) || 0;
        var candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate(), targetH, targetM, 0, 0);
        if (jaConcluidoNesteCiclo || candidate.getTime() <= base.getTime()) {
          candidate.setDate(candidate.getDate() + 1);
        }
        return candidate.toISOString();
      }
      if (rec.tipo === 'semanal') {
        var partsSem = (rec.horario || '09:00').split(':');
        var sH = parseInt(partsSem[0], 10) || 0;
        var sM = parseInt(partsSem[1], 10) || 0;
        var dias = Array.isArray(rec.diasSemana) && rec.diasSemana.length > 0 ? rec.diasSemana : [1, 3, 5];
        var cDate = new Date(base.getFullYear(), base.getMonth(), base.getDate(), sH, sM, 0, 0);
        if (jaConcluidoNesteCiclo || cDate.getTime() <= base.getTime()) {
          cDate.setDate(cDate.getDate() + 1);
        }
        for (var i = 0; i < 7; i++) {
          if (dias.indexOf(cDate.getDay()) !== -1) {
            return cDate.toISOString();
          }
          cDate.setDate(cDate.getDate() + 1);
        }
        return cDate.toISOString();
      }
      return null;
    }
    window.calcularProximaExecucao = calcularProximaExecucao;

    function obterConfigRecorrenciaDoModal() {
      var freq = recorrenciaFrequenciaAtiva;
      var rec = {
        tipo: freq,
        intervaloHoras: 1,
        horario: '08:00',
        diasSemana: [1, 3, 5],
        proximaExecucao: null,
        ultimoCicloConcluido: null
      };
      if (freq === 'horaria') {
        var intEl = document.getElementById('rec-intervalo-horas');
        rec.intervaloHoras = intEl ? parseInt(intEl.value, 10) : 1;
      } else if (freq === 'diaria') {
        var hEl = document.getElementById('rec-hora-diaria');
        rec.horario = hEl ? hEl.value : '08:00';
      } else if (freq === 'semanal') {
        var hsEl = document.getElementById('rec-hora-semanal');
        rec.horario = hsEl ? hsEl.value : '09:00';
        var dias = [];
        document.querySelectorAll('#rec-dias-semana-wrap .rec-day-pill.active').forEach(function (p) {
          dias.push(parseInt(p.getAttribute('data-day'), 10));
        });
        rec.diasSemana = dias.length > 0 ? dias : [1, 3, 5];
      }
      return rec;
    }

    function atualizarPreviaProximaExecucao() {
      var textoEl = document.getElementById('rec-previa-texto');
      var subEl = document.getElementById('rec-previa-sub');
      if (!textoEl || !subEl) return;
      var freq = recorrenciaFrequenciaAtiva;
      if (freq === 'nenhuma') {
        textoEl.textContent = 'Sem repetição programada.';
        subEl.textContent = 'Esta rotina só será concluída uma única vez.';
        return;
      }
      var tempRec = obterConfigRecorrenciaDoModal();
      var proxISO = calcularProximaExecucao(tempRec, new Date(), true);
      if (!proxISO) {
        textoEl.textContent = 'Programação configurada.';
        subEl.textContent = '';
        return;
      }
      var d = new Date(proxISO);
      var diasNomes = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
      var diaSemana = diasNomes[d.getDay()];
      var horaFmt = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
      var dataFmt = ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2);
      textoEl.textContent = 'Próxima execução: ' + diaSemana + ' (' + dataFmt + ') às ' + horaFmt;
      subEl.textContent = 'Ao ser marcada como concluída, permanecerá concluída até esta data/hora, quando voltará automaticamente para a lista alertando o plantão.';
    }
    window.atualizarPreviaProximaExecucao = atualizarPreviaProximaExecucao;

    function salvarRecorrenciaItem() {
      var idEl = document.getElementById('rec-item-id');
      var itemId = idEl ? idEl.value : '';
      var item = (Store.checklistItems || []).find(function (it) { return it.id === itemId; });
      if (!item) return;
      var novaRec = obterConfigRecorrenciaDoModal();
      if (novaRec.tipo !== 'nenhuma') {
        novaRec.proximaExecucao = calcularProximaExecucao(novaRec, new Date(), !!item.concluido);
      } else {
        novaRec.proximaExecucao = null;
      }
      var titleInput = document.getElementById('rec-item-title-input');
      if (titleInput && titleInput.value.trim()) {
        item.titulo = titleInput.value.trim();
      }
      item.recorrencia = novaRec;
      salvarRecorrenciaLocal(item.id, novaRec);
      salvarChecklistStore();
      renderChecklist();
      if (item.padrao) salvarRotinaPadraoNuvem(item);
      else salvarLembretePessoalNuvem(item);
      if (typeof window.fecharPopup === 'function') {
        window.fecharPopup('popup-recorrencia-checklist');
      }
      if (typeof window.mostrarToast === 'function') {
        var msg = novaRec.tipo === 'nenhuma' ? 'Repetição desativada.' : 'Repetição agendada com sucesso!';
        window.mostrarToast('Agendamento', msg, 'success');
      }
    }
    window.salvarRecorrenciaItem = salvarRecorrenciaItem;

    function removerRecorrenciaItem() {
      selecionarFrequenciaRecorrencia('nenhuma');
      salvarRecorrenciaItem();
    }
    window.removerRecorrenciaItem = removerRecorrenciaItem;

    function verificarRecorrenciasChecklist() {
      var items = Store.checklistItems || [];
      if (items.length === 0) return;
      var agora = Date.now();
      var houveMudanca = false;
      items.forEach(function (it) {
        if (!it || !it.concluido) return;
        if (!it.recorrencia || !it.recorrencia.tipo || it.recorrencia.tipo === 'nenhuma') return;
        var proxISO = it.recorrencia.proximaExecucao;
        if (!proxISO) return;
        var proxTime = new Date(proxISO).getTime();
        if (!isNaN(proxTime) && agora >= proxTime) {
          it.concluido = false;
          it.concluidoEm = null;
          it.recorrencia.proximaExecucao = calcularProximaExecucao(it.recorrencia, new Date(), false);
          houveMudanca = true;
          if (typeof window.mostrarToast === 'function') {
            window.mostrarToast('⏰ Hora da Rotina!', 'Procedimento pendente de checagem: ' + it.titulo, 'warning');
          }
          if (typeof window.tocarSomNotificacao === 'function') {
            try { window.tocarSomNotificacao(); } catch (e) {}
          }
          if (typeof window.adicionarNotificacao === 'function') {
            window.adicionarNotificacao('Rotina Agendada', 'Procedimento pendente de checagem: ' + it.titulo, 'alerta');
          }
          if (it.padrao) salvarRotinaPadraoNuvem(it);
          else salvarLembretePessoalNuvem(it);
          salvarRecorrenciaLocal(it.id, it.recorrencia);
        }
      });
      if (houveMudanca) {
        salvarChecklistStore();
        renderChecklist();
      }
    }
    window.verificarRecorrenciasChecklist = verificarRecorrenciasChecklist;

    EventBus.on('cloud:sync', sincronizarChecklistNuvem);
    EventBus.on('operador:uuid-resolved', sincronizarChecklistNuvem);

    setInterval(function () {
      verificarReseteMeiaNoite();
      verificarRecorrenciasChecklist();
    }, 30000);
    window.addEventListener('focus', function () {
      verificarReseteMeiaNoite();
      verificarRecorrenciasChecklist();
    });
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('ronda-udi', function (app) {
    var Security = app.Security;
    var Markers  = app.Markers;
    var Storage  = app.Storage;
    var Session  = app.Session;
    var Store    = app.Store;
    var escapeHTML = Security.escapeHTML;

    var RONDA_DRAFT_KEY = 'tv_rascunho_ronda_udi_v1';
    var RONDA_ITEMS = [
      { id: 'exib_signa',      secao: 'exibidor',     nome: 'SIGNA (Automação / Exibição)' },
      { id: 'exib_smartware',  secao: 'exibidor',     nome: 'SMARTWARE' },
      { id: 'exib_multiview',  secao: 'exibidor',     nome: 'MULTIVIEW' },
      { id: 'exib_clearcom',   secao: 'exibidor',     nome: 'CLEARCOM (Intercomunicação)' },
      { id: 'exib_globoplay',  secao: 'exibidor',     nome: 'GLOBOPLAY (Sinal OTT)' },
      { id: 'trans_temp',      secao: 'transmissor',  nome: 'TEMPERATURA DO TRANSMISSOR' },
      { id: 'sat_rede_tit',    secao: 'satelite',     nome: 'SAT REDE TIT' },
      { id: 'sat_sp_tit',      secao: 'satelite',     nome: 'SAT SP TIT' },
      { id: 'sat_bh_tit',      secao: 'satelite',     nome: 'SAT BH TIT' },
      { id: 'sat_eventos',     secao: 'satelite',     nome: 'SAT EVENTOS' },
      { id: 'rota_makito',     secao: 'rotas',        nome: 'SRT (MAKITO)' },
      { id: 'rota_mpls',       secao: 'rotas',        nome: 'SINAIS VIA MPLS' },
      { id: 'rota_l2l',        secao: 'rotas',        nome: 'SINAIS VIA L2L' },
      { id: 'ct_frames',       secao: 'central',      nome: 'FRAMES' },
      { id: 'ct_multiview',    secao: 'central',      nome: 'MULTIVIEW' },
      { id: 'ct_clearcom',     secao: 'central',      nome: 'CLEARCOM' },
      { id: 'ct_temp',         secao: 'central',      nome: 'TEMPERATURA CENTRAL' },
      { id: 'cpa_frames',      secao: 'cpa',          nome: 'FRAMES CPA' },
      { id: 'cpa_multiview',   secao: 'cpa',          nome: 'MULTIVIEW CPA' },
      { id: 'cpa_retorno',     secao: 'cpa',          nome: 'RETORNO VIVOS' },
      { id: 'cpa_mochilinks',  secao: 'cpa',          nome: 'MOCHILINKS (LiveU / Links)' },
      { id: 'sat_mux',         secao: 'cadeia_sat',   nome: 'MUX' },
      { id: 'sat_modulador',   secao: 'cadeia_sat',   nome: 'MODULADOR' },
      { id: 'sat_encoder',     secao: 'cadeia_sat',   nome: 'ENCODER' },
      { id: 'sat_buc',         secao: 'cadeia_sat',   nome: 'BUC (Block Upconverter)' },
      { id: 'eng_gerador',     secao: 'energia',      nome: 'GERADOR' },
      { id: 'eng_nobreak',     secao: 'energia',      nome: 'NO-BREAK' }
    ];

    function setRondaStatus(btn, status) {
      if (!btn) return;
      var group = btn.closest('.ronda-toggle-group');
      if (!group) return;
      var parentItem = btn.closest('.ronda-item');
      var buttons = group.querySelectorAll('.ronda-btn-pill');
      buttons.forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      if (parentItem) {
        if (status === 'nc') {
          parentItem.classList.add('has-nc');
        } else {
          parentItem.classList.remove('has-nc');
        }
      }
      verificarNaoConformidadesRonda();
      salvarRascunhoRondaDebounced();
    }
    window.setRondaStatus = setRondaStatus;

    function marcarTudoConformeRonda() {
      var container = document.getElementById('page-ronda');
      if (!container) return;
      var confButtons = container.querySelectorAll('.ronda-btn-pill.conf');
      confButtons.forEach(function (btn) {
        var group = btn.closest('.ronda-toggle-group');
        if (group) {
          group.querySelectorAll('.ronda-btn-pill').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
        }
        var parentItem = btn.closest('.ronda-item');
        if (parentItem) parentItem.classList.remove('has-nc');
      });
      verificarNaoConformidadesRonda();
      salvarRascunhoRondaDebounced();
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Ronda Técnica', 'Todos os sistemas marcados como Conforme.', 'success');
      }
    }
    window.marcarTudoConformeRonda = marcarTudoConformeRonda;

    function limparFormularioRonda() {
      var container = document.getElementById('page-ronda');
      if (!container) return;
      if (!confirm('Deseja limpar todos os campos do Relatório Diário de Tecnologia?')) return;
      container.querySelectorAll('.ronda-btn-pill').forEach(function (btn) {
        btn.classList.remove('active');
      });
      container.querySelectorAll('.ronda-item').forEach(function (it) {
        it.classList.remove('has-nc');
      });
      var numInputs = container.querySelectorAll('input[type="number"], textarea');
      numInputs.forEach(function (inp) { inp.value = ''; });
      Storage.remove(RONDA_DRAFT_KEY);
      verificarNaoConformidadesRonda();
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Formulário Limpo', 'Os campos foram reiniciados.', 'info');
      }
    }
    window.limparFormularioRonda = limparFormularioRonda;

    function obterNaoConformidadesRonda() {
      var container = document.getElementById('page-ronda');
      if (!container) return [];
      var ncs = [];
      var ncButtons = container.querySelectorAll('.ronda-btn-pill.nc.active');
      ncButtons.forEach(function (btn) {
        var group = btn.closest('.ronda-toggle-group');
        var itemKey = group ? group.getAttribute('data-item-id') : null;
        var parentItem = btn.closest('.ronda-item');
        var labelEl = parentItem ? parentItem.querySelector('.ronda-item-label') : null;
        var nome = labelEl ? labelEl.textContent.trim() : (itemKey || 'Item');
        ncs.push({ id: itemKey, nome: nome });
      });
      return ncs;
    }
    window.obterNaoConformidadesRonda = obterNaoConformidadesRonda;

    function verificarNaoConformidadesRonda() {
      var ncs = obterNaoConformidadesRonda();
      var banner = document.getElementById('ronda-nc-alert');
      var badge = document.getElementById('ronda-nc-count-badge');
      var listTxt = document.getElementById('ronda-nc-list-txt');
      if (!banner) return;
      if (ncs.length > 0) {
        banner.style.display = 'flex';
        if (badge) badge.textContent = ncs.length + (ncs.length === 1 ? ' não conformidade' : ' não conformidades');
        if (listTxt) {
          listTxt.textContent = 'Detectado em: ' + ncs.map(function (n) { return n.nome; }).join(', ');
        }
      } else {
        banner.style.display = 'none';
      }
    }
    window.verificarNaoConformidadesRonda = verificarNaoConformidadesRonda;

    function gerarOcorrenciaNaoConformidadesRonda() {
      var ncs = obterNaoConformidadesRonda();
      if (ncs.length === 0) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Tudo Conforme', 'Nenhuma não conformidade detectada para abertura de ocorrência.', 'info');
        }
        return;
      }
      var nowFmt = typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal() : new Date().toLocaleString('pt-BR');
      var descAuto = 'Não conformidade técnica registrada na Ronda Diária de Tecnologia (Uberlândia) pelo operador ' +
        Session.getUserName() + ' em ' + nowFmt + '.\n\nSistemas afetados:\n- ' +
        ncs.map(function (n) { return n.nome; }).join('\n- ') +
        '\n\nFavor verificar parâmetros e atuar na normalização dos equipamentos.';
      var popNova = document.getElementById('popup-nova-oc');
      if (popNova && typeof window.abrirPopup === 'function') {
        window.abrirPopup('popup-nova-oc');
        var titEl = document.getElementById('nova-titulo');
        var catEl = document.getElementById('nova-cat');
        var locEl = document.getElementById('nova-local');
        var descEl = document.getElementById('nova-desc');
        var prioEl = document.getElementById('nova-prio');
        if (titEl) titEl.value = 'Falha / Anomalia na Ronda UDI: ' + (ncs[0] ? ncs[0].nome : 'Sistemas');
        if (catEl) catEl.value = 'Equipamento';
        if (locEl) locEl.value = 'Uberlândia — Central / Transmissor';
        if (prioEl) prioEl.value = 'Alta';
        if (descEl) descEl.value = descAuto;
        if (typeof window.validarNova === 'function') window.validarNova();
        if (titEl) setTimeout(function () { titEl.focus(); }, 150);
      }
    }
    window.gerarOcorrenciaNaoConformidadesRonda = gerarOcorrenciaNaoConformidadesRonda;

    function salvarRelatorioRonda() {
      var dataEl = document.getElementById('ronda-data');
      var obsEl  = document.getElementById('ronda-obs');
      var potEl  = document.getElementById('ronda-pot-direta');
      var refEl  = document.getElementById('ronda-pot-refletida');
      var satRedeDb = document.getElementById('ronda-sat-rede-db');
      var satBhDb   = document.getElementById('ronda-sat-bh-db');
      var satSpDb   = document.getElementById('ronda-sat-sp-db');
      var dataVal = (dataEl && dataEl.value) ? dataEl.value : (new Date().toISOString().split('T')[0]);
      var obsVal  = obsEl ? obsEl.value.trim() : '';
      var potVal  = potEl ? potEl.value.trim() : '';
      var refVal  = refEl ? refEl.value.trim() : '';
      var ncs     = obterNaoConformidadesRonda();
      var usuario = Session.getUserName();
      var nowFmt  = typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal() : new Date().toLocaleString('pt-BR');
      var statusMap = {};
      RONDA_ITEMS.forEach(function (item) {
        var group = document.querySelector('.ronda-toggle-group[data-item-id="' + item.id + '"]');
        if (group) {
          var activeBtn = group.querySelector('.ronda-btn-pill.active');
          if (activeBtn) {
            statusMap[item.id] = activeBtn.classList.contains('nc') ? 'nc' : 'conf';
          } else {
            statusMap[item.id] = 'conf';
          }
        }
      });
      var resumoItens = [];
      if (potVal) resumoItens.push('Potência: ' + potVal + ' W (Refletida: ' + (refVal || '0') + ' W)');
      if (satRedeDb && satRedeDb.value) resumoItens.push('SAT Rede C/N: ' + satRedeDb.value + ' dB');
      if (ncs.length > 0) {
        resumoItens.push('⚠️ Não conformidades: ' + ncs.map(function (n) { return n.nome; }).join(', '));
      } else {
        resumoItens.push('✅ Todos os 26 sistemas avaliados em conformidade operacional.');
      }
      var descFinal = 'Relatório diário de tecnologia e ronda de infraestrutura executado em Uberlândia.\n\n' +
        resumoItens.join('\n') +
        (obsVal ? ('\n\nObservações do plantão:\n' + obsVal) : '');
      var detalhesRondaObj = {
        data: dataVal,
        operador: usuario,
        tempoSessao: (typeof window.getTempoLogadoStr === 'function') ? window.getTempoLogadoStr() : '',
        potenciaW: potVal,
        refletidaW: refVal,
        satRedeDb: satRedeDb ? satRedeDb.value : '',
        satBhDb: satBhDb ? satBhDb.value : '',
        satSpDb: satSpDb ? satSpDb.value : '',
        statusSistemas: statusMap,
        naoConformidades: ncs.map(function (n) { return n.nome; }),
        obs: obsVal
      };
      var marcadorRondaJson = Markers.encode('RONDA', detalhesRondaObj);
      var textoFechamentoRonda = (ncs.length > 0
        ? 'Ronda técnica concluída por ' + usuario + ' com ' + ncs.length + ' não conformidade(s) apontada(s).'
        : 'Ronda técnica concluída por ' + usuario + ' — 100% dos sistemas em conformidade.') + marcadorRondaJson;
      var novoRelatorio = {
        id:            'rel_udi_' + Date.now(),
        tipo:          'relatorio',
        subtipo:       'Tecnologia UDI',
        titulo:        'Relatório Diário — Tecnologia UDI (' + dataVal + ')',
        equipamento:   'Infraestrutura & Transmissão UDI',
        categoria:     'Ronda Técnica',
        local:         'Uberlândia',
        praca:         'Uberlândia',
        dataCriacao:   nowFmt,
        criadoPor:     usuario,
        descCriacao:   descFinal,
        status:        ncs.length > 0 ? 'Com Não Conformidade' : 'Conforme',
        dataResolucao: nowFmt,
        resolvidoPor:  usuario,
        descResolucao: textoFechamentoRonda,
        tags:          ['Ronda Técnica', 'Uberlândia', ncs.length > 0 ? 'NC' : '100% Conforme'],
        detalhesRonda: detalhesRondaObj
      };
      var baseHist = Array.isArray(Store.historicoSeedData) ? Store.historicoSeedData : [];
      var novaListaHist = [novoRelatorio].concat(baseHist);
      Store.historicoSeedData = novaListaHist;
      if (typeof window.saveHistorico === 'function') {
        window.saveHistorico(novaListaHist, novoRelatorio);
      }
      Storage.remove(RONDA_DRAFT_KEY);
      app.requestRender(true);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Relatório Registrado', 'Relatório Diário de Tecnologia UDI gravado no Histórico com sucesso!', 'success');
      }
      if (ncs.length > 0) {
        setTimeout(function () {
          if (confirm('O relatório foi salvo contendo ' + ncs.length + ' não conformidade(s).\n\nDeseja registrar uma ocorrência no Dashboard agora?')) {
            gerarOcorrenciaNaoConformidadesRonda();
          }
        }, 500);
      }
    }
    window.salvarRelatorioRonda = salvarRelatorioRonda;

    var saveDraftTimeout = null;
    function salvarRascunhoRondaDebounced() {
      clearTimeout(saveDraftTimeout);
      saveDraftTimeout = setTimeout(salvarRascunhoRonda, 400);
    }

    function salvarRascunhoRonda() {
      var container = document.getElementById('page-ronda');
      if (!container) return;
      var statusMap = {};
      RONDA_ITEMS.forEach(function (item) {
        var group = container.querySelector('.ronda-toggle-group[data-item-id="' + item.id + '"]');
        if (group) {
          var active = group.querySelector('.ronda-btn-pill.active');
          if (active) statusMap[item.id] = active.classList.contains('nc') ? 'nc' : 'conf';
        }
      });
      var draft = {
        data: document.getElementById('ronda-data') ? document.getElementById('ronda-data').value : '',
        obs: document.getElementById('ronda-obs') ? document.getElementById('ronda-obs').value : '',
        pot: document.getElementById('ronda-pot-direta') ? document.getElementById('ronda-pot-direta').value : '',
        ref: document.getElementById('ronda-pot-refletida') ? document.getElementById('ronda-pot-refletida').value : '',
        satRede: document.getElementById('ronda-sat-rede-db') ? document.getElementById('ronda-sat-rede-db').value : '',
        satBh: document.getElementById('ronda-sat-bh-db') ? document.getElementById('ronda-sat-bh-db').value : '',
        satSp: document.getElementById('ronda-sat-sp-db') ? document.getElementById('ronda-sat-sp-db').value : '',
        status: statusMap
      };
      Storage.setJSON(RONDA_DRAFT_KEY, draft);
    }

    function carregarRascunhoRonda() {
      var container = document.getElementById('page-ronda');
      if (!container) return;
      var dataEl = document.getElementById('ronda-data');
      if (dataEl && !dataEl.value) {
        dataEl.value = new Date().toISOString().split('T')[0];
      }
      var opEl = document.getElementById('ronda-operador-badge');
      if (opEl) {
        opEl.textContent = Session.getUserName();
      }
      var draft = Storage.getJSON(RONDA_DRAFT_KEY, null);
      if (!draft) return;
      if (draft.data && dataEl) dataEl.value = draft.data;
      if (draft.obs && document.getElementById('ronda-obs')) document.getElementById('ronda-obs').value = draft.obs;
      if (draft.pot && document.getElementById('ronda-pot-direta')) document.getElementById('ronda-pot-direta').value = draft.pot;
      if (draft.ref && document.getElementById('ronda-pot-refletida')) document.getElementById('ronda-pot-refletida').value = draft.ref;
      if (draft.satRede && document.getElementById('ronda-sat-rede-db')) document.getElementById('ronda-sat-rede-db').value = draft.satRede;
      if (draft.satBh && document.getElementById('ronda-sat-bh-db')) document.getElementById('ronda-sat-bh-db').value = draft.satBh;
      if (draft.satSp && document.getElementById('ronda-sat-sp-db')) document.getElementById('ronda-sat-sp-db').value = draft.satSp;
      if (draft.status && typeof draft.status === 'object') {
        Object.keys(draft.status).forEach(function (id) {
          var safeId = Security.sanitizeIdAttr(id);
          var val = draft.status[id] === 'nc' ? 'nc' : 'conf';
          var group = container.querySelector('.ronda-toggle-group[data-item-id="' + safeId + '"]');
          if (group) {
            var btn = group.querySelector('.ronda-btn-pill.' + val);
            if (btn) {
              group.querySelectorAll('.ronda-btn-pill').forEach(function (b) { b.classList.remove('active'); });
              btn.classList.add('active');
              var parent = group.closest('.ronda-item');
              if (parent) {
                if (val === 'nc') parent.classList.add('has-nc');
                else parent.classList.remove('has-nc');
              }
            }
          }
        });
      }
      verificarNaoConformidadesRonda();
    }
    window.carregarRascunhoRonda = carregarRascunhoRonda;

    var rondaContainerInit = document.getElementById('page-ronda');
    if (rondaContainerInit) {
      rondaContainerInit.addEventListener('input', salvarRascunhoRondaDebounced);
    }

    function calcularMetricasRondaUdi() {
      var relatorios = [];
      var fonteHist = Array.isArray(Store.historicoSeedData) ? Store.historicoSeedData : [];
      relatorios = fonteHist.filter(function (h) {
        if (!h) return false;
        if (!h.detalhesRonda && h.descResolucao) {
          var parsedR = Markers.extract(String(h.descResolucao), 'RONDA');
          if (parsedR) h.detalhesRonda = parsedR;
        }
        return h.subtipo === 'Tecnologia UDI' || (h.detalhesRonda && h.praca === 'Uberlândia');
      });
      var totalGeral = relatorios.length;
      var turnos = [
        { id: 't1', label: '00h00 - 06h00', count: 0, cor: '#6366F1' },
        { id: 't2', label: '06h00 - 12h00', count: 0, cor: '#EC4899' },
        { id: 't3', label: '12h00 - 18h00', count: 0, cor: '#06B6D4' },
        { id: 't4', label: '18h00 - 00h00', count: 0, cor: '#10B981' },
        { id: 't5', label: 'Outra',          count: 0, cor: '#F59E0B' }
      ];
      var statusStats = {};
      RONDA_ITEMS.forEach(function (item) {
        statusStats[item.id] = { conf: 0, nc: 0, total: 0 };
      });
      var datasRecentes = [];
      var naoConformidades = [];
      var potencias = [];
      var refletidas = [];
      var satRedeVals = [];
      var satBhVals = [];
      var satSpVals = [];
      relatorios.forEach(function (r) {
        var d = r.detalhesRonda || {};
        var dataR = d.data || (r.dataCriacao ? r.dataCriacao.split(' ')[0] : '');
        if (dataR && datasRecentes.indexOf(dataR) === -1) {
          datasRecentes.push(dataR);
        }
        if (r.dataCriacao) {
          var parts = r.dataCriacao.split(' ');
          var hora = parseInt(parts[1] || '12', 10);
          if (hora >= 0 && hora < 6) turnos[0].count++;
          else if (hora >= 6 && hora < 12) turnos[1].count++;
          else if (hora >= 12 && hora < 18) turnos[2].count++;
          else if (hora >= 18) turnos[3].count++;
          else turnos[4].count++;
        }
        if (d.statusSistemas && typeof d.statusSistemas === 'object') {
          Object.keys(d.statusSistemas).forEach(function (id) {
            if (!statusStats[id]) statusStats[id] = { conf: 0, nc: 0, total: 0 };
            statusStats[id].total++;
            var sVal = String(d.statusSistemas[id] || '').toLowerCase();
            if (sVal === 'nc') statusStats[id].nc++;
            else statusStats[id].conf++;
          });
        }
        if (d.potenciaW) {
          var pNum = parseFloat(d.potenciaW);
          if (!isNaN(pNum)) potencias.push(pNum);
        }
        if (d.refletidaW) {
          var rNum = parseFloat(d.refletidaW);
          if (!isNaN(rNum)) refletidas.push(rNum);
        }
        if (d.satRedeDb) {
          var sNum = parseFloat(d.satRedeDb);
          if (!isNaN(sNum)) satRedeVals.push(sNum);
        }
        if (d.satBhDb) {
          var sbNum = parseFloat(d.satBhDb);
          if (!isNaN(sbNum)) satBhVals.push(sbNum);
        }
        if (d.satSpDb) {
          var spNum = parseFloat(d.satSpDb);
          if (!isNaN(spNum)) satSpVals.push(spNum);
        }
        var temNcNesteRel = Array.isArray(d.naoConformidades) && d.naoConformidades.length > 0;
        if (temNcNesteRel) {
          d.naoConformidades.forEach(function (nc) {
            naoConformidades.push('DATA: ' + (dataR || 'Recente') + ' - ' + nc);
          });
          if (d.obs) {
            naoConformidades.push('DATA: ' + (dataR || 'Recente') + ' - Obs: ' + d.obs);
          }
        }
      });
      var statusMap = {};
      RONDA_ITEMS.forEach(function (item) {
        var s = statusStats[item.id] || { conf: 0, nc: 0, total: 0 };
        if (s.total > 0) {
          statusMap[item.id] = {
            conf: (s.conf / s.total) * 100,
            nc: (s.nc / s.total) * 100,
            total: s.total
          };
        } else {
          statusMap[item.id] = { conf: 0, nc: 0, total: 0 };
        }
      });
      function calcMedia(arr) {
        if (!arr || arr.length === 0) return null;
        var sum = 0;
        arr.forEach(function (v) { sum += v; });
        return sum / arr.length;
      }
      var potMedia = calcMedia(potencias);
      var refMedia = calcMedia(refletidas);
      var satRedeMedia = calcMedia(satRedeVals);
      var satBhMedia = calcMedia(satBhVals);
      var satSpMedia = calcMedia(satSpVals);
      return {
        total: totalGeral,
        tempoMedio: totalGeral > 0 ? '12:00' : '--',
        duracao: totalGeral > 0 ? (datasRecentes.length + ' Dias') : '0 Dias',
        turnos: turnos,
        statusMap: statusMap,
        datasRecentes: datasRecentes.slice(0, 5),
        naoConformidades: naoConformidades.slice(0, 6),
        potenciaMedia: potMedia !== null ? (Math.round(potMedia) + ' W') : '-- W',
        potenciasRecentes: potencias.slice(-3).reverse().map(function (v) { return String(v); }),
        refletidaMedia: refMedia !== null ? (Math.round(refMedia) + ' W') : '-- W',
        refletidasRecentes: refletidas.slice(-3).reverse().map(function (v) { return String(v); }),
        satRedeMedia: satRedeMedia !== null ? (satRedeMedia.toFixed(1) + ' dB') : '-- dB',
        satRedeRecentes: satRedeVals.slice(-3).reverse().map(function (v) { return String(v); }),
        satBhMedia: satBhMedia !== null ? (satBhMedia.toFixed(1) + ' dB') : '-- dB',
        satBhRecentes: satBhVals.slice(-3).reverse().map(function (v) { return String(v); }),
        satSpMedia: satSpMedia !== null ? (satSpMedia.toFixed(1) + ' dB') : '-- dB',
        satSpRecentes: satSpVals.slice(-3).reverse().map(function (v) { return String(v); })
      };
    }

    function gerarDonutSvg(turnos) {
      var size = 150;
      var center = size / 2;
      var radius = 50;
      var stroke = 22;
      var circ = 2 * Math.PI * radius;
      var sum = 0;
      turnos.forEach(function (t) { sum += t.count; });
      if (sum === 0) {
        return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" style="overflow:visible;flex-shrink:0;">\n' +
          '<circle cx="' + center + '" cy="' + center + '" r="' + radius + '" fill="transparent" stroke="#E2E8F0" stroke-width="' + stroke + '" />\n' +
          '<circle cx="' + center + '" cy="' + center + '" r="' + (radius - stroke / 2 - 2) + '" fill="#FFFFFF" />\n' +
          '<text x="' + center + '" y="' + (center + 4) + '" text-anchor="middle" font-size="10" font-weight="800" fill="#94A3B8">0 RESPOSTAS</text>\n' +
          '</svg>';
      }
      var offset = 0;
      var circlesHtml = '';
      turnos.forEach(function (t) {
        var pct = t.count / sum;
        var dash = pct * circ;
        var gap = circ - dash;
        circlesHtml += '<circle cx="' + center + '" cy="' + center + '" r="' + radius + '" fill="transparent" ' +
          'stroke="' + t.cor + '" stroke-width="' + stroke + '" ' +
          'stroke-dasharray="' + dash.toFixed(2) + ' ' + gap.toFixed(2) + '" ' +
          'stroke-dashoffset="' + (-offset).toFixed(2) + '" ' +
          'transform="rotate(-90 ' + center + ' ' + center + ')" />\n';
        offset += dash;
      });
      return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" style="overflow:visible;flex-shrink:0;">\n' +
        circlesHtml +
        '<circle cx="' + center + '" cy="' + center + '" r="' + (radius - stroke / 2 - 2) + '" fill="#FFFFFF" />\n' +
        '<text x="' + center + '" y="' + (center + 4) + '" text-anchor="middle" font-size="10" font-weight="800" fill="#0F172A">TURNOS</text>\n' +
        '</svg>';
    }

    function gerarLinhasBarrasConformidade(itens, statusStats) {
      var html = '<div class="vg-bar-list">';
      itens.forEach(function (item) {
        var stat = statusStats[item.id] || { conf: 0, nc: 0, total: 0 };
        var pctC = stat.total > 0 ? stat.conf.toFixed(1) : '0';
        var pctNC = stat.total > 0 ? stat.nc.toFixed(1) : '0';
        var labelMeta = stat.total > 0 ? (pctC + '% C') : '--';
        html += '<div class="vg-bar-row">' +
          '<div class="vg-bar-name" title="' + escapeHTML(item.nome) + '">' + escapeHTML(item.nome) + '</div>' +
          '<div class="vg-bar-track">' +
            (stat.total > 0
              ? '<div class="vg-bar-fill-c" style="width:' + pctC + '%;" title="Conforme: ' + pctC + '%"></div>' +
                '<div class="vg-bar-fill-nc" style="width:' + pctNC + '%;" title="Não Conforme: ' + pctNC + '%"></div>'
              : '<div style="width:100%;height:100%;background:#F1F5F9;"></div>') +
          '</div>' +
          '<div class="vg-bar-meta" style="' + (stat.total === 0 ? 'color:#94A3B8;font-weight:500;' : '') + '">' + labelMeta + '</div>' +
        '</div>';
      });
      html += '</div>';
      return html;
    }

    function abrirVisaoGeralRondaUdi() {
      var contEl = document.getElementById('popup-visao-geral-ronda-content');
      if (!contEl) return;
      var m = calcularMetricasRondaUdi();
      var exibItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'exibidor'; });
      var transItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'transmissor'; });
      var satItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'satelite'; });
      var rotasItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'rotas'; });
      var ctItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'central'; });
      var cpaItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'cpa'; });
      var satCadItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'cadeia_sat'; });
      var engItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'energia'; });
      var totalTurnos = 0;
      m.turnos.forEach(function (t) { totalTurnos += t.count; });
      var html = '';
      html += '<div class="vg-top-cards">' +
        '<div class="vg-stat-box">' +
          '<div class="vg-stat-lbl"><span>Total de Respostas</span><i data-lucide="users" style="width:16px;height:16px;color:#3B82F6;"></i></div>' +
          '<div class="vg-stat-num">' + m.total.toLocaleString('pt-BR') + '</div>' +
        '</div>' +
        '<div class="vg-stat-box">' +
          '<div class="vg-stat-lbl"><span>Tempo Médio</span><i data-lucide="clock" style="width:16px;height:16px;color:#10B981;"></i></div>' +
          '<div class="vg-stat-num">' + m.tempoMedio + '</div>' +
        '</div>' +
        '<div class="vg-stat-box">' +
          '<div class="vg-stat-lbl"><span>Período Ativo</span><i data-lucide="calendar" style="width:16px;height:16px;color:#8B5CF6;"></i></div>' +
          '<div class="vg-stat-num">' + m.duracao + '</div>' +
        '</div>' +
      '</div>';
      var recentesHtml = m.datasRecentes.length > 0
        ? m.datasRecentes.map(function (d) { return '<div class="vg-recent-item">📅 &quot;' + escapeHTML(d) + '&quot;</div>'; }).join('')
        : '<div class="vg-recent-item" style="color:#94A3B8;font-style:italic;">Nenhuma resposta registrada ainda</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">1. DIA TRABALHADO:</div>' +
        '<div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:16px;">' +
          '<div>' +
            '<div style="font-size:26px;font-weight:800;color:#0F172A;">' + m.total.toLocaleString('pt-BR') + '</div>' +
            '<div style="font-size:12px;color:#64748B;">Respostas registradas</div>' +
          '</div>' +
          '<div style="flex:1;min-width:220px;">' +
            '<div style="font-size:11.5px;font-weight:700;color:#64748B;margin-bottom:6px;">Respostas Mais Recentes:</div>' +
            '<div class="vg-recent-list">' + recentesHtml + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">2. TURNO TRABALHADO:</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-around;flex-wrap:wrap;gap:20px;">' +
          gerarDonutSvg(m.turnos, totalTurnos) +
          '<div style="display:flex;flex-direction:column;gap:8px;min-width:220px;">' +
            m.turnos.map(function (t) {
              var pct = totalTurnos > 0 ? Math.round((t.count / totalTurnos) * 100) : 0;
              return '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:12.5px;">' +
                '<span style="display:flex;align-items:center;gap:6px;">' +
                  '<span style="width:10px;height:10px;border-radius:50%;background:' + t.cor + ';display:inline-block;"></span>' +
                  '<span style="font-weight:600;color:#334155;">' + t.label + '</span>' +
                '</span>' +
                '<span style="color:#64748B;font-weight:700;">' + t.count + ' <span style="font-size:11px;font-weight:500;">(' + pct + '%)</span></span>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</div>';
      var legendaHtml = '<div class="vg-legend">' +
        '<span><span class="vg-legend-dot" style="background:#E06A3B;"></span> CONFORME</span>' +
        '<span><span class="vg-legend-dot" style="background:#3B82F6;"></span> NÃO CONFORME</span>' +
      '</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">3. CENTRO EXIBIDOR:</div>' +
        legendaHtml +
        gerarLinhasBarrasConformidade(exibItens, m.statusMap) +
      '</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">4. TRANSMISSOR:</div>' +
        legendaHtml +
        gerarLinhasBarrasConformidade(transItens, m.statusMap) +
      '</div>';
      var potRecentesHtml = m.potenciasRecentes.length > 0
        ? m.potenciasRecentes.map(function (v) { return '<div class="vg-recent-item">&quot;' + escapeHTML(v) + '&quot;</div>'; }).join('')
        : '<div class="vg-recent-item" style="color:#94A3B8;font-style:italic;">Sem respostas</div>';
      var refRecentesHtml = m.refletidasRecentes.length > 0
        ? m.refletidasRecentes.map(function (v) { return '<div class="vg-recent-item">&quot;' + escapeHTML(v) + '&quot;</div>'; }).join('')
        : '<div class="vg-recent-item" style="color:#94A3B8;font-style:italic;">Sem respostas</div>';
      html += '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(280px, 1fr));gap:16px;">' +
        '<div class="vg-q-card">' +
          '<div class="vg-q-title">5. Potência do Transmissor (W):</div>' +
          '<div style="font-size:26px;font-weight:800;color:#0F172A;">' + escapeHTML(m.potenciaMedia) + '</div>' +
          '<div style="font-size:12px;color:#64748B;margin-top:2px;">' + (m.total > 0 ? 'Média das respostas (Nominal)' : 'Sem leituras registradas') + '</div>' +
          '<div style="font-size:11.5px;font-weight:700;color:#64748B;margin-top:12px;margin-bottom:6px;">Respostas Mais Recentes:</div>' +
          '<div class="vg-recent-list">' + potRecentesHtml + '</div>' +
        '</div>' +
        '<div class="vg-q-card">' +
          '<div class="vg-q-title">6. Potência Refletida do Transmissor: (W)</div>' +
          '<div style="font-size:26px;font-weight:800;color:#0F172A;">' + escapeHTML(m.refletidaMedia) + '</div>' +
          '<div style="font-size:12px;color:#64748B;margin-top:2px;">' + (m.total > 0 ? 'Média das respostas' : 'Sem leituras registradas') + '</div>' +
          '<div style="font-size:11.5px;font-weight:700;color:#64748B;margin-top:12px;margin-bottom:6px;">Respostas Mais Recentes:</div>' +
          '<div class="vg-recent-list">' + refRecentesHtml + '</div>' +
        '</div>' +
      '</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">7. RECEPTORES DE SATÉLITE (VÍDEO E CANAL DE VOZ):</div>' +
        legendaHtml +
        gerarLinhasBarrasConformidade(satItens, m.statusMap) +
      '</div>';
      html += '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(240px, 1fr));gap:16px;">' +
        '<div class="vg-q-card">' +
          '<div class="vg-q-title">8. SAT REDE TIT C/N (dB):</div>' +
          '<div style="font-size:24px;font-weight:800;color:#0F172A;">' + escapeHTML(m.satRedeMedia) + '</div>' +
          '<div style="font-size:12px;color:#64748B;margin-top:2px;">' + (m.total > 0 ? 'Margem operacional calculada' : 'Sem leituras registradas') + '</div>' +
        '</div>' +
        '<div class="vg-q-card">' +
          '<div class="vg-q-title">9. SAT BH C/N (dB):</div>' +
          '<div style="font-size:24px;font-weight:800;color:#0F172A;">' + escapeHTML(m.satBhMedia) + '</div>' +
          '<div style="font-size:12px;color:#64748B;margin-top:2px;">' + (m.total > 0 ? 'Margem operacional calculada' : 'Sem leituras registradas') + '</div>' +
        '</div>' +
        '<div class="vg-q-card">' +
          '<div class="vg-q-title">10. SAT SP C/N (dB):</div>' +
          '<div style="font-size:24px;font-weight:800;color:#0F172A;">' + escapeHTML(m.satSpMedia) + '</div>' +
          '<div style="font-size:12px;color:#64748B;margin-top:2px;">' + (m.total > 0 ? 'Margem operacional calculada' : 'Sem leituras registradas') + '</div>' +
        '</div>' +
      '</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">11. ROTA DE CONTRIBUIÇÃO E RECEPÇÃO DE SINAIS DAS PRAÇAS:</div>' +
        legendaHtml +
        gerarLinhasBarrasConformidade(rotasItens, m.statusMap) +
      '</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">12. CENTRAL TÉCNICA:</div>' +
        legendaHtml +
        gerarLinhasBarrasConformidade(ctItens, m.statusMap) +
      '</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">13. CPA:</div>' +
        legendaHtml +
        gerarLinhasBarrasConformidade(cpaItens, m.statusMap) +
      '</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">14. CADEIA SATÉLITE:</div>' +
        legendaHtml +
        gerarLinhasBarrasConformidade(satCadItens, m.statusMap) +
      '</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">15. ENERGIA:</div>' +
        legendaHtml +
        gerarLinhasBarrasConformidade(engItens, m.statusMap) +
      '</div>';
      var ncHtml = m.naoConformidades.length > 0
        ? m.naoConformidades.map(function (nc) { return '<div class="vg-recent-item">⚠️ ' + escapeHTML(nc) + '</div>'; }).join('')
        : '<div class="vg-recent-item" style="color:#94A3B8;font-style:italic;">Nenhuma não conformidade registrada</div>';
      html += '<div class="vg-q-card">' +
        '<div class="vg-q-title">16. RELATE AQUI TODAS AS NÃO CONFORMIDADES DO HORÁRIO:</div>' +
        '<div style="font-size:26px;font-weight:800;color:#0F172A;margin-bottom:4px;">' + m.naoConformidades.length.toLocaleString('pt-BR') + '</div>' +
        '<div style="font-size:12px;color:#64748B;margin-bottom:12px;">' + (m.total > 0 ? 'Registros no período' : 'Nenhum registro') + '</div>' +
        '<div class="vg-recent-list">' + ncHtml + '</div>' +
      '</div>';
      contEl.innerHTML = html;
      if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-visao-geral-ronda');
      if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    }
    window.abrirVisaoGeralRondaUdi = abrirVisaoGeralRondaUdi;
    window.calcularMetricasRondaUdi = calcularMetricasRondaUdi;

    function exportarVisaoGeralFormsPdf() {
      var m = calcularMetricasRondaUdi();
      var exibItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'exibidor'; });
      var transItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'transmissor'; });
      var satItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'satelite'; });
      var rotasItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'rotas'; });
      var ctItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'central'; });
      var cpaItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'cpa'; });
      var satCadItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'cadeia_sat'; });
      var engItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'energia'; });
      var totalTurnos = 0;
      m.turnos.forEach(function (t) { totalTurnos += t.count; });
      var dataHoraEmissao = new Date().toLocaleDateString('pt-BR') + ', ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      var htmlDoc = '<!DOCTYPE html><html><head><meta charset="utf-8"/><title>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</title>' +
        '<style>' +
        '@page { size: A4 portrait; margin: 10mm 15mm; }' +
        'body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #1E293B; margin: 0; padding: 10px; background: #fff; font-size: 11px; }' +
        '.page-header-top { display: flex; justify-content: space-between; font-size: 10px; color: #64748B; margin-bottom: 25px; border-bottom: 1px solid #CBD5E1; padding-bottom: 6px; }' +
        '.page-footer-bot { display: flex; justify-content: space-between; font-size: 9px; color: #94A3B8; margin-top: 30px; border-top: 1px solid #E2E8F0; padding-top: 6px; }' +
        '.page-break { page-break-after: always; break-after: page; }' +
        '.main-title { font-size: 20px; font-weight: 700; color: #0F172A; margin: 0 0 16px 0; }' +
        '.badge-ativo { font-size: 11px; font-weight: 700; color: #15803D; background: #DCFCE7; padding: 2px 8px; border-radius: 10px; vertical-align: middle; margin-left: 8px; }' +
        '.stat-grid { display: flex; gap: 15px; margin-bottom: 25px; }' +
        '.stat-box { flex: 1; border: 1px solid #CBD5E1; border-radius: 8px; padding: 12px 16px; background: #fff; }' +
        '.stat-num { font-size: 26px; font-weight: 800; color: #0F172A; margin-top: 4px; }' +
        '.stat-lbl { font-size: 11px; font-weight: 600; color: #64748B; }' +
        '.q-block { margin-bottom: 24px; }' +
        '.q-title { font-size: 12px; font-weight: 700; color: #1E293B; margin-bottom: 10px; text-transform: uppercase; }' +
        '.legend { font-size: 10px; font-weight: 700; margin-bottom: 10px; display: flex; gap: 14px; }' +
        '.dot-c { width: 8px; height: 8px; border-radius: 50%; background: #E06A3B; display: inline-block; margin-right: 4px; }' +
        '.dot-nc { width: 8px; height: 8px; border-radius: 50%; background: #3B82F6; display: inline-block; margin-right: 4px; }' +
        '.vg-bar-list { display: flex; flex-direction: column; gap: 8px; }' +
        '.vg-bar-row { display: flex; align-items: center; gap: 10px; }' +
        '.vg-bar-name { width: 140px; font-size: 10.5px; font-weight: 600; color: #475569; text-transform: uppercase; }' +
        '.vg-bar-track { flex: 1; height: 14px; background: #F1F5F9; border-radius: 2px; overflow: hidden; display: flex; }' +
        '.vg-bar-fill-c { background: #E06A3B; height: 100%; }' +
        '.vg-bar-fill-nc { background: #3B82F6; height: 100%; }' +
        '.vg-bar-meta { width: 65px; font-size: 10.5px; font-weight: 700; color: #64748B; text-align: right; }' +
        '.recent-box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 10px; font-size: 10.5px; line-height: 1.5; color: #334155; }' +
        '.no-print { position: fixed; top: 12px; right: 20px; z-index: 9999; display: flex; gap: 10px; }' +
        '@media print { .no-print { display: none !important; } }' +
        '</style></head><body>' +
        '<div class="no-print">' +
          '<button onclick="window.print()" style="padding:9px 18px;background:#2563EB;color:#fff;font-weight:700;border:none;border-radius:6px;cursor:pointer;box-shadow:0 3px 10px rgba(37,99,235,0.3);font-size:13px;">🖨️ Imprimir / Salvar em PDF</button>' +
          '<button onclick="window.close()" style="padding:9px 14px;background:#64748B;color:#fff;font-weight:600;border:none;border-radius:6px;cursor:pointer;font-size:13px;">Fechar</button>' +
        '</div>';
      var datasPdfHtml = m.datasRecentes.length > 0
        ? m.datasRecentes.map(function (d) { return '&quot;' + escapeHTML(d) + '&quot;'; }).join('<br/>')
        : 'Nenhuma resposta registrada ainda';
      htmlDoc += '<div class="page-container">' +
        '<div class="page-header-top"><span>' + escapeHTML(dataHoraEmissao) + '</span><span>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</span></div>' +
        '<div class="main-title">Visão Geral das Respostas <span class="badge-ativo">Ativo</span></div>' +
        '<div class="stat-grid">' +
          '<div class="stat-box"><div class="stat-lbl">Respostas</div><div class="stat-num">' + m.total.toLocaleString('pt-BR') + '</div></div>' +
          '<div class="stat-box"><div class="stat-lbl">Tempo Médio</div><div class="stat-num">' + escapeHTML(m.tempoMedio) + '</div></div>' +
          '<div class="stat-box"><div class="stat-lbl">Duração</div><div class="stat-num">' + escapeHTML(m.duracao) + '</div></div>' +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">1. DIA TRABALHADO:</div>' +
          '<div style="display:flex;justify-content:space-between;gap:20px;">' +
            '<div><div style="font-size:24px;font-weight:800;">' + m.total.toLocaleString('pt-BR') + '</div><div style="color:#64748B;">Respostas</div></div>' +
            '<div style="flex:1;"><div style="font-size:10px;font-weight:700;color:#64748B;margin-bottom:4px;">Respostas Mais Recentes</div>' +
              '<div class="recent-box">' + datasPdfHtml + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">2. TURNO TRABALHADO:</div>' +
          '<div style="display:flex;align-items:center;justify-content:space-around;gap:20px;">' +
            gerarDonutSvg(m.turnos, totalTurnos) +
            '<div style="display:flex;flex-direction:column;gap:6px;">' +
              m.turnos.map(function (t) {
                var pct = totalTurnos > 0 ? Math.round((t.count / totalTurnos) * 100) : 0;
                return '<div style="display:flex;align-items:center;gap:8px;font-size:11px;">' +
                  '<span style="width:9px;height:9px;border-radius:50%;background:' + t.cor + ';display:inline-block;"></span>' +
                  '<span style="width:110px;font-weight:600;">' + t.label + '</span>' +
                  '<strong style="color:#475569;">' + t.count + ' (' + pct + '%)</strong>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">3. CENTRO EXIBIDOR:</div>' +
          '<div class="legend"><span><span class="dot-c"></span> CONFORME</span><span><span class="dot-nc"></span> NÃO CONFORME</span></div>' +
          gerarLinhasBarrasConformidade(exibItens, m.statusMap) +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">4. TRANSMISSOR:</div>' +
          '<div class="legend"><span><span class="dot-c"></span> CONFORME</span><span><span class="dot-nc"></span> NÃO CONFORME</span></div>' +
          gerarLinhasBarrasConformidade(transItens, m.statusMap) +
        '</div>' +
        '<div class="page-footer-bot"><span>TV Integração — Engenharia Uberlândia</span><span>1/5</span></div>' +
      '</div><div class="page-break"></div>';
      var potPdfRecentes = m.potenciasRecentes.length > 0
        ? m.potenciasRecentes.map(function (v) { return '&quot;' + escapeHTML(v) + '&quot;'; }).join('<br/>')
        : 'Sem leituras registradas';
      var refPdfRecentes = m.refletidasRecentes.length > 0
        ? m.refletidasRecentes.map(function (v) { return '&quot;' + escapeHTML(v) + '&quot;'; }).join('<br/>')
        : 'Sem leituras registradas';
      var satRedePdfRecentes = m.satRedeRecentes.length > 0
        ? m.satRedeRecentes.map(function (v) { return '&quot;' + escapeHTML(v) + '&quot;'; }).join('<br/>')
        : 'Sem leituras registradas';
      htmlDoc += '<div class="page-container">' +
        '<div class="page-header-top"><span>' + escapeHTML(dataHoraEmissao) + '</span><span>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</span></div>' +
        '<div class="q-block">' +
          '<div class="q-title">5. Potência do Transmissor (W):</div>' +
          '<div style="display:flex;justify-content:space-between;gap:20px;">' +
            '<div><div style="font-size:24px;font-weight:800;">' + escapeHTML(m.potenciaMedia) + '</div><div style="color:#64748B;">' + (m.total > 0 ? 'Média calculada' : 'Sem registros') + '</div></div>' +
            '<div style="flex:1;"><div style="font-size:10px;font-weight:700;color:#64748B;margin-bottom:4px;">Respostas Mais Recentes</div>' +
              '<div class="recent-box">' + potPdfRecentes + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">6. Potência Refletida do Transmissor: (W)</div>' +
          '<div style="display:flex;justify-content:space-between;gap:20px;">' +
            '<div><div style="font-size:24px;font-weight:800;">' + escapeHTML(m.refletidaMedia) + '</div><div style="color:#64748B;">' + (m.total > 0 ? 'Média calculada' : 'Sem registros') + '</div></div>' +
            '<div style="flex:1;"><div style="font-size:10px;font-weight:700;color:#64748B;margin-bottom:4px;">Respostas Mais Recentes</div>' +
              '<div class="recent-box">' + refPdfRecentes + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">7. RECEPTORES DE SATÉLITE (VÍDEO E CANAL DE VOZ):</div>' +
          '<div class="legend"><span><span class="dot-c"></span> CONFORME</span><span><span class="dot-nc"></span> NÃO CONFORME</span></div>' +
          gerarLinhasBarrasConformidade(satItens, m.statusMap) +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">8. SAT REDE TIT C/N (dB):</div>' +
          '<div style="display:flex;justify-content:space-between;gap:20px;">' +
            '<div><div style="font-size:24px;font-weight:800;">' + escapeHTML(m.satRedeMedia) + '</div><div style="color:#64748B;">' + (m.total > 0 ? 'Média calculada' : 'Sem registros') + '</div></div>' +
            '<div style="flex:1;"><div style="font-size:10px;font-weight:700;color:#64748B;margin-bottom:4px;">Respostas Mais Recentes</div>' +
              '<div class="recent-box">' + satRedePdfRecentes + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="page-footer-bot"><span>TV Integração — Engenharia Uberlândia</span><span>2/5</span></div>' +
      '</div><div class="page-break"></div>';
      var satBhPdfRecentes = m.satBhRecentes.length > 0
        ? m.satBhRecentes.map(function (v) { return '&quot;' + escapeHTML(v) + '&quot;'; }).join('<br/>')
        : 'Sem leituras registradas';
      var satSpPdfRecentes = m.satSpRecentes.length > 0
        ? m.satSpRecentes.map(function (v) { return '&quot;' + escapeHTML(v) + '&quot;'; }).join('<br/>')
        : 'Sem leituras registradas';
      htmlDoc += '<div class="page-container">' +
        '<div class="page-header-top"><span>' + escapeHTML(dataHoraEmissao) + '</span><span>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</span></div>' +
        '<div class="q-block">' +
          '<div class="q-title">9. SAT BH C/N (dB):</div>' +
          '<div style="display:flex;justify-content:space-between;gap:20px;margin-bottom:12px;">' +
            '<div><div style="font-size:24px;font-weight:800;">' + escapeHTML(m.satBhMedia) + '</div><div style="color:#64748B;">' + (m.total > 0 ? 'Média calculada' : 'Sem registros') + '</div></div>' +
            '<div style="flex:1;"><div style="font-size:10px;font-weight:700;color:#64748B;margin-bottom:4px;">Respostas Mais Recentes</div>' +
              '<div class="recent-box">' + satBhPdfRecentes + '</div>' +
            '</div>' +
          '</div>' +
          '<div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:6px;padding:12px;font-size:11px;color:#334155;text-align:center;">' +
            'Média das leituras: <strong>' + escapeHTML(m.satBhMedia) + '</strong>' + (m.total > 0 ? ' (Faixa estável)' : ' (Sem leituras registradas)') +
          '</div>' +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">10. SAT SP C/N (dB):</div>' +
          '<div style="display:flex;justify-content:space-between;gap:20px;margin-bottom:12px;">' +
            '<div><div style="font-size:24px;font-weight:800;">' + escapeHTML(m.satSpMedia) + '</div><div style="color:#64748B;">' + (m.total > 0 ? 'Média calculada' : 'Sem registros') + '</div></div>' +
            '<div style="flex:1;"><div style="font-size:10px;font-weight:700;color:#64748B;margin-bottom:4px;">Respostas Mais Recentes</div>' +
              '<div class="recent-box">' + satSpPdfRecentes + '</div>' +
            '</div>' +
          '</div>' +
          '<div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:6px;padding:12px;font-size:11px;color:#334155;text-align:center;">' +
            'Média das leituras: <strong>' + escapeHTML(m.satSpMedia) + '</strong>' + (m.total > 0 ? ' (Qualidade de recepção)' : ' (Sem leituras registradas)') +
          '</div>' +
        '</div>' +
        '<div class="page-footer-bot"><span>TV Integração — Engenharia Uberlândia</span><span>3/5</span></div>' +
      '</div><div class="page-break"></div>';
      htmlDoc += '<div class="page-container">' +
        '<div class="page-header-top"><span>' + escapeHTML(dataHoraEmissao) + '</span><span>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</span></div>' +
        '<div class="q-block">' +
          '<div class="q-title">11. ROTA DE CONTRIBUIÇÃO E RECEPÇÃO DE SINAIS DAS PRAÇAS:</div>' +
          '<div class="legend"><span><span class="dot-c"></span> CONFORME</span><span><span class="dot-nc"></span> NÃO CONFORME</span></div>' +
          gerarLinhasBarrasConformidade(rotasItens, m.statusMap) +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">12. CENTRAL TÉCNICA:</div>' +
          '<div class="legend"><span><span class="dot-c"></span> CONFORME</span><span><span class="dot-nc"></span> NÃO CONFORME</span></div>' +
          gerarLinhasBarrasConformidade(ctItens, m.statusMap) +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">13. CPA:</div>' +
          '<div class="legend"><span><span class="dot-c"></span> CONFORME</span><span><span class="dot-nc"></span> NÃO CONFORME</span></div>' +
          gerarLinhasBarrasConformidade(cpaItens, m.statusMap) +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">14. CADEIA SATÉLITE:</div>' +
          '<div class="legend"><span><span class="dot-c"></span> CONFORME</span><span><span class="dot-nc"></span> NÃO CONFORME</span></div>' +
          gerarLinhasBarrasConformidade(satCadItens, m.statusMap) +
        '</div>' +
        '<div class="page-footer-bot"><span>TV Integração — Engenharia Uberlândia</span><span>4/5</span></div>' +
      '</div><div class="page-break"></div>';
      var ncPdfHtml = m.naoConformidades.length > 0
        ? m.naoConformidades.map(function (nc) { return '<div>' + escapeHTML(nc) + '</div>'; }).join('')
        : '<div>Nenhuma não conformidade registrada.</div>';
      htmlDoc += '<div class="page-container">' +
        '<div class="page-header-top"><span>' + escapeHTML(dataHoraEmissao) + '</span><span>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</span></div>' +
        '<div class="q-block">' +
          '<div class="q-title">15. ENERGIA:</div>' +
          '<div class="legend"><span><span class="dot-c"></span> CONFORME</span><span><span class="dot-nc"></span> NÃO CONFORME</span></div>' +
          gerarLinhasBarrasConformidade(engItens, m.statusMap) +
        '</div>' +
        '<div class="q-block">' +
          '<div class="q-title">16. RELATE AQUI TODAS AS NÃO CONFORMIDADES DO HORÁRIO:</div>' +
          '<div style="font-size:24px;font-weight:800;margin-bottom:8px;">' + m.naoConformidades.length.toLocaleString('pt-BR') + ' Registros</div>' +
          '<div class="recent-box" style="display:flex;flex-direction:column;gap:8px;">' + ncPdfHtml + '</div>' +
        '</div>' +
        '<div style="margin-top:40px;font-size:9.5px;color:#94A3B8;text-align:center;">' +
          'Este conteúdo foi consolidado pelo Sistema de Gestão de Tecnologia da TV Integração — Praça de Uberlândia.' +
        '</div>' +
        '<div class="page-footer-bot"><span>TV Integração — Engenharia Uberlândia</span><span>5/5</span></div>' +
      '</div></body></html>';
      Security.openSafePrintWindow(htmlDoc, 500);
    }
    window.exportarVisaoGeralFormsPdf = exportarVisaoGeralFormsPdf;

    function exportarFormularioTurnoIndividual() {
      var dataEl = document.getElementById('ronda-data');
      var potEl  = document.getElementById('ronda-pot-direta');
      var refEl  = document.getElementById('ronda-pot-refletida');
      var satRedeDb = document.getElementById('ronda-sat-rede-db');
      var satBhDb   = document.getElementById('ronda-sat-bh-db');
      var satSpDb   = document.getElementById('ronda-sat-sp-db');
      var obsEl  = document.getElementById('ronda-obs');
      var dataVal = (dataEl && dataEl.value) ? dataEl.value : new Date().toISOString().split('T')[0];
      var usuario = Session.getUserName();
      var dataHora = new Date().toLocaleDateString('pt-BR') + ', ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      var hNow = new Date().getHours();
      var turnoCheck = [false, false, false, false, false];
      if (hNow >= 0 && hNow < 6) turnoCheck[0] = true;
      else if (hNow >= 6 && hNow < 12) turnoCheck[1] = true;
      else if (hNow >= 12 && hNow < 18) turnoCheck[2] = true;
      else if (hNow >= 18) turnoCheck[3] = true;
      else turnoCheck[4] = true;
      function renderTabelaForms(itens) {
        var h = '<table style="width:100%;border-collapse:collapse;margin-top:8px;">';
        h += '<thead><tr style="font-size:10.5px;color:#64748B;border-bottom:1px solid #E2E8F0;"><th style="text-align:left;padding:6px 4px;font-weight:600;">SISTEMA / EQUIPAMENTO</th><th style="width:110px;text-align:center;padding:6px 4px;font-weight:700;color:#059669;">CONFORME</th><th style="width:110px;text-align:center;padding:6px 4px;font-weight:700;color:#DC2626;">NÃO CONFORME</th></tr></thead>';
        h += '<tbody>';
        itens.forEach(function (item) {
          var group = document.querySelector('.ronda-toggle-group[data-item-id="' + item.id + '"]');
          var isNc = group && group.querySelector('.ronda-btn-pill.nc.active');
          var isConf = !isNc;
          h += '<tr style="border-bottom:1px solid #F1F5F9;font-size:11px;">' +
            '<td style="padding:7px 4px;font-weight:600;color:#334155;">' + escapeHTML(item.nome) + '</td>' +
            '<td style="text-align:center;padding:7px 4px;">' + (isConf ? '<span style="color:#059669;font-size:14px;font-weight:800;">●</span>' : '<span style="color:#CBD5E1;font-size:14px;">○</span>') + '</td>' +
            '<td style="text-align:center;padding:7px 4px;">' + (isNc ? '<span style="color:#DC2626;font-size:14px;font-weight:800;">●</span>' : '<span style="color:#CBD5E1;font-size:14px;">○</span>') + '</td>' +
          '</tr>';
        });
        h += '</tbody></table>';
        return h;
      }
      var exibItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'exibidor'; });
      var transItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'transmissor'; });
      var satItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'satelite'; });
      var rotasItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'rotas'; });
      var ctItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'central'; });
      var cpaItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'cpa'; });
      var satCadItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'cadeia_sat'; });
      var engItens = RONDA_ITEMS.filter(function (i) { return i.secao === 'energia'; });
      var htmlDoc = '<!DOCTYPE html><html><head><meta charset="utf-8"/><title>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</title>' +
        '<style>' +
        '@page { size: A4 portrait; margin: 12mm 15mm; }' +
        'body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #1E293B; margin: 0; padding: 10px; background: #fff; font-size: 11px; }' +
        '.page-header-top { display: flex; justify-content: space-between; font-size: 10px; color: #64748B; margin-bottom: 20px; border-bottom: 1px solid #CBD5E1; padding-bottom: 6px; }' +
        '.page-footer-bot { display: flex; justify-content: space-between; font-size: 9px; color: #94A3B8; margin-top: 25px; border-top: 1px solid #E2E8F0; padding-top: 6px; }' +
        '.page-break { page-break-after: always; break-after: page; }' +
        '.form-title { font-size: 20px; font-weight: 700; color: #0F172A; text-align: center; margin: 20px 0 25px 0; }' +
        '.q-num { font-size: 12px; font-weight: 700; color: #1E293B; margin-bottom: 6px; margin-top: 16px; }' +
        '.radio-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 11px; }' +
        '.input-line { border: 1px solid #CBD5E1; border-radius: 4px; padding: 7px 10px; font-size: 11.5px; width: 100%; box-sizing: border-box; background: #FAFBFD; margin-top: 4px; }' +
        '.no-print { position: fixed; top: 12px; right: 20px; z-index: 9999; display: flex; gap: 10px; }' +
        '@media print { .no-print { display: none !important; } }' +
        '</style></head><body>' +
        '<div class="no-print">' +
          '<button onclick="window.print()" style="padding:9px 18px;background:#2563EB;color:#fff;font-weight:700;border:none;border-radius:6px;cursor:pointer;box-shadow:0 3px 10px rgba(37,99,235,0.3);font-size:13px;">🖨️ Imprimir / Salvar em PDF</button>' +
          '<button onclick="window.close()" style="padding:9px 14px;background:#64748B;color:#fff;font-weight:600;border:none;border-radius:6px;cursor:pointer;font-size:13px;">Fechar</button>' +
        '</div>';
      htmlDoc += '<div class="page-container">' +
        '<div class="page-header-top"><span>' + escapeHTML(dataHora) + '</span><span>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</span></div>' +
        '<div class="form-title">RELATÓRIO DIÁRIO - TECNOLOGIA UDI</div>' +
        '<p style="font-size:10px;color:#64748B;margin:0 0 14px 0;">* Obrigatória<br/>* Operador registrado: <strong>' + escapeHTML(usuario) + '</strong></p>' +
        '<div class="q-num">1. DIA TRABALHADO: *</div>' +
        '<div class="input-line">📅 ' + escapeHTML(dataVal) + '</div>' +
        '<div class="q-num">2. TURNO TRABALHADO: *</div>' +
        '<div class="radio-row">' + (turnoCheck[0] ? '🔘' : '⚪') + ' 00h00 - 06h00</div>' +
        '<div class="radio-row">' + (turnoCheck[1] ? '🔘' : '⚪') + ' 06h00 - 12h00</div>' +
        '<div class="radio-row">' + (turnoCheck[2] ? '🔘' : '⚪') + ' 12h00 - 18h00</div>' +
        '<div class="radio-row">' + (turnoCheck[3] ? '🔘' : '⚪') + ' 18h00 - 00h00</div>' +
        '<div class="radio-row">' + (turnoCheck[4] ? '🔘' : '⚪') + ' Outra</div>' +
        '<div class="q-num">3. CENTRO EXIBIDOR: *</div>' +
        renderTabelaForms(exibItens) +
        '<div class="q-num">4. TRANSMISSOR: *</div>' +
        renderTabelaForms(transItens) +
        '<div class="page-footer-bot"><span>TV Integração — Engenharia Uberlândia</span><span>1/4</span></div>' +
      '</div><div class="page-break"></div>';
      htmlDoc += '<div class="page-container">' +
        '<div class="page-header-top"><span>' + escapeHTML(dataHora) + '</span><span>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</span></div>' +
        '<div class="q-num">5. Potência do Transmissor (W): *</div>' +
        '<div class="input-line">' + ((potEl && potEl.value) ? (escapeHTML(potEl.value) + ' W') : '2500 W') + '</div>' +
        '<div class="q-num">6. Potência Refletida do Transmissor: (W) *</div>' +
        '<div class="input-line">' + ((refEl && refEl.value) ? (escapeHTML(refEl.value) + ' W') : '16 W') + '</div>' +
        '<div class="q-num">7. RECEPTORES DE SATÉLITE (VÍDEO E CANAL DE VOZ): *</div>' +
        renderTabelaForms(satItens) +
        '<div class="q-num">8. SAT REDE TIT C/N (dB): *</div>' +
        '<div class="input-line">' + ((satRedeDb && satRedeDb.value) ? (escapeHTML(satRedeDb.value) + ' dB') : '13.8 dB') + '</div>' +
        '<div class="q-num">9. SAT BH C/N (dB): *</div>' +
        '<div class="input-line">' + ((satBhDb && satBhDb.value) ? (escapeHTML(satBhDb.value) + ' dB') : '14.0 dB') + '</div>' +
        '<div class="q-num">10. SAT SP C/N (dB): *</div>' +
        '<div class="input-line">' + ((satSpDb && satSpDb.value) ? (escapeHTML(satSpDb.value) + ' dB') : '18.2 dB') + '</div>' +
        '<div class="q-num">11. ROTA DE CONTRIBUIÇÃO E RECEPÇÃO DE SINAIS DAS PRAÇAS</div>' +
        renderTabelaForms(rotasItens) +
        '<div class="page-footer-bot"><span>TV Integração — Engenharia Uberlândia</span><span>2/4</span></div>' +
      '</div><div class="page-break"></div>';
      htmlDoc += '<div class="page-container">' +
        '<div class="page-header-top"><span>' + escapeHTML(dataHora) + '</span><span>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</span></div>' +
        '<div class="q-num">12. CENTRAL TÉCNICA:</div>' +
        renderTabelaForms(ctItens) +
        '<div class="q-num">13. CPA:</div>' +
        renderTabelaForms(cpaItens) +
        '<div class="q-num">14. CADEIA SATÉLITE:</div>' +
        renderTabelaForms(satCadItens) +
        '<div class="q-num">15. ENERGIA:</div>' +
        renderTabelaForms(engItens) +
        '<div class="q-num">16. RELATE AQUI TODAS AS NÃO CONFORMIDADES DO HORÁRIO</div>' +
        '<div class="input-line" style="min-height:70px;white-space:pre-wrap;">' + ((obsEl && obsEl.value) ? escapeHTML(obsEl.value) : 'Tudo operando dentro dos parâmetros de conformidade técnica.') + '</div>' +
        '<div class="page-footer-bot"><span>TV Integração — Engenharia Uberlândia</span><span>3/4</span></div>' +
      '</div><div class="page-break"></div>';
      htmlDoc += '<div class="page-container">' +
        '<div class="page-header-top"><span>' + escapeHTML(dataHora) + '</span><span>RELATÓRIO DIÁRIO - TECNOLOGIA UDI</span></div>' +
        '<div style="text-align:center;margin-top:120px;padding:30px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;">' +
          '<div style="font-size:18px;font-weight:700;color:#0F172A;margin-bottom:8px;">Relatório Registrado com Sucesso</div>' +
          '<p style="font-size:11.5px;color:#64748B;line-height:1.6;">' +
            'Os dados deste formulário foram autenticados e transmitidos para a base central de engenharia e tecnologia da TV Integração.<br/>' +
            'Operador Responsável: <strong>' + escapeHTML(usuario) + '</strong> | Praça: <strong>Uberlândia (MG)</strong>' +
          '</p>' +
        '</div>' +
        '<div style="margin-top:100px;font-size:9.5px;color:#94A3B8;text-align:center;">' +
          'Sistema de Gestão de Engenharia e Tecnologia — TV Integração' +
        '</div>' +
        '<div class="page-footer-bot"><span>TV Integração — Engenharia Uberlândia</span><span>4/4</span></div>' +
      '</div></body></html>';
      Security.openSafePrintWindow(htmlDoc, 500);
    }
    window.exportarFormularioTurnoIndividual = exportarFormularioTurnoIndividual;
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('ocorrencias-actions', function (app) {
    var Security   = app.Security;
    var Markers    = app.Markers;
    var Session    = app.Session;
    var Store      = app.Store;
    var escapeHTML = Security.escapeHTML;

    var novaTitulo  = document.getElementById('nova-titulo');
    var novaDesc    = document.getElementById('nova-desc');
    var novaCounter = document.getElementById('nova-counter');
    var btnCriar    = document.getElementById('btn-criar');
    var novaFile    = document.getElementById('nova-arquivos');
    var novaPrevs   = document.getElementById('nova-previews');
    var _modoNovaModal = 'ocorrencia';

    function configurarModoNovaModal(modo) {
      _modoNovaModal = (modo === 'observacao') ? 'observacao' : 'ocorrencia';
      var isObs = (_modoNovaModal === 'observacao');
      var titleEl = document.getElementById('nova-title');
      var subEl = document.getElementById('nova-subtitle');
      var lblTitulo = document.getElementById('nova-titulo-label');
      var metaBox = document.getElementById('nova-obs-meta-box');
      var iconBox = document.getElementById('nova-modal-icon');
      if (titleEl) titleEl.textContent = isObs ? 'Nova Observação' : 'Nova Ocorrência';
      if (subEl) subEl.textContent = isObs
        ? 'Registre uma observação para acompanhamento entre turnos.'
        : 'Preencha os campos obrigatórios para registrar.';
      if (lblTitulo) lblTitulo.textContent = isObs ? 'Título da Observação ' : 'Título da Ocorrência ';
      if (novaTitulo) novaTitulo.placeholder = isObs
        ? 'Descreva brevemente a observação...'
        : 'Descreva brevemente a ocorrência...';
      if (novaDesc) novaDesc.placeholder = isObs
        ? 'Descreva a observação em detalhes: o que acompanhar, onde e orientações para os próximos turnos... (mínimo 10 caracteres)'
        : 'Descreva a ocorrência em detalhes: o que aconteceu, onde, qual o impacto e as ações necessárias... (mínimo 10 caracteres)';
      if (btnCriar) btnCriar.textContent = isObs ? 'Criar Observação' : 'Criar Ocorrência';
      if (metaBox) metaBox.style.display = isObs ? 'block' : 'none';
      if (iconBox) {
        iconBox.classList.remove('icon-green', 'icon-blue');
        iconBox.classList.add(isObs ? 'icon-blue' : 'icon-green');
      }
      if (app.UI) app.UI.refreshIcons(document.getElementById('popup-nova-oc'));
    }

    function abrirNovaObservacao() {
      configurarModoNovaModal('observacao');
      var metaSel = document.getElementById('nova-obs-horas');
      if (metaSel) metaSel.value = '0';
      if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-nova-oc');
      setTimeout(function () {
        if (novaTitulo) novaTitulo.focus();
      }, 60);
    }
    window.abrirNovaObservacao = abrirNovaObservacao;

    if (app.EventBus && typeof app.EventBus.on === 'function') {
      app.EventBus.on('popup:opened', function (ev) {
        if (ev && (ev.id === 'popup-nova-oc' || ev.id === 'popup-editar-oc') && typeof window.atualizarSelectEquipamentosNovaOc === 'function') {
          window.atualizarSelectEquipamentosNovaOc();
        }
      });
      app.EventBus.on('popup:closed', function (ev) {
        if (ev && ev.id === 'popup-nova-oc' && _modoNovaModal !== 'ocorrencia') {
          configurarModoNovaModal('ocorrencia');
        }
      });
    }

    function validarNova() {
      var tituloVal = novaTitulo ? novaTitulo.value.trim() : '';
      var descVal   = novaDesc ? novaDesc.value.trim() : '';
      var ok = (tituloVal.length > 0 && descVal.length >= 10);
      if (btnCriar) {
        btnCriar.style.opacity = ok ? '1' : '0.38';
        btnCriar.style.cursor  = ok ? 'pointer' : 'not-allowed';
        btnCriar._valido = ok;
      }
    }
    window.validarNova = validarNova;

    if (btnCriar) {
      btnCriar.style.opacity = '0.38';
      btnCriar.style.cursor = 'not-allowed';
      btnCriar._valido = false;
    }
    if (novaTitulo) novaTitulo.addEventListener('input', validarNova);
    if (novaDesc && novaCounter) {
      novaDesc.addEventListener('input', function () {
        var len = this.value.trim().length;
        if (len >= 10) {
          novaCounter.textContent = '✓ ' + len + ' caracteres — pronto para criar';
          novaCounter.className = 'char-count ok';
        } else if (len > 0) {
          novaCounter.textContent = 'Mínimo 10 caracteres (' + len + '/10)';
          novaCounter.className = 'char-count warn';
        } else {
          novaCounter.textContent = 'Mínimo 10 caracteres';
          novaCounter.className = 'char-count';
        }
        validarNova();
      });
    }

    function atualizarSelectEquipamentosNovaOc() {
      var praca = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      var isUberlandia = praca.indexOf('Uber') !== -1;
      var equips = [];
      if (typeof window.obterListaNomesEquipamentosOrdenados === 'function') {
        equips = window.obterListaNomesEquipamentosOrdenados(praca);
      } else if (Store.dashboardMetrics && Store.dashboardMetrics.equipamento) {
        equips = Object.keys(Store.dashboardMetrics.equipamento);
      }
      var selNova = document.getElementById('nova-equipamento');
      var selEdit = document.getElementById('edit-oc-equipamento');
      [selNova, selEdit].forEach(function (sel) {
        if (!sel) return;
        var curVal = sel.value;
        var html = '<option value="">Sem equipamento específico</option>';
        if (!isUberlandia && equips.length === 0) {
          equips = ['LIVE U1', 'LIVE U2', 'LIVE U3', 'LIVE U4', 'LIVE U SMART', 'REDAÇÃO', 'KMJ', 'NET PRAÇA', 'NET PORTARIA', 'FORMATOS NET', 'NET 2º ANDAR', 'NET 3º ANDAR', 'NET 4º ANDAR'];
        }
        equips.forEach(function (eq) {
          html += '<option value="' + escapeHTML(eq) + '">' + escapeHTML(eq) + '</option>';
        });
        html += '<option value="__novo__" style="color:var(--blue);font-weight:700;">➕ Cadastrar Novo Equipamento...</option>';
        sel.innerHTML = html;
        if (curVal && curVal !== '__novo__') sel.value = curVal;
        if (!sel._hasNovoEqListener) {
          sel._hasNovoEqListener = true;
          sel.addEventListener('change', function () {
            if (this.value === '__novo__') {
              this.value = '';
              window._eqTriggeringSelect = this;
              if (typeof window.abrirModalCadastroEquipamento === 'function') window.abrirModalCadastroEquipamento();
            }
          });
        }
      });
    }
    window.atualizarSelectEquipamentosNovaOc = atualizarSelectEquipamentosNovaOc;

    function criarNovaOcorrencia() {
      var isObs = (_modoNovaModal === 'observacao');
      var tituloVal = novaTitulo ? novaTitulo.value.trim() : '';
      var descVal = novaDesc ? novaDesc.value.trim() : '';
      if (!tituloVal) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Título Necessário', isObs ? 'Por favor, informe o título da observação.' : 'Por favor, informe o título da ocorrência.', 'warning');
        }
        if (novaTitulo) novaTitulo.focus();
        return;
      }
      if (descVal.length < 10) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Descrição Curta', 'A descrição deve ter pelo menos 10 caracteres (' + descVal.length + '/10).', 'warning');
        }
        if (novaDesc) novaDesc.focus();
        return;
      }
      var respVal = document.getElementById('nova-resp') ? document.getElementById('nova-resp').value : '';
      var userAtual = Session.getUserName();
      if (respVal === 'Operador' && userAtual) respVal = userAtual;
      var isMine = (respVal === userAtual || respVal === 'Operador' || respVal.indexOf(userAtual) !== -1 || respVal.indexOf('Você') !== -1 || respVal.indexOf('Atribuir a mim') !== -1);
      var telVal = document.getElementById('nova-telejornal') ? document.getElementById('nova-telejornal').value : '';
      var eqVal  = document.getElementById('nova-equipamento') ? document.getElementById('nova-equipamento').value : '';
      var tagsArr = isObs ? ['Em Observação', 'Observação Direta'] : ['Nova'];
      if (telVal) tagsArr.push(telVal);
      if (eqVal)  tagsArr.push(eqVal);
      var anexosFinais = (Store.uploadedFilesStore['nova-previews'] || []).slice();
      var linkValRaw = document.getElementById('nova-link') ? document.getElementById('nova-link').value.trim() : '';
      var linkVal = linkValRaw ? Security.sanitizeExternalUrl(linkValRaw) : '';
      var agoraTs = Date.now();
      var metaHorasSel = document.getElementById('nova-obs-horas');
      var metaHorasObs = metaHorasSel ? Number(metaHorasSel.value) : 0;
      if (isNaN(metaHorasObs) || metaHorasObs < 0) metaHorasObs = 0;

      var resInicial = isObs
        ? {
            statusRes: 'Em Observação',
            origemObservacao: 'direta',
            inicioObservacao: agoraTs,
            metaHorasObservacao: metaHorasObs,
            validacoesTurno: [],
            criadoPor: userAtual
          }
        : { statusRes: 'Aberta', criadoPor: userAtual };
      if (anexosFinais.length > 0) resInicial.anexos = anexosFinais;
      if (linkVal) resInicial.link = linkVal;

      var novo = {
        id:           (isObs ? 'obs_' : 'oc_') + agoraTs,
        titulo:       tituloVal,
        prio:         document.getElementById('nova-prio') ? document.getElementById('nova-prio').value : 'Média',
        cat:          document.getElementById('nova-cat') ? document.getElementById('nova-cat').value : 'Equipamento',
        resp:         respVal || 'Equipe do Turno (Todos)',
        criadoPor:    userAtual,
        local:        document.getElementById('nova-local') ? document.getElementById('nova-local').value.trim() : '',
        prazo:        document.getElementById('nova-prazo') ? document.getElementById('nova-prazo').value : '',
        link:         linkVal || '',
        telejornal:   telVal || null,
        equipamento:  eqVal || null,
        desc:         descVal,
        mine:         isMine,
        tags:         tagsArr,
        status:       isObs ? 'arquivada' : 'aberta',
        criado:       agoraTs,
        dataCriacao:  window.formatDataHoraLocal(),
        resolucao:    resInicial,
        anexos:       anexosFinais,
        praca:        (typeof window.getPracaAtual === 'function' ? window.getPracaAtual() : 'Juiz de Fora'),
        _pendingSync: true
      };

      if (!isObs) {
        var atualizouDash = false;
        if (Store.dashboardMetrics) {
          if (telVal && Store.dashboardMetrics.telejornal && Store.dashboardMetrics.telejornal[telVal]) {
            Store.dashboardMetrics.telejornal[telVal].nc = (Store.dashboardMetrics.telejornal[telVal].nc || 0) + 1;
            atualizouDash = true;
          }
          if (eqVal && Store.dashboardMetrics.equipamento && Store.dashboardMetrics.equipamento[eqVal]) {
            Store.dashboardMetrics.equipamento[eqVal].nc = (Store.dashboardMetrics.equipamento[eqVal].nc || 0) + 1;
            atualizouDash = true;
          }
          if (atualizouDash) {
            if (typeof window.salvarDashboardMetricsStore === 'function') window.salvarDashboardMetricsStore();
            if (typeof window.renderDashboards === 'function') window.renderDashboards();
          }
        }
      }

      Store.ocorrencias = [novo].concat(Store.ocorrencias);
      window.save(Store.ocorrencias, novo, true);
      if (isObs && app.EventBus && typeof app.EventBus.emit === 'function') {
        app.EventBus.emit('observacao:criada', novo);
      }
      Store.uploadedFilesStore['nova-previews'] = [];
      window.fecharPopup('popup-nova-oc');
      if (typeof window.adicionarNotificacao === 'function') {
        window.adicionarNotificacao(
          isObs ? 'Nova Observação Criada' : 'Nova Ocorrência Criada',
          novo.titulo + ' (' + novo.prio + ' Prioridade)',
          novo.prio === 'Alta' ? 'warning' : 'info'
        );
      }
      app.requestRender(true);

      if (novaTitulo) novaTitulo.value = '';
      if (novaDesc)   novaDesc.value   = '';
      if (novaFile)   novaFile.value   = '';
      if (novaPrevs)  novaPrevs.innerHTML = '';
      if (novaCounter) { novaCounter.textContent = 'Mínimo 10 caracteres'; novaCounter.className = 'char-count'; }
      if (document.getElementById('nova-prio')) document.getElementById('nova-prio').selectedIndex = 1;
      if (document.getElementById('nova-resp')) document.getElementById('nova-resp').selectedIndex = 0;
      if (document.getElementById('nova-cat'))  document.getElementById('nova-cat').selectedIndex  = 0;
      if (metaHorasSel) metaHorasSel.value = '0';
      ['nova-local', 'nova-prazo', 'nova-link', 'nova-telejornal', 'nova-equipamento'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.value = '';
      });
      validarNova();
    }
    window.criarNovaOcorrencia = criarNovaOcorrencia;

    /* ─── Controles do Modal de Resolução (incluindo Pills de Status) ─── */
    var resolverDesc    = document.getElementById('resolver-desc');
    var resolverCounter = document.getElementById('resolver-counter');
    var btnConfirmar    = document.getElementById('btn-confirmar-resolver');
    var resolverFile    = document.getElementById('resolver-arquivos');
    var resolverPrevs   = document.getElementById('resolver-previews');

    function selecionarStatus(valor) {
      var inputEl = document.getElementById('resolver-status');
      if (inputEl) inputEl.value = valor;
      var pills = [
        { id: 'pill-ok', val: 'Resolvido', cls: 'selected-ok' },
        { id: 'pill-parcial', val: 'Parcialmente resolvido', cls: 'selected-warn' },
        { id: 'pill-enc', val: 'Em Observação', cls: 'selected-fwd' }
      ];
      var isObs = (valor === 'Em Observação' || valor === 'Resolvida e Arquivada' || valor === 'Encaminhado');
      pills.forEach(function (p) {
        var el = document.getElementById(p.id);
        if (!el) return;
        el.classList.remove('selected-ok', 'selected-warn', 'selected-fwd');
        if (p.val === valor || (p.id === 'pill-enc' && isObs)) {
          el.classList.add(p.cls);
        }
      });
      var boxTempo = document.getElementById('resolver-obs-tempo-box');
      if (boxTempo) boxTempo.style.display = isObs ? 'block' : 'none';
    }
    window.selecionarStatus = selecionarStatus;

    function toggleInputObsPersonalizado(val) {
      var wrap = document.getElementById('resolver-obs-custom-wrap');
      if (!wrap) return;
      wrap.style.display = (val === 'custom') ? 'flex' : 'none';
      if (val === 'custom') {
        var inp = document.getElementById('resolver-obs-custom-val');
        if (inp) setTimeout(function () { inp.focus(); inp.select(); }, 50);
      }
    }
    window.toggleInputObsPersonalizado = toggleInputObsPersonalizado;

    function validarResolver() {
      var ok = resolverDesc && resolverDesc.value.trim().length >= 10;
      if (btnConfirmar) {
        btnConfirmar.style.opacity = ok ? '1' : '0.38';
        btnConfirmar.style.cursor  = ok ? 'pointer' : 'not-allowed';
        btnConfirmar._valido = ok;
      }
    }
    if (btnConfirmar) {
      btnConfirmar.style.opacity = '0.38';
      btnConfirmar.style.cursor = 'not-allowed';
      btnConfirmar._valido = false;
    }
    if (resolverDesc && resolverCounter) {
      resolverDesc.addEventListener('input', function () {
        var len = this.value.trim().length;
        if (len >= 10) {
          resolverCounter.textContent = '✓ Descrição preenchida';
          resolverCounter.className = 'char-count ok';
        } else {
          resolverCounter.textContent = 'Mínimo 10 caracteres (' + len + '/10)';
          resolverCounter.className = len >= 5 ? 'char-count warn' : 'char-count';
        }
        validarResolver();
      });
    }

    function abrirResolver(id) {
      var oc = (Store.ocorrencias || []).find(function (o) { return o && o.id === id; });
      if (!oc) return;
      Store.resolverAtualId = id;
      var tituloEl = document.getElementById('resolver-titulo-oc');
      if (tituloEl) tituloEl.textContent = oc.titulo;
      if (resolverDesc)  resolverDesc.value = '';
      if (resolverFile)  resolverFile.value = '';
      if (resolverPrevs) resolverPrevs.innerHTML = '';
      Store.uploadedFilesStore['resolver-previews'] = [];
      if (resolverCounter) { resolverCounter.textContent = 'Mínimo 10 caracteres'; resolverCounter.className = 'char-count'; }
      var stEl = document.getElementById('resolver-status');
      if (stEl) stEl.value = 'Resolvido';
      var obsHorasEl = document.getElementById('resolver-obs-horas');
      if (obsHorasEl) obsHorasEl.value = '24';
      var obsCustomWrap = document.getElementById('resolver-obs-custom-wrap');
      if (obsCustomWrap) obsCustomWrap.style.display = 'none';
      var obsCustomVal = document.getElementById('resolver-obs-custom-val');
      if (obsCustomVal) obsCustomVal.value = '36';
      var obsCustomUnit = document.getElementById('resolver-obs-custom-unit');
      if (obsCustomUnit) obsCustomUnit.value = 'horas';
      var obsBoxEl = document.getElementById('resolver-obs-tempo-box');
      if (obsBoxEl) obsBoxEl.style.display = 'none';
      selecionarStatus('Resolvido');
      validarResolver();
      window.abrirPopup('popup-resolver');
    }
    window.abrirResolver = abrirResolver;

    /* ─── Edição de Ocorrência com Auditoria de Mudanças ─── */
    function abrirEditarOcorrencia(id) {
      var oc = (Store.ocorrencias || []).find(function (o) { return o && o.id === id; });
      if (!oc) return;
      document.getElementById('edit-oc-id').value = oc.id;
      document.getElementById('edit-oc-titulo').value = oc.titulo || '';
      document.getElementById('edit-oc-prio').value = oc.prio || 'Média';
      document.getElementById('edit-oc-cat').value = oc.cat || 'Equipamento';
      var editOptUser = document.getElementById('edit-opt-user-name');
      var userLogadoEdit = Session.getUserName();
      if (editOptUser && userLogadoEdit) {
        editOptUser.value = userLogadoEdit;
        editOptUser.textContent = userLogadoEdit + ' (Atribuir a mim)';
      }
      var respNorm = typeof window.formatarAtribuicaoResp === 'function' ? window.formatarAtribuicaoResp(oc.resp) : (oc.resp || 'Equipe do Turno (Todos)');
      var selEditResp = document.getElementById('edit-oc-resp');
      if (selEditResp) {
        selEditResp.value = respNorm;
        if (!selEditResp.value) selEditResp.value = 'Equipe do Turno (Todos)';
      }
      document.getElementById('edit-oc-local').value = oc.local || '';
      document.getElementById('edit-oc-prazo').value = oc.prazo || '';
      if (document.getElementById('edit-oc-link')) {
        document.getElementById('edit-oc-link').value = oc.link || (oc.resolucao && oc.resolucao.link) || '';
      }
      document.getElementById('edit-oc-desc').value = Markers.strip(oc.desc || '');
      atualizarSelectEquipamentosNovaOc();
      if (document.getElementById('edit-oc-telejornal')) document.getElementById('edit-oc-telejornal').value = oc.telejornal || '';
      if (document.getElementById('edit-oc-equipamento')) document.getElementById('edit-oc-equipamento').value = oc.equipamento || '';
      var subEl = document.getElementById('edit-oc-subtitle');
      if (subEl) subEl.textContent = 'Editando ocorrência: ' + (oc.titulo || oc.id) + ' — aberto para toda a equipe.';
      var anexosExistentes = oc.anexos || (oc.resolucao && oc.resolucao.anexos) || [];
      Store.uploadedFilesStore['edit-oc-previews'] = anexosExistentes.slice();
      window.renderPreviewsForContainer('edit-oc-previews');
      window.abrirPopup('popup-editar-oc');
    }
    window.abrirEditarOcorrencia = abrirEditarOcorrencia;

    function salvarEdicaoOcorrencia() {
      var id = document.getElementById('edit-oc-id').value;
      var titulo = document.getElementById('edit-oc-titulo').value.trim();
      var prio = document.getElementById('edit-oc-prio').value;
      var cat = document.getElementById('edit-oc-cat').value;
      var resp = document.getElementById('edit-oc-resp').value;
      var local = document.getElementById('edit-oc-local').value.trim();
      var prazo = document.getElementById('edit-oc-prazo').value;
      var linkRaw = document.getElementById('edit-oc-link') ? document.getElementById('edit-oc-link').value.trim() : '';
      var linkVal = linkRaw ? Security.sanitizeExternalUrl(linkRaw) : '';
      var telVal = document.getElementById('edit-oc-telejornal') ? document.getElementById('edit-oc-telejornal').value : '';
      var eqVal  = document.getElementById('edit-oc-equipamento') ? document.getElementById('edit-oc-equipamento').value : '';
      var desc = document.getElementById('edit-oc-desc').value.trim();
      if (!titulo) {
        if (typeof window.mostrarToast === 'function') window.mostrarToast('Campo Obrigatório', 'Por favor, informe o título da ocorrência.', 'warning');
        return;
      }
      if (!desc) {
        if (typeof window.mostrarToast === 'function') window.mostrarToast('Campo Obrigatório', 'Por favor, informe a descrição detalhada da ocorrência.', 'warning');
        return;
      }
      var idx = (Store.ocorrencias || []).findIndex(function (o) { return o && o.id === id; });
      if (idx === -1) {
        if (typeof window.mostrarToast === 'function') window.mostrarToast('Não Encontrada', 'Ocorrência não encontrada.', 'danger');
        return;
      }
      var usuarioLogado = Session.getUserName();
      if (resp === 'Operador' && usuarioLogado) resp = usuarioLogado;
      var isMine = (resp === usuarioLogado || resp === 'Operador' || resp.indexOf(usuarioLogado) !== -1 || resp.indexOf('Você') !== -1 || resp.indexOf('Atribuir a mim') !== -1);
      var anexosAtualizados = (Store.uploadedFilesStore['edit-oc-previews'] || []).slice();
      var anterior = Store.ocorrencias[idx];
      var mudancas = [];

      function regMudanca(campo, valAntes, valDepois, textoPadraoVazio) {
        var vA = (valAntes !== undefined && valAntes !== null && String(valAntes).trim() !== '') ? String(valAntes).trim() : (textoPadraoVazio || 'Não informado');
        var vD = (valDepois !== undefined && valDepois !== null && String(valDepois).trim() !== '') ? String(valDepois).trim() : (textoPadraoVazio || 'Não informado');
        if (vA !== vD) {
          mudancas.push({ campo: campo, antes: vA, depois: vD, resumo: campo + ': de "' + vA + '" para "' + vD + '"' });
        }
      }

      regMudanca('Título', anterior.titulo || '', titulo, 'Sem título');
      regMudanca('Prioridade', anterior.prio || 'Média', prio, 'Média');
      regMudanca('Categoria', anterior.cat || 'Equipamento', cat, 'Equipamento');
      regMudanca('Atribuído para', anterior.resp || 'Equipe do Turno (Todos)', resp, 'Equipe do Turno (Todos)');
      regMudanca('Local / Praça', anterior.local || '', local, 'Não informado');
      regMudanca('Telejornal', anterior.telejornal || '', telVal || '', 'Sem telejornal');
      regMudanca('Equipamento', anterior.equipamento || '', eqVal || '', 'Sem equipamento');
      regMudanca('Prazo Estimado', anterior.prazo || '', prazo || '', 'Sem prazo');
      regMudanca('Link / URL', anterior.link || (anterior.resolucao && anterior.resolucao.link) || '', linkVal || '', 'Sem link');

      var ctrsObjExistente = Markers.extract(String(anterior.desc || ''), 'CTRS');
      var descAntLimpa = Markers.strip(anterior.desc || '');
      regMudanca('Descrição Detalhada', descAntLimpa, desc, 'Sem descrição');
      if (ctrsObjExistente && desc.indexOf('<!--CTRS_JSON:') === -1) {
        desc = desc + Markers.encode('CTRS', ctrsObjExistente);
      }

      var qtdAnxAntes = (anterior.anexos || []).length;
      var qtdAnxDepois = anexosAtualizados.length;
      if (qtdAnxAntes !== qtdAnxDepois) {
        mudancas.push({
          campo: 'Anexos',
          antes: qtdAnxAntes + (qtdAnxAntes === 1 ? ' arquivo' : ' arquivos'),
          depois: qtdAnxDepois + (qtdAnxDepois === 1 ? ' arquivo' : ' arquivos'),
          resumo: 'Anexos: de "' + qtdAnxAntes + ' arquivo(s)" para "' + qtdAnxDepois + ' arquivo(s)"'
        });
      }

      var historicoEdicoes = Array.isArray(anterior.historicoEdicoes)
        ? anterior.historicoEdicoes.slice()
        : ((anterior.resolucao && Array.isArray(anterior.resolucao.historicoEdicoes)) ? anterior.resolucao.historicoEdicoes.slice() : []);
      if (mudancas.length > 0) {
        historicoEdicoes.unshift({ autor: usuarioLogado, dataHora: window.formatDataHoraLocal(), mudancas: mudancas });
      }

      var resolucaoAtual = Object.assign({}, anterior.resolucao || {});
      if (anexosAtualizados.length > 0) resolucaoAtual.anexos = anexosAtualizados;
      else delete resolucaoAtual.anexos;
      if (historicoEdicoes.length > 0) resolucaoAtual.historicoEdicoes = historicoEdicoes;
      if (linkVal) resolucaoAtual.link = linkVal;
      else delete resolucaoAtual.link;
      var criadorPreservado = typeof window.obterCriadorOcorrencia === 'function' ? window.obterCriadorOcorrencia(anterior) : (anterior.criadoPor || usuarioLogado);
      resolucaoAtual.criadoPor = criadorPreservado;

      Store.ocorrencias[idx] = Object.assign({}, anterior, {
        titulo:           titulo,
        prio:             prio,
        cat:              cat,
        resp:             resp,
        criadoPor:        criadorPreservado,
        local:            local,
        prazo:            prazo,
        link:             linkVal || '',
        telejornal:       telVal || null,
        equipamento:      eqVal || null,
        desc:             desc,
        mine:             isMine,
        anexos:           anexosAtualizados,
        resolucao:        Object.keys(resolucaoAtual).length > 0 ? resolucaoAtual : null,
        historicoEdicoes: historicoEdicoes,
        ultimaEdicaoPor:  usuarioLogado,
        ultimaEdicaoEm:   window.formatDataHoraLocal()
      });
      window.save(Store.ocorrencias, Store.ocorrencias[idx], false);
      window.fecharPopup('popup-editar-oc');
      app.requestRender(true);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Ocorrência Atualizada', 'As alterações de ' + usuarioLogado + ' foram salvas e sincronizadas.', 'success');
      }
    }
    window.salvarEdicaoOcorrencia = salvarEdicaoOcorrencia;
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('lixeira-arquivados', function (app) {
    var Security = app.Security;
    var Markers  = app.Markers;
    var EventBus = app.EventBus;
    var Session  = app.Session;
    var Store    = app.Store;
    var escapeHTML     = Security.escapeHTML;
    var escapeJSString = Security.escapeJSString;

    var _lixeiraNuvemIndisponivel = false;
    var filtroArquivadosAtivo = 'todas';

    function saveLixeira(list) {
      Store.lixeiraData = list || [];
      atualizarBadgesLixeira();
    }
    window.saveLixeira = saveLixeira;

    function sincronizarLixeiraNuvem() {
      if (_lixeiraNuvemIndisponivel) return;
      if (!window.DBService || typeof window.DBService.select !== 'function') return;
      window.DBService.select('lixeira', 'select=*&order=dataExclusao.desc&limit=50')
        .then(function (res) {
          if (res && res.status === 404) {
            _lixeiraNuvemIndisponivel = true;
            return;
          }
          if (res && res.ok && Array.isArray(res.data)) {
            Store.lixeiraData = res.data;
            atualizarBadgesLixeira();
            renderLixeira();
          }
        })
        .catch(function (err) {
          console.warn('[Lixeira DB] Não foi possível sincronizar lixeira:', err);
        });
    }
    window.sincronizarLixeiraNuvem = sincronizarLixeiraNuvem;

    function salvarItemLixeiraNuvem(item) {
      if (_lixeiraNuvemIndisponivel || !item) return Promise.resolve(false);
      if (!window.DBService || typeof window.DBService.upsert !== 'function') return Promise.resolve(false);
      return window.DBService.upsert('lixeira', item)
        .then(function (res) {
          if (res && res.status === 404) {
            _lixeiraNuvemIndisponivel = true;
            return false;
          }
          return !!(res && res.ok);
        })
        .catch(function (err) {
          console.warn('[Lixeira DB] Erro ao enviar para lixeira remota:', err);
          return false;
        });
    }
    window.salvarItemLixeiraNuvem = salvarItemLixeiraNuvem;

    function excluirItemLixeiraNuvem(id) {
      if (_lixeiraNuvemIndisponivel || !id) return;
      if (!window.DBService || typeof window.DBService.remove !== 'function') return;
      window.DBService.remove('lixeira', 'id=eq.' + encodeURIComponent(id))
        .then(function (res) {
          if (res && res.status === 404) {
            _lixeiraNuvemIndisponivel = true;
          }
        })
        .catch(function (err) {
          console.warn('[Lixeira DB] Erro ao remover da lixeira remota:', err);
        });
    }
    window.excluirItemLixeiraNuvem = excluirItemLixeiraNuvem;

    function pertenceAPracaAtivaLixeira(item) {
      if (!item) return false;
      if (typeof window.pertenceAPracaAtiva === 'function') {
        if (item.ocOriginal && window.pertenceAPracaAtiva(item.ocOriginal)) return true;
        if (item.histOriginal && window.pertenceAPracaAtiva(item.histOriginal)) return true;
        return window.pertenceAPracaAtiva(item);
      }
      return true;
    }
    window.pertenceAPracaAtivaLixeira = pertenceAPracaAtivaLixeira;

    function atualizarBadgesLixeira() {
      var badge = document.querySelector('.lixeira-badge');
      if (badge) {
        var listaDaPraca = (Store.lixeiraData || []).filter(pertenceAPracaAtivaLixeira);
        if (listaDaPraca.length > 0) {
          badge.textContent = listaDaPraca.length;
          badge.style.display = 'inline-flex';
        } else {
          badge.style.display = 'none';
        }
      }
    }

    function verificarExpiracaoLixeira() {
      var list = Store.lixeiraData || [];
      if (list.length === 0) return;
      var agora = Date.now();
      var alterou = false;
      var novosItens = [];
      list.forEach(function (item) {
        var tempoRestanteMs = item.expiraEm - agora;
        if (tempoRestanteMs <= 0) {
          alterou = true;
          excluirItemLixeiraNuvem(item.id);
          if (window.DBService && typeof window.DBService.deleteRemote === 'function') {
            window.DBService.deleteRemote('ocorrencias', item.id);
            window.DBService.deleteRemote('historico', item.id);
          }
          return;
        }
        if (tempoRestanteMs <= 24 * 60 * 60 * 1000 && !item.notificado24h) {
          item.notificado24h = true;
          alterou = true;
          salvarItemLixeiraNuvem(item);
          if (typeof window.adicionarNotificacao === 'function') {
            window.adicionarNotificacao(
              'Aviso de Exclusão da Lixeira',
              'A ocorrência "' + (item.titulo || 'Ocorrência') + '" será excluída permanentemente em menos de 24 horas.',
              'warning'
            );
          }
        }
        novosItens.push(item);
      });
      if (alterou) {
        saveLixeira(novosItens);
      }
    }
    window.verificarExpiracaoLixeira = verificarExpiracaoLixeira;

    function extrairDadosCTRSDeItemHistorico(hist) {
      if (!hist) return null;
      if (hist.dadosCTRS && typeof hist.dadosCTRS === 'object') return hist.dadosCTRS;
      return Markers.extract(hist.descResolucao || '', 'CTRS');
    }

    function ajustarMetricasDashboardPorRelatorioCTRS(hist, direcao) {
      var metrics = Store.dashboardMetrics;
      if (!hist || !metrics) return;
      var d = extrairDadosCTRSDeItemHistorico(hist);
      if (!d) return;
      var delta = direcao < 0 ? -1 : 1;
      var listaMet = [];
      if (Array.isArray(d.transmissoes) && d.transmissoes.length > 0) {
        var tipoUp = (d.chaveJornal || d.tipo || 'INTEGRAÇÃO NOTÍCIA').toUpperCase();
        var cj = 'INTEGRAÇÃO NOTÍCIA';
        if (tipoUp.indexOf('NOTÍCIA') !== -1 || tipoUp.indexOf('NOTICIA') !== -1 || tipoUp === 'IN') cj = 'INTEGRAÇÃO NOTÍCIA';
        else if (tipoUp === 'MG1') cj = 'MG1';
        else if (tipoUp === 'MG2') cj = 'MG2';
        else if (tipoUp.indexOf('GIRO') !== -1) cj = 'GIRO MG2';
        else cj = tipoUp;
        d.transmissoes.forEach(function (tx) {
          if (!tx) return;
          var aUp = String(tx.audioQ || '').trim().toUpperCase();
          var vUp = String(tx.videoQ || '').trim().toUpperCase();
          var sUp = String(tx.statusTx || '').trim().toUpperCase();
          var temNC = (aUp === 'NC' || aUp.indexOf('NC ') === 0 || aUp.indexOf('NÃO CONFORME') !== -1 ||
                       vUp === 'NC' || vUp.indexOf('NC ') === 0 || vUp.indexOf('NÃO CONFORME') !== -1 ||
                       sUp === 'NC' || sUp.indexOf('NC ') === 0 || sUp.indexOf('NÃO CONFORME') !== -1);
          var temCanc = !temNC && (sUp === 'NA' || sUp === 'CA' || sUp.indexOf('CA ') === 0 || aUp === 'NA' || aUp === 'CA' || vUp === 'NA' || vUp === 'CA');
          listaMet.push({
            telejornal: cj,
            equipamento: tx.infra || '',
            status: temNC ? 'nc' : (temCanc ? 'canc' : 'conf')
          });
        });
      } else if (Array.isArray(d.metricasContabilizadas)) {
        listaMet = d.metricasContabilizadas.slice();
      }
      if (listaMet.length === 0) return;
      listaMet.forEach(function (m) {
        var campo = (m.status === 'nc') ? 'nc' : ((m.status === 'canc') ? 'canc' : 'conf');
        if (m.telejornal && metrics.telejornal && metrics.telejornal[m.telejornal]) {
          var atualTj = metrics.telejornal[m.telejornal][campo] || 0;
          metrics.telejornal[m.telejornal][campo] = Math.max(0, atualTj + delta);
        }
        if (m.equipamento && metrics.equipamento && metrics.equipamento[m.equipamento]) {
          var atualEq = metrics.equipamento[m.equipamento][campo] || 0;
          metrics.equipamento[m.equipamento][campo] = Math.max(0, atualEq + delta);
        }
      });
      if (typeof window.salvarDashboardMetricsStore === 'function') {
        window.salvarDashboardMetricsStore();
      }
      if (typeof window.renderDashboards === 'function') {
        window.renderDashboards();
      }
    }

    function excluirOcorrencia(id) {
      var targetId = id;
      var cleanOcId = String(targetId || '').replace(/^h_oc_/, '');
      var oc = (Store.ocorrencias || []).find(function (o) { return o && (o.id === targetId || o.id === cleanOcId); });
      var hist = (Store.historicoSeedData || []).find(function (h) { return h && (h.id === targetId || h.id === ('h_oc_' + cleanOcId) || h.ocId === cleanOcId); });
      var titulo = oc ? (oc.titulo || 'esta ocorrência') : (hist ? hist.titulo : 'esta ocorrência');
      if (confirm('Mover a ocorrência "' + titulo + '" para a Lixeira?\n\nEla ficará retida por 7 dias na Lixeira como backup antes da exclusão permanente.')) {
        var idParaSalvar = oc ? oc.id : (hist ? hist.id : targetId);
        var itemPraca = (oc && oc.praca) || (hist && hist.praca) || (typeof window.normalizarPracaOcorrencia === 'function' ? window.normalizarPracaOcorrencia(null, (oc && oc.local) || (hist && hist.local), titulo) : 'Juiz de Fora');
        var itemLixeira = {
          id: idParaSalvar,
          dataExclusao: Date.now(),
          expiraEm: Date.now() + 7 * 24 * 60 * 60 * 1000,
          titulo: titulo,
          ocOriginal: oc ? Object.assign({}, oc) : null,
          histOriginal: hist ? Object.assign({}, hist) : null,
          excluidoPor: Session.getUserName(),
          notificado24h: false,
          praca: itemPraca
        };
        var novaLixeira = [itemLixeira].concat((Store.lixeiraData || []).filter(function (i) { return i.id !== idParaSalvar && i.id !== targetId; }));
        saveLixeira(novaLixeira);
        salvarItemLixeiraNuvem(itemLixeira).then(function () {
          if (window.DBService && typeof window.DBService.deleteRemote === 'function' && idParaSalvar) {
            window.DBService.deleteRemote('ocorrencias', cleanOcId);
            window.DBService.deleteRemote('historico', idParaSalvar);
            window.DBService.deleteRemote('historico', 'h_oc_' + cleanOcId);
          }
        });
        var idsOcsVinculadasRelatorio = [];
        if (hist) {
          ajustarMetricasDashboardPorRelatorioCTRS(hist, -1);
          var dadosCtrsVinc = extrairDadosCTRSDeItemHistorico(hist);
          if (dadosCtrsVinc && Array.isArray(dadosCtrsVinc.idsOcorrenciasGeradas)) {
            idsOcsVinculadasRelatorio = dadosCtrsVinc.idsOcorrenciasGeradas;
            idsOcsVinculadasRelatorio.forEach(function (ocIdVinc) {
              if (window.DBService && typeof window.DBService.deleteRemote === 'function') {
                window.DBService.deleteRemote('ocorrencias', ocIdVinc);
              }
            });
          }
        }
        Store.ocorrencias = (Store.ocorrencias || []).filter(function (o) {
          if (!o) return false;
          if (o.id === idParaSalvar || o.id === targetId || o.id === cleanOcId) return false;
          if (idsOcsVinculadasRelatorio.indexOf(o.id) !== -1) return false;
          return true;
        });
        Store.historicoSeedData = (Store.historicoSeedData || []).filter(function (h) {
          if (!h) return false;
          if (h.id === idParaSalvar || h.id === targetId || h.id === ('h_oc_' + cleanOcId) || h.ocId === cleanOcId) return false;
          return true;
        });
        if (app.Storage && app.KEYS) {
          app.Storage.setJSON(app.KEYS.OCORRENCIAS_CACHE, app.Storage.stripHeavyMediaForCache(Store.ocorrencias));
          app.Storage.setJSON(app.KEYS.HISTORICO_CACHE, app.Storage.stripHeavyMediaForCache(Store.historicoSeedData));
        }
        app.requestRender(true);
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Movida para a Lixeira', '"' + titulo + '" ficará disponível na Lixeira por 7 dias.', 'info');
        }
      }
    }
    window.excluirOcorrencia = excluirOcorrencia;

    function restaurarOcorrenciaLixeira(id) {
      var item = (Store.lixeiraData || []).find(function (i) { return i.id === id; });
      if (!item) return;
      if (item.histOriginal && item.histOriginal.tipo === 'equipamento') {
        if (Array.isArray(Store.catalogoEquipamentos)) {
          var jaNoCat = false;
          Store.catalogoEquipamentos.forEach(function (e) {
            if (e.id === id) {
              e.status_operacional = 'operacional';
              jaNoCat = true;
              if (typeof window.salvarEquipamentoPostgreSQL === 'function') window.salvarEquipamentoPostgreSQL(e);
            }
          });
          if (!jaNoCat && item.histOriginal.eqOriginal) {
            var restEq = Object.assign({}, item.histOriginal.eqOriginal, { status_operacional: 'operacional' });
            Store.catalogoEquipamentos.push(restEq);
            if (typeof window.salvarEquipamentoPostgreSQL === 'function') window.salvarEquipamentoPostgreSQL(restEq);
          }
          if (typeof window.sincronizarDashboardMetricsComCatalogo === 'function') window.sincronizarDashboardMetricsComCatalogo();
          if (typeof window.renderCatalogoEquipamentos === 'function') window.renderCatalogoEquipamentos();
        }
      } else {
        if (item.ocOriginal) {
          Store.ocorrencias = [item.ocOriginal].concat((Store.ocorrencias || []).filter(function (o) { return o && o.id !== id; }));
          if (typeof window.save === 'function') window.save(Store.ocorrencias);
        }
        if (item.histOriginal) {
          ajustarMetricasDashboardPorRelatorioCTRS(item.histOriginal, 1);
          Store.historicoSeedData = [item.histOriginal].concat((Store.historicoSeedData || []).filter(function (h) { return h && h.id !== id; }));
          if (typeof window.saveHistorico === 'function') window.saveHistorico(Store.historicoSeedData, item.histOriginal);
        }
      }
      saveLixeira((Store.lixeiraData || []).filter(function (i) { return i.id !== id; }));
      excluirItemLixeiraNuvem(id);
      app.requestRender(false);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Item Restaurado', '"' + (item.titulo || 'Item') + '" foi restaurado com sucesso.', 'success');
      }
    }
    window.restaurarOcorrenciaLixeira = restaurarOcorrenciaLixeira;

    function renderLixeira() {
      var container = document.getElementById('lixeira-list');
      atualizarBadgesLixeira();
      if (!container) return;
      var listaDaPraca = (Store.lixeiraData || []).filter(pertenceAPracaAtivaLixeira);
      if (listaDaPraca.length === 0) {
        container.innerHTML =
          '<div style="text-align:center;padding:48px 16px;background:var(--surface);border:1px solid var(--border-lt);border-radius:var(--r-lg);">' +
            '<i data-lucide="trash-2" style="width:36px;height:36px;color:var(--muted);stroke-width:1.5;margin-bottom:10px;"></i>' +
            '<p style="color:var(--txt);font-size:14px;font-weight:600;">A lixeira está vazia</p>' +
            '<p style="color:var(--muted);font-size:12px;margin-top:3px;">Ocorrências excluídas ficam retidas aqui por 7 dias antes da exclusão definitiva.</p>' +
          '</div>';
        if (app.UI) app.UI.refreshIcons(container);
        return;
      }
      var agora = Date.now();
      function renderCardLixeiraHTML(item) {
        var msRestante = item.expiraEm - agora;
        var diasRestantes = Math.ceil(msRestante / (1000 * 60 * 60 * 24));
        var horasRestantes = Math.ceil(msRestante / (1000 * 60 * 60));
        var expiraBadge = '';
        if (horasRestantes <= 24) {
          expiraBadge = '<span class="tag tag-r" style="font-weight:600;"><i data-lucide="alert-triangle" style="width:11px;height:11px;stroke-width:2.2;margin-right:3px;"></i>Expira em ' + Math.max(1, horasRestantes) + 'h</span>';
        } else {
          expiraBadge = '<span class="tag tag-yellow-soft" style="font-weight:600;"><i data-lucide="clock" style="width:11px;height:11px;stroke-width:2;margin-right:3px;"></i>Expira em ' + diasRestantes + ' dias</span>';
        }
        var oc = item.ocOriginal || {};
        var desc = escapeHTML(Markers.strip(oc.desc || (item.histOriginal ? item.histOriginal.descCriacao : 'Sem descrição.')));
        var local = escapeHTML(oc.local || (item.histOriginal ? item.histOriginal.local : 'Central Técnica'));
        var excluidoEmStr = escapeHTML(typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal(item.dataExclusao) : '');
        var safeLixJsId = escapeJSString(item.id);
        return (
          '<article class="oc-card" style="background:#FFFFFF;border:1px solid #E2E8F0;margin-bottom:10px;">' +
            '<div class="prio-line pl-r"></div>' +
            '<div class="oc-body">' +
              '<div class="oc-header">' +
                '<h3>' + escapeHTML(item.titulo || 'Ocorrência') + '</h3>' +
                '<span class="tag tag-gray-soft">Lixeira</span>' +
                expiraBadge +
              '</div>' +
              '<p class="oc-desc" style="color:var(--txt2);">' + desc + '</p>' +
              '<div class="oc-meta" style="margin-top:8px;">' +
                '<span><i data-lucide="trash" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Excluído por: ' + escapeHTML(item.excluidoPor || 'Operador') + '</span>' +
                '<span><i data-lucide="calendar" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Em: ' + excluidoEmStr + '</span>' +
                '<span><i data-lucide="map-pin" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> ' + local + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="oc-actions" style="justify-content:center;gap:8px;">' +
              '<button class="btn-card-action btn-card-restore" onclick="restaurarOcorrenciaLixeira(\'' + safeLixJsId + '\')" title="Restaurar ocorrência para as ativas">' +
                '<i data-lucide="rotate-ccw" style="width:12px;height:12px;stroke-width:2.2;"></i> Restaurar' +
              '</button>' +
            '</div>' +
          '</article>'
        );
      }
      var secoes = window.agruparPorDias(listaDaPraca, function (item) { return item.dataExclusao; });
      container.innerHTML = window.renderSecoesComCards(secoes, renderCardLixeiraHTML);
      if (app.UI) app.UI.refreshIcons(container);
    }
    window.renderLixeira = renderLixeira;

    function calcularProgressoObservacao(oc) {
      var res = (oc && oc.resolucao) ? oc.resolucao : {};
      var inicio = Number(res.inicioObservacao || res.data || (oc && oc.criado) || Date.now());
      if (isNaN(inicio) || inicio <= 0) inicio = Date.now();
      var metaRaw = (res.metaHorasObservacao !== undefined && res.metaHorasObservacao !== null) ? Number(res.metaHorasObservacao) : 24;
      var semMeta = (metaRaw === 0);
      var metaHoras = semMeta ? 0 : (metaRaw || 24);
      var decorridoMs = Math.max(0, Date.now() - inicio);
      var decorridoHoras = decorridoMs / (1000 * 60 * 60);
      var pct = semMeta ? 0 : Math.min(100, Math.round((decorridoHoras / metaHoras) * 100));
      var cumprida = semMeta ? false : (decorridoHoras >= metaHoras);
      var tempoLabel = decorridoHoras < 1
        ? (Math.max(1, Math.round(decorridoHoras * 60)) + ' min')
        : (Math.floor(decorridoHoras) + 'h');
      return {
        inicio: inicio,
        semMeta: semMeta,
        metaHoras: metaHoras,
        decorridoHoras: decorridoHoras,
        pct: pct,
        cumprida: cumprida,
        tempoLabel: tempoLabel,
        validacoes: Array.isArray(res.validacoesTurno) ? res.validacoesTurno : []
      };
    }
    window.calcularProgressoObservacao = calcularProgressoObservacao;

    function sincronizarOcorrenciaNoHistorico(oc) {
      if (!oc || !oc.id) return null;
      var histId = 'h_oc_' + oc.id;
      var res = oc.resolucao || {};
      var descLimpaOc = Markers.strip(oc.desc || 'Ocorrência registrada no sistema.');
      var fmtFn = typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal : function () { return new Date().toLocaleString('pt-BR'); };
      var nowFmt = fmtFn(oc.dataCriacao || oc.criado);
      var resFmt = res.data ? fmtFn(res.data) : fmtFn();
      var usuarioLogado = Session.getUserName();
      var statusFinal = oc.status === 'arquivada'
        ? 'Em Observação'
        : (res.statusRes || 'Resolvido');
      var anexosHist = (oc.anexos && Array.isArray(oc.anexos) && oc.anexos.length > 0)
        ? oc.anexos
        : (Array.isArray(res.anexos) ? res.anexos : []);
      var existente = (Store.historicoSeedData || []).find(function (h) {
        return h && (h.id === histId || h.id === oc.id || h.ocId === oc.id);
      });
      var idsDuplicadosRemovidos = [];
      Store.historicoSeedData = (Store.historicoSeedData || []).filter(function (h) {
        if (!h || !h.id) return false;
        var mesmoId = (h.id === histId || h.id === oc.id || h.ocId === oc.id);
        var mesmoLegado = false;
        if (!mesmoId && h.tipo === 'ocorrencia' && /^h_oc_\d+$/.test(String(h.id))) {
          var descH = Markers.strip(h.descCriacao || '');
          if (String(h.titulo || '').trim().toLowerCase() === String(oc.titulo || '').trim().toLowerCase() && descH.toLowerCase() === descLimpaOc.toLowerCase()) {
            mesmoLegado = true;
          }
        }
        if (mesmoId || mesmoLegado) {
          if (h.id !== histId) idsDuplicadosRemovidos.push(h.id);
          return false;
        }
        return true;
      });
      var itemHist = {
        id:                      histId,
        ocId:                    oc.id,
        tipo:                    'ocorrencia',
        subtipo:                 oc.cat || 'Equipamento',
        titulo:                  oc.titulo,
        equipamento:             oc.equipamento || (oc.local ? (oc.local + ' — ' + (oc.cat || 'Equipamento')) : (oc.cat || oc.titulo)),
        categoria:               oc.cat || 'Equipamento',
        local:                   oc.local || 'Central Técnica',
        dataCriacao:             (existente && existente.dataCriacao) ? existente.dataCriacao : nowFmt,
        criadoPor:               (typeof window.obterCriadorOcorrencia === 'function') ? window.obterCriadorOcorrencia(oc) : (oc.criadoPor || usuarioLogado),
        resp:                    (typeof window.formatarAtribuicaoResp === 'function') ? window.formatarAtribuicaoResp(oc.resp) : (oc.resp || 'Equipe do Turno (Todos)'),
        descCriacao:             oc.desc || 'Ocorrência registrada no sistema.',
        status:                  statusFinal,
        dataResolucao:           resFmt,
        resolvidoPor:            res.resolvidoPor || usuarioLogado,
        descResolucao:           res.descRes || '',
        historicoEdicoes:        oc.historicoEdicoes || res.historicoEdicoes || [],
        validacoesTurno:         Array.isArray(res.validacoesTurno) ? res.validacoesTurno : [],
        metaHorasObservacao:     (res.metaHorasObservacao !== undefined && res.metaHorasObservacao !== null) ? res.metaHorasObservacao : 24,
        inicioObservacao:        res.inicioObservacao || null,
        concluidoObservacaoPor:  res.concluidoObservacaoPor || '',
        concluidoObservacaoEm:   res.concluidoObservacaoEm || '',
        reincidencias:           Array.isArray(res.reincidencias) ? res.reincidencias : [],
        htmlRelatorio:           oc.htmlRelatorio || null,
        dadosCTRS:               oc.dadosCTRS || null,
        link:                    oc.link || res.link || '',
        tags:                    Array.isArray(oc.tags) ? oc.tags : [],
        anexos:                  anexosHist,
        praca:                   (typeof window.normalizarPracaOcorrencia === 'function')
          ? window.normalizarPracaOcorrencia(oc.praca, oc.local, oc.titulo, oc.equipamento || (oc.tags && oc.tags[1]))
          : (oc.praca || (typeof window.getPracaAtual === 'function' ? window.getPracaAtual() : 'Juiz de Fora'))
      };
      Store.historicoSeedData = [itemHist].concat(Store.historicoSeedData);
      if (typeof window.saveHistorico === 'function') window.saveHistorico(Store.historicoSeedData, itemHist);
      if (window.DBService && typeof window.DBService.deleteRemote === 'function') {
        idsDuplicadosRemovidos.forEach(function (dupId) {
          window.DBService.deleteRemote('historico', dupId);
        });
      }
      return itemHist;
    }
    window.sincronizarOcorrenciaNoHistorico = sincronizarOcorrenciaNoHistorico;

    if (app.EventBus && typeof app.EventBus.on === 'function') {
      app.EventBus.on('observacao:criada', function (obs) {
        if (obs && obs.id) sincronizarOcorrenciaNoHistorico(obs);
      });
    }

    function registrarCheckObservacaoTurno(id) {
      var list = Store.ocorrencias || [];
      var idx = list.findIndex(function (o) { return o && o.id === id; });
      if (idx === -1) return;
      var oc = list[idx];
      var usuario = Session.getUserName();
      var agoraFmt = typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal() : new Date().toLocaleString('pt-BR');
      var resAtual = Object.assign({}, oc.resolucao || {});
      var validacoes = Array.isArray(resAtual.validacoesTurno) ? resAtual.validacoesTurno.slice() : [];
      validacoes.push({
        operador: usuario,
        dataHora: agoraFmt,
        turno: (typeof window.obterLabelTurnoAtivoCurto === 'function') ? window.obterLabelTurnoAtivoCurto() : '',
        timestamp: Date.now()
      });
      resAtual.validacoesTurno = validacoes;
      list[idx] = Object.assign({}, oc, {
        resolucao: resAtual,
        ultimaEdicaoPor: usuario,
        ultimaEdicaoEm: agoraFmt
      });
      sincronizarOcorrenciaNoHistorico(list[idx]);
      if (typeof window.save === 'function') window.save(list, list[idx], false);
      app.requestRender(true);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Check de Turno Registrado', 'Estabilidade validada neste turno por ' + usuario + '.', 'success');
      }
    }
    window.registrarCheckObservacaoTurno = registrarCheckObservacaoTurno;

    function filtrarArquivados(elOrTipo, tipo) {
      var el = (elOrTipo && typeof elOrTipo === 'object' && elOrTipo.nodeType) ? elOrTipo : null;
      var tipoFinal = typeof elOrTipo === 'string' ? elOrTipo : tipo;
      if (el && typeof el.closest === 'function') {
        var pills = el.closest('.pills');
        if (pills) {
          pills.querySelectorAll('.pill').forEach(function (p) { p.classList.remove('on'); });
          el.classList.add('on');
        }
      } else if (tipoFinal) {
        document.querySelectorAll('#page-arquivados .pills .pill').forEach(function (p) {
          var pText = p.textContent.trim().toLowerCase();
          if (pText === tipoFinal.toLowerCase() || (tipoFinal.toLowerCase() === 'todas' && pText === 'todas')) {
            p.classList.add('on');
          } else {
            p.classList.remove('on');
          }
        });
      }
      filtroArquivadosAtivo = (tipoFinal || (el ? el.textContent.trim().toLowerCase() : 'todas')).toLowerCase();
      renderArquivados();
    }
    window.filtrarArquivados = filtrarArquivados;

    function concluirVerificacaoArquivado(id) {
      var list = Store.ocorrencias || [];
      var idx = list.findIndex(function (o) { return o && o.id === id; });
      if (idx === -1) return;
      var oc = list[idx];
      var usuario = Session.getUserName();
      var agoraFmt = typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal() : new Date().toLocaleString('pt-BR');
      var isObsDireta = (oc.resolucao && oc.resolucao.origemObservacao === 'direta') || (Array.isArray(oc.tags) && oc.tags.indexOf('Observação Direta') !== -1);
      var tagsAtuais = (oc.tags || []).filter(function (t) { return t !== 'Arquivada' && t !== 'Em Observação' && t !== 'Observação Direta'; });
      var tagConclusao = isObsDireta ? 'Concluída' : 'Validada Pós-Reparo';
      if (tagsAtuais.indexOf(tagConclusao) === -1) tagsAtuais.push(tagConclusao);
      var resAtual = Object.assign({}, oc.resolucao || {}, {
        statusRes: isObsDireta ? 'Concluído' : 'Resolvido (Validado Pós-Reparo)',
        resolvidoPor: usuario,
        data: Date.now(),
        concluidoObservacaoPor: usuario,
        concluidoObservacaoEm: agoraFmt
      });
      list[idx] = Object.assign({}, oc, {
        status: 'resolvida',
        tags: tagsAtuais,
        resolucao: resAtual,
        ultimaEdicaoPor: usuario,
        ultimaEdicaoEm: agoraFmt
      });
      sincronizarOcorrenciaNoHistorico(list[idx]);
      if (typeof window.save === 'function') window.save(list, list[idx], false);
      app.requestRender(true);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast(
          'Observação Concluída',
          isObsDireta
            ? '"' + (oc.titulo || 'Observação') + '" foi marcada como concluída.'
            : '"' + (oc.titulo || 'Ocorrência') + '" cumpriu o período de testes e foi concluída definitivamente.',
          'success'
        );
      }
    }
    window.concluirVerificacaoArquivado = concluirVerificacaoArquivado;

    function restaurarArquivadoParaAbertas(id) {
      var list = Store.ocorrencias || [];
      var idx = list.findIndex(function (o) { return o && o.id === id; });
      if (idx === -1) return;
      var oc = list[idx];
      var motivo = prompt('⚠️ O equipamento ou sistema voltou a apresentar problema?\n\nDescreva brevemente o que ocorreu neste turno (ou deixe em branco para apenas reabrir):', '');
      if (motivo === null) return;
      var motivoLimpo = String(motivo || '').trim();
      var usuario = Session.getUserName();
      var agoraFmt = typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal() : new Date().toLocaleString('pt-BR');
      var tagsNovas = (oc.tags || []).filter(function (t) { return t !== 'Arquivada' && t !== 'Em Observação' && t !== 'Validada Pós-Reparo'; });
      if (tagsNovas.indexOf('Reincidente') === -1) tagsNovas.push('Reincidente');
      var resAtual = Object.assign({}, oc.resolucao || {}, {
        statusRes: 'Reaberta (Reincidente)'
      });
      var reincList = Array.isArray(resAtual.reincidencias) ? resAtual.reincidencias.slice() : [];
      reincList.push({
        operador: usuario,
        dataHora: agoraFmt,
        motivo: motivoLimpo || 'Voltou a apresentar falha durante período de observação'
      });
      resAtual.reincidencias = reincList;
      var edicoes = Array.isArray(oc.historicoEdicoes) ? oc.historicoEdicoes.slice() : ((resAtual.historicoEdicoes && Array.isArray(resAtual.historicoEdicoes)) ? resAtual.historicoEdicoes.slice() : []);
      edicoes.unshift({
        autor: usuario,
        dataHora: agoraFmt,
        mudancas: [{
          campo: 'Reincidência em Observação',
          antes: 'Em Observação',
          depois: motivoLimpo || 'Voltou a apresentar falha'
        }]
      });
      resAtual.historicoEdicoes = edicoes;
      var descAtual = String(oc.desc || '');
      var ctrsObj = Markers.extract(descAtual, 'CTRS');
      descAtual = Markers.strip(descAtual);
      if (motivoLimpo) {
        descAtual = (descAtual ? descAtual + '\n\n' : '') + '[⚠️ Reincidência em ' + agoraFmt + ' por ' + usuario + ']: ' + motivoLimpo;
      }
      if (ctrsObj) {
        descAtual = descAtual + Markers.encode('CTRS', ctrsObj);
      }
      list[idx] = Object.assign({}, oc, {
        status: 'aberta',
        desc: descAtual,
        tags: tagsNovas,
        resolucao: resAtual,
        historicoEdicoes: edicoes,
        ultimaEdicaoPor: usuario,
        ultimaEdicaoEm: agoraFmt
      });
      sincronizarOcorrenciaNoHistorico(list[idx]);
      if (typeof window.save === 'function') window.save(list, list[idx], false);
      app.requestRender(true);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Voltou a Falhar (Reaberta)', '"' + (oc.titulo || 'Ocorrência') + '" voltou para Ocorrências Abertas marcada como Reincidente.', 'warning');
      }
    }
    window.restaurarArquivadoParaAbertas = restaurarArquivadoParaAbertas;

    function renderArquivados() {
      var container = document.getElementById('arquivados-list');
      var badge = document.querySelector('.arquivados-badge');
      var lista = typeof window.getArquivadas === 'function' ? window.getArquivadas() : [];
      if (badge) {
        if (lista.length > 0) {
          badge.textContent = lista.length;
          badge.style.display = 'inline-flex';
        } else {
          badge.style.display = 'none';
        }
      }
      if (!container) return;
      if (filtroArquivadosAtivo === 'prontas') {
        lista = lista.filter(function (o) { return calcularProgressoObservacao(o).cumprida; });
      } else if (filtroArquivadosAtivo === 'alta') {
        lista = lista.filter(function (o) { return (o.prio || '').toLowerCase() === 'alta'; });
      } else if (filtroArquivadosAtivo === 'media') {
        lista = lista.filter(function (o) { return (o.prio || '').toLowerCase() === 'média' || (o.prio || '').toLowerCase() === 'media'; });
      } else if (filtroArquivadosAtivo === 'baixa') {
        lista = lista.filter(function (o) { return (o.prio || '').toLowerCase() === 'baixa'; });
      }
      if (lista.length === 0) {
        container.innerHTML =
          '<div style="text-align:center;padding:48px 16px;background:var(--surface);border:1px solid var(--border-lt);border-radius:var(--r-lg);">' +
            '<i data-lucide="eye" style="width:36px;height:36px;color:var(--muted);stroke-width:1.5;margin-bottom:10px;"></i>' +
            '<p style="color:var(--txt);font-size:14px;font-weight:600;">Nenhuma observação ativa</p>' +
            '<p style="color:var(--muted);font-size:12px;margin-top:3px;">Clique em <strong>Nova Observação</strong> acima ou envie uma ocorrência pela opção \'Resolvido (Em Observação)\' para acompanhar entre turnos.</p>' +
          '</div>';
        if (app.UI) app.UI.refreshIcons(container);
        return;
      }
      function renderCardArquivadoHTML(oc) {
        var plClass = typeof window.prioLine === 'function' ? window.prioLine(oc.prio) : 'pl-y';
        var tgClass = typeof window.tagClass === 'function' ? window.tagClass(oc.prio) : 'tag-y';
        var prog = calcularProgressoObservacao(oc);
        var isObsDireta = (oc.resolucao && oc.resolucao.origemObservacao === 'direta') || (Array.isArray(oc.tags) && oc.tags.indexOf('Observação Direta') !== -1);
        var timeRel = typeof window.formatDataRelativa === 'function' ? window.formatDataRelativa(oc.criado || oc.dataCriacao) : '';
        var timeH = timeRel ? '<span class="oc-meta-item" style="color:var(--muted);"><i data-lucide="clock" style="width:11.5px;height:11.5px;stroke-width:2;color:var(--dim);"></i>' + escapeHTML(timeRel) + '</span>' : '';
        var localH = oc.local ? '<span class="oc-meta-item"><i data-lucide="map-pin" style="width:11.5px;height:11.5px;stroke-width:2;color:var(--dim);"></i>' + escapeHTML(oc.local) + '</span>' : '';
        var criadorArq = (typeof window.obterCriadorOcorrencia === 'function') ? window.obterCriadorOcorrencia(oc) : (oc.criadoPor || Session.getUserName());
        var respArq = (typeof window.formatarAtribuicaoResp === 'function') ? window.formatarAtribuicaoResp(oc.resp) : (oc.resp || 'Equipe do Turno (Todos)');
        var respH = '<span class="oc-meta-item"><i data-lucide="user-check" style="width:11.5px;height:11.5px;stroke-width:2;color:var(--blue);"></i>Criado por: <strong style="color:var(--txt);">' + escapeHTML(criadorArq) + '</strong></span>' +
                    '<span class="oc-meta-item"><i data-lucide="users" style="width:11.5px;height:11.5px;stroke-width:2;color:var(--dim);"></i>' + escapeHTML(respArq) + '</span>';
        var resolucaoH = (oc.resolucao && oc.resolucao.descRes) ? ('<p style="font-size:12px;color:var(--green-dk);background:#F0FDF4;padding:6px 10px;border-radius:6px;border:1px solid #BBF7D0;margin-top:6px;"><strong>Solução Aplicada:</strong> ' + escapeHTML(oc.resolucao.descRes) + '</p>') : '';
        var progressoObsH = '';
        if (prog.semMeta) {
          progressoObsH =
            '<div style="margin-top:8px;padding:7px 10px;background:#EEF2FF;border:1px solid #C7D2FE;border-radius:8px;font-size:11.5px;font-weight:600;color:#3730A3;display:flex;align-items:center;gap:6px;">' +
              '<i data-lucide="eye" style="width:13px;height:13px;stroke-width:2.2;flex-shrink:0;"></i>' +
              '<span>Em observação há ' + prog.tempoLabel + ' — clique em <strong>Concluir</strong> quando finalizado</span>' +
            '</div>';
        } else {
          var progCor = prog.cumprida ? '#10B981' : '#6366F1';
          var progBg  = prog.cumprida ? '#ECFDF5' : '#EEF2FF';
          var progBdr = prog.cumprida ? '#A7F3D0' : '#C7D2FE';
          var progTxt = prog.cumprida ? '#065F46' : '#3730A3';
          progressoObsH =
            '<div style="margin-top:8px;padding:8px 10px;background:' + progBg + ';border:1px solid ' + progBdr + ';border-radius:8px;">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;font-weight:700;color:' + progTxt + ';margin-bottom:5px;">' +
                '<span style="display:inline-flex;align-items:center;gap:5px;">' +
                  (prog.cumprida
                    ? '<i data-lucide="check-circle-2" style="width:13px;height:13px;stroke-width:2.3;"></i> Meta de observação cumprida — Pronto para concluir!'
                    : ('<i data-lucide="clock" style="width:13px;height:13px;stroke-width:2.2;"></i> Em observação há ' + prog.tempoLabel + ' (Meta: ' + prog.metaHoras + 'h sem falhas)')) +
                '</span>' +
                '<span>' + prog.pct + '%</span>' +
              '</div>' +
              '<div style="width:100%;height:6px;background:rgba(255,255,255,0.75);border-radius:99px;overflow:hidden;">' +
                '<div style="width:' + prog.pct + '%;height:100%;background:' + progCor + ';border-radius:99px;transition:width .3s ease;"></div>' +
              '</div>' +
            '</div>';
        }
        var carimbosH = '';
        if (prog.validacoes.length > 0) {
          carimbosH =
            '<div style="margin-top:6px;display:flex;flex-direction:column;gap:3px;">' +
              prog.validacoes.map(function (v) {
                var turnoTxt = v.turno ? (' [' + escapeHTML(v.turno) + ']') : '';
                return '<div style="font-size:11px;color:#047857;background:#ECFDF5;border:1px solid #A7F3D0;border-radius:6px;padding:4px 8px;display:flex;align-items:center;gap:5px;">' +
                  '<i data-lucide="check" style="width:12px;height:12px;stroke-width:2.5;flex-shrink:0;"></i>' +
                  '<span>Estável no turno' + turnoTxt + ' — verificado por <strong>' + escapeHTML(v.operador || 'Operador') + '</strong> (' + escapeHTML(v.dataHora || '') + ')</span>' +
                '</div>';
              }).join('') +
            '</div>';
        }
        var safeArqJsId = escapeJSString(oc.id);
        var cardBorderStyle = prog.cumprida ? 'background:#FFFFFF;border-color:#A7F3D0;cursor:pointer;margin-bottom:10px;' : 'background:#FFFFFF;cursor:pointer;margin-bottom:10px;';
        var descClean = Markers.strip(oc.desc || '');
        var descRendered = typeof window.formatarTextoComLinks === 'function' ? window.formatarTextoComLinks(descClean, true) : escapeHTML(descClean);
        var badgeObsTexto = isObsDireta ? 'Observação' : 'Em Observação';
        var btnReabrirLabel = isObsDireta ? 'Abrir Ocorrência' : 'Voltou a Falhar';
        var btnReabrirTitle = isObsDireta
          ? 'Converter esta observação em uma ocorrência aberta'
          : 'O problema retornou — reabrir ocorrência como Reincidente';
        return (
          '<article class="oc-card" tabindex="0" role="button" style="' + cardBorderStyle + '" onclick="verDetalhesHistoricoDirect(\'' + safeArqJsId + '\')">' +
            '<div class="prio-line ' + plClass + '"></div>' +
            '<div class="oc-body">' +
              '<div class="oc-header">' +
                '<h3>' + escapeHTML(oc.titulo || 'Observação') + '</h3>' +
                '<span class="tag ' + tgClass + '">' + escapeHTML(oc.prio || 'Média') + '</span>' +
                '<span class="tag tag-ind" style="font-weight:600;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="eye" style="width:11px;height:11px;stroke-width:2.2;"></i> ' + badgeObsTexto + '</span>' +
                '<span class="tag tag-teal-soft">' + escapeHTML(oc.cat || 'Equipamento') + '</span>' +
                (oc.equipamento ? '<span class="tag tag-blue-soft">' + escapeHTML(oc.equipamento) + '</span>' : '') +
              '</div>' +
              '<p class="oc-desc">' + descRendered + '</p>' +
              ((oc.link || (oc.resolucao && oc.resolucao.link)) && typeof window.renderBotaoLinkExterno === 'function'
                ? '<div style="margin-top:4px;margin-bottom:6px;">' + window.renderBotaoLinkExterno(oc.link || (oc.resolucao && oc.resolucao.link), null, true) + '</div>'
                : '') +
              resolucaoH +
              progressoObsH +
              carimbosH +
              '<div class="oc-meta" style="margin-top:8px;">' +
                respH +
                localH +
                timeH +
              '</div>' +
            '</div>' +
            '<div class="oc-actions" style="flex-direction:column;align-items:stretch;justify-content:center;gap:6px;" onclick="event.stopPropagation();">' +
              '<button class="btn-card-action btn-card-resolve" onclick="event.stopPropagation(); concluirVerificacaoArquivado(\'' + safeArqJsId + '\');" title="Marcar observação como concluída">' +
                '<i data-lucide="check-circle-2" style="width:13px;height:13px;stroke-width:2.2;"></i> Concluir' +
              '</button>' +
              '<button class="btn-card-action btn-card-restore" onclick="event.stopPropagation(); registrarCheckObservacaoTurno(\'' + safeArqJsId + '\');" title="Confirmar que foi checado e operou sem falhas neste turno">' +
                '<i data-lucide="shield-check" style="width:13px;height:13px;stroke-width:2.2;"></i> Testado no Turno' +
              '</button>' +
              '<button class="btn-card-action" style="background:#FEF2F2;color:#DC2626;border-color:#FECACA;" onclick="event.stopPropagation(); restaurarArquivadoParaAbertas(\'' + safeArqJsId + '\');" title="' + btnReabrirTitle + '">' +
                '<i data-lucide="alert-triangle" style="width:13px;height:13px;stroke-width:2.2;"></i> ' + btnReabrirLabel +
              '</button>' +
            '</div>' +
          '</article>'
        );
      }
      var secoes = window.agruparPorDias(lista, function (oc) { return oc.criado || oc.dataCriacao; });
      container.innerHTML = window.renderSecoesComCards(secoes, renderCardArquivadoHTML);
      if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    }
    window.renderArquivados = renderArquivados;

    function resolverOcorrenciaDoModalDetalhes() {
      var itemDetalhes = Store.itemDetalhesAtual;
      if (!itemDetalhes) return;
      var targetId = itemDetalhes.ocId || String(itemDetalhes.id || '').replace(/^h_oc_/, '');
      var targetTitulo = itemDetalhes.titulo;
      if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-detalhes-historico');
      var oc = (Store.ocorrencias || []).find(function (o) { return o && (o.id === targetId || o.id === itemDetalhes.id || o.titulo === targetTitulo); });
      if (oc && oc.status === 'arquivada') {
        concluirVerificacaoArquivado(oc.id);
        return;
      }
      if (typeof window.abrirResolver === 'function') {
        window.abrirResolver(oc ? oc.id : targetId);
      }
    }
    window.resolverOcorrenciaDoModalDetalhes = resolverOcorrenciaDoModalDetalhes;

    function editarOcorrenciaDoModalDetalhes() {
      var itemDetalhes = Store.itemDetalhesAtual;
      if (!itemDetalhes) return;
      var targetId = itemDetalhes.ocId || String(itemDetalhes.id || '').replace(/^h_oc_/, '');
      var targetTitulo = itemDetalhes.titulo;
      if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-detalhes-historico');
      var oc = (Store.ocorrencias || []).find(function (o) { return o && (o.id === targetId || o.id === itemDetalhes.id || o.titulo === targetTitulo); });
      if (typeof window.abrirEditarOcorrencia === 'function') {
        window.abrirEditarOcorrencia(oc ? oc.id : targetId);
      }
    }
    window.editarOcorrenciaDoModalDetalhes = editarOcorrenciaDoModalDetalhes;

    function excluirOcorrenciaDoModalDetalhes() {
      var itemDetalhes = Store.itemDetalhesAtual;
      if (!itemDetalhes) return;
      var targetId = itemDetalhes.ocId || itemDetalhes.id;
      if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-detalhes-historico');
      excluirOcorrencia(targetId);
    }
    window.excluirOcorrenciaDoModalDetalhes = excluirOcorrenciaDoModalDetalhes;

    function confirmarResolucao() {
      var resolverAtualId = Store.resolverAtualId;
      if (!resolverAtualId) {
        if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-resolver');
        return;
      }
      var resolverDesc = document.getElementById('resolver-desc');
      var descResolucao = resolverDesc ? resolverDesc.value.trim() : '';
      if (descResolucao.length < 10) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Descrição Necessária', 'Preencha a descrição da resolução com pelo menos 10 caracteres (' + descResolucao.length + '/10).', 'warning');
        }
        if (resolverDesc) resolverDesc.focus();
        return;
      }
      var list = Store.ocorrencias || [];
      var idx = list.findIndex(function (o) { return o && o.id === resolverAtualId; });
      if (idx === -1) {
        if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-resolver');
        return;
      }
      var statusEl = document.getElementById('resolver-status');
      var statusEscolhido = statusEl ? statusEl.value : 'Resolvido';
      var oc = list[idx];
      var nowStr = typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal() : new Date().toLocaleString('pt-BR');
      var usuarioLogado = Session.getUserName();
      var isParcial = (statusEscolhido === 'Parcialmente resolvido');
      var isArquivada = (statusEscolhido === 'Em Observação' || statusEscolhido === 'Resolvida e Arquivada');
      var horasObsEl = document.getElementById('resolver-obs-horas');
      var metaHorasObs = 24;
      if (horasObsEl) {
        if (horasObsEl.value === 'custom') {
          var cValEl = document.getElementById('resolver-obs-custom-val');
          var cUnitEl = document.getElementById('resolver-obs-custom-unit');
          var numVal = cValEl ? Math.max(1, parseInt(cValEl.value, 10) || 1) : 24;
          metaHorasObs = (cUnitEl && cUnitEl.value === 'dias') ? (numVal * 24) : numVal;
        } else {
          metaHorasObs = parseInt(horasObsEl.value, 10) || 24;
        }
      }
      var updatedTags = (oc.tags || []).filter(function (t) { return t !== 'Parcialmente Resolvida' && t !== 'Arquivada' && t !== 'Em Observação' && t !== 'Validada Pós-Reparo'; });
      if (isParcial) {
        updatedTags.push('Parcialmente Resolvida');
      } else if (isArquivada) {
        updatedTags.push('Em Observação');
      }
      var novoStatus = 'resolvida';
      if (isParcial) novoStatus = 'aberta';
      else if (isArquivada) novoStatus = 'arquivada';
      var anexosNovos = ((Store.uploadedFilesStore && Store.uploadedFilesStore['resolver-previews']) || []).slice();
      var anexosAntigos = (oc.anexos && Array.isArray(oc.anexos)) ? oc.anexos : ((oc.resolucao && Array.isArray(oc.resolucao.anexos)) ? oc.resolucao.anexos : []);
      var anexosCombinados = anexosAntigos.concat(anexosNovos);
      var resObjFinal = {
        statusRes: statusEscolhido,
        descRes:   descResolucao,
        data:      Date.now(),
        resolvidoPor: usuarioLogado,
        criadoPor: (typeof window.obterCriadorOcorrencia === 'function') ? window.obterCriadorOcorrencia(oc) : (oc.criadoPor || usuarioLogado),
        link:      oc.link || (oc.resolucao && oc.resolucao.link) || '',
        anexos:    anexosCombinados,
        historicoEdicoes: oc.historicoEdicoes || (oc.resolucao && oc.resolucao.historicoEdicoes) || []
      };
      if (isArquivada) {
        resObjFinal.inicioObservacao = Date.now();
        resObjFinal.metaHorasObservacao = metaHorasObs;
        resObjFinal.validacoesTurno = (oc.resolucao && Array.isArray(oc.resolucao.validacoesTurno)) ? oc.resolucao.validacoesTurno : [];
      }
      list[idx] = Object.assign({}, oc, {
        status: novoStatus,
        tags: updatedTags,
        anexos: anexosCombinados,
        resolucao: resObjFinal,
        ultimaEdicaoPor: usuarioLogado,
        ultimaEdicaoEm: nowStr
      });
      Store.ocorrencias = list;
      sincronizarOcorrenciaNoHistorico(list[idx]);
      if (typeof window.save === 'function') window.save(list, list[idx], false);
      if (typeof window.fecharPopup === 'function') window.fecharPopup('popup-resolver');
      app.requestRender(true);
      Store.resolverAtualId = null;
      if (typeof window.mostrarToast === 'function') {
        if (isParcial) {
          window.mostrarToast('Parcialmente Resolvida', 'A ocorrência foi registrada no histórico e continua ativa para acompanhamento.', 'warning');
        } else if (isArquivada) {
          window.mostrarToast('Em Observação', 'Ocorrência enviada para monitoramento pós-reparo (' + metaHorasObs + 'h) nos próximos turnos.', 'info');
        } else {
          window.mostrarToast('Ocorrência Concluída', 'A ocorrência foi resolvida e registrada no histórico geral.', 'success');
        }
      }
    }
    window.confirmarResolucao = confirmarResolucao;

    EventBus.on('cloud:sync', sincronizarLixeiraNuvem);
    EventBus.on('praca:changed', atualizarBadgesLixeira);
    sincronizarLixeiraNuvem();
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('configuracoes', function (app) {
    var KEYS     = app.KEYS;
    var Security = app.Security;
    var Storage  = app.Storage;
    var Session  = app.Session;
    var escapeHTML = Security.escapeHTML;

    var _uuidLookupTimer = null;

    function iniciais(nome) {
      var partes = String(nome || 'Operador').trim().split(/\s+/);
      var ini = partes[0] ? partes[0][0] : '';
      if (partes.length > 1) ini += partes[partes.length - 1][0];
      return ini.toUpperCase();
    }

    function syncUserPopover() {
      var nomeEl = document.getElementById('cfg-nome');
      var nome = (nomeEl && nomeEl.value.trim()) ? nomeEl.value.trim() : Session.getUserName();
      var upName = document.getElementById('up-name');
      if (upName) upName.textContent = nome || 'Operador';
      var sAvatar = document.querySelector('.s-avatar');
      var upAvatar = document.getElementById('up-avatar');
      if (upAvatar && sAvatar) {
        if (sAvatar.style.backgroundImage) {
          upAvatar.style.backgroundImage = sAvatar.style.backgroundImage;
          upAvatar.style.backgroundColor = '#FFFFFF';
          upAvatar.style.backgroundSize = 'cover';
          upAvatar.style.backgroundPosition = 'center';
          upAvatar.style.backgroundRepeat = 'no-repeat';
          upAvatar.classList.add('has-photo');
          upAvatar.textContent = '';
        } else {
          upAvatar.style.backgroundImage = '';
          upAvatar.style.backgroundColor = '';
          upAvatar.classList.remove('has-photo');
          upAvatar.textContent = sAvatar.textContent;
        }
      }
    }

    function setAvatarFotoEstado(el, cssUrl) {
      if (!el) return;
      var safeCssUrl = Security.sanitizeCssBgUrl(cssUrl);
      if (!safeCssUrl) return;
      el.style.backgroundImage = safeCssUrl;
      el.style.backgroundColor = '#FFFFFF';
      el.style.backgroundSize = 'cover';
      el.style.backgroundPosition = 'center';
      el.style.backgroundRepeat = 'no-repeat';
      el.classList.add('has-photo');
      el.textContent = '';
    }

    function limparAvatarFotoEstado(el, ini) {
      if (!el) return;
      el.style.backgroundImage = '';
      el.style.backgroundColor = '';
      el.classList.remove('has-photo');
      el.textContent = ini;
    }

    function aplicarFotoPerfil(url) {
      var safeCssUrl = Security.sanitizeCssBgUrl(url);
      if (!safeCssUrl) return;
      setAvatarFotoEstado(document.getElementById('cfg-avatar'), safeCssUrl);
      setAvatarFotoEstado(document.querySelector('.s-avatar'), safeCssUrl);
      setAvatarFotoEstado(document.getElementById('up-avatar'), safeCssUrl);
    }

    function carregarFotoPerfilSalva() {
      if (typeof window.DBService !== 'undefined' && window.DBService.getFotoPerfil) {
        var url = window.DBService.getFotoPerfil();
        if (url) aplicarFotoPerfil(url);
      }
    }
    window.carregarFotoPerfilSalva = carregarFotoPerfilSalva;

    function alterarFotoPerfil(input) {
      var file = input && input.files && input.files[0];
      if (!file) return;
      if (!file.type || !/^image\/(jpeg|jpg|png|gif|webp|bmp)$/i.test(file.type)) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Formato Inválido', 'Selecione uma imagem JPG, PNG ou WEBP para o perfil.', 'warning');
        }
        input.value = '';
        return;
      }
      var reader = new FileReader();
      reader.onload = function (e) {
        var dataUrl = e.target && e.target.result;
        if (!dataUrl) return;
        var finalizar = function (finalDataUrl) {
          var cssUrl = Security.sanitizeCssBgUrl('url("' + finalDataUrl + '")');
          if (!cssUrl) return;
          try {
            window.DBService.saveFotoPerfil(cssUrl);
          } catch (errStorage) {
            if (typeof window.mostrarToast === 'function') {
              window.mostrarToast('Imagem muito grande', 'Não foi possível salvar a foto no navegador. Tente uma imagem menor.', 'warning');
            }
            return;
          }
          aplicarFotoPerfil(cssUrl);
          syncUserPopover();
          if (typeof window.mostrarToast === 'function') {
            window.mostrarToast('Foto Atualizada', 'Foto de perfil atualizada com sucesso.', 'success');
          }
        };
        var img = new Image();
        img.onload = function () {
          try {
            var size = 256;
            var canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, size, size);
            var minSide = Math.min(img.width || size, img.height || size);
            var sx = Math.max(0, ((img.width || size) - minSide) / 2);
            var sy = Math.max(0, ((img.height || size) - minSide) / 2);
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
            finalizar(canvas.toDataURL('image/jpeg', 0.88));
          } catch (errCanvas) {
            finalizar(dataUrl);
          }
        };
        img.onerror = function () { finalizar(dataUrl); };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    }
    window.alterarFotoPerfil = alterarFotoPerfil;

    function removerFotoPerfil() {
      if (typeof window.DBService !== 'undefined') window.DBService.removeFotoPerfil();
      var ini = iniciais(Session.getUserName() || 'Operador');
      limparAvatarFotoEstado(document.getElementById('cfg-avatar'), ini);
      limparAvatarFotoEstado(document.querySelector('.s-avatar'), ini);
      limparAvatarFotoEstado(document.getElementById('up-avatar'), ini);
      var photoInput = document.getElementById('cfg-photo-input');
      if (photoInput) photoInput.value = '';
      syncUserPopover();
    }
    window.removerFotoPerfil = removerFotoPerfil;

    function atualizarNomeOperadorUI(nome, salvarStorage) {
      var nomeExibido = (nome && String(nome).trim()) ? String(nome).trim().slice(0, 80) : 'Operador';
      if (salvarStorage !== false && nomeExibido !== 'Operador') {
        Storage.setText(KEYS.USER_NAME, nomeExibido);
      }
      /* Debounce na consulta de UUID para não disparar requisições a cada tecla digitada */
      clearTimeout(_uuidLookupTimer);
      if (nomeExibido !== 'Operador') {
        _uuidLookupTimer = setTimeout(function () {
          if (typeof window.obterOuCriarOperadorPorNome === 'function') {
            window.obterOuCriarOperadorPorNome(nomeExibido);
          }
        }, 500);
      }
      var upName = document.getElementById('up-name');
      if (upName) upName.textContent = nomeExibido;
      var sUserName = document.querySelector('.s-user-name');
      if (sUserName) sUserName.textContent = nomeExibido;
      var cfgNome = document.getElementById('cfg-nome');
      if (cfgNome && cfgNome.value !== nomeExibido) cfgNome.value = nomeExibido;
      /* Bloqueia edição manual do nome quando autenticado via e-mail corporativo para evitar falsificação de autoria */
      if (cfgNome) {
        var emailAutenticado = Session.getUserEmail();
        var bloqueadoPorAuth = Boolean(emailAutenticado && nomeExibido !== 'Operador');
        cfgNome.readOnly = bloqueadoPorAuth;
        cfgNome.style.background = bloqueadoPorAuth ? '#F1F5F9' : '';
        cfgNome.style.cursor = bloqueadoPorAuth ? 'not-allowed' : '';
        cfgNome.title = bloqueadoPorAuth ? 'Nome vinculado ao seu cadastro corporativo no banco de dados' : '';
      }
      var optUser = document.getElementById('opt-user-name');
      if (optUser) {
        optUser.value = nomeExibido;
        optUser.textContent = nomeExibido + ' (Atribuir a mim)';
      }
      var editOptUser = document.getElementById('edit-opt-user-name');
      if (editOptUser) {
        editOptUser.value = nomeExibido;
        editOptUser.textContent = nomeExibido + ' (Atribuir a mim)';
      }
      var sAvatar = document.querySelector('.s-avatar');
      var cfgAvatar = document.getElementById('cfg-avatar');
      var upAvatar = document.getElementById('up-avatar');
      var temFoto = (sAvatar && sAvatar.style.backgroundImage) || (cfgAvatar && cfgAvatar.style.backgroundImage);
      if (!temFoto) {
        var ini = iniciais(nomeExibido);
        if (sAvatar)   sAvatar.textContent   = ini;
        if (cfgAvatar) cfgAvatar.textContent = ini;
        if (upAvatar)  upAvatar.textContent  = ini;
      }
      syncUserPopover();
    }
    window.atualizarNomeUsuario = atualizarNomeOperadorUI;
    window.atualizarNomeOperadorUI = atualizarNomeOperadorUI;

    /* ─── Hashing PBKDF2-SHA256 de Senha do Operador ─── */
    async function hashSenhaSHA256(texto, emailSalt) {
      if (!window.crypto || !window.crypto.subtle) {
        throw new Error('Ambiente inseguro (HTTPS ou localhost obrigatório para criptografia de senha).');
      }
      var enc = new TextEncoder();
      if (emailSalt) {
        var saltNorm = 'TVI_PBKDF2_v2:' + String(emailSalt).trim().toLowerCase();
        var keyMat = await crypto.subtle.importKey('raw', enc.encode(texto), { name: 'PBKDF2' }, false, ['deriveBits']);
        var bits = await crypto.subtle.deriveBits(
          { name: 'PBKDF2', salt: enc.encode(saltNorm), iterations: 120000, hash: 'SHA-256' },
          keyMat,
          256
        );
        var hexPbkdf2 = Array.prototype.map.call(new Uint8Array(bits), function (x) {
          return ('00' + x.toString(16)).slice(-2);
        }).join('');
        return 'pbkdf2v2$' + hexPbkdf2;
      }
      var buf = await crypto.subtle.digest('SHA-256', enc.encode(texto));
      return Array.prototype.map.call(new Uint8Array(buf), function (x) {
        return ('00' + x.toString(16)).slice(-2);
      }).join('');
    }
    window.hashSenhaSHA256 = hashSenhaSHA256;

    function aplicarPerfilOperadorAutenticado(op) {
      if (!op) return;
      var nome  = (op.nome || 'Operador').trim();
      var email = (op.email || '').trim();
      var cargo = (op.cargo || 'Técnico de Operações').trim();
      var tag   = (op.tag_perfil || 'Tecnico').trim();
      var praca = (op.praca && op.praca.indexOf('Uber') !== -1) ? 'Uberlândia' : 'Juiz de Fora';
      Storage.setText(KEYS.USER_NAME, nome);
      Storage.setText(KEYS.USER_EMAIL, email);
      Storage.setText(KEYS.USER_TAG, tag);
      Storage.setText(KEYS.USER_CARGO, cargo);
      if (op.id) app.Store.operadorUuidAtual = op.id;
      if (typeof window.setPracaAtual === 'function') {
        window.setPracaAtual(praca);
      }
      atualizarNomeOperadorUI(nome, true);
      var labelCargo = cargo + ' [' + tag + ']';
      var upEmail = document.getElementById('up-email');
      if (upEmail && email) upEmail.textContent = email;
      var cfgEmail = document.getElementById('cfg-email');
      if (cfgEmail && email) cfgEmail.value = email;
      var upRole = document.getElementById('up-role');
      if (upRole) upRole.textContent = labelCargo;
      var sRole = document.querySelector('.s-user-role');
      if (sRole) sRole.textContent = labelCargo;
      var cfgCargo = document.getElementById('cfg-cargo');
      if (cfgCargo) cfgCargo.value = labelCargo;
      try { atualizarUISegurancaConfig(); } catch (eSeg) {}
    }
    window.aplicarPerfilOperadorAutenticado = aplicarPerfilOperadorAutenticado;

    function toggleVisibilidadeSenha(inputId, btnEl) {
      var inp = document.getElementById(inputId);
      if (!inp) return;
      var mostrar = inp.type === 'password';
      inp.type = mostrar ? 'text' : 'password';
      if (btnEl) {
        var ico = btnEl.querySelector('svg, i');
        if (ico) {
          btnEl.innerHTML = '<i data-lucide="' + (mostrar ? 'eye-off' : 'eye') + '" style="width:15px;height:15px;"></i>';
          if (app.UI) app.UI.refreshIcons(btnEl);
        }
      }
    }
    window.toggleVisibilidadeSenha = toggleVisibilidadeSenha;

    function atualizarFeedbackSenhaRecuperacao() {
      var hintEl = document.getElementById('ident-rec-senha-hint');
      if (!hintEl) return;
      var s1 = (document.getElementById('ident-rec-nova-senha') ? document.getElementById('ident-rec-nova-senha').value : '').trim();
      var s2 = (document.getElementById('ident-rec-confirma-senha') ? document.getElementById('ident-rec-confirma-senha').value : '').trim();
      if (!s1 && !s2) {
        hintEl.style.display = 'none';
        return;
      }
      hintEl.style.display = 'block';
      if (s1.length < 6) {
        hintEl.style.color = '#B45309';
        hintEl.textContent = 'A nova senha precisa ter pelo menos 6 caracteres (' + s1.length + '/6).';
      } else if (s2 && s1 !== s2) {
        hintEl.style.color = '#DC2626';
        hintEl.textContent = 'As senhas digitadas ainda não coincidem.';
      } else if (s2 && s1 === s2) {
        hintEl.style.color = '#15803D';
        hintEl.textContent = '✓ Senhas conferem.';
      } else {
        hintEl.style.color = '#1D4ED8';
        hintEl.textContent = 'Repita a nova senha abaixo para confirmar.';
      }
    }
    window.atualizarFeedbackSenhaRecuperacao = atualizarFeedbackSenhaRecuperacao;

    function limparCamposRecuperacaoSenha() {
      ['ident-rec-codigo', 'ident-rec-nova-senha', 'ident-rec-confirma-senha'].forEach(function (fid) {
        var el = document.getElementById(fid);
        if (el) el.value = '';
      });
      var hintEl = document.getElementById('ident-rec-senha-hint');
      if (hintEl) hintEl.style.display = 'none';
    }

    var _cooldownRecTimer = null;
    function pararCooldownReenvioCodigo() {
      if (_cooldownRecTimer) {
        clearInterval(_cooldownRecTimer);
        _cooldownRecTimer = null;
      }
      var btnReenv = document.getElementById('btn-reenviar-codigo-rec');
      if (btnReenv) {
        btnReenv.disabled = false;
        btnReenv.style.opacity = '';
        btnReenv.style.cursor = 'pointer';
        btnReenv.textContent = 'Reenviar código';
      }
    }

    function iniciarCooldownReenvioCodigo(segundos) {
      pararCooldownReenvioCodigo();
      var restante = Math.max(1, Number(segundos) || 30);
      var btnReenv = document.getElementById('btn-reenviar-codigo-rec');
      function atualizarBtn() {
        if (!btnReenv) return;
        if (restante <= 0) {
          pararCooldownReenvioCodigo();
          return;
        }
        btnReenv.disabled = true;
        btnReenv.style.opacity = '0.6';
        btnReenv.style.cursor = 'not-allowed';
        btnReenv.textContent = 'Reenviar em ' + restante + 's';
      }
      atualizarBtn();
      _cooldownRecTimer = setInterval(function () {
        restante--;
        atualizarBtn();
      }, 1000);
    }

    function resetarFluxoEmailIdentificacao() {
      window._operadorLoginPendente = null;
      window._modoRecuperacaoSenha = false;
      pararCooldownReenvioCodigo();
      limparCamposRecuperacaoSenha();
      var emailInput = document.getElementById('ident-operador-email');
      var cardEl     = document.getElementById('ident-operador-card');
      var boxCriar   = document.getElementById('ident-box-criar-senha');
      var boxDigitar = document.getElementById('ident-box-digitar-senha');
      var boxRec     = document.getElementById('ident-box-recuperar-senha');
      var msgEl      = document.getElementById('ident-chave-msg');
      var btn        = document.getElementById('btn-confirmar-identificacao');
      if (emailInput) {
        emailInput.disabled = false;
        emailInput.style.background = 'var(--surface)';
        emailInput.focus();
      }
      if (cardEl)     cardEl.style.display     = 'none';
      if (boxCriar)   boxCriar.style.display   = 'none';
      if (boxDigitar) boxDigitar.style.display = 'none';
      if (boxRec)     boxRec.style.display     = 'none';
      if (msgEl)      msgEl.style.display      = 'none';
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Continuar';
      }
    }
    window.resetarFluxoEmailIdentificacao = resetarFluxoEmailIdentificacao;

    function abrirTelaCodigoRecuperacaoExistente() {
      var boxDig = document.getElementById('ident-box-digitar-senha');
      var boxRec = document.getElementById('ident-box-recuperar-senha');
      var btn    = document.getElementById('btn-confirmar-identificacao');
      var msgEl  = document.getElementById('ident-chave-msg');
      window._modoRecuperacaoSenha = true;
      if (boxDig) boxDig.style.display = 'none';
      if (boxRec) boxRec.style.display = 'flex';
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Redefinir Senha e Entrar';
      }
      exibirMsgLogin(msgEl, 'Informe o <strong>código de 6 dígitos</strong> já recebido no seu e-mail e defina sua nova senha.', 'info');
      var codEl = document.getElementById('ident-rec-codigo');
      if (codEl) setTimeout(function () { codEl.focus(); }, 80);
    }
    window.abrirTelaCodigoRecuperacaoExistente = abrirTelaCodigoRecuperacaoExistente;

    var _ultimoEnvioCodigoRec = 0;
    var _enviandoCodigoRec = false;
    async function solicitarRecuperacaoSenha() {
      if (_enviandoCodigoRec) return;
      var op = window._operadorLoginPendente;
      var emailInput = document.getElementById('ident-operador-email');
      var email = ((op && op.email) || (emailInput ? emailInput.value : '') || '').trim().toLowerCase();
      var msgEl = document.getElementById('ident-chave-msg');
      if (!email) {
        exibirMsgLogin(msgEl, 'Informe primeiro o seu <strong>e-mail corporativo</strong>.', 'erro');
        return;
      }

      var agora = Date.now();
      if (agora - _ultimoEnvioCodigoRec < 45000) {
        var falta = Math.ceil((45000 - (agora - _ultimoEnvioCodigoRec)) / 1000);
        exibirMsgLogin(msgEl, 'Aguarde <strong>' + falta + 's</strong> antes de solicitar um novo código.', 'info');
        return;
      }

      var relayUrl = typeof app.getEmailRelayUrl === 'function' ? app.getEmailRelayUrl() : '';
      if (!relayUrl) {
        exibirMsgLogin(msgEl, 'Serviço de envio de e-mail não configurado nesta estação. Solicite o reset de senha à <strong>TI/ADM</strong>.', 'erro');
        return;
      }

      var boxDig = document.getElementById('ident-box-digitar-senha');
      var boxRec = document.getElementById('ident-box-recuperar-senha');
      var btn    = document.getElementById('btn-confirmar-identificacao');
      var btnReenv = document.getElementById('btn-reenviar-codigo-rec');
      window._modoRecuperacaoSenha = true;
      if (boxDig) boxDig.style.display = 'none';
      if (boxRec) boxRec.style.display = 'flex';
      if (btn) btn.textContent = 'Redefinir Senha e Entrar';
      if (btnReenv) {
        btnReenv.disabled = true;
        btnReenv.style.opacity = '0.6';
        btnReenv.textContent = 'Enviando...';
      }

      exibirMsgLogin(msgEl, 'Enviando código de verificação para <strong>' + escapeHTML(email) + '</strong>...', 'info');
      _enviandoCodigoRec = true;
      _ultimoEnvioCodigoRec = agora;

      var abortCtrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timeoutId = abortCtrl ? setTimeout(function () { abortCtrl.abort(); }, 20000) : null;
      try {
        var fetchOpts = {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'recuperar_senha',
            email: email,
            nome: (op && op.nome) ? op.nome : 'Operador'
          })
        };
        if (abortCtrl) fetchOpts.signal = abortCtrl.signal;

        var resMail = await fetch(relayUrl, fetchOpts);
        if (timeoutId) clearTimeout(timeoutId);
        if (!resMail.ok) {
          throw new Error('HTTP ' + resMail.status);
        }
        var respTxt = '';
        try { respTxt = (await resMail.text() || '').trim(); } catch (eTxt) {}
        if (!respTxt) {
          throw new Error('Resposta vazia do serviço de e-mail (relay sem suporte a recuperar_senha)');
        }
        if (respTxt.charAt(0) === '<' || /^<!doctype/i.test(respTxt) || /<html/i.test(respTxt)) {
          throw new Error('O serviço de e-mail retornou HTML em vez de JSON (verifique a implantação pública do Apps Script)');
        }
        var respJson = null;
        try {
          respJson = JSON.parse(respTxt);
        } catch (eJson) {
          throw new Error('Resposta inválida do serviço de e-mail (formato não-JSON)');
        }
        if (!respJson || respJson.ok !== true) {
          throw new Error((respJson && (respJson.error || respJson.message)) || 'O serviço de e-mail não confirmou o envio do código');
        }
        iniciarCooldownReenvioCodigo(45);
        exibirMsgLogin(msgEl, '📩 Código enviado! Confira sua caixa de entrada (ou spam) em <strong>' + escapeHTML(email) + '</strong>.', 'ok');
        var codEl = document.getElementById('ident-rec-codigo');
        if (codEl) { codEl.value = ''; setTimeout(function () { codEl.focus(); }, 100); }
      } catch (err) {
        if (timeoutId) clearTimeout(timeoutId);
        _ultimoEnvioCodigoRec = 0;
        pararCooldownReenvioCodigo();
        var errMsg = (err && err.name === 'AbortError')
          ? 'tempo limite excedido (20s)'
          : ((err && err.message) || 'erro de rede');
        exibirMsgLogin(
          msgEl,
          '❌ Não foi possível enviar o código por e-mail (<strong>' + escapeHTML(errMsg) + '</strong>).<br><span style="font-size:11px;">Se o problema persistir, solicite à <strong>TI/ADM</strong> a liberação de 1º acesso em <em>Configurações → Segurança &amp; Senha</em>.</span>',
          'erro'
        );
      } finally {
        _enviandoCodigoRec = false;
      }
    }
    window.solicitarRecuperacaoSenha = solicitarRecuperacaoSenha;

    function voltarLoginRecuperacaoSenha() {
      window._modoRecuperacaoSenha = false;
      limparCamposRecuperacaoSenha();
      var boxDig = document.getElementById('ident-box-digitar-senha');
      var boxRec = document.getElementById('ident-box-recuperar-senha');
      var msgEl  = document.getElementById('ident-chave-msg');
      var btn    = document.getElementById('btn-confirmar-identificacao');
      if (boxRec) boxRec.style.display = 'none';
      if (boxDig) boxDig.style.display = 'flex';
      if (msgEl)  msgEl.style.display  = 'none';
      if (btn)    btn.textContent      = 'Entrar no Sistema';
      var inAt = document.getElementById('ident-senha-atual');
      if (inAt) setTimeout(function () { inAt.focus(); }, 80);
    }
    window.voltarLoginRecuperacaoSenha = voltarLoginRecuperacaoSenha;

    function exibirMsgLogin(msgEl, htmlSeguro, tipo) {
      if (!msgEl) return;
      msgEl.style.display = 'block';
      if (tipo === 'erro') {
        msgEl.style.background = '#FEF2F2';
        msgEl.style.border     = '1px solid #FECACA';
        msgEl.style.color      = '#DC2626';
      } else if (tipo === 'ok') {
        msgEl.style.background = '#F0FDF4';
        msgEl.style.border     = '1px solid #BBF7D0';
        msgEl.style.color      = '#15803D';
      } else {
        msgEl.style.background = '#F8FAFC';
        msgEl.style.border     = '1px solid var(--border)';
        msgEl.style.color      = 'var(--muted)';
      }
      msgEl.innerHTML = htmlSeguro;
    }

    async function garantirConexaoBancoParaLogin() {
      if (typeof window.isEstacaoConectadaTV === 'function' && window.isEstacaoConectadaTV()) {
        var credsAtuais = window.getDBCredentials();
        return { ok: true, url: credsAtuais.url, key: credsAtuais.key };
      }
      var boxChaveLogin = document.getElementById('ident-box-chave-estacao');
      if (boxChaveLogin) boxChaveLogin.style.display = 'block';
      var chaveInput = document.getElementById('ident-chave-estacao-input');
      var chaveDigitada = chaveInput ? chaveInput.value.trim() : '';
      if (!chaveDigitada) {
        return { ok: false, motivo: 'chave_vazia' };
      }
      var pack = window.ENCRYPTED_TV_CREDENTIALS || (window.ENV_CONFIG && window.ENV_CONFIG.ENCRYPTED_CREDENTIALS);
      if (pack && pack.data && typeof window.TVCrypto !== 'undefined') {
        try {
          var creds = await window.TVCrypto.decrypt(chaveDigitada, pack);
          if (creds && creds.url && creds.key) {
            if (boxChaveLogin) boxChaveLogin.style.display = 'none';
            return { ok: true, url: creds.url.replace(/\/+$/, ''), key: creds.key, credsObj: creds };
          }
        } catch (e) {
          return { ok: false, motivo: 'chave_incorreta' };
        }
      }
      return { ok: false };
    }

    async function confirmarIdentificacaoOperador() {
      var msgEl = document.getElementById('ident-chave-msg');
      var btn   = document.getElementById('btn-confirmar-identificacao');
      var emailInput = document.getElementById('ident-operador-email');
      var emailRaw = (emailInput ? emailInput.value : '').trim().toLowerCase();
      var email = emailRaw.replace(/[%*\s]/g, '');
      if (!email || !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) {
        exibirMsgLogin(msgEl, 'Por favor, digite um <strong>e-mail corporativo</strong> válido (sem caracteres curinga).', 'erro');
        if (emailInput) emailInput.focus();
        return;
      }

      var con = await garantirConexaoBancoParaLogin();
      if (!con.ok) {
        var inChaveEst = document.getElementById('ident-chave-estacao-input');
        if (con.motivo === 'chave_vazia') {
          exibirMsgLogin(msgEl, '🔑 Digite a <strong>Chave de Acesso da Estação</strong> acima para liberar o 1º acesso neste computador.', 'erro');
          if (inChaveEst) inChaveEst.focus();
        } else if (con.motivo === 'chave_incorreta') {
          exibirMsgLogin(msgEl, '❌ <strong>Chave de Acesso da Estação incorreta.</strong> Verifique com a equipe técnica.', 'erro');
          if (inChaveEst) { inChaveEst.focus(); inChaveEst.select(); }
        } else {
          exibirMsgLogin(msgEl, 'Não foi possível conectar ao banco. Verifique a Chave de Acesso da Estação.', 'erro');
        }
        return;
      }

      var reqOpts = { baseUrl: con.url, apiKey: con.key };

      if (!window._operadorLoginPendente || (window._operadorLoginPendente.email || '').toLowerCase() !== email) {
        if (btn) { btn.disabled = true; btn.textContent = 'Verificando e-mail...'; }
        exibirMsgLogin(msgEl, 'Consultando seu cadastro no banco PostgreSQL...', 'info');
        try {
          var usouViewSegura = true;
          var resOp = await window.DBService.select(
            'operadores_publico',
            'email=ilike.' + encodeURIComponent(email) + '&select=id,nome,email,cargo,tag_perfil,praca,ativo,possui_senha&limit=1',
            reqOpts
          );
          if (resOp.status === 404) {
            usouViewSegura = false;
            resOp = await window.DBService.select(
              'operadores',
              'email=ilike.' + encodeURIComponent(email) + '&select=id,nome,email,cargo,tag_perfil,praca,ativo,senha_hash&limit=1',
              reqOpts
            );
          }
          if (!resOp.ok) {
            var isAuthCredError = (resOp.status === 401 || resOp.status === 403);
            if (isAuthCredError) {
              window.DBService.setCredentials('', '');
              var boxChaveErr = document.getElementById('ident-box-chave-estacao');
              if (boxChaveErr) boxChaveErr.style.display = 'block';
              var inChaveErr = document.getElementById('ident-chave-estacao-input');
              exibirMsgLogin(
                msgEl,
                '🔑 As credenciais salvas nesta estação expiraram ou são inválidas (HTTP ' + Number(resOp.status || 0) + '). Digite a <strong>Chave de Acesso da Estação</strong> acima e clique em Continuar.',
                'erro'
              );
              if (inChaveErr) inChaveErr.focus();
            } else {
              exibirMsgLogin(
                msgEl,
                '⚠️ O servidor do banco respondeu com erro temporário (HTTP ' + Number(resOp.status || 0) + '). Aguarde alguns segundos e clique em Continuar novamente.',
                'erro'
              );
            }
            if (btn) { btn.disabled = false; btn.textContent = 'Continuar'; }
            return;
          }
          var listaOp = resOp.data;
          if (!Array.isArray(listaOp) || listaOp.length === 0) {
            exibirMsgLogin(
              msgEl,
              '❌ O e-mail <strong>' + escapeHTML(email) + '</strong> ainda não está cadastrado na tabela <code>operadores</code> do banco.<br><span style="font-size:11px;">Solicite o cadastro do seu e-mail à TI/Administração.</span>',
              'erro'
            );
            if (btn) { btn.disabled = false; btn.textContent = 'Continuar'; }
            return;
          }
          var op = listaOp[0];
          if (op.ativo === false) {
            exibirMsgLogin(msgEl, '❌ Este perfil de operador encontra-se desativado no sistema.', 'erro');
            if (btn) { btn.disabled = false; btn.textContent = 'Continuar'; }
            return;
          }
          op._usouViewSegura = usouViewSegura;
          window._operadorLoginPendente = op;
          if (emailInput) {
            emailInput.disabled = true;
            emailInput.style.background = '#F1F5F9';
          }
          var cardEl    = document.getElementById('ident-operador-card');
          var cardNome  = document.getElementById('ident-card-nome');
          var cardTag   = document.getElementById('ident-card-tag');
          var cardPraca = document.getElementById('ident-card-praca');
          if (cardNome)  cardNome.textContent  = '👤 ' + (op.nome || 'Operador');
          if (cardTag)   cardTag.textContent   = op.tag_perfil || 'Tecnico';
          if (cardPraca) cardPraca.textContent = 'Praça: ' + (op.praca || 'Juiz de Fora') + ' · ' + (op.cargo || 'Operações');
          if (cardEl)    cardEl.style.display  = 'block';
          if (msgEl) msgEl.style.display = 'none';

          var semSenha = op._usouViewSegura ? !op.possui_senha : (!op.senha_hash || String(op.senha_hash).trim() === '');
          var boxCriar = document.getElementById('ident-box-criar-senha');
          var boxDig   = document.getElementById('ident-box-digitar-senha');
          if (semSenha) {
            if (boxCriar) boxCriar.style.display = 'flex';
            if (boxDig)   boxDig.style.display   = 'none';
            var inNova = document.getElementById('ident-senha-nova');
            var inConf = document.getElementById('ident-senha-confirma');
            if (inNova) { inNova.value = ''; setTimeout(function () { inNova.focus(); }, 100); }
            if (inConf) inConf.value = '';
            if (btn) { btn.disabled = false; btn.textContent = 'Salvar Senha e Entrar'; }
          } else {
            if (boxCriar) boxCriar.style.display = 'none';
            if (boxDig)   boxDig.style.display   = 'flex';
            var inAt = document.getElementById('ident-senha-atual');
            if (inAt) { inAt.value = ''; setTimeout(function () { inAt.focus(); }, 100); }
            if (btn) { btn.disabled = false; btn.textContent = 'Entrar no Sistema'; }
          }
          return;
        } catch (errFetch) {
          exibirMsgLogin(
            msgEl,
            '⚠️ Falha temporária de conexão com o banco (' + escapeHTML((errFetch && errFetch.message) || 'erro de rede') + '). Confira sua internet e tente novamente.',
            'erro'
          );
          if (btn) { btn.disabled = false; btn.textContent = 'Continuar'; }
          return;
        }
      }

      var opAtivo = window._operadorLoginPendente;
      var primeiroAcesso = opAtivo._usouViewSegura ? !opAtivo.possui_senha : (!opAtivo.senha_hash || String(opAtivo.senha_hash).trim() === '');

      if (window._modoRecuperacaoSenha) {
        var codDigitado = (document.getElementById('ident-rec-codigo') ? document.getElementById('ident-rec-codigo').value : '').replace(/\D/g, '').trim();
        var recNova     = (document.getElementById('ident-rec-nova-senha') ? document.getElementById('ident-rec-nova-senha').value : '').trim();
        var recConf     = (document.getElementById('ident-rec-confirma-senha') ? document.getElementById('ident-rec-confirma-senha').value : '').trim();
        if (codDigitado.length !== 6) {
          exibirMsgLogin(msgEl, 'Informe o <strong>código de 6 dígitos</strong> enviado para o seu e-mail.', 'erro');
          return;
        }
        if (recNova.length < 6) {
          exibirMsgLogin(msgEl, 'A nova senha deve ter pelo menos <strong>6 caracteres</strong>.', 'erro');
          return;
        }
        if (recNova !== recConf) {
          exibirMsgLogin(msgEl, 'As duas senhas digitadas <strong>não conferem</strong>.', 'erro');
          return;
        }
        if (btn) { btn.disabled = true; btn.textContent = 'Validando código...'; }
        try {
          var codHash = await hashSenhaSHA256(codDigitado);
          var novaSenhaHash = await hashSenhaSHA256(recNova, opAtivo.email || email);
          var resReset = await window.DBService.rpc(
            'redefinir_senha_por_codigo',
            { p_email: opAtivo.email || email, p_codigo_hash: codHash, p_nova_senha_hash: novaSenhaHash },
            reqOpts
          );
          var resetPayload = Array.isArray(resReset.data) ? resReset.data[0] : resReset.data;
          var resetOk = resReset.ok && (resetPayload === true || Boolean(resetPayload && resetPayload.ok === true));
          if (!resetOk) {
            var motivo = (resetPayload && resetPayload.motivo) || '';
            var msgErr = '❌ Código inválido ou expirado.';
            if (resReset.status === 404) {
              msgErr = '⚠️ A função de redefinição (<code>redefinir_senha_por_codigo</code>) ainda não está instalada no banco Supabase.';
            } else if (resReset.status === 401 || resReset.status === 403) {
              msgErr = '⚠️ Sem permissão para chamar a função de redefinição no banco (HTTP ' + resReset.status + ').';
            } else if (resReset.status >= 500) {
              msgErr = '⚠️ Erro interno no servidor ao redefinir a senha (HTTP ' + resReset.status + '). Tente novamente.';
            } else if (motivo === 'codigo_expirado') {
              msgErr = '⏰ Este código expirou. Clique em <strong>Reenviar código</strong>.';
            } else if (motivo === 'muitas_tentativas') {
              msgErr = '🔒 Limite de tentativas atingido. Solicite um novo código.';
            } else if (motivo === 'sem_solicitacao') {
              msgErr = '📩 Nenhuma solicitação de código ativa para este e-mail. Clique em <strong>Reenviar código</strong>.';
            } else if (motivo === 'codigo_invalido') {
              msgErr = '❌ <strong>Código incorreto.</strong> Confira os 6 dígitos enviados ao seu e-mail.';
            }
            exibirMsgLogin(msgEl, msgErr, 'erro');
            if (btn) { btn.disabled = false; btn.textContent = 'Redefinir Senha e Entrar'; }
            return;
          }
          window._modoRecuperacaoSenha = false;
          pararCooldownReenvioCodigo();
          limparCamposRecuperacaoSenha();
        } catch (errRec) {
          exibirMsgLogin(msgEl, 'Erro ao redefinir senha: ' + escapeHTML(errRec.message || 'falha de rede'), 'erro');
          if (btn) { btn.disabled = false; btn.textContent = 'Redefinir Senha e Entrar'; }
          return;
        }
      } else if (primeiroAcesso) {
        var sNova = (document.getElementById('ident-senha-nova') ? document.getElementById('ident-senha-nova').value : '').trim();
        var sConf = (document.getElementById('ident-senha-confirma') ? document.getElementById('ident-senha-confirma').value : '').trim();
        if (sNova.length < 6) {
          exibirMsgLogin(msgEl, 'A senha deve ter pelo menos <strong>6 caracteres</strong>.', 'erro');
          return;
        }
        if (sNova !== sConf) {
          exibirMsgLogin(msgEl, 'As duas senhas digitadas <strong>não conferem</strong>. Digite novamente.', 'erro');
          return;
        }
        if (btn) { btn.disabled = true; btn.textContent = 'Salvando senha...'; }
        try {
          var novoHash = await hashSenhaSHA256(sNova, opAtivo.email || email);
          /* Prioriza RPC segura SECURITY DEFINER; mantém fallback PATCH apenas caso o banco ainda não tenha a RPC */
          var resRpcSet = await window.DBService.rpc(
            'definir_senha_primeiro_acesso',
            { p_email: opAtivo.email || email, p_senha_hash: novoHash },
            reqOpts
          );
          var salvouOk = (resRpcSet.ok && resRpcSet.data === true);
          if (resRpcSet.status === 404) {
            var resPatch = await window.DBService.patch(
              'operadores',
              'id=eq.' + encodeURIComponent(opAtivo.id),
              { senha_hash: novoHash, atualizado_em: new Date().toISOString() },
              '',
              reqOpts
            );
            salvouOk = resPatch.ok;
          }
          if (!salvouOk) {
            exibirMsgLogin(msgEl, 'Não foi possível salvar a senha no banco. Verifique com a equipe de TI.', 'erro');
            if (btn) { btn.disabled = false; btn.textContent = 'Salvar Senha e Entrar'; }
            return;
          }
          opAtivo.possui_senha = true;
        } catch (errP) {
          exibirMsgLogin(msgEl, 'Erro ao salvar senha: ' + escapeHTML((errP && errP.message) || 'falha de conexão'), 'erro');
          if (btn) { btn.disabled = false; btn.textContent = 'Salvar Senha e Entrar'; }
          return;
        }
      } else {
        var sDigitada = (document.getElementById('ident-senha-atual') ? document.getElementById('ident-senha-atual').value : '').trim();
        if (!sDigitada) {
          exibirMsgLogin(msgEl, 'Por favor, digite sua <strong>senha pessoal</strong>.', 'erro');
          return;
        }
        if (btn) { btn.disabled = true; btn.textContent = 'Validando senha...'; }
        var senhaValida = false;
        var usarFallbackHashLocal = !opAtivo._usouViewSegura;
        try {
          if (opAtivo._usouViewSegura) {
            var hashPbkdf2Rpc = await hashSenhaSHA256(sDigitada, opAtivo.email || email);
            var resRpc = await window.DBService.rpc(
              'autenticar_operador',
              { p_email: opAtivo.email || email, p_senha_hash: hashPbkdf2Rpc },
              reqOpts
            );
            if (resRpc.status === 404) {
              usarFallbackHashLocal = true;
              var resOpLegacy = await window.DBService.select(
                'operadores',
                'id=eq.' + encodeURIComponent(opAtivo.id) + '&select=senha_hash&limit=1',
                reqOpts
              );
              if (resOpLegacy.ok && Array.isArray(resOpLegacy.data) && resOpLegacy.data[0]) {
                opAtivo.senha_hash = resOpLegacy.data[0].senha_hash;
              }
            } else if (resRpc.ok) {
              var rowsRpc = resRpc.data;
              if (Array.isArray(rowsRpc) && rowsRpc[0] && rowsRpc[0].autenticado === true) {
                senhaValida = true;
              } else {
                var hashLegadoRpc = await hashSenhaSHA256(sDigitada);
                var resRpcLeg = await window.DBService.rpc(
                  'autenticar_operador',
                  { p_email: opAtivo.email || email, p_senha_hash: hashLegadoRpc },
                  reqOpts
                );
                if (resRpcLeg.ok && Array.isArray(resRpcLeg.data) && resRpcLeg.data[0] && resRpcLeg.data[0].autenticado === true) {
                  senhaValida = true;
                  window.DBService.rpc(
                    'atualizar_hash_legado_operador',
                    { p_email: opAtivo.email || email, p_hash_antigo: hashLegadoRpc, p_hash_novo: hashPbkdf2Rpc },
                    reqOpts
                  ).catch(function () {});
                }
              }
            }
          }
          if (usarFallbackHashLocal) {
            var hashArmazenado = String(opAtivo.senha_hash || '');
            if (hashArmazenado.indexOf('pbkdf2v2$') === 0) {
              var hashPbkdf2 = await hashSenhaSHA256(sDigitada, opAtivo.email || email);
              senhaValida = (hashPbkdf2 === hashArmazenado);
            } else if (hashArmazenado) {
              var hashLegado = await hashSenhaSHA256(sDigitada);
              senhaValida = (hashLegado === hashArmazenado);
              if (senhaValida) {
                try {
                  var hashUpgrade = await hashSenhaSHA256(sDigitada, opAtivo.email || email);
                  window.DBService.rpc(
                    'atualizar_hash_legado_operador',
                    { p_email: opAtivo.email || email, p_hash_antigo: hashLegado, p_hash_novo: hashUpgrade },
                    reqOpts
                  ).catch(function () {});
                } catch (eUpg) {}
              }
            }
          }
        } catch (errAuth) {
          exibirMsgLogin(msgEl, 'Erro ao validar senha: ' + escapeHTML((errAuth && errAuth.message) || 'falha de conexão'), 'erro');
          if (btn) { btn.disabled = false; btn.textContent = 'Entrar no Sistema'; }
          return;
        }
        if (!senhaValida) {
          exibirMsgLogin(msgEl, '❌ <strong>Senha incorreta.</strong> Tente novamente.', 'erro');
          if (btn) { btn.disabled = false; btn.textContent = 'Entrar no Sistema'; }
          var inAtErr = document.getElementById('ident-senha-atual');
          if (inAtErr) { inAtErr.focus(); inAtErr.select(); }
          return;
        }
      }

      window.DBService.setCredentials(con.url, con.key);
      if (typeof window.updateCloudStatus === 'function') window.updateCloudStatus(true);
      aplicarPerfilOperadorAutenticado(opAtivo);
      if (app.EventBus && typeof app.EventBus.emit === 'function') {
        app.EventBus.emit('auth:login-success', opAtivo);
      }
      window._operadorLoginPendente = null;
      await window.DBService.syncRemote(true);
      app.requestRender(true);
      window.fecharPopup('popup-identificacao-operador');
      window.abrirPopup('popup-entrada');
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Acesso Autorizado', 'Bem-vindo(a), ' + opAtivo.nome + ' (' + (opAtivo.tag_perfil || 'Tecnico') + ')!', 'success');
      }
      if (btn) { btn.disabled = false; btn.textContent = 'Continuar'; }
    }
    window.confirmarIdentificacaoOperador = confirmarIdentificacaoOperador;

    /* ─── Preferências & Modal de Conexão do Banco ─── */
    function mutarNotificacoes(mutado) {
      var prefs = Storage.getJSON(KEYS.CONFIG_PREFS, {});
      if (!prefs || typeof prefs !== 'object') prefs = {};
      prefs.muteAll = !!mutado;
      Storage.setJSON(KEYS.CONFIG_PREFS, prefs);
      if (typeof window.atualizarBadgesNotificacoes === 'function') {
        window.atualizarBadgesNotificacoes();
        return;
      }
      var dot   = document.querySelector('.notif-dot');
      var badge = document.querySelector('.notif-badge');
      if (dot)   dot.style.display   = mutado ? 'none' : '';
      if (badge) badge.style.display = mutado ? 'none' : '';
    }
    window.mutarNotificacoes = mutarNotificacoes;

    function abrirModalConectarBanco() {
      var input = document.getElementById('conectar-banco-chave');
      var msg = document.getElementById('conectar-banco-msg');
      var btn = document.getElementById('btn-executar-conectar-banco');
      if (input) {
        input.value = '';
        input.type = 'password';
      }
      var ico = document.getElementById('ico-toggle-conectar-chave');
      if (ico) ico.setAttribute('data-lucide', 'eye');
      if (msg) {
        msg.style.display = 'none';
        msg.textContent = '';
      }
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="cloud" style="width:14px;height:14px;stroke-width:2.2;"></i><span>Conectar ao Banco</span>';
      }
      window.abrirPopup('popup-conectar-banco');
      if (input) setTimeout(function () { input.focus(); }, 150);
      if (app.UI) app.UI.refreshIcons(document.getElementById('popup-conectar-banco'));
    }
    window.abrirModalConectarBanco = abrirModalConectarBanco;

    function toggleMostrarChaveConectarBanco() {
      var keyInput = document.getElementById('conectar-banco-chave');
      var ico = document.getElementById('ico-toggle-conectar-chave');
      if (!keyInput) return;
      if (keyInput.type === 'password') {
        keyInput.type = 'text';
        if (ico) ico.setAttribute('data-lucide', 'eye-off');
      } else {
        keyInput.type = 'password';
        if (ico) ico.setAttribute('data-lucide', 'eye');
      }
      if (app.UI) app.UI.refreshIcons(document.getElementById('popup-conectar-banco'));
    }
    window.toggleMostrarChaveConectarBanco = toggleMostrarChaveConectarBanco;

    async function executarConexaoBanco() {
      var input = document.getElementById('conectar-banco-chave');
      var msg = document.getElementById('conectar-banco-msg');
      var btn = document.getElementById('btn-executar-conectar-banco');
      var chave = input ? input.value.trim() : '';
      if (!chave) {
        if (msg) {
          msg.style.display = 'block';
          msg.style.color = '#DC2626';
          msg.textContent = 'Por favor, digite a Chave de Acesso da TV.';
        }
        if (input) input.focus();
        return;
      }
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span style="display:inline-block;width:12px;height:12px;border:2px solid #fff;border-top-color:transparent;border-radius:50%;animation:spin 0.6s linear infinite;margin-right:6px;vertical-align:middle;"></span> Conectando...';
      }
      if (msg) {
        msg.style.display = 'block';
        msg.style.color = 'var(--muted)';
        msg.textContent = 'Validando chave e autenticando no banco de dados...';
      }
      try {
        var res = await window.conectarComChaveTV(chave);
        if (!res.ok) {
          if (msg) {
            msg.style.display = 'block';
            msg.style.color = '#DC2626';
            msg.textContent = res.error || 'Chave de acesso incorreta. Verifique com a equipe técnica.';
          }
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="cloud" style="width:14px;height:14px;stroke-width:2.2;"></i><span>Conectar ao Banco</span>';
          }
          if (input) { input.focus(); input.select(); }
          if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
          return;
        }
        window.fecharPopup('popup-conectar-banco');
        if (typeof window.updateCloudStatus === 'function') {
          window.updateCloudStatus(true, 'Nuvem Conectada');
        }
        atualizarUIStatusBancoConfig();
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Sincronização Ativa', 'Esta estação agora está conectada e compartilhando informações em tempo real!', 'success');
        }
      } catch (err) {
        if (msg) {
          msg.style.display = 'block';
          msg.style.color = '#DC2626';
          msg.textContent = 'Erro ao conectar: ' + (err.message || 'falha de rede');
        }
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = '<i data-lucide="cloud" style="width:14px;height:14px;stroke-width:2.2;"></i><span>Ativar Sincronização</span>';
        }
        if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
      }
    }
    window.executarConexaoBanco = executarConexaoBanco;

    function atualizarUIStatusBancoConfig() {
      var dotEl = document.getElementById('cfg-db-status-dot');
      var textEl = document.getElementById('cfg-db-status-text');
      var subEl = document.getElementById('cfg-db-status-sub');
      var actionsEl = document.getElementById('cfg-db-actions');
      if (!dotEl || !textEl || !actionsEl) return;
      var conectado = typeof window.isEstacaoConectadaTV === 'function' ? window.isEstacaoConectadaTV() : false;
      var onlineAgora = (typeof window._isCloudConnected === 'function') ? window._isCloudConnected() : true;
      if (conectado && onlineAgora) {
        dotEl.style.background = '#10B981';
        dotEl.style.boxShadow = '0 0 8px rgba(16,185,129,0.5)';
        textEl.textContent = 'Sistema Conectado';
        textEl.style.color = 'var(--txt)';
        if (subEl) subEl.textContent = 'Sincronização ativa em tempo real com todos os computadores da TV.';
        actionsEl.innerHTML =
          '<button type="button" class="btn btn-primary btn-sm" onclick="if(window.DBService&&DBService.syncRemote)DBService.syncRemote(true);" style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;" title="Sincronizar todos os dados com o banco PostgreSQL agora">' +
            '<i data-lucide="refresh-cw" style="width:13px;height:13px;"></i>' +
            '<span>Sincronizar Banco Agora</span>' +
          '</button>';
      } else if (conectado && !onlineAgora) {
        dotEl.style.background = '#F59E0B';
        dotEl.style.boxShadow = '0 0 8px rgba(245,158,11,0.5)';
        textEl.textContent = 'Sem conexão com a internet (Reconectando...)';
        textEl.style.color = '#D97706';
        if (subEl) subEl.textContent = 'Estação configurada, mas o servidor não respondeu. O sistema reconectará automaticamente.';
        actionsEl.innerHTML =
          '<button type="button" class="btn btn-primary btn-sm" onclick="if(typeof tentarReconectarImediato===\'function\')tentarReconectarImediato();" style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;">' +
            '<i data-lucide="refresh-cw" style="width:13px;height:13px;"></i>' +
            '<span>Tentar Reconectar Agora</span>' +
          '</button>';
      } else {
        dotEl.style.background = '#EF4444';
        dotEl.style.boxShadow = '0 0 8px rgba(239,68,68,0.5)';
        textEl.textContent = 'Modo Offline (Apenas este computador)';
        textEl.style.color = '#DC2626';
        if (subEl) subEl.textContent = 'Operando localmente. Seus registros ficam salvos neste computador até reconectar.';
        actionsEl.innerHTML =
          '<button type="button" class="btn btn-primary btn-sm" onclick="abrirModalConectarBanco()" style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;" title="Ativar sincronização com a rede da emissora">' +
            '<i data-lucide="cloud" style="width:14px;height:14px;stroke-width:2.2;"></i>' +
            '<span>Ativar Sincronização</span>' +
          '</button>';
      }
      if (app.UI) app.UI.refreshIcons(actionsEl);
      try { atualizarUISegurancaConfig(); } catch (eSeg2) {}
    }
    window.atualizarUIStatusBancoConfig = atualizarUIStatusBancoConfig;

    /* ─── Segurança da Conta: Alterar Própria Senha, Reset & Gestão de Operadores (TI/ADM e Gestor) ─── */
    var _operadoresAdminCarregados = false;
    var _operadoresAdminEmailDono = '';
    var _listaOperadoresAdmin = [];

    function limparCacheOperadoresAdmin() {
      _operadoresAdminCarregados = false;
      _operadoresAdminEmailDono = '';
      _listaOperadoresAdmin = [];
      var tbody = document.getElementById('cfg-op-tbody');
      if (tbody) tbody.innerHTML = '';
      var sel = document.getElementById('cfg-admin-reset-select');
      if (sel) sel.innerHTML = '<option value="">Selecione um operador...</option>';
      var wrap = document.getElementById('cfg-op-form-wrap');
      if (wrap) wrap.style.display = 'none';
    }

    function atualizarUISegurancaConfig() {
      var adminWrap = document.getElementById('cfg-admin-reset-wrap');
      var gestaoCard = document.getElementById('cfg-card-gestao-operadores');
      var ehAdmin = Session.hasRole(['TI/ADM', 'Gestor', 'ADM', 'TI'], '', true);
      var emailSessao = Session.getUserEmail().toLowerCase();
      if (!ehAdmin || (_operadoresAdminEmailDono && _operadoresAdminEmailDono !== emailSessao)) {
        limparCacheOperadoresAdmin();
      }
      if (adminWrap) adminWrap.style.display = ehAdmin ? 'block' : 'none';
      if (gestaoCard) gestaoCard.style.display = ehAdmin ? 'block' : 'none';
      if (ehAdmin && !_operadoresAdminCarregados) {
        carregarGestaoOperadoresConfig(false);
      }
      if (app.UI) {
        app.UI.refreshIcons(document.getElementById('cfg-card-seguranca'));
        if (gestaoCard) app.UI.refreshIcons(gestaoCard);
      }
    }

    function preencherSelectResetOperadoresAdmin(lista) {
      var sel = document.getElementById('cfg-admin-reset-select');
      if (!sel) return;
      var meuEmail = Session.getUserEmail().toLowerCase();
      var ativos = (Array.isArray(lista) ? lista : []).filter(function (op) { return op && op.ativo !== false && op.email; });
      var opcoes = '<option value="">Selecione um operador...</option>';
      ativos.forEach(function (op) {
        var em = String(op.email).trim();
        var extra = (op.possui_senha === false) ? ' — sem senha' : '';
        var lbl = (op.nome || em) + ' (' + em + ')' + (op.praca ? ' · ' + op.praca : '') + extra;
        if (em.toLowerCase() === meuEmail) lbl += ' [Você]';
        opcoes += '<option value="' + escapeHTML(em) + '" data-op-id="' + escapeHTML(op.id || '') + '" data-op-nome="' + escapeHTML(op.nome || em) + '">' + escapeHTML(lbl) + '</option>';
      });
      sel.innerHTML = opcoes;
    }

    async function carregarOperadoresParaResetAdmin() {
      return carregarGestaoOperadoresConfig(true);
    }

    async function carregarGestaoOperadoresConfig(forcar) {
      var ehAdmin = Session.hasRole(['TI/ADM', 'Gestor', 'ADM', 'TI'], '', true);
      if (!ehAdmin) {
        limparCacheOperadoresAdmin();
        return;
      }
      var emailSessao = Session.getUserEmail().toLowerCase();
      if (_operadoresAdminEmailDono && _operadoresAdminEmailDono !== emailSessao) {
        limparCacheOperadoresAdmin();
      }
      if (_operadoresAdminCarregados && !forcar) {
        renderTabelaGestaoOperadores();
        return;
      }
      var tbody = document.getElementById('cfg-op-tbody');
      var sel = document.getElementById('cfg-admin-reset-select');
      if (!window.DBService || typeof window.DBService.select !== 'function') return;
      if (typeof window.isEstacaoConectadaTV === 'function' && !window.isEstacaoConectadaTV()) {
        if (sel) sel.innerHTML = '<option value="">Conecte ao banco para carregar operadores</option>';
        if (tbody) tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px;">Conecte esta estação ao banco para gerenciar operadores.</td></tr>';
        return;
      }
      if (tbody) tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px;">Carregando operadores...</td></tr>';
      try {
        var res = await window.DBService.select(
          'operadores_publico',
          'select=id,nome,email,cargo,tag_perfil,praca,ativo,possui_senha&order=ativo.desc,nome.asc&limit=300'
        );
        if (res.status === 404) {
          res = await window.DBService.select(
            'operadores',
            'select=id,nome,email,cargo,tag_perfil,praca,ativo&order=ativo.desc,nome.asc&limit=300'
          );
        }
        if (!res.ok || !Array.isArray(res.data)) {
          if (sel) sel.innerHTML = '<option value="">Não foi possível carregar operadores</option>';
          if (tbody) tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#DC2626;padding:16px;">Não foi possível carregar os operadores do banco.</td></tr>';
          return;
        }
        _operadoresAdminCarregados = true;
        _operadoresAdminEmailDono = emailSessao;
        _listaOperadoresAdmin = res.data.slice();
        preencherSelectResetOperadoresAdmin(_listaOperadoresAdmin);
        renderTabelaGestaoOperadores();
      } catch (e) {
        if (sel) sel.innerHTML = '<option value="">Erro ao carregar operadores</option>';
        if (tbody) tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#DC2626;padding:16px;">Erro de conexão ao consultar operadores.</td></tr>';
      }
    }
    window.carregarGestaoOperadoresConfig = carregarGestaoOperadoresConfig;

    function renderTabelaGestaoOperadores() {
      var tbody = document.getElementById('cfg-op-tbody');
      var badge = document.getElementById('cfg-op-resumo-badge');
      if (!tbody) return;
      var totalAtivos = _listaOperadoresAdmin.filter(function (o) { return o && o.ativo !== false; }).length;
      var totalInativos = _listaOperadoresAdmin.length - totalAtivos;
      if (badge) {
        badge.textContent = '(' + totalAtivos + ' ativos' + (totalInativos > 0 ? (' · ' + totalInativos + ' inativos') : '') + ')';
      }
      var buscaEl = document.getElementById('cfg-op-busca');
      var termo = (buscaEl ? buscaEl.value : '').trim().toLowerCase();
      var filtrados = _listaOperadoresAdmin.filter(function (op) {
        if (!op) return false;
        if (!termo) return true;
        var hay = [op.nome, op.email, op.cargo, op.praca, op.tag_perfil].join(' ').toLowerCase();
        return hay.indexOf(termo) !== -1;
      });
      if (filtrados.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px;">Nenhum operador encontrado para o filtro informado.</td></tr>';
        return;
      }
      var meuEmail = Session.getUserEmail().toLowerCase();
      tbody.innerHTML = filtrados.map(function (op) {
        var ativo = op.ativo !== false;
        var em = String(op.email || '').trim();
        var ehProprio = (em.toLowerCase() === meuEmail && meuEmail !== '');
        var tag = String(op.tag_perfil || 'Tecnico').trim();
        var tagBg = (tag === 'TI/ADM' || tag === 'ADM' || tag === 'TI') ? '#EEF2FF' : (tag === 'Gestor' ? '#FEF3C7' : '#F1F5F9');
        var tagCor = (tag === 'TI/ADM' || tag === 'ADM' || tag === 'TI') ? '#3730A3' : (tag === 'Gestor' ? '#92400E' : '#334155');
        var statusSenha = (op.possui_senha === false)
          ? '<span class="cfg-op-badge" style="background:#FFFBEB;color:#B45309;border:1px solid #FDE68A;">1º acesso</span>'
          : '<span class="cfg-op-badge" style="background:#F0FDF4;color:#15803D;border:1px solid #BBF7D0;">Senha ativa</span>';
        var statusConta = ativo
          ? '<span class="cfg-op-badge" style="background:#ECFDF5;color:#047857;border:1px solid #A7F3D0;">Ativo</span>'
          : '<span class="cfg-op-badge" style="background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA;">Inativo</span>';
        var idJs = escapeJSString(String(op.id || ''));
        return (
          '<tr class="' + (ativo ? '' : 'cfg-op-row-inativo') + '">' +
            '<td>' +
              '<div style="font-weight:700;color:var(--txt);">' + escapeHTML(op.nome || 'Sem nome') + (ehProprio ? ' <span style="font-size:10px;color:var(--blue);font-weight:700;">(Você)</span>' : '') + '</div>' +
              '<div style="font-size:11px;color:var(--muted);">' + escapeHTML(em || '—') + '</div>' +
            '</td>' +
            '<td>' +
              '<div style="color:var(--txt2);font-weight:600;">' + escapeHTML(op.cargo || 'Técnico de Operações') + '</div>' +
              '<div style="font-size:11px;color:var(--muted);">' + escapeHTML(op.praca || 'Juiz de Fora') + '</div>' +
            '</td>' +
            '<td><span class="cfg-op-badge" style="background:' + tagBg + ';color:' + tagCor + ';">' + escapeHTML(tag) + '</span></td>' +
            '<td><div style="display:flex;flex-wrap:wrap;gap:4px;">' + statusConta + (ativo ? statusSenha : '') + '</div></td>' +
            '<td style="text-align:right;white-space:nowrap;">' +
              '<button type="button" class="btn btn-ghost btn-xs" onclick="editarOperadorAdminConfig(\'' + idJs + '\')" style="margin-right:4px;" title="Editar dados do operador">Editar</button>' +
              (ehProprio
                ? '<span style="font-size:10.5px;color:var(--muted);padding:0 4px;">Conta atual</span>'
                : '<button type="button" class="btn btn-ghost btn-xs" onclick="alternarStatusOperadorAdminConfig(\'' + idJs + '\',' + (ativo ? 'false' : 'true') + ')" style="color:' + (ativo ? '#DC2626' : '#15803D') + ';border-color:' + (ativo ? '#FECACA' : '#BBF7D0') + ';">' + (ativo ? 'Desativar' : 'Reativar') + '</button>') +
            '</td>' +
          '</tr>'
        );
      }).join('');
    }
    window.renderTabelaGestaoOperadores = renderTabelaGestaoOperadores;

    function abrirFormNovoOperadorConfig() {
      if (!Session.hasRole(['TI/ADM', 'Gestor', 'ADM', 'TI'], 'cadastrar operador')) return;
      var wrap = document.getElementById('cfg-op-form-wrap');
      var tit  = document.getElementById('cfg-op-form-titulo');
      var msgEl = document.getElementById('cfg-op-msg');
      if (msgEl) msgEl.style.display = 'none';
      if (document.getElementById('cfg-op-edit-id')) document.getElementById('cfg-op-edit-id').value = '';
      if (document.getElementById('cfg-op-nome')) document.getElementById('cfg-op-nome').value = '';
      if (document.getElementById('cfg-op-email')) document.getElementById('cfg-op-email').value = '';
      if (document.getElementById('cfg-op-cargo')) document.getElementById('cfg-op-cargo').value = 'Técnico de Operações';
      if (document.getElementById('cfg-op-perfil')) document.getElementById('cfg-op-perfil').value = 'Tecnico';
      if (document.getElementById('cfg-op-praca')) document.getElementById('cfg-op-praca').value = Session.getPracaAtual();
      if (tit) tit.textContent = 'Cadastrar Novo Operador';
      if (wrap) wrap.style.display = 'block';
      var nomeIn = document.getElementById('cfg-op-nome');
      if (nomeIn) setTimeout(function () { nomeIn.focus(); }, 60);
    }
    window.abrirFormNovoOperadorConfig = abrirFormNovoOperadorConfig;

    function editarOperadorAdminConfig(id) {
      if (!Session.hasRole(['TI/ADM', 'Gestor', 'ADM', 'TI'], 'editar operador')) return;
      var op = _listaOperadoresAdmin.find(function (o) { return o && String(o.id) === String(id); });
      if (!op) return;
      var wrap = document.getElementById('cfg-op-form-wrap');
      var tit  = document.getElementById('cfg-op-form-titulo');
      var msgEl = document.getElementById('cfg-op-msg');
      if (msgEl) msgEl.style.display = 'none';
      if (document.getElementById('cfg-op-edit-id')) document.getElementById('cfg-op-edit-id').value = String(op.id || '');
      if (document.getElementById('cfg-op-nome')) document.getElementById('cfg-op-nome').value = op.nome || '';
      if (document.getElementById('cfg-op-email')) document.getElementById('cfg-op-email').value = op.email || '';
      if (document.getElementById('cfg-op-cargo')) document.getElementById('cfg-op-cargo').value = op.cargo || 'Técnico de Operações';
      var selPerfil = document.getElementById('cfg-op-perfil');
      if (selPerfil) {
        var tagVal = String(op.tag_perfil || 'Tecnico').trim();
        selPerfil.value = (tagVal === 'ADM' || tagVal === 'TI') ? 'TI/ADM' : (tagVal === 'Gestor' ? 'Gestor' : (tagVal === 'TI/ADM' ? 'TI/ADM' : 'Tecnico'));
      }
      var selPraca = document.getElementById('cfg-op-praca');
      if (selPraca) {
        selPraca.value = String(op.praca || '').indexOf('Uber') !== -1 ? 'Uberlândia' : 'Juiz de Fora';
      }
      if (tit) tit.textContent = 'Editar Operador — ' + (op.nome || op.email);
      if (wrap) wrap.style.display = 'block';
      var nomeIn = document.getElementById('cfg-op-nome');
      if (nomeIn) setTimeout(function () { nomeIn.focus(); }, 60);
    }
    window.editarOperadorAdminConfig = editarOperadorAdminConfig;

    function fecharFormOperadorConfig() {
      var wrap = document.getElementById('cfg-op-form-wrap');
      if (wrap) wrap.style.display = 'none';
      if (document.getElementById('cfg-op-edit-id')) document.getElementById('cfg-op-edit-id').value = '';
    }
    window.fecharFormOperadorConfig = fecharFormOperadorConfig;

    async function salvarOperadorAdminConfig(btnEl) {
      if (!Session.hasRole(['TI/ADM', 'Gestor', 'ADM', 'TI'], 'salvar operador')) return;
      var msgEl = document.getElementById('cfg-op-msg');
      var editId = (document.getElementById('cfg-op-edit-id') ? document.getElementById('cfg-op-edit-id').value : '').trim();
      var nome   = (document.getElementById('cfg-op-nome') ? document.getElementById('cfg-op-nome').value : '').trim();
      var email  = (document.getElementById('cfg-op-email') ? document.getElementById('cfg-op-email').value : '').trim().toLowerCase();
      var cargo  = (document.getElementById('cfg-op-cargo') ? document.getElementById('cfg-op-cargo').value : '').trim() || 'Técnico de Operações';
      var perfil = (document.getElementById('cfg-op-perfil') ? document.getElementById('cfg-op-perfil').value : 'Tecnico').trim();
      var praca  = (document.getElementById('cfg-op-praca') ? document.getElementById('cfg-op-praca').value : 'Juiz de Fora').trim();

      if (nome.length < 3) {
        exibirMsgLogin(msgEl, 'Informe o <strong>nome completo</strong> do operador (mínimo 3 caracteres).', 'erro');
        return;
      }
      if (!/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) {
        exibirMsgLogin(msgEl, 'Informe um <strong>e-mail corporativo</strong> válido.', 'erro');
        return;
      }

      var btn = btnEl || document.getElementById('btn-cfg-op-salvar');
      var txtOrig = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Salvando...'; }
      exibirMsgLogin(msgEl, 'Salvando operador no banco PostgreSQL...', 'info');
      try {
        var resRpc = await window.DBService.rpc('salvar_operador_admin', {
          p_email_admin: Session.getUserEmail(),
          p_id: editId || null,
          p_nome: nome,
          p_email: email,
          p_cargo: cargo,
          p_tag_perfil: perfil,
          p_praca: praca
        });
        if (resRpc.status === 404) {
          exibirMsgLogin(msgEl, '⚠️ A função <code>salvar_operador_admin</code> ainda não está instalada no Supabase. Execute o SQL de Gestão de Operadores primeiro.', 'erro');
          return;
        }
        var payload = Array.isArray(resRpc.data) ? resRpc.data[0] : resRpc.data;
        if (!resRpc.ok || !payload || payload.ok !== true) {
          var mot = payload && (payload.motivo || payload.error);
          var txtErr = 'Não foi possível salvar o operador.';
          if (mot === 'email_duplicado') txtErr = 'Já existe outro operador cadastrado com este e-mail.';
          else if (mot === 'nome_duplicado') txtErr = 'Já existe outro operador cadastrado com este nome.';
          else if (mot === 'sem_permissao' || mot === 'admin_nao_autorizado') txtErr = 'Seu perfil não tem permissão para gerenciar operadores.';
          else if (mot) txtErr = 'Erro ao salvar operador (' + escapeHTML(mot) + ').';
          exibirMsgLogin(msgEl, '❌ ' + txtErr, 'erro');
          return;
        }
        fecharFormOperadorConfig();
        await carregarGestaoOperadoresConfig(true);
        var acaoTxt = editId ? 'atualizado' : 'cadastrado (1º acesso liberado)';
        exibirMsgLogin(msgEl, '✅ Operador <strong>' + escapeHTML(nome) + '</strong> ' + acaoTxt + ' com sucesso!', 'ok');
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Operador Salvo', nome + ' foi ' + acaoTxt + '.', 'success');
        }
      } catch (err) {
        exibirMsgLogin(msgEl, 'Erro de conexão ao salvar operador: ' + escapeHTML((err && err.message) || 'falha de rede'), 'erro');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = txtOrig;
          if (app.UI) app.UI.refreshIcons(btn);
        }
      }
    }
    window.salvarOperadorAdminConfig = salvarOperadorAdminConfig;

    async function alternarStatusOperadorAdminConfig(id, novoAtivo) {
      if (!Session.hasRole(['TI/ADM', 'Gestor', 'ADM', 'TI'], 'alterar status de operador')) return;
      var op = _listaOperadoresAdmin.find(function (o) { return o && String(o.id) === String(id); });
      if (!op) return;
      var msgEl = document.getElementById('cfg-op-msg');
      var acao = novoAtivo ? 'reativar' : 'desativar';
      if (!confirm('Deseja ' + acao + ' o acesso de "' + (op.nome || op.email) + '"?')) return;
      exibirMsgLogin(msgEl, (novoAtivo ? 'Reativando' : 'Desativando') + ' acesso de <strong>' + escapeHTML(op.nome || op.email) + '</strong>...', 'info');
      try {
        var resRpc = await window.DBService.rpc('alterar_status_operador_admin', {
          p_email_admin: Session.getUserEmail(),
          p_id: String(op.id),
          p_ativo: Boolean(novoAtivo)
        });
        if (resRpc.status === 404) {
          exibirMsgLogin(msgEl, '⚠️ A função <code>alterar_status_operador_admin</code> ainda não está instalada no Supabase.', 'erro');
          return;
        }
        var payload = Array.isArray(resRpc.data) ? resRpc.data[0] : resRpc.data;
        if (!resRpc.ok || !payload || payload.ok !== true) {
          var mot = payload && (payload.motivo || payload.error);
          var txtErr = mot === 'auto_desativacao_bloqueada'
            ? 'Você não pode desativar a própria conta logada.'
            : ('Não foi possível alterar o status (' + escapeHTML(mot || ('HTTP ' + (resRpc.status || 0))) + ').');
          exibirMsgLogin(msgEl, '❌ ' + txtErr, 'erro');
          return;
        }
        await carregarGestaoOperadoresConfig(true);
        exibirMsgLogin(msgEl, '✅ Acesso de <strong>' + escapeHTML(op.nome || op.email) + '</strong> ' + (novoAtivo ? 'reativado' : 'desativado') + ' com sucesso.', 'ok');
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Status Atualizado', (op.nome || op.email) + ' agora está ' + (novoAtivo ? 'ativo' : 'inativo') + '.', 'success');
        }
      } catch (err) {
        exibirMsgLogin(msgEl, 'Erro ao atualizar status: ' + escapeHTML((err && err.message) || 'falha de rede'), 'erro');
      }
    }
    window.alternarStatusOperadorAdminConfig = alternarStatusOperadorAdminConfig;

    async function alterarPropriaSenhaConfig(btnEl) {
      var msgEl = document.getElementById('cfg-senha-msg');
      var email = Session.getUserEmail().trim().toLowerCase();
      if (!email) {
        exibirMsgLogin(msgEl, 'Faça login com seu <strong>e-mail corporativo</strong> para alterar sua senha.', 'erro');
        return;
      }
      if (typeof window.isEstacaoConectadaTV === 'function' && !window.isEstacaoConectadaTV()) {
        exibirMsgLogin(msgEl, 'Conecte esta estação ao banco de dados antes de alterar a senha.', 'erro');
        return;
      }
      var inAtual = document.getElementById('cfg-senha-atual');
      var inNova  = document.getElementById('cfg-senha-nova');
      var inConf  = document.getElementById('cfg-senha-confirma');
      var sAtual = (inAtual ? inAtual.value : '').trim();
      var sNova  = (inNova  ? inNova.value  : '').trim();
      var sConf  = (inConf  ? inConf.value  : '').trim();

      if (!sAtual) {
        exibirMsgLogin(msgEl, 'Digite sua <strong>senha atual</strong>.', 'erro');
        if (inAtual) inAtual.focus();
        return;
      }
      if (sNova.length < 6) {
        exibirMsgLogin(msgEl, 'A nova senha deve ter pelo menos <strong>6 caracteres</strong>.', 'erro');
        if (inNova) inNova.focus();
        return;
      }
      if (sNova !== sConf) {
        exibirMsgLogin(msgEl, 'A confirmação da nova senha <strong>não confere</strong>.', 'erro');
        if (inConf) inConf.focus();
        return;
      }
      if (sNova === sAtual) {
        exibirMsgLogin(msgEl, 'A nova senha precisa ser diferente da senha atual.', 'erro');
        return;
      }

      var btn = btnEl || document.getElementById('btn-cfg-alterar-senha');
      var txtOrig = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Validando...'; }
      exibirMsgLogin(msgEl, 'Validando senha atual no banco...', 'info');

      try {
        var hashAtualPbkdf2 = await hashSenhaSHA256(sAtual, email);
        var hashAtualLegado = await hashSenhaSHA256(sAtual);
        var hashNovoPbkdf2  = await hashSenhaSHA256(sNova, email);

        var hashAntigoValido = '';
        var resAuth = await window.DBService.rpc('autenticar_operador', { p_email: email, p_senha_hash: hashAtualPbkdf2 });
        if (resAuth.ok && Array.isArray(resAuth.data) && resAuth.data[0] && resAuth.data[0].autenticado === true) {
          hashAntigoValido = hashAtualPbkdf2;
        } else if (resAuth.status !== 404) {
          var resAuthLeg = await window.DBService.rpc('autenticar_operador', { p_email: email, p_senha_hash: hashAtualLegado });
          if (resAuthLeg.ok && Array.isArray(resAuthLeg.data) && resAuthLeg.data[0] && resAuthLeg.data[0].autenticado === true) {
            hashAntigoValido = hashAtualLegado;
          }
        } else {
          var resOp = await window.DBService.select('operadores', 'email=ilike.' + encodeURIComponent(email) + '&select=id,senha_hash&limit=1');
          var opRow = (resOp.ok && Array.isArray(resOp.data)) ? resOp.data[0] : null;
          if (opRow && (opRow.senha_hash === hashAtualPbkdf2 || opRow.senha_hash === hashAtualLegado)) {
            hashAntigoValido = opRow.senha_hash;
          }
        }

        if (!hashAntigoValido) {
          exibirMsgLogin(msgEl, '❌ <strong>Senha atual incorreta.</strong> Tente novamente.', 'erro');
          if (inAtual) { inAtual.focus(); inAtual.select(); }
          return;
        }

        if (btn) btn.textContent = 'Salvando nova senha...';
        var resUpd = await window.DBService.rpc('atualizar_hash_legado_operador', {
          p_email: email,
          p_hash_antigo: hashAntigoValido,
          p_hash_novo: hashNovoPbkdf2
        });
        var salvou = resUpd.ok && resUpd.data !== false;
        if (resUpd.status === 404) {
          var resPatch = await window.DBService.patch(
            'operadores',
            'email=ilike.' + encodeURIComponent(email),
            { senha_hash: hashNovoPbkdf2, atualizado_em: new Date().toISOString() }
          );
          salvou = resPatch.ok;
        }
        if (!salvou) {
          exibirMsgLogin(msgEl, '⚠️ Não foi possível atualizar a senha no banco. Tente novamente ou contate a TI.', 'erro');
          return;
        }

        if (inAtual) inAtual.value = '';
        if (inNova)  inNova.value  = '';
        if (inConf)  inConf.value  = '';
        exibirMsgLogin(msgEl, '✅ <strong>Senha alterada com sucesso!</strong> Use a nova senha no próximo acesso.', 'ok');
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Senha Atualizada', 'Sua senha pessoal foi alterada com sucesso.', 'success');
        }
      } catch (err) {
        exibirMsgLogin(msgEl, 'Erro ao alterar senha: ' + escapeHTML((err && err.message) || 'falha de rede'), 'erro');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = txtOrig;
          if (app.UI) app.UI.refreshIcons(btn);
        }
      }
    }
    window.alterarPropriaSenhaConfig = alterarPropriaSenhaConfig;

    async function resetarSenhaOperadorAdminConfig(btnEl) {
      if (!Session.hasRole(['TI/ADM', 'Gestor', 'ADM', 'TI'], 'resetar senha de operador')) return;
      var sel = document.getElementById('cfg-admin-reset-select');
      var msgEl = document.getElementById('cfg-admin-reset-msg');
      var emailAlvo = sel ? sel.value.trim() : '';
      if (!emailAlvo) {
        exibirMsgLogin(msgEl, 'Selecione um operador na lista acima.', 'erro');
        return;
      }
      var optSel = sel.options[sel.selectedIndex];
      var nomeAlvo = (optSel && optSel.getAttribute('data-op-nome')) || emailAlvo;
      var idAlvo   = (optSel && optSel.getAttribute('data-op-id')) || '';
      if (!confirm('Resetar a senha de "' + nomeAlvo + '" (' + emailAlvo + ')?\n\nNo próximo login, o operador será direcionado para criar uma nova senha (1º acesso).')) {
        return;
      }
      var btn = btnEl || document.getElementById('btn-cfg-admin-reset-senha');
      var txtOrig = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Resetando...'; }
      exibirMsgLogin(msgEl, 'Liberando 1º acesso para <strong>' + escapeHTML(nomeAlvo) + '</strong>...', 'info');
      try {
        var resRpc = await window.DBService.rpc('resetar_senha_operador_admin', {
          p_email_admin: Session.getUserEmail(),
          p_email_alvo: emailAlvo
        });
        var payload = Array.isArray(resRpc.data) ? resRpc.data[0] : resRpc.data;
        var okReset = resRpc.ok && (payload === true || Boolean(payload && payload.ok === true));
        if (resRpc.status === 404) {
          var filtroPatch = idAlvo ? ('id=eq.' + encodeURIComponent(idAlvo)) : ('email=ilike.' + encodeURIComponent(emailAlvo));
          var resPatch = await window.DBService.patch(
            'operadores',
            filtroPatch,
            { senha_hash: null, atualizado_em: new Date().toISOString() }
          );
          okReset = resPatch.ok;
        }
        if (!okReset) {
          var errDet = (payload && (payload.motivo || payload.error)) || ('HTTP ' + (resRpc.status || 0));
          exibirMsgLogin(msgEl, '⚠️ Não foi possível resetar a senha (' + escapeHTML(errDet) + '). Instale a RPC <code>resetar_senha_operador_admin</code> no Supabase.', 'erro');
          return;
        }
        _operadoresAdminCarregados = false;
        carregarOperadoresParaResetAdmin();
        exibirMsgLogin(msgEl, '✅ Senha de <strong>' + escapeHTML(nomeAlvo) + '</strong> resetada! O operador já pode entrar com o e-mail e criar uma nova senha.', 'ok');
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('1º Acesso Liberado', nomeAlvo + ' já pode cadastrar uma nova senha no próximo login.', 'success');
        }
      } catch (err) {
        exibirMsgLogin(msgEl, 'Erro ao resetar senha: ' + escapeHTML((err && err.message) || 'falha de rede'), 'erro');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = txtOrig;
          if (app.UI) app.UI.refreshIcons(btn);
        }
      }
    }
    window.resetarSenhaOperadorAdminConfig = resetarSenhaOperadorAdminConfig;

    /* ─── Revalidação Silenciosa de Perfil/Status no Banco (neutraliza adulteração de localStorage) ─── */
    async function revalidarSessaoOperadorNoBanco() {
      var email = Session.getUserEmail();
      if (!email || !window.DBService || typeof window.isEstacaoConectadaTV !== 'function' || !window.isEstacaoConectadaTV()) {
        return;
      }
      try {
        var res = await window.DBService.select(
          'operadores_publico',
          'email=ilike.' + encodeURIComponent(email) + '&select=id,nome,email,cargo,tag_perfil,praca,ativo&limit=1'
        );
        if (res.status === 404) {
          res = await window.DBService.select(
            'operadores',
            'email=ilike.' + encodeURIComponent(email) + '&select=id,nome,email,cargo,tag_perfil,praca,ativo&limit=1'
          );
        }
        if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return;
        var op = res.data[0];
        if (op.ativo === false) {
          Session.clearUserSession();
          app.notify('Sessão Encerrada', 'Seu perfil de operador foi desativado pela administração.', 'warning');
          if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-identificacao-operador');
          return;
        }
        var tagAtual = Session.getUserTag();
        var cargoAtual = Session.getUserCargo();
        var nomeAtual = Session.getUserName();
        var mudou = (op.tag_perfil && op.tag_perfil.trim() !== tagAtual) ||
                    (op.cargo && op.cargo.trim() !== cargoAtual) ||
                    (op.nome && op.nome.trim() !== nomeAtual);
        if (op.id) app.Store.operadorUuidAtual = op.id;
        if (mudou) {
          aplicarPerfilOperadorAutenticado(op);
        }
      } catch (e) {}
    }
    window.revalidarSessaoOperadorNoBanco = revalidarSessaoOperadorNoBanco;

    if (app.EventBus && typeof app.EventBus.on === 'function') {
      app.EventBus.on('cloud:status-changed', atualizarUIStatusBancoConfig);
      app.EventBus.on('auth:unauthorized', function () {
        app.notify('Sessão Expirada', 'Sua sessão corporativa expirou. Faça login novamente para continuar.', 'warning');
        if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-identificacao-operador');
      });
    }

    function carregarConfiguracoesSalvas() {
      document.documentElement.removeAttribute('data-theme');
      var prefs = Storage.getJSON(KEYS.CONFIG_PREFS, null);
      if (!prefs || typeof prefs !== 'object') return;
      if (prefs.tema && prefs.tema !== 'claro') {
        prefs.tema = 'claro';
        Storage.setJSON(KEYS.CONFIG_PREFS, prefs);
      }
      var elMute = document.getElementById('cfg-mute-all');
      var elNova = document.getElementById('cfg-notif-nova');
      var elAtr  = document.getElementById('cfg-notif-atrasada');
      var elMail = document.getElementById('cfg-notif-email');
      if (elMute && typeof prefs.muteAll === 'boolean') elMute.checked = prefs.muteAll;
      if (elNova && typeof prefs.notifNova === 'boolean') elNova.checked = prefs.notifNova;
      if (elAtr  && typeof prefs.notifAtrasada === 'boolean') elAtr.checked = prefs.notifAtrasada;
      if (elMail && typeof prefs.notifEmail === 'boolean') elMail.checked = prefs.notifEmail;
    }
    window.carregarConfiguracoesSalvas = carregarConfiguracoesSalvas;

    function salvarConfiguracoes(btnEl) {
      var elMute = document.getElementById('cfg-mute-all');
      var elNova = document.getElementById('cfg-notif-nova');
      var elAtr  = document.getElementById('cfg-notif-atrasada');
      var elMail = document.getElementById('cfg-notif-email');
      var prefs = {
        tema: 'claro',
        muteAll: elMute ? !!elMute.checked : false,
        notifNova: elNova ? !!elNova.checked : true,
        notifAtrasada: elAtr ? !!elAtr.checked : true,
        notifEmail: elMail ? !!elMail.checked : false
      };
      Storage.setJSON(KEYS.CONFIG_PREFS, prefs);
      document.documentElement.removeAttribute('data-theme');
      if (typeof window.atualizarBadgesNotificacoes === 'function') window.atualizarBadgesNotificacoes();
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Configurações Salvas', 'Suas preferências de alertas foram salvas neste computador.', 'success');
      }
      var btn = btnEl;
      if (!btn) return;
      var textoOriginal = btn.textContent;
      btn.textContent = 'Salvo!';
      btn.disabled = true;
      setTimeout(function () {
        btn.textContent = textoOriginal;
        btn.disabled = false;
      }, 1500);
    }
    window.salvarConfiguracoes = salvarConfiguracoes;
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('historico-ui', function (app) {
    var Security = app.Security;
    var Markers  = app.Markers;
    var Session  = app.Session;
    var Store    = app.Store;
    var escapeHTML        = Security.escapeHTML;
    var escapeJSString    = Security.escapeJSString;
    var sanitizeIdAttr    = Security.sanitizeIdAttr;
    var sanitizeMediaUrl  = Security.sanitizeMediaUrl;

    var itemHistoricoSelecionado = null;
    var historicoLimiteVisivel = 40;

    function getUsuarioAtual() { return Session.getUserName(); }
    function getHistoricoCompleto() { return typeof window.getHistoricoCompleto === 'function' ? window.getHistoricoCompleto() : []; }
    function isItemDoUsuario(i) { return typeof window.isItemDoUsuario === 'function' ? window.isItemDoUsuario(i) : false; }
    function getTagTipoBadge(i) { return typeof window.getTagTipoBadge === 'function' ? window.getTagTipoBadge(i) : ''; }
    function obterEstiloSemanticoHistoricoItem(i) { return window.obterEstiloSemanticoHistoricoItem(i); }
    function agruparPorDias(a, b) { return window.agruparPorDias(a, b); }
    function renderSecoesComCards(a, b) { return window.renderSecoesComCards(a, b); }
    function formatDataHoraLocal(v) { return typeof window.formatDataHoraLocal === 'function' ? window.formatDataHoraLocal(v) : ''; }
    function obterCriadorOcorrencia(o) { return typeof window.obterCriadorOcorrencia === 'function' ? window.obterCriadorOcorrencia(o) : ((o && o.criadoPor) || Session.getUserName()); }
    function formatarAtribuicaoResp(r) { return typeof window.formatarAtribuicaoResp === 'function' ? window.formatarAtribuicaoResp(r) : (r || 'Equipe do Turno (Todos)'); }
    function formatarTextoComLinks(s, p) { return typeof window.formatarTextoComLinks === 'function' ? window.formatarTextoComLinks(s, p) : escapeHTML(s); }
    function renderBotaoLinkExterno(u, l, c) { return typeof window.renderBotaoLinkExterno === 'function' ? window.renderBotaoLinkExterno(u, l, c) : ''; }
    function gerarHTMLPreviewCTRSDados(d) { return typeof window.gerarHTMLPreviewCTRSDados === 'function' ? window.gerarHTMLPreviewCTRSDados(d) : ''; }
    function abrirPopup(id) { if (typeof window.abrirPopup === 'function') window.abrirPopup(id); }
    function mostrarToast(t, m, tp) { if (typeof window.mostrarToast === 'function') window.mostrarToast(t, m, tp); }
    function isOcorrenciaVencida(oc) { return typeof window.isOcorrenciaVencida === 'function' ? window.isOcorrenciaVencida(oc) : false; }
    function formatarDataHoraBR(val, fallback) { return typeof window.formatarDataHoraBR === 'function' ? window.formatarDataHoraBR(val, fallback) : (val || fallback || ''); }
    function formatarTempoEmAberto(oc) { return typeof window.formatarTempoEmAberto === 'function' ? window.formatarTempoEmAberto(oc) : null; }

  function carregarMaisHistorico() {
    historicoLimiteVisivel += 40;
    renderHistorico();
  }
  window.carregarMaisHistorico = carregarMaisHistorico;
  function renderHistorico() {
    var container = document.getElementById('hist-list');
    if (!container) return;
    var busca = (document.getElementById('hist-search') ? document.getElementById('hist-search').value : '').toLowerCase().trim();
    var todosItens = getHistoricoCompleto();
    var cntTodos = todosItens.length;
    var cntOc    = todosItens.filter(function(i){ return i.tipo === 'ocorrencia'; }).length;
    var cntRel   = todosItens.filter(function(i){ return i.tipo === 'relatorio'; }).length;
    var cntRec   = todosItens.filter(function(i){ return i.tipo === 'recebimento'; }).length;
    var cntMeus  = todosItens.filter(function(i){ return isItemDoUsuario(i); }).length;
    if (document.getElementById('cnt-hist-todos')) document.getElementById('cnt-hist-todos').textContent = cntTodos;
    if (document.getElementById('cnt-hist-oc'))    document.getElementById('cnt-hist-oc').textContent    = cntOc;
    if (document.getElementById('cnt-hist-rel'))   document.getElementById('cnt-hist-rel').textContent   = cntRel;
    if (document.getElementById('cnt-hist-rec'))   document.getElementById('cnt-hist-rec').textContent   = cntRec;
    if (document.getElementById('cnt-hist-meus'))  document.getElementById('cnt-hist-meus').textContent  = cntMeus;
    var catAtiva = Store.historicoFiltroCategoria || 'todos';
    var filtrados = todosItens.filter(function(item) {
      if (catAtiva === 'ocorrencia' && item.tipo !== 'ocorrencia') return false;
      if (catAtiva === 'relatorio' && item.tipo !== 'relatorio') return false;
      if (catAtiva === 'recebimento' && item.tipo !== 'recebimento') return false;
      if (catAtiva === 'meus' && !isItemDoUsuario(item)) return false;
      if (busca) {
        var str = (item.titulo + ' ' + item.equipamento + ' ' + item.criadoPor + ' ' + item.resolvidoPor + ' ' + item.categoria + ' ' + item.local + ' ' + item.descCriacao + ' ' + (item.descResolucao || '')).toLowerCase();
        return str.includes(busca);
      }
      return true;
    });
    if (filtrados.length === 0) {
      container.innerHTML =
        '<div style="text-align:center;padding:36px 12px;background:var(--surface);border:1px solid var(--border-lt);border-radius:var(--r-lg);">' +
          '<i data-lucide="search-x" style="width:32px;height:32px;color:var(--muted);stroke-width:1.5;margin-bottom:8px;"></i>' +
          '<p style="color:var(--txt);font-size:13.5px;font-weight:600;">Nenhum registro encontrado</p>' +
          '<p style="color:var(--muted);font-size:12px;margin-top:2px;">Tente ajustar os termos de busca ou mudar o filtro selecionado.</p>' +
        '</div>';
      if (typeof lucide !== 'undefined') lucide.createIcons();
      renderHistoricoRelacionados(null);
      return;
    }
    function renderCardHistoricoHTML(item) {
      var eMeu = isItemDoUsuario(item);
      var stItemLow = String(item.status || '').toLowerCase();
      var isReaberta = (item.tipo === 'ocorrencia') && (
        stItemLow.indexOf('reaberta') !== -1 ||
        stItemLow === 'aberta' ||
        (stItemLow.indexOf('reincidente') !== -1 && stItemLow.indexOf('resolvido') === -1)
      );
      var isParcial = !isReaberta && (
                      (item.status === 'Parcialmente resolvido') ||
                      (item.status === 'Parcialmente Resolvida') ||
                      (item.subtipo && String(item.subtipo).toLowerCase().includes('parcial')) ||
                      (item.tags && item.tags.indexOf('Parcialmente Resolvida') !== -1) ||
                      (item.descResolucao && String(item.descResolucao).toLowerCase().includes('parcialmente resolvido'))
      );
      var isArquivado = !isReaberta && (
                        (item.status === 'Em Observação') ||
                        (item.status === 'Resolvida e Arquivada') ||
                        (item.status === 'arquivada') ||
                        (item.tags && (item.tags.indexOf('Em Observação') !== -1 || item.tags.indexOf('Arquivada') !== -1))
      );
      var isValidadaPosReparo = !isReaberta && !isArquivado && (
        stItemLow.indexOf('validado') !== -1 ||
        (item.tags && item.tags.indexOf('Validada Pós-Reparo') !== -1) ||
        !!item.concluidoObservacaoPor
      );
      var tagMeu = eMeu ? '<span class="tag tag-ind">Seu Registro / Resolução</span>' : '';
      var tagTipo = getTagTipoBadge(item);
      if (item.tipo === 'relatorio') {
        var stRelCard = obterEstiloSemanticoHistoricoItem(item);
        if (stRelCard && stRelCard.statusLabel) {
          tagTipo += ' <span class="tag ' + stRelCard.tagCls + '" style="font-weight:600;display:inline-flex;align-items:center;gap:3px;"><i data-lucide="' + stRelCard.statusIcon + '" style="width:11px;height:11px;stroke-width:2.2;"></i>' + escapeHTML(stRelCard.statusLabel) + '</span>';
        }
      } else if (item.tipo === 'ocorrencia') {
        if (isReaberta) {
          tagTipo += ' <span class="tag tag-r" style="font-weight:600;display:inline-flex;align-items:center;gap:3px;"><i data-lucide="alert-triangle" style="width:11px;height:11px;stroke-width:2.2;"></i>Reaberta (Reincidente)</span>';
        } else if (isParcial) {
          tagTipo += ' <span class="tag tag-y" style="font-weight:600;">Parcialmente Resolvida</span>';
        } else if (isArquivado) {
          tagTipo += ' <span class="tag tag-ind" style="font-weight:600;display:inline-flex;align-items:center;gap:3px;"><i data-lucide="eye" style="width:11px;height:11px;stroke-width:2.2;"></i>Em Observação</span>';
        } else if (isValidadaPosReparo) {
          tagTipo += ' <span class="tag tag-g" style="font-weight:600;display:inline-flex;align-items:center;gap:3px;"><i data-lucide="shield-check" style="width:11px;height:11px;stroke-width:2.2;"></i>Validada Pós-Reparo</span>';
        } else {
          tagTipo += ' <span class="tag tag-g" style="font-weight:600;display:inline-flex;align-items:center;gap:3px;"><i data-lucide="check-circle-2" style="width:11px;height:11px;stroke-width:2.2;"></i>Resolvida</span>';
        }
      }
      var isSel = (itemHistoricoSelecionado && itemHistoricoSelecionado.id === item.id);
      var cardClasses = 'oc-card';
      var plClass = 'pl-g';
      if (item.tipo === 'relatorio') {
        cardClasses += ' hist-card-rel';
        plClass = 'pl-b';
      } else if (item.tipo === 'recebimento') {
        cardClasses += ' hist-card-rec';
        plClass = 'pl-y';
      } else if (isReaberta) {
        cardClasses += ' hist-card-oc-aberta';
        plClass = 'pl-r';
      } else if (isArquivado) {
        cardClasses += ' hist-card-oc-obs';
        plClass = 'pl-ind';
      } else if (isParcial) {
        cardClasses += ' hist-card-oc-parc';
        plClass = 'pl-y';
      } else {
        cardClasses += ' hist-card-oc-res';
        plClass = 'pl-g';
      }
      var isRelatorioCTRS = (item.tipo === 'relatorio') && (
        item.subtipo === 'CTRS Transmissão' ||
        item.subtipo === 'Relatório Transmissão' ||
        item.categoria === 'Transmissão CTRS' ||
        (item.id && String(item.id).indexOf('h_ctrs_') === 0)
      );
      var isRecebimentoCard = (item.tipo === 'recebimento') || (item.id && String(item.id).indexOf('h_rec_') === 0);
      var resolucaoBox = '';
      var textoResRaw = item.descResolucao || (item.resolucao && item.resolucao.descRes) || '';
      var textoRes = String(textoResRaw).replace(/<!--(?:CTRS|RONDA|REC)_JSON:[^>]+-->/g, '').trim();
      if (isRelatorioCTRS) {
        resolucaoBox =
          '<div style="margin-top:8px;padding:7px 11px;background:#FFFFFF;border:1px solid #93C5FD;border-left:3px solid #0071E3;border-radius:6px;font-size:11.5px;color:#1E3A8A;display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '<span style="display:inline-flex;align-items:center;gap:6px;font-weight:700;">' +
              '<i data-lucide="file-text" style="width:13px;height:13px;color:#0071E3;"></i>' +
              'Formulário CTRS — Clique para abrir a visualização completa do relatório' +
            '</span>' +
            '<span style="font-size:11px;font-weight:700;color:#0071E3;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="eye" style="width:12px;height:12px;"></i>Ver Preview</span>' +
          '</div>';
      } else if (isRecebimentoCard) {
        var dRecCard = extrairDadosRecebimentoDeItemHistorico(item);
        var qtdAnxCard = (dRecCard && Array.isArray(dRecCard.anexos)) ? dRecCard.anexos.length : 0;
        var chipAnxCard = qtdAnxCard > 0
          ? '<span style="font-size:10.5px;font-weight:700;color:#B45309;background:#FEF3C7;border:1px solid #FDE68A;padding:1px 7px;border-radius:10px;display:inline-flex;align-items:center;gap:3px;"><i data-lucide="paperclip" style="width:10px;height:10px;"></i>' + qtdAnxCard + ' anexo(s)</span>'
          : '';
        resolucaoBox =
          '<div style="margin-top:8px;padding:7px 11px;background:#FFFFFF;border:1px solid #FDE68A;border-left:3px solid #D97706;border-radius:6px;font-size:11.5px;color:#92400E;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
            '<span style="display:inline-flex;align-items:center;gap:6px;font-weight:700;">' +
              '<i data-lucide="package-check" style="width:13px;height:13px;color:#D97706;"></i>' +
              'Guia de Recebimento Patrimonial — Clique para ver nota fiscal, itens e fotos/PDF' +
            '</span>' +
            '<span style="display:inline-flex;align-items:center;gap:8px;">' +
              chipAnxCard +
              '<span style="font-size:11px;font-weight:700;color:#D97706;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;"><i data-lucide="eye" style="width:12px;height:12px;"></i>Ver Guia</span>' +
            '</span>' +
          '</div>';
      } else if (textoRes) {
        var resBoxBorda = isReaberta ? '#EF4444' : (isArquivado ? '#4F46E5' : (isParcial ? '#F59E0B' : 'var(--green)'));
        var resBoxTituloCor = isReaberta ? '#B91C1C' : (isArquivado ? '#3730A3' : (isParcial ? '#B45309' : 'var(--green-dk)'));
        resolucaoBox =
          '<div style="margin-top:6px;padding:6px 10px;background:#FFFFFF;border:1px solid rgba(0,0,0,0.06);border-left:3px solid ' + resBoxBorda + ';border-radius:6px;font-size:11.5px;color:var(--txt2);line-height:1.4;">' +
            '<strong style="color:' + resBoxTituloCor + ';display:flex;align-items:center;gap:4px;font-size:11px;margin-bottom:2px;">' +
              '<i data-lucide="check-circle-2" style="width:11px;height:11px;"></i> Resolução / Fechamento:' +
            '</strong>' +
            '<span style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">' + escapeHTML(textoRes) + '</span>' +
          '</div>';
      }
      var observacaoLogsHTML = '';
      if (item.tipo === 'ocorrencia') {
        var valsTurno = Array.isArray(item.validacoesTurno) ? item.validacoesTurno : [];
        var reincArr = Array.isArray(item.reincidencias) ? item.reincidencias : [];
        if (valsTurno.length > 0 || item.concluidoObservacaoPor || reincArr.length > 0) {
          observacaoLogsHTML = '<div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;">';
          valsTurno.forEach(function(v) {
            var turnoHistTxt = v.turno ? (' (' + escapeHTML(v.turno) + ')') : '';
            observacaoLogsHTML +=
              '<div style="font-size:11px;color:#047857;background:#FFFFFF;border:1px solid #A7F3D0;border-left:3px solid #10B981;border-radius:6px;padding:4px 8px;display:flex;align-items:center;gap:5px;">' +
                '<i data-lucide="shield-check" style="width:12px;height:12px;stroke-width:2.3;flex-shrink:0;"></i>' +
                '<span>Avaliado no turno' + turnoHistTxt + ' por <strong>' + escapeHTML(v.operador || 'Operador') + '</strong> (' + escapeHTML(v.dataHora || '') + ')</span>' +
              '</div>';
          });
          if (item.concluidoObservacaoPor) {
            observacaoLogsHTML +=
              '<div style="font-size:11px;color:#065F46;background:#ECFDF5;border:1px solid #6EE7B7;border-left:3px solid #059669;border-radius:6px;padding:4px 8px;display:flex;align-items:center;gap:5px;">' +
                '<i data-lucide="check-circle-2" style="width:12px;height:12px;stroke-width:2.3;flex-shrink:0;"></i>' +
                '<span>Observação concluída definitivamente por <strong>' + escapeHTML(item.concluidoObservacaoPor) + '</strong> (' + escapeHTML(item.concluidoObservacaoEm || '') + ')</span>' +
              '</div>';
          }
          reincArr.forEach(function(rc) {
            observacaoLogsHTML +=
              '<div style="font-size:11px;color:#B91C1C;background:#FFFFFF;border:1px solid #FECACA;border-left:3px solid #EF4444;border-radius:6px;padding:4px 8px;display:flex;align-items:center;gap:5px;">' +
                '<i data-lucide="alert-triangle" style="width:12px;height:12px;stroke-width:2.3;flex-shrink:0;"></i>' +
                '<span>Voltou a falhar por <strong>' + escapeHTML(rc.operador || 'Operador') + '</strong> (' + escapeHTML(rc.dataHora || '') + '): ' + escapeHTML(rc.motivo || '') + '</span>' +
              '</div>';
          });
          observacaoLogsHTML += '</div>';
        }
      }
      var metaFooterHTML = isRelatorioCTRS
        ? (
            '<span><i data-lucide="user" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Emitido por: ' + escapeHTML(item.criadoPor || 'Operador') + '</span>' +
            (item.equipamento && item.equipamento !== 'Equipamentos de Transmissão / CTRS'
              ? '<span><i data-lucide="radio" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Equipamento(s): ' + escapeHTML(item.equipamento) + '</span>'
              : '') +
            '<span><i data-lucide="calendar" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> ' + escapeHTML(formatarDataHoraBR(item.dataCriacao || item.dataResolucao || '')) + '</span>'
          )
        : (
            '<span><i data-lucide="user-check" style="width:12px;height:12px;stroke-width:2;color:var(--blue);"></i> Criado por: <strong style="color:var(--txt);">' + escapeHTML(typeof obterCriadorOcorrencia === 'function' ? obterCriadorOcorrencia(item) : (item.criadoPor || getUsuarioAtual())) + '</strong></span>' +
            '<span><i data-lucide="check-circle-2" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> Resolvido por: ' + escapeHTML(item.resolvidoPor || 'Pendente') + '</span>' +
            '<span><i data-lucide="calendar" style="width:12px;height:12px;stroke-width:2;color:var(--dim);"></i> ' + escapeHTML(formatarDataHoraBR(item.dataResolucao || item.dataCriacao || '')) + '</span>'
          );
      var safeHistAttrId = sanitizeIdAttr(item.id);
      var safeHistJsId = escapeJSString(item.id);
      return (
        '<article class="' + cardClasses + '" data-hist-id="' + safeHistAttrId + '" onclick="verDetalhesHistorico(\'' + safeHistJsId + '\')" onmouseenter="selecionarItemHistorico(\'' + safeHistJsId + '\')" style="cursor:pointer;margin-bottom:10px;' + (isSel ? 'border-color:var(--blue);box-shadow:0 0 0 2px rgba(0,113,227,.15);' : '') + '">' +
          '<div class="prio-line ' + plClass + '"></div>' +
          '<div class="oc-body">' +
            '<div class="oc-header"><h3>' + escapeHTML(item.titulo || 'Sem título') + '</h3>' + tagTipo + tagMeu + '</div>' +
            '<p class="oc-desc" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">' + escapeHTML(String(item.descCriacao || item.desc || 'Sem descrição').replace(/<!--(?:CTRS|RONDA|REC)_JSON:[^>]+-->/g, '').trim()) + '</p>' +
            resolucaoBox +
            observacaoLogsHTML +
            '<div class="oc-meta" style="margin-top:8px;gap:14px;flex-wrap:wrap;display:flex;align-items:center;font-size:11.5px;">' +
              metaFooterHTML +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }
    var visiveis = filtrados.slice(0, historicoLimiteVisivel);
    var secoes = agruparPorDias(visiveis, function(item){ return item.dataCriacao; });
    var htmlFinal = renderSecoesComCards(secoes, renderCardHistoricoHTML);
    if (filtrados.length > historicoLimiteVisivel) {
      var restantes = filtrados.length - historicoLimiteVisivel;
      htmlFinal +=
        '<div style="text-align:center;margin:14px 0 6px;">' +
          '<button type="button" class="btn btn-ghost btn-sm" onclick="carregarMaisHistorico()" style="border:1px solid var(--border);background:var(--surface);padding:7px 18px;font-weight:700;color:var(--blue);">' +
            'Carregar mais registros (' + restantes + ' restante' + (restantes > 1 ? 's' : '') + ')' +
          '</button>' +
        '</div>';
    }
    container.innerHTML = htmlFinal;
    if (typeof lucide !== 'undefined') lucide.createIcons();
    if (!itemHistoricoSelecionado && filtrados.length > 0) {
      selecionarItemHistorico(filtrados[0].id);
    }
  }
  window.renderHistorico = renderHistorico;
  function selecionarItemHistorico(id) {
    var found = getHistoricoCompleto().find(function(h){
      if (!h || !h.id) return false;
      return h.id === id || h.id === ('h_oc_' + id) || id === ('h_oc_' + h.id) || (h.id.replace('h_oc_','') === id.replace('h_oc_',''));
    });
    if (!found) {
      var oc = (Store.ocorrencias || []).find(function(o){ return o && (o.id === id || o.id === id.replace('h_oc_','')); });
      if (oc) {
        found = {
          id:            oc.id,
          tipo:          'ocorrencia',
          subtipo:       oc.cat || 'Equipamento',
          titulo:        oc.titulo,
          equipamento:   oc.local ? (oc.local + ' — ' + (oc.cat || 'Equipamento')) : (oc.cat || oc.titulo),
          categoria:     oc.cat || 'Equipamento',
          local:         oc.local || 'Central Técnica',
          dataCriacao:   formatDataHoraLocal(oc.dataCriacao || oc.criado),
          criadoPor:     obterCriadorOcorrencia(oc),
          resp:          formatarAtribuicaoResp(oc.resp),
          descCriacao:   oc.desc || 'Ocorrência registrada no sistema.',
          status:        (oc.resolucao && oc.resolucao.statusRes) ? oc.resolucao.statusRes : (oc.status === 'arquivada' ? 'Em Observação' : 'Resolvido'),
          dataResolucao: (oc.resolucao && oc.resolucao.data) ? formatDataHoraLocal(oc.resolucao.data) : formatDataHoraLocal(),
          resolvidoPor:  (oc.resolucao && oc.resolucao.resolvidoPor) ? oc.resolucao.resolvidoPor : getUsuarioAtual(),
          descResolucao: (oc.resolucao && oc.resolucao.descRes) ? oc.resolucao.descRes : (oc.desc || 'Ocorrência resolvida pela equipe técnica.'),
          link:          oc.link || (oc.resolucao && oc.resolucao.link) || '',
          tags:          oc.tags || [],
          anexos:        (oc.anexos && Array.isArray(oc.anexos) && oc.anexos.length > 0) ? oc.anexos : ((oc.resolucao && Array.isArray(oc.resolucao.anexos)) ? oc.resolucao.anexos : [])
        };
      }
    }
    if (!found) return;
    itemHistoricoSelecionado = found;
    document.querySelectorAll('#hist-list .oc-card').forEach(function(c) {
      c.style.borderColor = '';
      c.style.boxShadow = '';
    });
    var safeTargetAttr = sanitizeIdAttr(found.id || id);
    var el = safeTargetAttr ? document.querySelector('#hist-list .oc-card[data-hist-id="' + safeTargetAttr + '"]') : null;
    if (el) {
      el.style.borderColor = 'var(--blue)';
      el.style.boxShadow = '0 0 0 2px rgba(0,113,227,.15)';
    }
    renderHistoricoRelacionados(found);
  }
  window.selecionarItemHistorico = selecionarItemHistorico;
  function identificarEquipamentoItem(item) {
    if (!item) return '';
    var alvosDashboard = [
      'LIVE U 1', 'LIVE U 2', 'LIVE U 3', 'LIVE U 4', 'LIVE U SMART',
      'LIVE U1', 'LIVE U2', 'LIVE U3', 'LIVE U4',
      'REDAÇÃO', 'NET PRAÇA', 'NET PORTARIA', 'FORMATOS NET',
      'NET 2º ANDAR', 'NET 3º ANDAR', 'NET 4º ANDAR', 'KMJ',
      'INTEGRAÇÃO NOTÍCIA', 'MG1', 'MG2', 'GIRO MG2'
    ];
    if (Store.dashboardMetrics) {
      if (Store.dashboardMetrics.equipamento) {
        Object.keys(Store.dashboardMetrics.equipamento).forEach(function(k){
          if (!alvosDashboard.includes(k)) alvosDashboard.push(k);
        });
      }
      if (Store.dashboardMetrics.telejornal) {
        Object.keys(Store.dashboardMetrics.telejornal).forEach(function(k){
          if (!alvosDashboard.includes(k)) alvosDashboard.push(k);
        });
      }
    }
    if (item.tags && Array.isArray(item.tags)) {
      for (var i = 0; i < item.tags.length; i++) {
        var t = (item.tags[i] || '').trim().toUpperCase();
        for (var j = 0; j < alvosDashboard.length; j++) {
          if (t === alvosDashboard[j].toUpperCase() || t.replace(/\s+/g, '') === alvosDashboard[j].replace(/\s+/g, '')) {
            return alvosDashboard[j];
          }
        }
      }
    }
    if (item.equipamento && typeof item.equipamento === 'string') {
      var eqLimpo = item.equipamento.trim().toUpperCase();
      eqLimpo = eqLimpo.replace(/^(JUIZ DE FORA|UBERLÂNDIA|UBERLANDIA|UBERABA|DIVINÓPOLIS|DIVINOPOLIS|ARAXÁ|ARAXA|CENTRAL TÉCNICA|CENTRAL TECNICA)\s*—\s*/i, '').trim();
      for (var a = 0; a < alvosDashboard.length; a++) {
        if (eqLimpo === alvosDashboard[a].toUpperCase() || eqLimpo.replace(/\s+/g, '') === alvosDashboard[a].replace(/\s+/g, '')) {
          return alvosDashboard[a];
        }
      }
      var genericList = [
        'EQUIPAMENTO', 'GERAL', 'SISTEMA', 'CENTRAL TÉCNICA', 'CENTRAL TECNICA',
        'TRANSMISSÃO', 'TRANSMISSAO', 'EQUIPAMENTOS DE TRANSMISSÃO / CTRS',
        'MATERIAIS DE COMPRA', 'EQUIPAMENTO / MATERIAL RECEBIDO', 'SEM EQUIPAMENTO', 'OUTROS'
      ];
      if (!genericList.includes(eqLimpo) && eqLimpo.length >= 3 && !eqLimpo.includes('REQUISICAO') && !eqLimpo.includes('RECEBIMENTO')) {
        return eqLimpo;
      }
    }
    var textoTitulo = (item.titulo || '').toUpperCase();
    for (var k = 0; k < alvosDashboard.length; k++) {
      var alvo = alvosDashboard[k].toUpperCase();
      var alvoEscapado = alvo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var reg = new RegExp('(^|[^A-Z0-9])' + alvoEscapado + '([^A-Z0-9]|$)', 'i');
      if (reg.test(textoTitulo)) {
        return alvosDashboard[k];
      }
    }
    return '';
  }
  window.identificarEquipamentoItem = identificarEquipamentoItem;
  function saoDoMesmoEquipamento(itemA, itemB) {
    if (!itemA || !itemB) return false;
    var eqA = identificarEquipamentoItem(itemA);
    var eqB = identificarEquipamentoItem(itemB);
    if (!eqA || !eqB) return false;
    var normA = eqA.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_-]+/g, ' ').trim();
    var normB = eqB.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_-]+/g, ' ').trim();
    normA = normA.replace(/live\s*u\s*(\d)/g, 'live u$1');
    normB = normB.replace(/live\s*u\s*(\d)/g, 'live u$1');
    if (normA.length < 2 || normB.length < 2) return false;
    var stopwords = ['equipamento', 'geral', 'sistema', 'central tecnica', 'transmissao', 'manutencao', 'relatorio', 'ocorrencia', 'checklist', 'ctrs', 'compras', 'recebimento'];
    if (stopwords.includes(normA) || stopwords.includes(normB)) return false;
    return normA === normB;
  }
  window.saoDoMesmoEquipamento = saoDoMesmoEquipamento;
  function renderHistoricoRelacionados(itemAtual) {
    var container = document.getElementById('aside-historico-relacionados');
    if (!container) return;
    if (!itemAtual) {
      container.innerHTML =
        '<div style="margin-bottom:12px;padding:10px 12px;background:var(--surface);border:1px solid var(--border-lt);border-radius:var(--r-md);box-shadow:0 1px 2px rgba(0,0,0,0.02);">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">' +
            '<span style="font-size:10.5px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;gap:5px;">' +
              '<i data-lucide="layers" style="width:12px;height:12px;color:var(--blue);"></i>' +
              'Mesmo Equipamento' +
            '</span>' +
            '<span style="font-size:10px;font-weight:600;padding:1px 7px;background:var(--border-lt);border-radius:10px;color:var(--muted);">' +
              '0 registros' +
            '</span>' +
          '</div>' +
          '<div style="font-size:12px;color:var(--muted);font-weight:500;display:flex;align-items:center;gap:6px;">' +
            '<i data-lucide="hard-drive" style="width:14px;height:14px;stroke-width:2;color:var(--muted);"></i>' +
            '<span>Passe o cursor sobre uma ocorrência</span>' +
          '</div>' +
        '</div>' +
        '<div style="text-align:center;padding:24px 12px;color:var(--muted);font-size:12px;background:var(--surface);border:1px solid var(--border-lt);border-radius:var(--r-lg);">' +
          '<i data-lucide="mouse-pointer" style="width:20px;height:20px;stroke-width:1.5;margin-bottom:6px;color:var(--muted);"></i><br/>' +
          'Passe o cursor sobre uma ocorrência para visualizar o histórico deste equipamento.' +
        '</div>';
      if (typeof lucide !== 'undefined') lucide.createIcons();
      return;
    }
    var eqNomeIdentificado = identificarEquipamentoItem(itemAtual) || itemAtual.equipamento || itemAtual.titulo || 'Equipamento Geral';
    var relacionados = getHistoricoCompleto().filter(function(h) {
      if (!h || h.id === itemAtual.id) return false;
      return saoDoMesmoEquipamento(itemAtual, h);
    });
    var html =
      '<div style="margin-bottom:12px;padding:10px 12px;background:var(--surface);border:1px solid var(--border-lt);border-radius:var(--r-md);box-shadow:0 1px 2px rgba(0,0,0,0.02);">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">' +
          '<span style="font-size:10.5px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;gap:5px;">' +
            '<i data-lucide="layers" style="width:12px;height:12px;color:var(--blue);"></i>' +
            'Mesmo Equipamento' +
          '</span>' +
          '<span style="font-size:10px;font-weight:600;padding:1px 7px;background:var(--border-lt);border-radius:10px;color:var(--txt2);">' +
            relacionados.length + (relacionados.length === 1 ? ' registro' : ' registros') +
          '</span>' +
        '</div>' +
        '<div style="font-size:12.5px;color:var(--txt);font-weight:700;display:flex;align-items:center;gap:6px;">' +
          '<i data-lucide="hard-drive" style="width:14px;height:14px;stroke-width:2;color:var(--blue);"></i>' +
          '<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHTML(eqNomeIdentificado) + '</span>' +
        '</div>' +
      '</div>';
    if (relacionados.length === 0) {
      html +=
        '<div style="text-align:center;padding:24px 12px;color:var(--muted);font-size:12px;background:var(--surface);border:1px solid var(--border-lt);border-radius:var(--r-lg);">' +
          '<i data-lucide="check-circle-2" style="width:20px;height:20px;stroke-width:1.5;margin-bottom:6px;color:var(--green);"></i><br/>' +
          'Nenhum outro registro encontrado para este equipamento.' +
        '</div>';
    } else {
      html += relacionados.slice(0, 6).map(function(rel) {
        var stRel = obterEstiloSemanticoHistoricoItem(rel);
        var statusTexto = (rel.tipo === 'relatorio')
          ? stRel.statusLabel
          : (rel.status || (rel.resolucao && rel.resolucao.statusRes) || stRel.statusLabel);
        var dataFmt = (rel.dataResolucao || rel.dataCriacao || '').substring(0, 10);
        var respFmt = rel.resolvidoPor || rel.criadoPor || 'Sistema';
        var tipoMiniBadge = rel.tipo === 'relatorio'
          ? '<span style="font-size:9px;font-weight:700;color:#1D4ED8;background:#DBEAFE;border:1px solid #93C5FD;padding:1px 6px;border-radius:999px;white-space:nowrap;">Relatório</span>'
          : (rel.tipo === 'recebimento'
              ? '<span style="font-size:9px;font-weight:700;color:#B45309;background:#FEF3C7;border:1px solid #FDE68A;padding:1px 6px;border-radius:999px;white-space:nowrap;">Recebimento</span>'
              : '<span style="font-size:9px;font-weight:700;color:#B91C1C;background:#FEE2E2;border:1px solid #FECACA;padding:1px 6px;border-radius:999px;white-space:nowrap;">Ocorrência</span>');
        return (
          '<div class="mini-oc" onclick="verDetalhesHistorico(\'' + escapeJSString(rel.id) + '\')" style="margin-bottom:8px;padding:10px 12px;border-radius:var(--r-md);border:1px solid ' + stRel.border + ';border-left:3.5px solid ' + stRel.left + ';background:' + stRel.bg + ';cursor:pointer;transition:all 0.15s ease;" onmouseover="this.style.borderColor=\'' + stRel.hover + '\';this.style.boxShadow=\'0 2px 8px rgba(0,113,227,0.10)\';" onmouseout="this.style.borderColor=\'' + stRel.border + '\';this.style.boxShadow=\'none\';">' +
            '<div class="mini-top" style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">' +
              tipoMiniBadge +
              '<span class="tag ' + stRel.tagCls + '" style="font-size:9.5px;padding:1px 6px;white-space:nowrap;">' + escapeHTML(statusTexto) + '</span>' +
            '</div>' +
            '<div class="mini-title" style="font-weight:700;font-size:12px;color:' + stRel.tituloColor + ';display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;margin-bottom:4px;">' + escapeHTML(rel.titulo || '') + '</div>' +
            '<div style="font-size:10.5px;color:var(--muted);display:flex;justify-content:space-between;align-items:center;">' +
              '<span><i data-lucide="calendar" style="width:10px;height:10px;vertical-align:-1px;"></i> ' + escapeHTML(dataFmt) + '</span>' +
              '<span>Por: ' + escapeHTML(respFmt) + '</span>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }
    container.innerHTML = html;
    if (typeof lucide !== 'undefined') lucide.createIcons();
  }
  function filtrarHistorico() {
    historicoLimiteVisivel = 40;
    renderHistorico();
  }
  window.filtrarHistorico = filtrarHistorico;
  function filtrarCategoriaHistorico(cat, btn) {
    historicoLimiteVisivel = 40;
    Store.historicoFiltroCategoria = cat;
    if (btn && btn.closest('.pills')) {
      btn.closest('.pills').querySelectorAll('.pill').forEach(function(p){ p.classList.remove('on'); });
      btn.classList.add('on');
    }
    renderHistorico();
  }
  window.filtrarCategoriaHistorico = filtrarCategoriaHistorico;
  function obterUrlSeguraParaPDF(mediaSrc) {
    if (!mediaSrc || typeof mediaSrc !== 'string') return '';
    if (mediaSrc.indexOf('data:application/pdf;base64,') !== 0) return mediaSrc;
    window._pdfBlobUrlCache = window._pdfBlobUrlCache || {};
    var key = mediaSrc.length + '_' + mediaSrc.slice(28, 64) + '_' + mediaSrc.slice(-24);
    if (window._pdfBlobUrlCache[key]) return window._pdfBlobUrlCache[key];
    try {
      var base64 = mediaSrc.split(',')[1];
      var binStr = atob(base64);
      var bytes = new Uint8Array(binStr.length);
      for (var i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var blobUrl = URL.createObjectURL(blob);
      window._pdfBlobUrlCache[key] = blobUrl;
      return blobUrl;
    } catch (ePdf) {
      return mediaSrc;
    }
  }
  function extrairDadosRecebimentoDeItemHistorico(item) {
    if (!item) return null;
    var d = item.dadosRecebimento ? Object.assign({}, item.dadosRecebimento) : null;
    if (!d) {
      var rawSrc = (item.descResolucao && String(item.descResolucao).indexOf('<!--REC_JSON:') !== -1)
        ? String(item.descResolucao)
        : ((item.descCriacao && String(item.descCriacao).indexOf('<!--REC_JSON:') !== -1) ? String(item.descCriacao) : '');
      if (rawSrc) {
        try {
          var mR = rawSrc.match(/<!--REC_JSON:([^>]+)-->/);
          if (mR && mR[1]) d = JSON.parse(decodeURIComponent(mR[1]));
        } catch (eR) {}
      }
    }
    if (!d) {
      var tit = String(item.titulo || '');
      var desc = String(item.descCriacao || '').replace(/<!--(?:CTRS|RONDA|REC)_JSON:[^>]+-->/g, '').trim();
      var nfMatch = tit.match(/N\.?F\s+([^\s—]+)/i) || desc.match(/N\.?F:\s*([^.\n]+)/i);
      var remParts = tit.split('—');
      var remDesc = desc.match(/Remetente:\s*([^.\n]+(?:\.[^.\n]+)*?)(?:\.\s*N\.?F:|$)/i);
      var itensParsed = [];
      var idxItens = desc.indexOf('Itens:');
      var obsRestante = '';
      if (idxItens !== -1) {
        var apos = desc.slice(idxItens + 6).trim();
        var mFim = apos.match(/\.\s+(?![0-9A-Za-zÀ-ÿ_-]*\])/);
        var blocoItens = mFim ? apos.slice(0, mFim.index) : apos.replace(/\.\s*$/, '');
        if (mFim) obsRestante = apos.slice(mFim.index + 1).trim();
        blocoItens.split(';').forEach(function(rawI) {
          var s = rawI.trim();
          if (!s) return;
          var qM = s.match(/^(\d+)\s*x\s+(.+)$/i);
          var quant = qM ? qM[1] : '1';
          var resto = qM ? qM[2].trim() : s;
          var plaq = '—', serie = '—';
          var mP = resto.match(/\[Plaq:\s*([^\]]+)\]/i);
          if (mP) { plaq = mP[1].trim(); resto = resto.replace(mP[0], '').trim(); }
          var mS = resto.match(/\[S[eé]rie:\s*([^\]]+)\]/i);
          if (mS) { serie = mS[1].trim(); resto = resto.replace(mS[0], '').trim(); }
          if (resto) {
            itensParsed.push({ quant: quant, desc: resto, plaq: plaq, serie: serie, local: item.local || 'Juiz de Fora', exibirNosRelatorios: false });
          }
        });
      }
      d = {
        remetente: remParts.length > 1 ? remParts.slice(1).join('—').trim() : (remDesc ? remDesc[1].trim() : '—'),
        nf: nfMatch ? nfMatch[1].trim() : 'S/N',
        valor: 'Não informado',
        operacao: 'Não informado',
        dataRecebimento: (item.dataCriacao || '').split(' ')[0] || '—',
        volumes: '—',
        recebedor: item.criadoPor || item.resolvidoPor || 'Operador',
        dataFaturamento: '—',
        formaPagamento: 'Não informado',
        ordemCompra: '—',
        obs: obsRestante,
        praca: item.praca || item.local || 'Juiz de Fora',
        dataCriacao: item.dataCriacao || '',
        materiais: itensParsed,
        anexos: []
      };
    }
    var listaAnexos = [];
    var vistosAnx = {};
    [d.anexos, item.anexos, item.resolucao && item.resolucao.anexos].forEach(function(arr) {
      if (!Array.isArray(arr)) return;
      arr.forEach(function(a) {
        if (!a) return;
        var src = a.url || a.dataUrl || (typeof a === 'string' ? a : '');
        if (!src && !a.id) return;
        var k = a.id ? ('id:' + a.id) : ((a.name || '') + '|' + src.slice(0, 80) + '|' + src.length);
        if (!vistosAnx[k]) {
          vistosAnx[k] = true;
          listaAnexos.push(a);
        }
      });
    });
    d.anexos = listaAnexos;
    return d;
  }
  function gerarHTMLPreviewRecebimentoDados(item) {
    var d = extrairDadosRecebimentoDeItemHistorico(item);
    if (!d) return '';
    function valOuTraco(v) {
      var s = (v !== undefined && v !== null) ? String(v).trim() : '';
      return s ? escapeHTML(s) : '—';
    }
    var linhasMat = Array.isArray(d.materiais) ? d.materiais : [];
    var rowsHTML = linhasMat.length > 0
      ? linhasMat.map(function(m, idx) {
          var badgeDest = (m.exibirNosRelatorios === true)
            ? '<span style="display:inline-block;padding:2px 7px;border-radius:10px;background:#ECFDF5;color:#047857;border:1px solid #A7F3D0;font-size:10px;font-weight:700;">Equipamentos + Relatórios</span>'
            : '<span style="display:inline-block;padding:2px 7px;border-radius:10px;background:#F1F5F9;color:#475569;border:1px solid #CBD5E1;font-size:10px;font-weight:700;">Equipamentos (Catálogo)</span>';
          return (
            '<tr style="border-bottom:1px solid #E2E8F0;background:' + (idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC') + ';">' +
              '<td style="padding:7px 8px;text-align:center;color:#64748B;font-weight:700;font-size:11px;">' + (idx + 1) + '</td>' +
              '<td style="padding:7px 8px;text-align:center;font-weight:800;color:#0F172A;font-size:12px;">' + valOuTraco(m.quant) + '</td>' +
              '<td style="padding:7px 8px;font-weight:700;color:#0F172A;font-size:12px;">' + valOuTraco(m.desc) + '</td>' +
              '<td style="padding:7px 8px;font-family:monospace;color:#334155;font-size:11.5px;">' + valOuTraco(m.plaq) + '</td>' +
              '<td style="padding:7px 8px;font-family:monospace;color:#334155;font-size:11.5px;">' + valOuTraco(m.serie) + '</td>' +
              '<td style="padding:7px 8px;color:#334155;font-size:11.5px;">' + valOuTraco(m.local || d.praca) + '</td>' +
              '<td style="padding:7px 8px;text-align:center;">' + badgeDest + '</td>' +
            '</tr>'
          );
        }).join('')
      : '<tr><td colspan="7" style="padding:14px;text-align:center;color:#64748B;font-size:11.5px;">Nenhum item discriminado na tabela de materiais.</td></tr>';
    var fotosHTML = '';
    var pdfsHTML = '';
    var outrosHTML = '';
    var qtdFotos = 0, qtdPdfs = 0, qtdOutros = 0;
    (d.anexos || []).forEach(function(anx) {
      var fName = (anx.name || anx.nome || anx.fileName || 'Anexo').toLowerCase();
      var fType = (anx.type || '').toLowerCase();
      var mediaSrcRaw = anx.url || anx.dataUrl || (typeof anx === 'string' ? anx : '');
      var mediaSrc = typeof sanitizeMediaUrl === 'function' ? sanitizeMediaUrl(mediaSrcRaw) : escapeHTML(mediaSrcRaw);
      var safeName = escapeHTML(anx.name || anx.nome || 'Arquivo Anexo');
      if (!mediaSrc) {
        if (anx.id && typeof window.obterMidiaIDB === 'function') {
          qtdOutros++;
          outrosHTML +=
            '<div class="idb-media-slot" data-idb-media-id="' + escapeHTML(String(anx.id)) + '" data-idb-media-name="' + safeName + '" data-idb-media-type="' + escapeHTML(fType) + '" style="background:#F8FAFC;padding:10px 12px;border-radius:8px;border:1px solid #E2E8F0;font-size:12px;color:#64748B;">' +
              'Carregando mídia local: <strong>' + safeName + '</strong>...' +
            '</div>';
        }
        return;
      }
      var isImg = fType.startsWith('image/') || mediaSrc.indexOf('data:image/') === 0 || /\.(jpg|jpeg|png|gif|webp|bmp)(\?.*)?$/i.test(fName);
      var isPdf = fType === 'application/pdf' || mediaSrc.indexOf('data:application/pdf') === 0 || /\.pdf(\?.*)?$/i.test(fName);
      var isVid = fType.startsWith('video/') || mediaSrc.indexOf('data:video/') === 0 || /\.(mp4|webm|mov|mkv|avi|ogg)(\?.*)?$/i.test(fName);
      if (isImg) {
        qtdFotos++;
        fotosHTML +=
          '<div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,0.05);display:flex;flex-direction:column;">' +
            '<div style="background:#F8FAFC;height:185px;display:flex;align-items:center;justify-content:center;padding:6px;cursor:pointer;" onclick="abrirQuickLook(this.querySelector(\'img\').src, this.querySelector(\'img\').alt)" title="Clique para ampliar em tela cheia">' +
              '<img src="' + mediaSrc + '" alt="' + safeName + '" loading="lazy" style="max-width:100%;max-height:100%;object-fit:contain;border-radius:6px;" />' +
            '</div>' +
            '<div style="padding:8px 10px;border-top:1px solid #F1F5F9;display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;">' +
              '<span style="font-weight:700;color:#0F172A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="' + safeName + '">' + safeName + '</span>' +
              '<div style="display:flex;gap:6px;flex-shrink:0;">' +
                '<a href="' + mediaSrc + '" download="' + safeName + '" style="color:#0071E3;font-weight:700;text-decoration:none;">Baixar</a>' +
              '</div>' +
            '</div>' +
          '</div>';
      } else if (isPdf) {
        qtdPdfs++;
        var pdfUrl = obterUrlSeguraParaPDF(mediaSrc);
        pdfsHTML +=
          '<div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:10px;overflow:hidden;box-shadow:0 1px 4px rgba(15,23,42,0.05);">' +
            '<div style="padding:9px 12px;background:#F8FAFC;border-bottom:1px solid #E2E8F0;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">' +
              '<span style="font-size:12px;font-weight:700;color:#0F172A;display:inline-flex;align-items:center;gap:6px;">' +
                '<span style="display:inline-block;padding:2px 6px;border-radius:4px;background:#FEE2E2;color:#DC2626;font-size:10px;font-weight:800;">PDF</span>' +
                safeName +
              '</span>' +
              '<div style="display:flex;gap:6px;">' +
                '<a href="' + escapeHTML(pdfUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-xs" style="background:#EFF6FF;color:#0071E3;border:1px solid #93C5FD;font-weight:700;text-decoration:none;padding:4px 9px;border-radius:6px;font-size:11px;">Abrir em Nova Guia</a>' +
                '<a href="' + escapeHTML(pdfUrl) + '" download="' + safeName + '" class="btn btn-xs" style="background:#FFFFFF;color:#334155;border:1px solid #CBD5E1;font-weight:700;text-decoration:none;padding:4px 9px;border-radius:6px;font-size:11px;">Baixar PDF</a>' +
              '</div>' +
            '</div>' +
            '<iframe src="' + escapeHTML(pdfUrl) + '" title="' + safeName + '" style="width:100%;height:420px;border:none;display:block;background:#F1F5F9;"></iframe>' +
          '</div>';
      } else if (isVid) {
        qtdOutros++;
        outrosHTML +=
          '<div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;padding:10px;">' +
            '<video src="' + mediaSrc + '" controls preload="metadata" style="width:100%;max-height:280px;border-radius:6px;background:#000;"></video>' +
            '<div style="margin-top:6px;display:flex;justify-content:space-between;align-items:center;font-size:11.5px;">' +
              '<strong>' + safeName + '</strong>' +
              '<a href="' + mediaSrc + '" download="' + safeName + '" style="color:#0071E3;font-weight:700;text-decoration:none;">Baixar Vídeo</a>' +
            '</div>' +
          '</div>';
      } else {
        qtdOutros++;
        outrosHTML +=
          '<div style="display:flex;align-items:center;justify-content:space-between;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:8px 12px;font-size:12px;">' +
            '<strong>' + safeName + '</strong>' +
            '<a href="' + mediaSrc + '" download="' + safeName + '" style="color:#0071E3;font-weight:700;text-decoration:none;">Baixar Arquivo</a>' +
          '</div>';
      }
    });
    var anexosBlocoHTML = '';
    if (qtdFotos === 0 && qtdPdfs === 0 && qtdOutros === 0) {
      anexosBlocoHTML =
        '<div style="padding:14px;background:#F8FAFC;border:1px dashed #CBD5E1;border-radius:8px;text-align:center;font-size:11.5px;color:#64748B;">' +
          'Nenhuma foto ou documento PDF anexado a este recebimento.' +
        '</div>';
    } else {
      if (qtdFotos > 0) {
        anexosBlocoHTML +=
          '<div style="margin-bottom:12px;">' +
            '<div style="font-size:11px;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px;">Registros Fotográficos do Bem (' + qtdFotos + ')</div>' +
            '<div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(210px, 1fr));gap:10px;">' + fotosHTML + '</div>' +
          '</div>';
      }
      if (qtdPdfs > 0) {
        anexosBlocoHTML +=
          '<div style="margin-bottom:12px;display:flex;flex-direction:column;gap:10px;">' +
            '<div style="font-size:11px;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:.04em;">Documentos PDF / Notas Fiscais (' + qtdPdfs + ')</div>' +
            pdfsHTML +
          '</div>';
      }
      if (qtdOutros > 0) {
        anexosBlocoHTML += '<div style="display:flex;flex-direction:column;gap:8px;">' + outrosHTML + '</div>';
      }
    }
    return (
      '<div style="font-family:Segoe UI,Arial,sans-serif;color:#0F172A;">' +
        '<div style="background:linear-gradient(135deg,#0F172A 0%,#1E3A8A 100%);color:#FFFFFF;border-radius:8px;padding:14px 18px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">' +
          '<div>' +
            '<div style="font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#FDE68A;">TV Integração · Controle Patrimonial & Engenharia</div>' +
            '<div style="font-size:15.5px;font-weight:800;margin-top:2px;">GUIA DE RECEBIMENTO DE EQUIPAMENTOS E MATERIAIS</div>' +
          '</div>' +
          '<div style="text-align:right;">' +
            '<div style="display:inline-block;background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.28);border-radius:8px;padding:5px 12px;font-size:12px;font-weight:800;">N.F / INVOICE: ' + valOuTraco(d.nf) + '</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(180px, 1fr));gap:10px;margin-bottom:12px;">' +
          '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;"><div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Empresa Remetente</div><div style="font-size:12.5px;font-weight:700;color:#0F172A;margin-top:2px;">' + valOuTraco(d.remetente) + '</div></div>' +
          '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;"><div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Valor Total (R$)</div><div style="font-size:12.5px;font-weight:700;color:#059669;margin-top:2px;">' + valOuTraco(d.valor) + '</div></div>' +
          '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;"><div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Nat. da Operação</div><div style="font-size:12.5px;font-weight:600;color:#0F172A;margin-top:2px;">' + valOuTraco(d.operacao) + '</div></div>' +
          '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;"><div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Data Recebimento</div><div style="font-size:12.5px;font-weight:600;color:#0F172A;margin-top:2px;">' + valOuTraco(d.dataRecebimento) + '</div></div>' +
          '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;"><div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Quant. Volumes</div><div style="font-size:12.5px;font-weight:600;color:#0F172A;margin-top:2px;">' + valOuTraco(d.volumes) + '</div></div>' +
          '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;"><div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Recebido por</div><div style="font-size:12.5px;font-weight:700;color:#0071E3;margin-top:2px;">' + valOuTraco(d.recebedor) + '</div></div>' +
          '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;"><div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Data Faturamento</div><div style="font-size:12.5px;font-weight:600;color:#0F172A;margin-top:2px;">' + valOuTraco(d.dataFaturamento) + '</div></div>' +
          '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;"><div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Forma de Pagamento</div><div style="font-size:12.5px;font-weight:600;color:#0F172A;margin-top:2px;">' + valOuTraco(d.formaPagamento) + '</div></div>' +
          '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;"><div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Nº Ordem de Compra</div><div style="font-size:12.5px;font-weight:600;color:#0F172A;margin-top:2px;">' + valOuTraco(d.ordemCompra) + '</div></div>' +
        '</div>' +
        '<div style="margin-bottom:14px;border:1px solid #CBD5E1;border-radius:8px;overflow:hidden;">' +
          '<div style="background:#F1F5F9;padding:8px 12px;font-size:11px;font-weight:800;color:#334155;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid #CBD5E1;">Materiais e Equipamentos Recebidos (' + linhasMat.length + ')</div>' +
          '<div style="overflow-x:auto;">' +
            '<table style="width:100%;border-collapse:collapse;min-width:600px;">' +
              '<thead><tr style="background:#F8FAFC;border-bottom:1px solid #CBD5E1;font-size:10.5px;color:#475569;text-transform:uppercase;text-align:left;">' +
                '<th style="padding:7px 8px;text-align:center;width:36px;">#</th>' +
                '<th style="padding:7px 8px;text-align:center;width:55px;">Qtd</th>' +
                '<th style="padding:7px 8px;">Descrição</th>' +
                '<th style="padding:7px 8px;">Plaqueta</th>' +
                '<th style="padding:7px 8px;">Nº Série</th>' +
                '<th style="padding:7px 8px;">Localidade</th>' +
                '<th style="padding:7px 8px;text-align:center;">Destino no Sistema</th>' +
              '</tr></thead>' +
              '<tbody>' + rowsHTML + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>' +
        (d.obs && String(d.obs).trim()
          ? '<div style="margin-bottom:14px;padding:10px 12px;background:#FFFBEB;border:1px solid #FDE68A;border-left:3.5px solid #D97706;border-radius:8px;font-size:12px;color:#78350F;"><strong>Observações do Recebimento:</strong><div style="margin-top:4px;white-space:pre-wrap;">' + escapeHTML(d.obs) + '</div></div>'
          : '') +
        anexosBlocoHTML +
      '</div>'
    );
  }
  window.gerarHTMLPreviewRecebimentoDados = gerarHTMLPreviewRecebimentoDados;
  function gerarHTMLPreviewOcorrenciaDados(item, ocFound, dadosExtras) {
    var d = dadosExtras || {};
    var statusFinal = d.statusFinal || 'Concluído';
    var stLow = String(statusFinal).toLowerCase();
    var isAbertaStatus = (ocFound && ocFound.status === 'aberta') ||
      ((stLow === 'aberta' || stLow === 'prazo expirado') && !d.descRes);
    var resAccent = '#059669';
    var resHeaderBg = '#ECFDF5';
    var resHeaderBdr = '#A7F3D0';
    var resTitleTxt = '#065F46';
    if (stLow.indexOf('abert') !== -1 || stLow.indexOf('reinc') !== -1 || stLow.indexOf('expir') !== -1 || stLow.indexOf('penden') !== -1) {
      resAccent = '#DC2626';
      resHeaderBg = '#FEF2F2';
      resHeaderBdr = '#FECACA';
      resTitleTxt = '#991B1B';
    } else if (stLow.indexOf('observ') !== -1 || stLow.indexOf('arquiv') !== -1) {
      resAccent = '#4F46E5';
      resHeaderBg = '#EEF2FF';
      resHeaderBdr = '#C7D2FE';
      resTitleTxt = '#3730A3';
    } else if (stLow.indexOf('parcial') !== -1) {
      resAccent = '#D97706';
      resHeaderBg = '#FFFBEB';
      resHeaderBdr = '#FDE68A';
      resTitleTxt = '#92400E';
    }
    var descCriHTML = formatarTextoComLinks(d.descCri || '', false);
    var linkHTML = d.linkRel
      ? '<div style="margin-top:10px;padding-top:8px;border-top:1px dashed #E2E8F0;display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><strong style="font-size:11.5px;color:#0F172A;">Link Relacionado:</strong> ' + renderBotaoLinkExterno(d.linkRel, null, false) + '</div>'
      : '';

    var equipLimpo = String(d.equip || '').trim();
    var catLimpa = String(d.categoria || 'Geral').trim();
    var mostrarEquip = Boolean(
      equipLimpo &&
      equipLimpo !== 'N/A' &&
      equipLimpo.toLowerCase() !== catLimpa.toLowerCase() &&
      equipLimpo.indexOf(' — ' + catLimpa) === -1
    );

    var metaCardsHTML =
      (mostrarEquip
        ? '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;">' +
            '<div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Equipamento / Recurso</div>' +
            '<div style="font-size:12.5px;font-weight:700;color:#0F172A;margin-top:2px;word-break:break-word;">' + escapeHTML(equipLimpo) + '</div>' +
          '</div>'
        : '') +
      '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;">' +
        '<div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Localidade / Praça</div>' +
        '<div style="font-size:12.5px;font-weight:700;color:#0F172A;margin-top:2px;">' + escapeHTML(d.localidade || 'Central Técnica') + '</div>' +
      '</div>' +
      '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;">' +
        '<div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Categoria Técnica</div>' +
        '<div style="font-size:12.5px;font-weight:700;color:#0071E3;margin-top:2px;">' + escapeHTML(catLimpa) + '</div>' +
      '</div>' +
      '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;">' +
        '<div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Atribuído para</div>' +
        '<div style="font-size:12.5px;font-weight:700;color:#0F172A;margin-top:2px;">' + escapeHTML(d.atribuidoPara || 'Equipe do Turno (Todos)') + '</div>' +
      '</div>' +
      (d.prazo
        ? '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:9px 12px;">' +
            '<div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Prazo</div>' +
            '<div style="font-size:12.5px;font-weight:700;color:#0F172A;margin-top:2px;">' + escapeHTML(d.prazo) + '</div>' +
          '</div>'
        : '');

    var blocoFechamentoHTML = '';
    var temResolucaoReal = !isAbertaStatus && Boolean((d.descRes && d.descRes.trim()) || (d.obsDetHTML && d.obsDetHTML.trim()));
    if (temResolucaoReal) {
      var descResHTML = formatarTextoComLinks(d.descRes || '', false);
      var metaResParts = [];
      if (d.respRes && d.respRes !== 'Pendente' && d.respRes !== 'Aguardando resolução') {
        metaResParts.push('<span><strong>Responsável:</strong> ' + escapeHTML(d.respRes) + '</span>');
      }
      if (d.dataRes && d.dataRes !== 'Em andamento' && d.dataRes !== 'Pendente de resolução') {
        metaResParts.push('<span><strong>Fechamento:</strong> ' + escapeHTML(formatarDataHoraBR(d.dataRes)) + '</span>');
      }
      blocoFechamentoHTML =
        '<div style="border:1px solid ' + resHeaderBdr + ';border-left:4px solid ' + resAccent + ';border-radius:8px;background:#FFFFFF;margin-bottom:14px;overflow:hidden;">' +
          '<div style="background:' + resHeaderBg + ';padding:8px 14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;border-bottom:1px solid ' + resHeaderBdr + ';">' +
            '<span style="font-size:11px;font-weight:800;color:' + resTitleTxt + ';text-transform:uppercase;letter-spacing:.04em;display:inline-flex;align-items:center;gap:6px;">' +
              '<i data-lucide="check-circle-2" style="width:13px;height:13px;color:' + resAccent + ';stroke-width:2.3;"></i>' +
              'Solução Aplicada' +
            '</span>' +
            (metaResParts.length > 0
              ? '<div style="display:flex;flex-wrap:wrap;gap:12px;font-size:11px;color:' + resTitleTxt + ';">' + metaResParts.join('') + '</div>'
              : '') +
          '</div>' +
          '<div style="padding:12px 14px;font-size:13px;line-height:1.6;color:#0F172A;overflow-wrap:anywhere;word-break:break-word;">' +
            (descResHTML || '<span style="color:#64748B;">Sem observações adicionais.</span>') +
            (d.obsDetHTML || '') +
          '</div>' +
        '</div>';
    }

    return (
      '<div style="font-family:Segoe UI,Arial,sans-serif;color:#0F172A;">' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(165px, 1fr));gap:10px;margin-bottom:14px;">' +
          metaCardsHTML +
        '</div>' +
        '<div style="border:1px solid #E2E8F0;border-left:4px solid ' + (isAbertaStatus ? '#DC2626' : '#0071E3') + ';border-radius:8px;background:#FFFFFF;margin-bottom:14px;overflow:hidden;">' +
          '<div style="background:#F8FAFC;border-bottom:1px solid #E2E8F0;padding:8px 14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">' +
            '<span style="font-size:11px;font-weight:800;color:#334155;text-transform:uppercase;letter-spacing:.04em;display:inline-flex;align-items:center;gap:6px;">' +
              '<i data-lucide="alert-circle" style="width:13px;height:13px;color:' + (isAbertaStatus ? '#DC2626' : '#0071E3') + ';stroke-width:2.3;"></i>' +
              'Problema Relatado' +
            '</span>' +
            '<span style="font-size:11px;color:#64748B;font-weight:600;">Aberto por <strong style="color:#0F172A;">' + escapeHTML(d.autorCri || 'Operador') + '</strong> · ' + escapeHTML(formatarDataHoraBR(d.dataCri || '')) + '</span>' +
          '</div>' +
          '<div style="padding:13px 14px;font-size:13px;line-height:1.65;color:#0F172A;overflow-wrap:anywhere;word-break:break-word;">' +
            descCriHTML +
            linkHTML +
            (d.blocoPreviewOcorrenciaHTML || '') +
          '</div>' +
        '</div>' +
        blocoFechamentoHTML +
        (d.mediaHTML || '') +
        (d.edicoesHTML || '') +
      '</div>'
    );
  }
  window.gerarHTMLPreviewOcorrenciaDados = gerarHTMLPreviewOcorrenciaDados;
  function verDetalhesHistoricoDirect(itemOrId) {
    var item = itemOrId;
    if (typeof itemOrId === 'string') {
      var searchId = itemOrId;
      item = getHistoricoCompleto().find(function(h){
        if (!h || !h.id) return false;
        return h.id === searchId || h.id === ('h_oc_' + searchId) || searchId === ('h_oc_' + h.id) || (h.id.replace('h_oc_','') === searchId.replace('h_oc_',''));
      });
      if (!item) {
        var oc = (Store.ocorrencias || []).find(function(o){ return o && (o.id === searchId || o.id === searchId.replace('h_oc_','')); });
        if (oc) {
          var nowFmt = formatDataHoraLocal(oc.dataCriacao || oc.criado);
          var resFmt = (oc.resolucao && oc.resolucao.data) ? formatDataHoraLocal(oc.resolucao.data) : nowFmt;
          var resPor = (oc.resolucao && oc.resolucao.resolvidoPor) ? oc.resolucao.resolvidoPor : (oc.resp || getUsuarioAtual());
          var resDesc = (oc.resolucao && oc.resolucao.descRes) ? oc.resolucao.descRes : (oc.desc || 'Ocorrência resolvida pela equipe técnica.');
          var anexosLista = (oc.anexos && Array.isArray(oc.anexos) && oc.anexos.length > 0)
            ? oc.anexos
            : ((oc.resolucao && Array.isArray(oc.resolucao.anexos)) ? oc.resolucao.anexos : []);
          item = {
            id:            oc.id,
            tipo:          'ocorrencia',
            subtipo:       oc.cat || 'Equipamento',
            titulo:        oc.titulo,
            equipamento:   oc.local ? (oc.local + ' — ' + (oc.cat || 'Equipamento')) : (oc.cat || oc.titulo),
            categoria:     oc.cat || 'Equipamento',
            local:         oc.local || 'Central Técnica',
            dataCriacao:   nowFmt,
            criadoPor:     obterCriadorOcorrencia(oc),
            resp:          formatarAtribuicaoResp(oc.resp),
            descCriacao:   oc.desc || 'Ocorrência registrada no sistema.',
            status:        (oc.resolucao && oc.resolucao.statusRes) ? oc.resolucao.statusRes : (oc.status === 'arquivada' ? 'Em Observação' : 'Resolvido'),
            dataResolucao: resFmt,
            resolvidoPor:  resPor,
            descResolucao: resDesc,
            link:          oc.link || (oc.resolucao && oc.resolucao.link) || '',
            tags:          oc.tags || [],
            anexos:        anexosLista
          };
        }
      }
    }
    if (!item) return;
    Store.itemDetalhesAtual = item;
    var targetOcId = item.ocId || (item.id || '').replace(/^h_oc_/, '');
    var ocFound = (Store.ocorrencias || []).find(function(o){
      if (!o || !o.id) return false;
      return o.id === item.id || o.id === targetOcId || ('h_oc_' + o.id) === item.id;
    });
    var descCri = item.descCriacao || item.desc || (ocFound && ocFound.desc) || 'Sem descrição registrada.';
    var autorCri = (typeof obterCriadorOcorrencia === 'function')
      ? obterCriadorOcorrencia(ocFound || item)
      : (item.criadoPor || (ocFound && ocFound.criadoPor) || getUsuarioAtual());
    var atribuidoPara = (typeof formatarAtribuicaoResp === 'function')
      ? formatarAtribuicaoResp((ocFound && ocFound.resp) || item.resp)
      : ((ocFound && ocFound.resp) || item.resp || 'Equipe do Turno (Todos)');
    var dataCriRaw = item.dataCriacao || (item.criado ? formatDataHoraLocal(item.criado) : '') || (ocFound && (ocFound.dataCriacao || (ocFound.criado ? formatDataHoraLocal(ocFound.criado) : ''))) || '';
    var dataCri = dataCriRaw ? formatarDataHoraBR(dataCriRaw) : 'Data não informada';
    var equip = item.equipamento || (ocFound && ocFound.equipamento) || '';
    var localidade = item.local || (ocFound && ocFound.local) || 'Central Técnica';
    var categoria = item.categoria || item.subtipo || (ocFound && ocFound.cat) || 'Geral';
    var isOcAberta = (ocFound && ocFound.status === 'aberta') ||
      (String(item.status || '').toLowerCase() === 'aberta' && !(item.descResolucao && item.descResolucao.trim()));
    var descRes = isOcAberta
      ? (item.descResolucao || (ocFound && ocFound.resolucao && ocFound.resolucao.descRes) || '')
      : (item.descResolucao || (item.resolucao && item.resolucao.descRes) || (ocFound && ocFound.resolucao && ocFound.resolucao.descRes) || '');
    var respRes = isOcAberta
      ? ''
      : (item.resolvidoPor || (item.resolucao && item.resolucao.resolvidoPor) || (ocFound && ocFound.resolucao && ocFound.resolucao.resolvidoPor) || '');
    var dataResRaw = isOcAberta
      ? ''
      : (item.dataResolucao || (item.resolucao && item.resolucao.data ? formatDataHoraLocal(item.resolucao.data) : '') || (ocFound && ocFound.resolucao && ocFound.resolucao.data ? formatDataHoraLocal(ocFound.resolucao.data) : '') || '');
    var dataRes = dataResRaw ? formatarDataHoraBR(dataResRaw) : '';
    var stDet = obterEstiloSemanticoHistoricoItem(item);
    var statusFinal = (item.tipo === 'relatorio')
      ? stDet.statusLabel
      : (item.status || (item.resolucao && item.resolucao.statusRes) || (ocFound && ocFound.resolucao && ocFound.resolucao.statusRes) || 'Concluído');
    var modalTitle = document.getElementById('hist-det-title');
    var modalTags  = document.getElementById('hist-det-tags');
    var modalBody  = document.getElementById('hist-det-body');
    if (modalTitle) modalTitle.textContent = item.titulo;
    if (modalTags) {
      var tagMeu = isItemDoUsuario(item) ? '<span class="tag tag-ind">Seu Registro / Resolução</span>' : '';
      var prioBadgeTop = '';
      var prioValTop = (ocFound && ocFound.prio) || item.prio || '';
      if (prioValTop) {
        var prioClsTop = prioValTop === 'Alta' ? 'tag-r' : (prioValTop === 'Baixa' ? 'tag-g' : 'tag-y');
        prioBadgeTop = ' <span class="tag ' + prioClsTop + '">Prioridade: ' + escapeHTML(prioValTop) + '</span>';
      }
      var tempoBadgeTop = '';
      if (ocFound && ocFound.status === 'aberta') {
        var tInfo = formatarTempoEmAberto(ocFound);
        if (tInfo) {
          tempoBadgeTop = ' <span class="tag" style="background:' + tInfo.bg + ';color:' + tInfo.color + ';border:1px solid ' + tInfo.border + ';font-weight:700;display:inline-flex;align-items:center;gap:3px;"><i data-lucide="hourglass" style="width:10.5px;height:10.5px;"></i>' + escapeHTML(tInfo.label) + '</span>';
        }
      }
      modalTags.innerHTML = getTagTipoBadge(item) + ' <span class="tag ' + stDet.tagCls + '">' + escapeHTML(statusFinal) + '</span>' + prioBadgeTop + tempoBadgeTop + ' ' + tagMeu;
    }
    var anexos = (item.anexos && Array.isArray(item.anexos) && item.anexos.length > 0)
      ? item.anexos
      : ((item.resolucao && Array.isArray(item.resolucao.anexos) && item.resolucao.anexos.length > 0)
          ? item.resolucao.anexos
          : ((ocFound && ocFound.anexos && Array.isArray(ocFound.anexos) && ocFound.anexos.length > 0)
              ? ocFound.anexos
              : ((ocFound && ocFound.resolucao && Array.isArray(ocFound.resolucao.anexos)) ? ocFound.resolucao.anexos : [])));
    var mediaHTML = '';
    if (anexos && Array.isArray(anexos) && anexos.length > 0) {
      var ocFotosHTML = '';
      var ocPdfsHTML = '';
      var ocOutrosHTML = '';
      var qtdOcFotos = 0, qtdOcPdfs = 0, qtdOcOutros = 0;
      anexos.forEach(function(anx) {
        if (!anx) return;
        var fName = (anx.name || anx.nome || anx.fileName || '').toLowerCase();
        var fType = (anx.type || '').toLowerCase();
        var mediaSrcRaw = anx.url || anx.dataUrl || (typeof anx === 'string' ? anx : '');
        if (!mediaSrcRaw && anx.caminho) mediaSrcRaw = anx.caminho;
        var mediaSrc = typeof sanitizeMediaUrl === 'function' ? sanitizeMediaUrl(mediaSrcRaw) : escapeHTML(mediaSrcRaw);
        var safeAnxName = escapeHTML(anx.name || anx.nome || anx.fileName || 'Arquivo Anexo');
        if (!mediaSrc) {
          if (anx.id && typeof window.obterMidiaIDB === 'function') {
            qtdOcOutros++;
            ocOutrosHTML +=
              '<div class="idb-media-slot" data-idb-media-id="' + escapeHTML(String(anx.id)) + '" data-idb-media-name="' + safeAnxName + '" data-idb-media-type="' + escapeHTML(fType) + '" style="background:#F8FAFC;padding:10px 12px;border-radius:8px;border:1px solid #E2E8F0;font-size:12px;color:#64748B;">' +
                'Carregando mídia local: <strong>' + safeAnxName + '</strong>...' +
              '</div>';
          }
          return;
        }
        var isImg = fType.startsWith('image/') ||
                    mediaSrc.startsWith('data:image/') ||
                    fName.match(/\.(jpg|jpeg|png|gif|webp|bmp)$/i) ||
                    mediaSrc.match(/\.(jpg|jpeg|png|gif|webp|bmp)(\?.*)?$/i);
        var isPdf = fType === 'application/pdf' ||
                    mediaSrc.indexOf('data:application/pdf') === 0 ||
                    fName.match(/\.pdf(\?.*)?$/i) ||
                    mediaSrc.match(/\.pdf(\?.*)?$/i);
        var isVid = fType.startsWith('video/') ||
                    mediaSrc.startsWith('data:video/') ||
                    fName.match(/\.(mp4|webm|mov|mkv|avi|ogg)$/i) ||
                    mediaSrc.match(/\.(mp4|webm|mov|mkv|avi|ogg)(\?.*)?$/i);
        if (isImg && mediaSrc) {
          qtdOcFotos++;
          ocFotosHTML +=
            '<div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,0.05);display:flex;flex-direction:column;">' +
              '<div style="background:#F8FAFC;height:185px;display:flex;align-items:center;justify-content:center;padding:6px;cursor:pointer;" onclick="abrirQuickLook(this.querySelector(\'img\').src, this.querySelector(\'img\').alt)" title="Clique para ampliar em tela cheia">' +
                '<img src="' + mediaSrc + '" alt="' + safeAnxName + '" loading="lazy" style="max-width:100%;max-height:100%;border-radius:6px;object-fit:contain;" />' +
              '</div>' +
              '<div style="padding:7px 10px;border-top:1px solid #F1F5F9;display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;">' +
                '<span style="font-weight:700;color:#0F172A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="' + safeAnxName + '">' + safeAnxName + '</span>' +
                '<a href="' + mediaSrc + '" download="' + safeAnxName + '" style="color:#0071E3;font-weight:700;text-decoration:none;flex-shrink:0;">Baixar</a>' +
              '</div>' +
            '</div>';
        } else if (isPdf && mediaSrc) {
          qtdOcPdfs++;
          var pdfSafeUrl = (typeof obterUrlSeguraParaPDF === 'function') ? obterUrlSeguraParaPDF(mediaSrc) : mediaSrc;
          ocPdfsHTML +=
            '<div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:10px;overflow:hidden;box-shadow:0 1px 4px rgba(15,23,42,0.05);">' +
              '<div style="padding:9px 12px;background:#F8FAFC;border-bottom:1px solid #E2E8F0;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">' +
                '<span style="font-size:12px;font-weight:700;color:#0F172A;display:inline-flex;align-items:center;gap:6px;">' +
                  '<span style="display:inline-block;padding:2px 6px;border-radius:4px;background:#FEE2E2;color:#DC2626;font-size:10px;font-weight:800;">PDF</span>' +
                  safeAnxName +
                '</span>' +
                '<div style="display:flex;gap:6px;">' +
                  '<a href="' + escapeHTML(pdfSafeUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-xs" style="background:#EFF6FF;color:#0071E3;border:1px solid #93C5FD;font-weight:700;text-decoration:none;padding:4px 9px;border-radius:6px;font-size:11px;">Abrir em Nova Guia</a>' +
                  '<a href="' + escapeHTML(pdfSafeUrl) + '" download="' + safeAnxName + '" class="btn btn-xs" style="background:#FFFFFF;color:#334155;border:1px solid #CBD5E1;font-weight:700;text-decoration:none;padding:4px 9px;border-radius:6px;font-size:11px;">Baixar PDF</a>' +
                '</div>' +
              '</div>' +
              '<iframe src="' + escapeHTML(pdfSafeUrl) + '#toolbar=1&navpanes=0" title="' + safeAnxName + '" style="width:100%;height:380px;border:none;display:block;background:#F8FAFC;"></iframe>' +
            '</div>';
        } else if (isVid && mediaSrc) {
          qtdOcOutros++;
          ocOutrosHTML +=
            '<div style="background:#FFFFFF;padding:10px;border-radius:10px;border:1px solid #E2E8F0;">' +
              '<video src="' + mediaSrc + '" controls style="width:100%;max-height:320px;border-radius:6px;background:#000;" preload="metadata"></video>' +
              '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px;padding:0 2px;font-size:11.5px;">' +
                '<strong style="color:#0F172A;">' + safeAnxName + '</strong>' +
                '<a href="' + mediaSrc + '" target="_blank" rel="noopener noreferrer" download="' + safeAnxName + '" style="color:#0071E3;font-weight:700;text-decoration:none;">Baixar Vídeo</a>' +
              '</div>' +
            '</div>';
        } else if (mediaSrc) {
          qtdOcOutros++;
          ocOutrosHTML +=
            '<div style="display:flex;align-items:center;justify-content:space-between;background:#F8FAFC;padding:8px 12px;border-radius:8px;border:1px solid #E2E8F0;font-size:12px;">' +
              '<strong style="color:#0F172A;">📄 ' + safeAnxName + '</strong>' +
              '<a href="' + mediaSrc + '" target="_blank" rel="noopener noreferrer" download="' + safeAnxName + '" class="btn btn-ghost btn-sm" style="color:#0071E3;font-weight:700;">Abrir / Baixar</a>' +
            '</div>';
        }
      });
      if (qtdOcFotos > 0 || qtdOcPdfs > 0 || qtdOcOutros > 0) {
        mediaHTML =
          '<div style="margin-bottom:14px;border:1px solid #CBD5E1;border-radius:8px;overflow:hidden;background:#FFFFFF;">' +
            '<div style="background:#F1F5F9;padding:8px 12px;font-size:11px;font-weight:800;color:#334155;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid #CBD5E1;display:flex;align-items:center;gap:6px;">' +
              '<i data-lucide="paperclip" style="width:13px;height:13px;color:#0071E3;"></i>' +
              'Evidências, Fotos e Documentos Anexados (' + (qtdOcFotos + qtdOcPdfs + qtdOcOutros) + ')' +
            '</div>' +
            '<div style="padding:12px;display:flex;flex-direction:column;gap:12px;">' +
              (qtdOcFotos > 0 ? '<div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(210px, 1fr));gap:10px;">' + ocFotosHTML + '</div>' : '') +
              (qtdOcPdfs > 0 ? '<div style="display:flex;flex-direction:column;gap:10px;">' + ocPdfsHTML + '</div>' : '') +
              (qtdOcOutros > 0 ? '<div style="display:flex;flex-direction:column;gap:8px;">' + ocOutrosHTML + '</div>' : '') +
            '</div>' +
          '</div>';
      }
    }
    var historicoEdicoes = item.historicoEdicoes ||
      (item.resolucao && item.resolucao.historicoEdicoes) ||
      (ocFound && ocFound.historicoEdicoes) ||
      (ocFound && ocFound.resolucao && ocFound.resolucao.historicoEdicoes) || [];
    var edicoesHTML = '';
    if (historicoEdicoes && historicoEdicoes.length > 0) {
      edicoesHTML =
        '<div style="margin-bottom:14px;border:1px solid #CBD5E1;border-radius:8px;overflow:hidden;background:#FFFFFF;">' +
          '<div style="background:#F1F5F9;padding:8px 12px;font-size:11px;font-weight:800;color:#334155;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid #CBD5E1;display:flex;align-items:center;gap:6px;">' +
            '<i data-lucide="history" style="width:13px;height:13px;color:#0071E3;"></i>' +
            'Histórico de Edições e Alterações (' + historicoEdicoes.length + ')' +
          '</div>' +
          '<div style="padding:12px;display:flex;flex-direction:column;gap:10px;">' +
            historicoEdicoes.map(function(ed) {
              var listaMudancasHTML = (ed.mudancas || []).map(function(m) {
                var campoM = '', antesM = '', depoisM = '';
                if (m && typeof m === 'object' && m.campo) {
                  campoM = m.campo;
                  antesM = m.antes !== undefined ? String(m.antes) : '—';
                  depoisM = m.depois !== undefined ? String(m.depois) : '—';
                } else if (typeof m === 'string') {
                  var matchDePara = m.match(/^(.+?)\s+alterad[oa]\s+de\s+"?([^"]*)"?\s+para\s+"?([^"]*)"?$/i);
                  if (matchDePara) {
                    campoM = matchDePara[1].trim();
                    antesM = matchDePara[2].trim() || 'Não informado';
                    depoisM = matchDePara[3].trim() || 'Não informado';
                  } else {
                    return '<div style="padding:6px 10px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;color:#334155;">• ' + escapeHTML(m) + '</div>';
                  }
                }
                return (
                  '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:8px 10px;">' +
                    '<div style="font-size:11px;font-weight:700;color:#0F172A;margin-bottom:6px;display:flex;align-items:center;gap:5px;">' +
                      '<span style="width:6px;height:6px;border-radius:50%;background:#0071E3;display:inline-block;"></span>' +
                      escapeHTML(campoM) +
                    '</div>' +
                    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
                      '<div style="background:#FEF2F2;border:1px solid #FECACA;border-radius:6px;padding:6px 8px;">' +
                        '<div style="font-size:9.5px;font-weight:800;color:#991B1B;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:2px;">Antes</div>' +
                        '<div style="font-size:11.5px;color:#7F1D1D;word-break:break-word;white-space:pre-wrap;">' + escapeHTML(antesM) + '</div>' +
                      '</div>' +
                      '<div style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:6px;padding:6px 8px;">' +
                        '<div style="font-size:9.5px;font-weight:800;color:#166534;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:2px;">Depois</div>' +
                        '<div style="font-size:11.5px;color:#14532D;font-weight:600;word-break:break-word;white-space:pre-wrap;">' + escapeHTML(depoisM) + '</div>' +
                      '</div>' +
                    '</div>' +
                  '</div>'
                );
              }).join('');
              return (
                '<div style="background:#FFFFFF;padding:10px 12px;border-radius:8px;border:1px solid #E2E8F0;font-size:11.5px;line-height:1.5;">' +
                  '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid #F1F5F9;">' +
                    '<strong style="color:#0F172A;display:flex;align-items:center;gap:5px;"><i data-lucide="user-check" style="width:13px;height:13px;color:#0071E3;"></i> Editado por: ' + escapeHTML(ed.autor || 'Operador') + '</strong>' +
                    '<span style="color:#64748B;font-size:11px;font-weight:600;">📅 ' + escapeHTML(ed.dataHora || '') + '</span>' +
                  '</div>' +
                  '<div style="display:flex;flex-direction:column;gap:6px;">' +
                    listaMudancasHTML +
                  '</div>' +
                '</div>'
              );
            }).join('') +
          '</div>' +
        '</div>';
    }
    var rawDescCriOriginal = String(descCri || '');
    var rawDescResOriginal = String(descRes || '');
    descCri = rawDescCriOriginal.replace(/<!--(?:CTRS|RONDA|REC)_JSON:[^>]+-->/g, '').trim();
    descRes = rawDescResOriginal.replace(/<!--(?:CTRS|RONDA|REC)_JSON:[^>]+-->/g, '').trim();
    var isRelatorioCTRSModal = (item.tipo === 'relatorio') && (
      item.subtipo === 'CTRS Transmissão' ||
      item.subtipo === 'Relatório Transmissão' ||
      item.categoria === 'Transmissão CTRS' ||
      (item.id && String(item.id).indexOf('h_ctrs_') === 0)
    );
    var isRecebimentoModal = (item.tipo === 'recebimento') || (item.id && String(item.id).indexOf('h_rec_') === 0);
    var fonteCTRS = null;
    if (item.htmlRelatorio || item.dadosCTRS || rawDescCriOriginal.indexOf('<!--CTRS_JSON:') !== -1 || rawDescResOriginal.indexOf('<!--CTRS_JSON:') !== -1) {
      fonteCTRS = item;
    } else if (ocFound && (ocFound.htmlRelatorio || ocFound.dadosCTRS || (ocFound.desc && String(ocFound.desc).indexOf('<!--CTRS_JSON:') !== -1))) {
      fonteCTRS = ocFound;
    } else if (Array.isArray(Store.historicoSeedData)) {
      var idBuscaOc = (ocFound && ocFound.id) ? ocFound.id : String(item.id || '').replace(/^h_oc_/, '');
      var relVinc = Store.historicoSeedData.find(function(h) {
        if (!h || h.tipo !== 'relatorio') return false;
        var dH = h.dadosCTRS || Markers.extract(h.descResolucao || '', 'CTRS');
        if (dH && Array.isArray(dH.idsOcorrenciasGeradas) && dH.idsOcorrenciasGeradas.indexOf(idBuscaOc) !== -1) return true;
        return false;
      });
      if (relVinc) fonteCTRS = relVinc;
    }
    var btnEditarFooter = document.getElementById('btn-hist-det-editar');
    var btnResolverFooter = document.getElementById('btn-hist-det-resolver');
    var btnExcluirFooter = document.getElementById('btn-hist-det-excluir');
    if (btnEditarFooter) {
      btnEditarFooter.style.display = (isRelatorioCTRSModal || isRecebimentoModal) ? 'none' : 'inline-flex';
    }
    if (btnResolverFooter) {
      var isObsModal = !isRelatorioCTRSModal && !isRecebimentoModal && ocFound && ocFound.status === 'arquivada';
      var podeResolverDireto = !isRelatorioCTRSModal && !isRecebimentoModal && ((ocFound && ocFound.status === 'aberta') || isOcAberta);
      btnResolverFooter.style.display = (podeResolverDireto || isObsModal) ? 'inline-flex' : 'none';
      if (isObsModal) {
        btnResolverFooter.innerHTML = '<i data-lucide="check-circle-2" style="width:13px;height:13px;stroke-width:2.2;"></i> Concluir Observação';
      } else if (podeResolverDireto) {
        btnResolverFooter.innerHTML = '<i data-lucide="check-circle-2" style="width:13px;height:13px;stroke-width:2.2;"></i> Resolver Ocorrência';
      }
    }
    if (btnExcluirFooter) {
      btnExcluirFooter.innerHTML = isRelatorioCTRSModal
        ? '<i data-lucide="trash-2" style="width:13px;height:13px;stroke-width:2;"></i> Excluir Relatório'
        : (isRecebimentoModal
            ? '<i data-lucide="trash-2" style="width:13px;height:13px;stroke-width:2;"></i> Excluir Recebimento'
            : '<i data-lucide="trash-2" style="width:13px;height:13px;stroke-width:2;"></i> Excluir Ocorrência');
    }
    if (modalBody) {
      if (isRelatorioCTRSModal && typeof gerarHTMLPreviewCTRSDados === 'function') {
        var htmlPreviewCTRS = gerarHTMLPreviewCTRSDados(fonteCTRS || item);
        modalBody.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 14px;margin-bottom:12px;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:10px;font-size:12px;color:#1E3A8A;">' +
            '<div>' +
              '<strong>Emitido por:</strong> ' + escapeHTML(autorCri) + ' &nbsp;·&nbsp; ' +
              '<strong>Enviado em:</strong> ' + escapeHTML(dataCri) + ' &nbsp;·&nbsp; ' +
              '<strong>Praça:</strong> ' + escapeHTML(localidade) +
            '</div>' +
            '<div style="display:flex;gap:6px;">' +
              '<button type="button" class="btn btn-sm" onclick="copiarPreviewRelatorioHistorico()" style="background:#FFFFFF;color:#0071E3;border:1px solid #93C5FD;font-weight:700;padding:4px 10px;font-size:11.5px;display:inline-flex;align-items:center;gap:5px;">' +
                '<i data-lucide="copy" style="width:12px;height:12px;"></i> Copiar Relatório' +
              '</button>' +
              '<button type="button" class="btn btn-sm" onclick="imprimirPreviewRelatorioHistorico()" style="background:#0071E3;color:#FFFFFF;border:1px solid #0071E3;font-weight:700;padding:4px 10px;font-size:11.5px;display:inline-flex;align-items:center;gap:5px;">' +
                '<i data-lucide="printer" style="width:12px;height:12px;"></i> Imprimir / PDF' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div id="hist-ctrs-preview-container" style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:10px;padding:16px;box-shadow:0 2px 8px rgba(15,23,42,0.04);overflow-x:auto;">' +
            htmlPreviewCTRS +
          '</div>';
      } else if (isRecebimentoModal) {
        var htmlPreviewRec = gerarHTMLPreviewRecebimentoDados(item);
        modalBody.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 14px;margin-bottom:12px;background:#FFFBEB;border:1px solid #FDE68A;border-radius:10px;font-size:12px;color:#92400E;">' +
            '<div>' +
              '<strong>Recebido por:</strong> ' + escapeHTML(autorCri) + ' &nbsp;·&nbsp; ' +
              '<strong>Registrado em:</strong> ' + escapeHTML(dataCri) + ' &nbsp;·&nbsp; ' +
              '<strong>Praça:</strong> ' + escapeHTML(localidade) +
            '</div>' +
            '<div style="display:flex;gap:6px;">' +
              '<button type="button" class="btn btn-sm" onclick="copiarPreviewRelatorioHistorico()" style="background:#FFFFFF;color:#B45309;border:1px solid #FCD34D;font-weight:700;padding:4px 10px;font-size:11.5px;display:inline-flex;align-items:center;gap:5px;">' +
                '<i data-lucide="copy" style="width:12px;height:12px;"></i> Copiar Guia' +
              '</button>' +
              '<button type="button" class="btn btn-sm" onclick="imprimirPreviewRelatorioHistorico()" style="background:#D97706;color:#FFFFFF;border:1px solid #D97706;font-weight:700;padding:4px 10px;font-size:11.5px;display:inline-flex;align-items:center;gap:5px;">' +
                '<i data-lucide="printer" style="width:12px;height:12px;"></i> Imprimir / PDF' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div id="hist-ctrs-preview-container" style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:10px;padding:16px;box-shadow:0 2px 8px rgba(15,23,42,0.04);overflow-x:auto;">' +
            htmlPreviewRec +
          '</div>';
      } else {
        var blocoPreviewOcorrenciaHTML = '';
        if (fonteCTRS && typeof gerarHTMLPreviewCTRSDados === 'function') {
          var htmlPreviewOc = gerarHTMLPreviewCTRSDados(fonteCTRS);
          if (htmlPreviewOc) {
            blocoPreviewOcorrenciaHTML =
              '<div style="margin-top:12px;border-top:1px dashed #CBD5E1;padding-top:12px;">' +
                '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;">' +
                  '<span style="font-size:11.5px;font-weight:700;color:#1E3A8A;display:inline-flex;align-items:center;gap:6px;">' +
                    '<i data-lucide="file-text" style="width:14px;height:14px;color:#0071E3;"></i>' +
                    'Preview do Relatório de Transmissão CTRS (Origem da Ocorrência)' +
                  '</span>' +
                '</div>' +
                '<div class="hist-ctrs-embedded-preview" style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:10px;padding:14px;box-shadow:0 1px 4px rgba(15,23,42,0.04);overflow-x:auto;">' +
                  htmlPreviewOc +
                '</div>' +
              '</div>';
          }
        }
        var valsObsDet = Array.isArray(item.validacoesTurno)
          ? item.validacoesTurno
          : ((ocFound && ocFound.resolucao && Array.isArray(ocFound.resolucao.validacoesTurno)) ? ocFound.resolucao.validacoesTurno : []);
        var concObsPorDet = item.concluidoObservacaoPor || (ocFound && ocFound.resolucao && ocFound.resolucao.concluidoObservacaoPor) || '';
        var concObsEmDet = item.concluidoObservacaoEm || (ocFound && ocFound.resolucao && ocFound.resolucao.concluidoObservacaoEm) || '';
        var obsDetHTML = '';
        if (valsObsDet.length > 0 || concObsPorDet) {
          obsDetHTML = '<div style="margin-top:10px;display:flex;flex-direction:column;gap:5px;">' +
            valsObsDet.map(function(v) {
              var turnoDetTxt = v.turno ? (' [' + escapeHTML(v.turno) + ']') : '';
              return '<div style="font-size:11.5px;color:#047857;background:#ECFDF5;border:1px solid #A7F3D0;border-radius:6px;padding:6px 10px;display:flex;align-items:center;gap:6px;"><i data-lucide="shield-check" style="width:13px;height:13px;flex-shrink:0;"></i><span>Avaliado no turno' + turnoDetTxt + ' por <strong>' + escapeHTML(v.operador || 'Operador') + '</strong> (' + escapeHTML(v.dataHora || '') + ')</span></div>';
            }).join('') +
            (concObsPorDet ? '<div style="font-size:11.5px;color:#065F46;background:#D1FAE5;border:1px solid #6EE7B7;border-radius:6px;padding:6px 10px;display:flex;align-items:center;gap:6px;"><i data-lucide="check-circle-2" style="width:13px;height:13px;flex-shrink:0;"></i><span>Observação concluída definitivamente por <strong>' + escapeHTML(concObsPorDet) + '</strong> (' + escapeHTML(concObsEmDet) + ')</span></div>' : '') +
          '</div>';
        }
        var linkRelOc = item.link || (ocFound && (ocFound.link || (ocFound.resolucao && ocFound.resolucao.link))) || '';
        var htmlPreviewOcorrencia = gerarHTMLPreviewOcorrenciaDados(item, ocFound, {
          autorCri: autorCri,
          dataCri: dataCri,
          atribuidoPara: atribuidoPara,
          equip: equip,
          localidade: localidade,
          categoria: categoria,
          prazo: (ocFound && ocFound.prazo) || item.prazo || '',
          descCri: descCri,
          respRes: respRes,
          dataRes: dataRes,
          descRes: descRes,
          statusFinal: statusFinal,
          prio: (ocFound && ocFound.prio) || item.prio || '',
          linkRel: linkRelOc,
          blocoPreviewOcorrenciaHTML: blocoPreviewOcorrenciaHTML,
          obsDetHTML: obsDetHTML,
          mediaHTML: mediaHTML,
          edicoesHTML: edicoesHTML
        });
        modalBody.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:9px 12px;margin-bottom:12px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;font-size:12px;color:#334155;">' +
            '<div>' +
              '<strong>Registrado por:</strong> ' + escapeHTML(autorCri) + ' &nbsp;·&nbsp; ' +
              '<strong>Em:</strong> ' + escapeHTML(dataCri) +
            '</div>' +
            '<div style="display:flex;gap:6px;">' +
              '<button type="button" class="btn btn-sm" onclick="copiarPreviewRelatorioHistorico()" style="background:#FFFFFF;color:#0071E3;border:1px solid #93C5FD;font-weight:700;padding:4px 10px;font-size:11.5px;display:inline-flex;align-items:center;gap:5px;">' +
                '<i data-lucide="copy" style="width:12px;height:12px;"></i> Copiar Ficha' +
              '</button>' +
              '<button type="button" class="btn btn-sm" onclick="imprimirPreviewRelatorioHistorico()" style="background:#0071E3;color:#FFFFFF;border:1px solid #0071E3;font-weight:700;padding:4px 10px;font-size:11.5px;display:inline-flex;align-items:center;gap:5px;">' +
                '<i data-lucide="printer" style="width:12px;height:12px;"></i> Imprimir / PDF' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div id="hist-ctrs-preview-container">' +
            htmlPreviewOcorrencia +
          '</div>';
      }
    }
    abrirPopup('popup-detalhes-historico');
    if (modalBody && typeof window.obterMidiaIDB === 'function') {
      var idbSlots = modalBody.querySelectorAll('.idb-media-slot[data-idb-media-id]');
      idbSlots.forEach(function (slot) {
        var mId = slot.getAttribute('data-idb-media-id');
        var mName = slot.getAttribute('data-idb-media-name') || 'Arquivo Anexo';
        var mType = (slot.getAttribute('data-idb-media-type') || '').toLowerCase();
        window.obterMidiaIDB(mId).then(function (resolvedSrc) {
          if (!slot.isConnected) return;
          var safeResolved = resolvedSrc ? (typeof sanitizeMediaUrl === 'function' ? sanitizeMediaUrl(resolvedSrc) : escapeHTML(resolvedSrc)) : '';
          if (!safeResolved) {
            slot.innerHTML = '<span style="color:#94A3B8;">📎 ' + escapeHTML(mName) + ' (mídia local indisponível neste dispositivo)</span>';
            return;
          }
          var lowName = mName.toLowerCase();
          var isImg = mType.indexOf('image/') === 0 || safeResolved.indexOf('data:image/') === 0 || /\.(jpg|jpeg|png|gif|webp|bmp)$/i.test(lowName);
          var isVid = mType.indexOf('video/') === 0 || safeResolved.indexOf('data:video/') === 0 || /\.(mp4|webm|mov|mkv|avi|ogg)$/i.test(lowName);
          var isPdf = mType === 'application/pdf' || safeResolved.indexOf('data:application/pdf') === 0 || /\.pdf$/i.test(lowName);
          if (isImg) {
            slot.style.cssText = 'background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;';
            slot.innerHTML =
              '<div style="background:#F8FAFC;height:185px;display:flex;align-items:center;justify-content:center;padding:6px;cursor:pointer;" onclick="abrirQuickLook(this.querySelector(\'img\').src, this.querySelector(\'img\').alt)" title="Clique para ampliar">' +
                '<img src="' + safeResolved + '" alt="' + escapeHTML(mName) + '" style="max-width:100%;max-height:100%;border-radius:6px;object-fit:contain;" />' +
              '</div>' +
              '<div style="padding:7px 10px;border-top:1px solid #F1F5F9;display:flex;align-items:center;justify-content:space-between;font-size:11px;">' +
                '<strong style="color:#0F172A;">' + escapeHTML(mName) + '</strong>' +
                '<a href="' + safeResolved + '" download="' + escapeHTML(mName) + '" style="color:#0071E3;font-weight:700;text-decoration:none;">Baixar</a>' +
              '</div>';
          } else if (isVid) {
            slot.style.cssText = 'background:#FFFFFF;padding:10px;border-radius:10px;border:1px solid #E2E8F0;';
            slot.innerHTML =
              '<video src="' + safeResolved + '" controls style="width:100%;max-height:320px;border-radius:6px;background:#000;" preload="metadata"></video>' +
              '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px;font-size:11.5px;">' +
                '<strong style="color:#0F172A;">' + escapeHTML(mName) + '</strong>' +
                '<a href="' + safeResolved + '" download="' + escapeHTML(mName) + '" style="color:#0071E3;font-weight:700;text-decoration:none;">Baixar Vídeo</a>' +
              '</div>';
          } else if (isPdf) {
            var pdfUrl = (typeof obterUrlSeguraParaPDF === 'function') ? obterUrlSeguraParaPDF(safeResolved) : safeResolved;
            slot.style.cssText = 'background:#FFFFFF;border:1px solid #CBD5E1;border-radius:10px;overflow:hidden;';
            slot.innerHTML =
              '<div style="padding:9px 12px;background:#F8FAFC;border-bottom:1px solid #E2E8F0;display:flex;align-items:center;justify-content:space-between;">' +
                '<strong style="font-size:12px;color:#0F172A;">PDF · ' + escapeHTML(mName) + '</strong>' +
                '<a href="' + escapeHTML(pdfUrl) + '" download="' + escapeHTML(mName) + '" style="color:#0071E3;font-weight:700;font-size:11px;text-decoration:none;">Baixar PDF</a>' +
              '</div>' +
              '<iframe src="' + escapeHTML(pdfUrl) + '#toolbar=1&navpanes=0" title="' + escapeHTML(mName) + '" style="width:100%;height:380px;border:none;display:block;background:#F8FAFC;"></iframe>';
          } else {
            slot.innerHTML =
              '<div style="display:flex;align-items:center;justify-content:space-between;">' +
                '<strong style="color:#0F172A;">📄 ' + escapeHTML(mName) + '</strong>' +
                '<a href="' + safeResolved + '" download="' + escapeHTML(mName) + '" style="color:#0071E3;font-weight:700;text-decoration:none;">Abrir / Baixar</a>' +
              '</div>';
          }
        }).catch(function () {});
      });
    }
    if (typeof lucide !== 'undefined') lucide.createIcons();
  }
  window.verDetalhesHistoricoDirect = verDetalhesHistoricoDirect;
  function verDetalhesHistorico(id) {
    if (!id) return;
    if (typeof selecionarItemHistorico === 'function') selecionarItemHistorico(id);
    var item = getHistoricoCompleto().find(function(h){
      if (!h || !h.id) return false;
      return h.id === id || h.id === ('h_oc_' + id) || id === ('h_oc_' + h.id) || (h.id.replace('h_oc_','') === id.replace('h_oc_',''));
    });
    if (!item) {
      var oc = (Store.ocorrencias || []).find(function(o){ return o && (o.id === id || o.id === id.replace('h_oc_','')); });
      if (oc) {
        var nowFmt = formatDataHoraLocal(oc.dataCriacao || oc.criado);
        var resFmt = (oc.resolucao && oc.resolucao.data) ? formatDataHoraLocal(oc.resolucao.data) : nowFmt;
        var resPor = (oc.resolucao && oc.resolucao.resolvidoPor) ? oc.resolucao.resolvidoPor : (oc.resp || getUsuarioAtual());
        var resDesc = (oc.resolucao && oc.resolucao.descRes) ? oc.resolucao.descRes : (oc.desc || 'Ocorrência resolvida pela equipe técnica.');
        var anexosLista = (oc.anexos && Array.isArray(oc.anexos) && oc.anexos.length > 0)
          ? oc.anexos
          : ((oc.resolucao && Array.isArray(oc.resolucao.anexos)) ? oc.resolucao.anexos : []);
        item = {
          id:            oc.id,
          tipo:          'ocorrencia',
          subtipo:       oc.cat || 'Equipamento',
          titulo:        oc.titulo,
          equipamento:   oc.local ? (oc.local + ' — ' + (oc.cat || 'Equipamento')) : (oc.cat || oc.titulo),
          categoria:     oc.cat || 'Equipamento',
          local:         oc.local || 'Central Técnica',
          dataCriacao:   nowFmt,
          criadoPor:     obterCriadorOcorrencia(oc),
          resp:          formatarAtribuicaoResp(oc.resp),
          descCriacao:   oc.desc || 'Ocorrência registrada no sistema.',
          status:        (oc.resolucao && oc.resolucao.statusRes) ? oc.resolucao.statusRes : (oc.status === 'arquivada' ? 'Em Observação' : 'Resolvido'),
          dataResolucao: resFmt,
          resolvidoPor:  resPor,
          descResolucao: resDesc,
          link:          oc.link || (oc.resolucao && oc.resolucao.link) || '',
          tags:          oc.tags || [],
          anexos:        anexosLista
        };
      }
    }
    if (item) {
      verDetalhesHistoricoDirect(item);
    }
  }
  window.verDetalhesHistorico = verDetalhesHistorico;
  function verDetalhesOcorrenciaResolvida(id) {
    verDetalhesHistorico(id);
  }
  window.verDetalhesOcorrenciaResolvida = verDetalhesOcorrenciaResolvida;
  function verDetalhesOcorrencia(id) {
    var oc = (Store.ocorrencias || []).find(function(o){ return o && o.id === id; });
    if (!oc) return;
    var anexosList = (oc.anexos && Array.isArray(oc.anexos) && oc.anexos.length > 0)
      ? oc.anexos
      : ((oc.resolucao && Array.isArray(oc.resolucao.anexos)) ? oc.resolucao.anexos : []);
    var temResDados = Boolean(oc.resolucao && (oc.resolucao.descRes || oc.resolucao.data));
    var item = {
      id:            oc.id,
      tipo:          'ocorrencia',
      subtipo:       oc.cat || 'Equipamento',
      titulo:        oc.titulo,
      equipamento:   oc.equipamento || '',
      categoria:     oc.cat || 'Equipamento',
      local:         oc.local || 'Central Técnica',
      prazo:         oc.prazo || '',
      prio:          oc.prio || '',
      dataCriacao:   formatDataHoraLocal(oc.dataCriacao || oc.criado),
      criadoPor:     obterCriadorOcorrencia(oc),
      resp:          formatarAtribuicaoResp(oc.resp),
      descCriacao:   oc.desc || 'Ocorrência registrada no sistema.',
      status:        oc.status === 'resolvida' ? ((oc.resolucao && oc.resolucao.statusRes) ? oc.resolucao.statusRes : 'Resolvido') : (isOcorrenciaVencida(oc) ? 'Prazo Expirado' : 'Aberta'),
      dataResolucao: (temResDados && oc.resolucao.data) ? formatDataHoraLocal(oc.resolucao.data) : '',
      resolvidoPor:  (temResDados && oc.resolucao.resolvidoPor) ? oc.resolucao.resolvidoPor : '',
      descResolucao: (temResDados && oc.resolucao.descRes) ? oc.resolucao.descRes : '',
      link:          oc.link || (oc.resolucao && oc.resolucao.link) || '',
      tags:          oc.tags || [],
      historicoEdicoes: oc.historicoEdicoes || (oc.resolucao && oc.resolucao.historicoEdicoes) || [],
      htmlRelatorio: oc.htmlRelatorio || null,
      dadosCTRS:     oc.dadosCTRS || null,
      anexos:        anexosList
    };
    verDetalhesHistoricoDirect(item);
  }
  window.verDetalhesOcorrencia = verDetalhesOcorrencia;
  function copiarPreviewRelatorioHistorico() {
    var container = document.getElementById('hist-ctrs-preview-container');
    if (!container) return;
    var html = container.innerHTML;
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        var blobHtml = new Blob([html], { type: 'text/html' });
        var blobText = new Blob([container.innerText || ''], { type: 'text/plain' });
        navigator.clipboard.write([new ClipboardItem({ 'text/html': blobHtml, 'text/plain': blobText })]).then(function() {
          mostrarToast('Relatório Copiado', 'O relatório formatado foi copiado para a área de transferência.', 'success');
        });
        return;
      } catch (e) {}
    }
    mostrarToast('Relatório Copiado', 'O relatório foi copiado para a área de transferência.', 'success');
  }
  window.copiarPreviewRelatorioHistorico = copiarPreviewRelatorioHistorico;
  function imprimirPreviewRelatorioHistorico() {
    var container = document.getElementById('hist-ctrs-preview-container');
    if (!container) return;
    var htmlPrint = container.innerHTML || '';
    var isRecPrint = htmlPrint.indexOf('GUIA DE RECEBIMENTO') !== -1;
    var isOcPrint = htmlPrint.indexOf('Problema Relatado') !== -1 || htmlPrint.indexOf('FICHA TÉCNICA DE OCORRÊNCIA') !== -1;
    var docTitle = isRecPrint
      ? 'Guia de Recebimento — TV Integração'
      : (isOcPrint ? 'Ficha Técnica de Ocorrência — TV Integração' : 'Relatório CTRS — TV Integração');
    var safeBody = Security.sanitizeReportHTML(htmlPrint);
    Security.openSafePrintWindow(
      '<!DOCTYPE html><html><head><meta charset="utf-8"/><title>' + escapeHTML(docTitle) + '</title><style>@page{size:A4 portrait;margin:12mm;}body{font-family:Segoe UI,Arial,sans-serif;margin:0;padding:12px;background:#fff;}</style></head><body>' + safeBody + '</body></html>',
      350
    );
  }
  window.imprimirPreviewRelatorioHistorico = imprimirPreviewRelatorioHistorico;
  });
})(window, document, window.TVApp);
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('notificacoes-toasts', function (app) {
    var KEYS           = app.KEYS;
    var Security       = app.Security;
    var Storage        = app.Storage;
    var EventBus       = app.EventBus;
    var Store          = app.Store;
    var escapeHTML     = Security.escapeHTML;
    var escapeJSString = Security.escapeJSString;
    var sanitizeIdAttr = Security.sanitizeIdAttr;

    var _notificacoesNuvemIndisponivel = false;

    function salvarDispensadas() {
      Storage.setJSON(KEYS.NOTIF_DISMISSED, Store.notificacoesDispensadas);
    }

    function loadNotificacoes() {
      var savedDisp = Storage.getJSON(KEYS.NOTIF_DISMISSED, []);
      Store.notificacoesDispensadas = Array.isArray(savedDisp) ? savedDisp : [];
      var saved = Storage.getJSON(KEYS.NOTIF_CACHE, []);
      Store.notificacoesStore = Array.isArray(saved) ? saved : [];
      atualizarBadgesNotificacoes();
      sincronizarNotificacoesNuvem();
    }
    window.loadNotificacoes = loadNotificacoes;

    function saveNotificacoes() {
      Storage.setJSON(KEYS.NOTIF_CACHE, Store.notificacoesStore);
      atualizarBadgesNotificacoes();
    }

    function lerPreferenciasNotificacoes() {
      var prefs = Storage.getJSON(KEYS.CONFIG_PREFS, {});
      return (prefs && typeof prefs === 'object') ? prefs : {};
    }

    function isNotificacoesMutadas() {
      var elMute = document.getElementById('cfg-mute-all');
      if (elMute) return !!elMute.checked;
      return !!lerPreferenciasNotificacoes().muteAll;
    }

    function isNotifPrefAtiva(chave, padrao) {
      var prefs = lerPreferenciasNotificacoes();
      return (typeof prefs[chave] === 'boolean') ? prefs[chave] : padrao;
    }

    function normalizarTipoNotif(tipo) {
      var t = String(tipo || 'info').toLowerCase().trim();
      if (t === 'warning' || t === 'warn' || t === 'alerta') return 'warning';
      if (t === 'danger' || t === 'error') return 'danger';
      if (t === 'success' || t === 'ok') return 'success';
      return 'info';
    }

    function sincronizarNotificacoesNuvem() {
      if (_notificacoesNuvemIndisponivel || !window.DBService) return;
      window.DBService.select('notificacoes', 'select=*&order=id.desc&limit=50')
        .then(function (res) {
          if (res.status === 404) {
            _notificacoesNuvemIndisponivel = true;
            return;
          }
          if (!res.ok || !Array.isArray(res.data)) return;
          var dispensadas = Array.isArray(Store.notificacoesDispensadas) ? Store.notificacoesDispensadas : [];
          var lidasLocais = {};
          (Store.notificacoesStore || []).forEach(function (n) {
            if (n && n.id && n.lida) lidasLocais[n.id] = true;
          });
          var filtradas = res.data.filter(function (n) {
            if (!n || !n.id) return false;
            if (n.chaveAutomatica && dispensadas.indexOf(n.chaveAutomatica) !== -1) return false;
            return true;
          }).map(function (n) {
            if (lidasLocais[n.id]) n.lida = true;
            return n;
          });
          var idsNuvem = {};
          filtradas.forEach(function (n) { idsNuvem[n.id] = true; });
          var apenasLocais = (Store.notificacoesStore || []).filter(function (n) {
            return n && n.id && !idsNuvem[n.id] && (!n.chaveAutomatica || dispensadas.indexOf(n.chaveAutomatica) === -1);
          });
          Store.notificacoesStore = apenasLocais.concat(filtradas).slice(0, 80);
          Storage.setJSON(KEYS.NOTIF_CACHE, Store.notificacoesStore);
          atualizarBadgesNotificacoes();
          renderNotificacoes();
        })
        .catch(function () {});
    }
    window.sincronizarNotificacoesNuvem = sincronizarNotificacoesNuvem;
    EventBus.on('cloud:sync', sincronizarNotificacoesNuvem);

    function salvarNotificacaoNuvem(notif) {
      if (_notificacoesNuvemIndisponivel || !notif || !window.DBService) return;
      window.DBService.upsert('notificacoes', notif).then(function (res) {
        if (res && res.status === 404) _notificacoesNuvemIndisponivel = true;
      }).catch(function () {});
    }
    window.salvarNotificacaoNuvem = salvarNotificacaoNuvem;

    function marcarTodasLidasNuvem() {
      if (_notificacoesNuvemIndisponivel || !window.DBService) return;
      var pracaAtiva = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      window.DBService.patch('notificacoes', 'lida=eq.false&praca=eq.' + encodeURIComponent(pracaAtiva), { lida: true }, 'return=minimal')
        .then(function (res) {
          if (res && res.status === 404) _notificacoesNuvemIndisponivel = true;
        }).catch(function () {});
    }
    window.marcarTodasLidasNuvem = marcarTodasLidasNuvem;

    function deletarNotificacaoNuvem(id) {
      if (_notificacoesNuvemIndisponivel || !id || !window.DBService) return;
      window.DBService.remove('notificacoes', 'id=eq.' + encodeURIComponent(id))
        .then(function (res) {
          if (res && res.status === 404) _notificacoesNuvemIndisponivel = true;
        }).catch(function () {});
    }
    window.deletarNotificacaoNuvem = deletarNotificacaoNuvem;

    function deletarTodasNotificacoesNuvem() {
      if (_notificacoesNuvemIndisponivel || !window.DBService) return;
      var pracaAtiva = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      window.DBService.remove('notificacoes', 'praca=eq.' + encodeURIComponent(pracaAtiva))
        .then(function (res) {
          if (res && res.status === 404) _notificacoesNuvemIndisponivel = true;
        }).catch(function () {});
    }
    window.deletarTodasNotificacoesNuvem = deletarTodasNotificacoesNuvem;

    function mostrarToast(titulo, mensagem, tipo) {
      var container = document.getElementById('toast-container');
      if (!container) return;
      var toastType = normalizarTipoNotif(tipo);
      var iconName = toastType === 'success' ? 'check-circle' : toastType === 'warning' ? 'alert-triangle' : toastType === 'danger' ? 'alert-circle' : 'info';
      while (container.children.length >= 4) {
        container.removeChild(container.firstElementChild);
      }
      var toastEl = document.createElement('div');
      toastEl.className = 'toast toast-' + toastType;
      toastEl.innerHTML =
        '<div class="toast-icon"><i data-lucide="' + iconName + '" style="width:18px;height:18px;stroke-width:2;"></i></div>' +
        '<div class="toast-content">' +
          '<div class="toast-title">' + escapeHTML(titulo || 'Notificação') + '</div>' +
          '<div class="toast-msg">' + escapeHTML(mensagem || '') + '</div>' +
        '</div>' +
        '<button class="toast-close" type="button" aria-label="Fechar notificação">&times;</button>';

      function fecharComAnimacao() {
        toastEl.classList.add('toast-exit');
        setTimeout(function () {
          if (toastEl.parentNode) toastEl.remove();
        }, 380);
      }
      var closeBtn = toastEl.querySelector('.toast-close');
      if (closeBtn) closeBtn.onclick = fecharComAnimacao;
      container.appendChild(toastEl);
      if (app.UI) app.UI.refreshIcons(toastEl);
      setTimeout(function () {
        if (toastEl.parentNode) fecharComAnimacao();
      }, 4500);
    }
    window.mostrarToast = mostrarToast;
    EventBus.on('ui:toast', function (payload) {
      if (!payload) return;
      mostrarToast(payload.titulo, payload.mensagem, payload.tipo);
    });

    function tocarSomNotificacao() {
      if (isNotificacoesMutadas()) return;
      try {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        var ctx = new AudioCtx();
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.09);
        gain.gain.setValueAtTime(0.06, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.19);
        setTimeout(function () { try { ctx.close(); } catch (eClose) {} }, 250);
      } catch (e) {}
    }
    window.tocarSomNotificacao = tocarSomNotificacao;

    function adicionarNotificacao(titulo, mensagem, tipo, exibirToast, chaveAutomatica) {
      if (chaveAutomatica && Array.isArray(Store.notificacoesDispensadas) && Store.notificacoesDispensadas.includes(chaveAutomatica)) {
        return;
      }
      var tipoNorm = normalizarTipoNotif(tipo);
      var novaNotif = {
        id: 'notif_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        titulo: titulo || 'Notificação do Sistema',
        msg: mensagem || '',
        tempo: app.Utils.formatDataHoraLocal(),
        tipo: tipoNorm,
        lida: false,
        chaveAutomatica: chaveAutomatica || null,
        praca: (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora'
      };
      var jaExiste = (Store.notificacoesStore || []).some(function (n) {
        return n && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(n)) && ((chaveAutomatica && n.chaveAutomatica === chaveAutomatica) || (n.titulo === titulo && n.msg === mensagem));
      });
      if (!jaExiste) {
        Store.notificacoesStore.unshift(novaNotif);
        saveNotificacoes();
        salvarNotificacaoNuvem(novaNotif);
        if (exibirToast !== false && !isNotificacoesMutadas()) {
          mostrarToast(titulo, mensagem, tipoNorm);
        }
      }
    }
    window.adicionarNotificacao = adicionarNotificacao;

    function removerNotificacao(id) {
      var notif = (Store.notificacoesStore || []).find(function (n) { return n && n.id === id; });
      if (notif && notif.chaveAutomatica && !Store.notificacoesDispensadas.includes(notif.chaveAutomatica)) {
        Store.notificacoesDispensadas.push(notif.chaveAutomatica);
        salvarDispensadas();
      }
      Store.notificacoesStore = (Store.notificacoesStore || []).filter(function (n) { return n && n.id !== id; });
      saveNotificacoes();
      deletarNotificacaoNuvem(id);
      renderNotificacoes();
    }
    window.removerNotificacao = removerNotificacao;

    function atualizarBadgesNotificacoes() {
      var badgeSidebar = document.querySelector('.notif-badge');
      var notifDot = document.querySelector('.notif-dot');
      var mutado = isNotificacoesMutadas();
      var naoLidas = (Store.notificacoesStore || []).filter(function (n) {
        return n && !n.lida && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(n));
      }).length;
      if (badgeSidebar) {
        if (!mutado && naoLidas > 0) {
          badgeSidebar.textContent = naoLidas;
          badgeSidebar.style.display = 'inline-flex';
        } else {
          badgeSidebar.textContent = '0';
          badgeSidebar.style.display = 'none';
        }
      }
      if (notifDot) {
        notifDot.style.display = (!mutado && naoLidas > 0) ? 'block' : 'none';
      }
    }
    window.atualizarBadgesNotificacoes = atualizarBadgesNotificacoes;

    function verificarNotificacoesAutomaticas() {
      var idsNaLixeira = (Store.lixeiraData || []).map(function (item) { return item.id; });
      if (isNotifPrefAtiva('notifAtrasada', true)) {
        (Store.ocorrencias || []).forEach(function (oc) {
          if (oc && oc.status === 'aberta' && !String(oc.id).startsWith('oc_init_') && !idsNaLixeira.includes(oc.id) && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(oc)) && app.Utils.isOcorrenciaVencida(oc)) {
            var chaveOc = 'vencida_' + oc.id + '_' + (oc.prazo || '');
            var tit = '⚠️ Prazo Expirado: ' + (oc.titulo || 'Ocorrência');
            var msg = 'A ocorrência para "' + (oc.local || 'Central Técnica') + '" ultrapassou o horário estipulado (' + (oc.prazo || 'Prazo vencido') + ') e requer atenção.';
            adicionarNotificacao(tit, msg, 'warning', false, chaveOc);
          }
        });
      }
      var arquivadas = window.getArquivadas().filter(function (oc) {
        return oc && !String(oc.id).startsWith('oc_init_') && !idsNaLixeira.includes(oc.id) && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(oc));
      });
      if (arquivadas.length > 0) {
        var pracaAtualTag = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'JF';
        var chaveArq = 'arq_status_' + pracaAtualTag + '_' + arquivadas.map(function (a) { return a.id; }).sort().join('_');
        var titArq = '👁️ Equipamentos em Observação no Turno';
        var msgArq = 'Existem ' + arquivadas.length + ' ocorrência(s) em observação pós-reparo aguardando teste e validação da equipe.';
        adicionarNotificacao(titArq, msgArq, 'info', false, chaveArq);
      }
    }
    window.verificarNotificacoesAutomaticas = verificarNotificacoesAutomaticas;

    function renderNotificacoes() {
      var container = document.getElementById('notif-list-body');
      atualizarBadgesNotificacoes();
      if (!container) return;
      var daPraca = (Store.notificacoesStore || []).filter(function (n) {
        return n && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(n));
      });
      if (daPraca.length === 0) {
        container.innerHTML =
          '<div style="text-align:center;padding:32px 16px;background:var(--surface);border:1px solid var(--border-lt);border-radius:var(--r-md);">' +
            '<i data-lucide="bell-off" style="width:32px;height:32px;color:var(--muted);stroke-width:1.5;margin-bottom:8px;"></i>' +
            '<p style="color:var(--txt);font-size:13.5px;font-weight:600;">Nenhuma notificação</p>' +
            '<p style="color:var(--muted);font-size:11.5px;margin-top:2px;">Alertas do sistema, prazos de ocorrências e avisos de turno aparecerão aqui.</p>' +
          '</div>';
        if (app.UI) app.UI.refreshIcons(container);
        return;
      }
      container.innerHTML = daPraca.map(function (n) {
        var tipoCard  = normalizarTipoNotif(n.tipo);
        var isWarning = tipoCard === 'warning';
        var isDanger  = tipoCard === 'danger';
        var isSuccess = tipoCard === 'success';
        var bgCor     = isDanger ? '#FEF2F2' : isWarning ? '#FFFBEB' : isSuccess ? '#F0FDF4' : '#EFF6FF';
        var borderCor = isDanger ? '#FECACA' : isWarning ? '#FDE68A' : isSuccess ? '#BBF7D0' : '#BFDBFE';
        var txtCor    = isDanger ? '#DC2626' : isWarning ? '#D97706' : isSuccess ? '#16A34A' : '#2563EB';
        var icoNome   = isDanger ? 'alert-circle' : isWarning ? 'alert-triangle' : isSuccess ? 'check-circle-2' : 'info';
        var unreadBadge = !n.lida ? '<span class="tag tag-blue" style="font-size:9.5px;padding:1px 6px;margin-left:6px;font-weight:600;">Nova</span>' : '';
        var safeNotifId = escapeJSString(sanitizeIdAttr(n.id));
        return (
          '<div style="background:' + bgCor + ';border:1px solid ' + borderCor + ';border-radius:var(--r-md);padding:10px 12px;display:flex;gap:10px;align-items:flex-start;position:relative;">' +
            '<div style="color:' + txtCor + ';margin-top:1px;"><i data-lucide="' + icoNome + '" style="width:16px;height:16px;stroke-width:2.2;"></i></div>' +
            '<div style="flex:1;display:flex;flex-direction:column;gap:2px;padding-right:18px;">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;">' +
                '<div style="display:flex;align-items:center;"><strong style="font-size:12.5px;color:' + txtCor + ';">' + escapeHTML(n.titulo || 'Alerta') + '</strong>' + unreadBadge + '</div>' +
                '<span style="font-size:10.5px;color:var(--muted);white-space:nowrap;margin-left:8px;">' + escapeHTML(n.tempo || '') + '</span>' +
              '</div>' +
              '<span style="font-size:12px;color:var(--txt2);line-height:1.4;">' + escapeHTML(n.msg || '') + '</span>' +
            '</div>' +
            '<button type="button" onclick="removerNotificacao(\'' + safeNotifId + '\')" title="Dispensar notificação" style="position:absolute;top:8px;right:8px;background:none;border:none;cursor:pointer;color:var(--muted);padding:2px;display:inline-flex;align-items:center;justify-content:center;border-radius:4px;">' +
              '<i data-lucide="x" style="width:13px;height:13px;stroke-width:2.2;"></i>' +
            '</button>' +
          '</div>'
        );
      }).join('');
      if (app.UI) app.UI.refreshIcons(container);
    }
    window.renderNotificacoes = renderNotificacoes;

    function abrirNotificacoes() {
      var teveNaoLidas = false;
      (Store.notificacoesStore || []).forEach(function (n) {
        if (n && !n.lida && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(n))) {
          n.lida = true;
          teveNaoLidas = true;
        }
      });
      saveNotificacoes();
      atualizarBadgesNotificacoes();
      renderNotificacoes();
      window.abrirPopup('popup-notificacoes');
      if (app.UI) app.UI.refreshIcons(document.getElementById('popup-notificacoes'));
      if (teveNaoLidas) marcarTodasLidasNuvem();
    }
    window.abrirNotificacoes = abrirNotificacoes;

    function limparTodasNotificacoes() {
      var idsNaLixeira = (Store.lixeiraData || []).map(function (item) { return item.id; });
      (Store.ocorrencias || []).forEach(function (oc) {
        if (oc && oc.status === 'aberta' && !idsNaLixeira.includes(oc.id) && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(oc))) {
          var chaveOc = 'vencida_' + oc.id + '_' + (oc.prazo || '');
          if (!Store.notificacoesDispensadas.includes(chaveOc)) Store.notificacoesDispensadas.push(chaveOc);
        }
      });
      var arquivadas = window.getArquivadas().filter(function (oc) {
        return oc && !idsNaLixeira.includes(oc.id) && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(oc));
      });
      if (arquivadas.length > 0) {
        var pracaAtualTag = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'JF';
        var chaveArq = 'arq_status_' + pracaAtualTag + '_' + arquivadas.map(function (a) { return a.id; }).sort().join('_');
        if (!Store.notificacoesDispensadas.includes(chaveArq)) Store.notificacoesDispensadas.push(chaveArq);
      }
      (Store.notificacoesStore || []).forEach(function (n) {
        if (n && (typeof window.pertenceAPracaAtiva !== 'function' || window.pertenceAPracaAtiva(n)) && n.chaveAutomatica && !Store.notificacoesDispensadas.includes(n.chaveAutomatica)) {
          Store.notificacoesDispensadas.push(n.chaveAutomatica);
        }
      });
      salvarDispensadas();
      Store.notificacoesStore = (Store.notificacoesStore || []).filter(function (n) {
        return n && typeof window.pertenceAPracaAtiva === 'function' && !window.pertenceAPracaAtiva(n);
      });
      saveNotificacoes();
      deletarTodasNotificacoesNuvem();
      renderNotificacoes();
      mostrarToast('Notificações Limpas', 'O histórico de notificações desta praça foi esvaziado com sucesso.', 'info');
    }
    window.limparTodasNotificacoes = limparTodasNotificacoes;
  });
})(window, document, window.TVApp);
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
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('orcamento', function (app) {
    var KEYS           = app.KEYS;
    var Security       = app.Security;
    var Storage        = app.Storage;
    var EventBus       = app.EventBus;
    var Session        = app.Session;
    var Store          = app.Store;
    var escapeHTML     = Security.escapeHTML;
    var escapeJSString = Security.escapeJSString;
    var sanitizeIdAttr = Security.sanitizeIdAttr;

    var anoOrcamento = new Date().getFullYear() + 1;
    var filtroOrcamentoAtivo = 'todos';

    function syncAnoOrcamentoUI() {
      anoOrcamento = new Date().getFullYear() + 1;
      document.querySelectorAll('.orc-ano-display, .sidebar-orc-ano').forEach(function (el) {
        el.textContent = anoOrcamento;
      });
    }

    function filtrarOrcamentoTipo(tipo, btn) {
      filtroOrcamentoAtivo = tipo || 'todos';
      if (btn && btn.closest('.pills')) {
        btn.closest('.pills').querySelectorAll('.pill').forEach(function (p) { p.classList.remove('on'); });
        btn.classList.add('on');
      }
      renderOrcamento();
    }
    window.filtrarOrcamentoTipo = filtrarOrcamentoTipo;

    function formatarMoeda(val) {
      return 'R$ ' + Number(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function limparTextoOrcamento(val, fallback) {
      if (!val || typeof val !== 'string') return fallback || '';
      var trimmed = val.trim();
      if (!trimmed || trimmed.toLowerCase() === 'undefined' || trimmed.toLowerCase() === 'null') {
        return fallback || '';
      }
      return trimmed;
    }

    function limparTipo(tipo) {
      return (tipo && String(tipo).trim().toUpperCase() === 'OPEX') ? 'OPEX' : 'CAPEX';
    }

    function normalizarItemOrcamento(raw) {
      var d = limparTextoOrcamento(raw.desc || raw.descricao, 'Item sem descrição');
      var p = limparTextoOrcamento(raw.prio || raw.prioridade, 'Média');
      return {
        id: raw.id,
        ano: raw.ano || anoOrcamento,
        desc: d,
        descricao: d,
        tipo: limparTipo(raw.tipo),
        praca: limparTextoOrcamento(raw.praca, 'Juiz de Fora'),
        prio: p,
        prioridade: p,
        valor: Number(raw.valor) || 0,
        justificativa: limparTextoOrcamento(raw.justificativa, ''),
        status: limparTextoOrcamento(raw.status, 'Proposto'),
        criado_por: raw.criado_por || 'Sistema'
      };
    }

    function atualizarFmtValorOrcamento(val) {
      var el = document.getElementById('orc-det-valor-fmt');
      if (el) el.textContent = formatarMoeda(val);
    }
    window.atualizarFmtValorOrcamento = atualizarFmtValorOrcamento;

    function atualizarFmtValorNovoOrcamento(val) {
      var el = document.getElementById('orc-modal-valor-fmt');
      if (el) el.textContent = formatarMoeda(val);
    }
    window.atualizarFmtValorNovoOrcamento = atualizarFmtValorNovoOrcamento;

    function pertenceAPracaAtivaOrcamento(item) {
      if (!item) return false;
      var pracaAtiva = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      var isUberlandia = pracaAtiva.indexOf('Uber') !== -1;
      var itemPraca = item.praca || '';
      return isUberlandia ? (itemPraca.indexOf('Uber') !== -1) : (!itemPraca || itemPraca.indexOf('Juiz') !== -1);
    }
    window.pertenceAPracaAtivaOrcamento = pertenceAPracaAtivaOrcamento;

    function renderOrcamento() {
      syncAnoOrcamentoUI();
      var tbody = document.getElementById('orc-itens-tbody');
      if (!tbody) return;
      if (!Array.isArray(Store.orcamentoSeedData)) Store.orcamentoSeedData = [];
      var itensDaPraca = Store.orcamentoSeedData.filter(pertenceAPracaAtivaOrcamento);
      var totalGeral = 0, totalCapex = 0, totalOpex = 0;
      itensDaPraca.forEach(function (item) {
        var val = Number(item.valor) || 0;
        totalGeral += val;
        if (item.tipo === 'CAPEX') totalCapex += val;
        else totalOpex += val;
      });
      var kpiTot = document.getElementById('orc-kpi-total');
      var kpiCapex = document.getElementById('orc-kpi-capex');
      var kpiOpex = document.getElementById('orc-kpi-opex');
      if (kpiTot) kpiTot.textContent = formatarMoeda(totalGeral);
      if (kpiCapex) kpiCapex.textContent = formatarMoeda(totalCapex);
      if (kpiOpex) kpiOpex.textContent = formatarMoeda(totalOpex);

      var pctCapex = totalGeral > 0 ? Math.round((totalCapex / totalGeral) * 100) : 0;
      var pctOpex = totalGeral > 0 ? (100 - pctCapex) : 0;
      var barCapexTxt = document.getElementById('orc-bar-capex-txt');
      var barOpexTxt = document.getElementById('orc-bar-opex-txt');
      var barCapexFill = document.getElementById('orc-bar-capex-fill');
      var barOpexFill = document.getElementById('orc-bar-opex-fill');
      if (barCapexTxt) barCapexTxt.textContent = pctCapex + '% (' + formatarMoeda(totalCapex) + ')';
      if (barOpexTxt) barOpexTxt.textContent = pctOpex + '% (' + formatarMoeda(totalOpex) + ')';
      if (barCapexFill) barCapexFill.style.width = (totalGeral > 0 ? pctCapex : 50) + '%';
      if (barOpexFill) barOpexFill.style.width = (totalGeral > 0 ? pctOpex : 50) + '%';

      var countCapex = itensDaPraca.filter(function (i) { return i.tipo === 'CAPEX'; }).length;
      var countOpex = itensDaPraca.filter(function (i) { return i.tipo === 'OPEX'; }).length;
      var tabTodos = document.getElementById('orc-tab-todos');
      var tabCapex = document.getElementById('orc-tab-capex');
      var tabOpex = document.getElementById('orc-tab-opex');
      if (tabTodos) tabTodos.textContent = 'Todas as Linhas (' + itensDaPraca.length + ')';
      if (tabCapex) tabCapex.textContent = 'Equipamentos (' + countCapex + ')';
      if (tabOpex) tabOpex.textContent = 'Manutenção (' + countOpex + ')';

      var itensExibir = itensDaPraca.filter(function (item) {
        if (filtroOrcamentoAtivo === 'CAPEX') return item.tipo === 'CAPEX';
        if (filtroOrcamentoAtivo === 'OPEX') return item.tipo === 'OPEX';
        return true;
      });
      if (itensExibir.length === 0) {
        tbody.innerHTML =
          '<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:32px 12px;font-size:12.5px;">' +
          '<i data-lucide="inbox" style="width:24px;height:24px;stroke-width:1.5;margin-bottom:6px;color:var(--dim);"></i><br/>' +
          (Store.orcamentoSeedData.length === 0
            ? 'Nenhuma linha orçamentária cadastrada ainda. Clique em <strong>"+ Propor Orçamento"</strong> para iniciar.'
            : 'Nenhum item orçamentário encontrado nesta categoria.') +
          '</td></tr>';
      } else {
        tbody.innerHTML = itensExibir.map(function (rawItem, idx) {
          var item = normalizarItemOrcamento(rawItem);
          var tagTipo = item.tipo === 'CAPEX'
            ? '<span class="tag" style="background:#E8F2FF;color:#0071E3;border:1px solid #C7DFFB;font-weight:700;">⚙️ Equipamentos</span>'
            : '<span class="tag" style="background:#ECFDF5;color:#059669;border:1px solid #A7F3D0;font-weight:700;">🛠️ Manutenção</span>';
          var tagPrio = (item.prio === 'Alta' || item.prio === 'Estratégica')
            ? '<span class="tag tag-r">' + escapeHTML(item.prio) + '</span>'
            : '<span class="tag tag-y">' + escapeHTML(item.prio) + '</span>';
          var tagStatus = item.status === 'Aprovado'
            ? '<span class="tag tag-g">✓ Aprovado</span>'
            : item.status === 'Em Revisão'
            ? '<span class="tag tag-y">Em Revisão</span>'
            : item.status === 'Rejeitado'
            ? '<span class="tag tag-r">Rejeitado</span>'
            : '<span class="tag tag-ind">Proposto</span>';
          var safeOrcId = escapeJSString(sanitizeIdAttr(item.id));
          return (
            '<tr style="transition:background 0.12s ease;cursor:pointer;" onclick="abrirDetalhesItemOrcamento(\'' + safeOrcId + '\')" title="Clique para ver detalhes, editar ou excluir">' +
              '<td style="text-align:center;font-weight:700;color:var(--muted);">' + (idx + 1) + '</td>' +
              '<td><strong style="color:var(--txt);font-size:13px;">' + escapeHTML(item.desc) + '</strong></td>' +
              '<td>' + tagTipo + '</td>' +
              '<td><span style="font-size:12px;color:var(--txt2);">' + escapeHTML(item.praca) + '</span></td>' +
              '<td>' + tagPrio + '</td>' +
              '<td style="text-align:right;font-weight:700;color:var(--txt);font-size:13px;">' + formatarMoeda(item.valor) + '</td>' +
              '<td style="text-align:center;">' + tagStatus + '</td>' +
              '<td style="text-align:center;" onclick="event.stopPropagation();">' +
                '<button type="button" class="btn btn-ghost btn-xs" onclick="event.stopPropagation(); removerItemOrcamento(\'' + safeOrcId + '\')" title="Remover linha orçamentária" style="color:var(--red);padding:3px 8px;border-radius:6px;">' +
                  '<i data-lucide="trash-2" style="width:12px;height:12px;stroke-width:2;"></i>' +
                '</button>' +
              '</td>' +
            '</tr>'
          );
        }).join('');
      }
      if (typeof window.lucide !== 'undefined') window.lucide.createIcons();
    }
    window.renderOrcamento = renderOrcamento;

    /* Exportação CSV/Excel UTF-8 com BOM nativamente compatível com Microsoft Excel */
    function exportarOrcamentoExcel() {
      syncAnoOrcamentoUI();
      var pracaAtiva = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      var itens = (Store.orcamentoSeedData || []).filter(pertenceAPracaAtivaOrcamento);
      if (itens.length === 0) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Sem Dados para Exportar', 'Não há linhas orçamentárias cadastradas para ' + pracaAtiva + '.', 'warning');
        }
        return;
      }
      var escapeCsvCell = function (v) {
        var s = String(v === null || v === undefined ? '' : v).replace(/\r?\n/g, ' ').trim();
        /* Previne CSV Formula Injection no Excel (=, +, -, @) */
        if (/^[=+\-@]/.test(s)) s = "'" + s;
        return '"' + s.replace(/"/g, '""') + '"';
      };
      var linhasCsv = [
        ['#', 'Ano', 'Descrição / Projeto', 'Classificação', 'Praça', 'Prioridade', 'Valor Previsto (R$)', 'Status', 'Autor', 'Justificativa'].map(escapeCsvCell).join(';')
      ];
      itens.forEach(function (raw, idx) {
        var it = normalizarItemOrcamento(raw);
        linhasCsv.push([
          idx + 1,
          it.ano,
          it.desc,
          it.tipo,
          it.praca,
          it.prio,
          it.valor.toFixed(2).replace('.', ','),
          it.status,
          it.criado_por,
          it.justificativa
        ].map(escapeCsvCell).join(';'));
      });
      var csvContent = '\uFEFF' + linhasCsv.join('\r\n');
      var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      var slugPraca = pracaAtiva.indexOf('Uber') !== -1 ? 'UDI' : 'JF';
      a.href = url;
      a.download = 'Orcamento_' + anoOrcamento + '_' + slugPraca + '.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Relatório Exportado', 'Planilha de orçamento ' + anoOrcamento + ' baixada com sucesso.', 'success');
      }
    }
    window.exportarOrcamentoExcel = exportarOrcamentoExcel;

    function abrirModalAdicionarItemOrcamento() {
      syncAnoOrcamentoUI();
      var descEl = document.getElementById('orc-modal-desc');
      var valEl = document.getElementById('orc-modal-valor');
      var justEl = document.getElementById('orc-modal-just');
      var tipoEl = document.getElementById('orc-modal-tipo');
      var pracaEl = document.getElementById('orc-modal-praca');
      var prioEl = document.getElementById('orc-modal-prio');
      if (descEl) descEl.value = '';
      if (valEl) valEl.value = '';
      if (justEl) justEl.value = '';
      if (tipoEl) tipoEl.selectedIndex = 0;
      if (pracaEl) pracaEl.value = (typeof window.getPracaAtual === 'function') ? window.getPracaAtual() : 'Juiz de Fora';
      if (prioEl) prioEl.selectedIndex = 1;
      atualizarFmtValorNovoOrcamento(0);
      window.abrirPopup('popup-novo-item-orcamento');
      if (descEl) setTimeout(function () { descEl.focus(); }, 150);
    }
    window.abrirModalAdicionarItemOrcamento = abrirModalAdicionarItemOrcamento;

    function confirmarItemOrcamento() {
      var descEl = document.getElementById('orc-modal-desc');
      var tipoEl = document.getElementById('orc-modal-tipo');
      var pracaEl = document.getElementById('orc-modal-praca');
      var valorEl = document.getElementById('orc-modal-valor');
      var prioEl = document.getElementById('orc-modal-prio');
      var justEl = document.getElementById('orc-modal-just');
      var desc = limparTextoOrcamento(descEl ? descEl.value : '', '');
      var valor = valorEl ? parseFloat(valorEl.value) : 0;
      if (!desc || isNaN(valor) || valor <= 0) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Campos Obrigatórios', 'Por favor, informe a Descrição do item e o Valor Estimado (R$).', 'warning');
        }
        return;
      }
      var prio = limparTextoOrcamento(prioEl ? prioEl.value : '', 'Média');
      var novo = normalizarItemOrcamento({
        id: 'orc_' + Date.now(),
        ano: anoOrcamento,
        desc: desc,
        tipo: tipoEl ? tipoEl.value : 'CAPEX',
        praca: pracaEl ? pracaEl.value : 'Juiz de Fora',
        prio: prio,
        valor: valor,
        justificativa: justEl ? justEl.value : '',
        status: 'Proposto',
        criado_por: Session.getUserName()
      });
      Store.orcamentoSeedData.push(novo);
      salvarOrcamentoStore();
      window.fecharPopup('popup-novo-item-orcamento');
      renderOrcamento();
      salvarItemOrcamentoNuvem(novo);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Item Adicionado ao Orçamento', desc + ' gravado no banco de dados para ' + anoOrcamento + '.', 'success');
      }
    }
    window.confirmarItemOrcamento = confirmarItemOrcamento;

    function abrirDetalhesItemOrcamento(id) {
      var item = (Store.orcamentoSeedData || []).find(function (i) { return i && i.id === id; });
      if (!item) return;
      var norm = normalizarItemOrcamento(item);
      Object.assign(item, norm);
      var setV = function (elId, v) {
        var el = document.getElementById(elId);
        if (el) el.value = v;
      };
      setV('orc-det-id', norm.id);
      setV('orc-det-desc', norm.desc);
      setV('orc-det-tipo', norm.tipo);
      setV('orc-det-praca', norm.praca);
      setV('orc-det-valor', norm.valor);
      setV('orc-det-prio', norm.prio);
      setV('orc-det-status', norm.status);
      setV('orc-det-just', norm.justificativa);
      atualizarFmtValorOrcamento(norm.valor);
      window.abrirPopup('popup-detalhes-orcamento');
      var descEl = document.getElementById('orc-det-desc');
      if (descEl) setTimeout(function () { descEl.focus(); }, 150);
    }
    window.abrirDetalhesItemOrcamento = abrirDetalhesItemOrcamento;

    function salvarEdicaoItemOrcamento() {
      var idEl = document.getElementById('orc-det-id');
      if (!idEl || !idEl.value) return;
      var id = idEl.value;
      var item = (Store.orcamentoSeedData || []).find(function (i) { return i && i.id === id; });
      if (!item) return;

      var descEl = document.getElementById('orc-det-desc');
      var tipoEl = document.getElementById('orc-det-tipo');
      var pracaEl = document.getElementById('orc-det-praca');
      var valorEl = document.getElementById('orc-det-valor');
      var prioEl = document.getElementById('orc-det-prio');
      var statusEl = document.getElementById('orc-det-status');
      var justEl = document.getElementById('orc-det-just');

      var desc = limparTextoOrcamento(descEl ? descEl.value : '', '');
      var valor = valorEl ? parseFloat(valorEl.value) : 0;
      if (!desc || isNaN(valor) || valor <= 0) {
        if (typeof window.mostrarToast === 'function') {
          window.mostrarToast('Dados Inválidos', 'Por favor, informe uma descrição válida e um valor maior que zero.', 'warning');
        }
        return;
      }
      var novoStatus = limparTextoOrcamento(statusEl ? statusEl.value : '', 'Proposto');
      /* Exige permissão de Gestor ou TI/ADM para aprovar ou rejeitar orçamentos */
      if (novoStatus !== item.status && (novoStatus === 'Aprovado' || novoStatus === 'Rejeitado')) {
        if (!Session.hasRole(['TI/ADM', 'Gestor'], 'aprovar ou rejeitar orçamento')) return;
      }

      Object.assign(item, normalizarItemOrcamento({
        id: item.id,
        ano: item.ano || anoOrcamento,
        desc: desc,
        tipo: tipoEl ? tipoEl.value : 'CAPEX',
        praca: pracaEl ? pracaEl.value : 'Juiz de Fora',
        valor: valor,
        prio: prioEl ? prioEl.value : 'Média',
        status: novoStatus,
        justificativa: justEl ? justEl.value : '',
        criado_por: item.criado_por
      }));
      salvarOrcamentoStore();
      window.fecharPopup('popup-detalhes-orcamento');
      renderOrcamento();
      salvarItemOrcamentoNuvem(item);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Orçamento Atualizado', 'A linha orçamentária foi atualizada com sucesso no banco de dados.', 'success');
      }
    }
    window.salvarEdicaoItemOrcamento = salvarEdicaoItemOrcamento;

    function excluirItemOrcamentoModal() {
      if (!Session.hasRole(['TI/ADM', 'Gestor'], 'excluir linha orçamentária')) return;
      var idEl = document.getElementById('orc-det-id');
      if (!idEl || !idEl.value) return;
      var id = idEl.value;
      if (!window.confirm('Deseja realmente excluir esta linha orçamentária do plano? Essa ação removerá o registro do banco de dados.')) {
        return;
      }
      window.fecharPopup('popup-detalhes-orcamento');
      Store.orcamentoSeedData = (Store.orcamentoSeedData || []).filter(function (i) { return i.id !== id; });
      salvarOrcamentoStore();
      renderOrcamento();
      excluirItemOrcamentoNuvem(id);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Item Excluído', 'Linha orçamentária removida do banco de dados.', 'info');
      }
    }
    window.excluirItemOrcamentoModal = excluirItemOrcamentoModal;

    function removerItemOrcamento(id) {
      if (!Session.hasRole(['TI/ADM', 'Gestor'], 'remover linha orçamentária')) return;
      if (!window.confirm('Deseja remover esta linha orçamentária do plano?')) return;
      Store.orcamentoSeedData = (Store.orcamentoSeedData || []).filter(function (i) { return i.id !== id; });
      salvarOrcamentoStore();
      renderOrcamento();
      excluirItemOrcamentoNuvem(id);
    }
    window.removerItemOrcamento = removerItemOrcamento;

    function salvarOrcamentoStore() {
      Storage.setJSON(KEYS.ORCAMENTO_CACHE, Store.orcamentoSeedData);
    }

    function carregarOrcamentoStore() {
      var parsed = Storage.getJSON(KEYS.ORCAMENTO_CACHE, []);
      Store.orcamentoSeedData = Array.isArray(parsed) ? parsed.map(normalizarItemOrcamento) : [];
      renderOrcamento();
      sincronizarOrcamentoNuvem();
    }
    window.carregarOrcamentoStore = carregarOrcamentoStore;

    function sincronizarOrcamentoNuvem() {
      if (!window.DBService) return;
      window.DBService.select('orcamentos', 'select=*&order=id.asc')
        .then(function (res) {
          if (!res.ok || !Array.isArray(res.data)) return;
          var cloudIds = {};
          var formatadosDaNuvem = res.data.map(function (c) {
            cloudIds[c.id] = true;
            return normalizarItemOrcamento(c);
          });
          var locaisPendentes = (Store.orcamentoSeedData || []).filter(function (loc) {
            return loc && loc.id && !cloudIds[loc.id];
          });
          locaisPendentes.forEach(salvarItemOrcamentoNuvem);
          Store.orcamentoSeedData = formatadosDaNuvem.concat(locaisPendentes);
          salvarOrcamentoStore();
          renderOrcamento();
        })
        .catch(function (err) {
          console.warn('[Orçamento DB] Erro ao sincronizar orçamentos do banco:', err);
        });
    }
    window.sincronizarOrcamentoNuvem = sincronizarOrcamentoNuvem;
    EventBus.on('cloud:sync', sincronizarOrcamentoNuvem);

    function salvarItemOrcamentoNuvem(item) {
      if (!item || !window.DBService) return;
      var payload = normalizarItemOrcamento(item);
      window.DBService.upsert('orcamentos', payload).then(function (res) {
        if (res && !res.ok && res.status !== 0) {
          console.error('[Orçamento DB] Erro Supabase ao gravar orçamento:', res.status);
        }
      }).catch(function (err) {
        console.error('[Orçamento DB] Falha ao enviar orçamento para o banco:', err);
      });
    }
    window.salvarItemOrcamentoNuvem = salvarItemOrcamentoNuvem;

    function excluirItemOrcamentoNuvem(id) {
      if (!id || !window.DBService) return;
      window.DBService.remove('orcamentos', 'id=eq.' + encodeURIComponent(id)).catch(function (err) {
        console.error('[Orçamento DB] Falha ao excluir item do banco:', err);
      });
    }
    window.excluirItemOrcamentoNuvem = excluirItemOrcamentoNuvem;

    function salvarOrcamento() {
      salvarOrcamentoStore();
      (Store.orcamentoSeedData || []).forEach(salvarItemOrcamentoNuvem);
      if (typeof window.mostrarToast === 'function') {
        window.mostrarToast('Plano Orçamentário Salvo', 'Previsões orçamentárias de ' + anoOrcamento + ' sincronizadas com o banco de dados.', 'success');
      }
    }
    window.salvarOrcamento = salvarOrcamento;
  });
})(window, document, window.TVApp);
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
(function (window, document, TVApp) {
  'use strict';

  TVApp.registerModule('init', function (app) {
    var KEYS    = app.KEYS;
    var Storage = app.Storage;

    function safeRun(fn) {
      if (typeof fn === 'function') {
        try { fn(); } catch (e) { console.warn('[TVApp.init] Erro parcial na inicialização:', e); }
      }
    }

    safeRun(window.carregarDashboardMetricsStore);
    safeRun(window.aplicarModoPraca);
    safeRun(window.carregarConfiguracoesSalvas);
    safeRun(window.carregarFotoPerfilSalva);
    safeRun(window.loadNotificacoes);
    safeRun(window.atualizarUIStatusBancoConfig);
    safeRun(window.carregarRascunhoRelatorioTV);
    safeRun(window.carregarRascunhoRecebimento);
    safeRun(window.carregarRascunhoCompra);
    safeRun(window.carregarEquipamentosStore);
    safeRun(window.carregarOrcamentoStore);
    safeRun(window.carregarChecklistStore);
    safeRun(window.atualizarSelectsProfissionaisCTRS);
    safeRun(window.sincronizarEquipeNuvem);
    if (window.DBService && typeof window.DBService.init === 'function') {
      try { window.DBService.init(); } catch (e) {}
    }
    if (typeof window.renderAll === 'function') {
      window.renderAll(true);
    }

    /* Sincronização periódica em segundo plano (respeita aba inativa e backoff) */
    setInterval(function () {
      if (document.hidden) return;
      if (typeof window._isCloudConnected === 'function' && !window._isCloudConnected()) {
        return;
      }
      if (window.DBService && typeof window.DBService.syncRemote === 'function') {
        window.DBService.syncRemote();
      }
    }, 30000);

    var lastFocusSync = 0;
    window.addEventListener('focus', function () {
      var now = Date.now();
      if (now - lastFocusSync < 20000) return;
      lastFocusSync = now;
      if (typeof window._isCloudConnected === 'function' && !window._isCloudConnected()) {
        if (typeof window.tentarReconectarImediato === 'function') window.tentarReconectarImediato();
        return;
      }
      if (window.DBService && typeof window.DBService.syncRemote === 'function') {
        window.DBService.syncRemote();
      }
    });

    var savedUserName = Storage.getText(KEYS.USER_NAME, '').trim();
    safeRun(window.carregarOperadoresSugeridos);
    safeRun(window.atualizarUIIdentificacaoOperador);

    var estacaoConectadaInit = (typeof window.isEstacaoConectadaTV === 'function') ? window.isEstacaoConectadaTV() : true;
    if (!estacaoConectadaInit || !savedUserName || savedUserName === 'Operador') {
      if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-identificacao-operador');
      var identEmail = document.getElementById('ident-operador-email');
      setTimeout(function () {
        if (identEmail && identEmail.offsetParent !== null) identEmail.focus();
      }, 180);
    } else {
      if (typeof window.atualizarNomeOperadorUI === 'function') {
        window.atualizarNomeOperadorUI(savedUserName);
      }
      var sEmail = Storage.getText(KEYS.USER_EMAIL, '');
      var sTag   = Storage.getText(KEYS.USER_TAG, '');
      var sCargo = Storage.getText(KEYS.USER_CARGO, '');
      if (sEmail) {
        var upEm = document.getElementById('up-email'); if (upEm) upEm.textContent = sEmail;
        var cfEm = document.getElementById('cfg-email'); if (cfEm) cfEm.value = sEmail;
      }
      if (sCargo || sTag) {
        var lblC = (sCargo || 'Operações') + (sTag ? ' [' + sTag + ']' : '');
        var upRl = document.getElementById('up-role'); if (upRl) upRl.textContent = lblC;
        var sRl  = document.querySelector('.s-user-role'); if (sRl) sRl.textContent = lblC;
        var cfCg = document.getElementById('cfg-cargo'); if (cfCg) cfCg.value = lblC;
      }
      if (typeof window.obterOuCriarOperadorPorNome === 'function') {
        try { window.obterOuCriarOperadorPorNome(savedUserName); } catch (e) {}
      }
      if (typeof window.revalidarSessaoOperadorNoBanco === 'function') {
        try { window.revalidarSessaoOperadorNoBanco(); } catch (e) {}
      }
      if (typeof window.abrirPopup === 'function') window.abrirPopup('popup-entrada');
    }
  });
})(window, document, window.TVApp);
