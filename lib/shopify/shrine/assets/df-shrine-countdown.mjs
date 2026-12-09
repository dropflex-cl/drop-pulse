export function restoreVisitDeadline({ productId, sectionId, minutes, campaignEnd, now, storage }) {
  const duration = minutes * 60_000;
  if (!productId || !sectionId || !Number.isSafeInteger(duration) || duration <= 0) return null;
  const key = "dropflex:visit-countdown:" + productId + ":" + sectionId + ":" + minutes + ":" + (campaignEnd || "");
  const firstEnd = Math.min(now + duration, campaignEnd || Infinity);
  let end = firstEnd;
  try {
    const saved = Number(storage?.getItem(key));
    if (Number.isSafeInteger(saved) && saved > 0 && saved <= firstEnd) end = saved;
    else storage?.setItem(key, String(end));
  } catch {
    // Some browsers or privacy settings block persistent storage.
  }
  return { key, end };
}

function remainingTime(end, now, showHours) {
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  return {
    hours: Math.floor(seconds / 3600),
    minutes: showHours ? Math.floor(seconds / 60) % 60 : Math.floor(seconds / 60),
    seconds: seconds % 60,
  };
}

if (typeof window !== "undefined" && !customElements.get("df-shrine-countdown")) {
  class ShrineCountdown extends HTMLElement {
    connectedCallback() {
      this.timer = this.querySelector("[data-countdown]");
      if (!this.timer) return;
      this.hours = this.timer.querySelector("[data-h]");
      this.minutes = this.timer.querySelector("[data-m]");
      this.seconds = this.timer.querySelector("[data-s]");
      const campaignEnd = Number(this.dataset.end);
      this.end = campaignEnd;
      if (this.dataset.mode === "first_visit") {
        let storage;
        try { storage = window.localStorage; } catch {}
        const visit = restoreVisitDeadline({
          productId: this.dataset.product, sectionId: this.id, minutes: Number(this.dataset.start),
          campaignEnd, now: Date.now(), storage,
        });
        this.end = visit?.end;
        this.key = visit?.key;
      }
      if (!Number.isSafeInteger(this.end) || this.end <= 0) {
        this.timer.hidden = true;
        return;
      }
      if (this.key) window.addEventListener("storage", this.syncDeadline);
      window.addEventListener("pageshow", this.tick);
      this.tick();
      this.timer.setAttribute("data-ready", "");
    }

    disconnectedCallback() {
      clearTimeout(this.timeout);
      window.removeEventListener("storage", this.syncDeadline);
      window.removeEventListener("pageshow", this.tick);
    }

    syncDeadline = (event) => {
      const shared = Number(event.newValue);
      if (event.key !== this.key || !Number.isSafeInteger(shared) || shared <= 0) return;
      if (shared < this.end) {
        this.end = shared;
        this.tick();
      } else if (shared > this.end) {
        try {
          if (Number(localStorage.getItem(this.key)) > this.end) localStorage.setItem(this.key, String(this.end));
        } catch {}
      }
    };

    tick = () => {
      clearTimeout(this.timeout);
      const now = Date.now();
      const time = remainingTime(this.end, now, Boolean(this.hours));
      const paint = (node, value) => {
        if (!node) return;
        const text = String(value).padStart(2, "0");
        if (node.textContent !== text) node.textContent = text;
      };
      paint(this.hours, time.hours);
      paint(this.minutes, time.minutes);
      paint(this.seconds, time.seconds);
      const left = this.end - now;
      if (left > 0) {
        this.timeout = setTimeout(this.tick, (left % 1000 || 1000) + 5);
        return;
      }
      this.timer.hidden = this.dataset.hideAtEnd === "true";
      this.timer.setAttribute("data-expired", "");
      if (this.dataset.expiryLabel) {
        const label = this.timer.querySelector(".ebu-tlabel");
        if (label) label.textContent = this.dataset.expiryLabel;
      }
    };
  }

  class StickyHeader extends HTMLElement {
    connectedCallback() {
      this.resize = new ResizeObserver(() => {
        document.documentElement.style.setProperty("--df-shrine-header-offset", this.offsetHeight + "px");
      });
      this.resize.observe(this);
    }

    disconnectedCallback() {
      this.resize?.disconnect();
      document.documentElement.style.removeProperty("--df-shrine-header-offset");
    }
  }

  customElements.define("df-shrine-countdown", ShrineCountdown);
  customElements.define("df-shrine-sticky-header", StickyHeader);
}
