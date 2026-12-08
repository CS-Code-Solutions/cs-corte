
(function () {
  const ROTAS_VALIDAS = ['plano-corte', 'materiais', 'configuracoes', 'historico'];
  const listenersAtivos = [];
  let rotaAtual = 'plano-corte';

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
      fn();
    }
  }

  async function navegarPara(rotaSolicitada) {
    const rota = ROTAS_VALIDAS.includes(rotaSolicitada) ? rotaSolicitada : 'plano-corte';
    const container = document.getElementById('app-content');
    if (!container) return;

    limparListeners();
    rotaAtual = rota;
    sincronizarAbas(rota);

    container.innerHTML = `<div class="card-panel">${window.CorteUtils.renderSkeletonLinhas(4)}</div>`;

    try {
      const resp = await fetch(`pages/${rota}.html?v=1`, { cache: 'no-store' });
      if (!resp.ok) {
        throw new Error(`Falha ao carregar ${rota} (${resp.status})`);
      }
      const htmlFragmento = await resp.text();
      container.innerHTML = htmlFragmento;
      window.CorteUtils.atualizarIcones();
      dispararInitDaRota(rota);
    } catch (err) {
      container.innerHTML = `
        <div class="card-panel">
          <h2>Não foi possível carregar a aba</h2>
          <p>${window.CorteUtils.escaparHTML(err.message || 'Erro de conexão.')}</p>
          <button type="button" class="btn-secondary" id="btnTentarNovamenteRota">Tentar novamente</button>
        </div>
      `;
      const btnRetry = document.getElementById('btnTentarNovamenteRota');
      if (btnRetry) {
        btnRetry.addEventListener('click', () => navegarPara(rota));
      }
      window.CorteUtils.mostrarToast('Erro ao carregar tela.', 'error');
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

  document.addEventListener('DOMContentLoaded', () => {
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
