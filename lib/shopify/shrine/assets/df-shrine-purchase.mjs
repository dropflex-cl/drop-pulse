const numeric = value => {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return NaN;
  return Number(String(value).replace(',', '.'));
};

export function reconcileEasySellPacks({ offer, plan, unitPrice, unitCompareAt, currency, rate = 1, embedded = false, formType }) {
  if (!offer || embedded || (formType && formType !== 'popup') || !Number.isSafeInteger(unitPrice) || unitPrice < 0) return [];
  if (plan && (plan.currency !== currency || !plan.offers.length)) return [];
  const offers = Array.isArray(offer.offers) ? offer.offers.filter(row => row && row.enabled !== false) : [];
  if (offers.some(row => row.preselected)) return [];
  const counts = offers.map(row => numeric(row.quantity));
  const packs = offers.flatMap((row, index) => {
    const units = counts[index];
    if (!Number.isSafeInteger(units) || units < 1 || counts.indexOf(units) !== counts.lastIndexOf(units)) return [];
    const subtotal = unitPrice * units;
    const amount = numeric(row.discount?.value ?? 0);
    const type = row.discount?.type ?? 'none';
    if (!Number.isSafeInteger(subtotal) || !Number.isFinite(amount) || amount < 0) return [];
    let discount;
    if (type === 'percentage' && amount <= 100) discount = subtotal * amount / 100;
    else if ((type === 'fixed_amount' || type === 'fixed') && Number.isFinite(rate) && rate > 0) discount = amount * rate * 100;
    else if (amount === 0) discount = 0;
    else return [];
    const price = Math.round(subtotal - discount);
    if (price < 0) return [];

    const expected = plan?.offers.find(pack => pack.units === units);
    if (plan && (!expected || expected.price !== price)) return [];
    const compareAt = plan
      ? (plan.show_compare_at ? expected.compare_at : null)
      : Math.max(subtotal, (unitCompareAt || 0) * units);
    return [{ units, price, compareAt: compareAt > price ? compareAt : null,
      label: expected?.title || (units === 1 ? '1 unidad' : units + ' unidades'),
      preferred: Boolean(expected && expected.id === plan.default_id) }];
  }).sort((left, right) => left.units - right.units);
  return packs.length > 1 ? packs : [];
}

function nativePack(plan, variant, units, currency) {
  if (plan?.provider !== 'shopify_native' || plan.currency !== currency || !variant?.available) return null;
  const match = plan.offers.find(offer => offer.units === units);
  if (!match || match.price !== variant.price * units) return null;
  const compareAt = plan.show_compare_at && match.compare_at > match.price ? match.compare_at : null;
  return { price: match.price, compareAt };
}

