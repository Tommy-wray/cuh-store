/**
 * <cuh-header>: mobile drawer, cart-drawer triggers + live bag count.
 *
 * The drawer is a native modal <dialog>, which gives us a focus trap (the rest of the
 * page is inert), Esc-to-close, and top-layer stacking for free.
 *
 * Bag links marked [data-cuh-cart-drawer-trigger] are real links to /cart (the no-JS
 * fallback). Once Horizon's <theme-drawer id="cart-drawer"> is defined, they open it
 * instead and get the same ARIA contract as Horizon's own trigger
 * (snippets/header-actions.liquid): aria-haspopup="dialog", aria-controls, aria-expanded.
 *
 * The compact layout (menu toggle + bag icon) is chosen by a container query on the header's own
 * width, not the viewport: Horizon's cart drawer squeezes the page from 990px. So "compact" here
 * means "the menu toggle is rendered", tracked with a ResizeObserver.
 */
const CART_DRAWER_ID = 'cart-drawer';

class CuhHeader extends HTMLElement {
  #resizeObserver = new ResizeObserver(() => this.#onResize());
  /** Set while the mobile menu closes to hand focus to the cart drawer instead of the menu toggle. */
  #handingOffToCart = false;

  connectedCallback() {
    document.addEventListener('shopify:cart:lines-update', this.onCartUpdate);
    document.addEventListener('click', this.onContinueShoppingClick);
    this.#setUpCartTriggers();

    this.toggle = this.querySelector('[data-cuh-drawer-open]');
    this.dialog = this.querySelector('dialog');
    this.closeButton = this.querySelector('[data-cuh-drawer-close]');
    if (!this.toggle || !this.dialog) return;

    this.toggle.addEventListener('click', this.open);
    this.closeButton?.addEventListener('click', this.close);
    this.dialog.addEventListener('close', this.onClose);
    this.dialog.addEventListener('click', this.onBackdropClick);
    this.dialog.addEventListener('keydown', this.onDialogKeydown);
    this.#resizeObserver.observe(this);
  }

  disconnectedCallback() {
    this.#resizeObserver.disconnect();
    document.removeEventListener('shopify:cart:lines-update', this.onCartUpdate);
    document.removeEventListener('click', this.onContinueShoppingClick);
    document.removeEventListener('theme-drawer:open', this.onCartDrawerChange);
    document.removeEventListener('theme-drawer:close', this.onCartDrawerChange);
    if (this.dialog?.open) this.dialog.close();
  }

  /** Upgrades the bag links into cart-drawer triggers once Horizon's drawer is ready. */
  async #setUpCartTriggers() {
    const triggers = [...this.querySelectorAll('[data-cuh-cart-drawer-trigger]')];
    if (!triggers.length || !document.getElementById(CART_DRAWER_ID)) return;

    await customElements.whenDefined('theme-drawer');
    if (!this.isConnected) return;

    for (const trigger of triggers) {
      trigger.setAttribute('role', 'button');
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.setAttribute('aria-controls', CART_DRAWER_ID);
      trigger.addEventListener('click', this.onCartTriggerClick);
      trigger.addEventListener('keydown', this.onCartTriggerKeydown);
    }
    this.cartTriggers = triggers;
    this.#syncCartExpanded();

    document.addEventListener('theme-drawer:open', this.onCartDrawerChange);
    document.addEventListener('theme-drawer:close', this.onCartDrawerChange);
  }

  /** @param {MouseEvent} event */
  onCartTriggerClick = (event) => {
    const drawer = /** @type {any} */ (document.getElementById(CART_DRAWER_ID));
    if (typeof drawer?.toggle !== 'function') return; // fall back to the /cart link

    // Let modified clicks (new tab/window) keep working as links.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0) return;
    event.preventDefault();

    let trigger = /** @type {HTMLElement} */ (event.currentTarget);

    // The mobile menu's Bag link: close the menu first, then open the drawer from the bag icon
    // so that focus returns to a visible trigger when the cart drawer closes.
    if (this.dialog?.contains(trigger)) {
      if (this.dialog.open) {
        this.#handingOffToCart = true;
        this.dialog.close();
      }
      trigger = this.querySelector('.cuh-header__bag-icon[data-cuh-cart-drawer-trigger]') ?? trigger;

      // From 990px the cart drawer can already be open next to the squeezed page (where the header is
      // compact). "Bag" should then just take the shopper to it rather than toggle it shut.
      if (drawer.hasAttribute('open')) {
        /** @type {HTMLElement | null} */ (drawer.querySelector('.theme-drawer__close-button'))?.focus();
        return;
      }
    }

    // theme-drawer returns focus to document.activeElement on close; links aren't focused
    // by a click in every browser (Safari), so focus the trigger explicitly first.
    trigger.focus({ preventScroll: true });
    drawer.toggle();
  };

  /** role="button" links should also activate with Space. @param {KeyboardEvent} event */
  onCartTriggerKeydown = (event) => {
    if (event.key !== ' ') return;
    event.preventDefault();
    /** @type {HTMLElement} */ (event.currentTarget).click();
  };

  /** @param {Event} event */
  onCartDrawerChange = (event) => {
    if (/** @type {HTMLElement | null} */ (event.target)?.id === CART_DRAWER_ID) this.#syncCartExpanded();
  };

  #syncCartExpanded() {
    const open = document.getElementById(CART_DRAWER_ID)?.hasAttribute('open') ?? false;
    for (const trigger of this.cartTriggers ?? []) trigger.setAttribute('aria-expanded', String(open));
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
    if (this.#handingOffToCart) {
      this.#handingOffToCart = false;
      return;
    }
    if (this.#isCompact()) this.toggle.focus();
  };

  /** True while the header shows its compact layout (menu toggle visible). */
  #isCompact() {
    return Boolean(this.toggle?.checkVisibility());
  }

  /**
   * Esc closes only the menu. Horizon's <theme-drawer> listens for Esc on the document and would
   * also close a cart drawer open beside the squeezed page; it skips events that are defaultPrevented.
   * Preventing the default also cancels the dialog's own close request, so close it here.
   * @param {KeyboardEvent} event
   */
  onDialogKeydown = (event) => {
    if (event.key !== 'Escape' || event.isComposing || !this.dialog.open) return;
    event.preventDefault();
    this.close();
  };

  /** Clicks on the ::backdrop land on the <dialog> itself (the panel fills its box). */
  onBackdropClick = (event) => {
    if (event.target === this.dialog) this.close();
  };

  /** The menu only exists in the compact layout; close it when the header widens out of it. */
  #onResize() {
    if (this.dialog?.open && !this.#isCompact()) this.close();
  }

  /**
   * "Continue shopping" in the empty cart drawer is a plain link. From 990px Horizon persists open
   * drawers across navigation (sessionStorage 'theme-drawer-open'), so the drawer would reopen on the
   * next page. Closing it on click clears that state before the navigation.
   * @param {MouseEvent} event
   */
  onContinueShoppingClick = (event) => {
    if (event.defaultPrevented || event.button > 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    const drawer = /** @type {any} */ (document.getElementById(CART_DRAWER_ID));
    if (!link || !drawer?.contains(link) || !link.matches('.cart-items__empty-button')) return;
    if (drawer.hasAttribute('open') && typeof drawer.close === 'function') drawer.close();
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
