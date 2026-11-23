/**
 * <cuh-header>: mobile drawer + live bag count.
 *
 * The drawer is a native modal <dialog>, which gives us a focus trap (the rest of the
 * page is inert), Esc-to-close, and top-layer stacking for free.
 */
class CuhHeader extends HTMLElement {
  #mql = window.matchMedia('(min-width: 750px)');

  connectedCallback() {
    this.toggle = this.querySelector('[data-cuh-drawer-open]');
    this.dialog = this.querySelector('dialog');
    this.closeButton = this.querySelector('[data-cuh-drawer-close]');
    if (!this.toggle || !this.dialog) return;

    this.toggle.addEventListener('click', this.open);
    this.closeButton?.addEventListener('click', this.close);
    this.dialog.addEventListener('close', this.onClose);
    this.dialog.addEventListener('click', this.onBackdropClick);
    this.#mql.addEventListener('change', this.onBreakpoint);
    document.addEventListener('shopify:cart:lines-update', this.onCartUpdate);
  }

  disconnectedCallback() {
    this.#mql.removeEventListener('change', this.onBreakpoint);
    document.removeEventListener('shopify:cart:lines-update', this.onCartUpdate);
    if (this.dialog?.open) this.dialog.close();
  }

  open = () => {
    if (this.dialog.open) return;
    this.dialog.showModal();
    this.toggle.setAttribute('aria-expanded', 'true');
    document.documentElement.style.overflow = 'hidden';
  };

  close = () => {
    if (this.dialog.open) this.dialog.close();
  };

  onClose = () => {
    this.toggle.setAttribute('aria-expanded', 'false');
    document.documentElement.style.overflow = '';
    if (!this.#mql.matches) this.toggle.focus();
  };

  /** Clicks on the ::backdrop land on the <dialog> itself (the panel fills its box). */
  onBackdropClick = (event) => {
    if (event.target === this.dialog) this.close();
  };

  onBreakpoint = (event) => {
    if (event.matches) this.close();
  };

  /** @param {Event & { promise?: Promise<any> }} event */
  onCartUpdate = (event) => {
    event.promise
      ?.then(({ cart, detail } = {}) => {
        const count = cart?.totalQuantity ?? detail?.itemCount;
        if (typeof count === 'number') this.renderCount(count);
      })
      .catch(() => {});
  };

  /** @param {number} count */
  renderCount(count) {
    for (const el of this.querySelectorAll('[data-cuh-cart-count]')) el.textContent = String(count);
    const link = this.querySelector('[data-cuh-cart-link]');
    if (link) link.setAttribute('aria-label', `${link.dataset.cuhCartLabel ?? ''}${count}`);
  }
}

if (!customElements.get('cuh-header')) customElements.define('cuh-header', CuhHeader);
