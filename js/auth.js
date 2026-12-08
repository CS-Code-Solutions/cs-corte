(function () {
  const STORAGE_KEY = 'corte_perfil_ui';
  const LGPD_GLOBAL_KEY = 'corte_lgpd_aceite_v1';
  const { auth, db } = window.CorteFirebase || {};
  const isLoginPage = window.location.pathname.endsWith('login.html');

  function notificar(mensagem, tipo = 'info') {
    if (window.CorteUtils && typeof window.CorteUtils.mostrarToast === 'function') {
      window.CorteUtils.mostrarToast(mensagem, tipo);
    }
  }

  function chaveLgpdUsuario(uid) {
    return uid ? `lgpd_aceite_${uid}` : LGPD_GLOBAL_KEY;
  }

  function jaAceitouLgpd(uid) {
    try {
      if (localStorage.getItem(LGPD_GLOBAL_KEY) === 'true') return true;
      if (uid && localStorage.getItem(chaveLgpdUsuario(uid)) === 'true') return true;
    } catch (e) {}
    return false;
  }

  function salvarAceiteLgpdLocal(uid) {
    try {
      localStorage.setItem(LGPD_GLOBAL_KEY, 'true');
      if (uid) {
        localStorage.setItem(chaveLgpdUsuario(uid), 'true');
      }
    } catch (e) {}
  }

  async function registrarAceiteNoFirestore(user, perfil) {
    if (!db || !user) return;
    try {
      const uid = user.uid;
      const docRef = db.collection('termos_aceites').doc(uid);
      const snap = await docRef.get();
      if (snap.exists && snap.data()?.aceito === true) {
        salvarAceiteLgpdLocal(uid);
        return;
      }
      await docRef.set(
        {
          aceito: true,
          versao: '1.0',
          nome: perfil?.nome || user.displayName || (user.email ? user.email.split('@')[0] : 'Operador'),
          email: user.email || '',
          dataAceite: firebase.firestore.FieldValue.serverTimestamp(),
          userAgent: navigator.userAgent || ''
        },
        { merge: true }
      );
      salvarAceiteLgpdLocal(uid);
    } catch (err) {
      console.warn('Não foi possível gravar aceite LGPD no Firestore:', err.message);
    }
  }

  function atualizarVisibilidadeCheckboxLgpd() {
    const box = document.getElementById('lgpdConsentBox');
    const checkbox = document.getElementById('aceiteLgpd');
    const aceito = jaAceitouLgpd();
    if (box) {
      box.classList.toggle('hidden', aceito);
    }
    if (checkbox && aceito) {
      checkbox.checked = true;
    }
  }

  function traduzirErroAuth(err) {
    const code = err && err.code ? String(err.code) : '';
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found'
    ) {
      return 'E-mail ou senha inválidos.';
    }
    if (code === 'auth/invalid-email') return 'Formato de e-mail inválido.';
    if (code === 'auth/operation-not-allowed') return 'Login por E-mail/senha desativado no Firebase.';
    if (code === 'auth/too-many-requests') return 'Muitas tentativas. Aguarde alguns minutos.';
    return 'Falha ao autenticar. Verifique e-mail e senha.';
  }

  function salvarPerfilLocal(perfil) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(perfil));
    } catch (e) {}
  }

  function limparPerfilLocal() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
  }

  function perfilFallback(user) {
    const nomeBase = user.displayName || (user.email ? user.email.split('@')[0] : 'Operador');
    return {
      uid: user.uid,
      nome: nomeBase,
      email: user.email || '',
      empresaId: user.uid,
      ehAdmin: true,
      modulosNegados: []
    };
  }

  async function carregarOuCriarPerfil(user) {
    const base = perfilFallback(user);
    if (!db || !user) return base;

    try {
      const ref = db.collection('usuarios').doc(user.uid);
      const snap = await ref.get();
      if (snap.exists) {
        const dados = snap.data() || {};
        return {
          uid: user.uid,
          nome: dados.nome || base.nome,
          email: dados.email || base.email,
          empresaId: dados.empresaId || user.uid,
          ehAdmin: dados.ehAdmin !== undefined ? Boolean(dados.ehAdmin) : true,
          modulosNegados: Array.isArray(dados.modulosNegados) ? dados.modulosNegados : []
        };
      }
      await ref.set({
        ...base,
        criadoEm: firebase.firestore.FieldValue.serverTimestamp()
      });
      return base;
    } catch (err) {
      console.warn('Perfil em modo local/fallback:', err.message);
      return base;
    }
  }

  function inicializarFormularioLogin() {
    atualizarVisibilidadeCheckboxLgpd();

    const checkbox = document.getElementById('aceiteLgpd');
    if (checkbox && !checkbox.dataset.bound) {
      checkbox.dataset.bound = 'true';
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          salvarAceiteLgpdLocal();
        }
      });
    }

    const form = document.getElementById('formLogin');
    if (form && !form.dataset.bound) {
      form.dataset.bound = 'true';
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('loginEmail')?.value.trim();
        const senha = document.getElementById('loginSenha')?.value;
        const aceiteMarcado = Boolean(document.getElementById('aceiteLgpd')?.checked);
        const aceiteValido = jaAceitouLgpd() || aceiteMarcado;
        const btn = document.getElementById('btnEntrar');

        if (!aceiteValido) {
          notificar('Selecione "Concordo com a Política de Privacidade" para prosseguir.', 'warning');
          return;
        }
        if (!email || !senha) {
          notificar('Informe e-mail e senha.', 'warning');
          return;
        }
        if (!auth) {
          notificar('Firebase Auth não inicializado.', 'error');
          return;
        }

        try {
          if (btn) btn.disabled = true;
          salvarAceiteLgpdLocal();
          await auth.signInWithEmailAndPassword(email, senha);
          window.location.replace('index.html');
        } catch (err) {
          notificar(traduzirErroAuth(err), 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }

    const btnReset = document.getElementById('btnRecuperarSenha');
    if (btnReset && !btnReset.dataset.bound) {
      btnReset.dataset.bound = 'true';
      btnReset.addEventListener('click', async () => {
        const email = document.getElementById('loginEmail')?.value.trim();
        if (!email) {
          notificar('Digite seu e-mail para recuperar a senha.', 'warning');
          return;
        }
        if (!auth) return;
        try {
          await auth.sendPasswordResetEmail(email);
          notificar('E-mail de recuperação enviado.', 'success');
        } catch (err) {
          notificar(traduzirErroAuth(err), 'error');
        }
      });
    }
  }

  function inicializarLogout() {
    const btnSair = document.getElementById('btnLogout');
    if (btnSair && !btnSair.dataset.bound) {
      btnSair.dataset.bound = 'true';
      btnSair.addEventListener('click', async () => {
        limparPerfilLocal();
        if (auth) {
          try { await auth.signOut(); } catch (e) {}
        }
        window.location.replace('login.html');
      });
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    inicializarFormularioLogin();
    inicializarLogout();

    if (!auth) {
      if (window.AntiFlicker) window.AntiFlicker.reveal();
      return;
    }

    auth.onAuthStateChanged(async (user) => {
      if (!user) {
        limparPerfilLocal();
        atualizarVisibilidadeCheckboxLgpd();
        if (!isLoginPage) {
          window.location.replace('login.html');
        } else if (window.AntiFlicker) {
          window.AntiFlicker.reveal();
        }
        return;
      }

      if (isLoginPage) {
        window.location.replace('index.html');
        return;
      }

      const perfil = await carregarOuCriarPerfil(user);
      salvarPerfilLocal(perfil);
      if (jaAceitouLgpd(user.uid)) {
        await registrarAceiteNoFirestore(user, perfil);
      }

      const elNome = document.getElementById('userNameDisplay');
      if (elNome) elNome.textContent = perfil.nome;
      if (window.AntiFlicker) window.AntiFlicker.reveal(perfil);
    });
  });

  window.CorteAuth = {
    getPerfilAtivo: () => window.CorteFirebase.getPerfilCache(),
    sair: async () => {
      limparPerfilLocal();
      if (auth) {
        try { await auth.signOut(); } catch (e) {}
      }
      window.location.replace('login.html');
    }
  };
})();
