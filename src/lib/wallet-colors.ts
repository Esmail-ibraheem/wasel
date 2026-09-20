/** Each wallet gets a stable hue for chips and receipt-stub edges. */
const PALETTE: Record<string, { color: string; soft: string }> = {
  jaib: { color: "var(--color-crimson)", soft: "var(--color-crimson-soft)" },
  floosak: { color: "var(--color-emerald)", soft: "var(--color-emerald-soft)" },
  cash: { color: "var(--color-sky)", soft: "var(--color-sky-soft)" },
  onecash: { color: "var(--color-tangerine)", soft: "var(--color-tangerine-soft)" },
  jawali: { color: "var(--color-plum)", soft: "var(--color-plum-soft)" },
};

const FALLBACKS = [
  { color: "var(--color-ink-600)", soft: "var(--color-sky-soft)" },
  { color: "var(--color-saffron)", soft: "var(--color-saffron-soft)" },
];

export function walletColors(code: string): { color: string; soft: string } {
  if (PALETTE[code]) return PALETTE[code];
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return FALLBACKS[Math.abs(h) % FALLBACKS.length];
}

/** Plain hex colours for clients that cannot read CSS variables (display page, native apps). */
const HEX: Record<string, string> = {
  jaib: "#c23b3b",
  floosak: "#1f8a5b",
  cash: "#2b6cb0",
  onecash: "#d9662b",
  jawali: "#7a3e9d",
};

export function walletHex(code: string): string {
  if (HEX[code]) return HEX[code];
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const palette = ["#37587e", "#d99a1e", "#0f766e", "#9f1239"];
  return palette[Math.abs(h) % palette.length];
}
