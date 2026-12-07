import { Fragment } from "react";
import { DECOR_PATHS } from "@/lib/events/decor";
import type { TickerItem } from "@/lib/events/ticker";
import { formatMoney } from "@/lib/store-preview/facts";
import type { StorefrontIcon } from "@/lib/shopify/components/_shared/storefront-icon";
import type { EventDecorUi, EventLook } from "@/lib/types";
import { DfIcon } from "./primitives";

// La ficha con la capa del evento (docs/spec-eventos.md): la barra (aviso, o título + ahorro + reloj
// en cajas), la cinta de avisos, la bajada del evento, la etiqueta con el % real y la cuenta
// regresiva. Repite el marcado de lib/shopify/components/_event (df-event-bar, df-event-ticker,
// df-event-badge, df-event-countdown) y de los bloques
// de _landing para que el CSS generado del tema lo dibuje igual. Sin las clases df-ev-only/df-ev-off:
// aquí se ve siempre lo que la pantalla pide («Con evento» o «Normal»). Va dentro de StoreFrame.

export interface EventLayerPreviewProps {
  /** null = la ficha sin evento. */
  look: EventLook | null;
  layers: { tokens: boolean; countdown: boolean; decor: boolean };
  /** Lo que muestra df-event.js: antesala sin reloj, o «Termina en» y lo que falta; null sin contador. */
  countdown: { label: string; time: string; phase: "early" | "calm" | "urgent" } | null;
  /** Reloj de la barra (días, horas, minutos, segundos) hasta el término; null sin evento. */
  clock?: [string, string, string, string] | null;
  /** Antesala: sin ahorro, la barra dice el texto de la antesala bajo el título. */
  early?: boolean;
  /** La cinta de avisos: aviso, mensajes propios y políticas (lib/events/ticker.ts). */
  ticker?: TickerItem[];
  mentorLayout?: boolean;
  storefrontIcon?: StorefrontIcon;
  product: { title: string; subtitle: string; eventSubtitle?: string | null; price: number | null; compareAt: number | null; currency: string; image?: string };
}

function Decor({ name }: { name: EventDecorUi }) {
  return (
    <svg className="df-event-decor" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={DECOR_PATHS[name]} />
    </svg>
  );
}

const UNITS = ["Días", "Hrs", "Min", "Seg"];

