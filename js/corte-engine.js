(function () {
  /**
   * Motor de corte guilhotinado (serra circular) com agrupamento por material,
   * desconto de serra (kerf), refilo, veio da madeira e espessura configurável.
   */
  function calcularPlanoDeCorte(pecasEntrada, opcoes = {}) {
    const cfgBase = window.CorteFirebase ? window.CorteFirebase.getConfigCache() : {};
    const config = {
      espessuraPadraoMm: Number(opcoes.espessuraPadraoMm ?? cfgBase.espessuraPadraoMm ?? 15),
      serraKerfMm: Number(opcoes.serraKerfMm ?? cfgBase.serraKerfMm ?? 3.5),
      refiloMm: Number(opcoes.refiloMm ?? cfgBase.refiloMm ?? 5),
      larguraChapaPadraoMm: Number(opcoes.larguraChapaPadraoMm ?? cfgBase.larguraChapaPadraoMm ?? 1850),
      comprimentoChapaPadraoMm: Number(opcoes.comprimentoChapaPadraoMm ?? cfgBase.comprimentoChapaPadraoMm ?? 2750),
      sobraMinimaMm: Number(opcoes.sobraMinimaMm ?? cfgBase.sobraMinimaMm ?? 300),
      materiaisCadastrados: Array.isArray(opcoes.materiaisCadastrados) ? opcoes.materiaisCadastrados : []
    };

    const gruposPorMaterial = new Map();
    const pecasInvalidas = [];

    pecasEntrada.forEach((item, idx) => {
      const materialKey = String(item.material || 'PADRAO').trim().toUpperCase();
      const matCadastro = config.materiaisCadastrados.find(
        (m) =>
          String(m.codigoMaterial || '').toUpperCase() === materialKey ||
          String(m.nome || '').toUpperCase() === materialKey
      );

      const larguraChapa = Number(matCadastro?.larguraChapaMm || config.larguraChapaPadraoMm);
      const comprimentoChapa = Number(matCadastro?.comprimentoChapaMm || config.comprimentoChapaPadraoMm);
      const espessuraFinal = Number(config.espessuraPadraoMm || matCadastro?.espessuraMm || 15);

      const larguraUtil = Math.max(0, larguraChapa - config.refiloMm * 2);
      const comprimentoUtil = Math.max(0, comprimentoChapa - config.refiloMm * 2);

      const qtd = Math.max(1, Math.floor(Number(item.quantidade || 1)));
      const largPeca = Number(item.largura || 0);
      const compPeca = Number(item.comprimento || 0);
      const veioObrigatorio = Boolean(item.veioObrigatorio);

      if (largPeca <= 0 || compPeca <= 0) {
        pecasInvalidas.push({ ...item, motivo: 'Dimensões inválidas' });
        return;
      }

      const cabeNormal = largPeca <= larguraUtil && compPeca <= comprimentoUtil;
      const cabeGirada = !veioObrigatorio && compPeca <= larguraUtil && largPeca <= comprimentoUtil;

      if (!cabeNormal && !cabeGirada) {
        pecasInvalidas.push({
          ...item,
          motivo: `Excede a área útil da chapa (${comprimentoUtil} x ${larguraUtil} mm)`
        });
        return;
      }

      if (!gruposPorMaterial.has(materialKey)) {
        gruposPorMaterial.set(materialKey, {
          codigoMaterial: matCadastro?.codigoMaterial || materialKey,
          nomeMaterial: matCadastro?.nome || item.material || materialKey,
          espessuraMm: espessuraFinal,
          larguraChapaMm: larguraChapa,
          comprimentoChapaMm: comprimentoChapa,
          larguraUtilMm: larguraUtil,
          comprimentoUtilMm: comprimentoUtil,
          itens: []
        });
      }

      const grupo = gruposPorMaterial.get(materialKey);
      for (let q = 1; q <= qtd; q += 1) {
        grupo.itens.push({
          uidPeca: `${item.id || `P${idx + 1}`}-${q}`,
          idOriginal: item.id || `P${idx + 1}`,
          descricao: item.descricao || item.id || `Peça ${idx + 1}`,
          largura: largPeca,
          comprimento: compPeca,
          veioObrigatorio,
          fitaBorda: item.fitaBorda || ''
        });
      }
    });

    const resultadosMateriais = [];
    let totalChapasGeral = 0;
    let somaAproveitamento = 0;

    gruposPorMaterial.forEach((grupo) => {
      // Ordena por maior lado e maior área para formar faixas guilhotinadas mais limpas
      const itensOrdenados = [...grupo.itens].sort((a, b) => {
        const maxA = Math.max(a.largura, a.comprimento);
        const maxB = Math.max(b.largura, b.comprimento);
        if (maxB !== maxA) return maxB - maxA;
        return b.largura * b.comprimento - a.largura * a.comprimento;
      });

      const chapas = [];

      function criarNovaChapa(numero) {
        return {
          numero,
          codigoMaterial: grupo.codigoMaterial,
          nomeMaterial: grupo.nomeMaterial,
          espessuraMm: grupo.espessuraMm,
          larguraChapaMm: grupo.larguraChapaMm,
          comprimentoChapaMm: grupo.comprimentoChapaMm,
          refiloMm: config.refiloMm,
          faixas: [],
          pecasAlocadas: [],
          cortesGuilhotina: [],
          yAtual: config.refiloMm,
          yLimite: grupo.larguraChapaMm - config.refiloMm,
          xInicio: config.refiloMm,
          xLimite: grupo.comprimentoChapaMm - config.refiloMm
        };
      }

      function tentarEncaixarNaChapa(chapa, peca) {
        const orientacoes = [{ w: peca.comprimento, h: peca.largura, girada: false }];
        if (!peca.veioObrigatorio && peca.comprimento !== peca.largura) {
          orientacoes.push({ w: peca.largura, h: peca.comprimento, girada: true });
        }

        // 1. Tenta encaixar em uma faixa guilhotinada já aberta na chapa
        for (const faixa of chapa.faixas) {
          for (const ori of orientacoes) {
            if (ori.h <= faixa.altura && faixa.xAtual + ori.w <= chapa.xLimite) {
              const xPos = faixa.xAtual;
              const yPos = faixa.y;

              chapa.pecasAlocadas.push({
                ...peca,
                x: xPos,
                y: yPos,
                larguraPlot: ori.w,
                alturaPlot: ori.h,
                girada: ori.girada
              });

              faixa.xAtual += ori.w + config.serraKerfMm;
              if (faixa.xAtual <= chapa.xLimite) {
                chapa.cortesGuilhotina.push({
                  tipo: 'V',
                  x1: faixa.xAtual - config.serraKerfMm / 2,
                  y1: faixa.y,
                  x2: faixa.xAtual - config.serraKerfMm / 2,
                  y2: faixa.y + faixa.altura
                });
              }
              return true;
            }
          }
        }

        // 2. Abre nova faixa horizontal guilhotinada na chapa
        for (const ori of orientacoes) {
          if (chapa.yAtual + ori.h <= chapa.yLimite && chapa.xInicio + ori.w <= chapa.xLimite) {
            const novaFaixa = {
              y: chapa.yAtual,
              altura: ori.h,
              xAtual: chapa.xInicio + ori.w + config.serraKerfMm
            };
            chapa.faixas.push(novaFaixa);

            chapa.pecasAlocadas.push({
              ...peca,
              x: chapa.xInicio,
              y: novaFaixa.y,
              larguraPlot: ori.w,
              alturaPlot: ori.h,
              girada: ori.girada
            });

            if (novaFaixa.xAtual <= chapa.xLimite) {
              chapa.cortesGuilhotina.push({
                tipo: 'V',
                x1: novaFaixa.xAtual - config.serraKerfMm / 2,
                y1: novaFaixa.y,
                x2: novaFaixa.xAtual - config.serraKerfMm / 2,
                y2: novaFaixa.y + novaFaixa.altura
              });
            }

            chapa.yAtual += ori.h + config.serraKerfMm;
            if (chapa.yAtual <= chapa.yLimite) {
              chapa.cortesGuilhotina.push({
                tipo: 'H',
                x1: chapa.xInicio,
                y1: chapa.yAtual - config.serraKerfMm / 2,
                x2: chapa.xLimite,
                y2: chapa.yAtual - config.serraKerfMm / 2
              });
            }
            return true;
          }
        }

        return false;
      }

      itensOrdenados.forEach((peca) => {
        let alocada = false;
        for (const chapa of chapas) {
          if (tentarEncaixarNaChapa(chapa, peca)) {
            alocada = true;
            break;
          }
        }
        if (!alocada) {
          const nova = criarNovaChapa(chapas.length + 1);
          tentarEncaixarNaChapa(nova, peca);
          chapas.push(nova);
        }
      });

      const areaTotalChapa = grupo.larguraChapaMm * grupo.comprimentoChapaMm;
      chapas.forEach((chapa) => {
        const areaPecas = chapa.pecasAlocadas.reduce(
          (acc, p) => acc + p.larguraPlot * p.alturaPlot,
          0
        );
        const aproveitamento = areaTotalChapa > 0 ? Number(((areaPecas / areaTotalChapa) * 100).toFixed(1)) : 0;
        const sobraInferiorAltura = Math.max(0, chapa.yLimite - chapa.yAtual);
        const sobraUtil =
          sobraInferiorAltura >= config.sobraMinimaMm && grupo.comprimentoUtilMm >= config.sobraMinimaMm
            ? {
                comprimentoMm: grupo.comprimentoUtilMm,
                larguraMm: Math.round(sobraInferiorAltura)
              }
            : null;

        chapa.aproveitamentoPct = aproveitamento;
        chapa.sobraUtil = sobraUtil;
        totalChapasGeral += 1;
        somaAproveitamento += aproveitamento;
      });

      resultadosMateriais.push({
        codigoMaterial: grupo.codigoMaterial,
        nomeMaterial: grupo.nomeMaterial,
        espessuraMm: grupo.espessuraMm,
        totalPecas: grupo.itens.length,
        totalChapas: chapas.length,
        chapas
      });
    });

    const aproveitamentoMedio =
      totalChapasGeral > 0 ? Number((somaAproveitamento / totalChapasGeral).toFixed(1)) : 0;

    return {
      geradoEm: new Date().toISOString(),
      configuracaoAplicada: config,
      totalChapasGeral,
      aproveitamentoMedio,
      materiais: resultadosMateriais,
      pecasInvalidas
    };
  }

  window.CorteEngine = {
    calcularPlanoDeCorte
  };
})();

