/* ---------- HWiNFO notice ---------- */
let sharing = false,
  hwinfoTimer = 0,
  silentSince = 0;
function watchHwinfo(s) {
  const alert = $("hwinfo-alert");
  if (s.hwinfo === "on") {
    if (!sharing && !alert.hidden) {
      alert.dataset.state = "ok";
      setText($("hwinfo-text"), L("HWiNFO volvió a mandar datos.", "HWiNFO is sending data again."));
      hwinfoTimer = setTimeout(() => {
        alert.hidden = true;
      }, 6000);
    }
    sharing = true;
    silentSince = 0;
  } else if (s.hwinfo === "silent" && !sharing && alert.hidden && !sessionStorage.getItem("wattscope.silent")) {
    // Open and quiet for a while: whoever opened it for this has to know what is missing.
    silentSince ||= s.t;
    if (s.t - silentSince < 20_000) return;
    alert.dataset.state = "lost";
    alert.hidden = false;
    sessionStorage.setItem("wattscope.silent", "told");
    setLinked($("hwinfo-text"), `${HWINFO_SILENT} `, remote ? null : [L("Ver los pasos", "See the steps"), "#hwinfo"]);
  } else if (sharing) {
    sharing = false;
    clearTimeout(hwinfoTimer);
    const at = clock(s.t);
    alert.dataset.state = "lost";
    alert.hidden = false;
    setText(
      $("hwinfo-text"),
      s.hwinfo === "silent"
        ? L(
            `HWiNFO dejó de compartir sus datos a las ${at}. La versión gratuita lo hace cada 12 horas: volvé a activar «Shared Memory Support» en su configuración.`,
            `HWiNFO stopped sharing its data at ${at}. The free version does it every 12 hours: turn “Shared Memory Support” on again in its settings.`,
          )
        : L(
            `HWiNFO se cerró a las ${at}. Hasta que lo abras, la RAM se estima y no se ven las temperaturas ni los ventiladores.`,
            `HWiNFO was closed at ${at}. Until you open it, the RAM is estimated and the temperatures and fans do not show.`,
          ),
    );
  }
}
$("hwinfo-close").addEventListener("click", () => {
  $("hwinfo-alert").hidden = true;
});

/* ---------- power supply picker ---------- */
const RATINGS = { W: "80 Plus", B: "Bronze", S: "Silver", G: "Gold", P: "Platinum", T: "Titanium", R: "Ruby" };
const PSU_LIMIT = 40,
  ONLY_TIER = L("Solo sé que es ", "I only know it is ");
