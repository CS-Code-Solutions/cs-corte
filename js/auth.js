(function () {
  const STORAGE_KEY = 'corte_perfil_ui';
  const { auth, db } = window.CorteFirebase || {};
  const { mostrarToast } = window.CorteUtils || {};

  const isLoginPage = window.location.pathname.endsWith('login.html');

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

  async function carregarOuCriarPerfil(user) {
    if (!db || !user) return null;
    const ref = db.collection('usuarios').doc(user.uid);
    const snap = await ref.get();

    if (snap.exists) {
      const dados = snap.data();
      return {
        uid: user.uid,
        nome: dados.nome || user.displayName || user.email.split('@')[0],
        email: dados.email || user.email,
        empresaId: dados.empresaId || user.uid,
        ehAdmin: Boolean(dados.ehAdmin),
        modulosNegados: Array.isArray(dados.modulosNegados) ? dados.modulosNegados : []
      };
    }

    const novoPerfil = {
      nome: user.displayName || user.email.split('@')[0],
      email: user.email,
      empresaId: user.uid,
      ehAdmin: true,
      modulosNegados: [],
      criadoEm: firebase.firestore.FieldValue.serverTimestamp()
    };
    await ref.set(novoPerfil);
    return { uid: user.uid, ...novoPerfil };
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
          mostrarToast('Aceite a Política de Privacidade para continuar.', 'warning');
          return;
        }
        if (!email || !senha) {
          mostrarToast('Informe e-mail e senha.', 'warning');
          return;
        }

        try {
          if (btn) btn.disabled = true;
          await auth.signInWithEmailAndPassword(email, senha);
          window.location.replace('index.html');
        } catch (err) {
          mostrarToast('E-mail ou senha inválidos.', 'error');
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
          mostrarToast('Digite seu e-mail no campo acima para recuperar a senha.', 'warning');
          return;
        }
        try {
          await auth.sendPasswordResetEmail(email);
          mostrarToast('E-mail de recuperação enviado.', 'success');
        } catch (err) {
          mostrarToast('Não foi possível enviar o e-mail de recuperação.', 'error');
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
        if (auth) await auth.signOut();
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

      try {
        const perfil = await carregarOuCriarPerfil(user);
        if (perfil) {
          salvarPerfilLocal(perfil);
          const elNome = document.getElementById('userNameDisplay');
          if (elNome) elNome.textContent = perfil.nome;
          if (window.AntiFlicker) window.AntiFlicker.reveal(perfil);
        }
      } catch (err) {
        if (window.AntiFlicker) window.AntiFlicker.reveal();
      }
    });
  });

  window.CorteAuth = {
    getPerfilAtivo: () => window.CorteFirebase.getPerfilCache(),
    sair: async () => {
      limparPerfilLocal();
      if (auth) await auth.signOut();
      window.location.replace('login.html');
    }
  };
})();
