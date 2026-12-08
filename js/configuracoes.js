
(function () {
  const { sanitizarNumero, mostrarToast } = window.CorteUtils || {};

  function preencherFormulario(cfg) {
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    setVal('cfgEspessuraPadrao', cfg.espessuraPadraoMm);
    setVal('cfgSerraKerf', cfg.serraKerfMm);
    setVal('cfgRefilo', cfg.refiloMm);
    setVal('cfgCompChapa', cfg.comprimentoChapaPadraoMm);
    setVal('cfgLargChapa', cfg.larguraChapaPadraoMm);
    setVal('cfgSobraMinima', cfg.sobraMinimaMm);
  }

  window.initConfiguracoes = async function () {
    const firebaseHelper = window.CorteFirebase;
    if (!firebaseHelper) return;

    const cfgLocal = firebaseHelper.getConfigCache();
    preencherFormulario(cfgLocal);

    const perfil = firebaseHelper.getPerfilCache();
    if (firebaseHelper.db && perfil?.empresaId) {
      try {
        const snap = await firebaseHelper.db.collection('configuracoes').doc(perfil.empresaId).get();
        if (snap.exists) {
          const dados = { ...firebaseHelper.CONFIG_PADRAO, ...snap.data() };
          firebaseHelper.salvarConfigCache(dados);
          preencherFormulario(dados);
        }
      } catch (e) {}
    }

    const form = document.getElementById('formConfiguracoesGerais');
    if (form && !form.dataset.bound) {
      form.dataset.bound = 'true';
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const novaCfg = {
          espessuraPadraoMm: sanitizarNumero(document.getElementById('cfgEspessuraPadrao')?.value, 15, 1, 100),
          serraKerfMm: sanitizarNumero(document.getElementById('cfgSerraKerf')?.value, 3.5, 0, 20),
          refiloMm: sanitizarNumero(document.getElementById('cfgRefilo')?.value, 5, 0, 100),
          comprimentoChapaPadraoMm: sanitizarNumero(document.getElementById('cfgCompChapa')?.value, 2750, 100, 6000),
          larguraChapaPadraoMm: sanitizarNumero(document.getElementById('cfgLargChapa')?.value, 1850, 100, 6000),
          sobraMinimaMm: sanitizarNumero(document.getElementById('cfgSobraMinima')?.value, 300, 50, 2000)
        };

        firebaseHelper.salvarConfigCache(novaCfg);

        const btn = document.getElementById('btnSalvarConfig');
        try {
          if (btn) btn.disabled = true;
          if (firebaseHelper.db && perfil?.empresaId) {
            await firebaseHelper.db
              .collection('configuracoes')
              .doc(perfil.empresaId)
              .set(
                {
                  ...novaCfg,
                  atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
                },
                { merge: true }
              );
          }
          mostrarToast('Configurações salvas.', 'success');
        } catch (err) {
          mostrarToast('Salvo localmente, mas houve falha ao sincronizar na nuvem.', 'warning');
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }
  };
})();
