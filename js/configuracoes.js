(function () {
  const { db } = window.CorteFirebase || {};
  const STORAGE_CFG_KEY = 'corte_config_serra_v1';

  const PADRAO = {
    espessuraPadraoMm: 15,
    serraKerfMm: 3.5,
    comprimentoChapaPadraoMm: 2750,
    larguraChapaPadraoMm: 1850,
    margemRefilo: 10
  };

  function notificar(msg, tipo = 'info') {
    if (window.CorteUtils && typeof window.CorteUtils.mostrarToast === 'function') {
      window.CorteUtils.mostrarToast(msg, tipo);
    }
  }

  function normalizarConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const espPadrao = Number(src.espessuraPadraoMm ?? src.espessuraChapa ?? PADRAO.espessuraPadraoMm);
    const serra = Number(src.serraKerfMm ?? src.espessuraSerra ?? PADRAO.serraKerfMm);
    const comp = Number(src.comprimentoChapaPadraoMm ?? src.comprimentoChapa ?? PADRAO.comprimentoChapaPadraoMm);
    const larg = Number(src.larguraChapaPadraoMm ?? src.larguraChapa ?? PADRAO.larguraChapaPadraoMm);
    const refilo = Number(src.margemRefilo ?? PADRAO.margemRefilo);

    return {
      espessuraPadraoMm: Number.isFinite(espPadrao) && espPadrao > 0 ? espPadrao : PADRAO.espessuraPadraoMm,
      serraKerfMm: Number.isFinite(serra) && serra > 0 ? serra : PADRAO.serraKerfMm,
      comprimentoChapaPadraoMm: Number.isFinite(comp) && comp >= 200 ? comp : PADRAO.comprimentoChapaPadraoMm,
      larguraChapaPadraoMm: Number.isFinite(larg) && larg >= 200 ? larg : PADRAO.larguraChapaPadraoMm,
      margemRefilo: Number.isFinite(refilo) && refilo >= 0 ? refilo : PADRAO.margemRefilo,
      // Aliases para compatibilidade com módulos anteriores
      espessuraSerra: Number.isFinite(serra) && serra > 0 ? serra : PADRAO.serraKerfMm,
      comprimentoChapa: Number.isFinite(comp) && comp >= 200 ? comp : PADRAO.comprimentoChapaPadraoMm,
      larguraChapa: Number.isFinite(larg) && larg >= 200 ? larg : PADRAO.larguraChapaPadraoMm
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
    return normalizarConfig(PADRAO);
  }

  async function obterConfiguracao() {
    const local = lerLocal();
    const perfil = window.CorteFirebase && window.CorteFirebase.getPerfilCache ? window.CorteFirebase.getPerfilCache() : null;
    if (!db || !perfil || !perfil.empresaId) return local;

    try {
      const doc = await db.collection('configuracoes').doc(perfil.empresaId).get();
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

    if (elSerra) elSerra.value = s.serraKerfMm;
    if (elComp) elComp.value = s.comprimentoChapaPadraoMm;
    if (elLarg) elLarg.value = s.larguraChapaPadraoMm;
    if (elRefilo) elRefilo.value = s.margemRefilo;
  }

  function initConfiguracoes() {
    const form = document.getElementById('formConfiguracoes');
    if (!form) return;

    preencherFormulario(lerLocal());
    obterConfiguracao().then(preencherFormulario);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const atual = lerLocal();
      const cfg = normalizarConfig({
        espessuraPadraoMm: atual.espessuraPadraoMm,
        serraKerfMm: document.getElementById('cfgEspessuraSerra')?.value,
        comprimentoChapaPadraoMm: document.getElementById('cfgComprimentoChapa')?.value,
        larguraChapaPadraoMm: document.getElementById('cfgLarguraChapa')?.value,
        margemRefilo: document.getElementById('cfgMargemRefilo')?.value
      });

      salvarLocal(cfg);
      const perfil = window.CorteFirebase && window.CorteFirebase.getPerfilCache ? window.CorteFirebase.getPerfilCache() : null;
      if (db && perfil && perfil.empresaId) {
        try {
          await db.collection('configuracoes').doc(perfil.empresaId).set(
            {
              espessuraPadraoMm: cfg.espessuraPadraoMm,
              serraKerfMm: cfg.serraKerfMm,
              larguraChapaPadraoMm: cfg.larguraChapaPadraoMm,
              comprimentoChapaPadraoMm: cfg.comprimentoChapaPadraoMm,
              margemRefilo: cfg.margemRefilo,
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
