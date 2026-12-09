(function () {
  const { auth, db } = window.CorteFirebase || {};
  const STORAGE_MATERIAIS_KEY = 'corte_materiais_local_v1';
  const STORAGE_CORTE_LIVRE_KEY = 'corte_livre_itens_v1';

  // Cores exclusivas das peças (verde e cinza-ardósia reservados apenas para sobra/retalho)
  const PALETA_CORES = [
    { fill: '#dbeafe', stroke: '#1d4ed8', dot: '#2563eb' }, // Azul
    { fill: '#fce7f3', stroke: '#be185d', dot: '#db2777' }, // Rosa
    { fill: '#f3e8ff', stroke: '#7e22ce', dot: '#9333ea' }, // Roxo
    { fill: '#ffedd5', stroke: '#c2410c', dot: '#ea580c' }, // Laranja
    { fill: '#cffafe', stroke: '#0e7490', dot: '#0891b2' }, // Ciano
    { fill: '#fef9c3', stroke: '#a16207', dot: '#ca8a04' }, // Amarelo
    { fill: '#e0e7ff', stroke: '#4338ca', dot: '#4f46e5' }, // Índigo
    { fill: '#ffe4e6', stroke: '#be123c', dot: '#e11d48' }  // Carmim
  ];

  // Cores fixas e reservadas (nunca usadas nas peças)
  const ESTILO_SOBRA_REUTILIZAVEL = {
    fill: '#dcfce7',
    stroke: '#15803d',
    text: '#166534',
    label: 'Sobra reutilizável'
  };

  const ESTILO_RETALHO_SEM_SERVENTIA = {
    fill: '#e2e8f0',
    stroke: '#64748b',
    text: '#475569',
    label: 'Retalho sem serventia'
  };

  let ultimoPlanoCalculado = null;
  let indiceAlternativaAtual = 0;
  let materiaisCadastrados = [];
  let loteArquivos = [];
  let itensCorteLivre = [];
  let abaOrigemAtiva = 'arquivos';
  let mapaMetaPecas = new Map();
  let mapaCoresChave = new Map();
  let timerRecalculo = null;

  let pecaSelecionada = null; // { grupoIdx, chapaIdx, pecaIdx }
  let pecaCopiada = null;
  let pilhaDesfazer = [];
  let arrasteAtivo = null;
  let arrasteFlutuanteAtivo = null;
  let posicaoFlutuante = { left: null, top: null };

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

  function ehSobraReutilizavel(ret) {
    const w = Number(ret?.largura || 0);
    const h = Number(ret?.comprimento || 0);
    return w >= 150 && h >= 150;
  }

  function obterEstiloRetalho(ret) {
    return ehSobraReutilizavel(ret)
      ? ESTILO_SOBRA_REUTILIZAVEL
      : ESTILO_RETALHO_SEM_SERVENTIA;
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

  function salvarCorteLivreLocal() {
    try {
      sessionStorage.setItem(STORAGE_CORTE_LIVRE_KEY, JSON.stringify(itensCorteLivre));
    } catch (e) {}
  }

  function lerCorteLivreLocal() {
    try {
      const raw = sessionStorage.getItem(STORAGE_CORTE_LIVRE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  }

  function obterLoteConsolidadoCompleto() {
    const lista = [...loteArquivos];
    if (itensCorteLivre.length > 0) {
      const totalPecasLivre = itensCorteLivre.reduce(
        (acc, p) => acc + (parseInt(p.quantidade, 10) || 1),
        0
      );
      lista.push({
        nome: 'Corte Livre',
        totalPecas: totalPecasLivre,
        pecasValidas: itensCorteLivre.map((p) => ({ ...p })),
        pecasInvalidas: []
      });
    }
    return lista;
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
    if (peca.respeitarVeio === true) {
      return {
        respeitarVeio: true,
        permitirRotacao: false,
        orientacaoVeio: peca.orientacaoVeio || 'comprimento'
      };
    }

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
    const loteCompleto = obterLoteConsolidadoCompleto();
    const qtdFontes = loteCompleto.length > 0 ? ` | ${loteCompleto.length} fonte(s)` : '';
    badge.textContent = `Chapa: ${espChapa} mm | Serra: ${espSerra} mm | ${sentidoLabel}${veioTag}${multTag}${qtdFontes}`;
  }

  function alternarAbaOrigem(aba) {
    abaOrigemAtiva = aba === 'corte-livre' ? 'corte-livre' : 'arquivos';

    const btnArq = document.getElementById('tabBtnImportarArquivos');
    const btnLivre = document.getElementById('tabBtnCorteLivre');
    const wrapArq = document.getElementById('painelAbaArquivosWrap');
    const wrapLivre = document.getElementById('painelAbaCorteLivreWrap');

    if (btnArq) {
      btnArq.className = abaOrigemAtiva === 'arquivos' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm';
    }
    if (btnLivre) {
      btnLivre.className = abaOrigemAtiva === 'corte-livre' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm';
    }
    if (wrapArq) {
      wrapArq.classList.toggle('hidden', abaOrigemAtiva !== 'arquivos');
    }
    if (wrapLivre) {
      wrapLivre.classList.toggle('hidden', abaOrigemAtiva !== 'corte-livre');
    }
  }

  function atualizarMiniaturaCorteLivre() {
    const box = document.getElementById('miniaturaCorteLivreBox');
    const legenda = document.getElementById('legendaMiniaturaCorteLivre');
    if (!box || !legenda) return;

    const larg = Number(document.getElementById('livreLarguraMm')?.value || 0);
    const comp = Number(document.getElementById('livreComprimentoMm')?.value || 0);
    const travarVeio = Boolean(document.getElementById('livreRespeitarVeio')?.checked);
    const idPeca = String(document.getElementById('livreIdPeca')?.value || '').trim() || 'PEÇA';

    if (!Number.isFinite(larg) || larg < 10 || !Number.isFinite(comp) || comp < 10) {
      box.innerHTML = `<div class="corte-livre-empty-preview">Sem medidas</div>`;
      legenda.textContent = 'Digite largura e comprimento (mín. 10 mm)';
      return;
    }

    const cor = obterCorPorChave('arq:Corte Livre');
    const pad = Math.max(larg, comp) * 0.14;
    const vbW = larg + pad * 2;
    const vbH = comp + pad * 2;
    const fontSize = Math.max(18, Math.min(larg, comp) * 0.22);

    box.innerHTML = `
      <svg viewBox="0 0 ${vbW} ${vbH}" style="width:140px;height:106px;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;" role="img" aria-label="Miniatura de ${escapar(idPeca)}">
        <rect x="${pad}" y="${pad}" width="${larg}" height="${comp}" fill="${cor.fill}" stroke="${cor.stroke}" stroke-width="${Math.max(2, Math.min(larg, comp) * 0.03)}" />
        <text x="${pad + larg / 2}" y="${pad + comp / 2}" text-anchor="middle" dominant-baseline="middle" font-size="${fontSize}" fill="#0f172a" font-family="sans-serif">${Math.round(larg)}×${Math.round(comp)}</text>
      </svg>
    `;

    legenda.textContent = `${idPeca}: ${Math.round(larg)} × ${Math.round(comp)} mm${travarVeio ? ' • [VEIO]' : ''}`;
  }

  function renderizarListaCorteLivre() {
    const lista = document.getElementById('listaPecasCorteLivre');
    if (!lista) return;

    if (itensCorteLivre.length === 0) {
      lista.innerHTML = '';
      return;
    }

    const cor = obterCorPorChave('arq:Corte Livre');
    lista.innerHTML = itensCorteLivre
      .map(
        (item, idx) => `
        <span class="arquivo-chip">
          <span style="width:9px;height:9px;border-radius:999px;background:${cor.dot};border:1px solid ${cor.stroke};display:inline-block;"></span>
          <strong>${escapar(item.id)}</strong> (${item.largura}×${item.comprimento} mm, ${item.quantidade}×${item.respeitarVeio ? ' [VEIO]' : ''})
          <button type="button" class="chip-remove" data-remove-livre="${idx}" title="Remover peça avulsa">×</button>
        </span>
      `
      )
      .join('');
  }

  function limparCamposCorteLivre(limparItens = false) {
    const inpId = document.getElementById('livreIdPeca');
    const inpLarg = document.getElementById('livreLarguraMm');
    const inpComp = document.getElementById('livreComprimentoMm');
    const inpQtd = document.getElementById('livreQuantidade');
    const chkVeio = document.getElementById('livreRespeitarVeio');

    if (inpId) inpId.value = '';
    if (inpLarg) inpLarg.value = '';
    if (inpComp) inpComp.value = '';
    if (inpQtd) inpQtd.value = '1';
    if (chkVeio) chkVeio.checked = false;

    if (limparItens) {
      itensCorteLivre = [];
      salvarCorteLivreLocal();
      renderizarListaCorteLivre();
    }

    atualizarMiniaturaCorteLivre();
  }

  async function adicionarPecaCorteLivre() {
    const inpId = document.getElementById('livreIdPeca');
    const inpLarg = document.getElementById('livreLarguraMm');
    const inpComp = document.getElementById('livreComprimentoMm');
    const inpQtd = document.getElementById('livreQuantidade');
    const chkVeio = document.getElementById('livreRespeitarVeio');

    const largura = Number(inpLarg?.value || 0);
    const comprimento = Number(inpComp?.value || 0);
    const quantidade = Math.max(1, parseInt(Number(inpQtd?.value || 1), 10) || 1);
    const respeitarVeio = Boolean(chkVeio?.checked);

    if (!Number.isFinite(largura) || largura < 10 || !Number.isFinite(comprimento) || comprimento < 10) {
      notificar('Informe largura e comprimento válidos (mínimo 10 mm).', 'warning');
      return;
    }

    const seq = itensCorteLivre.length + 1;
    const id = String(inpId?.value || '').trim() || `LIVRE-${seq}`;

    itensCorteLivre.push({
      id,
      largura: Math.round(largura),
      comprimento: Math.round(comprimento),
      quantidade,
      respeitarVeio,
      permitirRotacao: !respeitarVeio,
      orientacaoVeio: respeitarVeio ? 'comprimento' : 'livre',
      origem: 'Corte Livre'
    });

    salvarCorteLivreLocal();
    reconstruirMapaCores();
    renderizarListaCorteLivre();

    if (inpId) inpId.value = '';
    if (inpQtd) inpQtd.value = '1';
    atualizarMiniaturaCorteLivre();

    await consolidarERecalcular(false);
    notificar(`Peça "${id}" (${Math.round(largura)}×${Math.round(comprimento)} mm) enviada ao plano.`, 'success');
  }

  function reconstruirMapaCores() {
    mapaCoresChave = new Map();
    mapaMetaPecas = new Map();

    const loteCompleto = obterLoteConsolidadoCompleto();
    loteCompleto.forEach((arq) => {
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

    const loteCompleto = obterLoteConsolidadoCompleto();
    if (loteCompleto.length === 0) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    const mult = obterMultiplicadorAtivo();
    const totalPecasBase = loteCompleto.reduce((acc, a) => acc + a.totalPecas, 0);
    const totalPecasMultiplicado = totalPecasBase * mult;

    const chips = loteCompleto
      .map((a) => {
        const cor = obterCorPorChave(`arq:${a.nome}`);
        const qtdExibida = mult > 1 ? `${a.totalPecas}×${mult} = ${a.totalPecas * mult} pç` : `${a.totalPecas} pç`;
        const idxArq = loteArquivos.findIndex((item) => item.nome === a.nome);
        const btnRemover =
          idxArq >= 0
            ? `<button type="button" class="chip-remove" data-remove-arq="${idxArq}" title="Remover arquivo" aria-label="Remover ${escapar(a.nome)}">×</button>`
            : `<button type="button" class="chip-remove" data-limpar-livre-chip="1" title="Limpar peças do Corte Livre" aria-label="Limpar Corte Livre">×</button>`;
        return `
        <span class="arquivo-chip">
          <span style="width:10px;height:10px;border-radius:999px;background:${cor.dot};border:1px solid ${cor.stroke};display:inline-block;"></span>
          <strong>${escapar(a.nome)}</strong> (${qtdExibida})
          ${btnRemover}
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
        <span><strong>Itens no lote (${loteCompleto.length}):</strong> ${detalheMult}</span>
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

  function salvarSnapshotDesfazer() {
    if (!ultimoPlanoCalculado?.grupos) return;
    try {
      pilhaDesfazer.push({
        grupos: JSON.parse(JSON.stringify(ultimoPlanoCalculado.grupos)),
        selecao: pecaSelecionada ? { ...pecaSelecionada } : null
      });
      if (pilhaDesfazer.length > 30) {
        pilhaDesfazer.shift();
      }
    } catch (e) {}
  }

  function desfazerUltimaAcao() {
    if (!ultimoPlanoCalculado || pilhaDesfazer.length === 0) {
      notificar('Nada para desfazer.', 'info');
      return;
    }
    const snap = pilhaDesfazer.pop();
    ultimoPlanoCalculado.grupos = snap.grupos;
    pecaSelecionada = snap.selecao;
    recalcularMetricasPlano(ultimoPlanoCalculado);
    renderizarResumo(ultimoPlanoCalculado);
    renderizarChapas(ultimoPlanoCalculado);
    notificar('Ação desfeita (Ctrl+Z).', 'info');
  }

  function obterSerraPlano() {
    const s = Number(ultimoPlanoCalculado?.configuracao?.serraKerfMm ?? ultimoPlanoCalculado?.configuracao?.espessuraSerra ?? 3.5);
    return Number.isFinite(s) && s >= 0 ? s : 3.5;
  }

  function obterRefiloPlano() {
    const r = Number(ultimoPlanoCalculado?.configuracao?.margemRefilo ?? 10);
    return Number.isFinite(r) && r >= 0 ? r : 10;
  }

  function retangulosColidem(ax, ay, aw, ah, bx, by, bw, bh, folga = 0) {
    return (
      ax < bx + bw + folga &&
      ax + aw + folga > bx &&
      ay < by + bh + folga &&
      ay + ah + folga > by
    );
  }

  function temSobreposicao(chapa, candX, candY, larg, comp, ignorarIdx, serra) {
    const margin = Math.max(0, serra);
    const refilo = obterRefiloPlano();
    const minX = refilo;
    const minY = refilo;
    const maxW = Number(chapa.largura || 1850) - refilo;
    const maxH = Number(chapa.comprimento || 2750) - refilo;

    if (candX < minX || candY < minY || candX + larg > maxW || candY + comp > maxH) {
      return true;
    }

    const pecas = chapa.pecas || [];
    for (let i = 0; i < pecas.length; i++) {
      if (i === ignorarIdx) continue;
      const outra = pecas[i];
      const ox = Number(outra.x || 0);
      const oy = Number(outra.y || 0);
      const ow = Number(outra.largura || 0);
      const oh = Number(outra.comprimento || 0);

      if (retangulosColidem(candX, candY, larg, comp, ox, oy, ow, oh, margin)) {
        return true;
      }
    }

    // Impede que o candidato invada áreas de sobra/retalho já consolidadas
    const retalhos = chapa.retalhos || [];
    for (let j = 0; j < retalhos.length; j++) {
      const r = retalhos[j];
      const rx = Number(r.x || 0);
      const ry = Number(r.y || 0);
      const rw = Number(r.largura || 0);
      const rh = Number(r.comprimento || 0);

      if (retangulosColidem(candX, candY, larg, comp, rx, ry, rw, rh, 0)) {
        return true;
      }
    }

    return false;
  }

  function resolverEncaixeSeccionadora(chapa, desejadoX, desejadoY, larg, comp, ignorarIdx, serra) {
    const refilo = obterRefiloPlano();
    const minX = Math.round(refilo);
    const minY = Math.round(refilo);
    const maxX = Math.round(Math.max(minX, Number(chapa.largura || 1850) - refilo - larg));
    const maxY = Math.round(Math.max(minY, Number(chapa.comprimento || 2750) - refilo - comp));

    const outrasPecas = (chapa.pecas || [])
      .map((p, idx) => ({ p, idx }))
      .filter((item) => item.idx !== ignorarIdx);

    const clampedX = Math.round(Math.max(minX, Math.min(maxX, Number(desejadoX) || minX)));
    const clampedY = Math.round(Math.max(minY, Math.min(maxY, Number(desejadoY) || minY)));

    if (outrasPecas.length === 0) {
      if (!temSobreposicao(chapa, clampedX, clampedY, larg, comp, ignorarIdx, serra)) {
        return { valido: true, x: clampedX, y: clampedY, encaixada: true };
      }
      if (!temSobreposicao(chapa, minX, minY, larg, comp, ignorarIdx, serra)) {
        return { valido: true, x: minX, y: minY, encaixada: true };
      }
      return { valido: false };
    }

    const linhasYAlinhadas = new Set([minY, clampedY, maxY]);
    const colunasXAlinhadas = new Set([minX, clampedX, maxX]);

    outrasPecas.forEach(({ p }) => {
      const ox = Math.round(Number(p.x || 0));
      const oy = Math.round(Number(p.y || 0));
      const ow = Math.round(Number(p.largura || 0));
      const oh = Math.round(Number(p.comprimento || 0));

      colunasXAlinhadas.add(minX);
      colunasXAlinhadas.add(ox);
      colunasXAlinhadas.add(Math.round(ox + ow + serra));
      colunasXAlinhadas.add(Math.round(ox - larg - serra));

      linhasYAlinhadas.add(minY);
      linhasYAlinhadas.add(oy);
      linhasYAlinhadas.add(Math.round(oy + oh + serra));
      linhasYAlinhadas.add(Math.round(oy - comp - serra));
    });

    const candidatos = [];

    linhasYAlinhadas.forEach((cy) => {
      if (cy < minY || cy > maxY) return;

      const yLimpo =
        outrasPecas.some(({ p }) => {
          const oy = Math.round(Number(p.y || 0));
          const oh = Math.round(Number(p.comprimento || 0));
          return (
            Math.abs(cy - oy) <= 1 ||
            Math.abs(cy - (oy + oh + serra)) <= 1 ||
            Math.abs(cy + comp + serra - oy) <= 1
          );
        }) || Math.abs(cy - minY) <= 1;

      colunasXAlinhadas.forEach((cx) => {
        if (cx < minX || cx > maxX) return;
        if (temSobreposicao(chapa, cx, cy, larg, comp, ignorarIdx, serra)) return;

        let penalidadeDente = 0;
        if (!yLimpo) penalidadeDente += 80000;

        outrasPecas.forEach(({ p }) => {
          const ox = Math.round(Number(p.x || 0));
          const oy = Math.round(Number(p.y || 0));
          const ow = Math.round(Number(p.largura || 0));
          const oh = Math.round(Number(p.comprimento || 0));

          // Mesma faixa vertical: evitar degrau/dente no topo, na base ou encostado
          const mesmaFaixaY = cy < oy + oh + serra && cy + comp + serra > oy;
          if (mesmaFaixaY) {
            const encostadaX =
              Math.abs(cx - (ox + ow + serra)) <= 1 ||
              Math.abs(cx + larg + serra - ox) <= 1 ||
              Math.abs(cx - ox) <= 1;
            if (!encostadaX && cx > minX) {
              penalidadeDente += 50000;
            }

            const topoDiferente = Math.abs(cy - oy);
            const baseDiferente = Math.abs((cy + comp) - (oy + oh));
            if (topoDiferente > 1) {
              penalidadeDente += 40000 + topoDiferente * 20;
            }
            if (baseDiferente > 1) {
              penalidadeDente += 40000 + baseDiferente * 20;
            }
          }

          // Mesma coluna horizontal: evitar degrau/dente lateral ou na extremidade
          const mesmaColunaX = cx < ox + ow + serra && cx + larg + serra > ox;
          if (mesmaColunaX) {
            const encostadaY =
              Math.abs(cy - (oy + oh + serra)) <= 1 ||
              Math.abs(cy + comp + serra - oy) <= 1 ||
              Math.abs(cy - oy) <= 1;
            if (!encostadaY && cy > minY) {
              penalidadeDente += 50000;
            }

            const esqDiferente = Math.abs(cx - ox);
            const dirDiferente = Math.abs((cx + larg) - (ox + ow));
            if (esqDiferente > 1) {
              penalidadeDente += 35000 + esqDiferente * 20;
            }
            if (dirDiferente > 1) {
              penalidadeDente += 35000 + dirDiferente * 20;
            }
          }
        });

        const dist = Math.hypot(cx - clampedX, cy - clampedY);
        candidatos.push({
          x: Math.round(cx),
          y: Math.round(cy),
          score: penalidadeDente + dist * 0.25
        });
      });
    });

    if (candidatos.length === 0) {
      return { valido: false };
    }

    candidatos.sort((a, b) => a.score - b.score);
    return {
      valido: true,
      x: candidatos[0].x,
      y: candidatos[0].y,
      encaixada: true
    };
  }

  function limparRetalhosSobrepostos(chapa, serra) {
    if (!chapa || !Array.isArray(chapa.retalhos)) return;
    const pecas = chapa.pecas || [];
    chapa.retalhos = chapa.retalhos.filter((ret) => {
      const rx = Number(ret.x || 0);
      const ry = Number(ret.y || 0);
      const rw = Number(ret.largura || 0);
      const rh = Number(ret.comprimento || 0);
      if (rw <= 0 || rh <= 0) return false;

      return !pecas.some((p) =>
        retangulosColidem(
          rx,
          ry,
          rw,
          rh,
          Number(p.x || 0),
          Number(p.y || 0),
          Number(p.largura || 0),
          Number(p.comprimento || 0),
          serra
        )
      );
    });
  }

  function recalcularMetricasChapa(chapa) {
    if (!chapa) return;
    const serra = obterSerraPlano();
    const refilo = obterRefiloPlano();
    limparRetalhosSobrepostos(chapa, serra);

    if (window.CorteEngine && typeof window.CorteEngine.recalcularChapaManual === 'function') {
      window.CorteEngine.recalcularChapaManual(chapa, serra, refilo);
      limparRetalhosSobrepostos(chapa, serra);
      return;
    }
    const areaChapa = Math.max(1, Number(chapa.largura || 1) * Number(chapa.comprimento || 1));
    const areaPecas = (chapa.pecas || []).reduce(
      (acc, p) => acc + Number(p.largura || 0) * Number(p.comprimento || 0),
      0
    );
    chapa.aproveitamento = Math.min(100, Math.max(0, (areaPecas / areaChapa) * 100));
  }

  function recalcularMetricasPlano(plano) {
    if (!plano || !Array.isArray(plano.grupos)) return;
    let totalChapas = 0;
    let totalPecasAlocadas = 0;
    let somaAprov = 0;

    plano.grupos.forEach((grp) => {
      (grp.chapas || []).forEach((chapa) => {
        recalcularMetricasChapa(chapa);
        totalChapas += 1;
        totalPecasAlocadas += (chapa.pecas || []).length;
        somaAprov += Number(chapa.aproveitamento || 0);
      });
    });

    plano.totalChapas = totalChapas;
    plano.totalPecasAlocadas = totalPecasAlocadas;
    plano.aproveitamentoMedio = totalChapas > 0 ? somaAprov / totalChapas : 0;
  }

  function obterPecaSelecionadaObj() {
    if (!pecaSelecionada || !ultimoPlanoCalculado?.grupos) return null;
    const grp = ultimoPlanoCalculado.grupos[pecaSelecionada.grupoIdx];
    const chapa = grp?.chapas?.[pecaSelecionada.chapaIdx];
    const peca = chapa?.pecas?.[pecaSelecionada.pecaIdx];
    if (!grp || !chapa || !peca) return null;
    return { grp, chapa, peca };
  }

  function copiarPecaSelecionada() {
    const sel = obterPecaSelecionadaObj();
    if (!sel) {
      notificar('Selecione uma peça na chapa para copiar.', 'warning');
      return;
    }
    pecaCopiada = JSON.parse(JSON.stringify(sel.peca));
    notificar(`Peça "${sel.peca.id}" copiada (Ctrl+V para colar ao lado).`, 'info');
  }

  function colarPecaCopiada() {
    if (!pecaCopiada || !ultimoPlanoCalculado?.grupos?.length) {
      notificar('Nenhuma peça copiada para colar.', 'warning');
      return;
    }

    const gIdx = pecaSelecionada?.grupoIdx ?? 0;
    const cIdx = pecaSelecionada?.chapaIdx ?? 0;
    const chapa = ultimoPlanoCalculado.grupos[gIdx]?.chapas?.[cIdx];
    if (!chapa) return;

    const novaPeca = JSON.parse(JSON.stringify(pecaCopiada));
    const serra = obterSerraPlano();

    const desejadoX = Number(novaPeca.x || 0) + Number(novaPeca.largura || 0) + serra;
    const desejadoY = Number(novaPeca.y || 0);

    const encaixe = resolverEncaixeSeccionadora(
      chapa,
      desejadoX,
      desejadoY,
      Number(novaPeca.largura || 100),
      Number(novaPeca.comprimento || 100),
      -1,
      serra
    );

    if (!encaixe.valido) {
      notificar('Não há espaço guilhotina compatível nesta chapa para colar a peça sem dente.', 'warning');
      return;
    }

    salvarSnapshotDesfazer();

    novaPeca.x = Math.round(encaixe.x);
    novaPeca.y = Math.round(encaixe.y);
    novaPeca.largura = Math.round(Number(novaPeca.largura || 100));
    novaPeca.comprimento = Math.round(Number(novaPeca.comprimento || 100));
    novaPeca.rotulo = '';

    chapa.pecas.push(novaPeca);
    pecaSelecionada = { grupoIdx: gIdx, chapaIdx: cIdx, pecaIdx: chapa.pecas.length - 1 };

    recalcularMetricasPlano(ultimoPlanoCalculado);
    renderizarResumo(ultimoPlanoCalculado);
    renderizarChapas(ultimoPlanoCalculado);
    notificar(`Peça "${novaPeca.id}" colada lado a lado com folga da lâmina (${serra} mm).`, 'success');
  }

  function excluirPecaSelecionada() {
    const sel = obterPecaSelecionadaObj();
    if (!sel) {
      notificar('Selecione uma peça para excluir.', 'warning');
      return;
    }
    const { chapa, peca } = sel;
    salvarSnapshotDesfazer();

    const nomeRemovido = peca.id;
    chapa.pecas.splice(pecaSelecionada.pecaIdx, 1);
    pecaSelecionada = null;

    recalcularMetricasPlano(ultimoPlanoCalculado);
    renderizarResumo(ultimoPlanoCalculado);
    renderizarChapas(ultimoPlanoCalculado);
    notificar(`Peça "${nomeRemovido}" removida da chapa.`, 'info');
  }

  function girarPecaSelecionada90(silencioso = false) {
    const sel = obterPecaSelecionadaObj();
    if (!sel) return false;
    const { chapa, peca } = sel;

    if (peca.respeitarVeio) {
      if (!silencioso) {
        notificar('Esta peça está configurada para manter o sentido do veio.', 'warning');
      }
      return false;
    }

    const largAntiga = Math.round(Number(peca.largura || 0));
    const compAntigo = Math.round(Number(peca.comprimento || 0));

    const serra = obterSerraPlano();
    const encaixe = resolverEncaixeSeccionadora(
      chapa,
      Number(peca.x || 0),
      Number(peca.y || 0),
      compAntigo,
      largAntiga,
      pecaSelecionada.pecaIdx,
      serra
    );

    if (!encaixe.valido) {
      if (!silencioso) {
        notificar('Não é possível girar 90° sem criar degrau/dente ou exceder a chapa.', 'warning');
      }
      return false;
    }

    salvarSnapshotDesfazer();

    peca.largura = compAntigo;
    peca.comprimento = largAntiga;
    peca.rotacionada = !peca.rotacionada;
    peca.x = Math.round(encaixe.x);
    peca.y = Math.round(encaixe.y);

    recalcularMetricasPlano(ultimoPlanoCalculado);
    renderizarResumo(ultimoPlanoCalculado);
    renderizarChapas(ultimoPlanoCalculado);
    if (!silencioso) {
      notificar(`Peça ${peca.id} girada 90° e encaixada na seccionadora.`, 'info');
    }
    return true;
  }

  function moverPecaSelecionadaComSeta(dx, dy) {
    const sel = obterPecaSelecionadaObj();
    if (!sel) return;
    const { chapa, peca } = sel;

    const serra = obterSerraPlano();
    const encaixe = resolverEncaixeSeccionadora(
      chapa,
      Number(peca.x || 0) + dx,
      Number(peca.y || 0) + dy,
      Number(peca.largura || 0),
      Number(peca.comprimento || 0),
      pecaSelecionada.pecaIdx,
      serra
    );

    if (!encaixe.valido) {
      notificar('Movimento bloqueado: manteria dente/degrau ou sairia da área útil.', 'warning');
      return;
    }

    salvarSnapshotDesfazer();
    peca.x = Math.round(encaixe.x);
    peca.y = Math.round(encaixe.y);

    recalcularMetricasPlano(ultimoPlanoCalculado);
    renderizarResumo(ultimoPlanoCalculado);
    renderizarChapas(ultimoPlanoCalculado);
  }

  function gerarMiniaturaPecaSVG(peca) {
    const w = Math.max(10, Math.round(Number(peca.largura || 100)));
    const h = Math.max(10, Math.round(Number(peca.comprimento || 100)));
    const cor = obterCorPorChave(obterChaveCorPeca(peca));
    const pad = Math.max(w, h) * 0.14;
    const vbW = w + pad * 2;
    const vbH = h + pad * 2;
    const fontSize = Math.max(18, Math.min(w, h) * 0.25);

    return `
      <div class="floating-piece-preview">
        <div class="floating-piece-preview-title">Miniatura da peça</div>
        <svg viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Miniatura de ${escapar(peca.id)}">
          <rect x="${pad}" y="${pad}" width="${w}" height="${h}" fill="${cor.fill}" stroke="${cor.stroke}" stroke-width="${Math.max(2, Math.min(w, h) * 0.03)}" />
          <text x="${pad + w / 2}" y="${pad + h / 2}" text-anchor="middle" dominant-baseline="middle" font-size="${fontSize}" fill="#0f172a" font-family="sans-serif">${w}×${h}</text>
        </svg>
        <div class="floating-piece-preview-meta">
          ${w} × ${h} mm${peca.rotacionada ? ' • 90°' : ''}${peca.respeitarVeio ? ' • [VEIO]' : ''}
        </div>
      </div>
    `;
  }

  function aplicarPosicaoFlutuante(painel) {
    if (!painel) return;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const w = painel.offsetWidth || 272;
    const h = painel.offsetHeight || 390;

    if (posicaoFlutuante.left === null || posicaoFlutuante.top === null) {
      posicaoFlutuante.left = Math.max(12, vw - w - 20);
      posicaoFlutuante.top = Math.max(12, Math.round((vh - h) / 2));
    }

    posicaoFlutuante.left = Math.max(8, Math.min(vw - w - 8, posicaoFlutuante.left));
    posicaoFlutuante.top = Math.max(8, Math.min(vh - h - 8, posicaoFlutuante.top));

    painel.style.left = `${Math.round(posicaoFlutuante.left)}px`;
    painel.style.top = `${Math.round(posicaoFlutuante.top)}px`;
  }

  function renderizarPainelEdicaoPeca() {
    const painel = document.getElementById('painelEdicaoPecaContainer');
    if (!painel) return;

    const sel = obterPecaSelecionadaObj();
    if (!sel) {
      painel.classList.add('hidden');
      painel.innerHTML = '';
      return;
    }

    const { chapa, peca } = sel;
    painel.classList.remove('hidden');
    painel.innerHTML = `
      <div class="floating-piece-body">
        <div id="cabecalhoFlutuantePeca" class="floating-piece-header" title="Arraste para mover este card pela tela">
          <div>
            <div class="floating-piece-title">⋮⋮ ${escapar(peca.id)}</div>
            <div class="floating-piece-sub">Chapa ${pecaSelecionada.chapaIdx + 1} (${Math.round(chapa.largura)}×${Math.round(chapa.comprimento)})</div>
          </div>
          <button type="button" class="btn-secondary btn-sm floating-piece-close" id="btnFecharSelecaoPeca" aria-label="Fechar painel">×</button>
        </div>

        ${gerarMiniaturaPecaSVG(peca)}

        <div class="floating-piece-grid">
          <div class="field-group">
            <label for="editPecaLarg">Largura (mm)</label>
            <input type="number" id="editPecaLarg" step="1" min="10" value="${Math.round(Number(peca.largura || 100))}" />
          </div>

          <div class="field-group">
            <label for="editPecaComp">Comprimento (mm)</label>
            <input type="number" id="editPecaComp" step="1" min="10" value="${Math.round(Number(peca.comprimento || 100))}" />
          </div>
        </div>

        <div class="floating-piece-actions">
          <button type="button" class="btn-secondary btn-sm" id="btnGirarPeca90">Girar 90° (R)</button>
          <button type="button" class="btn-secondary btn-sm" id="btnExcluirPecaSel">Excluir (Del)</button>
        </div>

        <button type="button" class="btn-primary btn-sm btn-full" id="btnAplicarEdicaoPeca">Aplicar Medidas</button>

        <div class="floating-piece-hint">
          Atalhos: [Ctrl+C/V] • [Ctrl+Z] • [Setas]
        </div>
      </div>
    `;

    aplicarPosicaoFlutuante(painel);
  }

  function configurarArrastePainelFlutuante(painel) {
    if (!painel || painel.dataset.flutuanteArrasteBound === '1') return;
    painel.dataset.flutuanteArrasteBound = '1';

    painel.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('#cabecalhoFlutuantePeca');
      if (!handle || e.target.closest('button')) return;

      e.preventDefault();
      const rect = painel.getBoundingClientRect();
      arrasteFlutuanteAtivo = {
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top
      };
      handle.style.cursor = 'grabbing';
    });

    window.addEventListener('pointermove', (e) => {
      if (!arrasteFlutuanteAtivo) return;
      const el = document.getElementById('painelEdicaoPecaContainer');
      if (!el || el.classList.contains('hidden')) return;

      posicaoFlutuante.left = e.clientX - arrasteFlutuanteAtivo.offsetX;
      posicaoFlutuante.top = e.clientY - arrasteFlutuanteAtivo.offsetY;
      aplicarPosicaoFlutuante(el);
    });

    window.addEventListener('pointerup', () => {
      if (!arrasteFlutuanteAtivo) return;
      arrasteFlutuanteAtivo = null;
      const handle = document.getElementById('cabecalhoFlutuantePeca');
      if (handle) handle.style.cursor = 'grab';
    });

    window.addEventListener('resize', () => {
      const el = document.getElementById('painelEdicaoPecaContainer');
      if (el && !el.classList.contains('hidden')) {
        aplicarPosicaoFlutuante(el);
      }
    });
  }

  function aplicarEdicaoPecaViaInputs() {
    const sel = obterPecaSelecionadaObj();
    if (!sel) return;
    const { chapa, peca } = sel;

    const atualX = Math.round(Number(peca.x || 0));
    const atualY = Math.round(Number(peca.y || 0));
    const novaLarg = Math.round(Number(document.getElementById('editPecaLarg')?.value ?? peca.largura));
    const novaComp = Math.round(Number(document.getElementById('editPecaComp')?.value ?? peca.comprimento));

    if (!Number.isFinite(novaLarg) || novaLarg < 10 || !Number.isFinite(novaComp) || novaComp < 10) {
      notificar('Informe largura e comprimento inteiros válidos (mínimo 10 mm).', 'warning');
      return;
    }

    const serra = obterSerraPlano();
    const encaixe = resolverEncaixeSeccionadora(
      chapa,
      atualX,
      atualY,
      novaLarg,
      novaComp,
      pecaSelecionada.pecaIdx,
      serra
    );

    if (!encaixe.valido) {
      notificar('A peça com essas dimensões não cabe sem sobrepor outras peças, retalhos ou ultrapassar a chapa.', 'warning');
      return;
    }

    salvarSnapshotDesfazer();

    peca.largura = novaLarg;
    peca.comprimento = novaComp;
    peca.x = Math.round(encaixe.x);
    peca.y = Math.round(encaixe.y);

    pecaSelecionada = null;

    recalcularMetricasPlano(ultimoPlanoCalculado);
    renderizarResumo(ultimoPlanoCalculado);
    renderizarChapas(ultimoPlanoCalculado);
    renderizarPainelEdicaoPeca();
    notificar(`Medidas de ${peca.id} (${novaLarg}×${novaComp} mm) aplicadas.`, 'success');
  }

  function converterClienteParaSvg(svgEl, clientX, clientY) {
    const rect = svgEl.getBoundingClientRect();
    const vb = svgEl.viewBox?.baseVal;
    const vbW = vb && vb.width > 0 ? vb.width : Number(svgEl.getAttribute('width') || 1850);
    const vbH = vb && vb.height > 0 ? vb.height : Number(svgEl.getAttribute('height') || 2750);

    if (rect.width > 0 && rect.height > 0) {
      return {
        x: ((clientX - rect.left) / rect.width) * vbW,
        y: ((clientY - rect.top) / rect.height) * vbH
      };
    }

    const pt = svgEl.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svgEl.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const transformed = pt.matrixTransform(ctm.inverse());
    return { x: transformed.x, y: transformed.y };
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

  function elevarGrupoParaFrente(grupoEl) {
    if (!grupoEl || !grupoEl.parentNode) return;
    grupoEl.parentNode.appendChild(grupoEl);
  }

  function atualizarEstiloSelecaoVisual(container, emAlerta = false) {
    if (!container) return;
    container.querySelectorAll('.peca-svg-grupo').forEach((grupoEl) => {
      const gIdx = Number(grupoEl.getAttribute('data-grupo-idx'));
      const cIdx = Number(grupoEl.getAttribute('data-chapa-idx'));
      const pIdx = Number(grupoEl.getAttribute('data-peca-idx'));
      const peca = ultimoPlanoCalculado?.grupos?.[gIdx]?.chapas?.[cIdx]?.pecas?.[pIdx];
      const cor = peca ? obterCorPorChave(obterChaveCorPeca(peca)) : PALETA_CORES[0];
      const estaSel =
        pecaSelecionada &&
        pecaSelecionada.grupoIdx === gIdx &&
        pecaSelecionada.chapaIdx === cIdx &&
        pecaSelecionada.pecaIdx === pIdx;

      if (estaSel) {
        elevarGrupoParaFrente(grupoEl);
      }

      const rect = grupoEl.querySelector('rect');
      if (rect) {
        if (estaSel && emAlerta) {
          rect.setAttribute('stroke', '#dc2626');
          rect.setAttribute('stroke-width', '10');
        } else {
          rect.setAttribute('stroke', estaSel ? '#0f172a' : cor.stroke);
          rect.setAttribute('stroke-width', estaSel ? '9' : '4');
        }
      }
    });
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
      renderizarPainelEdicaoPeca();
      return;
    }

    const htmlGrupos = plano.grupos
      .map((grupo, gIdx) => {
        const cardsChapas = (grupo.chapas || [])
          .map((chapa, idx) => {
            const chavesPresentes = new Set();
            let temReutilizavel = false;
            let temSemServentia = false;

            const rectsRetalhos = (chapa.retalhos || [])
              .map((ret) => {
                const estilo = obterEstiloRetalho(ret);
                if (ehSobraReutilizavel(ret)) {
                  temReutilizavel = true;
                } else {
                  temSemServentia = true;
                }
                return `
                  <g pointer-events="none" style="user-select:none;-webkit-user-select:none;">
                    <rect x="${ret.x}" y="${ret.y}" width="${ret.largura}" height="${ret.comprimento}" fill="${estilo.fill}" stroke="${estilo.stroke}" stroke-width="4" stroke-dasharray="18 10" />
                    <text x="${ret.x + ret.largura / 2}" y="${ret.y + ret.comprimento / 2}" text-anchor="middle" dominant-baseline="middle" font-size="38" fill="${estilo.text}" font-family="sans-serif">${escapar(ret.id)}</text>
                  </g>
                `;
              })
              .join('');

            const indicesPecas = (chapa.pecas || []).map((_, pIdx) => pIdx);
            indicesPecas.sort((a, b) => {
              const aSel =
                pecaSelecionada &&
                pecaSelecionada.grupoIdx === gIdx &&
                pecaSelecionada.chapaIdx === idx &&
                pecaSelecionada.pecaIdx === a;
              const bSel =
                pecaSelecionada &&
                pecaSelecionada.grupoIdx === gIdx &&
                pecaSelecionada.chapaIdx === idx &&
                pecaSelecionada.pecaIdx === b;
              if (aSel === bSel) return 0;
              return aSel ? 1 : -1;
            });

            const rectsPecas = indicesPecas
              .map((pIdx) => {
                const peca = chapa.pecas[pIdx];
                const chaveCor = obterChaveCorPeca(peca);
                chavesPresentes.add(chaveCor);
                const cor = obterCorPorChave(chaveCor);
                const estaSelecionada =
                  pecaSelecionada &&
                  pecaSelecionada.grupoIdx === gIdx &&
                  pecaSelecionada.chapaIdx === idx &&
                  pecaSelecionada.pecaIdx === pIdx;

                const strokeCor = estaSelecionada ? '#0f172a' : cor.stroke;
                const strokeLarg = estaSelecionada ? '9' : '4';
                const sufixoVeio = peca.respeitarVeio ? ' [VEIO]' : '';
                const baseTexto = peca.rotulo ? `${peca.rotulo} · ${peca.id}` : peca.id;
                const texto = `${baseTexto}${sufixoVeio}`;

                return `
                  <g class="peca-svg-grupo" data-grupo-idx="${gIdx}" data-chapa-idx="${idx}" data-peca-idx="${pIdx}" style="cursor:grab;user-select:none;-webkit-user-select:none;">
                    <rect x="${peca.x}" y="${peca.y}" width="${peca.largura}" height="${peca.comprimento}" fill="${cor.fill}" stroke="${strokeCor}" stroke-width="${strokeLarg}" />
                    <text x="${peca.x + peca.largura / 2}" y="${peca.y + peca.comprimento / 2}" text-anchor="middle" dominant-baseline="middle" font-size="44" fill="#141b24" font-family="sans-serif" pointer-events="none" style="user-select:none;-webkit-user-select:none;">${escapar(texto)}</text>
                  </g>
                `;
              })
              .join('');

            const itensLegenda = [];
            Array.from(chavesPresentes).forEach((ch) => {
              const cor = obterCorPorChave(ch);
              const rotuloLeg = ch.startsWith('op:')
                ? `OP ${ch.slice(3)}`
                : ch.startsWith('arq:')
                ? ch.slice(4)
                : 'Padrão';
              itensLegenda.push(`
                <span class="arquivo-chip">
                  <span style="width:10px;height:10px;border-radius:999px;background:${cor.dot};border:1px solid ${cor.stroke};display:inline-block;"></span>
                  <span>${escapar(rotuloLeg)}</span>
                </span>
              `);
            });

            if (temReutilizavel) {
              itensLegenda.push(`
                <span class="arquivo-chip">
                  <span style="width:10px;height:10px;border-radius:3px;background:${ESTILO_SOBRA_REUTILIZAVEL.fill};border:1px dashed ${ESTILO_SOBRA_REUTILIZAVEL.stroke};display:inline-block;"></span>
                  <span>${ESTILO_SOBRA_REUTILIZAVEL.label}</span>
                </span>
              `);
            }

            if (temSemServentia) {
              itensLegenda.push(`
                <span class="arquivo-chip">
                  <span style="width:10px;height:10px;border-radius:3px;background:${ESTILO_RETALHO_SEM_SERVENTIA.fill};border:1px dashed ${ESTILO_RETALHO_SEM_SERVENTIA.stroke};display:inline-block;"></span>
                  <span>${ESTILO_RETALHO_SEM_SERVENTIA.label}</span>
                </span>
              `);
            }

            const legendaHtml = itensLegenda.join('');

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
                  <div class="chapa-svg-wrapper" style="user-select:none;-webkit-user-select:none;">
                    <svg class="chapa-svg" data-chapa-svg="1" viewBox="0 0 ${chapa.largura} ${chapa.comprimento}" role="img" aria-label="Mapa de corte da chapa ${idx + 1}" style="user-select:none;-webkit-user-select:none;touch-action:none;">
                      <rect x="0" y="0" width="${chapa.largura}" height="${chapa.comprimento}" fill="#ffffff" stroke="#526071" stroke-width="6" />
                      ${rectsRetalhos}
                      ${rectsPecas}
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
    renderizarPainelEdicaoPeca();
  }

  function configurarEventosInterativosSVG(container) {
    if (!container || container.dataset.svgInterativoBound === '1') return;
    container.dataset.svgInterativoBound = '1';

    container.addEventListener('selectstart', (e) => {
      if (e.target.closest('svg[data-chapa-svg]')) {
        e.preventDefault();
      }
    });

    container.addEventListener('pointerdown', (e) => {
      const grupoPeca = e.target.closest('.peca-svg-grupo');
      const svgEl = e.target.closest('svg[data-chapa-svg]');
      if (!grupoPeca || !svgEl) return;

      e.preventDefault();
      if (window.getSelection) {
        window.getSelection().removeAllRanges();
      }

      const grupoIdx = Number(grupoPeca.getAttribute('data-grupo-idx'));
      const chapaIdx = Number(grupoPeca.getAttribute('data-chapa-idx'));
      const pecaIdx = Number(grupoPeca.getAttribute('data-peca-idx'));

      const peca = ultimoPlanoCalculado?.grupos?.[grupoIdx]?.chapas?.[chapaIdx]?.pecas?.[pecaIdx];
      if (!peca) return;

      pecaSelecionada = { grupoIdx, chapaIdx, pecaIdx };
      elevarGrupoParaFrente(grupoPeca);
      const ptSvg = converterClienteParaSvg(svgEl, e.clientX, e.clientY);

      arrasteAtivo = {
        grupoIdx,
        chapaIdx,
        pecaIdx,
        grupoEl: grupoPeca,
        svgEl,
        inicioSvgX: ptSvg.x,
        inicioSvgY: ptSvg.y,
        origX: Math.round(Number(peca.x || 0)),
        origY: Math.round(Number(peca.y || 0)),
        moveu: false
      };

      atualizarEstiloSelecaoVisual(container, false);
      renderizarPainelEdicaoPeca();
    });

    window.addEventListener('pointermove', (e) => {
      if (!arrasteAtivo || !ultimoPlanoCalculado) return;
      const { grupoIdx, chapaIdx, pecaIdx, grupoEl, svgEl, inicioSvgX, inicioSvgY, origX, origY } = arrasteAtivo;
      const chapa = ultimoPlanoCalculado?.grupos?.[grupoIdx]?.chapas?.[chapaIdx];
      const peca = chapa?.pecas?.[pecaIdx];
      if (!chapa || !peca || !svgEl) return;

      elevarGrupoParaFrente(grupoEl);

      const ptSvg = converterClienteParaSvg(svgEl, e.clientX, e.clientY);
      const dx = ptSvg.x - inicioSvgX;
      const dy = ptSvg.y - inicioSvgY;

      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        arrasteAtivo.moveu = true;
      }

      const maxX = Math.max(0, Number(chapa.largura || 1850) - Number(peca.largura || 0));
      const maxY = Math.max(0, Number(chapa.comprimento || 2750) - Number(peca.comprimento || 0));

      const candX = Math.round(Math.max(0, Math.min(maxX, origX + dx)));
      const candY = Math.round(Math.max(0, Math.min(maxY, origY + dy)));

      peca.x = candX;
      peca.y = candY;

      const rectEl = grupoEl?.querySelector('rect');
      const textEl = grupoEl?.querySelector('text');
      if (rectEl) {
        rectEl.setAttribute('x', String(peca.x));
        rectEl.setAttribute('y', String(peca.y));
      }
      if (textEl) {
        textEl.setAttribute('x', String(peca.x + peca.largura / 2));
        textEl.setAttribute('y', String(peca.y + peca.comprimento / 2));
      }

      const preEncaixe = resolverEncaixeSeccionadora(
        chapa,
        candX,
        candY,
        Number(peca.largura || 0),
        Number(peca.comprimento || 0),
        pecaIdx,
        obterSerraPlano()
      );
      atualizarEstiloSelecaoVisual(container, !preEncaixe.valido);
    });

    window.addEventListener('pointerup', () => {
      if (!arrasteAtivo) return;
      const { grupoIdx, chapaIdx, pecaIdx, origX, origY, moveu } = arrasteAtivo;
      arrasteAtivo = null;

      if (!moveu || !ultimoPlanoCalculado) return;

      const chapa = ultimoPlanoCalculado?.grupos?.[grupoIdx]?.chapas?.[chapaIdx];
      const peca = chapa?.pecas?.[pecaIdx];
      if (!chapa || !peca) return;

      const serra = obterSerraPlano();
      const encaixe = resolverEncaixeSeccionadora(
        chapa,
        Number(peca.x || 0),
        Number(peca.y || 0),
        Number(peca.largura || 0),
        Number(peca.comprimento || 0),
        pecaIdx,
        serra
      );

      if (!encaixe.valido) {
        peca.x = origX;
        peca.y = origY;
        renderizarChapas(ultimoPlanoCalculado);
        notificar(`Peça ${peca.id} retornou ao lugar: altura incompatível criaria dente na seccionadora.`, 'warning');
        return;
      }

      const xAntes = peca.x;
      const yAntes = peca.y;
      peca.x = origX;
      peca.y = origY;
      salvarSnapshotDesfazer();

      peca.x = Math.round(encaixe.x);
      peca.y = Math.round(encaixe.y);

      recalcularMetricasPlano(ultimoPlanoCalculado);
      renderizarResumo(ultimoPlanoCalculado);
      renderizarChapas(ultimoPlanoCalculado);

      if (Math.abs(xAntes - encaixe.x) > 0.5 || Math.abs(yAntes - encaixe.y) > 0.5) {
        notificar(`Peça ${peca.id} encaixada junto à vizinha (folga da lâmina ${serra} mm).`, 'info');
      }
    });
  }

  function configurarAtalhosTeclado() {
    if (document.body.dataset.corteAtalhosBound === '1') return;
    document.body.dataset.corteAtalhosBound = '1';

    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName ? e.target.tagName : '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) {
        return;
      }
      if (!ultimoPlanoCalculado) return;

      const ctrlOuMeta = e.ctrlKey || e.metaKey;

      if (ctrlOuMeta && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        desfazerUltimaAcao();
        return;
      }

      if (ctrlOuMeta && e.key.toLowerCase() === 'c') {
        if (obterPecaSelecionadaObj()) {
          e.preventDefault();
          copiarPecaSelecionada();
        }
        return;
      }

      if (ctrlOuMeta && e.key.toLowerCase() === 'v') {
        if (pecaCopiada) {
          e.preventDefault();
          colarPecaCopiada();
        }
        return;
      }

      if (!ctrlOuMeta && (e.key === 'Delete' || e.key === 'Backspace')) {
        if (obterPecaSelecionadaObj()) {
          e.preventDefault();
          excluirPecaSelecionada();
        }
        return;
      }

      if (!ctrlOuMeta && (e.key.toLowerCase() === 'r' || e.key.toLowerCase() === 'g')) {
        if (obterPecaSelecionadaObj()) {
          e.preventDefault();
          girarPecaSelecionada90(false);
        }
        return;
      }

      if (!ctrlOuMeta && obterPecaSelecionadaObj()) {
        const passo = e.shiftKey ? 1 : 10;
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          moverPecaSelecionadaComSeta(-passo, 0);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          moverPecaSelecionadaComSeta(passo, 0);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          moverPecaSelecionadaComSeta(0, -passo);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          moverPecaSelecionadaComSeta(0, passo);
        }
      }
    });
  }

  async function consolidarERecalcular(exibirToast = false) {
    if (!window.CorteEngine || typeof window.CorteEngine.gerarPlanoCorte !== 'function') {
      notificar('Motor de otimização indisponível.', 'error');
      return;
    }

    const cfgBase = await obterConfiguracaoBase();
    atualizarBadgeResumo(cfgBase);
    renderizarListaArquivos();

    const loteCompleto = obterLoteConsolidadoCompleto();
    if (loteCompleto.length === 0) {
      ultimoPlanoCalculado = null;
      pecaSelecionada = null;
      pilhaDesfazer = [];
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

    loteCompleto.forEach((arq) => {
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
      loteCompleto.length === 1
        ? `${loteCompleto[0].nome.replace(/\.[^.]+$/, '')}${sufixoMult}`
        : `Lote (${loteCompleto.length} fontes)${sufixoMult}`;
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

    pecaSelecionada = null;
    pilhaDesfazer = [];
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
      arquivosConsolidados: loteCompleto.map((a) => a.nome)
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
        loteCompleto.length > 1
          ? `${loteCompleto.length} fontes consolidadas em ${plano.totalChapas} chapa(s).`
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

    pecaSelecionada = null;
    pilhaDesfazer = [];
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
    itensCorteLivre = [];
    salvarCorteLivreLocal();
    pecaSelecionada = null;
    pilhaDesfazer = [];
    mapaMetaPecas = new Map();
    mapaCoresChave = new Map();
    const inputArquivo = document.getElementById('inputArquivoPecas');
    if (inputArquivo) inputArquivo.value = '';
    limparCamposCorteLivre(true);
    renderizarListaArquivos();
    consolidarERecalcular(false);
    notificar('Arquivos e peças do Corte Livre removidos.', 'info');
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
      notificar('Arquivo .PTX otimizado exportado.', 'success');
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
    pecaSelecionada = null;
    arrasteAtivo = null;
    arrasteFlutuanteAtivo = null;
    posicaoFlutuante = { left: null, top: null };
    pilhaDesfazer = [];
    indiceAlternativaAtual = 0;
    loteArquivos = [];
    itensCorteLivre = lerCorteLivreLocal();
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
    const previewBox = document.getElementById('previewChapasContainer');

    const tabBtnArq = document.getElementById('tabBtnImportarArquivos');
    const tabBtnLivre = document.getElementById('tabBtnCorteLivre');
    const btnOkLivre = document.getElementById('btnOkAdicionarCorteLivre');
    const btnLimparCamposLivre = document.getElementById('btnLimparCamposCorteLivre');
    const listaLivreBox = document.getElementById('listaPecasCorteLivre');

    if (tabBtnArq) {
      tabBtnArq.addEventListener('click', () => alternarAbaOrigem('arquivos'));
    }
    if (tabBtnLivre) {
      tabBtnLivre.addEventListener('click', () => alternarAbaOrigem('corte-livre'));
    }

    ['livreIdPeca', 'livreLarguraMm', 'livreComprimentoMm', 'livreRespeitarVeio'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', atualizarMiniaturaCorteLivre);
        el.addEventListener('change', atualizarMiniaturaCorteLivre);
      }
    });

    if (btnOkLivre) {
      btnOkLivre.addEventListener('click', adicionarPecaCorteLivre);
    }

    if (btnLimparCamposLivre) {
      btnLimparCamposLivre.addEventListener('click', () => limparCamposCorteLivre(false));
    }

    if (listaLivreBox) {
      listaLivreBox.addEventListener('click', async (e) => {
        const btnRem = e.target.closest('button[data-remove-livre]');
        if (!btnRem) return;
        const idx = Number(btnRem.getAttribute('data-remove-livre'));
        if (Number.isInteger(idx) && idx >= 0 && idx < itensCorteLivre.length) {
          itensCorteLivre.splice(idx, 1);
          salvarCorteLivreLocal();
          renderizarListaCorteLivre();
          await consolidarERecalcular(false);
        }
      });
    }

    if (previewBox && !document.getElementById('painelEdicaoPecaContainer')) {
      const divEdicao = document.createElement('div');
      divEdicao.id = 'painelEdicaoPecaContainer';
      divEdicao.className = 'floating-piece-card hidden';
      document.body.appendChild(divEdicao);

      configurarArrastePainelFlutuante(divEdicao);

      divEdicao.addEventListener('click', (e) => {
        if (e.target.closest('#btnFecharSelecaoPeca')) {
          pecaSelecionada = null;
          renderizarChapas(ultimoPlanoCalculado);
        } else if (e.target.closest('#btnGirarPeca90')) {
          girarPecaSelecionada90(false);
        } else if (e.target.closest('#btnExcluirPecaSel')) {
          excluirPecaSelecionada();
        } else if (e.target.closest('#btnAplicarEdicaoPeca')) {
          aplicarEdicaoPecaViaInputs();
        }
      });
    }

    if (previewBox) {
      configurarEventosInterativosSVG(previewBox);
    }

    configurarAtalhosTeclado();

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
      listaBox.addEventListener('click', async (e) => {
        if (e.target.closest('button[data-limpar-livre-chip]')) {
          itensCorteLivre = [];
          salvarCorteLivreLocal();
          renderizarListaCorteLivre();
          await consolidarERecalcular(false);
          return;
        }
        const btnRemove = e.target.closest('button[data-remove-arq]');
        if (!btnRemove) return;
        const idx = Number(btnRemove.getAttribute('data-remove-arq'));
        if (Number.isInteger(idx) && idx >= 0 && idx < loteArquivos.length) {
          loteArquivos.splice(idx, 1);
          reconstruirMapaCores();
          renderizarListaArquivos();
          await consolidarERecalcular(false);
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

    alternarAbaOrigem('arquivos');
    atualizarMiniaturaCorteLivre();
    renderizarListaCorteLivre();

    carregarMateriaisDisponiveis();
    obterConfiguracaoBase().then(async (cfgBase) => {
      if (inputEsp && (!inputEsp.value || Number(inputEsp.value) <= 0)) {
        inputEsp.value = cfgBase.espessuraPadraoMm || 15;
      }
      atualizarBadgeResumo(cfgBase);
      if (itensCorteLivre.length > 0) {
        await consolidarERecalcular(false);
      }
    });
  }

  window.initPlanoCorte = initPlanoCorte;
})();
