/* Attozip Video landing page interactions. */
(() => {
  'use strict';

  const menuButton = document.getElementById('attozip-menu-toggle');
  const mobileMenu = document.getElementById('attozip-mobile-menu');

  if (menuButton && mobileMenu) {
    const closeMenu = () => {
      mobileMenu.hidden = true;
      menuButton.setAttribute('aria-expanded', 'false');
      menuButton.setAttribute('aria-label', 'Open navigation menu');
    };

    menuButton.addEventListener('click', () => {
      const isOpen = menuButton.getAttribute('aria-expanded') === 'true';
      mobileMenu.hidden = isOpen;
      menuButton.setAttribute('aria-expanded', String(!isOpen));
      menuButton.setAttribute('aria-label', isOpen ? 'Open navigation menu' : 'Close navigation menu');
    });

    mobileMenu.querySelectorAll('a[href^="#"]').forEach((link) => {
      link.addEventListener('click', closeMenu);
    });

    document.addEventListener('click', (event) => {
      if (!mobileMenu.hidden && !mobileMenu.contains(event.target) && !menuButton.contains(event.target)) {
        closeMenu();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeMenu();
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth >= 1024) closeMenu();
    });
  }

  const faqSection = document.querySelector('[data-testid="@faqSection"]');
  const faqButtons = Array.from(
    faqSection?.querySelectorAll('button[data-testid^="@faqSection/item/"]') || []
  );

  const setFaqItem = (button, open) => {
    const panelId = button.getAttribute('aria-controls');
    const panel = panelId ? document.getElementById(panelId) : null;
    const answerGrid = panel?.closest('.attozip-faq-answer-grid');

    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('data-headlessui-state', open ? 'open' : '');

    if (panel) {
      panel.setAttribute('aria-hidden', String(!open));
      panel.inert = !open;
      panel.setAttribute('data-headlessui-state', open ? 'open' : '');
    }

    if (answerGrid) {
      answerGrid.classList.toggle('is-open', open);
    }

    const icon = button.querySelector('svg');
    if (icon) icon.classList.toggle('-rotate-45', open);
  };

  faqButtons.forEach((button) => {
    // Sync initial open/closed state without using the hidden attribute, which interrupts CSS grid animation.
    setFaqItem(button, button.getAttribute('aria-expanded') === 'true');

    button.addEventListener('click', () => {
      const willOpen = button.getAttribute('aria-expanded') !== 'true';
      faqButtons.forEach((other) => setFaqItem(other, other === button && willOpen));
    });
  });
})();
