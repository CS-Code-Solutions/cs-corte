(function () {
  const { escaparHTML, mostrarToast, atualizarIcones } = window.CorteUtils || {};
  let pecasCarregadas = [];
  let ultimoPlanoCalculado = null;
  let nomeArquivoOrigem = '';

  function desenharChapaSVG(chapa) {
    const maxW = 720;
    const escala = maxW / chapa.comprimentoChapaMm;
    const svgW = Math.round(chapa.comprimentoChapaMm * escala);
    const svgH = Math.round(chapa.larguraChapaMm * escala);

    let pecasSvg = '';
    chapa.pecasAlocadas.forEach((p) => {
      const x = (p.x * escala).toFixed(1);
      const y = (p.y * escala).toFixed(1);
      const w = Math.max(2, p.larguraPlot * escala).toFixed(1);
      const h = Math.max(2, p.alturaPlot * escala).toFixed(1);
      const label = escaparHTML(`${p.idOriginal} (${p.larguraPlot}x${p.alturaPlot})`);

      pecasSvg += `
        <g>
          <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#dbeafe" stroke="#1e40af" stroke-width="1.2" />
          ${
            Number(w) > 46 && Number(h) > 18
              ? `<text x="${Number(x) + 4}" y="${Number(y) + 13}" font-size="10" fill="#1e293b">${label}</text>`
              : ''
          }
        </g>
      `;
    });

    let cortesSvg = '';
    chapa.cortesGuilhotina.forEach((c) => {
      cortesSvg += `
        <line
          x1="${(c.x1 * escala).toFixed(1)}"
          y1="${(c.y1 * escala).toFixed(1)}"
          x2="${(c.x2 * escala).toFixed(1)}"
          y2="${(c.y2 * escala).toFixed(1)}"
          stroke="#dc2626"
          stroke-width="1"
          stroke-dasharray="4 3"
        />
      `;
    });

    return `
      <svg viewBox="0 0 ${svgW} ${svgH}" class="chapa-svg" role="img" aria-label="Mapa de corte da chapa ${chapa.numero}">
        <rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#f8fafc" stroke="#334155" stroke-width="2" />
        ${pecasSvg}
        ${cortesSvg}
      </svg>
    `;
  }

  function renderizarResultadoPlano(plano) {
    const resumoEl = document.getElementById('resumoPlanoContainer');
    const previewEl = document.getElementById('previewChapasContainer');
    const alertaEl = document.getElementById('alertaPecasInvalidas');
    const btnPtx = document.getElementById('btnExportarPTX');
    const btnSalvar = document.getElementById('btnSalvarHistorico');

    if (!plano || !previewEl) return;

    if (alertaEl) {
      if (plano.pecasInvalidas && plano.pecasInvalidas.length > 0) {
        alertaEl.classList.remove('hidden');
        alertaEl.innerHTML = `
          <strong>Atenção:</strong> ${plano.pecasInvalidas.length} item(ns) não puderam ser alocados:
          <ul>
            ${plano.pecasInvalidas
              .map((i) => `<li>${escaparHTML(i.id || i.descricao)} — ${escaparHTML(i.motivo)}</li>`)
              .join('')}
          </ul>
        `;
      } else {
        alertaEl.classList.add('hidden');
        alertaEl.innerHTML = '';
      }
    }

    if (resumoEl) {
      resumoEl.classList.remove('hidden');
      resumoEl.innerHTML = `
        <div class="stat-card">
          <span class="stat-label">Materiais Agrupados</span>
          <strong class="stat-value">${plano.materiais.length}</strong>
        </div>
        <div class="stat-card">
          <span class="stat-label">Total de Chapas</span>
          <strong class="stat-value">${plano.totalChapasGeral}</strong>
        </div>
        <div class="stat-card">
          <span class="stat-label">Aproveitamento Médio</span>
          <strong class="stat-value">${plano.aproveitamentoMedio}%</strong>
        </div>
        <div class="stat-card">
          <span class="stat-label">Espessura Aplicada</span>
          <strong class="stat-value">${plano.configuracaoAplicada.espessuraPadraoMm} mm</strong>
        </div>
      `;
    }

    if (plano.materiais.length === 0) {
      previewEl.innerHTML = '<div class="card-panel"><p>Nenhuma chapa gerada com os dados informados.</p></div>';
      return;
    }

    let html = '';
    plano.materiais.forEach((mat) => {
      html += `
        <div class="card-panel material-group-block">
          <div class="material-group-header">
            <h2>${escaparHTML(mat.codigoMaterial)} — ${escaparHTML(mat.nomeMaterial)}</h2>
            <span>Espessura: <strong>${mat.espessuraMm} mm</strong> | Chapas: <strong>${mat.totalChapas}</strong></span>
          </div>
      `;

      mat.chapas.forEach((chapa) => {
        html += `
          <div class="chapa-card">
            <div class="chapa-card-meta">
              <strong>Chapa #${chapa.numero} (${chapa.comprimentoChapaMm} x ${chapa.larguraChapaMm} mm)</strong>
              <span>Aproveitamento: <strong>${chapa.aproveitamentoPct}%</strong> | Peças: ${chapa.pecasAlocadas.length}</span>
              ${
                chapa.sobraUtil
                  ? `<span class="badge-success">Sobra útil: ${chapa.sobraUtil.comprimentoMm} x ${chapa.sobraUtil.larguraMm} mm</span>`
                  : '<span class="text-muted">Sem sobra reaproveitável</span>'
              }
            </div>
            <div class="chapa-svg-wrapper">
              ${desenharChapaSVG(chapa)}
            </div>
          </div>
        `;
      });

      html += '</div>';
    });

    previewEl.innerHTML = html;
    if (btnPtx) btnPtx.disabled = false;
    if (btnSalvar) btnSalvar.disabled = false;
  }

  async function carregarMateriaisEmpresa() {
    const perfil = window.CorteFirebase?.getPerfilCache();
    const db = window.CorteFirebase?.db;
    if (!db || !perfil?.empresaId) return [];
    const snap = await db.collection('materiais').where('empresaId', '==', perfil.empresaId).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  window.initPlanoCorte = function () {
    const cfg = window.CorteFirebase ? window.CorteFirebase.getConfigCache() : { espessuraPadraoMm: 15, serraKerfMm: 3.5 };
    const badgeCfg = document.getElementById('badgeResumoConfig');
    if (badgeCfg) {
      badgeCfg.textContent = `Espessura: ${cfg.espessuraPadraoMm} mm | Serra: ${cfg.serraKerfMm} mm`;
    }

    // Se veio reaberto do Histórico
    if (window.__planoReabertoHistorico) {
      ultimoPlanoCalculado = window.__planoReabertoHistorico;
      window.__planoReabertoHistorico = null;
      renderizarResultadoPlano(ultimoPlanoCalculado);
    }

    const inputArq = document.getElementById('inputArquivoPecas');
    if (inputArq && !inputArq.dataset.bound) {
      inputArq.dataset.bound = 'true';
      inputArq.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          nomeArquivoOrigem = file.name;
          pecasCarregadas = await window.CorteArquivos.lerArquivoPecas(file);
          mostrarToast(`${pecasCarregadas.length} linha(s) de peças carregadas.`, 'success');
        } catch (err) {
          pecasCarregadas = [];
          mostrarToast(err.message || 'Erro ao ler arquivo.', 'error');
        }
      });
    }

    const btnCalcular = document.getElementById('btnCalcularPlano');
    if (btnCalcular && !btnCalcular.dataset.bound) {
      btnCalcular.dataset.bound = 'true';
      btnCalcular.addEventListener('click', async () => {
        if (pecasCarregadas.length === 0) {
          mostrarToast('Selecione um arquivo CSV ou XLS válido antes de calcular.', 'warning');
          return;
        }
        try {
          btnCalcular.disabled = true;
          const materiaisCadastrados = await carregarMateriaisEmpresa();
          ultimoPlanoCalculado = window.CorteEngine.calcularPlanoDeCorte(pecasCarregadas, {
            materiaisCadastrados
          });
          renderizarResultadoPlano(ultimoPlanoCalculado);
          atualizarIcones();
          mostrarToast('Plano de corte otimizado com sucesso.', 'success');
        } catch (err) {
          mostrarToast('Erro ao processar plano de corte.', 'error');
        } finally {
          btnCalcular.disabled = false;
        }
      });
    }

    const btnPtx = document.getElementById('btnExportarPTX');
    if (btnPtx && !btnPtx.dataset.bound) {
      btnPtx.dataset.bound = 'true';
      btnPtx.addEventListener('click', () => {
        if (!ultimoPlanoCalculado) return;
        const titulo = document.getElementById('tituloProjetoCorte')?.value.trim() || 'plano-corte';
        window.CorteArquivos.baixarArquivoPTX(ultimoPlanoCalculado, titulo);
        mostrarToast('Arquivo .PTX gerado.', 'success');
      });
    }

    const btnSalvar = document.getElementById('btnSalvarHistorico');
    if (btnSalvar && !btnSalvar.dataset.bound) {
      btnSalvar.dataset.bound = 'true';
      btnSalvar.addEventListener('click', async () => {
        if (!ultimoPlanoCalculado) return;
        const perfil = window.CorteFirebase?.getPerfilCache();
        const db = window.CorteFirebase?.db;
        if (!db || !perfil?.empresaId) {
          mostrarToast('Sessão indisponível para salvar no banco.', 'error');
          return;
        }

        const titulo =
          document.getElementById('tituloProjetoCorte')?.value.trim() ||
          nomeArquivoOrigem ||
          `Plano ${new Date().toLocaleDateString('pt-BR')}`;

        try {
          btnSalvar.disabled = true;
          await db.collection('historico_planos').add({
            empresaId: perfil.empresaId,
            titulo,
            arquivoOrigem: nomeArquivoOrigem || 'Importação manual',
            totalChapas: ultimoPlanoCalculado.totalChapasGeral,
            aproveitamentoMedio: ultimoPlanoCalculado.aproveitamentoMedio,
            resumoMateriais: ultimoPlanoCalculado.materiais
              .map((m) => `${m.codigoMaterial} (${m.totalChapas} ch)`)
              .join(', '),
            payloadPlano: JSON.stringify(ultimoPlanoCalculado),
            criadoEm: firebase.firestore.FieldValue.serverTimestamp()
          });
          mostrarToast('Plano salvo no Histórico.', 'success');
        } catch (err) {
          mostrarToast('Erro ao salvar no Histórico.', 'error');
        } finally {
          btnSalvar.disabled = false;
        }
      });
    }
  };
})();
