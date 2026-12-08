(function () {
  const STORAGE_KEY = 'corte_perfil_ui';
  const THEME_KEY = 'corte_theme';
  const MAX_LOCK_TIME_MS = 3000;
  let isRevealed = false;

  const root = document.documentElement;
  const path = window.location.pathname;
  const paginaAtual = path.split('/').pop() || 'index.html';
  const isPublicPage =
    root.hasAttribute('data-public-page') ||
    paginaAtual === 'login.html' ||
    paginaAtual === 'privacidade.html';

  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme) root.setAttribute('data-theme', savedTheme);
  } catch (e) {}

  let cachedProfile = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) cachedProfile = JSON.parse(raw);
  } catch (e) {}

  const modulosNegados =
    cachedProfile && Array.isArray(cachedProfile.modulosNegados)
      ? cachedProfile.modulosNegados
      : [];

  let dynamicCss = `
    html.af-not-admin .admin-only-item { display: none !important; }
    html.af-locked body {
      opacity: 0 !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
    html.af-ready body {
      opacity: 1 !important;
      visibility: visible !important;
      transition: opacity 0.15s ease-out;
    }
  `;

  if (cachedProfile && !cachedProfile.ehAdmin) {
    modulosNegados.forEach((rota) => {
      const rotaLimpa = String(rota).replace(/[^a-zA-Z0-9_-]/g, '');
      if (rotaLimpa) {
        dynamicCss += `[data-route="${rotaLimpa}"] { display: none !important; }\n`;
      }
    });
  }

  const style = document.createElement('style');
  style.id = 'anti-flicker-style';
  style.textContent = dynamicCss;
  document.head.appendChild(style);

  if (cachedProfile && cachedProfile.uid) {
    root.classList.add('af-has-session');
    root.classList.add(cachedProfile.ehAdmin ? 'af-is-admin' : 'af-not-admin');
    isRevealed = true;

    const hidratarUsuario = () => {
      if (!cachedProfile.nome) return;
      const elNome = document.getElementById('userNameDisplay');
      const elMobile = document.getElementById('userAvatarMobile');
      if (elNome && elNome.textContent.trim() !== cachedProfile.nome) {
        elNome.textContent = cachedProfile.nome;
      }
      if (elMobile && !elMobile.textContent.includes(cachedProfile.nome)) {
        elMobile.textContent = 'Olá, ' + cachedProfile.nome;
      }
    };

    const observer = new MutationObserver(() => {
      hidratarUsuario();
      if (document.getElementById('userNameDisplay') && document.getElementById('userAvatarMobile')) {
        observer.disconnect();
      }
    });
    observer.observe(root, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => {
      hidratarUsuario();
      observer.disconnect();
    });
  } else if (!isPublicPage) {
    root.classList.add('af-locked');
  }

  function reveal(perfilAtualizado) {
    if (perfilAtualizado && typeof perfilAtualizado.ehAdmin === 'boolean') {
      root.classList.toggle('af-is-admin', perfilAtualizado.ehAdmin);
      root.classList.toggle('af-not-admin', !perfilAtualizado.ehAdmin);
    }
    if (isRevealed) return;
    isRevealed = true;
    root.classList.remove('af-locked');
    root.classList.add('af-ready');
  }

  window.AntiFlicker = {
    reveal,
    isLocked: () => !isRevealed
  };

  setTimeout(() => {
    if (!isRevealed) reveal();
  }, MAX_LOCK_TIME_MS);
})();
