/**
 * CuH product page: <cuh-product>, <cuh-product-gallery>, <cuh-sticky-atc>.
 *
 * Cart and variant logic stay with Horizon: <variant-picker> fetches the page for the new
 * selection and fires `shopify:product:select`; <product-form-component> swaps the Add button and
 * posts to the cart (which fires `shopify:cart:lines-update` for the bag count and drawer).
 * This file only keeps the CuH-specific markup in step with the selected variant.
 */
import { morph, MORPH_OPTIONS } from '@theme/morph';

const PRODUCT_SELECT = 'shopify:product:select';
const CART_LINES_UPDATE = 'shopify:cart:lines-update';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const STICKY_GAP = 24;

/**
 * The element that actually scrolls. Horizon makes `.page-wrapper` the scroll container from 990px
 * (html/body are height-locked), and the document scrolls below that.
 * @param {Element} from
 * @returns {HTMLElement}
 */
function getScroller(from) {
  for (let el = from.parentElement; el && el !== document.body; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight) return el;
  }
  return /** @type {HTMLElement} */ (document.scrollingElement ?? document.documentElement);
}

/** Morph that updates the root element's attributes too (disabled, data-mode, ...). */
const SYNC_MORPH = { ...MORPH_OPTIONS, childrenOnly: false };

class CuhProduct extends HTMLElement {
  #abort = new AbortController();
  #resizeObserver = new ResizeObserver(() => this.#updateStickyColumns());
  #headerObserver = new ResizeObserver(([entry]) => this.#setHeaderHeight(entry?.target));

  connectedCallback() {
    const { signal } = this.#abort;
    // The gallery's height cap leaves room for the header group above it (CSS falls back to 112px).
    const headerGroup = document.getElementById('header-group');
    if (headerGroup) {
      this.#setHeaderHeight(headerGroup);
      this.#headerObserver.observe(headerGroup);
    }
    this.closest('.shopify-section')?.addEventListener(PRODUCT_SELECT, this.#onProductSelect, { signal });
    window.addEventListener('resize', () => this.#updateStickyColumns(), { signal, passive: true });
    for (const column of this.querySelectorAll('[data-cuh-sticky-col]')) this.#resizeObserver.observe(column);
  }

  disconnectedCallback() {
    this.#abort.abort();
    this.#resizeObserver.disconnect();
    this.#headerObserver.disconnect();
  }

  /** @param {Element | undefined} headerGroup */
  #setHeaderHeight(headerGroup) {
    if (!(headerGroup instanceof HTMLElement)) return;
    this.style.setProperty('--cuh-header-h', `${Math.ceil(headerGroup.offsetHeight)}px`);
  }

  /**
   * A column taller than the viewport would hide its bottom while stuck at the top, so let it
   * stick by its bottom edge instead (negative top). Shorter columns stick 24px from the top.
   */
  #updateStickyColumns() {
    for (const column of /** @type {NodeListOf<HTMLElement>} */ (this.querySelectorAll('[data-cuh-sticky-col]'))) {
      // Columns only stick in the two-column layout (a container query on the page width, so it
      // follows the squeezed page when a drawer is open rather than the viewport).
      if (getComputedStyle(column).position !== 'sticky') {
        column.style.removeProperty('--cuh-sticky-top');
        continue;
      }
      const top = Math.min(STICKY_GAP, window.innerHeight - column.offsetHeight - STICKY_GAP);
      column.style.setProperty('--cuh-sticky-top', `${top}px`);
    }
  }

  /** @param {Event & { promise?: Promise<any> }} event */
  #onProductSelect = (event) => {
    if (event.target instanceof Element && event.target.closest('product-card')) return;

    event.promise
      ?.then(({ detail } = {}) => {
        const html = detail?.html;
        if (!html) return;
        if (detail.productId && String(detail.productId) !== this.dataset.productId && !detail.newProduct) return;

        const fresh = html.querySelector(`cuh-product[data-section-id="${this.dataset.sectionId}"]`);
        if (fresh) {
          for (const current of /** @type {NodeListOf<HTMLElement>} */ (this.querySelectorAll('[data-cuh-sync]'))) {
            const next = fresh.querySelector(`[data-cuh-sync="${current.dataset.cuhSync}"]`);
            if (next) morph(current, next.cloneNode(true), SYNC_MORPH);
          }
        }

        const mediaId = detail.resource?.featured_media?.id;
        if (mediaId) this.querySelector('cuh-product-gallery')?.showMedia(String(mediaId));
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[cuh-product]', error);
      });
  };
}

class CuhProductGallery extends HTMLElement {
  /** @type {IntersectionObserver | undefined} */
  #observer;

