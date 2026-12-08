(function () {
  const { sanitizarNumero } = window.CorteUtils || {};

  function normalizarCabecalho(chave) {
    return String(chave || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  }

  function mapearLinhasParaPecas(linhasBrutas) {
    if (!Array.isArray(linhasBrutas)) return [];

    return linhasBrutas
      .map((row, idx) => {
        const mapa = {};
        Object.keys(row || {}).forEach((k) => {
          mapa[normalizarCabecalho(k)] = row[k];
        });

        const id = String(mapa.id || mapa.codigo || mapa.peca || mapa.nome || `P${idx + 1}`).trim();
        const descricao = String(mapa.descricao || mapa.peca || mapa.nome || id).trim();
        const comprimento = sanitizarNumero(
          mapa.comprimento ?? mapa.altura ?? mapa.comp ?? mapa.x ?? 0,
          0,
          1,
          10000
        );
        const largura = sanitizarNumero(
          mapa.largura ?? mapa.larg ?? mapa.y ?? 0,
          0,
          1,
          10000
        );
        const quantidade = Math.max(
          1,
          Math.floor(sanitizarNumero(mapa.quantidade ?? mapa.qtd ?? mapa.qtde ?? 1, 1, 1, 5000))
        );
        const material = String(
          mapa.material || mapa.codigomaterial || mapa.chapa || 'MDF-PADRAO'
        ).trim();

        const veioRaw = String(mapa.veio || mapa.sentidoveio || mapa.girar || '').toLowerCase();
        const veioObrigatorio =
          veioRaw === 'sim' ||
          veioRaw === 's' ||
          veioRaw === '1' ||
          veioRaw === 'fixo' ||
          veioRaw === 'nao_girar';

        const fitaBorda = String(mapa.fitaborda || mapa.fita || mapa.borda || '').trim();

        return {
          id,
          descricao,
          comprimento,
          largura,
          quantidade,
          material,
          veioObrigatorio,
          fitaBorda
        };
      })
      .filter((p) => p.comprimento > 0 && p.largura > 0);
  }

  function parseCSVTexto(texto) {
    const linhas = String(texto || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (linhas.length < 2) return [];
    const separador = linhas[0].includes(';') ? ';' : ',';
    const headers = linhas[0].split(separador).map((h) => h.replace(/^"|"$/g, '').trim());

    const objetos = [];
    for (let i = 1; i < linhas.length; i += 1) {
      const cols = linhas[i].split(separador).map((c) => c.replace(/^"|"$/g, '').trim());
      const obj = {};
      headers.forEach((h, colIdx) => {
        obj[h] = cols[colIdx] ?? '';
      });
      objetos.push(obj);
    }
    return mapearLinhasParaPecas(objetos);
  }

  async function lerArquivoPecas(file) {
    if (!file) throw new Error('Nenhum arquivo selecionado.');
    const nome = file.name.toLowerCase();

    if (nome.endsWith('.csv') || nome.endsWith('.txt')) {
      const texto = await file.text();
      return parseCSVTexto(texto);
    }

    if (nome.endsWith('.xls') || nome.endsWith('.xlsx')) {
      if (!window.XLSX) {
        throw new Error('Leitor de planilhas XLS/XLSX indisponível no momento.');
      }
      const buffer = await file.arrayBuffer();
      const workbook = window.XLSX.read(buffer, { type: 'array' });
      const primeiraAba = workbook.SheetNames[0];
      const sheet = workbook.Sheets[primeiraAba];
      const jsonLinhas = window.XLSX.utils.sheet_to_json(sheet, { defval: '' });
      return mapearLinhasParaPecas(jsonLinhas);
    }

    throw new Error('Formato não suportado. Envie arquivo .CSV, .XLS ou .XLSX.');
  }

  function gerarConteudoPTX(plano) {
    if (!plano || !Array.isArray(plano.materiais)) return '';
    const cfg = plano.configuracaoAplicada || {};
    const linhas = [];

    linhas.push('[CABECALHO]');
    linhas.push(`VERSAO=1.0`);
    linhas.push(`DATA=${plano.geradoEm}`);
    linhas.push(`ESPESSURA_MM=${cfg.espessuraPadraoMm || 15}`);
    linhas.push(`SERRA_KERF_MM=${cfg.serraKerfMm || 3.5}`);
    linhas.push(`REFILO_MM=${cfg.refiloMm || 5}`);
    linhas.push(`TOTAL_CHAPAS=${plano.totalChapasGeral || 0}`);
    linhas.push(`APROVEITAMENTO_MEDIO=${plano.aproveitamentoMedio || 0}`);
    linhas.push('');

    plano.materiais.forEach((mat) => {
      linhas.push(`[MATERIAL]`);
      linhas.push(`CODIGO=${mat.codigoMaterial}`);
      linhas.push(`NOME=${mat.nomeMaterial}`);
      linhas.push(`ESPESSURA_MM=${mat.espessuraMm}`);
      linhas.push(`TOTAL_CHAPAS=${mat.totalChapas}`);

      mat.chapas.forEach((chapa) => {
        linhas.push(
          `CHAPA;NUM=${chapa.numero};COMP=${chapa.comprimentoChapaMm};LARG=${chapa.larguraChapaMm};ESP=${chapa.espessuraMm};APROV=${chapa.aproveitamentoPct}`
        );
        chapa.pecasAlocadas.forEach((p, i) => {
          linhas.push(
            `PECA;SEQ=${i + 1};ID=${p.idOriginal};DESC=${p.descricao};X=${p.x};Y=${p.y};COMP=${p.larguraPlot};LARG=${p.alturaPlot};GIRADA=${p.girada ? 1 : 0};FITA=${p.fitaBorda || ''}`
          );
        });
        chapa.cortesGuilhotina.forEach((c, idx) => {
          linhas.push(
            `CORTE;SEQ=${idx + 1};TIPO=${c.tipo};X1=${c.x1};Y1=${c.y1};X2=${c.x2};Y2=${c.y2}`
          );
        });
      });
      linhas.push('');
    });

    return linhas.join('\r\n');
  }

  function baixarArquivoPTX(plano, nomeBase = 'plano-corte') {
    const conteudo = gerarConteudoPTX(plano);
    const blob = new Blob([conteudo], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const nomeSeguro = String(nomeBase || 'plano-corte').replace(/[^a-zA-Z0-9_-]/g, '_');
    link.href = url;
    link.download = `${nomeSeguro}.ptx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  window.CorteArquivos = {
    lerArquivoPecas,
    gerarConteudoPTX,
    baixarArquivoPTX
  };
})();

