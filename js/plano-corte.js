(function () {
  const { db } = window.CorteFirebase || {};
  let ultimoPlanoCalculado = null;
  let materiaisCadastrados = [];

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

  function normalizarChave(str) {
    return String(str || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function buscarMaterialPorNome(nome) {
    const alvo = normalizarChave(nome);
    if (!alvo) return null;
    return materiaisCadastrados.find((m) => normalizarChave(m.nome) === alvo) || null;
  }

  async function carregarMateriaisDisponiveis() {
    const perfil = window.CorteFirebase && window.CorteFirebase.getPerfilCache ? window.CorteFirebase.getPerfilCache() : null;
    const select = document.getElementById('selectMaterialOtimizacao');
    if (!db || !perfil || !perfil.empresaId) return;

    try {
      const snap = await db
        .collection('materiais')
        .where('empresaId', '==', perfil.empresaId)
        .get();

      materiaisCadastrados = snap.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }))
        .filter((m) => m.ativo !== false);

      if (select) {
        const valorAtual = select.value;
        select.innerHTML = '<option value="">Ajuste manual / Automático por linha</option>';
        materiaisCadastrados.forEach((mat) => {
          const opt = document.createElement('option');
          opt.value = mat.id;
          const esp = Number(mat.espessura || mat.espessuraChapa || 0);
          opt.textContent = esp > 0 ? `${mat.nome} (${esp} mm)` : mat.nome;
          opt.dataset.espessura = esp > 0 ? String(esp) : '';
          opt.dataset.nome = mat.nome || '';
          select.appendChild(opt);
        });
        if (valorAtual) select.value = valorAtual;
      }
    } catch (e) {}
  }

  function obterEspessuraChapaAtiva(materialPeca) {
    const inputEsp = document.getElementById('espessuraChapaOtimizacao');
    const selectMat = document.getElementById('selectMaterialOtimizacao');

    if (selectMat && selectMat.value) {
      const opt = selectMat.options[selectMat.selectedIndex];
      const espOpt = Number(opt?.dataset?.espessura || 0);
      if (espOpt > 0) return espOpt;
    }

    const matEncontrado = buscarMaterialPorNome(materialPeca);
    if (matEncontrado) {
      const espMat = Number(matEncontrado.espessura || matEncontrado.espessuraChapa || 0);
      if (espMat > 0) return espMat;
    }

    const espInput = Number(inputEsp?.value || 0);
    return espInput > 0 ? espInput : 15;
  }

  function atualizarBadgeResumo(cfgBase) {
    const badge = document.getElementById('badgeResumoConfig');
    const inputEsp = document.getElementById('espessuraChapaOtimizacao');
    if (!badge) return;
    const espChapa = Number(inputEsp?.value || 15);
    const espSerra = Number(cfgBase?.espessuraSerra || 3.5);
    badge.textContent = `Chapa: ${espChapa} mm | Serra: ${espSerra} mm`;
  }

  function renderizarResumo(plano) {
    const container = document.getElementById('resumoPlanoContainer');
    if (!container) return;

    if (!plano || !plano.chapas || plano.chapas.length === 0) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }

    container.classList.remove('hidden');
    container.innerHTML = `
      <div class="stat-card">
        <span class="stat-label">Total de Chapas</span>
        <strong class="stat-value">${plano.totalChapas}</strong>
      </div>
      <div class="stat-card">
        <span class="stat-label">Peças Alocadas</span>
        <strong class="stat-value">${plano.totalPecasAlocadas}</strong>
      </div>
      <div class="stat-card">
        <span class="stat-label">Aproveitamento Médio</span>
        <strong class="stat-value">${plano.aproveitamentoMedio.toFixed(1)}%</strong>
      </div>
      <div class="stat-card">
        <span class="stat-label">Serra (Kerf)</span>
        <strong class="stat-value">${plano.configuracao.espessuraSerra} mm</strong>
      </div>
    `;
  }

  function renderizarAlertas(pecasInvalidas) {
    const box = document.getElementById('alertaPecasInvalidas');
    if (!box) return;
    if (!pecasInvalidas || pecasInvalidas.length === 0) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    const itens = pecasInvalidas
      .slice(0, 10)
      .map((p) => `<li><strong>${escapar(p.id || 'Peça')}</strong>: ${escapar(p.motivo)}</li>`)
      .join('');

    box.classList.remove('hidden');
    box.innerHTML = `
      <strong>Atenção (${pecasInvalidas.length} peça(s) ignorada(s)):</strong>
      <ul>${itens}</ul>
    `;
  }

  function renderizarChapas(plano) {
    const container = document.getElementById('previewChapasContainer');
    if (!container) return;

    if (!plano || !plano.grupos || plano.grupos.length === 0) {
      container.innerHTML = `
        <div class="card-panel empty-state">
          <p>Nenhuma peça válida encontrada para gerar o plano de corte.</p>
        </div>
      `;
      return;
    }

    const htmlGrupos = plano.grupos.map((grupo) => {
      const cardsChapas = grupo.chapas.map((chapa, idx) => {
        const rects = chapa.pecas
          .map((peca) => {
            const fill = peca.rotacionada ? '#dbeafe' : '#e0e7ff';
            const stroke = '#1e40af';
            return `
              <g>
                <rect x="${peca.x}" y="${peca.y}" width="${peca.largura}" height="${peca.comprimento}" fill="${fill}" stroke="${stroke}" stroke-width="4" />
                <text x="${peca.x + peca.largura / 2}" y="${peca.y + peca.comprimento / 2}" text-anchor="middle" dominant-baseline="middle" font-size="48" fill="#141b24" font-family="sans-serif">${escapar(peca.id)}</text>
              </g>
            `;
          })
          .join('');

        return `
          <div class="chapa-card">
            <div class="chapa-card-meta">
              <span><strong>Chapa ${idx + 1}</strong> — ${chapa.largura} × ${chapa.comprimento} mm | Espessura: <strong>${chapa.espessuraChapa} mm</strong></span>
              <span class="badge-success">Aproveitamento: ${chapa.aproveitamento.toFixed(1)}%</span>
            </div>
            <div class="chapa-svg-wrapper">
              <svg class="chapa-svg" viewBox="0 0 ${chapa.largura} ${chapa.comprimento}" role="img" aria-label="Mapa de corte da chapa ${idx + 1}">
                <rect x="0" y="0" width="${chapa.largura}" height="${chapa.comprimento}" fill="#ffffff" stroke="#526071" stroke-width="6" />
                ${rects}
              </svg>
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="card-panel">
          <div class="material-group-header">
            <h2>${escapar(grupo.material)} — ${grupo.espessuraChapa} mm</h2>
            <span class="badge-info">${grupo.chapas.length} chapa(s)</span>
          </div>
          ${cardsChapas}
        </div>
      `;
    }).join('');

    container.innerHTML = htmlGrupos;
  }

  async function executarCalculo() {
    const inputArquivo = document.getElementById('inputArquivoPecas');
    const arquivo = inputArquivo && inputArquivo.files ? inputArquivo.files[0] : null;

    if (!arquivo) {
      notificar('Selecione um arquivo .CSV, .XLS ou .XLSX com as peças.', 'warning');
      return;
    }

    if (!window.CorteArquivos || typeof window.CorteArquivos.lerArquivoPecas !== 'function') {
      notificar('Leitor de planilhas indisponível.', 'error');
      return;
    }

    if (!window.CorteEngine || typeof window.CorteEngine.gerarPlanoCorte !== 'function') {
      notificar('Motor de otimização indisponível.', 'error');
      return;
    }

    try {
      const cfgBase = window.CorteConfig && typeof window.CorteConfig.obterConfiguracao === 'function'
        ? await window.CorteConfig.obterConfiguracao()
        : { espessuraSerra: 3.5, comprimentoChapa: 2750, larguraChapa: 1850, margemRefilo: 10 };

      const leitura = await window.CorteArquivos.lerArquivoPecas(arquivo);
      const pecasEnriquecidas = (leitura.pecasValidas || []).map((p) => ({
        ...p,
        espessuraChapa: obterEspessuraChapaAtiva(p.material)
      }));

      const titulo = document.getElementById('tituloProjetoCorte')?.value.trim() || arquivo.name.replace(/\.[^.]+$/, '');
      const plano = window.CorteEngine.gerarPlanoCorte({
        titulo,
        pecas: pecasEnriquecidas,
        configuracao: cfgBase
      });

      ultimoPlanoCalculado = plano;
      renderizarAlertas(leitura.pecasInvalidas || []);
      renderizarResumo(plano);
      renderizarChapas(plano);

      const temChapas = plano && plano.totalChapas > 0;
      const btnPtx = document.getElementById('btnExportarPTX');
      const btnHist = document.getElementById('btnSalvarHistorico');
      if (btnPtx) btnPtx.disabled = !temChapas;
      if (btnHist) btnHist.disabled = !temChapas;

      if (temChapas) {
        notificar('Plano de corte calculado com sucesso.', 'success');
      } else {
        notificar('Nenhuma peça válida para calcular.', 'warning');
      }
    } catch (err) {
      console.error('Erro ao calcular plano:', err);
      notificar(err.message || 'Falha ao processar o arquivo.', 'error');
    }
  }

  function exportarPTX() {
    if (!ultimoPlanoCalculado || !ultimoPlanoCalculado.totalChapas) {
      notificar('Calcule um plano antes de exportar .PTX.', 'warning');
      return;
    }
    if (window.CorteArquivos && typeof window.CorteArquivos.baixarArquivoPTX === 'function') {
      window.CorteArquivos.baixarArquivoPTX(ultimoPlanoCalculado);
      notificar('Arquivo .PTX exportado.', 'success');
    }
  }

  async function salvarNoHistorico() {
    if (!ultimoPlanoCalculado || !ultimoPlanoCalculado.totalChapas) {
      notificar('Calcule um plano antes de salvar no histórico.', 'warning');
      return;
    }
    const perfil = window.CorteFirebase && window.CorteFirebase.getPerfilCache ? window.CorteFirebase.getPerfilCache() : null;
    if (!db || !perfil || !perfil.empresaId) {
      notificar('Sessão não autenticada para salvar no histórico.', 'error');
      return;
    }

    try {
      await db.collection('planos_corte').add({
        empresaId: perfil.empresaId,
        criadoPorUid: perfil.uid,
        criadoPorNome: perfil.nome,
        titulo: ultimoPlanoCalculado.titulo,
        totalChapas: ultimoPlanoCalculado.totalChapas,
        totalPecasAlocadas: ultimoPlanoCalculado.totalPecasAlocadas,
        aproveitamentoMedio: ultimoPlanoCalculado.aproveitamentoMedio,
        configuracao: ultimoPlanoCalculado.configuracao,
        grupos: ultimoPlanoCalculado.grupos,
        criadoEm: firebase.firestore.FieldValue.serverTimestamp()
      });
      notificar('Plano salvo no histórico.', 'success');
    } catch (err) {
      console.error('Erro ao salvar histórico:', err);
      notificar('Falha ao salvar no histórico.', 'error');
    }
  }

  function initPlanoCorte() {
    ultimoPlanoCalculado = null;
    const btnCalc = document.getElementById('btnCalcularPlano');
    const btnPtx = document.getElementById('btnExportarPTX');
    const btnHist = document.getElementById('btnSalvarHistorico');
    const selectMat = document.getElementById('selectMaterialOtimizacao');
    const inputEsp = document.getElementById('espessuraChapaOtimizacao');

    if (btnCalc) btnCalc.addEventListener('click', executarCalculo);
    if (btnPtx) btnPtx.addEventListener('click', exportarPTX);
    if (btnHist) btnHist.addEventListener('click', salvarNoHistorico);

    if (selectMat) {
      selectMat.addEventListener('change', () => {
        const opt = selectMat.options[selectMat.selectedIndex];
        const esp = Number(opt?.dataset?.espessura || 0);
        if (esp > 0 && inputEsp) {
          inputEsp.value = esp;
        }
        if (window.CorteConfig && typeof window.CorteConfig.obterConfiguracao === 'function') {
          window.CorteConfig.obterConfiguracao().then(atualizarBadgeResumo);
        }
      });
    }

    if (inputEsp) {
      inputEsp.addEventListener('input', () => {
        if (window.CorteConfig && typeof window.CorteConfig.obterConfiguracao === 'function') {
          window.CorteConfig.obterConfiguracao().then(atualizarBadgeResumo);
        }
      });
    }

    carregarMateriaisDisponiveis();
    if (window.CorteConfig && typeof window.CorteConfig.obterConfiguracao === 'function') {
      window.CorteConfig.obterConfiguracao().then(atualizarBadgeResumo);
    }
  }

  window.initPlanoCorte = initPlanoCorte;
})();