  connectedCallback() {
    this.track = /** @type {HTMLElement | null} */ (this.querySelector('[data-cuh-track]'));
    this.slides = /** @type {HTMLElement[]} */ ([...this.querySelectorAll('[data-cuh-slide]')]);
    this.thumbs = /** @type {HTMLButtonElement[]} */ ([...this.querySelectorAll('[data-cuh-thumb]')]);
    if (!this.track || this.slides.length < 2) return;

    this.thumbs.forEach((thumb, index) => thumb.addEventListener('click', () => this.goTo(index)));

    this.#observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) this.#setActive(this.slides.indexOf(/** @type {HTMLElement} */ (entry.target)));
        }
      },
      { root: this.track, threshold: 0.6 }
    );
    for (const slide of this.slides) this.#observer.observe(slide);
  }

  disconnectedCallback() {
    this.#observer?.disconnect();
  }

  /** @param {number} index */
  goTo(index) {
    const slide = this.slides?.[index];
    if (!slide || !this.track) return;
    this.track.scrollTo({ left: slide.offsetLeft, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    this.#setActive(index);
  }

  /** @param {string} mediaId */
  showMedia(mediaId) {
    const index = this.slides?.findIndex((slide) => slide.dataset.mediaId === mediaId) ?? -1;
    if (index > -1) this.goTo(index);
  }

  /** @param {number} index */
  #setActive(index) {
    if (index < 0) return;
    this.thumbs?.forEach((thumb, i) => thumb.setAttribute('aria-current', String(i === index)));
    const thumb = this.thumbs?.[index];
    const list = thumb?.closest('ul');
    if (thumb && list && list.scrollWidth > list.clientWidth) {
      // Centre the active thumb. Measured against the strip itself: li.offsetLeft is relative to
      // the nearest positioned ancestor, not the list.
      const li = /** @type {HTMLElement} */ (thumb.parentElement);
      const offset = li.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft;
      list.scrollTo({
        left: offset - (list.clientWidth - li.offsetWidth) / 2,
        behavior: reducedMotion.matches ? 'auto' : 'smooth',
      });
    }
  }
}

/**
 * Sticky add-to-bag bar.
 * - Phones (page below 750px, CSS sets --cuh-sticky-atc-always: 1): always shown from first paint.
 *   The page has bottom padding of the bar's measured height (--cuh-sticky-atc-h on <html>), so the
 *   footer scrolls clear of it instead of the bar hiding there.
 * - 750px and up: data-visible is true only while the main Add to bag button is scrolled above the
 *   viewport and the footer is off screen.
 * At every width data-suppressed hides it while any Horizon <theme-drawer> (cart drawer) or the CuH
 * menu dialog is open: from 990px the cart drawer is a non-modal sidebar next to the squeezed page,
 * and the fixed bar would otherwise cover it.
 * It never adds anything itself: it submits the main product form with the main button.
 */
class CuhStickyAtc extends HTMLElement {
  #abort = new AbortController();
  /** @type {IntersectionObserver[]} */
  #observers = [];
  #anchorPassed = false;
  #footerVisible = false;
  #drawerOpen = false;
  #menuOpen = false;
  /** @type {number | undefined} */
  #addedTimer;
  #sizeObserver = new ResizeObserver(() => this.#measure());
  /** @type {MutationObserver | undefined} */
  #menuObserver;

