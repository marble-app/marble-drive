// <marble-part src="https://…/p/…"></marble-part>: a shared part in any page.
//
//   <script src="https://<drive>/p/embed.js" async></script>
//   <marble-part src="https://<drive>/p/<token>" title="Weather"></marble-part>
//
// It is an iframe with scripts and nothing else, as tall as what is in it.
// The part keeps the changes made in it while the page is open. A host that
// would rather write the iframe itself can: the page posts
// { marblePart: true, id, height } to whatever frames it.
(() => {
  if (customElements.get('marble-part')) return;
  class MarblePart extends HTMLElement {
    static observedAttributes = ['src'];
    connectedCallback() {
      this.heard = (event) => {
        if (event.source !== this.frame?.contentWindow || event.data?.marblePart !== true) return;
        const height = Number(event.data.height);
        if (height > 0 && height <= 20000) this.frame.style.height = `${Math.ceil(height)}px`;
      };
      addEventListener('message', this.heard);
      this.draw();
    }
    disconnectedCallback() { removeEventListener('message', this.heard); }
    attributeChangedCallback() { if (this.isConnected) this.draw(); }
    draw() {
      let src;
      try { src = new URL(this.getAttribute('src'), document.baseURI); } catch { return; }
      if (!/^https?:$/.test(src.protocol)) return;
      const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
      root.innerHTML = '<style>:host{display:block}iframe{display:block;width:100%;height:240px;border:0;color-scheme:light}</style>';
      this.frame = document.createElement('iframe');
      // allow-popups: a link in the part opens in a tab of its own.
      this.frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
      this.frame.setAttribute('referrerpolicy', 'no-referrer');
      this.frame.title = this.getAttribute('title') || 'Marble part';
      this.frame.src = src.href;
      root.append(this.frame);
    }
  }
  customElements.define('marble-part', MarblePart);
})();
