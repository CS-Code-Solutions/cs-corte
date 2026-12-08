(function () {
  function escaparHTML(valor) {
    if (valor === null || valor === undefined) return '';
    return String(valor)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizarTexto(valor, maxLen = 120) {
    if (typeof valor !== 'string') return '';
    return escaparHTML(valor.trim().slice(0, maxLen));
  }

  function sanitizarNumero(valor, fallback = 0, min = 0, max = 100000) {
    const normalizado = typeof valor === 'string' ? valor.replace(',', '.').trim() : valor;
    const num = Number(normalizado);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  }

  function mostrarToast(mensagem, tipo = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast-item toast-${tipo}`;
    toast.setAttribute('role', 'status');

    const span = document.createElement('span');
    span.textContent = String(mensagem);
    toast.appendChild(span);

    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-out');
      setTimeout(() => toast.remove(), 220);
    }, 3400);
  }

  function atualizarIcones() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function renderSkeletonLinhas(linhas = 3) {
    let html = '';
    for (let i = 0; i < linhas; i += 1) {
      html += '<div class="skeleton-row" aria-hidden="true"></div>';
    }
    return html;
  }

  window.CorteUtils = {
    escaparHTML,
    sanitizarTexto,
    sanitizarNumero,
    mostrarToast,
    atualizarIcones,
    renderSkeletonLinhas
  };
})();

