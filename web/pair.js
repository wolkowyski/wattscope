"use strict";
const L = (es, en) => (navigator.language.startsWith("es") ? es : en),
  $ = (id) => document.getElementById(id);
document.documentElement.lang = L("es", "en");
$("title").textContent = L("Falta la clave", "The key is missing");
$("how").textContent = L(
  "En la PC, abrí wattscope, andá a «En tu celular» y escaneá el código. También podés escribir la clave que aparece debajo.",
  "On the PC, open wattscope, go to “On your phone” and scan the code. You can also type the key shown under it.",
);
$("label").textContent = L("Clave", "Key");
$("enter").textContent = L("Entrar", "Come in");
async function pair(key) {
  $("enter").disabled = true;
  $("say").textContent = "";
  try {
    // Neither the key of the code nor the one that this phone gets for it travel in the open: see shared/sealed.js.
    const epoch = await (await fetch("/hello")).text(),
      secret = (use) => Sealed.keyFor(key, use, epoch),
      text = Sealed.toText(Sealed.close(secret("pair"), new Uint8Array(), Sealed.utf8("new.")));
    const res = await fetch("/pair", { method: "POST", body: `new.${text}` }),
      own = res.ok && Sealed.open(secret("welcome"), Sealed.toBytes(await res.text()), Sealed.utf8(text));
    if (own) {
      localStorage.setItem("wattscope.key", new TextDecoder().decode(own));
      return location.replace("/");
    }
    $("say").textContent = L(
      "Esa clave ya se usó o cambió. Cada una deja entrar a un solo equipo: fijate en la PC cuál es la de ahora.",
      "That key was already used or it changed. Each one lets a single device in: check on the PC which one it is now.",
    );
  } catch {
    $("say").textContent = L(
      "La PC no responde. Fijate si wattscope sigue abierto.",
      "The PC does not answer. Check that wattscope is still open.",
    );
  }
  $("enter").disabled = false;
}
// The code carries the key after the #, a part of the address that browsers never send.
function readCode() {
  const scanned = location.hash.slice(1);
  history.replaceState(null, "", "/pair");
  if (scanned) pair(scanned);
}
readCode();
addEventListener("hashchange", readCode); // scanned again with this page open
$("form").addEventListener("submit", (e) => {
  e.preventDefault();
  pair(
    $("key")
      .value.toLowerCase()
      .replace(/[^a-z0-9]/g, ""),
  );
});
