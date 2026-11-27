/**
 * CuH bag add-ons: <cuh-cart-upsell> (markup in snippets/cuh-cart-upsell.liquid).
 *
 * The add itself is Horizon's: each card is a <product-form-component>, which posts to /cart/add,
 * fires `shopify:cart:lines-update` and lets <cart-items-component> morph the cart lines and
 * subtotal and <cart-icon>/<cuh-header> update the bag count. This element only:
 *  - shows a loading state on the card being added (and blocks a second click meanwhile),
 *  - re-renders its own section through Horizon's section renderer after any cart change, so the
 *    added product drops out of the list (and a removed one comes back, or the list hides when
 *    the bag empties),
 *  - fetches complementary recommendations when no products were picked,
 *  - announces the add and keeps keyboard focus in a sensible place,
 *  - keeps the price and hidden variant input in step with the variant <select>.
 */
import { sectionRenderer } from '@theme/section-renderer';

const CART_LINES_UPDATE = 'shopify:cart:lines-update';

class CuhCartUpsell extends HTMLElement {
  /** @type {AbortController | null} */
  #abort = null;

  connectedCallback() {
    this.#abort = new AbortController();
    const { signal } = this.#abort;

    document.addEventListener(CART_LINES_UPDATE, this.#onCartUpdate, { signal });
    this.addEventListener('change', this.#onVariantChange, { signal });
    this.addEventListener('click', this.#onClick, { signal, capture: true });

    // The cart page render has no recommendations; fetch them once (the response is marked performed).
    CuhCartUpsell.#statusRegion();

    if (this.dataset.recommendationsUrl && this.dataset.recommendationsPerformed !== 'true') {
      this.#render().catch(CuhCartUpsell.#warn);
    }
  }

  disconnectedCallback() {
    this.#abort?.abort();
    this.#abort = null;
  }

  /** @param {unknown} error */
  static #warn(error) {
    if (error instanceof Error && error.name === 'AbortError') return;
    console.warn('[cuh-cart-upsell]', error);
  }

  /**
   * One polite live region on <body>. It can't live in the section: the section is re-rendered
   * on every add and is `hidden` once the last add-on is in the bag, which would swallow the message.
   */
  static #statusRegion() {
    let region = document.getElementById('CuhUpsellStatus');
    if (!region) {
      region = document.createElement('p');
      region.id = 'CuhUpsellStatus';
      region.className = 'visually-hidden';
      region.setAttribute('role', 'status');
      region.setAttribute('aria-live', 'polite');
      region.setAttribute('aria-atomic', 'true');
      document.body.append(region);
    }
    return region;
  }

  /** The live element for this section (a morph can swap it out). */
  get #current() {
    const id = this.dataset.sectionId;
    if (!id) return this;
    return /** @type {CuhCartUpsell | null} */ (document.querySelector(`#shopify-section-${id} cuh-cart-upsell`)) ?? this;
  }

  /** A second click while a card is adding would add it twice; product-form only checks `disabled`. */
  #onClick = (/** @type {MouseEvent} */ event) => {
    const button = /** @type {Element} */ (event.target).closest?.('.cuh-upsell__add');
    if (!button) return;
    if (button.closest('[data-cuh-upsell-card]')?.getAttribute('aria-busy') === 'true') {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  #onVariantChange = (/** @type {Event} */ event) => {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement) || !select.matches('[data-cuh-upsell-variant]')) return;

    const card = select.closest('[data-cuh-upsell-card]');
    const input = card?.querySelector('input[name="id"]');
    if (input instanceof HTMLInputElement) input.value = select.value;

    const option = select.selectedOptions[0];
    const price = card?.querySelector('[data-cuh-upsell-price]');
    if (!option || !(price instanceof HTMLElement)) return;

    const now = document.createElement('span');
    now.className = 'cuh-upsell__price-now';
    now.textContent = option.dataset.price ?? '';

    if (option.dataset.comparePrice) {
      const sale = Object.assign(document.createElement('span'), {
        className: 'visually-hidden',
        textContent: `${price.dataset.labelSale ?? ''} `,
      });
      const regular = Object.assign(document.createElement('span'), {
        className: 'visually-hidden',
        textContent: ` ${price.dataset.labelRegular ?? ''} `,
      });
      const was = Object.assign(document.createElement('s'), {
        className: 'cuh-upsell__price-was',
        textContent: option.dataset.comparePrice,
      });
      price.replaceChildren(sale, now, regular, was);
    } else {
      price.replaceChildren(now);
    }
  };

