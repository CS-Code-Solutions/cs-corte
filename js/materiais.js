(function () {
  const { auth, db } = window.CorteFirebase || {};
  const STORAGE_MATERIAIS_KEY = 'corte_materiais_local_v1';
  let listaMateriais = [];

  function notificar(msg, tipo = 'info') {
    if (window.CorteUtils && typeof window.CorteUtils.mostrarToast === 'function') {
      window.CorteUtils.mostrarToast(msg, tipo);
    }
  }

  function escapar(texto) {
    return window.CorteUtils && typeof window.CorteUtils.escaparHTML === 'function'
      ? window.CorteUtils.escaparHTML(texto)
      : String(texto ?? '');
  }

  function obterEmpresaId() {
    const perfil = window.CorteFirebase && typeof window.CorteFirebase.getPerfilCache === 'function'
      ? window.CorteFirebase.getPerfilCache()
      : null;
    if (perfil && perfil.empresaId) return perfil.empresaId;
    if (auth && auth.currentUser && auth.currentUser.uid) return auth.currentUser.uid;
    return 'local_default';
  }

  function lerMateriaisLocais() {
    try {
      const raw = localStorage.getItem(STORAGE_MATERIAIS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  }

  function salvarMateriaisLocais(lista) {
    try {
      localStorage.setItem(STORAGE_MATERIAIS_KEY, JSON.stringify(lista));
    } catch (e) {}
  }

  function normalizarMaterial(id, raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const esp = Number(src.espessuraMm ?? src.espessura ?? src.espessuraChapa ?? 15);
    const comp = Number(src.comprimentoChapaPadraoMm ?? src.comprimentoChapa ?? src.comprimento ?? 2750);
    const larg = Number(src.larguraChapaPadraoMm ?? src.larguraChapa ?? src.largura ?? 1850);
    const codigo = String(src.codigoMaterial ?? src.codigo ?? '').trim();

    return {
      id: String(id || src.id || `mat_${Date.now()}`),
      empresaId: src.empresaId || obterEmpresaId(),
      codigoMaterial: codigo,
      codigo,
      nome: String(src.nome || src.material || '').trim(),
      espessuraMm: Number.isFinite(esp) && esp > 0 ? esp : 15,
      espessura: Number.isFinite(esp) && esp > 0 ? esp : 15,
      comprimentoChapa: Number.isFinite(comp) && comp >= 200 ? comp : 2750,
      larguraChapa: Number.isFinite(larg) && larg >= 200 ? larg : 1850,
      ativo: src.ativo !== false
    };
  }

  function renderizarTabela() {
    const tbody = document.getElementById('tbodyMateriais');
    if (!tbody) return;

    const termo = String(document.getElementById('filtroMateriais')?.value || '')
      .trim()
      .toLowerCase();

    const filtrados = listaMateriais.filter((m) => {
      if (m.ativo === false) return false;
      if (!termo) return true;
      return (
        (m.codigoMaterial || m.codigo || '').toLowerCase().includes(termo) ||
        m.nome.toLowerCase().includes(termo)
      );
    });

    if (filtrados.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" class="empty-state">Nenhum material encontrado.</td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filtrados
      .map(
        (m) => `
        <tr>
          <td>${escapar(m.codigoMaterial || m.codigo || '—')}</td>
          <td><strong>${escapar(m.nome)}</strong></td>
          <td>${m.espessuraMm} mm</td>
          <td>${m.comprimentoChapa} × ${m.larguraChapa} mm</td>
          <td class="actions-cell">
            <button type="button" class="btn-secondary btn-sm" data-acao="editar" data-id="${escapar(m.id)}">Editar</button>
            <button type="button" class="btn-secondary btn-sm" data-acao="excluir" data-id="${escapar(m.id)}">Excluir</button>
          </td>
        </tr>
      `
      )
      .join('');
  }

  function limparFormulario() {
    const editId = document.getElementById('matEditId');
    const codigo = document.getElementById('matCodigo');
    const nome = document.getElementById('matNome');
    const esp = document.getElementById('matEspessura');
    const comp = document.getElementById('matComprimento');
    const larg = document.getElementById('matLargura');
    const btnSalvar = document.getElementById('btnSalvarMaterial');
    const btnCancelar = document.getElementById('btnCancelarEdicaoMaterial');

    if (editId) editId.value = '';
    if (codigo) codigo.value = '';
    if (nome) nome.value = '';
    if (esp) esp.value = '15';
    if (comp) comp.value = '2750';
    if (larg) larg.value = '1850';
    if (btnSalvar) btnSalvar.innerHTML = '<span>Cadastrar Material</span>';
    if (btnCancelar) btnCancelar.classList.add('hidden');
  }

  function preencherParaEdicao(mat) {
    const editId = document.getElementById('matEditId');
    const codigo = document.getElementById('matCodigo');
    const nome = document.getElementById('matNome');
    const esp = document.getElementById('matEspessura');
    const comp = document.getElementById('matComprimento');
    const larg = document.getElementById('matLargura');
    const btnSalvar = document.getElementById('btnSalvarMaterial');
    const btnCancelar = document.getElementById('btnCancelarEdicaoMaterial');

    if (editId) editId.value = mat.id;
    if (codigo) codigo.value = mat.codigoMaterial || mat.codigo || '';
    if (nome) nome.value = mat.nome;
    if (esp) esp.value = mat.espessuraMm;
    if (comp) comp.value = mat.comprimentoChapa;
    if (larg) larg.value = mat.larguraChapa;
    if (btnSalvar) btnSalvar.innerHTML = '<span>Salvar Alterações</span>';
    if (btnCancelar) btnCancelar.classList.remove('hidden');
  }

  async function carregarMateriais() {
    listaMateriais = lerMateriaisLocais().map((m) => normalizarMaterial(m.id, m));
    renderizarTabela();

    const empresaId = obterEmpresaId();
    if (!db || !empresaId || empresaId === 'local_default') return;

    try {
      const snap = await db
        .collection('materiais')
        .where('empresaId', '==', empresaId)
        .get();

      const remotos = snap.docs
        .map((doc) => normalizarMaterial(doc.id, doc.data()))
        .filter((m) => m.ativo !== false);

      if (remotos.length > 0 || listaMateriais.length === 0) {
        listaMateriais = remotos;
        salvarMateriaisLocais(listaMateriais);
        renderizarTabela();
      }
    } catch (err) {
      console.warn('Usando lista local de materiais:', err.message);
    }
  }

  async function salvarMaterial(e) {
    e.preventDefault();

    const btnSalvar = document.getElementById('btnSalvarMaterial');
    const editId = String(document.getElementById('matEditId')?.value || '').trim();
    const codigoMaterial = String(document.getElementById('matCodigo')?.value || '').trim();
    const nome = String(document.getElementById('matNome')?.value || '').trim();
    const espessuraMm = Number(document.getElementById('matEspessura')?.value || 0);
    const comprimentoChapa = Number(document.getElementById('matComprimento')?.value || 2750);
    const larguraChapa = Number(document.getElementById('matLargura')?.value || 1850);

    if (!nome) {
      notificar('Informe o nome do material.', 'warning');
      return;
    }
    if (!Number.isFinite(espessuraMm) || espessuraMm <= 0) {
      notificar('Informe uma espessura válida (mm).', 'warning');
      return;
    }

    const empresaId = obterEmpresaId();
    const firestorePayload = {
      empresaId,
      codigoMaterial,
      nome,
      espessuraMm,
      comprimentoChapaPadraoMm: Number.isFinite(comprimentoChapa) && comprimentoChapa >= 200 ? comprimentoChapa : 2750,
      larguraChapaPadraoMm: Number.isFinite(larguraChapa) && larguraChapa >= 200 ? larguraChapa : 1850,
      ativo: true
    };

    try {
      if (btnSalvar) btnSalvar.disabled = true;

      let idFinal = editId || `local_${Date.now()}`;
      let sincronizadoNuvem = false;

      if (db && empresaId && empresaId !== 'local_default') {
        try {
          if (editId && !editId.startsWith('local_')) {
            await db.collection('materiais').doc(editId).set(
              {
                ...firestorePayload,
                atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
              },
              { merge: true }
            );
            idFinal = editId;
          } else {
            const docRef = await db.collection('materiais').add({
              ...firestorePayload,
              criadoEm: firebase.firestore.FieldValue.serverTimestamp()
            });
            idFinal = docRef.id;
          }
          sincronizadoNuvem = true;
        } catch (errFire) {
          console.warn('Falha ao gravar no Firestore, salvando localmente:', errFire.message);
        }
      }

      const itemSalvo = normalizarMaterial(idFinal, {
        ...firestorePayload,
        comprimentoChapa: firestorePayload.comprimentoChapaPadraoMm,
        larguraChapa: firestorePayload.larguraChapaPadraoMm
      });

      const idxExistente = listaMateriais.findIndex((m) => m.id === editId || m.id === idFinal);
      if (idxExistente >= 0) {
        listaMateriais[idxExistente] = itemSalvo;
      } else {
        listaMateriais.unshift(itemSalvo);
      }

      salvarMateriaisLocais(listaMateriais);
      renderizarTabela();
      limparFormulario();

      notificar(
        sincronizadoNuvem
          ? 'Material cadastrado com sucesso!'
          : 'Material salvo localmente (verifique regras do Firestore).',
        'success'
      );
    } catch (err) {
      console.error('Erro ao cadastrar material:', err);
      notificar(err.message || 'Erro ao cadastrar material.', 'error');
    } finally {
      if (btnSalvar) btnSalvar.disabled = false;
    }
  }

  async function excluirMaterial(id) {
    const empresaId = obterEmpresaId();
    listaMateriais = listaMateriais.filter((m) => m.id !== id);
    salvarMateriaisLocais(listaMateriais);
    renderizarTabela();

    if (db && empresaId && empresaId !== 'local_default' && !id.startsWith('local_')) {
      try {
        await db.collection('materiais').doc(id).delete();
      } catch (err) {
        console.warn('Erro ao remover material na nuvem:', err.message);
      }
    }
    notificar('Material removido.', 'info');
  }

  function initMateriais() {
    const form = document.getElementById('formMaterial');
    const filtro = document.getElementById('filtroMateriais');
    const tbody = document.getElementById('tbodyMateriais');
    const btnCancelar = document.getElementById('btnCancelarEdicaoMaterial');

    if (form && !form.dataset.bound) {
      form.dataset.bound = 'true';
      form.addEventListener('submit', salvarMaterial);
    }

    if (filtro && !filtro.dataset.bound) {
      filtro.dataset.bound = 'true';
      filtro.addEventListener('input', renderizarTabela);
    }

    if (btnCancelar && !btnCancelar.dataset.bound) {
      btnCancelar.dataset.bound = 'true';
      btnCancelar.addEventListener('click', limparFormulario);
    }

    if (tbody && !tbody.dataset.bound) {
      tbody.dataset.bound = 'true';
      tbody.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-acao]');
        if (!btn) return;
        const acao = btn.getAttribute('data-acao');
        const id = btn.getAttribute('data-id');
        const mat = listaMateriais.find((m) => m.id === id);
        if (!mat) return;

        if (acao === 'editar') {
          preencherParaEdicao(mat);
        } else if (acao === 'excluir') {
          excluirMaterial(id);
        }
      });
    }

    carregarMateriais();
  }

  window.initMateriais = initMateriais;
  window.CorteMateriais = {
    obterLista: () => {
      if (listaMateriais.length > 0) return listaMateriais;
      return lerMateriaisLocais().map((m) => normalizarMaterial(m.id, m));
    }
  };
})();