let psuItems = null;
async function loadPsus() {
  if (psuItems) return;
  const res = await fetch("/psus");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let brand = "";
  psuItems = [];
  for (const line of (await res.text()).split("\n")) {
    if (line[0] === "#") {
      brand = line.slice(1);
      continue;
    }
    const [model, watts, kind] = line.split("|");
    if (!kind) continue;
    const name = `${brand} ${model}`;
    const extra = { e: L("a 230 V", "at 230 V"), m: L("ficha del fabricante", "maker's datasheet") }[kind[1]];
    psuItems.push({
      id: `${brand}|${model}|${watts}|${kind}`,
      name,
      about: [`${watts} W`, RATINGS[kind[0]], extra].filter(Boolean).join(", "),
      search: `${name} ${watts}w ${RATINGS[kind[0]]}`.toLowerCase(),
    });
  }
}
/** A field where a supply is looked for by its name, in `set`: it is on two pages. What was chosen is saved right there. */
function psuPicker(set) {
  const input = set.querySelector("[role=combobox]"),
    list = set.querySelector("[role=listbox]"),
    count = set.querySelector(".psu-count"),
    power = set.querySelector(".psu-power"),
    powerField = power.closest(".field");
  let shown = [],
    active = -1,
    chosen = "",
    tier = ""; // `chosen`: the name of the one that is used now; `tier`: its certification, if that is all that is known
  const open = (yes) => {
    list.hidden = !yes;
    input.setAttribute("aria-expanded", yes);
    if (!yes) {
      input.removeAttribute("aria-activedescendant");
      setText(count, "");
    }
  };
  function search() {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const tiers = [
      { id: "", name: L("No sé cuál es", "I do not know"), about: "" },
      ...meta.tiers.map(([id, name]) => ({ id, name: `${ONLY_TIER}${name}`, about: "" })),
    ];
    const found = words.length && psuItems ? psuItems.filter((p) => words.every((w) => p.search.includes(w))) : [];
    shown = words.length ? [...found.slice(0, PSU_LIMIT), ...(found.length ? [] : tiers)] : tiers;
    active = -1;
    list.replaceChildren(
      ...shown.map((p, i) => {
        const li = el(
          "li",
          { id: `${list.id}-${i}` },
          el("span", {}, p.name),
          el("span", { className: "dim" }, p.about),
        );
        li.setAttribute("role", "option");
        // mousedown comes before the input loses the focus and closes the list
        li.addEventListener("mousedown", (e) => {
          e.preventDefault();
          choose(p);
        });
        return li;
      }),
    );
    const more = found.length - PSU_LIMIT;
    const say = !words.length
      ? ""
      : !psuItems
        ? L("Cargando la lista", "Loading the list")
        : more > 0
          ? L(
              `Hay ${nf0.format(more)} más: agregá palabras para achicar la lista.`,
              `There are ${nf0.format(more)} more: add words to narrow the list.`,
            )
          : found.length
            ? ""
            : L(
                "No está en la lista. Probá con otra parte del nombre o elegí solo la certificación.",
                "It is not on the list. Try another part of the name, or choose only the certification.",
              );
    setText(count, say);
    if (say) {
      const li = el("li", { className: "say" }, say);
      li.setAttribute("role", "presentation");
      if (found.length) list.append(li);
      else list.prepend(li);
    }
    open(true);
  }
  function choose(p) {
    chosen = input.value = p.id ? p.name.replace(ONLY_TIER, "") : "";
    open(false);
    if (p.id !== meta.config.psu) save(p.id);
  }
  /** A model brings its power; a certification alone needs to be told. */
  function save(id) {
    tier = meta.tiers.some(([one]) => one === id) ? id : "";
    powerField.hidden = !tier;
    if (tier && !power.value) {
      sayOption(set, "wait", L("Escribí su potencia y se guarda.", "Type its power and it is saved."));
      power.focus();
    } else saveSet(set, { psu: id, psu_w: tier ? power.value : "" });
  }
  power.addEventListener("change", () => {
    if (power.value && tier) save(tier);
  });
  input.addEventListener("focus", () => {
    input.select();
    loadPsus()
      .then(() => {
        if (document.activeElement === input && input.value !== chosen) search();
      })
      .catch(() =>
        setText(
          count,
          L(
            "No se pudo cargar la lista. Fijate si wattscope sigue abierto.",
            "The list could not be loaded. Check that wattscope is still open.",
          ),
        ),
      );
    if (!input.value && meta) search();
  });
  input.addEventListener("input", (e) => {
    e.stopPropagation();
    search();
  });
  input.addEventListener("blur", () => {
    open(false);
    if (!input.value && meta?.config.psu) choose({ id: "", name: "" });
    else input.value = chosen; // what was typed but not chosen does not count
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return open(false);
    if (e.key === "Enter") {
      e.preventDefault(); // choosing must not send the form
      if (!list.hidden && shown[active]) choose(shown[active]);
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    if (list.hidden) search();
    const option = () => $(`${list.id}-${active}`);
    option()?.removeAttribute("aria-selected");
    active = (active + step + shown.length) % shown.length;
    const li = option();
    li.setAttribute("aria-selected", "true");
    li.scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", li.id);
  });
  /** What the settings say, unless somebody is writing there. */
  return () => {
    if (set.contains(document.activeElement)) return;
    chosen = input.value = meta.psu?.name ?? "";
    power.value = meta.config.psu_w;
    tier = meta.tiers.some(([id]) => id === meta.config.psu) ? meta.config.psu : "";
    powerField.hidden = !tier; // a listed model has its own power
  };
}
const psuPickers = [$("setup"), $("yours-setup")].map(psuPicker);

/* ---------- on your phone ---------- */
/** The QR code of a short text, as rows of dark and light squares: versions 1 to 5, which are a single block, at the lowest correction level. */
function qrCode(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const [version, room, spare] = [
    [1, 19, 7],
    [2, 34, 10],
    [3, 55, 15],
    [4, 80, 20],
    [5, 108, 26],
  ].find(([, n]) => bytes.length + 2 <= n);
  // Mode 0100, the length and the bytes, all of it half a byte out of step.
  const nibbles = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap((b) => [b >> 4, b & 15]), 0];
  const data = Array.from({ length: nibbles.length / 2 }, (_, i) => (nibbles[2 * i] << 4) | nibbles[2 * i + 1]);
  for (let i = 0; data.length < room; i++) data.push(i % 2 ? 0x11 : 0xec);
  // Reed-Solomon: the remainder of dividing the data by the generator, in GF(256).
  const times = (a, b) => {
    let r = 0;
    for (let i = 7; i >= 0; i--) r = (r << 1) ^ ((r >> 7) * 0x11d) ^ (((b >> i) & 1) * a);
    return r;
  };
  let generator = [1];
  for (let i = 0, root = 1; i < spare; i++, root = times(root, 2))
    generator = [...generator, 0].map((c, k) => c ^ (k ? times(generator[k - 1], root) : 0));
  const rest = [...data, ...Array(spare).fill(0)];
  for (let i = 0; i < room; i++) {
    const lead = rest[i];
    generator.forEach((c, k) => {
      rest[i + k] ^= times(c, lead);
    });
  }
  const bits = [...data, ...rest.slice(room)].flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >> (7 - i)) & 1));

  const size = 17 + 4 * version,
    rows = Array.from({ length: size }, () => Array(size).fill(null));
  const set = (x, y, dark) => {
    if (rows[y]?.[x] !== undefined) rows[y][x] = !!dark;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const square = (cx, cy, reach, light) => {
    for (let dy = -reach; dy <= reach; dy++)
      for (let dx = -reach; dx <= reach; dx++)
        set(cx + dx, cy + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));
  };
  for (const [x, y] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ])
    square(x, y, 4, [2, 4]);
  if (version > 1) square(size - 7, size - 7, 2, [1]);
  const format = 0b111011111000100,
    bit = (i) => (format >> i) & 1; // level L with mask 0
  for (let i = 0; i < 15; i++) {
    set(...(i < 6 ? [8, i] : i < 8 ? [8, i + 1] : i < 9 ? [7, 8] : [14 - i, 8]), bit(i));
    set(...(i < 8 ? [size - 1 - i, 8] : [8, size - 15 + i]), bit(i));
  }
  set(8, size - 8, true);
  let next = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5; // the timing column
    for (let step = 0; step < size; step++)
      for (const x of [right, right - 1]) {
        const y = (right + 1) & 2 ? step : size - 1 - step;
        if (rows[y][x] === null) rows[y][x] = !!bits[next++] !== ((x + y) % 2 === 0);
      }
  }
  return rows;
}

