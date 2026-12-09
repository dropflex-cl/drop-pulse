import { defaultAccent, productAccentOptions } from "../../products/accent.mjs";

export { defaultAccent };

const white = "#ffffff";
const black = "#000000";

export function normalizeHex(value) {
  if (typeof value !== "string") return null;
  const hex = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim())?.[1].toLowerCase();
  if (!hex) return null;
  return "#" + (hex.length === 3 ? [...hex].map((digit) => digit.repeat(2)).join("") : hex);
}

function channels(hex) {
  return hex.slice(1).match(/../g).map((channel) => parseInt(channel, 16));
}

function mix(color, target, weight) {
  const destination = channels(target);
  return "#" + channels(color).map((channel, index) =>
    Math.round(channel + (destination[index] - channel) * weight).toString(16).padStart(2, "0")).join("");
}

function luminance(hex) {
  const [red, green, blue] = channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrast(first, second) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function mixForContrast(color, target, background, ratio) {
  if (contrast(color, background) >= ratio) return color;
  let lower = 0;
  let upper = 1;
  for (let step = 0; step < 12; step++) {
    const midpoint = (lower + upper) / 2;
    if (contrast(mix(color, target, midpoint), background) >= ratio) upper = midpoint;
    else lower = midpoint;
  }
  return mix(color, target, upper);
}

function darkenForContrast(color, background) {
  return mixForContrast(color, black, background, 4.5);
}

export function readableText(background) {
  return contrast(background, white) >= contrast(background, black) ? white : black;
}

/** @param {unknown} [secondaryColor] */
export function layeredAccent(brand, frontColor, backColor, secondaryColor) {
  const front = normalizeHex(frontColor) ?? brand;
  const back = normalizeHex(backColor) ?? mixForContrast(normalizeHex(secondaryColor) ?? front, readableText(front), front, 3);
  return { front, back, frontText: readableText(front), backText: readableText(back) };
}

/** @param {unknown} [secondaryColor] */
export function landingPalette(color, secondaryColor) {
  const brand = normalizeHex(color) ?? defaultAccent;
  const pairedColor = normalizeHex(secondaryColor) ?? productAccentOptions.find(({ hex }) => hex === brand)?.secondary;
  const layers = layeredAccent(brand, null, null, pairedColor);
  const secondary = pairedColor ?? layers.back;
  // Derive surfaces from a readable shade so even a white accent gives distinct tones.
  const base = darkenForContrast(brand, white);
  const paper = mix(base, white, 0.94);
  const tint = mix(base, white, 0.84);
  const accent = darkenForContrast(brand, tint);
  const button = contrast(brand, white) >= 3 ? brand : accent;
  const ink = mix(accent, black, 0.40);
  // Large sections stay in the accent's color family. The secondary is strongest in the ribbons.
  const gradientShade = contrast(accent, black) >= 1.5
    ? mixForContrast(ink, black, accent, 1.5)
    : mixForContrast(accent, darkenForContrast(white, tint), accent, 1.5);
  const separator = { top: mix(brand, white, 0.86), bottom: mix(secondary, white, 0.82) };
  return {
    brand, secondary, layers, separator, white, paper, tint, accent, button,
    ink, gradientShade,
    ribbonMark: mixForContrast(secondary, white, ink, 4.5),
    mutedInk: darkenForContrast(mix(base, black, 0.20), paper),
    border: mix(base, white, 0.75),
    onButton: readableText(button),
  };
}
