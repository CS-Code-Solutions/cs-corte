(function () {
  const PALETA_CORES = [
    { fill: '#dbeafe', stroke: '#1d4ed8', dot: '#2563eb' },
    { fill: '#dcfce7', stroke: '#15803d', dot: '#16a34a' },
    { fill: '#fce7f3', stroke: '#be185d', dot: '#db2777' },
    { fill: '#f3e8ff', stroke: '#7e22ce', dot: '#9333ea' },
    { fill: '#ffedd5', stroke: '#c2410c', dot: '#ea580c' },
    { fill: '#cffafe', stroke: '#0e7490', dot: '#0891b2' },
    { fill: '#fef9c3', stroke: '#a16207', dot: '#ca8a04' },
    { fill: '#e0e7ff', stroke: '#4338ca', dot: '#4f46e5' }
  ];

  function escapar(texto) {
    return window.CorteUtils && typeof window.CorteUtils.escaparHTML === 'function'
      ? window.CorteUtils.escaparHTML(texto)
      : String(texto ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
  }

  function normalizarChave(str) {
    return String(str || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function extrairEtiquetasDoPlano(plano) {
    if (!plano || !Array.isArray(plano.grupos)) return [];

    const mapaCores = new Map();
    function obterCor(peca) {
      const op = String(peca.op || '').trim();
      const origem = String(peca.origem || '').trim();
      const chave = op ? `op:${normalizarChave(op)}` : origem ? `arq:${normalizarChave(origem)}` : 'padrao';
      if (!mapaCores.has(chave)) {
        mapaCores.set(chave, PALETA_CORES[mapaCores.size % PALETA_CORES.length]);
      }
      return mapaCores.get(chave);
    }

    const totaisPorId = new Map();
    plano.grupos.forEach((grupo) => {
      (grupo.chapas || []).forEach((chapa) => {
        (chapa.pecas || []).forEach((peca) => {
          const chaveContagem = `${grupo.material}|${grupo.espessuraChapa}|${peca.id}|${peca.op || ''}`;
          totaisPorId.set(chaveContagem, (totaisPorId.get(chaveContagem) || 0) + 1);
        });
      });
    });

    const contadorAtual = new Map();
    const etiquetas = [];

    plano.grupos.forEach((grupo) => {
      (grupo.chapas || []).forEach((chapa, chapaIdx) => {
        (chapa.pecas || []).forEach((peca) => {
          const chaveContagem = `${grupo.material}|${grupo.espessuraChapa}|${peca.id}|${peca.op || ''}`;
          const total = totaisPorId.get(chaveContagem) || 1;
          const seq = (contadorAtual.get(chaveContagem) || 0) + 1;
          contadorAtual.set(chaveContagem, seq);

          const cor = obterCor(peca);

          etiquetas.push({
            projeto: plano.titulo || 'Plano de Corte',
            rotulo: peca.rotulo || '',
            id: peca.id || 'PECA',
            sequencia: `${seq}/${total}`,
            largura: Number(peca.largura || 0),
            comprimento: Number(peca.comprimento || 0),
            rotacionada: Boolean(peca.rotacionada),
            material: grupo.material || 'MDF',
            espessura: Number(grupo.espessuraChapa || chapa.espessuraChapa || 15),
            chapaNumero: chapaIdx + 1,
            op: String(peca.op || '').trim(),
            origem: String(peca.origem || '').trim(),
            corDot: cor.dot,
            corFill: cor.fill,
            corStroke: cor.stroke
          });
        });
      });
    });

    return etiquetas;
  }

  function gerarHTMLImpressao(plano, etiquetas) {
    const dataAtual = new Date().toLocaleDateString('pt-BR');
    const tituloProjeto = escapar(plano.titulo || 'Plano de Corte');

    const cardsHtml = etiquetas
      .map((et) => {
        const refSecundaria = et.op
          ? `OP: ${escapar(et.op)}`
          : et.origem
          ? escapar(et.origem)
          : tituloProjeto;

        const badgeRot = et.rotacionada ? ' <span class="tag-rot">GIRADA 90°</span>' : '';

        return `
          <article class="etiqueta-item" style="border-left: 6px solid ${et.corDot};">
            <div class="etiqueta-topo">
              <div class="etiqueta-id-wrap">
                ${et.rotulo ? `<span class="etiqueta-letra" style="background:${et.corFill};color:${et.corStroke};border-color:${et.corStroke};">${escapar(et.rotulo)}</span>` : ''}
                <strong class="etiqueta-codigo">${escapar(et.id)}</strong>
              </div>
              <span class="etiqueta-seq">${escapar(et.sequencia)}</span>
            </div>

            <div class="etiqueta-medidas">
              <span>${et.largura} × ${et.comprimento} mm</span>${badgeRot}
            </div>

            <div class="etiqueta-material">
              <span>${escapar(et.material)} — <strong>${et.espessura} mm</strong></span>
              <span class="etiqueta-chapa">Chapa ${et.chapaNumero}</span>
            </div>

            <div class="etiqueta-rodape">
              <span class="etiqueta-ref" title="${refSecundaria}">${refSecundaria}</span>
              <span>${dataAtual}</span>
            </div>
          </article>
        `;
      })
      .join('');

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Etiquetas — ${tituloProjeto}</title>
  <style>
    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      padding: 0;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: #f4f6f9;
      color: #141b24;
    }

    .toolbar-print {
      position: sticky;
      top: 0;
      z-index: 20;
      background: #ffffff;
      border-bottom: 1px solid #d8e0e8;
      padding: 12px 20px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .toolbar-info h1 {
      margin: 0;
      font-size: 16px;
    }

    .toolbar-info p {
      margin: 2px 0 0;
      font-size: 12.5px;
      color: #526071;
    }

    .toolbar-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .toolbar-actions select,
    .toolbar-actions button {
      padding: 7px 12px;
      border-radius: 6px;
      font-size: 13px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
    }

    .toolbar-actions select {
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #141b24;
    }

    .btn-imprimir {
      background: #1e40af;
      color: #ffffff;
      border: 1px solid #1e40af;
    }

    .btn-imprimir:hover {
      background: #17328a;
    }

    .btn-fechar {
      background: #ffffff;
      color: #141b24;
      border: 1px solid #cbd5e1;
    }

    .folha-etiquetas {
      max-width: 210mm;
      margin: 16px auto;
      padding: 8mm;
      background: #ffffff;
      box-shadow: 0 2px 12px rgba(0, 0, 0, 0.08);
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4mm;
    }

    .etiqueta-item {
      border: 1px solid #94a3b8;
      border-radius: 4px;
      padding: 7px 9px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 33mm;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .etiqueta-topo {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      border-bottom: 1px dashed #cbd5e1;
      padding-bottom: 4px;
    }

    .etiqueta-id-wrap {
      display: flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
    }

    .etiqueta-letra {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      height: 20px;
      padding: 0 4px;
      border-radius: 4px;
      border: 1px solid;
      font-size: 11px;
      font-weight: 800;
      flex-shrink: 0;
    }

    .etiqueta-codigo {
      font-size: 13px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .etiqueta-seq {
      font-size: 11px;
      font-weight: 700;
      background: #eef2f6;
      color: #334155;
      padding: 1px 6px;
      border-radius: 999px;
      flex-shrink: 0;
    }

    .etiqueta-medidas {
      margin: 5px 0 3px;
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
    }

    .tag-rot {
      font-size: 9.5px;
      font-weight: 700;
      padding: 1px 4px;
      border-radius: 3px;
      background: #fef3c7;
      color: #92400e;
      border: 1px solid #f59e0b;
    }

    .etiqueta-material {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11.5px;
      color: #334155;
    }

    .etiqueta-chapa {
      font-weight: 700;
      color: #1e40af;
      flex-shrink: 0;
    }

    .etiqueta-rodape {
      margin-top: 5px;
      padding-top: 3px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10px;
      color: #64748b;
    }

    .etiqueta-ref {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 120px;
    }

    /* Modo Térmica (1 etiqueta por página, padrão 80x50mm) */
    body.modo-termica .folha-etiquetas {
      max-width: 84mm;
      padding: 2mm;
      grid-template-columns: 1fr;
      gap: 4mm;
      background: transparent;
      box-shadow: none;
    }

    body.modo-termica .etiqueta-item {
      width: 80mm;
      min-height: 46mm;
      padding: 9px 11px;
      page-break-after: always;
      break-after: page;
    }

    body.modo-termica .etiqueta-medidas {
      font-size: 16px;
    }

    @media print {
      body {
        background: #ffffff;
      }

      .toolbar-print {
        display: none !important;
      }

      .folha-etiquetas {
        margin: 0;
        padding: 4mm;
        max-width: 100%;
        box-shadow: none;
      }

      body.modo-termica .folha-etiquetas {
        padding: 0;
        max-width: none;
      }
    }
  </style>
</head>
<body>
  <header class="toolbar-print">
    <div class="toolbar-info">
      <h1>Etiquetas de Peças — ${tituloProjeto}</h1>
      <p>Total de <strong>${etiquetas.length} etiqueta(s)</strong> geradas a partir do plano ativo.</p>
    </div>
    <div class="toolbar-actions">
      <label for="selectModoEtiqueta" style="font-size:12.5px;font-weight:600;color:#334155;">Formato:</label>
      <select id="selectModoEtiqueta">
        <option value="a4">Folha A4 (3 colunas)</option>
        <option value="termica">Etiqueta Térmica (80 × 50 mm)</option>
      </select>
      <button type="button" class="btn-imprimir" id="btnAcionarPrint">Imprimir Agora</button>
      <button type="button" class="btn-fechar" id="btnFecharJanela">Fechar</button>
    </div>
  </header>

  <main class="folha-etiquetas">
    ${cardsHtml}
  </main>

  <script>
    const selModo = document.getElementById('selectModoEtiqueta');
    const btnPrint = document.getElementById('btnAcionarPrint');
    const btnFechar = document.getElementById('btnFecharJanela');

    if (selModo) {
      selModo.addEventListener('change', function () {
        if (selModo.value === 'termica') {
          document.body.classList.add('modo-termica');
        } else {
          document.body.classList.remove('modo-termica');
        }
      });
    }

    if (btnPrint) {
      btnPrint.addEventListener('click', function () {
        window.print();
      });
    }

    if (btnFechar) {
      btnFechar.addEventListener('click', function () {
        window.close();
      });
    }
  </script>
</body>
</html>`;
  }

  function imprimirEtiquetasPlano(plano) {
    const etiquetas = extrairEtiquetasDoPlano(plano);
    if (etiquetas.length === 0) {
      if (window.CorteUtils && typeof window.CorteUtils.mostrarToast === 'function') {
        window.CorteUtils.mostrarToast('Nenhuma peça alocada para gerar etiquetas.', 'warning');
      }
      return;
    }

    const janela = window.open('', '_blank', 'width=980,height=740');
    if (!janela) {
      if (window.CorteUtils && typeof window.CorteUtils.mostrarToast === 'function') {
        window.CorteUtils.mostrarToast('Permita pop-ups no navegador para abrir as etiquetas.', 'warning');
      }
      return;
    }

    const html = gerarHTMLImpressao(plano, etiquetas);
    janela.document.open();
    janela.document.write(html);
    janela.document.close();
  }

  window.CorteEtiquetas = {
    extrairEtiquetasDoPlano,
    imprimirEtiquetasPlano
  };
})();
