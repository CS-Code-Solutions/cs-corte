(function () {
  const STORAGE_KEY = 'corte_perfil_ui';
  const { auth, db } = window.CorteFirebase || {};
  const isLoginPage = window.location.pathname.endsWith('login.html');

  function notificar(mensagem, tipo = 'info') {
    if (window.CorteUtils && typeof window.CorteUtils.mostrarToast === 'function') {
      window.CorteUtils.mostrarToast(mensagem, tipo);
    }
  }

  function traduzirErroAuth(err) {
    const code = err && err.code ? String(err.code) : '';
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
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
    const form = document.getElementById('formLogin');
    if (form && !form.dataset.bound) {
      form.dataset.bound = 'true';
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('loginEmail')?.value.trim();
        const senha = document.getElementById('loginSenha')?.value;
        const aceite = document.getElementById('aceiteLgpd')?.checked;
        const btn = document.getElementById('btnEntrar');

        if (!aceite) {
          notificar('Aceite a Política de Privacidade para continuar.', 'warning');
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