  /**
   * @param {Event & { promise?: Promise<{ cart?: any, detail?: any }> }} event
   */
  #onCartUpdate = (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const card = target?.closest('[data-cuh-upsell-card]');
    const ours = Boolean(card && this.contains(card));

    /** @type {{ title: string, index: number, hadFocus: boolean } | null} */
    let added = null;
    if (ours && card) {
      card.setAttribute('aria-busy', 'true');
      added = {
        title: card.querySelector('.cuh-upsell__title')?.textContent?.trim() ?? '',
        index: [...this.querySelectorAll('[data-cuh-upsell-card]')].indexOf(card),
        hadFocus: card.contains(document.activeElement),
      };
    }

    if (!event.promise) {
      card?.removeAttribute('aria-busy');
      return;
    }

    event.promise
      .then(async ({ detail }) => {
        if (detail?.didError) {
          // product-form shows the error on the card; keep the card as it is.
          card?.removeAttribute('aria-busy');
          return;
        }

        await this.#render(detail?.items);
        if (added) this.#afterAdd(added);
      })
      .catch((error) => {
        card?.removeAttribute('aria-busy');
        CuhCartUpsell.#warn(error);
      });
  };

  /**
   * Re-renders the section. In recommendations mode, renders straight from the recommendations URL
   * for the bag's first product, so the list never flashes empty in between.
   * @param {Array<{ product_id: number }>} [items] - Cart lines after the change, when known
   */
  async #render(items) {
    const sectionId = this.dataset.sectionId;
    if (!sectionId) return; // Inside the cart drawer, which re-renders itself.

    const current = this.#current;
    let url;
    const base = current.dataset.recommendationsUrl;
    if (base && (!items || items.length > 0)) {
      url = new URL(base, window.location.origin);
      const first = items?.[0]?.product_id;
      if (first) url.searchParams.set('product_id', String(first));
    }

    await sectionRenderer.renderSection(sectionId, { cache: false, url });

    // A plain render can switch into recommendations mode (e.g. the picked list was emptied).
    const after = this.#current;
    if (!url && after.dataset.recommendationsUrl && after.dataset.recommendationsPerformed !== 'true') {
      await sectionRenderer.renderSection(sectionId, {
        cache: false,
        url: new URL(after.dataset.recommendationsUrl, window.location.origin),
      });
    }
  }

  /** @param {{ title: string, index: number, hadFocus: boolean }} added */
  #afterAdd({ title, index, hadFocus }) {
    const el = this.#current;
    const status = CuhCartUpsell.#statusRegion();
    const template = el.dataset.addedMessage || this.dataset.addedMessage || '';
    if (template) {
      const message = template.replace('[product]', title);
      status.textContent = '';
      requestAnimationFrame(() => {
        status.textContent = message;
      });
    }

    // The added card has gone; don't leave keyboard focus on <body>.
    if (!hadFocus || (document.activeElement && document.activeElement !== document.body)) return;
    const buttons = [...el.querySelectorAll('.cuh-upsell__add:not([disabled])')];
    /** @type {HTMLElement | null | undefined} */
    const next =
      /** @type {HTMLElement | undefined} */ (buttons[Math.min(index, buttons.length - 1)]) ??
      el.querySelector('[data-cuh-upsell-heading]') ??
      document.querySelector('.cart-page__summary [name="checkout"], #checkout');
    next?.focus();
  }
}

if (!customElements.get('cuh-cart-upsell')) {
  customElements.define('cuh-cart-upsell', CuhCartUpsell);
}
