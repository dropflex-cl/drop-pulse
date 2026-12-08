export const defaultAccent = "#355c50";

const white = "#ffffff";
const black = "#000000";

function normalizeHex(value) {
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

function darkenForContrast(color, background) {
  if (contrast(color, background) >= 4.5) return color;
  let lower = 0;
  let upper = 1;
  for (let step = 0; step < 12; step++) {
    const midpoint = (lower + upper) / 2;
    if (contrast(mix(color, black, midpoint), background) >= 4.5) upper = midpoint;
    else lower = midpoint;
  }
  return mix(color, black, upper);
}

export function landingPalette(color) {
  const brand = normalizeHex(color) ?? defaultAccent;
  // Derive surfaces from a readable shade so even a white accent gives distinct tones.
  const base = darkenForContrast(brand, white);
  const paper = mix(base, white, 0.94);
  const tint = mix(base, white, 0.84);
  const accent = darkenForContrast(brand, tint);
  const button = contrast(brand, white) >= 3 ? brand : accent;
  return {
    brand, white, paper, tint, accent, button,
    ink: mix(accent, black, 0.40),
    secondary: darkenForContrast(mix(base, black, 0.20), paper),
    border: mix(base, white, 0.75),
    onButton: contrast(button, white) >= contrast(button, black) ? white : black,
  };
}
