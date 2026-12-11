import {createRoot} from "react-dom/client"
import {LightField} from "@/components/light-field"
import {ReducedMotionProvider} from "@/lib/motion"

const field = document.getElementById("arclight-field")
createRoot(field).render(
  <ReducedMotionProvider>
    <LightField className="pledge-light-field" reach={0.72} />
  </ReducedMotionProvider>
)