let door = null,
  away = false,
  phoneDrawn = "",
  phoneError = "",
  phoneAsked = 0,
  asking = false,
  copied = false;
async function askDoor() {
  try {
    const res = await fetch("/phone");
    if (res.ok) door = await res.json();
  } catch {
    /* the status at the top already says that wattscope is closed */
  }
  renderPhone();
}
if (!remote)
  setInterval(() => {
    if (!document.hidden && (onScreen.has("phone") || onScreen.has("hello-phone"))) askDoor();
  }, 3000);
async function setPhone(value) {
  phoneError = await saveConfig({ phone: value }).then(() => "", reasonOf);
  phoneAsked = Date.now();
  await askDoor();
}
/** Asks for a change in the devices that may look: `drop` and which one, or `name`, which one and its name. */
async function changePhone(...lines) {
  const res = await fetch("/phone/change", { method: "POST", body: lines.join("\n") }).catch(() => null);
  phoneError = res?.ok ? "" : NO_ANSWER;
  await askDoor();
}
const DEVICES = {
  Mac: L("Mac o iPad", "Mac or iPad"),
  wattscope: L("Otra PC con wattscope", "Another PC with wattscope"),
  "": L("Otro equipo", "Another device"),
};
/** One that may look, and whether it is doing it. The one without a date is all the ones that came in with the key that they shared, up to version 0.13. */
function deviceRow({ id, name, kind, seen, ip, encrypted }) {
  const shared = !id,
    usual = shared ? L("Entraron con la clave anterior", "Came in with the former key") : (DEVICES[kind] ?? kind);
  const title = el("input", {
      type: "text",
      value: name,
      maxLength: 40,
      placeholder: usual,
      readOnly: shared,
      title: shared ? "" : L("Ponele un nombre", "Give it a name"),
      ariaLabel: L(`Nombre del equipo: ${usual}`, `Name of the device: ${usual}`),
    }),
    drop = el("button", { type: "button" }, L("Sacar", "Remove"));
  title.dataset.act = `name-${id}`;
  title.addEventListener("change", () => changePhone("name", id, title.value));
  title.addEventListener("keydown", (e) => {
    if (e.key === "Enter") title.blur();
  });
  drop.dataset.act = `drop-${id}`;
  sureOf(drop, () => changePhone("drop", id));
  const about = ip
    ? `${L("Mirando ahora", "Looking now")}, ${ip}, ${encrypted ? L("cifrado", "encrypted") : L("sin cifrar", "not encrypted")}`
    : shared
      ? L(
          "Cada uno pasa a tener la suya cuando vuelve a abrir la página.",
          "Each one gets its own when it opens the page again.",
        )
      : `${name ? `${usual}. ` : ""}${L("La última vez,", "Last time,")} ${isToday(seen * 1000) ? L("hoy", "today") : dateText(seen, { day: "numeric", month: "long", ...otherYear(seen) })}`;
  const row = el(
    "li",
    {},
    icon(ip && !encrypted ? "open" : "lock"),
    el("div", { className: "log-name" }, title, el("span", {}, about)),
    drop,
  );
  row.dataset.here = String(!!ip);
  return row;
}
/** Windows shows its own window to confirm it: wattscope never has more permission than that. */
async function askWindows() {
  asking = true;
  phoneError = "";
  renderPhone();
  const res = await fetch("/phone/allow", { method: "POST" }).catch(() => null);
  asking = false;
  phoneError = res?.ok ? "" : res ? await res.text() : NO_ANSWER;
  await askDoor();
}
/** What the drawing of the phone shows, the address that it opens and what stands in the way: Windows (`shut`) or another program (`stuck`). */
function phoneScreen() {
  const key = meta.config.phone,
    link = away ? door?.away : door?.home,
    screen = [];
  const stuck = !!key && door?.open === false && Date.now() - phoneAsked > 5000;
  const shut =
    !!key && !away && door?.open && (door.firewall === "closed" || door.firewall === "public") && door.firewall;
  if (!key) screen.push(L("Apagado", "Off"));
  else if (stuck)
    screen.push(
      L(
        "No se pudo abrir: otro programa usa ese puerto. Se vuelve a intentar solo.",
        "It could not be opened: another program uses that port. It tries again by itself.",
      ),
    );
  else if (shut)
    screen.push(
      shut === "public"
        ? L("La red figura como pública", "The network is set as public")
        : L("Falta el permiso de Windows", "The permission of Windows is missing"),
    );
  else if (!door?.open) screen.push(L("Abriendo la conexión", "Opening the connection"));
  else if (!link)
    screen.push(
      away
        ? L("Falta conectar Tailscale", "Tailscale is not connected")
        : L("La PC no está en ninguna red", "The PC is not on any network"),
    );
  else {
    const rows = qrCode(`${link}#${key}`),
      edge = rows.length + 8; // with the blank border that readers need
    screen.push(
      svg(
        "svg",
        {
          class: "qr",
          viewBox: `-4 -4 ${edge} ${edge}`,
          role: "img",
          "aria-label": L("Código para entrar desde el teléfono", "Code to come in from the phone"),
          "shape-rendering": "crispEdges",
        },
        svg("path", { d: rows.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("") }),
      ),
      el("span", {}, link.replace(/^http:\/\/|\/$/g, "")),
      el("b", {}, key.match(/.{4}/g).join("-")),
    );
  }
  if (!screen.some((node) => node instanceof SVGElement))
    screen.unshift(
      svg("svg", { class: "icon sign", "aria-hidden": "true" }, svg("use", { href: key ? "#i-lock" : "#i-outlet" })),
    );
  return { nodes: screen, link, shut, stuck };
}
function renderPhone() {
  if (remote || !meta) return;
  const key = meta.config.phone,
    control = meta.config.phone_control === "on",
    { nodes, link, shut, stuck } = phoneScreen();
  const now = JSON.stringify([key, door, away, control, meta.config.phone_sleep, copied, stuck, phoneError, asking]);
  if (now === phoneDrawn || document.activeElement?.dataset.act?.startsWith("name-")) return; // not while somebody types a name
  phoneDrawn = now;
  const focused = document.activeElement?.dataset?.act;
  const act = (name, text, run, className = "") => {
    const b = el("button", { type: "button", className }, text);
    b.dataset.act = name;
    b.addEventListener("click", run);
    return b;
  };
  const steps = (...lines) => el("ol", {}, ...lines.map((line) => el("li", {}, ...[line].flat())));
  const note = (text) => el("p", { className: "note" }, text);
  const tailscale = el(
    "a",
    { href: "https://tailscale.com/download", target: "_blank", rel: "noopener noreferrer" },
    "Tailscale",
  );
  const scan = L("Abrí la cámara y apuntá al código.", "Open the camera and point it at the code.");
  const keep = L(
    "Si querés, elegí «Agregar a la pantalla de inicio» en el navegador: queda como una app.",
    "If you like, choose “Add to home screen” in the browser: it stays like an app.",
  );
  /** How what the phone sees travels: with a lock, or without it. */
  const travels = (safe, text) => {
    const p = el("p", { className: "travels" }, icon(safe ? "lock" : "open"), el("span", {}, text));
    p.dataset.safe = safe;
    return p;
  };
  const text = [];
  if (!key) {
    text.push(
      el(
        "p",
        {},
        L(
          "Mirá desde el teléfono cuánto gasta la PC, sus temperaturas y cómo va la sesión. Sirve para dejarla trabajando y saber qué pasa. Desde ahí se mira, y nada más, salvo que vos lo dejes manejar las sesiones o suspender la PC.",
          "See on your phone how much the PC uses, its temperatures and how the session goes. It is for leaving it at work and knowing what happens. From there you can look, and nothing else, unless you let it control the sessions or put the PC to sleep.",
        ),
      ),
      travels(
        false,
        L(
          "En tu casa los datos van por el wifi sin cifrar: quien ya esté dentro de tu red podría verlos, y también la clave. Son los consumos, las temperaturas y los nombres de tus partes y sesiones; nunca archivos ni contraseñas.",
          "At home the data goes over the wifi without encryption: somebody who is already in your network could see it, and the key too. It is the consumption, the temperatures and the names of your parts and sessions; never files or passwords.",
        ),
      ),
      travels(
        true,
        L(
          "Fuera de casa va por Tailscale, que lo cifra de punta a punta. En tu casa también lo podés usar así.",
          "Away from home it goes through Tailscale, which encrypts it from end to end. You can use it like that at home too.",
        ),
      ),
      act("on", L("Activar", "Turn on"), () => setPhone("new"), "primary"),
      note(
        L(
          "Está apagado: nadie puede entrar. Si al activarlo Windows pregunta por la red, aceptá para las redes privadas.",
          "It is off: nobody can come in. If Windows asks about the network when you turn it on, accept for private networks.",
        ),
      ),
    );
  } else {
    const choice = el(
      "fieldset",
      { className: "choice" },
      el("legend", { className: "sr" }, L("Desde dónde", "Where from")),
      ...[
        [false, L("En casa", "At home")],
        [true, L("Fuera de casa", "Away from home")],
      ].map(([value, name]) => {
        const input = el("input", { type: "radio", name: "away", checked: value === away });
        input.dataset.act = `away-${value}`;
        input.addEventListener("change", () => {
          away = value;
          renderPhone();
        });
        return el("label", {}, input, el("span", {}, name));
      }),
    );
    text.push(choice);
    if (shut === "public") {
      const settings = el("a", { href: "ms-settings:network" }, L("configuración de red", "network settings"));
      text.push(
        el(
          "p",
          {},
          el("b", {}, L("Windows tiene esta red como pública", "Windows has this network as public")),
          L(
            " y en las públicas no deja entrar a nadie. Si es la de tu casa, abrí la ",
            " and lets nobody in on those. If it is the one of your home, open the ",
          ),
          settings,
          L(
            ", entrá a las propiedades de tu conexión y elegí «Red privada».",
            ", go to the properties of your connection and choose “Private network”.",
          ),
        ),
      );
    } else if (shut) {
      const button = act(
        "allow",
        asking ? L("Esperando a Windows", "Waiting for Windows") : L("Dar permiso", "Give permission"),
        askWindows,
        "primary",
      );
      button.disabled = asking;
      text.push(
        el(
          "p",
          {},
          el(
            "b",
            {},
            L(
              "El firewall de Windows no deja entrar al teléfono.",
              "The firewall of Windows does not let the phone in.",
            ),
          ),
          L(
            " Por eso la página queda cargando y no aparece nunca. Hace falta darle permiso una sola vez.",
            " That is why the page keeps loading and never shows. It needs permission, only once.",
          ),
        ),
        button,
        note(
          L(
            "Windows te va a pedir que lo confirmes. Si no ves su ventana, está titilando en la barra de tareas. El permiso es solo para wattscope, solo para tu red, y sin el código no entra nadie.",
            "Windows will ask you to confirm. If you do not see its window, it is blinking in the taskbar. The permission is only for wattscope and for your network, and nobody comes in without the code.",
          ),
        ),
      );
    } else if (!away)
      text.push(
        steps(
          L("Conectá el teléfono al mismo wifi que la PC.", "Connect the phone to the same wifi as the PC."),
          scan,
          keep,
        ),
      );
    else if (link)
      text.push(
        steps(
          L("Dejá Tailscale prendido en la PC y en el teléfono.", "Leave Tailscale on in the PC and the phone."),
          scan,
          keep,
        ),
      );
    else
      text.push(
        steps(
          [L("Instalá ", "Install "), tailscale, L(" en la PC y en el teléfono.", " on the PC and the phone.")],
          L("Entrá en los dos con la misma cuenta.", "Sign in to both with the same account."),
          L(
            "Cuando esté conectado, el código aparece acá solo.",
            "Once it is connected, the code shows up here by itself.",
          ),
        ),
      );
    const allow = el("input", { type: "checkbox", checked: control });
    allow.dataset.act = "control";
    allow.addEventListener("change", async () => {
      phoneError = await saveConfig({ phone_control: allow.checked ? "on" : "" }).then(() => "", reasonOf);
      renderPhone();
    });
    const sleeps = el("input", { type: "checkbox", checked: meta.config.phone_sleep === "on" });
    sleeps.dataset.act = "sleep";
    sleeps.addEventListener("change", async () => {
      phoneError = await saveConfig({ phone_sleep: sleeps.checked ? "on" : "" }).then(() => "", reasonOf);
      renderPhone();
    });
    /** For the browser of another device, or for the wattscope of another PC. It has the invitation: the first one that uses it comes in. */
    const copyLink = async () => {
      copied = await navigator.clipboard.writeText(`${link}#${key}`).then(
        () => true,
        () => false,
      );
      if (!copied) phoneError = L("Este navegador no dejó copiarlo.", "This browser did not let it be copied.");
      renderPhone();
      setTimeout(() => {
        copied = false;
        renderPhone();
      }, 2500);
    };
    const devices = (door?.devices ?? []).toSorted((a, b) => !!b.ip - !!a.ip || b.seen - a.seen);
    text.push(
      ...(shut
        ? []
        : [
            travels(
              away,
              away
                ? L("Cifrado de punta a punta por Tailscale.", "Encrypted from end to end by Tailscale.")
                : L(
                    "Sin cifrar, dentro de tu wifi. Para que vaya cifrado también en tu casa, usá el código de «Fuera de casa».",
                    "Not encrypted, inside your wifi. To have it encrypted at home too, use the code of “Away from home”.",
                  ),
            ),
          ]),
      el(
        "div",
        { className: "devices" },
        el(
          "h3",
          {},
          devices.length
            ? L("Los que pueden entrar", "The ones that may come in")
            : L("Todavía no entró nadie", "Nobody has come in yet"),
        ),
        ...(devices.length ? [el("ul", {}, ...devices.map(deviceRow))] : []),
      ),
      el(
        "label",
        { className: "check" },
        allow,
        L(
          "Dejar que los celulares manejen las sesiones y pidan el aviso de que terminó",
          "Let phones control the sessions and ask to be told when it is done",
        ),
      ),
      el(
        "label",
        { className: "check" },
        sleeps,
        L("Dejar que los celulares suspendan la PC", "Let phones put the PC to sleep"),
      ),
      el(
        "p",
        { className: "save" },
        ...(link && !shut
          ? [act("link", copied ? L("Copiado", "Copied") : L("Copiar enlace", "Copy link"), copyLink)]
          : []),
        ...(devices.length > 1
          ? [
              act("clear", L("Sacar a todos", "Remove all of them"), () =>
                ask(
                  L("¿Sacar a todos los equipos?", "Remove all the devices?"),
                  L(
                    "Para volver a entrar, cada uno va a tener que escanear un código nuevo.",
                    "To come back, each one will have to scan a new code.",
                  ),
                  L("Sacar a todos", "Remove all of them"),
                ).then((yes) => yes && changePhone("drop", "all")),
              ),
            ]
          : []),
        act("off", L("Apagar", "Turn off"), () => setPhone("")),
      ),
      ...(shut
        ? []
        : [
            note(
              away
                ? L(
                    "Tailscale es un servicio de otra empresa, gratis para uso personal. Une tus equipos en una red privada y cifrada: no hay que abrir nada en el router ni publicar la PC en internet.",
                    "Tailscale is a service of another company, free for personal use. It joins your devices in a private, encrypted network: nothing has to be opened in the router and the PC is not published on the internet.",
                  )
                : L(
                    "¿No carga? Fijate que el teléfono no esté en la red de invitados, que suele estar separada, ni usando una VPN. Cada código deja entrar a un solo equipo: después aparece otro, y Windows te avisa quién entró.",
                    "It does not load? Check that the phone is not on the guest network, which is usually apart, nor using a VPN. Each code lets a single device in: then there is another one, and Windows tells you who came in.",
                  ),
            ),
          ]),
    );
  }
  if (phoneError) text.push(el("p", { role: "alert" }, phoneError));
  $("phone-text").replaceChildren(...text);
  $("handset").replaceChildren(...nodes);
  if (focused) $("phone-text").querySelector(`[data-act="${focused}"]`)?.focus();
}

