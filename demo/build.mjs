// Puts the demo together in a folder: the same page of the program, with demo.js in the place of
// the collector. `node demo/build.mjs target/demo`, and any static server shows it.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, ".."),
  out = process.argv[2] ?? join(root, "target", "demo"),
  read = (...path) => readFileSync(join(root, ...path), "utf8");
mkdirSync(out, { recursive: true });
/** Exactly one time: otherwise the page changed and this has to follow it. */
function change(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`Expected once: ${from}`);
  return text.replace(from, () => to);
}
let html = read("web", "index.html");
for (const name of ["icon.png", "style.css", "app.js"]) html = change(html, `"/${name}"`, `"${name}"`);
html = change(html, 'id="backup" href="/backup"', 'id="backup" href="#data"');
html = change(
  html,
  "<title>wattscope</title>",
  '<title>wattscope</title>\n<meta name="description" content="Cuánta electricidad usa una PC en tiempo real, parte por parte, con lecturas grabadas. What a PC uses, part by part, with recorded readings.">',
);
html = change(
  html,
  '<script src="/boot.js"></script>',
  '<script src="demo.js"></script>\n<script src="boot.js"></script>',
);
writeFileSync(join(out, "index.html"), html);
// In the order of the program, which joins them in src/page/http.rs.
const program = read("src", "page", "http.rs"),
  listed = program.slice(program.indexOf("const APP_JS"), program.indexOf("const PAIR_HTML")),
  parts = [...listed.matchAll(/^ {4}include_str!\("..\/..\/(web\/\w+\/\w+\.(?:js|css))"\)/gm)].map(([, name]) => name);
const all = (end) =>
  parts
    .filter((name) => name.endsWith(end))
    .map((name) => read(name))
    .join("");
if (parts.length < 40) throw new Error("The parts of the page were not found in src/page/http.rs");
writeFileSync(join(out, "app.js"), all(".js"));
writeFileSync(
  join(out, "style.css"),
  `${all(".css")}\n.demo-say { margin: 0; padding: .375rem 1rem; background: var(--ink); color: var(--paper); font-size: var(--t-sm); text-align: center; }\n.demo-say a { text-decoration-color: currentColor; }\n`,
);
for (const [from, to] of [
  ["web/boot.js", "boot.js"],
  ["demo/demo.js", "demo.js"],
  ["demo/readings.json", "readings.json"],
  ["assets/icon.png", "icon.png"],
  ["assets/psus.txt", "psus.txt"],
])
  cpSync(join(root, from), join(out, to));
