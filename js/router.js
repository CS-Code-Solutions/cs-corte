(function () {
  const ROTAS_VALIDAS = ['plano-corte', 'materiais', 'configuracoes', 'historico'];
  const listenersAtivos = [];
  let rotaAtual = 'plano-corte';
  let carregandoRota = false;

  function registrarListener(fn) {
    if (typeof fn === 'function') {
      listenersAtivos.push(fn);
    }
  }

  function limparListeners() {
    while (listenersAtivos.length > 0) {
      const unsubscribe = listenersAtivos.pop();
      try {
        unsubscribe();
      } catch (e) {}
    }
  }

  function sincronizarAbas(rota) {
    const botoes = document.querySelectorAll('.nav-tab[data-route]');
    botoes.forEach((btn) => {
      const ativa = btn.getAttribute('data-route') === rota;
      btn.classList.toggle('is-active', ativa);
      if (ativa) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });
  }

  function dispararInitDaRota(rota) {
    const mapa = {
      'plano-corte': window.initPlanoCorte,
      materiais: window.initMateriais,
      configuracoes: window.initConfiguracoes,
      historico: window.initHistorico
    };
    const fn = mapa[rota];
    if (typeof fn === 'function') {
      try {
        fn();
      } catch (err) {
        console.error(`Erro ao iniciar módulo ${rota}:`, err);
      }
    }
  }

  async function navegarPara(rotaSolicitada) {
    const rota = ROTAS_VALIDAS.includes(rotaSolicitada) ? rotaSolicitada : 'plano-corte';
    const container = document.getElementById('app-content');
    if (!container || carregandoRota) return;

    carregandoRota = true;
    limparListeners();
    rotaAtual = rota;
    sincronizarAbas(rota);

    const utils = window.CorteUtils || {};
    if (typeof utils.renderSkeletonLinhas === 'function') {
      container.innerHTML = `<div class="card-panel">${utils.renderSkeletonLinhas(3)}</div>`;
    }

    try {
      const resp = await fetch(`pages/${rota}.html?v=7`, { cache: 'no-store' });
      if (!resp.ok) {
        throw new Error(`Arquivo pages/${rota}.html não encontrado (${resp.status}).`);
      }
      const htmlFragmento = await resp.text();
      container.innerHTML = htmlFragmento;
      if (typeof utils.atualizarIcones === 'function') {
        utils.atualizarIcones();
      }
      dispararInitDaRota(rota);
    } catch (err) {
      const msg = utils.escaparHTML ? utils.escaparHTML(err.message) : err.message;
      container.innerHTML = `
        <div class="card-panel">
          <h2>Não foi possível abrir a aba</h2>
          <p>${msg}</p>
          <button type="button" class="btn-secondary" id="btnTentarNovamenteRota">Tentar novamente</button>
        </div>
      `;
      const btnRetry = document.getElementById('btnTentarNovamenteRota');
      if (btnRetry) {
        btnRetry.addEventListener('click', () => {
          carregandoRota = false;
          navegarPara(rota);
        });
      }
      if (typeof utils.mostrarToast === 'function') {
        utils.mostrarToast('Erro ao carregar tela.', 'error');
      }
    } finally {
      carregandoRota = false;
    }
  }

  function inicializarEventosNavegacao() {
    document.addEventListener('click', (event) => {
      const targetBtn = event.target.closest('.nav-tab[data-route]');
      if (!targetBtn) return;
      const rota = targetBtn.getAttribute('data-route');
      if (rota && rota !== rotaAtual) {
        navegarPara(rota);
      }
    });
  }

  function inicializarFallbackLogoCabecalho() {
    const headerLogoImg = document.getElementById('headerLogoImg');
    const brandLogoWrap = headerLogoImg ? headerLogoImg.closest('.brand-logo-wrap') : null;
    if (!headerLogoImg || !brandLogoWrap) return;

    const ativarFallback = () => brandLogoWrap.classList.add('is-fallback');
    headerLogoImg.addEventListener('error', ativarFallback);

    if (headerLogoImg.complete && headerLogoImg.naturalWidth === 0) {
      ativarFallback();
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    inicializarFallbackLogoCabecalho();
    inicializarEventosNavegacao();
    if (window.AntiFlicker && typeof window.AntiFlicker.reveal === 'function') {
      window.AntiFlicker.reveal();
    }
    navegarPara(rotaAtual);
  });

  window.CorteRouter = {
    navegarPara,
    registrarListener,
    limparListeners,
    getRotaAtual: () => rotaAtual
  };
})();