  connectedCallback() {
    this.product = this.closest('cuh-product');
    this.anchor = this.product?.querySelector('[data-cuh-atc-anchor]');
    if (!this.product || !this.anchor) return;

    const { signal } = this.#abort;

    // The root extends far below the viewport, so "not intersecting" can only mean the button is
    // above the top edge. That keeps the state right even when a jump (Home key, resize, anchor link)
    // takes the button from below the fold to above it without ever crossing the viewport.
    const anchorObserver = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        this.#anchorPassed = !entry.isIntersecting;
        this.#render();
      },
      { rootMargin: '0px 0px 100000px 0px' }
    );
    anchorObserver.observe(this.anchor);
    this.#observers.push(anchorObserver);

    const footer = document.querySelector('footer');
    if (footer) {
      const footerObserver = new IntersectionObserver(([entry]) => {
        this.#footerVisible = Boolean(entry?.isIntersecting);
        this.#render();
      });
      footerObserver.observe(footer);
      this.#observers.push(footerObserver);
    }

    // The bar's real height (safe-area padding included) pads the page end on phones.
    this.#sizeObserver.observe(this);
    this.#measure();

    // Phone vs. larger layout comes from a container query on the page, so re-check on resize.
    window.addEventListener('resize', () => this.#render(), { signal, passive: true });

    // The CuH menu is a modal <dialog>; watch its open attribute.
    const menus = document.querySelectorAll('dialog.cuh-drawer');
    if (menus.length) {
      this.#menuObserver = new MutationObserver(this.#syncMenuState);
      for (const menu of menus) this.#menuObserver.observe(menu, { attributes: true, attributeFilter: ['open'] });
    }

    // Horizon's restore script can reopen the drawer during parsing, before any open event fires.
    this.#syncDrawerState();
    document.addEventListener('theme-drawer:open', this.#syncDrawerState, { signal });
    document.addEventListener('theme-drawer:close', this.#syncDrawerState, { signal });

    this.addEventListener('click', this.#onClick, { signal });
    document.addEventListener('focusin', this.#onFocusIn, { signal });
    document.addEventListener(CART_LINES_UPDATE, this.#onCartUpdate, { signal });
  }

  disconnectedCallback() {
    this.#abort.abort();
    for (const observer of this.#observers) observer.disconnect();
    this.#sizeObserver.disconnect();
    this.#menuObserver?.disconnect();
    this.#paddedScroller?.style.removeProperty('scroll-padding-bottom');
    document.documentElement.style.removeProperty('--cuh-sticky-atc-h');
  }

  /** @type {HTMLElement | undefined} */
  #paddedScroller;
  #padded = false;

  /** Phones: the CSS keeps the bar up regardless of scroll position. */
  get #always() {
    return getComputedStyle(this).getPropertyValue('--cuh-sticky-atc-always').trim() === '1';
  }

  /** Whether the bar is actually on screen (as the CSS decides it). */
  get visible() {
    return this.dataset.suppressed !== 'true' && (this.#always || this.dataset.visible === 'true');
  }

  #measure() {
    const height = this.offsetHeight;
    if (height) document.documentElement.style.setProperty('--cuh-sticky-atc-h', `${Math.ceil(height)}px`);
  }

  #syncDrawerState = () => {
    this.#drawerOpen = Boolean(document.querySelector('theme-drawer[open]'));
    this.#render();
  };

  #syncMenuState = () => {
    this.#menuOpen = Boolean(document.querySelector('dialog.cuh-drawer[open]'));
    this.#render();
  };

  #render() {
    const wasVisible = this.visible;
    const suppressed = this.#drawerOpen || this.#menuOpen;
    this.dataset.visible = String(this.#anchorPassed && !this.#footerVisible && !suppressed);
    this.dataset.suppressed = String(suppressed);
    const show = this.visible;
    if (show === wasVisible && this.#padded === show) return;

    // Don't hide the bar out from under keyboard focus.
    if (!show && this.contains(document.activeElement)) {
      /** @type {HTMLElement | null} */ (this.product?.querySelector('[ref="addToCartButton"]'))?.focus({
        preventScroll: true,
      });
    }

    // Anchored scrolling and focus scrolling keep clear of the bar while it is up.
    this.#paddedScroller?.style.removeProperty('scroll-padding-bottom');
    this.#padded = show;
    if (show) {
      this.#paddedScroller = getScroller(this);
      this.#paddedScroller.style.setProperty('scroll-padding-bottom', `${this.offsetHeight + 16}px`);
    }
  }

  /** Keep focused content out from under the bar (e.g. tabbing through the footer or a form). */
  #onFocusIn = (/** @type {FocusEvent} */ event) => {
    const target = event.target;
    if (!this.visible || !(target instanceof HTMLElement) || this.contains(target)) return;
    const barTop = this.getBoundingClientRect().top;
    const { bottom } = target.getBoundingClientRect();
    if (bottom > barTop) getScroller(target).scrollBy({ top: bottom - barTop + 16, behavior: 'instant' });
  };

  /** @param {MouseEvent} event */
  #onClick = (event) => {
    const button = /** @type {HTMLButtonElement | null} */ (
      event.target instanceof Element ? event.target.closest('[data-cuh-sticky-button]') : null
    );
    if (!button || button.disabled) return;

    const mainButton = /** @type {HTMLButtonElement | null} */ (
      this.product?.querySelector('product-form-component [ref="addToCartButton"]')
    );
    const form = mainButton?.form;

    if (button.dataset.mode === 'add' && mainButton && form && !mainButton.disabled) {
      form.requestSubmit(mainButton);
      return;
    }

    this.#goToPicker();
  };

  #goToPicker() {
    const picker = /** @type {HTMLElement | null} */ (this.product?.querySelector('[data-cuh-picker]'));
    if (!picker) return;
    picker.scrollIntoView({ block: 'center', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    const input = /** @type {HTMLInputElement | null} */ (
      picker.querySelector('input:checked[aria-disabled="true"]') ?? picker.querySelector('input:checked, input')
    );
    input?.focus({ preventScroll: true });
  }

  /** Brief "Added to bag" confirmation on the bar once the add made by our form succeeds. */
  #onCartUpdate = (/** @type {Event & { promise?: Promise<any> }} */ event) => {
    const form = this.product?.querySelector('product-form-component');
    if (!form || !(event.target instanceof Node) || !form.contains(event.target)) return;

    event.promise
      ?.then(({ detail } = {}) => {
        if (detail?.didError) return;
        const button = /** @type {HTMLElement | null} */ (this.querySelector('[data-cuh-sticky-button]'));
        const mainButton = /** @type {HTMLElement | null} */ (form.querySelector('[ref="addToCartButton"]'));
        for (const el of [button, mainButton]) el?.setAttribute('data-cuh-added', 'true');
        clearTimeout(this.#addedTimer);
        this.#addedTimer = window.setTimeout(() => {
          for (const el of [button, mainButton]) el?.removeAttribute('data-cuh-added');
        }, 2000);
      })
      .catch(() => {});
  };
}

if (!customElements.get('cuh-product')) customElements.define('cuh-product', CuhProduct);
if (!customElements.get('cuh-product-gallery')) customElements.define('cuh-product-gallery', CuhProductGallery);
if (!customElements.get('cuh-sticky-atc')) customElements.define('cuh-sticky-atc', CuhStickyAtc);
