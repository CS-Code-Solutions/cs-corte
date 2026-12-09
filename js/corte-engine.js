(function () {
  function montarSequenciaCortes(chapa, serra, refilo) {
    const passos = [];
    const pecas = Array.isArray(chapa.pecas) ? chapa.pecas : [];
    if (pecas.length === 0) return passos;

    passos.push(
      `Posicione a chapa (${chapa.largura} × ${chapa.comprimento} mm, refilo ${refilo} mm). Toda medida é o tamanho final; a lâmina (${serra} mm) desconta do lado do descarte.`
    );

    const faixasMap = new Map();
    pecas.forEach((p) => {
      const chaveY = Number(p.y).toFixed(1);
      if (!faixasMap.has(chaveY)) {
        faixasMap.set(chaveY, {
          y: p.y,
          altura: p.comprimento,
          pecas: []
        });
      }
      const faixa = faixasMap.get(chaveY);
      faixa.altura = Math.max(faixa.altura, p.comprimento);
      faixa.pecas.push(p);
    });

    const faixas = Array.from(faixasMap.values()).sort((a, b) => a.y - b.y);
    let letraCodigo = 65; // 'A'

    faixas.forEach((faixa, fIdx) => {
      const ordenadasX = [...faixa.pecas].sort((a, b) => a.x - b.x);
      ordenadasX.forEach((peca) => {
        if (!peca.rotulo) {
          peca.rotulo = String.fromCharCode(letraCodigo++);
        }
      });

      const limiteY = (faixa.y + faixa.altura).toFixed(1);
      const idsFaixa = ordenadasX.map((p) => `${p.rotulo} (${p.id})`).join(', ');
      passos.push(
        `Faixa ${fIdx + 1}: corte horizontal de referência em Y = ${limiteY} mm para definir a altura útil (${faixa.altura.toFixed(1)} mm), liberando: ${idsFaixa}.`
      );

      // Agrupa peças iguais dentro da mesma faixa
      const gruposIguais = [];
      ordenadasX.forEach((peca) => {
        const ultimo = gruposIguais[gruposIguais.length - 1];
        if (
          ultimo &&
          ultimo.largura === peca.largura &&
          ultimo.comprimento === peca.comprimento &&
          ultimo.rotacionada === peca.rotacionada
        ) {
          ultimo.itens.push(peca);
        } else {
          gruposIguais.push({
            largura: peca.largura,
            comprimento: peca.comprimento,
            rotacionada: peca.rotacionada,
            itens: [peca]
          });
        }
      });

      gruposIguais.forEach((grp) => {
        const rotulos = grp.itens.map((i) => i.rotulo).join(', ');
        const corteX = (grp.itens[grp.itens.length - 1].x + grp.largura).toFixed(1);
        if (grp.itens.length > 1) {
          passos.push(
            `Sequência de ${grp.itens.length} cortes iguais (${grp.largura} × ${grp.comprimento} mm) até X = ${corteX} mm, gerando as peças [${rotulos}].`
          );
        } else {
          const unico = grp.itens[0];
          passos.push(
            `Corte transversal/divisor em X = ${corteX} mm (${grp.largura} × ${grp.comprimento} mm) para produzir a peça [${unico.rotulo} — ${unico.id}].`
          );
        }
      });

      const ultimaPecaFaixa = ordenadasX[ordenadasX.length - 1];
      const sobraX = chapa.largura - refilo - (ultimaPecaFaixa.x + ultimaPecaFaixa.largura);
      if (sobraX >= 120) {
        const retalho = {
          id: `RET-F${fIdx + 1}`,
          x: ultimaPecaFaixa.x + ultimaPecaFaixa.largura + serra,
          y: faixa.y,
          largura: Math.max(0, sobraX - serra),
          comprimento: faixa.altura
        };
        if (retalho.largura >= 120) {
          chapa.retalhos.push(retalho);
          passos.push(
            `Separe como retalho (${retalho.id}): ${retalho.largura.toFixed(0)} × ${retalho.comprimento.toFixed(0)} mm na faixa ${fIdx + 1} (não corte junto às peças).`
          );
        }
      }
    });

    const ultimaFaixa = faixas[faixas.length - 1];
    const sobraY = chapa.comprimento - refilo - (ultimaFaixa.y + ultimaFaixa.altura);
    const largUtil = Math.max(0, chapa.largura - refilo * 2);
    if (sobraY >= 150 && largUtil >= 150) {
      const retalhoBase = {
        id: 'RET-BASE',
        x: refilo,
        y: ultimaFaixa.y + ultimaFaixa.altura + serra,
        largura: largUtil,
        comprimento: Math.max(0, sobraY - serra)
      };
      if (retalhoBase.comprimento >= 150) {
        chapa.retalhos.push(retalhoBase);
        passos.push(
          `Retalho final da chapa (${retalhoBase.id}): ${retalhoBase.largura.toFixed(0)} × ${retalhoBase.comprimento.toFixed(0)} mm — separe para reaproveitamento.`
        );
      }
    }

    return passos;
  }

  function obterOrientacoesPermitidas(item, sentidoChapa, largUtil, compUtil) {
    const travarPorVeio =
      item.respeitarVeio === true ||
      item.permitirRotacao === false ||
      item.orientacaoVeio === 'comprimento' ||
      item.orientacaoVeio === 'largura';

    if (travarPorVeio) {
      // Mantém a orientação original da peça sem girar 90°
      const w = item.largura;
      const h = item.comprimento;
      return [{ w, h, rot: false }].filter((o) => o.w <= largUtil && o.h <= compUtil);
    }

    if (sentidoChapa === 'comprido') {
      return [
        { w: item.comprimento, h: item.largura, rot: true },
        { w: item.largura, h: item.comprimento, rot: false }
      ].filter((o) => o.w <= largUtil && o.h <= compUtil);
    }

    return [
      { w: item.largura, h: item.comprimento, rot: false },
      { w: item.comprimento, h: item.largura, rot: true }
    ].filter((o) => o.w <= largUtil && o.h <= compUtil);
  }

  function calcularEstrategia(pecas, cfg, estrategia) {
    const {
      serra,
      larguraPlano,
      comprimentoPlano,
      largUtil,
      compUtil,
      refilo,
      sentidoChapa
    } = cfg;

    const porGrupo = new Map();

    pecas.forEach((peca) => {
      const material = String(peca.material || 'MDF').trim() || 'MDF';
      const espChapa = Number(peca.espessuraChapa) > 0 ? Number(peca.espessuraChapa) : 15;
      const chave = `${material.toLowerCase()}__${espChapa}`;

      if (!porGrupo.has(chave)) {
        porGrupo.set(chave, {
          material,
          espessuraChapa: espChapa,
          itens: []
        });
      }

      const qtd = Math.max(1, parseInt(peca.quantidade || 1, 10));
      for (let i = 0; i < qtd; i++) {
        porGrupo.get(chave).itens.push({
          id: peca.id || `P${i + 1}`,
          comprimento: Number(peca.comprimento),
          largura: Number(peca.largura),
          material,
          espessuraChapa: espChapa,
          op: peca.op || '',
          origem: peca.origem || '',
          respeitarVeio: Boolean(peca.respeitarVeio),
          permitirRotacao: peca.permitirRotacao !== false && !peca.respeitarVeio,
          orientacaoVeio: peca.orientacaoVeio || 'livre'
        });
      }
    });

    const grupos = [];
    let totalChapas = 0;
    let totalPecasAlocadas = 0;
    let somaAproveitamento = 0;
    let maiorRetalhoArea = 0;

    porGrupo.forEach((grupo) => {
      const ordenadas = [...grupo.itens].sort((a, b) => {
        if (estrategia === 'largura') {
          return Math.max(b.largura, b.comprimento) - Math.max(a.largura, a.comprimento);
        }
        if (estrategia === 'area') {
          return b.largura * b.comprimento - a.largura * a.comprimento;
        }
        return Math.max(b.comprimento, b.largura) - Math.max(a.comprimento, a.largura);
      });

      const chapas = [];

      function criarNovaChapa() {
        return {
          comprimento: comprimentoPlano,
          largura: larguraPlano,
          sentidoChapa,
          espessuraChapa: grupo.espessuraChapa,
          cursorX: refilo,
          cursorY: refilo,
          alturaFaixa: 0,
          pecas: [],
          retalhos: [],
          sequenciaCortes: []
        };
      }

      ordenadas.forEach((item) => {
        let alocado = false;
        const orientacoes = obterOrientacoesPermitidas(item, sentidoChapa, largUtil, compUtil);

        for (const chapa of chapas) {
          for (const ori of orientacoes) {
            const precisaSerraX = chapa.pecas.length > 0 ? serra : 0;
            if (
              chapa.cursorX + precisaSerraX + ori.w <= refilo + largUtil &&
              chapa.cursorY + ori.h <= refilo + compUtil
            ) {
              const x = chapa.cursorX + precisaSerraX;
              const y = chapa.cursorY;
              chapa.pecas.push({
                id: item.id,
                x,
                y,
                largura: ori.w,
                comprimento: ori.h,
                rotacionada: ori.rot,
                respeitarVeio: item.respeitarVeio,
                orientacaoVeio: item.orientacaoVeio,
                op: item.op,
                origem: item.origem,
                espessuraChapa: grupo.espessuraChapa
              });
              chapa.cursorX = x + ori.w;
              chapa.alturaFaixa = Math.max(chapa.alturaFaixa, ori.h);
              alocado = true;
              break;
            }

            const novaY = chapa.cursorY + chapa.alturaFaixa + serra;
            if (
              chapa.alturaFaixa > 0 &&
              refilo + ori.w <= refilo + largUtil &&
              novaY + ori.h <= refilo + compUtil
            ) {
              chapa.cursorY = novaY;
              chapa.cursorX = refilo;
              chapa.alturaFaixa = ori.h;
              chapa.pecas.push({
                id: item.id,
                x: chapa.cursorX,
                y: chapa.cursorY,
                largura: ori.w,
                comprimento: ori.h,
                rotacionada: ori.rot,
                respeitarVeio: item.respeitarVeio,
                orientacaoVeio: item.orientacaoVeio,
                op: item.op,
                origem: item.origem,
                espessuraChapa: grupo.espessuraChapa
              });
              chapa.cursorX += ori.w;
              alocado = true;
              break;
            }
          }

          if (alocado) break;
        }

        if (!alocado && orientacoes.length > 0) {
          const novaChapa = criarNovaChapa();
          const ori = orientacoes[0];
          novaChapa.pecas.push({
            id: item.id,
            x: novaChapa.cursorX,
            y: novaChapa.cursorY,
            largura: ori.w,
            comprimento: ori.h,
            rotacionada: ori.rot,
            respeitarVeio: item.respeitarVeio,
            orientacaoVeio: item.orientacaoVeio,
            op: item.op,
            origem: item.origem,
            espessuraChapa: grupo.espessuraChapa
          });
          novaChapa.cursorX += ori.w;
          novaChapa.alturaFaixa = ori.h;
          chapas.push(novaChapa);
          alocado = true;
        }

        if (alocado) {
          totalPecasAlocadas += 1;
        }
      });

      const areaTotalChapa = comprimentoPlano * larguraPlano;
      chapas.forEach((chapa) => {
        chapa.sequenciaCortes = montarSequenciaCortes(chapa, serra, refilo);
        chapa.retalhos.forEach((r) => {
          const areaR = r.largura * r.comprimento;
          if (areaR > maiorRetalhoArea) maiorRetalhoArea = areaR;
        });
        const areaPecas = chapa.pecas.reduce((acc, p) => acc + p.largura * p.comprimento, 0);
        chapa.aproveitamento =
          areaTotalChapa > 0 ? Math.min(100, (areaPecas / areaTotalChapa) * 100) : 0;
        somaAproveitamento += chapa.aproveitamento;
        totalChapas += 1;
      });

      grupos.push({
        material: grupo.material,
        espessuraChapa: grupo.espessuraChapa,
        sentidoChapa,
        chapas
      });
    });

    return {
      totalChapas,
      totalPecasAlocadas,
      aproveitamentoMedio: totalChapas > 0 ? somaAproveitamento / totalChapas : 0,
      maiorRetalhoArea,
      grupos
    };
  }

  function gerarPlanoCorte({ titulo = 'Plano de Corte', pecas = [], configuracao = {} }) {
    const serra =
      Number(configuracao.espessuraSerra ?? configuracao.serraKerfMm) > 0
        ? Number(configuracao.espessuraSerra ?? configuracao.serraKerfMm)
        : 3.5;

    const compBase =
      Number(configuracao.comprimentoChapa ?? configuracao.comprimentoChapaPadraoMm) >= 200
        ? Number(configuracao.comprimentoChapa ?? configuracao.comprimentoChapaPadraoMm)
        : 2750;

    const largBase =
      Number(configuracao.larguraChapa ?? configuracao.larguraChapaPadraoMm) >= 200
        ? Number(configuracao.larguraChapa ?? configuracao.larguraChapaPadraoMm)
        : 1850;

    const sentidoChapa = configuracao.sentidoChapa === 'comprido' ? 'comprido' : 'padrao';
    const sentidoVeio = configuracao.sentidoVeio || 'livre';
    const refilo = Number(configuracao.margemRefilo) >= 0 ? Number(configuracao.margemRefilo) : 10;

    const maiorLado = Math.max(compBase, largBase);
    const menorLado = Math.min(compBase, largBase);

    const larguraPlano = sentidoChapa === 'comprido' ? maiorLado : largBase;
    const comprimentoPlano = sentidoChapa === 'comprido' ? menorLado : compBase;

    const largUtil = Math.max(100, larguraPlano - refilo * 2);
    const compUtil = Math.max(100, comprimentoPlano - refilo * 2);

    const cfgBase = {
      serra,
      larguraPlano,
      comprimentoPlano,
      largUtil,
      compUtil,
      refilo,
      sentidoChapa,
      sentidoVeio
    };

    const descricoes = {
      comprimento: 'Prioridade por maior dimensão',
      area: 'Prioridade por maior área de peça',
      largura: 'Prioridade por eixo de largura'
    };

    const candidatas = ['comprimento', 'area', 'largura'].map((est, idx) => {
      const res = calcularEstrategia(pecas, cfgBase, est);
      return {
        indice: idx,
        estrategia: est,
        label: descricoes[est],
        ...res
      };
    });

    const comChapas = candidatas.filter((c) => c.totalChapas > 0);
    const minChapas =
      comChapas.length > 0 ? Math.min(...comChapas.map((c) => c.totalChapas)) : 0;

    const alternativas = [];
    comChapas
      .filter((c) => c.totalChapas === minChapas)
      .forEach((cand) => {
        const repetida = alternativas.some(
          (a) =>
            a.totalChapas === cand.totalChapas &&
            Math.abs(a.aproveitamentoMedio - cand.aproveitamentoMedio) < 0.05 &&
            Math.abs(a.maiorRetalhoArea - cand.maiorRetalhoArea) < 100
        );
        if (!repetida) {
          alternativas.push(cand);
        }
      });

    const escolhida = alternativas[0] || candidatas[0];

    return {
      titulo,
      totalChapas: escolhida.totalChapas,
      totalPecasAlocadas: escolhida.totalPecasAlocadas,
      aproveitamentoMedio: escolhida.aproveitamentoMedio,
      configuracao: {
        espessuraSerra: serra,
        comprimentoChapa: comprimentoPlano,
        larguraChapa: larguraPlano,
        sentidoChapa,
        sentidoVeio,
        margemRefilo: refilo
      },
      grupos: escolhida.grupos,
      alternativas
    };
  }

  window.CorteEngine = { gerarPlanoCorte };
})();
