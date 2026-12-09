(function () {
  function normalizarCabecalho(chave) {
    return String(chave || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  function normalizarValorSimples(valor) {
    return String(valor ?? '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function parseNumero(valor) {
    if (typeof valor === 'number') return Number.isFinite(valor) ? valor : NaN;
    const limpo = String(valor ?? '')
      .trim()
      .replace(/\s+/g, '')
      .replace(',', '.');
    if (!limpo) return NaN;
    const num = Number(limpo);
    return Number.isFinite(num) ? num : NaN;
  }

  function detectarSeparadorCSV(linha) {
    const virgulas = (linha.match(/,/g) || []).length;
    const pontoVirgula = (linha.match(/;/g) || []).length;
    const tabs = (linha.match(/\t/g) || []).length;
    if (pontoVirgula >= virgulas && pontoVirgula >= tabs) return ';';
    if (tabs > virgulas) return '\t';
    return ',';
  }

  function quebrarLinhaCSV(linha, sep) {
    const resultado = [];
    let atual = '';
    let entreAspas = false;

    for (let i = 0; i < linha.length; i++) {
      const ch = linha[i];
      if (ch === '"') {
        if (entreAspas && linha[i + 1] === '"') {
          atual += '"';
          i++;
        } else {
          entreAspas = !entreAspas;
        }
      } else if (ch === sep && !entreAspas) {
        resultado.push(atual.trim());
        atual = '';
      } else {
        atual += ch;
      }
    }
    resultado.push(atual.trim());
    return resultado;
  }

  function converterLinhasCSVParaObjetos(texto) {
    const linhas = String(texto || '')
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (linhas.length < 2) {
      throw new Error('O ficheiro CSV não contém cabeçalho e linhas de peças.');
    }

    const sep = detectarSeparadorCSV(linhas[0]);
    const cabecalhos = quebrarLinhaCSV(linhas[0], sep).map(normalizarCabecalho);

    return linhas.slice(1).map((linha, idx) => {
      const valores = quebrarLinhaCSV(linha, sep);
      const obj = { __linha: idx + 2 };
      cabecalhos.forEach((col, cIdx) => {
        if (col) obj[col] = valores[cIdx] ?? '';
      });
      return obj;
    });
  }

  function interpretarVeioRegistro(reg) {
    const bruto = normalizarValorSimples(
      reg.veio ??
        reg.grao ??
        reg.sentido ??
        reg.sentidoveio ??
        reg.sentidograo ??
        reg.bloqueargiro ??
        reg.travarveio ??
        ''
    );

    const valoresAtivos = new Set([
      'sim',
      's',
      'true',
      '1',
      'yes',
      'y',
      'travado',
      'fixo',
      'veio',
      'grao',
      'comprimento',
      'comp',
      'largura',
      'larg',
      'v',
      'h',
      'vertical',
      'horizontal'
    ]);

    const respeitarVeio = valoresAtivos.has(bruto);
    let orientacaoVeio = 'livre';

    if (respeitarVeio) {
      if (bruto === 'largura' || bruto === 'larg' || bruto === 'h' || bruto === 'horizontal') {
        orientacaoVeio = 'largura';
      } else {
        orientacaoVeio = 'comprimento';
      }
    }

    return {
      veio: String(
        reg.veio ?? reg.grao ?? reg.sentido ?? reg.sentidoveio ?? reg.travarveio ?? ''
      ).trim(),
      respeitarVeio,
      orientacaoVeio
    };
  }

  function mapearPecas(registros, origemArquivo) {
    const pecasValidas = [];
    const pecasInvalidas = [];

    registros.forEach((reg, idx) => {
      const linhaNum = reg.__linha || idx + 2;
      const id = String(
        reg.id || reg.peca || reg.codigo || reg.cod || reg.nome || reg.descricao || `P${idx + 1}`
      ).trim();

      const comprimento = parseNumero(
        reg.comprimento ?? reg.comp ?? reg.length ?? reg.altura ?? reg.c
      );
      const largura = parseNumero(
        reg.largura ?? reg.larg ?? reg.width ?? reg.l
      );
      const qtdBruta = reg.quantidade ?? reg.qtd ?? reg.qtde ?? reg.quant ?? reg.qty ?? 1;
      const quantidade = parseInt(parseNumero(qtdBruta), 10);
      const material = String(
        reg.material || reg.mat || reg.chapa || reg.mdf || ''
      ).trim();
      const op = String(
        reg.op || reg.ordem || reg.ordemproducao || reg.os || reg.pedido || ''
      ).trim();
      const infoVeio = interpretarVeioRegistro(reg);

      if (!Number.isFinite(comprimento) || comprimento <= 0 || !Number.isFinite(largura) || largura <= 0) {
        pecasInvalidas.push({
          id: `${id} (${origemArquivo} · L${linhaNum})`,
          motivo: 'Comprimento ou largura inválidos/zerados.'
        });
        return;
      }

      if (!Number.isFinite(quantidade) || quantidade <= 0) {
        pecasInvalidas.push({
          id: `${id} (${origemArquivo} · L${linhaNum})`,
          motivo: 'Quantidade inválida.'
        });
        return;
      }

      pecasValidas.push({
        id,
        comprimento,
        largura,
        quantidade,
        material,
        op,
        veio: infoVeio.veio,
        respeitarVeio: infoVeio.respeitarVeio,
        orientacaoVeio: infoVeio.orientacaoVeio,
        origem: origemArquivo
      });
    });

    return { pecasValidas, pecasInvalidas };
  }

  function lerTextoArquivo(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Não foi possível ler o ficheiro selecionado.'));
      reader.readAsText(file, 'UTF-8');
    });
  }

  function lerArrayBufferArquivo(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Não foi possível ler a planilha selecionada.'));
      reader.readAsArrayBuffer(file);
    });
  }

  async function lerArquivoPecas(file) {
    if (!file) {
      throw new Error('Nenhum ficheiro selecionado.');
    }

    const nomeArquivo = String(file.name || 'arquivo');
    const nomeLower = nomeArquivo.toLowerCase();
    const extensaoValida =
      nomeLower.endsWith('.csv') ||
      nomeLower.endsWith('.xls') ||
      nomeLower.endsWith('.xlsx') ||
      nomeLower.endsWith('.txt');

    if (!extensaoValida) {
      throw new Error(`Formato não suportado em "${nomeArquivo}". Utilize .CSV, .XLS ou .XLSX.`);
    }

    const ehPlanilhaExcel = nomeLower.endsWith('.xls') || nomeLower.endsWith('.xlsx');

    if (ehPlanilhaExcel && typeof window.XLSX !== 'undefined') {
      const buffer = await lerArrayBufferArquivo(file);
      const wb = window.XLSX.read(buffer, { type: 'array' });
      const primeiraAba = wb.SheetNames[0];
      if (!primeiraAba) {
        throw new Error(`A planilha "${nomeArquivo}" não possui abas com dados.`);
      }
      const linhasBrutas = window.XLSX.utils.sheet_to_json(wb.Sheets[primeiraAba], {
        defval: '',
        raw: false
      });

      const registros = linhasBrutas.map((row, idx) => {
        const obj = { __linha: idx + 2 };
        Object.keys(row).forEach((k) => {
          const norm = normalizarCabecalho(k);
          if (norm) obj[norm] = row[k];
        });
        return obj;
      });

      return mapearPecas(registros, nomeArquivo);
    }

    const texto = await lerTextoArquivo(file);
    const registros = converterLinhasCSVParaObjetos(texto);
    return mapearPecas(registros, nomeArquivo);
  }

  async function lerMultiplosArquivosPecas(fileList) {
    const arquivos = Array.from(fileList || []);
    if (arquivos.length === 0) {
      throw new Error('Nenhum ficheiro selecionado.');
    }

    const todasValidas = [];
    const todasInvalidas = [];
    const resumoArquivos = [];

    for (const file of arquivos) {
      const res = await lerArquivoPecas(file);
      todasValidas.push(...res.pecasValidas);
      todasInvalidas.push(...res.pecasInvalidas);
      resumoArquivos.push({
        nome: file.name,
        totalPecas: res.pecasValidas.reduce((acc, p) => acc + (p.quantidade || 1), 0),
        linhasInvalidas: res.pecasInvalidas.length
      });
    }

    return {
      pecasValidas: todasValidas,
      pecasInvalidas: todasInvalidas,
      arquivos: resumoArquivos
    };
  }

  function gerarConteudoPTX(plano) {
    const linhas = [];
    linhas.push(`; PROJETO: ${plano.titulo || 'Plano de Corte'}`);
    linhas.push(`; SERRA (KERF): ${plano.configuracao.espessuraSerra} mm`);
    linhas.push(`; REFILO: ${plano.configuracao.margemRefilo} mm`);
    linhas.push(`; SENTIDO CHAPA: ${plano.configuracao.sentidoChapa || 'padrao'}`);
    linhas.push(`; SENTIDO VEIO: ${plano.configuracao.sentidoVeio || 'livre'}`);
    linhas.push('');

    (plano.grupos || []).forEach((grupo) => {
      linhas.push(`[MATERIAL: ${grupo.material} | ESPESSURA: ${grupo.espessuraChapa} mm]`);
      (grupo.chapas || []).forEach((chapa, idx) => {
        linhas.push(`CHAPA ${idx + 1}: L=${chapa.largura} C=${chapa.comprimento} E=${chapa.espessuraChapa}`);
        (chapa.pecas || []).forEach((peca) => {
          const rot = peca.rotacionada ? 'ROT=1' : 'ROT=0';
          const veioTag = peca.respeitarVeio ? ' VEIO=1' : '';
          const tag = peca.rotulo ? `TAG=${peca.rotulo} ` : '';
          const opInfo = peca.op ? ` OP=${peca.op}` : '';
          const arqInfo = peca.origem ? ` ARQ="${peca.origem}"` : '';
          linhas.push(
            `PECA ${tag}ID=${peca.id} X=${peca.x.toFixed(1)} Y=${peca.y.toFixed(1)} L=${peca.largura} C=${peca.comprimento} ${rot}${veioTag}${opInfo}${arqInfo}`
          );
        });
        (chapa.sequenciaCortes || []).forEach((passo, pIdx) => {
          linhas.push(`; PASSO ${pIdx + 1} (CHAPA ${idx + 1}): ${passo}`);
        });
      });
      linhas.push('');
    });

    return linhas.join('\r\n');
  }

  function baixarArquivoPTX(plano) {
    const conteudo = gerarConteudoPTX(plano);
    const blob = new Blob([conteudo], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = String(plano.titulo || 'plano-corte')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-|-$/g, '') || 'plano-corte';

    a.href = url;
    a.download = `${slug}.ptx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.CorteArquivos = {
    lerArquivoPecas,
    lerMultiplosArquivosPecas,
    gerarConteudoPTX,
    baixarArquivoPTX
  };
})();