/* ---------- your PC ---------- */
const NO_ANSWER = L(
  "wattscope no responde. Fijate si sigue abierto y probá de nuevo.",
  "wattscope does not answer. Check that it is still open and try again.",
);
const justSaved = new Map(); // what a reading that was already on its way could undo for a moment
/** Saves some settings; the ones that are not given stay as they are. */
async function saveConfig(values) {
  const body = Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const res = await fetch("/config", { method: "POST", body });
  if (!res.ok) throw new Error(await res.text());
  // The next reading brings them back, but something else can be saved before.
  if (meta)
    for (const [key, value] of Object.entries(values))
      if (key !== "phone") {
        meta.config[key] = String(value);
        justSaved.set(key, Date.now());
      }
}
/** Why saving failed: the collector explains it, unless nobody answered. */
const reasonOf = (err) => (err instanceof TypeError ? NO_ANSWER : err.message);
$("every").append(
  ...[1, 2, 3, 5, 10].map((n) =>
    el(
      "option",
      { value: n },
      n === 1 ? L("Cada segundo", "Every second") : L(`Cada ${n} segundos`, `Every ${n} seconds`),
    ),
  ),
);

const FORMS = {
  desktop: L("PC de escritorio", "desktop PC"),
  mini: L("mini PC", "mini PC"),
  aio: L("todo en uno", "all-in-one"),
  laptop: L("notebook", "laptop"),
};
function renderEvery(s) {
  const slow = s.hwinfo_ms > Number($("every").value) * 1000;
  setText(
    $("every-note"),
    slow
      ? L(
          `HWiNFO lee cada ${nf0.format(s.hwinfo_ms / 1000)} s, así que lo que viene de ahí no cambia más rápido.`,
          `HWiNFO reads every ${nf0.format(s.hwinfo_ms / 1000)} s, so what comes from it does not change faster.`,
        )
      : "",
  );
}
/** What depends on several fields at once. Never what somebody is typing. */
function renderForm() {
  $("gpu-w-field").hidden = !meta.gpu_needs_limit;
  $("cooling-field").hidden = $("plan-build").hidden = $("setup").hidden = !meta.desktop;
  setText($("form-auto"), L(`Lo que parece: ${FORMS[meta.seems]}`, `What it looks like: ${FORMS[meta.seems]}`));
  $("cpu-w").placeholder = meta.tdp
    ? meta.tdp[0] === meta.tdp[1]
      ? nf0.format(meta.tdp[0])
      : L(`de ${meta.tdp.join(" a ")}`, `${meta.tdp.join(" to ")}`)
    : "";
  for (const fill of psuPickers) fill();
  if (!$("plug-field").contains(document.activeElement)) {
    $("plug").value = meta.config.plug;
    $("plug-ip").value = meta.config.plug_ip;
    $("plug-ip").disabled = !meta.config.plug;
  }
  if (!remote) renderMonitors();
}
/** What the drawing has been told of the case. The fans are the ones of the readings, so that they are as many as everywhere else. */
function renderCooling(s) {
  const fans = fansSaid(s ? fanGroups(s) : readFans(meta.config.fans)),
    { cooler } = meta.config,
    box = {
      "": "Mid tower",
      full: "Full tower",
      dual: L("Pecera", "Fish tank"),
      mini: L("Gabinete chico", "Small case"),
    }[meta.config.case];
  setText(
    $("cooling-say"),
    !meta.config.fans && !cooler && !meta.config.case
      ? L("Todavía sin armar: el dibujo es de ejemplo.", "Not built yet: the drawing is an example.")
      : [
          meta.config.case_name || box,
          cooler === "water" ? L("refrigeración líquida", "liquid cooling") : L("cooler de aire", "air cooler"),
          fans,
        ]
          .filter(Boolean)
          .join(", "),
  );
}
/* The monitors that Windows sees, with the watts that only their specifications say. */
const readMonitors = () =>
  (meta.config.monitors || "")
    .split(";")
    .filter(Boolean)
    .map((one) => one.split("|"));
