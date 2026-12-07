import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_FILTERS, buildFeedbackUrl, extractItemId, isAliExpressInput, isAllowedImageUrl, marketplaceUrl,
  parseEvalDate, parseFeedbackPage, parseFilterCount, parseStats, parseTotalPages, passesFilters, shortLink,
} from "./aliexpress.ts";

test("accepts AliExpress listing URLs and IDs and rejects lookalike hosts", () => {
  assert.equal(extractItemId("https://es.aliexpress.com/item/1005012046725163.html?spm=tracking"), "1005012046725163");
  assert.equal(extractItemId("https://aliexpress.us/item/1005012046725163.html"), "1005012046725163");
  assert.equal(extractItemId(" 1005012046725163 "), "1005012046725163");
  assert.equal(shortLink("http://a.aliexpress.com/_Example").href, "https://a.aliexpress.com/_Example");
  assert.equal(marketplaceUrl("https://s.click.aliexpress.com/e/example").hostname, "s.click.aliexpress.com");
  for (const url of [
    "https://example.com/aliexpress.com/item/1005012046725163.html",
    "https://a.aliexpress.com.example.com/_Example",
    "https://a.aliexpress.com:8443/_Example",
    "https://example.com@a.aliexpress.com/_Example",
  ]) {
    assert.equal(isAliExpressInput(url), false, url);
    assert.equal(marketplaceUrl(url), null, url);
  }
});

test("allows images only from the expected HTTPS CDNs", () => {
  assert.equal(isAllowedImageUrl("https://ae-pic-a1.aliexpress-media.com/kf/a.jpg"), true);
  assert.equal(isAllowedImageUrl("https://ae01.alicdn.com/kf/a.jpg"), true);
  for (const url of [
    "http://ae01.alicdn.com/kf/a.jpg", "https://ae01.alicdn.com.example.com/a.jpg",
    "https://user@ae01.alicdn.com/a.jpg", "https://ae01.alicdn.com:444/a.jpg",
  ]) assert.equal(isAllowedImageUrl(url), false, url);
});

test("keeps precise review IDs, filters photos and preserves both texts", () => {
  const photos = ["https://ae01.alicdn.com/a.jpg", "https://ae01.alicdn.com/b.jpg", "https://ae01.alicdn.com/c.jpg"];
  const payload = { data: { evaViewList: [
    {
      evaluationIdStr: "30103016223438633", buyerName: "Julia", buyerEval: 80, buyerCountry: "cl",
      buyerFeedback: "  Nice    item  ", buyerTranslationFeedback: "Buen producto", evalDate: "01 ABR 2026",
      images: [photos[0], photos[0], "https://example.com/a.jpg", ...photos.slice(1), "https://ae01.alicdn.com/d.jpg"],
    },
    { evaluationIdStr: "2", buyerName: "Anónimo", buyerEval: 20, buyerFeedback: "Regular" },
    { evaluationIdStr: "3", buyerFeedback: "Sin puntuación" },
    { evaluationId: Number("30103016223438634"), buyerEval: 100, buyerFeedback: "ID impreciso" },
  ] } };
  const reviews = parseFeedbackPage(payload);
  assert.deepEqual(reviews.map(({ externalId }) => externalId), ["30103016223438633", "2"]);
  const [first, second] = reviews;
  assert.deepEqual(first, {
    externalId: "30103016223438633", author: "J***a", country: "CL", rating: 4,
    bodyOriginal: "Nice item", bodyTranslated: "Buen producto", variant: null,
    reviewedAt: "2026-04-01", helpfulCount: 0, photoUrls: photos,
  });
  assert.equal(second.author, "Cliente");
  assert.equal(passesFilters(first, DEFAULT_FILTERS), true);
  assert.equal(passesFilters(second, DEFAULT_FILTERS), false);
  assert.equal(passesFilters(second, { ...DEFAULT_FILTERS, minRating: 1, photosOnly: true }), false);
  assert.equal(parseEvalDate("29 FEB 2026"), null);
});

test("reads listing totals and requests the upstream photo filter", () => {
  const payload = { data: {
    totalPage: 5,
    filterInfo: { filterStatistic: [{ filterCode: "image", filterCount: 7 }] },
    productEvaluationStatistic: { evarageStar: "4.6", totalNum: 93 },
  } };
  assert.deepEqual(parseStats(payload), { avgRating: 4.6, totalReviews: 93, photoReviews: 7 });
  assert.equal(parseFilterCount(payload, true), 7);
  assert.equal(parseFilterCount(payload, false), 93);
  assert.equal(parseTotalPages(payload), 5);
  const url = new URL(buildFeedbackUrl({ itemId: "1005012046725163", page: 2, photosOnly: true }));
  assert.equal(url.origin, "https://feedback.aliexpress.com");
  assert.equal(url.searchParams.get("filter"), "image");
  assert.equal(url.searchParams.get("page"), "2");
  assert.equal(url.searchParams.get("lang"), "es_ES");
});
