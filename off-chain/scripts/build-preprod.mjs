import {build} from "esbuild"
import {existsSync} from "node:fs"
import {resolve} from "node:path"

const template = resolve(".private/arclight")
const licensed = process.env.PLEDGE_LICENSED_ARCLIGHT === "1" && existsSync(resolve(template, "components/light-field.tsx"))
const imports = ['import "./web/brand-fonts.js"', 'import "./web/photos.js"', 'import "./web/preprod-app.js"']
if (licensed) imports.push('import "./web/arclight-stage.jsx"')

await build({
  stdin: {contents: imports.join("\n"), resolveDir: process.cwd()},
  alias: licensed ? {"@": template} : {},
  bundle: true,
  loader: {".webp": "binary", ".woff2": "binary"},
  format: "esm",
  jsx: "automatic",
  target: "es2022",
  minify: true,
  define: {"process.env.NODE_ENV": '"production"'},
  banner: licensed ? {js: "/*! Arclight © React Bits Pro. Used under commercial license. */"} : undefined,
  outfile: "web/preprod.js"
})
