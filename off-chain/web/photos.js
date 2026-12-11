// Bundle the six cover images with the standalone client so existing preview URLs
// can display them without fetching additional routes or contacting a photo CDN.
// Source photographs on Unsplash, in activity order:
// https://unsplash.com/photos/yOklxYFUp9I · https://unsplash.com/photos/PT4oL1bf6gg
// https://unsplash.com/photos/_fxvuMucGDs · https://unsplash.com/photos/NyETq6I5czw
// https://unsplash.com/photos/0asIIFLddOs · https://unsplash.com/photos/v-jFS1AsHXo
import pickleball from "./images/pickleball.webp"
import sailing from "./images/sunset-sailing.webp"
import pottery from "./images/pottery.webp"
import music from "./images/music.webp"
import pasta from "./images/pasta.webp"
import coding from "./images/coding.webp"
import {scene} from "./art.js"

const images = new Map(Object.entries({Sports: pickleball, Outdoors: sailing, Art: pottery, Music: music, Food: pasta, Learning: coding}))
const decoded = new Map()
let fallbackId = 0

class PledgePhoto extends HTMLElement {
  async connectedCallback() {
    const category = this.getAttribute("category")
    if (this.firstElementChild || !images.has(category)) return
    try {
      if (!decoded.has(category)) {
        decoded.set(category, createImageBitmap(new Blob([images.get(category)], {type: "image/webp"})))
      }
      const bitmap = await decoded.get(category)
      if (!this.isConnected || this.firstElementChild) return
      const canvas = document.createElement("canvas")
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      canvas.getContext("2d").drawImage(bitmap, 0, 0)
      this.append(canvas)
    } catch {
      this.innerHTML = scene(category, "photo-fallback-" + ++fallbackId)
    }
  }
}
customElements.define("pledge-photo", PledgePhoto)
