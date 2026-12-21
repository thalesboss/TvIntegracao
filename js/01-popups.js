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
