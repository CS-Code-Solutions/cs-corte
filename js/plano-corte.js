(function () {
  const { auth, db } = window.CorteFirebase || {};
  const STORAGE_MATERIAIS_KEY = 'corte_materiais_local_v1';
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

  function obterEmpresaId() {
    const perfil =
      window.CorteFirebase && typeof window.CorteFirebase.getPerfilCache === 'function'
        ? window.CorteFirebase.getPerfilCache()
        : null;
    if (perfil && perfil.empresaId) return perfil.empresaId;
    if (auth && auth.currentUser && auth.currentUser.uid) return auth.currentUser.uid;
    return '';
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

  function normalizarMaterial(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const esp = Number(src.espessuraMm ?? src.espessura ?? src.espessuraChapa ?? 0);
    const comp = Number(src.comprimentoChapaPadraoMm ?? src.comprimentoChapa ?? src.comprimento ?? 2750);
    const larg = Number(src.larguraChapaPadraoMm ?? src.larguraChapa ?? src.largura ?? 1850);
    return {
      id: String(src.id || ''),
      empresaId: String(src.empresaId || ''),
      codigoMaterial: String(src.codigoMaterial ?? src.codigo ?? '').trim(),
      nome: String(src.nome ?? src.material ?? '').trim(),
      espessuraMm: Number.isFinite(esp) && esp > 0 ? esp : 15,
      comprimentoChapaMm: Number.isFinite(comp) && comp >= 200 ? comp : 2750,
      larguraChapaMm: Number.isFinite(larg) && larg >= 200 ? larg : 1850,
      ativo: src.ativo !== false
    };
  }

  function buscarMaterialPorNome(nome) {
    const alvo = normalizarChave(nome);
    if (!alvo) return null;
    return materiaisCadastrados.find((m) => normalizarChave(m.nome) === alvo) || null;
  }

  function preencherSelectMateriais() {
    const select = document.getElementById('selectMaterialOtimizacao');
    if (!select) return;

    const valorAtual = select.value;
    select.innerHTML = '<option value="">Ajuste manual / Automático por linha</option>';

    materiaisCadastrados.forEach((mat) => {
      if (mat.ativo === false) return;
      const opt = document.createElement('option');
      opt.value = mat.id || mat.nome;
      opt.textContent = `${mat.nome} (${mat.espessuraMm} mm)`;
      opt.dataset.espessura = String(mat.espessuraMm);
      opt.dataset.comprimento = String(mat.comprimentoChapaMm);
      opt.dataset.largura = String(mat.larguraChapaMm);
      opt.dataset.nome = mat.nome;
      select.appendChild(opt);
    });

    if (valorAtual) {
      select.value = valorAtual;
    }
  }

  async function carregarMateriaisDisponiveis() {
    materiaisCadastrados = lerMateriaisLocais()
      .map(normalizarMaterial)
      .filter((m) => m.nome && m.ativo !== false);
    preencherSelectMateriais();

    const empresaId = obterEmpresaId();
    if (!db || !empresaId) return;

    try {
      const snap = await db
        .collection('materiais')
        .where('empresaId', '==', empresaId)
        .get();

      const remotos = snap.docs
        .map((doc) => normalizarMaterial({ id: doc.id, ...doc.data() }))
        .filter((m) => m.nome && m.ativo !== false);

      if (remotos.length > 0 || materiaisCadastrados.length === 0) {
        materiaisCadastrados = remotos;
        preencherSelectMateriais();
      }
    } catch (e) {}
  }

  async function obterConfiguracaoBase() {
    const padrao = {
      espessuraPadraoMm: 15,
      serraKerfMm: 3.5,
      comprimentoChapaPadraoMm: 2750,
      larguraChapaPadraoMm: 1850,
      margemRefilo: 10
    };

    if (window.CorteConfig && typeof window.CorteConfig.obterConfiguracao === 'function') {
      const cfg = await window.CorteConfig.obterConfiguracao();
      return {
        espessuraPadraoMm: Number(cfg.espessuraPadraoMm ?? cfg.espessuraChapa ?? padrao.espessuraPadraoMm),
        serraKerfMm: Number(cfg.serraKerfMm ?? cfg.espessuraSerra ?? padrao.serraKerfMm),
        comprimentoChapaPadraoMm: Number(cfg.comprimentoChapaPadraoMm ?? cfg.comprimentoChapa ?? padrao.comprimentoChapaPadraoMm),
        larguraChapaPadraoMm: Number(cfg.larguraChapaPadraoMm ?? cfg.larguraChapa ?? padrao.larguraChapaPadraoMm),
        margemRefilo: Number(cfg.margemRefilo ?? padrao.margemRefilo)
      };
    }

    const empresaId = obterEmpresaId();
    if (db && empresaId) {
      try {
        const doc = await db.collection('configuracoes').doc(empresaId).get();
        if (doc.exists) {
          const d = doc.data() || {};
          return {
            espessuraPadraoMm: Number(d.espessuraPadraoMm ?? padrao.espessuraPadraoMm),
            serraKerfMm: Number(d.serraKerfMm ?? padrao.serraKerfMm),
            comprimentoChapaPadraoMm: Number(d.comprimentoChapaPadraoMm ?? padrao.comprimentoChapaPadraoMm),
            larguraChapaPadraoMm: Number(d.larguraChapaPadraoMm ?? padrao.larguraChapaPadraoMm),
            margemRefilo: Number(d.margemRefilo ?? padrao.margemRefilo)
          };
        }
      } catch (e) {}
    }

    return padrao;
  }

  function obterEspessuraChapaAtiva(materialPeca) {
    const selectMat = document.getElementById('selectMaterialOtimizacao');
    const inputEsp = document.getElementById('espessuraChapaOtimizacao');

    if (selectMat && selectMat.value) {
      const opt = selectMat.options[selectMat.selectedIndex];
      const espOpt = Number(opt?.dataset?.espessura || 0);
      if (espOpt > 0) return espOpt;
    }

    const matEncontrado = buscarMaterialPorNome(materialPeca);
    if (matEncontrado && Number(matEncontrado.espessuraMm) > 0) {
      return Number(matEncontrado.espessuraMm);
    }

    const espInput = Number(inputEsp?.value || 0);
    return espInput > 0 ? espInput : 15;
  }

  function obterSentidoChapaAtivo() {
    const selectSentido = document.getElementById('sentidoChapaOtimizacao');
    return selectSentido && selectSentido.value === 'comprido' ? 'comprido' : 'padrao';
  }

  function atualizarBadgeResumo(cfgBase) {
    const badge = document.getElementById('badgeResumoConfig');
    const inputEsp = document.getElementById('espessuraChapaOtimizacao');
    if (!badge) return;
    const espChapa = Number(inputEsp?.value || cfgBase?.espessuraPadraoMm || 15);
    const espSerra = Number(cfgBase?.serraKerfMm ?? 3.5);
    const sentidoLabel = obterSentidoChapaAtivo() === 'comprido' ? 'Ao Comprido' : 'Padrão';
    badge.textContent = `Chapa: ${espChapa} mm | Serra: ${espSerra} mm | ${sentidoLabel}`;
  }

  function renderizarResumo(plano) {
    const container = document.getElementById('resumoPlanoContainer');
    if (!container) return;

    if (!plano || (!plano.chapas && (!plano.grupos || plano.grupos.length === 0))) {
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
        <strong class="stat-value">${Number(plano.aproveitamentoMedio || 0).toFixed(1)}%</strong>
      </div>
      <div class="stat-card">
        <span class="stat-label">Serra (Kerf)</span>
        <strong class="stat-value">${plano.configuracao?.serraKerfMm ?? 3.5} mm</strong>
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

    const htmlGrupos = plano.grupos
      .map((grupo) => {
        const cardsChapas = (grupo.chapas || [])
          .map((chapa, idx) => {
            const rects = (chapa.pecas || [])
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
                  <span class="badge-success">Aproveitamento: ${Number(chapa.aproveitamento || 0).toFixed(1)}%</span>
                </div>
                <div class="chapa-svg-wrapper">
                  <svg class="chapa-svg" viewBox="0 0 ${chapa.largura} ${chapa.comprimento}" role="img" aria-label="Mapa de corte da chapa ${idx + 1}">
                    <rect x="0" y="0" width="${chapa.largura}" height="${chapa.comprimento}" fill="#ffffff" stroke="#526071" stroke-width="6" />
                    ${rects}
                  </svg>
                </div>
              </div>
            `;
          })
          .join('');

        return `
          <div class="card-panel">
            <div class="material-group-header">
              <h2>${escapar(grupo.material)} — ${grupo.espessuraChapa} mm</h2>
              <span class="badge-info">${(grupo.chapas || []).length} chapa(s)</span>
            </div>
            ${cardsChapas}
          </div>
        `;
      })
      .join('');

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
      const cfgBase = await obterConfiguracaoBase();
      const sentidoChapa = obterSentidoChapaAtivo();
      const leitura = await window.CorteArquivos.lerArquivoPecas(arquivo);

      const pecasEnriquecidas = (leitura.pecasValidas || []).map((p) => ({
        ...p,
        espessuraChapa: obterEspessuraChapaAtiva(p.material)
      }));

      const titulo =
        document.getElementById('tituloProjetoCorte')?.value.trim() ||
        arquivo.name.replace(/\.[^.]+$/, '');

      const plano = window.CorteEngine.gerarPlanoCorte({
        titulo,
        pecas: pecasEnriquecidas,
        configuracao: {
          espessuraSerra: cfgBase.serraKerfMm,
          comprimentoChapa: cfgBase.comprimentoChapaPadraoMm,
          larguraChapa: cfgBase.larguraChapaPadraoMm,
          sentidoChapa,
          margemRefilo: cfgBase.margemRefilo
        }
      });

      plano.configuracao = {
        ...plano.configuracao,
        serraKerfMm: cfgBase.serraKerfMm,
        comprimentoChapaPadraoMm: cfgBase.comprimentoChapaPadraoMm,
        larguraChapaPadraoMm: cfgBase.larguraChapaPadraoMm,
        sentidoChapa
      };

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

    const empresaId = obterEmpresaId();
    const uid = auth && auth.currentUser ? auth.currentUser.uid : '';
    if (!db || !empresaId || !uid) {
      notificar('Sessão não autenticada para salvar no histórico.', 'error');
      return;
    }

    try {
      await db.collection('historico_planos').add({
        empresaId,
        criadoPorUid: uid,
        titulo: String(ultimoPlanoCalculado.titulo || 'Plano de Corte'),
        totalChapas: Number(ultimoPlanoCalculado.totalChapas || 0),
        totalPecasAlocadas: Number(ultimoPlanoCalculado.totalPecasAlocadas || 0),
        aproveitamentoMedio: Number(ultimoPlanoCalculado.aproveitamentoMedio || 0),
        configuracao: ultimoPlanoCalculado.configuracao || {},
        grupos: ultimoPlanoCalculado.grupos || [],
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
    const selectSentido = document.getElementById('sentidoChapaOtimizacao');

    if (btnCalc) btnCalc.addEventListener('click', executarCalculo);
    if (btnPtx) btnPtx.addEventListener('click', exportarPTX);
    if (btnHist) btnHist.addEventListener('click', salvarNoHistorico);

    if (selectMat) {
      selectMat.addEventListener('change', async () => {
        const opt = selectMat.options[selectMat.selectedIndex];
        const esp = Number(opt?.dataset?.espessura || 0);
        if (esp > 0 && inputEsp) {
          inputEsp.value = esp;
        }
        const cfgBase = await obterConfiguracaoBase();
        atualizarBadgeResumo(cfgBase);
      });
    }

    if (inputEsp) {
      inputEsp.addEventListener('input', async () => {
        const cfgBase = await obterConfiguracaoBase();
        atualizarBadgeResumo(cfgBase);
      });
    }

    if (selectSentido) {
      selectSentido.addEventListener('change', async () => {
        const cfgBase = await obterConfiguracaoBase();
        atualizarBadgeResumo(cfgBase);
      });
    }

    carregarMateriaisDisponiveis();
    obterConfiguracaoBase().then((cfgBase) => {
      if (inputEsp && (!inputEsp.value || Number(inputEsp.value) <= 0)) {
        inputEsp.value = cfgBase.espessuraPadraoMm || 15;
      }
      atualizarBadgeResumo(cfgBase);
    });
  }

  window.initPlanoCorte = initPlanoCorte;
})();