let monitorsDrawn = "";
function renderMonitors() {
  const list = $("monitors"),
    now = JSON.stringify([meta.monitors, meta.config.monitors]);
  if (now === monitorsDrawn || list.contains(document.activeElement)) return;
  monitorsDrawn = now;
  const told = new Map(readMonitors().map(([name, ...watts]) => [name, watts]));
  if (!meta.monitors.length)
    return list.replaceChildren(
      el("li", {}, L("Windows no ve ningún monitor conectado.", "Windows sees no monitor connected.")),
    );
  list.replaceChildren(
    ...meta.monitors.map((name) => {
      const field = (text, value) => {
        const input = el("input", {
          type: "number",
          min: 1,
          max: 1000,
          step: "any",
          inputMode: "decimal",
          value: value ?? "",
        });
        input.addEventListener("change", saveMonitors);
        return el("label", { className: "field" }, el("span", {}, text), input);
      };
      const [normal, most] = told.get(name) ?? [],
        node = el(
          "li",
          { className: "fields" },
          el("b", {}, name),
          field(L("Consumo normal (W)", "Ordinary use (W)"), normal),
          field(L("Máximo (W), si figura", "Highest (W), if it says"), most),
        );
      node.dataset.name = name;
      return node;
    }),
  );
}
function saveMonitors() {
  const wrong = [...$("monitors").querySelectorAll("input")].find((input) => !input.validity.valid);
  if (wrong) return sayOption($("monitor-field"), "error", wrong.validationMessage);
  // The ones that are not connected now keep their figures.
  const others = readMonitors().filter(([name]) => !meta.monitors.includes(name)),
    here = [...$("monitors").children].map((node) => [
      node.dataset.name,
      ...[...node.querySelectorAll("input")].map((input) => input.value),
    ]);
  saveSet($("monitor-field"), {
    monitors: [...others, ...here.filter(([, normal]) => normal)].map((one) => one.join("|")).join(";"),
  });
}
/** Saves some values of a row and says there how it went. */
async function saveSet(set, values) {
  sayOption(set, "wait", L("Guardando", "Saving"));
  const error = await saveConfig(values).then(() => "", reasonOf);
  sayOption(set, error ? "error" : "ok", error || L("Guardado", "Saved"));
}
function savePlug() {
  const kind = $("plug").value,
    ip = $("plug-ip").value.trim();
  $("plug-ip").disabled = !kind;
  if (kind && !ip) {
    sayOption(
      $("plug-field"),
      "wait",
      L(
        "Escribí su IP y se guarda. Figura en la app del enchufe o en el router.",
        "Type its IP and it is saved. It is in the app of the plug or in the router.",
      ),
    );
    $("plug-ip").focus();
  } else saveSet($("plug-field"), { plug: kind, plug_ip: kind && ip });
}
for (const id of ["plug", "plug-ip"]) $(id).addEventListener("change", savePlug);

