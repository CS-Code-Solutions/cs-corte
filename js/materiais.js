
(function () {
  const { escaparHTML, sanitizarNumero, mostrarToast, atualizarIcones } = window.CorteUtils || {};
  let listaMateriaisCache = [];

  function renderizarTabelaMateriais(filtro = '') {
    const tbody = document.getElementById('tabelaMateriaisBody');
    if (!tbody) return;

    const termo = filtro.trim().toLowerCase();
    const filtrados = listaMateriaisCache.filter(
      (m) =>
        String(m.codigoMaterial || '').toLowerCase().includes(termo) ||
        String(m.nome || '').toLowerCase().includes(termo)
    );

    if (filtrados.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5">Nenhum material encontrado.</td></tr>';
      return;
    }

    tbody.innerHTML = filtrados
      .map(
        (m) => `
        <tr>
          <td><strong>${escaparHTML(m.codigoMaterial)}</strong></td>
          <td>${escaparHTML(m.nome)}</td>
          <td>${escaparHTML(m.espessuraMm)} mm</td>
          <td>${escaparHTML(m.comprimentoChapaMm)} x ${escaparHTML(m.larguraChapaMm)} mm</td>
          <td>
            <button type="button" class="btn-secondary btn-sm" data-excluir-mat="${escaparHTML(m.id)}">
              Excluir
            </button>
          </td>
        </tr>
      `
      )
      .join('');
    atualizarIcones();
  }

  window.initMateriais = function () {
    const perfil = window.CorteFirebase?.getPerfilCache();
    const db = window.CorteFirebase?.db;

    if (db && perfil?.empresaId) {
      const unsubscribe = db
        .collection('materiais')
        .where('empresaId', '==', perfil.empresaId)
        .onSnapshot(
          (snap) => {
            listaMateriaisCache = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            const busca = document.getElementById('buscaMaterialInput')?.value || '';
            renderizarTabelaMateriais(busca);
          },
          () => {
            mostrarToast('Erro ao carregar materiais.', 'error');
          }
        );
      if (window.CorteRouter) window.CorteRouter.registrarListener(unsubscribe);
    }

    const form = document.getElementById('formCadastroMaterial');
    if (form && !form.dataset.bound) {
      form.dataset.bound = 'true';
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!db || !perfil?.empresaId) {
          mostrarToast('Usuário não autenticado.', 'error');
          return;
        }

        const codigoMaterial = document.getElementById('matCodigo')?.value.trim().toUpperCase();
        const nome = document.getElementById('matNome')?.value.trim();
        const espessuraMm = sanitizarNumero(document.getElementById('matEspessura')?.value, 15, 0.5, 200);
        const comprimentoChapaMm = sanitizarNumero(document.getElementById('matCompChapa')?.value, 2750, 100, 10000);
        const larguraChapaMm = sanitizarNumero(document.getElementById('matLargChapa')?.value, 1850, 100, 10000);

        if (!codigoMaterial || !nome) {
          mostrarToast('Preencha código e nome do material.', 'warning');
          return;
        }

        const duplicado = listaMateriaisCache.some(
          (m) => String(m.codigoMaterial || '').toUpperCase() === codigoMaterial
        );
        if (duplicado) {
          mostrarToast('Já existe um material com esse código.', 'warning');
          return;
        }

        const btn = document.getElementById('btnSalvarMaterial');
        try {
          if (btn) btn.disabled = true;
          await db.collection('materiais').add({
            empresaId: perfil.empresaId,
            codigoMaterial,
            nome,
            espessuraMm,
            comprimentoChapaMm,
            larguraChapaMm,
            criadoEm: firebase.firestore.FieldValue.serverTimestamp()
          });
          form.reset();
          document.getElementById('matEspessura').value = '15';
          document.getElementById('matCompChapa').value = '2750';
          document.getElementById('matLargChapa').value = '1850';
          mostrarToast('Material cadastrado.', 'success');
        } catch (err) {
          mostrarToast('Erro ao salvar material.', 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }

    const inputBusca = document.getElementById('buscaMaterialInput');
    if (inputBusca && !inputBusca.dataset.bound) {
      inputBusca.dataset.bound = 'true';
      inputBusca.addEventListener('input', (e) => {
        renderizarTabelaMateriais(e.target.value);
      });
    }

    const tbody = document.getElementById('tabelaMateriaisBody');
    if (tbody && !tbody.dataset.bound) {
      tbody.dataset.bound = 'true';
      tbody.addEventListener('click', async (e) => {
        const btnDel = e.target.closest('[data-excluir-mat]');
        if (!btnDel || !db) return;
        const id = btnDel.getAttribute('data-excluir-mat');
        try {
          await db.collection('materiais').doc(id).delete();
          mostrarToast('Material removido.', 'success');
        } catch (err) {
          mostrarToast('Não foi possível excluir o material.', 'error');
        }
      });
    }
  };
})();
