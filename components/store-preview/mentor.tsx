import { useId } from "react";
import { fill, fillPolicyTokens, formatMoney, type StoreFacts } from "@/lib/store-preview/facts";
import { DfIcon, DfStars } from "./primitives";
import { PdpEmptyPreview } from "./pdp-empty";
import type { PreviewProps } from "./types";

interface MentorContent {
  heading?: string;
  eyebrow?: string;
  transition_label?: string;
  intro?: string;
  body?: string;
  description?: string;
  closing?: string;
  subtitle?: string;
  badge?: string;
  cta_label?: string;
  social_proof_text?: string;
  heading_highlight?: string;
  us_label?: string;
  other_labels?: string[];
  footnote?: string;
  captions?: string[];
  chips?: string[];
  review_ids?: (string | null)[];
  items?: { title?: string; chip?: string; body?: string; question?: string; answer?: string }[];
  rows?: { feature: string; us: Cell; others: Cell[] }[];
}
type Cell = "yes" | "no" | "partial" | { text: string };
type Props = PreviewProps<MentorContent>;

function Photo({ src, alt = "" }: { src?: string; alt?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- archivo elegido en DropFlex.
  return src ? <img src={src} alt={alt} loading="lazy" /> : null;
}

export function MentorSeparator({ label }: { label?: string }) {
  const waves = ["esp-w3", "esp-w2", "esp-w1"].map(layer => (
    <svg key={layer} className={layer} viewBox="0 0 2400 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0,50 C200,0 400,0 600,50 C800,100 1000,100 1200,50 C1400,0 1600,0 1800,50 C2000,100 2200,100 2400,50 L2400,101 L0,101 Z" />
    </svg>
  ));
  return <div className="df df-mentor esp" aria-hidden={label ? undefined : true}>
    <span className="esp-wave esp-wave--top">{waves}</span>
    <div className="esp-band"><span className={`esp-pill${label ? "" : " esp-pill--solo"}`}>
      {label ? <span>{label}</span> : null}
      <span className="esp-arrow"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg></span>
    </span></div>
    <span className="esp-wave esp-wave--bottom">{waves}</span>
  </div>;
}

export function MentorRoute({ content, facts, images }: Props) {
  if (!content.heading || !content.items?.length) return <PdpEmptyPreview component="mechanism" />;
  return <>
    <MentorSeparator label={content.transition_label} />
    <section className="df df-mentor prb prb-anim" style={{ "--prb-tilt": 3 } as React.CSSProperties}>
      <div className="prb-wrap">
        <div className="prb-head"><span className="prb-pill"><span className="prb-dot" />Así funciona</span><h2 className="prb-title">{content.heading}</h2>{content.intro ? <p className="prb-intro">{content.intro}</p> : null}</div>
        <div className="prb-list">{content.items.map((item, index, items) => {
          const chipStyle = index === 0 ? "pain" : index === items.length - 1 ? "result" : "process";
          const photo = images.steps?.[index] || (index === 0 ? images.main?.[0] : undefined);
          return <div key={index} className={`prb-row${index % 2 ? " is-right" : ""}`} style={{ zIndex: items.length - index + 1 }}>
            <article className="prb-card">
              {photo ? <div className="prb-media"><Photo src={photo} alt={item.title} />{item.chip ? <span className={`prb-chip prb-chip--${chipStyle}`}>{item.chip}</span> : null}</div> : null}
              <div className="prb-body">{!photo && item.chip ? <span className="prb-step-label">{item.chip}</span> : null}<h3 className="prb-ct">{item.title}</h3><p className="prb-cx">{item.body}</p></div>
            </article>
            {index < items.length - 1 ? <span className="prb-arrow" aria-hidden="true"><svg viewBox="0 0 100 150"><path d="M8 10 C 55 2, 92 28, 78 62 C 68 86, 36 84, 44 62 C 52 42, 86 58, 80 98 C 77 116, 70 128, 62 140" /><path className="prb-head-a" d="M52 133 L 62 141 L 69 129" /></svg></span> : null}
          </div>;
        })}</div>
        {content.closing ? <div className="prb-close"><p>{content.closing}</p></div> : null}
        {facts.inventory?.available !== false ? <div className="prb-cta-wrap"><a className="prb-cta" href="#df-product-purchase">{content.cta_label ?? "Ver opciones de compra"}<span className="prb-cta-arrow"><DfIcon name="arrow-right" /></span></a></div> : null}
      </div>
    </section>
  </>;
}

export function MentorGuarantee({ content, facts, images }: Props) {
  if (!content.heading) return <PdpEmptyPreview component="guarantee" />;
  const { return_days, warranty_months, cod, free_shipping, threshold } = facts.policies;
  const value = return_days || warranty_months;
  const unit = return_days ? "días" : warranty_months === 1 ? "mes" : "meses";
  return <section className="df df-mentor egt egt-anim"><div className="egt-card">
    {images.photos?.length ? <div className="egt-pics">{images.photos.slice(0, 3).map((src, index) => src ? <div key={index} className="egt-pic" style={{ "--r": `${(index - 1) * 5}deg`, "--y": `${Math.abs(index - 1) * 9}px`, zIndex: 10 - index } as React.CSSProperties}><span className="egt-pic-in"><Photo src={src} /></span></div> : null)}</div> : null}
    <svg className="egt-shield" viewBox="0 0 46 52" aria-hidden="true"><path d="M23 3 L41 9.5 V24 C41 36 33.5 44.5 23 49 C12.5 44.5 5 36 5 24 V9.5 Z" /><path d="M15 26 L21 32 L32 20" /></svg>
    <p className="egt-label">{content.heading}</p>
    {value ? <><h2 className="egt-big"><span className="egt-num">{value}</span> {unit}</h2><p className="egt-sub">{return_days ? "Para solicitar cambios según las condiciones de la tienda" : "De garantía según las condiciones de la tienda"}</p></> : null}
    <div className="egt-text"><p>{content.body}</p></div>
    {facts.inventory?.available !== false ? <div><a className="egt-cta" href="#df-product-purchase">Ver opciones de compra<span aria-hidden="true">→</span></a></div> : null}
    {facts.policyLinks?.refund ? <div><a className="egt-link" href={facts.policyLinks.refund}>Ver condiciones de devolución</a></div> : null}
    <div className="egt-checks">
      {cod ? <span className="egt-check"><DfIcon name="check-circle" /><span>Pagas al recibir</span></span> : null}
      {free_shipping && !threshold ? <span className="egt-check"><DfIcon name="check-circle" /><span>Envío gratis</span></span> : null}
      {facts.policyLinks?.shipping ? <a className="egt-check" href={facts.policyLinks.shipping}><DfIcon name="check-circle" /><span>Consulta los envíos</span></a> : null}
    </div>
  </div></section>;
}

export function MentorCommunity({ content, images, facts }: Props) {
  const photos = (images.photos ?? []).slice(0, 8);
  if (!content.heading || !photos.some(Boolean)) return null;
  const wave = <svg viewBox="0 0 2880 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0 H2880 V46 C2760 86 2640 86 2520 56 C2400 26 2280 18 2160 46 C2040 76 1920 86 1800 56 C1680 26 1560 18 1440 46 C1320 86 1200 86 1080 56 C960 26 840 18 720 46 C600 76 480 86 360 56 C240 26 120 18 0 46 Z" /></svg>;
  return <section className="df df-mentor ecu ecu-anim">
    {["top", "bot"].map(side => <div key={side} className={`ecu-wave ecu-wave--${side}`}><div className="w2">{wave}</div><div className="w1">{wave}</div></div>)}
    <div className="ecu-head"><p className="ecu-label">{facts.storefrontIcon ? <DfIcon name={facts.storefrontIcon} className="ecu-symbol" /> : <span className="ecu-dot" aria-hidden="true" />}Comunidad</p><h2 className="ecu-title">{content.heading}</h2>{content.description ? <p className="ecu-desc">{content.description}</p> : null}</div>
    <div className="ecu-slider"><div className="ecu-track"><div className="ecu-belt">
      {photos.map((src, index) => src ? <div className="ecu-slide" key={index} style={{ "--rot": index % 2 ? "2deg" : "-2deg" } as React.CSSProperties}>
        <figure className={`ecu-card${content.captions?.[index] ? "" : " no-cap"}`}>
          <div className="ecu-media"><Photo src={src} /><span className="ecu-sticker" aria-hidden="true"><DfIcon name={facts.storefrontIcon ?? "heart"} /></span></div>
          {content.captions?.[index] ? <figcaption className="ecu-cap">{content.captions[index]}</figcaption> : null}
        </figure>
      </div> : null)}
    </div></div></div>
  </section>;
}

function Mark({ cell, own, facts }: { cell?: Cell; own?: boolean; facts: StoreFacts }) {
  if (typeof cell === "object") return <span className="ppc-text">{fillPolicyTokens(cell.text, facts)}</span>;
  const value = cell ?? "partial";
  const path = value === "yes" ? "M5 12.5l4.5 4.5L19 7.5" : value === "no" ? "M7 7l10 10M17 7L7 17" : "M7 12h10";
  return <span className={`ppc-mark ${value === "yes" && own ? "ppc-yes" : value === "no" ? "ppc-no" : "ppc-meh"}`} role="img" aria-label={{ yes: "Sí", no: "No", partial: "Parcial" }[value]}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg></span>;
}

function MentorComparisonTitle({ title, highlight }: { title: string; highlight?: string }) {
  const index = highlight ? title.indexOf(highlight) : -1;
  if (!highlight || index < 0) return title;
  return <>{title.slice(0, index)}<span className="ppc-hl"><span className="ppc-hl-t">{highlight}</span><svg className="ppc-ul" viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true"><path d="M3 9 C 50 3, 120 3, 197 8" /></svg></span>{title.slice(index + highlight.length)}</>;
}

export function MentorComparison({ content, facts, images }: Props) {
  const labels = content.other_labels ?? [];
  const rows = (content.rows ?? []).filter(row => [row.feature, ...[row.us, ...row.others].map(cell => typeof cell === "object" ? cell.text : "")].every(text => !fillPolicyTokens(text, facts).includes("{")));
  if (!rows.length || !labels.length) return <PdpEmptyPreview component="comparison-table" />;
  const own = content.us_label || "Nuestra tienda";
  const hero = images.product?.[0] ?? facts.productImage;
  return <>
    <MentorSeparator label={content.transition_label} />
    <section className="df df-mentor ppc ppc-anim" style={{ "--df-mentor-row-end": rows.length + 2 } as React.CSSProperties}>
      <div className="ppc-wrap">
        <div className="ppc-head">{content.eyebrow ? <span className="ppc-pill"><span className="ppc-dot" />{content.eyebrow}</span> : null}<h2 className="ppc-title"><MentorComparisonTitle title={content.heading ?? ""} highlight={content.heading_highlight} /></h2>{content.subtitle ? <p className="ppc-sub">{content.subtitle}</p> : null}</div>
        <div className={`ppc-card${labels.length === 2 ? " ppc-card--three" : ""}`} role="table" aria-label={content.heading}>
          <div className="ppc-col" aria-hidden="true" />{content.badge ? <div className="ppc-badge">{content.badge}</div> : null}
          <div className="ppc-row" role="row">
            <div className="ppc-c ppc-h ppc-h--empty" role="columnheader"><span className="df-visually-hidden">Característica</span></div>
            <div className="ppc-c ppc-h" role="columnheader">{hero ? <div className="ppc-prod"><Photo src={hero} alt={own} /></div> : null}<span className="ppc-name">{own}</span></div>
            {labels.map((label, index) => <div key={index} className="ppc-c ppc-h" role="columnheader"><div className="ppc-ico">{images.alternatives?.[index] ? <Photo src={images.alternatives[index]} /> : <DfIcon name="package" />}</div><span className="ppc-name ppc-name--dim">{label}</span></div>)}
          </div>
          {rows.map((row, index) => <div className="ppc-row" role="row" key={index}>
            <div className="ppc-c ppc-b ppc-r" role="rowheader"><span className="ppc-bt">{fillPolicyTokens(row.feature, facts)}</span></div>
            <div className="ppc-c ppc-r" role="cell"><Mark cell={row.us} own facts={facts} /></div>
            {labels.map((_, i) => <div className="ppc-c ppc-r" role="cell" key={i}><Mark cell={row.others[i]} facts={facts} /></div>)}
          </div>)}
        </div>
        {content.footnote ? <p className="ppc-sub">{content.footnote}</p> : null}
        {facts.inventory?.available !== false ? <div className="ppc-cta-wrap"><a className="ppc-cta" href="#df-product-purchase">{content.cta_label ?? "Ver opciones de compra"}<span className="ppc-arrow"><DfIcon name="arrow-right" /></span></a></div> : null}
      </div>
    </section>
  </>;
}

export function MentorFaq({ content, facts, images }: Props) {
  const group = useId();
  const items = (content.items ?? []).flatMap((item, position) => {
    const question = fillPolicyTokens(item.question, facts), answer = fillPolicyTokens(item.answer, facts);
    return question && answer && !`${question}${answer}`.includes("{") ? [{ question, answer, photo: images.questions?.[position] }] : [];
  });
  if (!items.length) return <PdpEmptyPreview component="faq-and-text" />;
  const social = fill(content.social_proof_text, facts);
  const stage = images.stage?.[0] ?? facts.productImage;
  return <section className="df df-mentor efq efq-anim"><div className="efq-wrap">
    <div className="efq-side">
      <div className="efq-head">
        {content.eyebrow ? <p className="efq-label"><span className="efq-dot" />{content.eyebrow}</p> : null}
        <h2 className="efq-title"><span className="efq-t1">{content.heading}</span></h2>
        {content.body ? <p className="efq-intro">{content.body}</p> : null}
        {social && !social.includes("{") ? <p className="efq-intro">{social}</p> : null}
      </div>
      <div className="efq-stage-wrap">
        <div className="efq-stage"><span className="efq-glow" aria-hidden="true" /><div className="efq-ring">
          {items.map((item, i) => <div className="efq-arm" key={i} style={{ "--a": `${i * 360 / items.length}deg` } as React.CSSProperties}><button type="button" className="efq-dog" aria-label={item.question} aria-controls={`${group}-${i}`}><span className="efq-dog-in">{item.photo ? <Photo src={item.photo} /> : <DfIcon name="chat" />}</span><span className="efq-dog-n">{i + 1}</span></button></div>)}
        </div><div className="efq-prod"><div className="efq-prod-in">{stage ? <Photo src={stage} alt={facts.productName} /> : <DfIcon name="package" />}</div></div>{content.chips?.map((chip, i) => <span className={`efq-chip efq-chip--${i + 1}`} key={i}><i aria-hidden="true" />{chip}</span>)}</div>
        <p className="efq-hint">Toca un número para abrir su pregunta</p>
      </div>
    </div>
    <div className="efq-main"><div className="efq-list">{items.map((item, i) =>
      <details className="efq-item" id={`${group}-${i}`} key={i} name={group}><summary className="efq-q"><span className="efq-av">{item.photo ? <Photo src={item.photo} /> : <DfIcon name="chat" />}</span><span className="efq-qt"><span className="efq-num">{String(i + 1).padStart(2, "0")}</span><span className="efq-qtext">{item.question}</span></span><span className="efq-ic" aria-hidden="true" /></summary><div className="efq-a"><div className="efq-a-in"><div className="efq-a-body">{item.answer}</div></div></div></details>)}</div>
      {content.cta_label ? <div className="efq-cta-wrap"><a className="efq-cta" href="#df-product-purchase">{content.cta_label}<span aria-hidden="true">→</span></a></div> : null}
    </div>
  </div></section>;
}

export function MentorVideos({ content, facts, images }: Props) {
  const videos = images.videos ?? [];
  if (!videos.length) return <PdpEmptyPreview component="ugc-slider" />;
  const heading = fill(content.heading, facts).replaceAll("**", "");
  return <section className="df df-mentor evt"><div className="evt-wrap">
    <h2 className="evt-title">{heading && !heading.includes("{") ? heading : "Mira el producto en uso"}</h2>
    <div className="evt-viewport is-static"><div className="evt-track">{videos.map((src, i) => {
      const caption = content.captions?.[i], review = facts.reviews.find(review => review.id === content.review_ids?.[i]);
      return <article key={i} className="evt-card" data-i={i}><div className="evt-media"><video src={src} poster={images.posters?.[i]} preload="none" playsInline controls aria-label={caption ?? "Video del producto"} /></div>
        {caption || review ? <div className="evt-body">{review ? <div className="evt-meta"><DfStars rating={review.rating} /><span className="evt-name">{review.author}</span></div> : null}{caption ? <p className="evt-text">{caption}</p> : null}</div> : null}
      </article>;
    })}</div></div>
    {videos.length > 1 ? <div className="evt-dots">{videos.map((_, i) => <button type="button" key={i} className={`evt-dot${i === 0 ? " is-active" : ""}`} aria-label={`Ver video ${i + 1}`} />)}</div> : null}
  </div></section>;
}

export function MentorPayments({ facts }: { facts: StoreFacts }) {
  const v = facts.inventory;
  const stock = v?.available && v.management && v.policy === "deny" && v.quantity && v.quantity <= 8 ? v.quantity : null;
  const { cod, free_shipping, threshold } = facts.policies;
  if (!stock && !cod && !free_shipping) return null;
  return <div className="df df-mentor epu is-in">
    {stock ? <div className="epu-stock epu-in"><span className="epu-dot" aria-hidden="true" /><span>Quedan <b className="epu-n">{stock}</b> {stock === 1 ? "unidad" : "unidades"} en stock</span></div> : null}
    {cod || free_shipping ? <div className="epu-alert epu-in"><span className="epu-ico"><DfIcon name="shield" /></span><p>{cod ? <strong>Pagas al recibir</strong> : null}{cod && free_shipping ? " · " : null}{free_shipping ? `Envío sin costo${threshold ? ` desde ${formatMoney(threshold, facts.currency)}` : ""}` : null}</p></div> : null}
  </div>;
}
