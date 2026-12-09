(function () {
  const { auth, db } = window.CorteFirebase || {};
  const STORAGE_MATERIAIS_KEY = 'corte_materiais_local_v1';

  const PALETA_CORES = [
    { fill: '#dbeafe', stroke: '#1d4ed8', dot: '#2563eb' }, // Azul
    { fill: '#dcfce7', stroke: '#15803d', dot: '#16a34a' }, // Verde
    { fill: '#fce7f3', stroke: '#be185d', dot: '#db2777' }, // Rosa
    { fill: '#f3e8ff', stroke: '#7e22ce', dot: '#9333ea' }, // Roxo
    { fill: '#ffedd5', stroke: '#c2410c', dot: '#ea580c' }, // Laranja
    { fill: '#cffafe', stroke: '#0e7490', dot: '#0891b2' }, // Ciano
    { fill: '#fef9c3', stroke: '#a16207', dot: '#ca8a04' }, // Amarelo
    { fill: '#e0e7ff', stroke: '#4338ca', dot: '#4f46e5' }  // Índigo
  ];

  let ultimoPlanoCalculado = null;
  let indiceAlternativaAtual = 0;
  let materiaisCadastrados = [];
  let loteArquivos = [];
  let mapaMetaPecas = new Map();
  let mapaCoresChave = new Map();
  let timerRecalculo = null;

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

  function obterCorPorChave(chaveBruta) {
    const chave = normalizarChave(chaveBruta) || 'padrao';
    if (!mapaCoresChave.has(chave)) {
      const idx = mapaCoresChave.size % PALETA_CORES.length;
      mapaCoresChave.set(chave, PALETA_CORES[idx]);
    }
    return mapaCoresChave.get(chave);
  }

  function obterChaveCorPeca(peca) {
    const meta = mapaMetaPecas.get(peca.id) || {};
    const op = String(peca.op || meta.op || '').trim();
    if (op) return `op:${op}`;
    const origem = String(peca.origem || meta.origem || '').trim();
    if (origem) return `arq:${origem}`;
    return 'padrao';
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

  function obterMaterialConsolidadoAtivo(materialPeca) {
    const selectMat = document.getElementById('selectMaterialOtimizacao');
    if (selectMat && selectMat.value) {
      const opt = selectMat.options[selectMat.selectedIndex];
      const nomeOpt = String(opt?.dataset?.nome || '').trim();
      if (nomeOpt) return nomeOpt;
    }

    const limpa = String(materialPeca || '').trim();
    if (limpa) return limpa;

    return 'MDF';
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

  function obterSentidoVeioAtivo() {
    const selectVeio = document.getElementById('sentidoVeioOtimizacao');
    const val = selectVeio ? selectVeio.value : 'livre';
    if (val === 'planilha' || val === 'travado') return val;
    return 'livre';
  }

  function interpretarVeioPeca(peca, modoVeio) {
    if (modoVeio === 'travado') {
      return {
        respeitarVeio: true,
        permitirRotacao: false,
        orientacaoVeio: peca.orientacaoVeio || 'comprimento'
      };
    }

    if (modoVeio === 'planilha') {
      const bruto = normalizarChave(
        peca.veio ?? peca.grao ?? peca.sentidoVeio ?? peca.travarVeio ?? ''
      );
      const travadoNaPlanilha =
        peca.respeitarVeio === true ||
        peca.travarVeio === true ||
        ['sim', 's', 'true', '1', 'travado', 'fixo', 'veio', 'grao', 'comprimento', 'largura', 'v', 'h'].includes(bruto);

      const orientacaoVeio =
        bruto === 'largura' || bruto === 'h'
          ? 'largura'
          : peca.orientacaoVeio || 'comprimento';

      return {
        respeitarVeio: travadoNaPlanilha,
        permitirRotacao: !travadoNaPlanilha,
        orientacaoVeio
      };
    }

    return {
      respeitarVeio: false,
      permitirRotacao: true,
      orientacaoVeio: 'livre'
    };
  }

  function obterMultiplicadorAtivo() {
    const inputMult = document.getElementById('multiplicadorLoteOtimizacao');
    const val = parseInt(Number(inputMult?.value || 1), 10);
    return Number.isFinite(val) && val >= 1 ? Math.min(val, 500) : 1;
  }

  function atualizarEstadoBotoesAcao(habilitado) {
    const btnEtiquetas = document.getElementById('btnImprimirEtiquetas');
    const btnPtx = document.getElementById('btnExportarPTX');
    const btnHist = document.getElementById('btnSalvarHistorico');
    if (btnEtiquetas) btnEtiquetas.disabled = !habilitado;
    if (btnPtx) btnPtx.disabled = !habilitado;
    if (btnHist) btnHist.disabled = !habilitado;
  }

  function atualizarBadgeResumo(cfgBase) {
    const badge = document.getElementById('badgeResumoConfig');
    const inputEsp = document.getElementById('espessuraChapaOtimizacao');
    if (!badge) return;
    const espChapa = Number(inputEsp?.value || cfgBase?.espessuraPadraoMm || 15);
    const espSerra = Number(cfgBase?.serraKerfMm ?? 3.5);
    const sentidoLabel = obterSentidoChapaAtivo() === 'comprido' ? 'Ao Comprido' : 'Padrão';
    const modoVeio = obterSentidoVeioAtivo();
    const veioTag =
      modoVeio === 'travado'
        ? ' | Veio Travado'
        : modoVeio === 'planilha'
        ? ' | Veio p/ Planilha'
        : '';
    const mult = obterMultiplicadorAtivo();
    const multTag = mult > 1 ? ` | Conjunto ${mult}×` : '';
    const qtdArq = loteArquivos.length > 0 ? ` | ${loteArquivos.length} arq.` : '';
    badge.textContent = `Chapa: ${espChapa} mm | Serra: ${espSerra} mm | ${sentidoLabel}${veioTag}${multTag}${qtdArq}`;
  }

  function reconstruirMapaCores() {
    mapaCoresChave = new Map();
    mapaMetaPecas = new Map();

    loteArquivos.forEach((arq) => {
      (arq.pecasValidas || []).forEach((p) => {
        mapaMetaPecas.set(p.id, { origem: arq.nome, op: p.op || '' });
        if (p.op) {
          obterCorPorChave(`op:${p.op}`);
        } else {
          obterCorPorChave(`arq:${arq.nome}`);
        }
      });
    });
  }

  function renderizarListaArquivos() {
    const box = document.getElementById('listaArquivosCarregados');
    if (!box) return;

    if (!loteArquivos || loteArquivos.length === 0) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    const mult = obterMultiplicadorAtivo();
    const totalPecasBase = loteArquivos.reduce((acc, a) => acc + a.totalPecas, 0);
    const totalPecasMultiplicado = totalPecasBase * mult;

    const chips = loteArquivos
      .map((a, idx) => {
        const cor = obterCorPorChave(`arq:${a.nome}`);
        const qtdExibida = mult > 1 ? `${a.totalPecas}×${mult} = ${a.totalPecas * mult} pç` : `${a.totalPecas} pç`;
        return `
        <span class="arquivo-chip">
          <span style="width:10px;height:10px;border-radius:999px;background:${cor.dot};border:1px solid ${cor.stroke};display:inline-block;"></span>
          <strong>${escapar(a.nome)}</strong> (${qtdExibida})
          <button type="button" class="chip-remove" data-remove-arq="${idx}" title="Remover arquivo" aria-label="Remover ${escapar(a.nome)}">×</button>
        </span>
      `;
      })
      .join('');

    const detalheMult =
      mult > 1
        ? `${totalPecasBase} peça(s) × ${mult} conjunto(s) = <strong>${totalPecasMultiplicado} peça(s)</strong>`
        : `${totalPecasBase} peça(s) consolidadas na mesma configuração de chapa`;

    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="arquivos-lote-header">
        <span><strong>Arquivos no lote (${loteArquivos.length}):</strong> ${detalheMult}</span>
      </div>
      <div class="arquivos-chips-wrap">${chips}</div>
    `;
  }

  function obterAlternativaAtiva(plano) {
    if (!plano) return null;
    const alts = Array.isArray(plano.alternativas) ? plano.alternativas : [];
    if (alts.length === 0) return plano;
    const idx = Math.max(0, Math.min(indiceAlternativaAtual, alts.length - 1));
    return alts[idx];
  }

  function aplicarAlternativaNoPlano(plano, alt) {
    if (!plano || !alt) return plano;
    return {
      ...plano,
      totalChapas: alt.totalChapas,
      totalPecasAlocadas: alt.totalPecasAlocadas,
      aproveitamentoMedio: alt.aproveitamentoMedio,
      grupos: alt.grupos
    };
  }

  function renderizarPaginadorAlternativas(plano) {
    const box = document.getElementById('paginadorAlternativasContainer');
    if (!box) return;

    const alts = Array.isArray(plano?.alternativas) ? plano.alternativas : [];
    if (alts.length <= 1) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    const atual = obterAlternativaAtiva(plano);
    const maiorRetalhoCm2 = ((atual.maiorRetalhoArea || 0) / 100).toFixed(0);

    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="paginador-inner">
        <div>
          <strong>Alternativa ${indiceAlternativaAtual + 1} de ${alts.length}</strong>
          <span class="text-muted"> — Mesmo total de chapas (${atual.totalChapas}), maior retalho ~${maiorRetalhoCm2} cm² (${escapar(atual.label || '')})</span>
        </div>
        <div class="paginador-controles">
          <button type="button" class="btn-secondary btn-sm" id="btnAltAnterior" ${indiceAlternativaAtual <= 0 ? 'disabled' : ''}>Anterior</button>
          <button type="button" class="btn-secondary btn-sm" id="btnAltProxima" ${indiceAlternativaAtual >= alts.length - 1 ? 'disabled' : ''}>Próxima</button>
        </div>
      </div>
    `;
  }

  function renderizarResumo(plano) {
    const container = document.getElementById('resumoPlanoContainer');
    if (!container) return;

    if (!plano || (!plano.chapas && (!plano.grupos || plano.grupos.length === 0))) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }

    const mult = plano.configuracao?.multiplicadorConjunto || 1;
    const subPecas = mult > 1 ? ` (${mult}× conjuntos)` : '';

    container.classList.remove('hidden');
    container.innerHTML = `
      <div class="stat-card">
        <span class="stat-label">Total de Chapas</span>
        <strong class="stat-value">${plano.totalChapas}</strong>
      </div>
      <div class="stat-card">
        <span class="stat-label">Peças Alocadas${subPecas}</span>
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
      .slice(0, 12)
      .map((p) => `<li><strong>${escapar(p.id || 'Peça')}</strong>: ${escapar(p.motivo)}</li>`)
      .join('');

    box.classList.remove('hidden');
    box.innerHTML = `
      <strong>Atenção (${pecasInvalidas.length} linha(s) ignorada(s)):</strong>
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
            const chavesPresentes = new Set();

            const rectsPecas = (chapa.pecas || [])
              .map((peca) => {
                const chaveCor = obterChaveCorPeca(peca);
                chavesPresentes.add(chaveCor);
                const cor = obterCorPorChave(chaveCor);
                const sufixoVeio = peca.respeitarVeio ? ' [VEIO]' : '';
                const baseTexto = peca.rotulo ? `${peca.rotulo} · ${peca.id}` : peca.id;
                const texto = `${baseTexto}${sufixoVeio}`;
                return `
                  <g>
                    <rect x="${peca.x}" y="${peca.y}" width="${peca.largura}" height="${peca.comprimento}" fill="${cor.fill}" stroke="${cor.stroke}" stroke-width="4" />
                    <text x="${peca.x + peca.largura / 2}" y="${peca.y + peca.comprimento / 2}" text-anchor="middle" dominant-baseline="middle" font-size="44" fill="#141b24" font-family="sans-serif">${escapar(texto)}</text>
                  </g>
                `;
              })
              .join('');

            const rectsRetalhos = (chapa.retalhos || [])
              .map(
                (ret) => `
                  <g>
                    <rect x="${ret.x}" y="${ret.y}" width="${ret.largura}" height="${ret.comprimento}" fill="#fef3c7" stroke="#b45309" stroke-width="4" stroke-dasharray="18 10" />
                    <text x="${ret.x + ret.largura / 2}" y="${ret.y + ret.comprimento / 2}" text-anchor="middle" dominant-baseline="middle" font-size="38" fill="#92400e" font-family="sans-serif">${escapar(ret.id)}</text>
                  </g>
                `
              )
              .join('');

            const legendaHtml = Array.from(chavesPresentes)
              .map((ch) => {
                const cor = obterCorPorChave(ch);
                const rotuloLeg = ch.startsWith('op:')
                  ? `OP ${ch.slice(3)}`
                  : ch.startsWith('arq:')
                  ? ch.slice(4)
                  : 'Padrão';
                return `
                  <span class="arquivo-chip">
                    <span style="width:10px;height:10px;border-radius:999px;background:${cor.dot};border:1px solid ${cor.stroke};display:inline-block;"></span>
                    <span>${escapar(rotuloLeg)}</span>
                  </span>
                `;
              })
              .join('');

            const passosHtml = (chapa.sequenciaCortes || [])
              .map((passo, pIdx) => `<li><strong>${pIdx + 1}.</strong> ${escapar(passo)}</li>`)
              .join('');

            return `
              <div class="chapa-card">
                <div class="chapa-card-meta">
                  <span><strong>Chapa ${idx + 1}</strong> — ${chapa.largura} × ${chapa.comprimento} mm | Espessura: <strong>${chapa.espessuraChapa} mm</strong></span>
                  <span class="badge-success">Aproveitamento: ${Number(chapa.aproveitamento || 0).toFixed(1)}%</span>
                </div>
                ${
                  legendaHtml
                    ? `<div class="arquivos-chips-wrap" style="margin-bottom:0.75rem;">${legendaHtml}</div>`
                    : ''
                }
                <div class="chapa-body-grid">
                  <div class="chapa-svg-wrapper">
                    <svg class="chapa-svg" viewBox="0 0 ${chapa.largura} ${chapa.comprimento}" role="img" aria-label="Mapa de corte da chapa ${idx + 1}">
                      <rect x="0" y="0" width="${chapa.largura}" height="${chapa.comprimento}" fill="#ffffff" stroke="#526071" stroke-width="6" />
                      ${rectsPecas}
                      ${rectsRetalhos}
                    </svg>
                  </div>
                  ${
                    passosHtml
                      ? `
                    <div class="sequencia-cortes-box">
                      <h3>Sequência de Cortes — Chapa ${idx + 1}</h3>
                      <ol class="sequencia-cortes-lista">${passosHtml}</ol>
                    </div>
                  `
                      : ''
                  }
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

  async function consolidarERecalcular(exibirToast = false) {
    if (!window.CorteEngine || typeof window.CorteEngine.gerarPlanoCorte !== 'function') {
      notificar('Motor de otimização indisponível.', 'error');
      return;
    }

    const cfgBase = await obterConfiguracaoBase();
    atualizarBadgeResumo(cfgBase);
    renderizarListaArquivos();

    if (loteArquivos.length === 0) {
      ultimoPlanoCalculado = null;
      indiceAlternativaAtual = 0;
      renderizarAlertas([]);
      renderizarPaginadorAlternativas(null);
      renderizarResumo(null);
      renderizarChapas(null);
      atualizarEstadoBotoesAcao(false);
      return;
    }

    reconstruirMapaCores();

    const sentidoChapa = obterSentidoChapaAtivo();
    const modoVeio = obterSentidoVeioAtivo();
    const multiplicador = obterMultiplicadorAtivo();
    const todasValidas = [];
    const todasInvalidas = [];

    loteArquivos.forEach((arq) => {
      todasInvalidas.push(...(arq.pecasInvalidas || []));
      (arq.pecasValidas || []).forEach((p) => {
        const materialFinal = obterMaterialConsolidadoAtivo(p.material);
        const qtdBase = Math.max(1, parseInt(p.quantidade || 1, 10));
        const infoVeio = interpretarVeioPeca(p, modoVeio);
        todasValidas.push({
          ...p,
          quantidade: qtdBase * multiplicador,
          respeitarVeio: infoVeio.respeitarVeio,
          permitirRotacao: infoVeio.permitirRotacao,
          orientacaoVeio: infoVeio.orientacaoVeio,
          origem: p.origem || arq.nome,
          material: materialFinal,
          espessuraChapa: obterEspessuraChapaAtiva(materialFinal)
        });
      });
    });

    const tituloInput = document.getElementById('tituloProjetoCorte')?.value.trim();
    const sufixoMult = multiplicador > 1 ? ` (${multiplicador}x)` : '';
    const tituloPadrao =
      loteArquivos.length === 1
        ? `${loteArquivos[0].nome.replace(/\.[^.]+$/, '')}${sufixoMult}`
        : `Lote (${loteArquivos.length} arquivos)${sufixoMult}`;
    const titulo = tituloInput || tituloPadrao;

    const resultadoBase = window.CorteEngine.gerarPlanoCorte({
      titulo,
      pecas: todasValidas,
      configuracao: {
        espessuraSerra: cfgBase.serraKerfMm,
        comprimentoChapa: cfgBase.comprimentoChapaPadraoMm,
        larguraChapa: cfgBase.larguraChapaPadraoMm,
        sentidoChapa,
        sentidoVeio: modoVeio,
        margemRefilo: cfgBase.margemRefilo
      }
    });

    (resultadoBase.alternativas || []).forEach((alt) => {
      (alt.grupos || []).forEach((grp) => {
        (grp.chapas || []).forEach((chapa) => {
          (chapa.pecas || []).forEach((peca) => {
            const meta = mapaMetaPecas.get(peca.id) || {};
            if (!peca.origem && meta.origem) peca.origem = meta.origem;
            if (!peca.op && meta.op) peca.op = meta.op;
            if (typeof peca.respeitarVeio !== 'boolean' && modoVeio === 'travado') {
              peca.respeitarVeio = true;
            }
          });
        });
      });
    });

    indiceAlternativaAtual = 0;
    const altInicial = obterAlternativaAtiva(resultadoBase);
    const plano = aplicarAlternativaNoPlano(resultadoBase, altInicial);

    plano.configuracao = {
      ...plano.configuracao,
      serraKerfMm: cfgBase.serraKerfMm,
      comprimentoChapaPadraoMm: cfgBase.comprimentoChapaPadraoMm,
      larguraChapaPadraoMm: cfgBase.larguraChapaPadraoMm,
      sentidoChapa,
      sentidoVeio: modoVeio,
      multiplicadorConjunto: multiplicador,
      arquivosConsolidados: loteArquivos.map((a) => a.nome)
    };

    ultimoPlanoCalculado = plano;
    renderizarAlertas(todasInvalidas);
    renderizarPaginadorAlternativas(ultimoPlanoCalculado);
    renderizarResumo(ultimoPlanoCalculado);
    renderizarChapas(ultimoPlanoCalculado);

    const temChapas = plano && plano.totalChapas > 0;
    atualizarEstadoBotoesAcao(temChapas);

    if (exibirToast && temChapas) {
      notificar(
        loteArquivos.length > 1
          ? `${loteArquivos.length} arquivos consolidados em ${plano.totalChapas} chapa(s).`
          : 'Plano de corte calculado com sucesso.',
        'success'
      );
    }
  }

  function trocarAlternativa(delta) {
    if (!ultimoPlanoCalculado || !Array.isArray(ultimoPlanoCalculado.alternativas)) return;
    const total = ultimoPlanoCalculado.alternativas.length;
    if (total <= 1) return;

    const novoIndice = Math.max(0, Math.min(total - 1, indiceAlternativaAtual + delta));
    if (novoIndice === indiceAlternativaAtual) return;

    indiceAlternativaAtual = novoIndice;
    const alt = ultimoPlanoCalculado.alternativas[indiceAlternativaAtual];
    ultimoPlanoCalculado = aplicarAlternativaNoPlano(ultimoPlanoCalculado, alt);

    renderizarPaginadorAlternativas(ultimoPlanoCalculado);
    renderizarResumo(ultimoPlanoCalculado);
    renderizarChapas(ultimoPlanoCalculado);
  }

  function agendarRecalculo(delayMs = 180) {
    if (timerRecalculo) {
      clearTimeout(timerRecalculo);
    }
    timerRecalculo = setTimeout(() => {
      consolidarERecalcular(false);
    }, delayMs);
  }

  async function adicionarArquivosSelecionados(fileList) {
    const arquivosNovos = Array.from(fileList || []);
    if (arquivosNovos.length === 0) return;

    if (!window.CorteArquivos || typeof window.CorteArquivos.lerArquivoPecas !== 'function') {
      notificar('Leitor de planilhas indisponível.', 'error');
      return;
    }

    let adicionouAlgum = false;

    for (const file of arquivosNovos) {
      try {
        const res = await window.CorteArquivos.lerArquivoPecas(file);
        const totalPecas = (res.pecasValidas || []).reduce(
          (acc, p) => acc + (parseInt(p.quantidade, 10) || 1),
          0
        );

        const idxExistente = loteArquivos.findIndex((item) => item.nome === file.name);
        const registro = {
          nome: file.name,
          totalPecas,
          pecasValidas: res.pecasValidas || [],
          pecasInvalidas: res.pecasInvalidas || []
        };

        if (idxExistente >= 0) {
          loteArquivos[idxExistente] = registro;
        } else {
          loteArquivos.push(registro);
        }
        adicionouAlgum = true;
      } catch (err) {
        console.error('Erro ao ler arquivo:', err);
        notificar(err.message || `Falha ao ler ${file.name}.`, 'error');
      }
    }

    const inputArquivo = document.getElementById('inputArquivoPecas');
    if (inputArquivo) inputArquivo.value = '';

    reconstruirMapaCores();
    renderizarListaArquivos();
    if (adicionouAlgum) {
      await consolidarERecalcular(true);
    }
  }

  function limparArquivos() {
    loteArquivos = [];
    mapaMetaPecas = new Map();
    mapaCoresChave = new Map();
    const inputArquivo = document.getElementById('inputArquivoPecas');
    if (inputArquivo) inputArquivo.value = '';
    renderizarListaArquivos();
    consolidarERecalcular(false);
    notificar('Arquivos removidos do lote.', 'info');
  }

  function imprimirEtiquetas() {
    if (!ultimoPlanoCalculado || !ultimoPlanoCalculado.totalChapas) {
      notificar('Calcule um plano antes de gerar etiquetas.', 'warning');
      return;
    }
    if (window.CorteEtiquetas && typeof window.CorteEtiquetas.imprimirEtiquetasPlano === 'function') {
      window.CorteEtiquetas.imprimirEtiquetasPlano(ultimoPlanoCalculado);
    } else {
      notificar('Módulo de etiquetas não carregado.', 'error');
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
    indiceAlternativaAtual = 0;
    loteArquivos = [];
    mapaMetaPecas = new Map();
    mapaCoresChave = new Map();

    const btnCalc = document.getElementById('btnCalcularPlano');
    const btnLimpar = document.getElementById('btnLimparArquivos');
    const btnEtiquetas = document.getElementById('btnImprimirEtiquetas');
    const btnPtx = document.getElementById('btnExportarPTX');
    const btnHist = document.getElementById('btnSalvarHistorico');
    const inputArquivo = document.getElementById('inputArquivoPecas');
    const selectMat = document.getElementById('selectMaterialOtimizacao');
    const inputEsp = document.getElementById('espessuraChapaOtimizacao');
    const selectSentido = document.getElementById('sentidoChapaOtimizacao');
    const selectVeio = document.getElementById('sentidoVeioOtimizacao');
    const inputMult = document.getElementById('multiplicadorLoteOtimizacao');
    const listaBox = document.getElementById('listaArquivosCarregados');
    const paginadorBox = document.getElementById('paginadorAlternativasContainer');

    if (btnCalc) {
      btnCalc.addEventListener('click', () => consolidarERecalcular(true));
    }
    if (btnLimpar) {
      btnLimpar.addEventListener('click', limparArquivos);
    }
    if (btnEtiquetas) {
      btnEtiquetas.addEventListener('click', imprimirEtiquetas);
    }
    if (btnPtx) {
      btnPtx.addEventListener('click', exportarPTX);
    }
    if (btnHist) {
      btnHist.addEventListener('click', salvarNoHistorico);
    }

    if (inputArquivo) {
      inputArquivo.addEventListener('change', (e) => {
        adicionarArquivosSelecionados(e.target.files);
      });
    }

    if (listaBox) {
      listaBox.addEventListener('click', (e) => {
        const btnRemove = e.target.closest('button[data-remove-arq]');
        if (!btnRemove) return;
        const idx = Number(btnRemove.getAttribute('data-remove-arq'));
        if (Number.isInteger(idx) && idx >= 0 && idx < loteArquivos.length) {
          loteArquivos.splice(idx, 1);
          reconstruirMapaCores();
          renderizarListaArquivos();
          consolidarERecalcular(false);
        }
      });
    }

    if (paginadorBox) {
      paginadorBox.addEventListener('click', (e) => {
        if (e.target.closest('#btnAltAnterior')) {
          trocarAlternativa(-1);
        } else if (e.target.closest('#btnAltProxima')) {
          trocarAlternativa(1);
        }
      });
    }

    if (selectMat) {
      selectMat.addEventListener('change', async () => {
        const opt = selectMat.options[selectMat.selectedIndex];
        const esp = Number(opt?.dataset?.espessura || 0);
        if (esp > 0 && inputEsp) {
          inputEsp.value = esp;
        }
        const cfgBase = await obterConfiguracaoBase();
        atualizarBadgeResumo(cfgBase);
        agendarRecalculo(120);
      });
    }

    if (inputEsp) {
      inputEsp.addEventListener('input', async () => {
        const cfgBase = await obterConfiguracaoBase();
        atualizarBadgeResumo(cfgBase);
        agendarRecalculo(250);
      });
    }

    if (selectSentido) {
      selectSentido.addEventListener('change', async () => {
        const cfgBase = await obterConfiguracaoBase();
        atualizarBadgeResumo(cfgBase);
        agendarRecalculo(120);
      });
    }

    if (selectVeio) {
      selectVeio.addEventListener('change', async () => {
        const cfgBase = await obterConfiguracaoBase();
        atualizarBadgeResumo(cfgBase);
        agendarRecalculo(120);
      });
    }

    if (inputMult) {
      inputMult.addEventListener('input', async () => {
        const cfgBase = await obterConfiguracaoBase();
        atualizarBadgeResumo(cfgBase);
        agendarRecalculo(220);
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
