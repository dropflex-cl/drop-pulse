class UgcCarousel extends HTMLElement {
  connectedCallback() {
    this.viewport = this.querySelector(".df-ugc__viewport");
    this.track = this.querySelector(".df-ugc__track");
    this.cards = Array.from(this.track.children);
    this.videos = Array.from(this.track.querySelectorAll("video"));
    this.nav = this.querySelector(".df-ugc__nav");
    this.dots = Array.from(this.querySelectorAll("[data-slide]"));
    this.motion = this.querySelector(".df-ugc__motion");
    this.preference = matchMedia("(prefers-reduced-motion: reduce)");
    this.speed = Number(this.dataset.speed) * (this.dataset.direction === "right" ? -1 : 1);
    this.events = new AbortController();
    const { signal } = this.events;

    this.preference.addEventListener("change", () => this.layout(), { signal });
    this.dots.forEach((dot, index) => {
      dot.addEventListener("click", () => {
        this.viewport.scrollLeft = this.cards[index].offsetLeft;
      }, { signal });
    });
    this.motion?.addEventListener("click", () => {
      this.paused = !this.paused;
      this.motion.toggleAttribute("data-paused", this.paused);
      this.motion.setAttribute("aria-label", this.paused ? "Reanudar el carrusel" : "Pausar el carrusel");
      this.updateMotion();
    }, { signal });
    this.viewport.addEventListener("scroll", () => this.updateDots(), { passive: true, signal });
    this.viewport.addEventListener("pointerdown", () => {
      this.touching = true;
      this.updateMotion();
    }, { passive: true, signal });
    const release = () => {
      if (!this.touching) return;
      clearTimeout(this.resumeTimer);
      this.resumeTimer = setTimeout(() => {
        this.touching = false;
        this.updateMotion();
      }, 1500);
    };
    window.addEventListener("pointerup", release, { signal });
    window.addEventListener("pointercancel", release, { signal });
    this.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;
      this.hovered = true;
      this.updateMotion();
    }, { signal });
    this.addEventListener("pointerleave", () => {
      this.hovered = false;
      this.updateMotion();
    }, { signal });
    this.addEventListener("focusin", () => {
      this.focused = true;
      this.updateMotion();
    }, { signal });
    this.addEventListener("focusout", (event) => {
      this.focused = this.contains(event.relatedTarget);
      this.updateMotion();
    }, { signal });
    this.visibility = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.updateMotion();
    });
    this.visibility.observe(this.viewport);
    this.size = new ResizeObserver(() => this.layout());
    this.size.observe(this.viewport);
    this.layout();
  }

  disconnectedCallback() {
    this.events.abort();
    this.visibility.disconnect();
    this.size.disconnect();
    this.videoObserver?.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    clearTimeout(this.resumeTimer);
    this.copies?.forEach((copy) => copy.remove());
    this.copies = [];
    this.visible = this.hovered = this.focused = this.touching = false;
  }

  layout() {
    if (!this.cards.length) return;
    const last = this.cards.at(-1);
    const bounds = last.offsetLeft + last.offsetWidth;
    const overflow = bounds > this.viewport.clientWidth + 1;
    const looping = overflow && this.speed !== 0 && !this.preference.matches &&
      !this.videos.some((video) => video.controls);
    this.classList.toggle("is-browsable", overflow);
    this.classList.toggle("is-looping", looping);
    if (this.nav) this.nav.hidden = !overflow || (!this.dots.length && !looping);
    if (this.motion) this.motion.hidden = !looping;

    if (looping && !this.copies?.length) {
      this.copies = this.cards.map((card) => {
        const copy = card.cloneNode(true);
        copy.inert = true;
        copy.setAttribute("aria-hidden", "true");
        this.track.append(copy);
        return copy;
      });
    } else if (!looping && this.copies?.length) {
      this.copies.forEach((copy) => copy.remove());
      this.copies = [];
    }
    this.cycle = this.copies?.[0]?.offsetLeft || 0;
    this.updateDots();
    this.observeVideos();
    this.updateMotion();
  }

  observeVideos() {
    this.videoObserver?.disconnect();
    if (!this.videos.length || this.dataset.autoplay !== "true") return;
    const videos = this.track.querySelectorAll("video");
    if (this.preference.matches) {
      videos.forEach((video) => video.pause());
      return;
    }
    this.videoObserver = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (isIntersecting) target.play().catch(() => {});
        else target.pause();
      });
    }, { threshold: 0.2 });
    videos.forEach((video) => this.videoObserver.observe(video));
  }

  updateDots() {
    if (!this.dots.length) return;
    const left = this.viewport.scrollLeft;
    const position = this.cycle ? left % this.cycle : left;
    const active = this.cards.findLastIndex((card) => card.offsetLeft <= position + 1);
    if (this.active === active) return;
    this.active = active;
    this.dots.forEach((dot, index) => {
      if (index === active) dot.setAttribute("aria-current", "true");
      else dot.removeAttribute("aria-current");
    });
  }

  updateMotion() {
    const running = this.cycle > 0 && this.visible && !this.paused &&
      !this.hovered && !this.focused && !this.touching;
    if (running && !this.frame) {
      this.lastTime = performance.now();
      this.position = this.viewport.scrollLeft;
      this.frame = requestAnimationFrame(this.advance);
    } else if (!running && this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  advance = (now) => {
    this.position += this.speed * Math.min(now - this.lastTime, 50) / 1000;
    this.position = (this.position % this.cycle + this.cycle) % this.cycle;
    this.lastTime = now;
    this.viewport.scrollLeft = this.position;
    this.frame = requestAnimationFrame(this.advance);
  };
}

if (!customElements.get("df-ugc")) customElements.define("df-ugc", UgcCarousel);
