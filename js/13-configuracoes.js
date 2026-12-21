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
