
(function () {
  // Substitua pelos dados públicos do seu Web App no Console do Firebase
  const firebaseConfig = {
    apiKey: 'SUA_API_KEY_PUBLICA_FIREBASE',
    authDomain: 'seu-projeto.firebaseapp.com',
    projectId: 'seu-projeto',
    storageBucket: 'seu-projeto.appspot.com',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:000000000000'
  };

  if (window.firebase && !firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
  }

  const auth = window.firebase ? firebase.auth() : null;
  const db = window.firebase ? firebase.firestore() : null;

  const CONFIG_PADRAO = {
    espessuraPadraoMm: 15,
    serraKerfMm: 3.5,
    refiloMm: 5,
    larguraChapaPadraoMm: 1850,
    comprimentoChapaPadraoMm: 2750,
    sobraMinimaMm: 300,
    respeitarVeioPorPadrao: true
  };

  function getPerfilCache() {
    try {
      const raw = localStorage.getItem('corte_perfil_ui');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function getConfigCache() {
    try {
      const raw = localStorage.getItem('corte_config_geral');
      return raw ? { ...CONFIG_PADRAO, ...JSON.parse(raw) } : { ...CONFIG_PADRAO };
    } catch (e) {
      return { ...CONFIG_PADRAO };
    }
  }

  function salvarConfigCache(cfg) {
    try {
      localStorage.setItem('corte_config_geral', JSON.stringify({ ...CONFIG_PADRAO, ...cfg }));
    } catch (e) {}
  }

  window.CorteFirebase = {
    auth,
    db,
    CONFIG_PADRAO,
    getPerfilCache,
    getConfigCache,
    salvarConfigCache
  };
})();
