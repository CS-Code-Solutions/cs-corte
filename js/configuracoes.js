(function () {
  const { db } = window.CorteFirebase || {};
  const STORAGE_CFG_KEY = 'corte_config_serra_v1';

  const PADRAO = {
    espessuraSerra: 3.5,
    comprimentoChapa: 2750,
    larguraChapa: 1850,
    margemRefilo: 10
  };

  function notificar(msg, tipo = 'info') {
    if (window.CorteUtils && typeof window.CorteUtils.mostrarToast === 'function') {
      window.CorteUtils.mostrarToast(msg, tipo);
    }
  }

  function normalizarConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      espessuraSerra: Number(src.espessuraSerra) > 0 ? Number(src.espessuraSerra) : PADRAO.espessuraSerra,
      comprimentoChapa: Number(src.comprimentoChapa) >= 200 ? Number(src.comprimentoChapa) : PADRAO.comprimentoChapa,
      larguraChapa: Number(src.larguraChapa) >= 200 ? Number(src.larguraChapa) : PADRAO.larguraChapa,
      margemRefilo: Number(src.margemRefilo) >= 0 ? Number(src.margemRefilo) : PADRAO.margemRefilo
    };
  }

  function salvarLocal(cfg) {
    try {
      localStorage.setItem(STORAGE_CFG_KEY, JSON.stringify(normalizarConfig(cfg)));
    } catch (e) {}
  }

  function lerLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_CFG_KEY);
      if (raw) return normalizarConfig(JSON.parse(raw));
    } catch (e) {}
    return { ...PADRAO };
  }

  async function obterConfiguracao() {
    const local = lerLocal();
    const perfil = window.CorteFirebase && window.CorteFirebase.getPerfilCache ? window.CorteFirebase.getPerfilCache() : null;
    if (!db || !perfil || !perfil.empresaId) return local;

    try {
      const doc = await db.collection('configuracoes_corte').doc(perfil.empresaId).get();
      if (doc.exists) {
        const merged = normalizarConfig({ ...local, ...doc.data() });
        salvarLocal(merged);
        return merged;
      }
    } catch (e) {}
    return local;
  }

  function preencherFormulario(cfg) {
    const s = normalizarConfig(cfg);
    const elSerra = document.getElementById('cfgEspessuraSerra');
    const elComp = document.getElementById('cfgComprimentoChapa');
    const elLarg = document.getElementById('cfgLarguraChapa');
    const elRefilo = document.getElementById('cfgMargemRefilo');

    if (elSerra) elSerra.value = s.espessuraSerra;
    if (elComp) elComp.value = s.comprimentoChapa;
    if (elLarg) elLarg.value = s.larguraChapa;
    if (elRefilo) elRefilo.value = s.margemRefilo;
  }

  function initConfiguracoes() {
    const form = document.getElementById('formConfiguracoes');
    if (!form) return;

    preencherFormulario(lerLocal());
    obterConfiguracao().then(preencherFormulario);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cfg = normalizarConfig({
        espessuraSerra: document.getElementById('cfgEspessuraSerra')?.value,
        comprimentoChapa: document.getElementById('cfgComprimentoChapa')?.value,
        larguraChapa: document.getElementById('cfgLarguraChapa')?.value,
        margemRefilo: document.getElementById('cfgMargemRefilo')?.value
      });

      salvarLocal(cfg);
      const perfil = window.CorteFirebase && window.CorteFirebase.getPerfilCache ? window.CorteFirebase.getPerfilCache() : null;
      if (db && perfil && perfil.empresaId) {
        try {
          await db.collection('configuracoes_corte').doc(perfil.empresaId).set(
            {
              ...cfg,
              atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
            },
            { merge: true }
          );
        } catch (err) {
          console.warn('Configuração salva localmente; falha ao sincronizar nuvem:', err.message);
        }
      }
      notificar('Configurações da serra e chapa salvas.', 'success');
    });
  }

  window.initConfiguracoes = initConfiguracoes;
  window.CorteConfig = {
    PADRAO,
    obterConfiguracao,
    lerLocal,
    salvarLocal
  };
})();
