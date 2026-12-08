import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluatePricing, pricingDefaults, pricingPackCosts, readPricingFields } from "./pricing.ts";

const settings = {
  unit_cost: 3900, avg_shipping_cost: 8000, purchase_cost_limit: 4500,
  confirmation_rate: 70, delivery_rate: 70, sale_price: 24990, extra_unit_discount: 35,
};

test("keeps the Drop Pulse reference for the single and all packs", () => {
  const { plan } = evaluatePricing(settings, "CLP");
  assert.equal(plan.minimum_price, 24600);
  assert.equal(plan.suggested_price, 24990);
  assert.equal(plan.suggested_compare_at_price, 32990);
  assert.equal(Math.round(plan.max_cpa * 100) / 100, 4734.10);
  assert.equal(Math.round(plan.beroas * 100) / 100, 5.28);
  assert.deepEqual(plan.packs.map(({ price, minimum_price, profit, savings, recommended }) =>
    [price, minimum_price, profit, savings, recommended]), [
    [24990, 24600, 390, 0, false],
    [41990, 28500, 13490, 7990, false],
    [57990, 32400, 25590, 16980, true],
  ]);

  for (const pack of plan.packs) {
    const { product, shipping, acquisition } = pricingPackCosts(plan, pack);
    assert.equal(product, 3900 * pack.units);
    assert.equal(shipping, 11429);
    assert.equal(product + shipping + acquisition + pack.profit, pack.price);
  }
});

test("keeps negative margins and chooses the more profitable pack as discount increases", () => {
  const { plan } = evaluatePricing({ ...settings, extra_unit_discount: 95 }, "CLP");
  assert.deepEqual(plan.packs.map(({ profit, recommended }) => [profit, recommended]), [
    [390, true], [-1510, false], [-4410, false],
  ]);
  const loss = evaluatePricing({ ...settings, sale_price: 5000 }, "CLP").plan;
  assert.equal(loss.beroas, null);
  assert.equal(loss.profit, -19600);
});

test("accepts Chilean amounts and decimals in the form without changing the numbers saved", () => {
  const clpInputs = {
    unit_cost: "3.900", avg_shipping_cost: "8.000", purchase_cost_limit: "4.500",
    confirmation_rate: "70", delivery_rate: "70", sale_price: "24.990", extra_unit_discount: "35",
  };
  const form = readPricingFields((field) => clpInputs[field]);
  assert.deepEqual(evaluatePricing(form, "CLP").plan, evaluatePricing(settings, "CLP").plan);

  const usdInputs = { unit_cost: "2,25", avg_shipping_cost: "4,75", purchase_cost_limit: "1,50", sale_price: "12,50", extra_unit_discount: "0" };
  const usd = readPricingFields((field) => usdInputs[field] ?? String(pricingDefaults("USD")[field] ?? ""));
  assert.deepEqual(evaluatePricing(usd, "USD").plan.packs.map(({ price, savings }) => [price, savings]), [
    [12.5, 0], [25, 0], [37.5, 0],
  ]);
  assert.ok(evaluatePricing({ ...form, unit_cost: undefined }, "CLP").errors.unit_cost);
  assert.ok(evaluatePricing({ ...form, unit_cost: 39.9 }, "CLP").errors.unit_cost);
});
