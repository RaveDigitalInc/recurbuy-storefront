import { escapeHtml, sanitizeMerchantHtml } from './dom-html.js';

const CONFIRM_CLASS = 'recurbuy-user-prompt';
const ERROR_CLASS = 'recurbuy-user-prompt-error';
const SUCCESS_CLASS = 'recurbuy-user-prompt-success';

/** Adobe cart InLineAlert-style auto-dismiss window. */
export const FLASH_DISMISS_MS = 5000;

/**
 * In-DOM confirm (replaces window.confirm). Resolves true on Confirm, false on Cancel.
 *
 * @param {HTMLElement} root
 * @param {string} message
 * @param {{ title?: string }} [options]
 * @returns {Promise<boolean>}
 */
export function confirmAction(root, message, { title } = {}) {
  if (!(root instanceof HTMLElement)) {
    return Promise.resolve(false);
  }

  const heading = typeof title === 'string' ? title.trim() : '';

  return new Promise((resolve) => {
    root.querySelector(`.${CONFIRM_CLASS}`)?.remove();

    const dialog = document.createElement('div');
    dialog.className = `${CONFIRM_CLASS} ${CONFIRM_CLASS}--confirm`;
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute(
      'aria-labelledby',
      heading ? 'recurbuy-confirm-title' : 'recurbuy-confirm-message',
    );
    if (heading) {
      dialog.setAttribute('aria-describedby', 'recurbuy-confirm-message');
    }
    const titleHtml = heading
      ? `<h2 id="recurbuy-confirm-title" class="${CONFIRM_CLASS}__title">${escapeHtml(heading)}</h2>`
      : '';
    dialog.innerHTML = `
      <div class="${CONFIRM_CLASS}__panel">
        ${titleHtml}
        <p id="recurbuy-confirm-message" class="${CONFIRM_CLASS}__message">${escapeHtml(message)}</p>
        <div class="${CONFIRM_CLASS}__actions">
          <button type="button" class="${CONFIRM_CLASS}__cancel">Cancel</button>
          <button type="button" class="${CONFIRM_CLASS}__confirm">Confirm</button>
        </div>
      </div>
    `;

    const finish = (result) => {
      dialog.remove();
      resolve(result);
    };

    dialog.querySelector(`.${CONFIRM_CLASS}__confirm`)?.addEventListener('click', () => {
      finish(true);
    });
    dialog.querySelector(`.${CONFIRM_CLASS}__cancel`)?.addEventListener('click', () => {
      finish(false);
    });

    root.appendChild(dialog);
    /** @type {HTMLButtonElement|null} */
    const confirmBtn = dialog.querySelector(`.${CONFIRM_CLASS}__confirm`);
    confirmBtn?.focus();
  });
}

/**
 * In-DOM error banner (replaces window.alert).
 *
 * @param {HTMLElement} root
 * @param {string} message
 */
export function showError(root, message) {
  if (!(root instanceof HTMLElement)) return;

  root.querySelector(`.${ERROR_CLASS}`)?.remove();
  root.querySelector(`.${SUCCESS_CLASS}`)?.remove();

  const banner = document.createElement('div');
  banner.className = `${ERROR_CLASS} message error`;
  banner.setAttribute('role', 'alert');
  banner.setAttribute('aria-live', 'assertive');
  banner.innerHTML = `<span>${escapeHtml(message)}</span>`;
  root.prepend(banner);
  attachFlashDismiss(banner, { autoDismiss: false });
  revealBanner(banner);
}

/**
 * Success banner with merchant HTML (add-to-subscription flash).
 *
 * @param {HTMLElement} root
 * @param {string} html
 */
export function showSuccess(root, html) {
  if (!(root instanceof HTMLElement)) return;

  root.querySelector(`.${ERROR_CLASS}`)?.remove();
  root.querySelector(`.${SUCCESS_CLASS}`)?.remove();

  const banner = document.createElement('div');
  banner.className = `${SUCCESS_CLASS} message success`;
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  banner.innerHTML = sanitizeMerchantHtml(html);
  root.prepend(banner);
  attachFlashDismiss(banner);
  revealBanner(banner);
}

/**
 * Close control. Success auto-dismisses; errors stay until the shopper closes them.
 *
 * @param {HTMLElement} banner
 * @param {{ autoDismiss?: boolean }} [options]
 */
function attachFlashDismiss(banner, { autoDismiss = true } = {}) {
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'recurbuy-user-prompt-flash__close';
  close.setAttribute('aria-label', 'Close');
  close.innerHTML = '<span aria-hidden="true">×</span>';
  close.addEventListener('click', () => banner.remove());
  banner.appendChild(close);
  if (!autoDismiss) return;
  window.setTimeout(() => {
    if (banner.isConnected) banner.remove();
  }, FLASH_DISMISS_MS);
}

/**
 * PDP banners live at the top of the product column — scroll the page so they
 * are not below the fold. Cart/mini-cart only bring the banner into view.
 *
 * @param {HTMLElement} el
 */
function revealBanner(el) {
  if (!(el instanceof HTMLElement)) return;
  const onPdp = el.closest?.('.product-details, .product-details__alert');
  if (onPdp && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  if (typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