/** Which source gives each figure right now, with the line of its kind. */
function renderSources(s) {
  if (!s || remote) return;
  const gpus = s.gpus.map((g, i) => [g, shortName(meta.gpus[i])]),
    on = (yes, text, no) => [yes ? "meas" : "none", yes ? text : no];
  const rows = [
    [
      "Windows Energy Meter",
      ...on(
        s.cpu[0] != null && s.cpu[2] !== "HWiNFO",
        `${s.cores.length ? L("El procesador, total y por núcleo", "The processor, in all and by core") : L("El procesador", "The processor")}${s.graphics != null ? L(", con sus gráficos aparte", ", with its graphics apart") : ""}`,
        L("No responde en esta PC", "It does not answer on this PC"),
      ),
    ],
    ...gpus.map(([[w, kind, from], name], i) => [
      kind === "meas" ? L(`Driver de ${from}`, `Driver of ${from}`) : L("Driver de video", "Video driver"),
      ...(s.naps[i] !== "awake"
        ? [
            "est",
            s.naps[i] === "off"
              ? L(`${name}: apagada, no se la despierta`, `${name}: off, it is not woken up`)
              : L(`${name}: descansando, se la deja en paz`, `${name}: resting, it is left alone`),
          ]
        : kind === "est"
          ? ["est", L(`${name}: solo su porcentaje`, `${name}: only its share`)]
          : on(w != null, name, L(`${name}: no informa los watts`, `${name}: it does not report the watts`))),
    ]),
    [
      "HWiNFO",
      ...on(
        s.hwinfo === "on",
        upper(hwinfoSees(s)),
        s.hwinfo === "silent"
          ? L("Abierto, sin compartir sus datos", "Open, without sharing its data")
          : L("Cerrado", "Closed"),
      ),
    ],
    ...(s.battery
      ? [
          [
            L("Batería", "Battery"),
            ...on(
              s.battery[0] != null,
              L("Todo lo que usa la notebook", "All that the laptop uses"),
              L("Mide cuando la desenchufás", "It measures when you unplug it"),
            ),
          ],
        ]
      : []),
    [
      L("Enchufe inteligente", "Smart plug"),
      ...on(
        s.plug != null,
        L("El total real", "The real total"),
        meta.config.plug ? L("No responde", "It does not answer") : L("Sin cargar", "Not set up"),
      ),
    ],
    [
      L("Datos publicados", "Published figures"),
      "est",
      !meta.desktop
        ? [
            s.cpu[1] === "est" && L("Procesador", "Processor"),
            L("Discos", "Disks"),
            L("placa madre", "motherboard"),
            meta.form !== "mini" && L("pantalla", "screen"),
            L("fuente", "supply"),
          ]
            .filter(Boolean)
            .join(", ")
        : meta.config.monitors
          ? L("Discos, ventiladores, placa madre, fuente y monitor", "Disks, fans, motherboard, supply and monitor")
          : L("Discos, ventiladores, placa madre y fuente", "Disks, fans, motherboard and supply"),
    ],
  ];
  const list = $("sources-list"),
    text = JSON.stringify(rows);
  if (list.dataset.drawn === text) return;
  list.dataset.drawn = text;
  list.replaceChildren(
    ...rows.map(([name, kind, what]) => {
      const li = el("li", {}, el("b", {}, name), el("span", {}, what));
      li.dataset.kind = kind;
      return li;
    }),
  );
}

$("report").addEventListener("click", async () => {
  const button = $("report"),
    status = $("report-status");
  button.disabled = true;
  setText(status, L("Leyendo los sensores", "Reading the sensors"));
  try {
    const res = await fetch("/diagnose");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await navigator.clipboard.writeText(await res.text());
    setText(
      status,
      L(
        "Copiado. Ya lo podés pegar en un mensaje o en un reporte.",
        "Copied. You can paste it in a message or in an issue.",
      ),
    );
  } catch {
    setText(
      status,
      L(
        "No se pudo copiar. Probá de nuevo con esta pestaña a la vista.",
        "It could not be copied. Try again with this tab in sight.",
      ),
    );
  }
  button.disabled = false;
});
