(function () {
  const { escaparHTML, mostrarToast } = window.CorteUtils || {};
  let planosCache = [];

  function renderizarTabelaHistorico(filtro = '') {
    const tbody = document.getElementById('tabelaHistoricoBody');
    if (!tbody) return;

    const termo = filtro.trim().toLowerCase();
    const filtrados = planosCache.filter(
      (p) =>
        String(p.titulo || '').toLowerCase().includes(termo) ||
        String(p.resumoMateriais || '').toLowerCase().includes(termo)
    );

    if (filtrados.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5">Nenhum plano encontrado no histórico.</td></tr>';
      return;
    }

    tbody.innerHTML = filtrados
      .map(
        (p) => `
        <tr>
          <td><strong>${escaparHTML(p.titulo)}</strong></td>
          <td>${escaparHTML(p.resumoMateriais || '-')}</td>
          <td>${escaparHTML(p.totalChapas)}</td>
          <td>${escaparHTML(p.aproveitamentoMedio)}%</td>
          <td class="actions-cell">
            <button type="button" class="btn-secondary btn-sm" data-abrir-plano="${escaparHTML(p.id)}">Abrir</button>
            <button type="button" class="btn-secondary btn-sm" data-ptx-plano="${escaparHTML(p.id)}">.PTX</button>
            <button type="button" class="btn-secondary btn-sm" data-excluir-plano="${escaparHTML(p.id)}">Excluir</button>
          </td>
        </tr>
      `
      )
      .join('');
  }

  window.initHistorico = function () {
    const perfil = window.CorteFirebase?.getPerfilCache();
    const db = window.CorteFirebase?.db;

    if (db && perfil?.empresaId) {
      const unsubscribe = db
        .collection('historico_planos')
        .where('empresaId', '==', perfil.empresaId)
        .onSnapshot(
          (snap) => {
            planosCache = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            const busca = document.getElementById('buscaHistoricoInput')?.value || '';
            renderizarTabelaHistorico(busca);
          },
          () => {
            mostrarToast('Erro ao carregar histórico.', 'error');
          }
        );
      if (window.CorteRouter) window.CorteRouter.registrarListener(unsubscribe);
    }

    const inputBusca = document.getElementById('buscaHistoricoInput');
    if (inputBusca && !inputBusca.dataset.bound) {
      inputBusca.dataset.bound = 'true';
      inputBusca.addEventListener('input', (e) => renderizarTabelaHistorico(e.target.value));
    }

    const tbody = document.getElementById('tabelaHistoricoBody');
    if (tbody && !tbody.dataset.bound) {
      tbody.dataset.bound = 'true';
      tbody.addEventListener('click', async (e) => {
        const btnAbrir = e.target.closest('[data-abrir-plano]');
        if (btnAbrir) {
          const item = planosCache.find((p) => p.id === btnAbrir.getAttribute('data-abrir-plano'));
          if (item?.payloadPlano) {
            try {
              window.__planoReabertoHistorico = JSON.parse(item.payloadPlano);
              window.CorteRouter.navegarPara('plano-corte');
            } catch (err) {
              mostrarToast('Dados do plano corrompidos.', 'error');
            }
          }
          return;
        }

        const btnPtx = e.target.closest('[data-ptx-plano]');
        if (btnPtx) {
          const item = planosCache.find((p) => p.id === btnPtx.getAttribute('data-ptx-plano'));
          if (item?.payloadPlano) {
            try {
              const planoObj = JSON.parse(item.payloadPlano);
              window.CorteArquivos.baixarArquivoPTX(planoObj, item.titulo || 'plano-corte');
            } catch (err) {
              mostrarToast('Erro ao gerar arquivo .PTX.', 'error');
            }
          }
          return;
        }

        const btnDel = e.target.closest('[data-excluir-plano]');
        if (btnDel && db) {
          const id = btnDel.getAttribute('data-excluir-plano');
          try {
            await db.collection('historico_planos').doc(id).delete();
            mostrarToast('Registro removido do histórico.', 'success');
          } catch (err) {
            mostrarToast('Erro ao excluir registro.', 'error');
          }
        }
      });
    }
  };
})();

