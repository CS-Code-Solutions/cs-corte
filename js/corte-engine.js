(function () {
  function chaveTipoPeca(item) {
    const idLimpo = String(item.id || 'PECA')
      .replace(/#\d+$/g, '')
      .replace(/[-_\s]*\d+$/g, '')
      .trim()
      .toUpperCase();
    return `${idLimpo}__${item.largura}x${item.comprimento}__${item.respeitarVeio ? 'V1' : 'V0'}`;
  }

  function agruparPorTipoEMedida(itens, estrategia) {
    const mapa = new Map();

    itens.forEach((item) => {
      const chave = chaveTipoPeca(item);
      if (!mapa.has(chave)) {
        mapa.set(chave, {
          chave,
          itens: [],
          maiorLado: Math.max(item.largura, item.comprimento),
          menorLado: Math.min(item.largura, item.comprimento),
          areaUnit: item.largura * item.comprimento
        });
      }
      mapa.get(chave).itens.push(item);
    });

    const blocos = Array.from(mapa.values()).sort((a, b) => {
      if (estrategia === 'largura') {
        return b.menorLado - a.menorLado || b.maiorLado - a.maiorLado || a.chave.localeCompare(b.chave);
      }
      if (estrategia === 'area') {
        return b.areaUnit - a.areaUnit || b.maiorLado - a.maiorLado || a.chave.localeCompare(b.chave);
      }
      return b.maiorLado - a.maiorLado || b.areaUnit - a.areaUnit || a.chave.localeCompare(b.chave);
    });

    const ordenados = [];
    blocos.forEach((bloco) => {
      ordenados.push(...bloco.itens);
    });
    return ordenados;
  }

  function montarSequenciaCortes(chapa, serra, refilo) {
    const passos = [];
    const pecas = Array.isArray(chapa.pecas) ? chapa.pecas : [];
    chapa.retalhos = [];
    if (pecas.length === 0) return passos;

    passos.push(
      `Posicione a chapa (${chapa.largura} × ${chapa.comprimento} mm, refilo ${refilo} mm) na seccionadora. Cortes guilhotina com serra de ${serra} mm.`
    );

    const faixasMap = new Map();
    pecas.forEach((p) => {
      const chaveY = Number(p.y).toFixed(1);
      if (!faixasMap.has(chaveY)) {
        faixasMap.set(chaveY, {
          y: Number(p.y),
          altura: Number(p.comprimento),
          pecas: []
        });
      }
      const faixa = faixasMap.get(chaveY);
      faixa.altura = Math.max(faixa.altura, Number(p.comprimento));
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
        `Faixa ${fIdx + 1}: corte longitudinal em Y = ${limiteY} mm (faixa limpa de ${faixa.altura.toFixed(1)} mm), liberando: ${idsFaixa}.`
      );

      passos.push(
        `Operador (Faixa ${fIdx + 1}): destaque/gire a faixa em 90° na mesa e encoste no batente para fatiar as cotas de largura.`
      );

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
        const temVeioTravado = grp.itens.some((i) => i.respeitarVeio);
        const notaGiro = temVeioTravado
          ? ' [VEIO TRAVADO — manter sentido do veio]'
          : grp.rotacionada
          ? ' [PEÇA GIRADA 90°]'
          : '';

        if (grp.itens.length > 1) {
          passos.push(
            `Bloco de ${grp.itens.length} cortes transversais iguais (${grp.largura} × ${grp.comprimento} mm) até X = ${corteX} mm [${rotulos}]${notaGiro}.`
          );
        } else {
          const unico = grp.itens[0];
          passos.push(
            `Corte transversal em X = ${corteX} mm (${grp.largura} × ${grp.comprimento} mm) para [${unico.rotulo} — ${unico.id}]${notaGiro}.`
          );
        }
      });

      const ultimaPecaFaixa = ordenadasX[ordenadasX.length - 1];
      const sobraX = chapa.largura - refilo - (ultimaPecaFaixa.x + ultimaPecaFaixa.largura);
      if (sobraX >= 80) {
        const largRet = Math.max(0, sobraX - serra);
        if (largRet >= 80) {
          const retalho = {
            id: `RET-F${fIdx + 1}`,
            x: ultimaPecaFaixa.x + ultimaPecaFaixa.largura + serra,
            y: faixa.y,
            largura: largRet,
            comprimento: faixa.altura
          };
          chapa.retalhos.push(retalho);
          passos.push(
            `Sobra lateral limpa (${retalho.id}): ${retalho.largura.toFixed(0)} × ${retalho.comprimento.toFixed(0)} mm na faixa ${fIdx + 1}.`
          );
        }
      }
    });

    const ultimaFaixa = faixas[faixas.length - 1];
    const sobraY = chapa.comprimento - refilo - (ultimaFaixa.y + ultimaFaixa.altura);
    const largUtil = Math.max(0, chapa.largura - refilo * 2);
    if (sobraY >= 80 && largUtil >= 80) {
      const compRet = Math.max(0, sobraY - serra);
      if (compRet >= 80) {
        const retalhoBase = {
          id: 'RET-BASE',
          x: refilo,
          y: ultimaFaixa.y + ultimaFaixa.altura + serra,
          largura: largUtil,
          comprimento: compRet
        };
        chapa.retalhos.push(retalhoBase);
        passos.push(
          `Sobra final da chapa (${retalhoBase.id}): ${retalhoBase.largura.toFixed(0)} × ${retalhoBase.comprimento.toFixed(0)} mm.`
        );
      }
    }

    return passos;
  }

  function recalcularChapaManual(chapa, serra = 3.5, refilo = 10) {
    if (!chapa) return;
    chapa.sequenciaCortes = montarSequenciaCortes(chapa, serra, refilo);
    const areaTotalChapa = Math.max(1, Number(chapa.largura || 1) * Number(chapa.comprimento || 1));
    const areaPecas = (chapa.pecas || []).reduce(
      (acc, p) => acc + Number(p.largura || 0) * Number(p.comprimento || 0),
      0
    );
    chapa.aproveitamento = Math.min(100, Math.max(0, (areaPecas / areaTotalChapa) * 100));
  }

  function obterOrientacoesPermitidas(item, sentidoChapa, largUtil, compUtil) {
    const travarPorVeio =
      item.respeitarVeio === true ||
      item.permitirRotacao === false ||
      item.orientacaoVeio === 'comprimento' ||
      item.orientacaoVeio === 'largura';

    if (travarPorVeio) {
      return [{ w: item.largura, h: item.comprimento, rot: false }].filter(
        (o) => o.w <= largUtil && o.h <= compUtil
      );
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

    // Margem rígida (0 mm): mesma faixa só aceita altura exata da faixa (sem degraus/dentes)
    const toleranciaFaixaMm = 0;

    porGrupo.forEach((grupo) => {
      const ordenadas = agruparPorTipoEMedida(grupo.itens, estrategia);
      const chapas = [];

      function criarNovaChapa() {
        return {
          comprimento: comprimentoPlano,
          largura: larguraPlano,
          sentidoChapa,
          espessuraChapa: grupo.espessuraChapa,
          faixas: [],
          pecas: [],
          retalhos: [],
          sequenciaCortes: []
        };
      }

      function abrirNovaFaixaNaChapa(chapa, ori, chaveTipo) {
        const yInicial =
          chapa.faixas.length === 0
            ? refilo
            : chapa.faixas[chapa.faixas.length - 1].y +
              chapa.faixas[chapa.faixas.length - 1].altura +
              serra;

        if (yInicial + ori.h > refilo + compUtil || ori.w > largUtil) {
          return null;
        }

        const faixa = {
          y: yInicial,
          altura: ori.h,
          cursorX: refilo + ori.w,
          ultimaChaveTipo: chaveTipo,
          pecas: []
        };

        const pecaAlocada = {
          id: '',
          x: refilo,
          y: yInicial,
          largura: ori.w,
          comprimento: ori.h,
          rotacionada: ori.rot,
          espessuraChapa: grupo.espessuraChapa
        };

        faixa.pecas.push(pecaAlocada);
        chapa.faixas.push(faixa);
        chapa.pecas.push(pecaAlocada);
        return pecaAlocada;
      }

      ordenadas.forEach((item) => {
        const chaveTipo = chaveTipoPeca(item);
        const orientacoes = obterOrientacoesPermitidas(item, sentidoChapa, largUtil, compUtil);
        if (orientacoes.length === 0) return;

        let alocada = null;

        for (const chapa of chapas) {
          for (let fIdx = 0; fIdx < chapa.faixas.length; fIdx++) {
            const faixa = chapa.faixas[fIdx];
            const mesmoTipoNaFaixa = faixa.ultimaChaveTipo === chaveTipo;

            for (const ori of orientacoes) {
              const cabeX = faixa.cursorX + serra + ori.w <= refilo + largUtil;
              const alturaExata = Math.abs(ori.h - faixa.altura) <= toleranciaFaixaMm;

              if (cabeX && alturaExata && (mesmoTipoNaFaixa || fIdx === chapa.faixas.length - 1)) {
                const x = faixa.cursorX + serra;
                const y = faixa.y;
                const pecaObj = {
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
                };
                faixa.cursorX = x + ori.w;
                faixa.ultimaChaveTipo = chaveTipo;
                faixa.pecas.push(pecaObj);
                chapa.pecas.push(pecaObj);
                alocada = pecaObj;
                break;
              }
            }
            if (alocada) break;
          }
          if (alocada) break;
        }

        if (!alocada) {
          for (const chapa of chapas) {
            for (const ori of orientacoes) {
              const criada = abrirNovaFaixaNaChapa(chapa, ori, chaveTipo);
              if (criada) {
                criada.id = item.id;
                criada.respeitarVeio = item.respeitarVeio;
                criada.orientacaoVeio = item.orientacaoVeio;
                criada.op = item.op;
                criada.origem = item.origem;
                alocada = criada;
                break;
              }
            }
            if (alocada) break;
          }
        }

        if (!alocada) {
          const novaChapa = criarNovaChapa();
          const criada = abrirNovaFaixaNaChapa(novaChapa, orientacoes[0], chaveTipo);
          if (criada) {
            criada.id = item.id;
            criada.respeitarVeio = item.respeitarVeio;
            criada.orientacaoVeio = item.orientacaoVeio;
            criada.op = item.op;
            criada.origem = item.origem;
            chapas.push(novaChapa);
            alocada = criada;
          }
        }

        if (alocada) {
          totalPecasAlocadas += 1;
        }
      });

      chapas.forEach((chapa) => {
        recalcularChapaManual(chapa, serra, refilo);
        chapa.retalhos.forEach((r) => {
          const areaR = r.largura * r.comprimento;
          if (areaR > maiorRetalhoArea) maiorRetalhoArea = areaR;
        });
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
      comprimento: 'Guilhotina por maior dimensão (agrupado por tipo)',
      area: 'Guilhotina por maior área (agrupado por tipo)',
      largura: 'Guilhotina por eixo de largura (agrupado por tipo)'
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

  window.CorteEngine = { gerarPlanoCorte, recalcularChapaManual };
})();
