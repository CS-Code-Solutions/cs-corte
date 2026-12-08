(function () {
  function gerarPlanoCorte({ titulo = 'Plano de Corte', pecas = [], configuracao = {} }) {
    const serra = Number(configuracao.espessuraSerra ?? configuracao.serraKerfMm) > 0
      ? Number(configuracao.espessuraSerra ?? configuracao.serraKerfMm)
      : 3.5;

    const compBase = Number(configuracao.comprimentoChapa ?? configuracao.comprimentoChapaPadraoMm) >= 200
      ? Number(configuracao.comprimentoChapa ?? configuracao.comprimentoChapaPadraoMm)
      : 2750;

    const largBase = Number(configuracao.larguraChapa ?? configuracao.larguraChapaPadraoMm) >= 200
      ? Number(configuracao.larguraChapa ?? configuracao.larguraChapaPadraoMm)
      : 1850;

    const sentidoChapa = configuracao.sentidoChapa === 'comprido' ? 'comprido' : 'padrao';
    const refilo = Number(configuracao.margemRefilo) >= 0 ? Number(configuracao.margemRefilo) : 10;

    // Quando "ao comprido", o eixo horizontal (largura do plano/SVG) recebe o lado maior (2750 mm)
    // e o eixo vertical (comprimento do plano/SVG) recebe o lado menor (1850 mm).
    const maiorLado = Math.max(compBase, largBase);
    const menorLado = Math.min(compBase, largBase);

    const larguraPlano = sentidoChapa === 'comprido' ? maiorLado : largBase;
    const comprimentoPlano = sentidoChapa === 'comprido' ? menorLado : compBase;

    const largUtil = Math.max(100, larguraPlano - refilo * 2);
    const compUtil = Math.max(100, comprimentoPlano - refilo * 2);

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
          espessuraChapa: espChapa
        });
      }
    });

    const grupos = [];
    let totalChapas = 0;
    let totalPecasAlocadas = 0;
    let somaAproveitamento = 0;

    porGrupo.forEach((grupo) => {
      const ordenadas = [...grupo.itens].sort(
        (a, b) => Math.max(b.comprimento, b.largura) - Math.max(a.comprimento, a.largura)
      );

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
          pecas: []
        };
      }

      ordenadas.forEach((item) => {
        let alocado = false;

        for (const chapa of chapas) {
          const orientacoes =
            sentidoChapa === 'comprido'
              ? [
                  { w: item.comprimento, h: item.largura, rot: true },
                  { w: item.largura, h: item.comprimento, rot: false }
                ].filter((o) => o.w <= largUtil && o.h <= compUtil)
              : [
                  { w: item.largura, h: item.comprimento, rot: false },
                  { w: item.comprimento, h: item.largura, rot: true }
                ].filter((o) => o.w <= largUtil && o.h <= compUtil);

          for (const ori of orientacoes) {
            const precisaSerraX = chapa.pecas.length > 0 ? serra : 0;
            if (chapa.cursorX + precisaSerraX + ori.w <= refilo + largUtil && chapa.cursorY + ori.h <= refilo + compUtil) {
              const x = chapa.cursorX + precisaSerraX;
              const y = chapa.cursorY;
              chapa.pecas.push({
                id: item.id,
                x,
                y,
                largura: ori.w,
                comprimento: ori.h,
                rotacionada: ori.rot,
                espessuraChapa: grupo.espessuraChapa
              });
              chapa.cursorX = x + ori.w;
              chapa.alturaFaixa = Math.max(chapa.alturaFaixa, ori.h);
              alocado = true;
              break;
            }

            const novaY = chapa.cursorY + chapa.alturaFaixa + serra;
            if (chapa.alturaFaixa > 0 && refilo + ori.w <= refilo + largUtil && novaY + ori.h <= refilo + compUtil) {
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
                espessuraChapa: grupo.espessuraChapa
              });
              chapa.cursorX += ori.w;
              alocado = true;
              break;
            }
          }

          if (alocado) break;
        }

        if (!alocado) {
          const novaChapa = criarNovaChapa();
          const orientacoes =
            sentidoChapa === 'comprido'
              ? [
                  { w: item.comprimento, h: item.largura, rot: true },
                  { w: item.largura, h: item.comprimento, rot: false }
                ].filter((o) => o.w <= largUtil && o.h <= compUtil)
              : [
                  { w: item.largura, h: item.comprimento, rot: false },
                  { w: item.comprimento, h: item.largura, rot: true }
                ].filter((o) => o.w <= largUtil && o.h <= compUtil);

          if (orientacoes.length > 0) {
            const ori = orientacoes[0];
            novaChapa.pecas.push({
              id: item.id,
              x: novaChapa.cursorX,
              y: novaChapa.cursorY,
              largura: ori.w,
              comprimento: ori.h,
              rotacionada: ori.rot,
              espessuraChapa: grupo.espessuraChapa
            });
            novaChapa.cursorX += ori.w;
            novaChapa.alturaFaixa = ori.h;
            chapas.push(novaChapa);
            alocado = true;
          }
        }

        if (alocado) {
          totalPecasAlocadas += 1;
        }
      });

      const areaTotalChapa = comprimentoPlano * larguraPlano;
      chapas.forEach((chapa) => {
        const areaPecas = chapa.pecas.reduce((acc, p) => acc + p.largura * p.comprimento, 0);
        chapa.aproveitamento = areaTotalChapa > 0 ? Math.min(100, (areaPecas / areaTotalChapa) * 100) : 0;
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
      titulo,
      totalChapas,
      totalPecasAlocadas,
      aproveitamentoMedio: totalChapas > 0 ? somaAproveitamento / totalChapas : 0,
      configuracao: {
        espessuraSerra: serra,
        comprimentoChapa: comprimentoPlano,
        larguraChapa: larguraPlano,
        sentidoChapa,
        margemRefilo: refilo
      },
      grupos
    };
  }

  window.CorteEngine = { gerarPlanoCorte };
})();
