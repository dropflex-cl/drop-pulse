/* Interacciones adaptadas de ShrineEnry PRO. Los nodos de cada variante se montan al conectarse. */
(() => {
  if (customElements.get('df-mentor-section')) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const motion = () => !reduced.matches && document.documentElement.dataset.dfMotion !== 'off' && !window.Shopify?.designMode;

  class MentorSection extends HTMLElement {
    connectedCallback() {
      // El editor puede insertar el elemento antes de que estén conectados sus hijos.
      this.mountFrame = requestAnimationFrame(() => this.mount());
    }

    mount() {
      this.listeners = new AbortController();
      const { signal } = this.listeners;
      this.querySelector('[data-df-mentor-pause]')?.addEventListener('click', event => {
        const paused = this.toggleAttribute('data-df-mentor-paused');
        event.currentTarget.setAttribute('aria-pressed', String(paused));
      }, { signal });

      this.mountFaq(signal);
      this.mountVideos(signal);
      if (motion() && 'IntersectionObserver' in window) {
        this.setAttribute('data-df-mentor-ready', '');
        this.observer = new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (entry.target === this) {
              this.toggleAttribute('data-df-mentor-in-view', entry.isIntersecting);
              if (entry.isIntersecting) {
                this.classList.add('is-in', 'in');
                this.animateNumber();
              }
            } else if (entry.isIntersecting) {
              entry.target.classList.add('in');
              this.observer.unobserve(entry.target);
            }
          }
        }, { threshold: 0.12 });
        this.observer.observe(this);
        this.querySelectorAll('[data-mentor-reveal]').forEach(node => this.observer.observe(node));
      } else {
        this.classList.add('is-in', 'in');
        this.querySelectorAll('[data-mentor-reveal]').forEach(node => node.classList.add('in'));
      }
    }

    disconnectedCallback() {
      cancelAnimationFrame(this.mountFrame);
      this.listeners?.abort();
      this.observer?.disconnect();
      this.videoObserver?.disconnect();
      cancelAnimationFrame(this.numberFrame ?? 0);
      cancelAnimationFrame(this.videoFrame ?? 0);
      this.querySelectorAll('video').forEach(video => video.pause());
    }

    mountFaq(signal) {
      const items = [...this.querySelectorAll('details.efq-item')];
      const buttons = [...this.querySelectorAll('.efq-dog')];
      const sync = index => {
        buttons[index]?.classList.toggle('is-active', items[index].open);
        buttons[index]?.setAttribute('aria-expanded', String(items[index].open));
      };
      items.forEach((item, index) => {
        item.addEventListener('toggle', () => sync(index), { signal });
        sync(index);
      });
      buttons.forEach((button, index) => button.addEventListener('click', () => {
        const item = items[index];
        if (!item) return;
        item.open = true;
        item.scrollIntoView({ behavior: motion() ? 'smooth' : 'instant', block: 'nearest' });
        item.querySelector('summary')?.focus({ preventScroll: true });
      }, { signal }));
    }

    mountVideos(signal) {
      const viewport = this.querySelector('.evt-viewport');
      if (!viewport) return;
      const videos = [...viewport.querySelectorAll('video')];
      const cards = [...viewport.querySelectorAll('.evt-card')];
      const dots = [...this.querySelectorAll('.evt-dot')];
      const sync = () => {
        const left = viewport.getBoundingClientRect().left;
        const active = cards.reduce((best, card, index) =>
          Math.abs(card.getBoundingClientRect().left - left) < Math.abs(cards[best].getBoundingClientRect().left - left) ? index : best, 0);
        dots.forEach((dot, index) => {
          dot.classList.toggle('is-active', index === active);
          dot.setAttribute('aria-current', String(index === active));
        });
      };
      viewport.addEventListener('scroll', sync, { passive: true, signal });
      this.runVideoStrip(viewport, cards, signal);
      dots.forEach((dot, index) => dot.addEventListener('click', () => {
        cards[index]?.scrollIntoView({ behavior: motion() ? 'smooth' : 'instant', block: 'nearest', inline: 'start' });
      }, { signal }));
      videos.forEach(video => video.addEventListener('play', () => {
        videos.filter(other => other !== video).forEach(other => other.pause());
      }, { signal }));
      if ('IntersectionObserver' in window) {
        this.videoObserver = new IntersectionObserver(entries => {
          entries.filter(entry => !entry.isIntersecting).forEach(entry => entry.target.pause());
        }, { threshold: 0.1 });
        videos.forEach(video => this.videoObserver.observe(video));
      }
    }

    // El desplazamiento continuo del carrusel original queda en pausa en foco, al tocar
    // el reproductor, fuera de pantalla y mientras la pestaña está oculta.
    runVideoStrip(viewport, cards, signal) {
      if (cards.length < 2 || !motion()) return;
      let previous = 0;
      let position = viewport.scrollLeft;
      let manual = 0;
      const release = () => { manual = performance.now() + 5000; };
      viewport.addEventListener('pointerdown', release, { signal });
      viewport.addEventListener('wheel', release, { passive: true, signal });
      viewport.addEventListener('keydown', release, { signal });
      const frame = time => {
        const max = viewport.scrollWidth - viewport.clientWidth;
        if (Math.abs(position - viewport.scrollLeft) > 2) position = viewport.scrollLeft;
        if (previous && max > 1 && motion() && !document.hidden && time > manual &&
            this.hasAttribute('data-df-mentor-in-view') && !this.hasAttribute('data-df-mentor-paused') &&
            !this.matches(':hover, :focus-within') && !cards.some(card => !card.querySelector('video')?.paused)) {
          position = (position + Math.min(time - previous, 50) * 0.025) % max;
          viewport.scrollLeft = position;
        }
        previous = time;
        this.videoFrame = requestAnimationFrame(frame);
      };
      this.videoFrame = requestAnimationFrame(frame);
    }

    animateNumber() {
      const number = this.querySelector('.egt-num[data-to]');
      const total = Number(number?.dataset.to);
      if (!number || !Number.isFinite(total) || this.counted) return;
      this.counted = true;
      const start = performance.now();
      const animate = time => {
        const progress = Math.min((time - start) / 850, 1);
        number.textContent = String(Math.round(total * (1 - (1 - progress) ** 3)));
        if (progress < 1 && motion()) this.numberFrame = requestAnimationFrame(animate);
        else number.textContent = String(total);
      };
      this.numberFrame = requestAnimationFrame(animate);
    }
  }

  customElements.define('df-mentor-section', MentorSection);
})();