/** snippets/df-event-bar.liquid con la capa de la cuenta regresiva. */
function ClockBar({ look, decor, clock, early, saving }: { look: EventLook; decor: EventDecorUi | null; clock: [string, string, string, string] | null; early: boolean; saving: string | null }) {
  return (
    <aside className="df df-event-bar df-event-bar--clock" aria-label={look.headline}>
      {look.kind === "christmas" && decor ? (
        <span className="df-event-christmas-trim" aria-hidden="true">
          <span className="df-event-christmas-lights" />
        </span>
      ) : null}
      <div className="df-event-bar__inner">
        <div className="df-event-bar__lead">
          <p className="df-event-bar__headline">
            <span>{look.headline}</span>
            {decor ? <Decor name={decor} /> : null}
          </p>
          {saving ? <p className="df-event-bar__sub">{saving}</p> : early ? <p className="df-event-bar__sub">{look.earlyLabel}</p> : null}
        </div>
        {clock ? (
          <div className="df-event-bar__clock">
            <div className="df-event-bar__boxes" aria-hidden="true">
              {clock.map((n, i) => (
                <Fragment key={UNITS[i]}>
                  {i > 0 ? <span className="df-event-bar__sep">:</span> : null}
                  <span className="df-event-bar__box">
                    <span className="df-event-bar__num">{n}</span>
                    <span className="df-event-bar__unit">{UNITS[i]}</span>
                  </span>
                </Fragment>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

/** snippets/df-event-ticker.liquid, quieta en su primer cuadro (como la vista previa de la cinta de beneficios). */
function Ticker({ items }: { items: TickerItem[] }) {
  const isStatic = items.length < 2;
  const set = items.map((it, i) => (
    <li key={i} className="df-scrolling-benefits__item">
      <span className="df-scrolling-benefits__icon">
        <DfIcon name={it.icon} />
      </span>
      <span className="df-scrolling-benefits__text">{it.text}</span>
    </li>
  ));
  return (
    <df-scrolling-benefits
      className={`df df-scrolling-benefits df-scrolling-benefits--hover-pause df-event-ticker${isStatic ? " df-scrolling-benefits--static" : ""}`}
      style={{ "--df-sb-pt": "0px", "--df-sb-pb": "0px", "--df-sb-gap": "40px", "--df-sb-text": "13px", "--df-sb-icon": "18px", "--df-marquee-duration": `${Math.max(8, Math.floor(items.length * 260 / 40))}s` } as React.CSSProperties}
      data-speed="40"
      data-static={isStatic ? "" : undefined}
      // Como la vista previa de la cinta de beneficios: detenida en su primer cuadro.
      data-paused={isStatic ? undefined : ""}
    >
      <div className="df-scrolling-benefits__bar">
        <div className="df-scrolling-benefits__viewport">
          <div className="df-scrolling-benefits__track" data-df-track="">
            <ul className="df-scrolling-benefits__set" role="list" data-df-set="">
              {set}
            </ul>
            {isStatic ? null : (
              <ul className="df-scrolling-benefits__set" role="list" aria-hidden="true" inert>
                {set}
              </ul>
            )}
          </div>
        </div>
        {isStatic ? null : (
          <button type="button" className="df-event-ticker__pause" data-df-pause="" aria-pressed="false" aria-label="Pausar avisos">
            <span className="df-event-ticker__icon-pause">
              <DfIcon name="pause" />
            </span>
            <span className="df-event-ticker__icon-play"><DfIcon name="play" /></span>
          </button>
        )}
      </div>
    </df-scrolling-benefits>
  );
}

function MentorClock({ look, clock, saving, icon }: { look: EventLook; clock: EventLayerPreviewProps["clock"]; saving: string | null; icon?: StorefrontIcon }) {
  return <div className="df df-mentor ebu df-event-bar">
    <div className="ebu-top"><div className="ebu-in">
      <div className="ebu-left"><span className="ebu-icon" aria-hidden="true"><DfIcon name="gift" /></span><div className="ebu-titles"><span className="ebu-title">{look.headline}</span>{saving ? <span className="ebu-sub">{saving}</span> : null}</div></div>
      {clock ? <div className="ebu-timer"><div className="ebu-boxes">{clock.map((value, index) => <Fragment key={UNITS[index]}>
        {index > 0 ? <span className="ebu-colon" aria-hidden="true"><i/><i/></span> : null}
        <span className="ebu-box"><span className="ebu-num">{value}</span><span className="ebu-unit">{UNITS[index]}</span></span>
      </Fragment>)}</div></div> : null}
      <span className="ebu-btn">Ver oferta<i aria-hidden="true"><DfIcon name="arrow-right" /></i></span>
    </div></div>
    <span className="ebu-line" aria-hidden="true"/><div className="ebu-phrase">{look.announcement}</div>
    {look.tickerItems.length ? <div className="ebu-ribbon"><div className="ebu-belt"><span className="ebu-group">
      {look.tickerItems.map((item, index) => <Fragment key={index}><span className="ebu-item">{item}</span>
        <span className="ebu-sep" aria-hidden="true"><DfIcon name={icon ?? "sparkles"} /></span></Fragment>)}
    </span></div></div> : null}
  </div>;
}

function MentorEventTicker({ items, countdown, icon }: { items: TickerItem[]; countdown: EventLayerPreviewProps["countdown"]; icon?: StorefrontIcon }) {
  const messages = items.map((item, index) => <Fragment key={index}><span className={`etk-item${index === 0 ? " is-hl" : ""}`}><span className="etk-txt">{item.text}</span></span><span className="etk-sep" aria-hidden="true"><DfIcon name={icon ?? "sparkles"} /></span></Fragment>);
  return <div className="df df-mentor etk has-back">
    {countdown ? <p className={`df-event-countdown df-event-countdown--${countdown.phase}`}><span>{countdown.label}</span><span className="df-event-countdown__time">{countdown.time}</span></p> : null}
    <div className="etk-stage">
      <div className="etk-band etk-band--back" aria-hidden="true"><div className="etk-belt"><span className="etk-set">{messages}</span></div></div>
      <div className="etk-band etk-band--front"><div className="etk-belt"><span className="etk-set">{messages}</span></div></div>
    </div>
  </div>;
}

export function EventLayerPreview({ look, layers, countdown, clock = null, early = false, ticker = [], product, mentorLayout = false, storefrontIcon }: EventLayerPreviewProps) {
  const { price, compareAt, currency } = product;
  const save = price != null && compareAt != null && compareAt > price ? compareAt - price : 0;
  const percent = save > 0 && compareAt ? Math.round((save * 100) / compareAt) : 0;
  const decor = look && layers.decor ? look.decor : null;
  const christmas = look?.kind === "christmas" && layers.decor;
  const vars = look
    ? ({
        "--df-event-surface": look.surface,
        "--df-event-on-surface": look.onSurface,
        // En la tienda el evento cambia el botón del tema (--color-primary-button-*); aquí el botón es el del acento.
        ...(layers.tokens ? { "--df-event-accent": look.accent, "--df-event-on-accent": look.onAccent, "--df-product-accent": look.accent, "--df-product-on-accent": look.onAccent } : {}),
      } as React.CSSProperties)
    : undefined;
  const subtitle = look && product.eventSubtitle ? product.eventSubtitle : product.subtitle;

  return (
    <div className={`df flex flex-col pb-4${christmas ? " df-event-christmas-preview" : ""}`} style={vars}>
      {look && layers.countdown ? (
        <>
          {mentorLayout
            ? <MentorClock look={look} clock={clock} saving={percent > 0 ? `Ahorra ${percent} %` : null} icon={storefrontIcon} />
            : <ClockBar look={look} decor={decor} clock={clock} early={early} saving={percent > 0 ? `Ahorra ${percent} %` : null} />}
        </>
      ) : look ? (
        <aside className="df df-event-bar">
          {decor ? <Decor name={decor} /> : null}
          <p className="df-event-bar__text">{look.announcement}</p>
          {decor ? <Decor name={decor} /> : null}
        </aside>
      ) : null}
      <div className="aspect-video w-full overflow-hidden bg-(--df-surface)">
        {/* eslint-disable-next-line @next/next/no-img-element -- vista de la tienda: la foto tal cual, como en el tema. */}
        {product.image ? <img src={product.image} alt="" className="size-full object-cover" /> : null}
      </div>
      <div className="flex flex-col gap-3 px-4 pt-3">
        <p className="df df-heading df-title">{product.title}</p>
        {subtitle ? <p className="df df-subtitle">{subtitle}</p> : null}
        <hr className="m-0 border-0 border-t border-(--df-hairline)" />
        {price != null ? (
          <div className="df df-price">
            <span className="df-price__now">{formatMoney(price, currency)}</span>
            {save > 0 ? (
              <>
                <span className="df-price__was">
                  <s>{formatMoney(compareAt!, currency)}</s>
                </span>
                <span className="df-price__badge">Ahorras {formatMoney(save, currency)}</span>
              </>
            ) : null}
            {look ? (
              <span className="df-event-badge">
                {decor ? <Decor name={decor} /> : null}
                <span>{look.badge}</span>
                {percent > 0 ? <span>−{percent} %</span> : null}
              </span>
            ) : null}
            {look && countdown ? (
              <p className={`df-event-countdown${countdown.phase === "calm" ? "" : ` df-event-countdown--${countdown.phase}`}`}>
                <span>{countdown.label}</span>
                <span className="df-event-countdown__time">{countdown.time}</span>
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="grid h-12 place-items-center rounded-(--df-radius) bg-(--df-accent) text-small font-semibold text-(--df-on-accent)">Comprar ahora</div>
      </div>
      {christmas ? <span className="df-event-christmas-snow df-event-christmas-snow--preview" aria-hidden="true" /> : null}
      {look && layers.countdown && ticker.length ? (mentorLayout
        ? <MentorEventTicker items={ticker} countdown={countdown} icon={storefrontIcon} />
        : <div className="df df-offer-ticker">
        {countdown ? <p className={`df-event-countdown df-event-countdown--${countdown.phase}`}>
          <span>{countdown.label}</span><span className="df-event-countdown__time">{countdown.time}</span>
        </p> : null}
        <Ticker items={ticker} />
      </div>) : null}
    </div>
  );
}
