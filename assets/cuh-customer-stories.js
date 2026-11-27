/**
 * CuH customer stories: <cuh-story-video>.
 *
 * YouTube/Vimeo stories show a poster and a play button; the player iframe lives in a <template>
 * and is only inserted when the customer presses play, so no third-party player loads until then.
 */
class CuhStoryVideo extends HTMLElement {
  connectedCallback() {
    this.querySelector('[ref="play"]')?.addEventListener('click', this.#load, { once: true });
  }

  #load = () => {
    const template = this.querySelector('template');
    const iframe = template?.content.querySelector('iframe');
    if (!template || !iframe) return;

    const player = /** @type {HTMLIFrameElement} */ (iframe.cloneNode(true));
    this.replaceChildren(player);
    this.toggleAttribute('loaded', true);
    // Keep keyboard focus in the card now that the button it was on is gone.
    player.focus();
  };
}

if (!customElements.get('cuh-story-video')) customElements.define('cuh-story-video', CuhStoryVideo);