const PURCHASE_TAG = 'df-shrine-purchase';
if (typeof window !== 'undefined' && !customElements.get(PURCHASE_TAG)) {
  class ShrinePurchase extends HTMLElement {
    connectedCallback() {
      this.scope = this.closest('.shopify-section');
      if (!this.scope || this.observer) return;
      this.bundle = this.dataset.checkout === 'easysell_bundle';
      this.group = this.querySelector('[data-df-shrine-packs]');
      this.options = this.querySelector('[data-df-shrine-options]');
      const read = key => JSON.parse(this.querySelector('[data-df-shrine-' + key + ']').textContent);
      this.plan = read('plan');
      this.variants = new Map(read('variants').map(([id, price, compareAt, available]) =>
        [String(id), { price, compareAt, available }]));
      this.money = new Intl.NumberFormat(document.documentElement.lang || 'es-CL', {
        style: 'currency', currency: this.dataset.currency,
      });

      this.observer = new MutationObserver(records => {
        if (records.some(({ target }) => !this.contains(target) &&
          !(target instanceof Element && target.closest('[data-df-shrine-pack-price], [data-df-shrine-inline-total]')))) {
          this.schedule();
        }
      });
      this.observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['value', 'disabled'] });
      this.visibility = new IntersectionObserver(([entry]) => {
        this.scope.toggleAttribute('data-df-shrine-primary-visible', entry.isIntersecting);
      });
      this.scope.addEventListener('change', this.schedule);
      window.addEventListener('load', this.schedule);
      window.addEventListener('click', this.handleClick, true);
      if (this.bundle) window.addEventListener('submit', this.preventNativeCheckout, true);
      document.addEventListener('click', this.syncFromEasySell);
      this.refresh();
    }

    disconnectedCallback() {
      this.observer?.disconnect();
      this.observer = null;
      this.watchButtonColor(null);
      this.visibility?.disconnect();
      this.scope?.removeEventListener('change', this.schedule);
      window.removeEventListener('load', this.schedule);
      window.removeEventListener('click', this.handleClick, true);
      window.removeEventListener('submit', this.preventNativeCheckout, true);
      this.scope?.removeAttribute('data-df-shrine-bundle-ready');
      document.removeEventListener('click', this.syncFromEasySell);
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.restoreQuantity();
      this.scope?.removeAttribute('data-df-shrine-cod');
      this.scope?.removeAttribute('data-df-shrine-primary-visible');
      document.documentElement.removeAttribute('data-df-shrine-cod-active');
    }

    schedule = () => {
      if (!this.frame) this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.refresh();
      });
    };

    get form() { return document.getElementById(this.dataset.form); }
    get variantInput() { return this.form?.elements.namedItem('id'); }
    get variant() { return this.variants.get(this.variantInput?.value); }

    watchButtonColor(trigger) {
      if (this.coloredTrigger === trigger) return;
      this.colorObserver?.disconnect();
      this.coloredTrigger = trigger;
      if (!trigger) return;

      const colors = { background: 'var(--df-shrine-cod-bg)', color: 'var(--df-shrine-cod-text)',
        'border-color': 'var(--df-shrine-cod-bg)' };
      const paint = () => {
        for (const [property, value] of Object.entries(colors)) {
          if (trigger.style.getPropertyValue(property) !== value || trigger.style.getPropertyPriority(property) !== 'important') {
            trigger.style.setProperty(property, value, 'important');
          }
        }
      };
      // EasySell reapplies its inline theme after loading and when the variant changes.
      paint();
      this.colorObserver = new MutationObserver(paint);
      this.colorObserver.observe(trigger, { attributes: true, attributeFilter: ['style'] });
    }

    refresh() {
      const host = this.form?.querySelector('[data-df-shrine-easysell]');
      this.trigger = host?.querySelector('#es-popup-button, .es-popup-button');
      this.watchButtonColor(host?.hasAttribute('data-df-shrine-colored') ? this.trigger ?? null : null);
      this.embedded = !this.trigger && host?.querySelector('#easysell, #easysell-embedded-form, .es-embedded-form');
      const nativeButton = this.form?.querySelector('button[name="add"]');
      const cta = this.trigger || this.embedded || (!this.bundle && nativeButton);
      if (this.bundle) this.scope.toggleAttribute('data-df-shrine-bundle-ready', Boolean(cta));
      if (this.cta !== cta) {
        this.visibility.disconnect();
        this.cta = cta;
        this.scope.removeAttribute('data-df-shrine-primary-visible');
        if (cta) this.visibility.observe(cta);
      }

      this.scope.toggleAttribute('data-df-shrine-cod', Boolean(this.trigger || this.embedded));
      document.documentElement.toggleAttribute('data-df-shrine-cod-active', Boolean(this.trigger || this.embedded));
      const variant = this.variant;
      if (!variant || this.selectedVariant !== this.variantInput.value) this.unverifiedUnits = null;
      this.selectedVariant = this.variantInput?.value;
      const provider = this.dataset.provider;
      const packs = !this.bundle && this.trigger && variant?.available && (!provider || provider === 'easysell' || provider === 'shopify_native')
        ? this.getEasySellPacks(variant) : [];
      this.renderPacks(packs);

      if (this.trigger && !this.bundle) {
        const pack = this.packs.find(row => row.units === this.units);
        this.writeQuantity(this.unverifiedUnits ?? pack?.units ?? 1);
        this.paint(pack);
      } else if (this.embedded || this.bundle) {
        this.restoreQuantity();
        this.paint(null);
      } else {
        this.restoreQuantity();
        const choice = this.scope.querySelector('quantity-breaks input[type="radio"]:checked');
        const group = choice?.closest('quantity-breaks');
        const units = numeric(group?.querySelector('label[data-input="' + choice.dataset.input + '"]')?.dataset.quantity);
        this.paint(nativePack(this.plan, variant, units, this.dataset.currency));
      }
    }

    getEasySellPacks(variant) {
      const all = window.EASYSELL_QUANTITY_OFFERS;
      if (!Array.isArray(all)) return [];
      const gid = 'gid://shopify/Product/' + this.dataset.product;
      const offer = all.find(row => row?.enabled !== false && row?.productIds?.includes(gid)) ??
        all.find(row => row?.enabled && String(row.productId) === this.dataset.product);
      return reconcileEasySellPacks({
        offer, plan: this.plan, unitPrice: variant.price, unitCompareAt: variant.compareAt,
        currency: this.dataset.currency, rate: numeric(window.Shopify?.currency?.rate ?? 1),
        embedded: Boolean(window.ES_EMBEDDED_OFFERS || offer?.design?.placement?.includes('button') || offer?.design?.embedded),
        formType: window.EASYSELL_CONFIG?.form_type,
      });
    }

    renderPacks(packs) {
      this.packs = packs;
      if (!this.unverifiedUnits && !packs.some(pack => pack.units === this.units)) {
        this.units = (packs.find(pack => pack.preferred) ?? packs[0])?.units;
      }
      const signature = JSON.stringify(packs);
      if (this.signature !== signature) {
        this.signature = signature;
        this.options.replaceChildren(...packs.map(pack => {
          const label = document.createElement('label');
          label.className = 'df-shrine-pack';
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = this.dataset.section + '-df-pack';
          radio.value = pack.units;
          radio.addEventListener('change', () => {
            this.unverifiedUnits = null;
            this.units = pack.units;
            this.refresh();
          });
          const title = document.createElement('span');
          title.textContent = pack.label;
          const price = document.createElement('span');
          price.className = 'df-shrine-pack__price';
          price.textContent = this.money.format(pack.price / 100);
          label.append(radio, title, price);
          return label;
        }));
      }
      for (const radio of this.options.querySelectorAll('input')) radio.checked = Number(radio.value) === this.units;
      this.group.hidden = packs.length === 0;
    }

    writeQuantity(units) {
      const form = this.form;
      if (!form) return;
      let input = form.querySelector('input[name="quantity"]');
      if (!input) {
        input = document.createElement('input');
        input.type = 'hidden';
        input.name = 'quantity';
        form.append(input);
        this.quantityInput = { input, created: true };
      } else if (this.quantityInput?.input !== input) {
        this.quantityInput = { input, value: input.value, attr: input.getAttribute('value') };
      }
      const quantity = String(units);
      if (input.value !== quantity) input.value = quantity;
      if (input.getAttribute('value') !== quantity) input.setAttribute('value', quantity);
      const id = this.variantInput;
      if (id && id.getAttribute('value') !== id.value) id.setAttribute('value', id.value);
    }

    restoreQuantity() {
      const state = this.quantityInput;
      if (!state) return;
      this.quantityInput = null;
      if (state.created) state.input.remove();
      else {
        if (state.attr === null) state.input.removeAttribute('value');
        else state.input.setAttribute('value', state.attr);
        state.input.value = state.value;
      }
    }

    paint(pack) {
      const amount = pack ? this.money.format(pack.price / 100) : '';
      const compare = pack?.compareAt ? this.money.format(pack.compareAt / 100) : '';
      const prices = [
        document.getElementById('price-' + this.dataset.section),
        document.getElementById('sticky-atc-separate-price-' + this.dataset.section),
      ];
      for (const price of prices) {
        if (!price) continue;
        const summary = price.querySelector('.df-shrine-summary-price');
        const host = summary || price;
        if (summary) {
          if (pack) summary.dataset.dfShrinePackDiscount = String(Boolean(compare));
          else summary.removeAttribute('data-df-shrine-pack-discount');
          for (const value of summary.querySelectorAll('[data-df-shrine-discount-value]')) {
            let text = value.dataset.unitValue;
            if (pack && compare) {
              const savings = pack.compareAt - pack.price;
              text = value.dataset.dfShrineDiscountValue === 'percentage'
                ? Math.floor(savings * 100 / pack.compareAt) + '%'
                : this.money.format(savings / 100);
            }
            if (value.textContent !== text) value.textContent = text;
          }
        } else {
          price.toggleAttribute('data-df-shrine-pack-active', Boolean(pack));
        }
        let display = host.querySelector('[data-df-shrine-pack-price]');
        if (pack && !display) {
          display = document.createElement('span');
          display.className = 'df-shrine-pack-price';
          display.setAttribute('data-df-shrine-pack-price', '');
          display.append(document.createElement('strong'), document.createElement('s'));
          host.prepend(display);
        }
        if (!display) continue;
        display.hidden = !pack;
        const [current, original] = display.children;
        if (current.textContent !== amount) current.textContent = amount;
        if (original.textContent !== compare) original.textContent = compare;
        original.hidden = !compare;
      }
      for (const total of this.scope.querySelectorAll('[data-df-shrine-inline-total]')) {
        const text = amount ? amount + ' •' : '';
        total.hidden = !pack;
        total.previousElementSibling.hidden = Boolean(pack);
        if (total.textContent !== text) total.textContent = text;
      }
    }

    preventNativeCheckout = event => {
      if (event.target !== this.form) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    handleClick = event => {
      if (!(event.target instanceof Element)) return;
      if (this.trigger?.contains(event.target)) this.refresh();
      if (!event.target.closest('sticky-atc .sticky-atc__button button') || !this.scope.contains(event.target)) return;
      if (!this.bundle && !this.trigger && !this.embedded) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.refresh();
      if (this.trigger) this.trigger.click();
      else this.embedded?.scrollIntoView({ block: 'center' });
    };

    syncFromEasySell = event => {
      if (!this.packs?.length || !(event.target instanceof Element) || !event.target.closest('#easysell .es-qo-container')) return;
      setTimeout(() => {
        const root = document.querySelector('#easysell .es-quantity-offers');
        const nodes = root ? [root, ...root.querySelectorAll(':scope > *, :scope > * > *')] : [];
        const store = nodes.find(node => node.__vue__?.$store)?.__vue__.$store;
        const units = numeric(store?.getters?.['offer/selectedOffer']?.quantity);
        if (!this.isConnected || !Number.isSafeInteger(units) || units < 1) return;
        const matching = this.packs.some(pack => pack.units === units);
        this.units = matching ? units : undefined;
        this.unverifiedUnits = matching ? null : units;
        this.refresh();
      }, 0);
    };
  }

  customElements.define(PURCHASE_TAG, ShrinePurchase);
}
