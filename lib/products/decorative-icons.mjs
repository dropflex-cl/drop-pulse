export const decorativeIcons = {
  paw: { label: "Huella", path: "M12 11c-2.7 0-3.2 3-5.1 4.3-3.1 2.3-.8 6 2 5 1.3-.4 1.8-1.3 3.1-1.3s1.8.9 3.1 1.3c2.8 1 5.1-2.7 2-5C15.2 14 14.7 11 12 11ZM3.3 9.4a1.6 2.3 0 1 0 3.2 0 1.6 2.3 0 1 0-3.2 0ZM7.5 5.7a1.6 2.4 0 1 0 3.2 0 1.6 2.4 0 1 0-3.2 0ZM13.3 5.7a1.6 2.4 0 1 0 3.2 0 1.6 2.4 0 1 0-3.2 0ZM17.5 9.4a1.6 2.3 0 1 0 3.2 0 1.6 2.3 0 1 0-3.2 0Z" },
  droplet: { label: "Gota", path: "M12 3.5s6 6.4 6 10.5a6 6 0 01-12 0c0-4.1 6-10.5 6-10.5Z" },
  home: { label: "Casa", path: "M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5M10 20v-5h4v5" },
  leaf: { label: "Hoja", path: "M5 19c0-8.5 5.5-14 15-14 0 9.5-5.5 15-14 15M5 19l7-7" },
  sparkles: { label: "Destellos", path: "M11 4l1.6 4.4L17 10l-4.4 1.6L11 16l-1.6-4.4L5 10l4.4-1.6ZM18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8Z" },
  star: { label: "Estrella", path: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z" },
  heart: { label: "Corazón", path: "M12 19.5s-7.5-4.4-7.5-10A4.2 4.2 0 0112 7a4.2 4.2 0 017.5 2.5c0 5.6-7.5 10-7.5 10Z" },
  bolt: { label: "Rayo", path: "M13 3 5 13.5h6L10.5 21 19 10h-6Z" },
  gift: { label: "Regalo", path: "M4 9h16v9.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5ZM3 9h18M12 9v11M12 9S10.5 4 8 4.8C6 5.5 7.5 9 12 9ZM12 9s1.5-5 4-4.2C18 5.5 16.5 9 12 9Z" },
};

/** @param {unknown} name @returns {keyof typeof decorativeIcons | null} */
export function normalizeDecorativeIcon(name) {
  return typeof name === "string" && Object.hasOwn(decorativeIcons, name)
    ? /** @type {keyof typeof decorativeIcons} */ (name)
    : null;
}
