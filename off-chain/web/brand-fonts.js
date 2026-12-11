import sans from "./fonts/dm-sans-latin.woff2"
import serif from "./fonts/source-serif-4-latin.woff2"

for (const [family, bytes, weight] of [["DM Sans", sans, "100 1000"], ["Source Serif 4", serif, "600 700"]]) {
  const face = new FontFace(family, bytes, {weight, display:"swap"})
  face.load().then(loaded => document.fonts.add(loaded)).catch(() => {})
}
