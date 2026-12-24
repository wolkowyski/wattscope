/* ---------- models of cases ---------- */
// Choosing one gives the drawing its shape and what it measures outside, `[depth, height, width]` in
// millimetres, as its maker says: docs/RESEARCH.md has where each one comes from. Not its fans. The
// small ones are only a shape, because each of them is arranged inside in its own way.
const CASE_MODELS = {
  dual: {
    "Antec C8": [464, 476, 303],
    "ASUS TUF Gaming GT502": [450, 446, 285],
    "be quiet! Light Base 600": [450, 455, 305],
    "be quiet! Light Base 900": [532, 484, 327],
    "Corsair 2500D Airflow": [479, 376, 304],
    "Corsair 2500X": [479, 376, 304],
    "Corsair 6500D Airflow": [481, 496, 328],
    "Corsair 6500X": [481, 496, 328],
    "DeepCool CH780": [528, 551, 250],
    "HYTE Y60": [456, 462, 285],
    "HYTE Y70": [470, 470, 320],
    "Lian Li O11 Air Mini": [400, 384, 288],
    "Lian Li O11 Dynamic": [445, 446, 272],
    "Lian Li O11 Dynamic EVO": [465, 459, 285],
    "Lian Li O11 Dynamic EVO XL": [522, 532, 304],
    "Lian Li O11 Dynamic Mini": [420, 380, 270],
    "Lian Li O11 Vision": [480, 465, 304],
    "Lian Li O11 Vision Compact": [448, 446, 288],
    "Montech King 65 Pro": [475, 442, 300],
    "Montech King 95": [475, 442, 300],
    "Montech King 95 Pro": [475, 442, 300],
    "NZXT H6 Flow": [415, 435, 287],
    "NZXT H9 Elite": [466, 495, 290],
    "NZXT H9 Flow": [481, 506, 315],
    "Phanteks NV7": [532, 586, 253],
  },
  full: {
    "ASUS ROG Hyperion GR701": [639, 659, 268],
    "be quiet! Dark Base Pro 900": [577, 585, 243],
    "Cooler Master Cosmos C700M": [650, 651, 306],
    "Cooler Master HAF 700": [666, 626, 291],
    "Corsair 7000D Airflow": [550, 600, 248],
    "Corsair 7000X": null,
    "Corsair 9000D Airflow": [698, 698, 307],
    "Corsair Obsidian 1000D": [698, 696, 307],
    "Fractal Design Define 7 XL": [604, 566, 240],
    "Fractal Design Meshify 2 XL": [600, 566, 240],
    "Thermaltake View 71": [592, 577, 274],
  },
  mini: {
    "Cooler Master NR200": null,
    "Cooler Master NR200P": null,
    "DeepCool CH160": null,
    "Fractal Design Era 2": null,
    "Fractal Design Ridge": null,
    "Fractal Design Terra": null,
    "Lian Li A4-H2O": null,
    "Lian Li Q58": null,
    "NZXT H1": null,
    "NZXT H210": null,
    "Phanteks Evolv Shift 2": null,
    "SSUPD Meshlicious": null,
    "SSUPD Meshroom S": null,
  },
  "": {
    "ASUS TUF Gaming GT301": [426, 482, 214],
    "be quiet! Pure Base 500DX": [450, 463, 232],
    "be quiet! Shadow Base 800": [550, 522, 247],
    "be quiet! Silent Base 802": [539, 553, 245],
    "Cooler Master MasterBox MB511": [496, 468, 217],
    "Cooler Master MasterBox TD500 Mesh": [493, 469, 217],
    "Corsair 3000D Airflow": [462, 466, 230],
    "Corsair 3500X": [460, 506, 240],
    "Corsair 4000D Airflow": [453, 466, 230],
    "Corsair 5000D Airflow": [520, 520, 245],
    "Corsair 5000X": [520, 520, 245],
    "DeepCool CC560": [416, 477, 210],
    "DeepCool CC560 V2": [432, 483, 215],
    "DeepCool CH510": [435, 471, 230],
    "DeepCool CH560": [458, 471, 230],
    "Fractal Design Define 7": [547, 475, 240],
    "Fractal Design Meshify 2": [542, 474, 240],
    "Fractal Design Meshify C": [413, 453, 217],
    "Fractal Design North": [447, 469, 215],
    "Fractal Design Pop Air": [474, 454, 215],
    "Fractal Design Torrent": [544, 530, 242],
    "HYTE Y40": [439, 472, 240],
    "Lian Li Lancool 215": [462, 482, 215],
    "Lian Li Lancool 216": [481, 492, 235],
    "Lian Li Lancool 217": [482, 503, 238],
    "Lian Li Lancool II Mesh": [478, 494, 229],
    "Lian Li Lancool III": [526, 523, 238],
    "Montech Air 903": [478, 493, 230],
    "Montech Sky Two": [430, 490, 215],
    "MSI MAG Forge 100M": [421, 499, 210],
    "MSI MPG Gungnir 110R": [430, 450, 215],
    "NZXT H5 Flow": [430, 465, 225],
    "NZXT H5 Flow (2022)": [446, 464, 227],
    "NZXT H510": [428, 460, 210],
    "NZXT H7 Flow": [468, 544, 244],
    "NZXT H7 Flow (2022)": [480, 505, 230],
    "Phanteks Eclipse G360A": [455, 465, 200],
    "Phanteks Eclipse P400A": [470, 465, 210],
    "Phanteks XT Pro": [450, 500, 230],
  },
};
/** The kind of a model, however it is written, and what it measures, `[kind, size]`, or null if it is not one of these. */
function modelOf(name) {
  const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, ""),
    wanted = plain(name ?? "");
  for (const [kind, all] of Object.entries(CASE_MODELS))
    for (const [one, size] of Object.entries(all)) if (plain(one) === wanted) return [kind, size];
  return null;
}
/** What the case of this PC measures, if its model is known and its shape is still the one of that model. */
function caseSize() {
  const [kind, size] = modelOf(meta.config.case_name) ?? [];
  return size && kind === (meta.config.case ?? "") ? size : null;
}
const sizeText = (size) => `${size.join(" × ")} mm`;
// The video cards that NVIDIA itself sells, the only ones that the name is enough for: how long they are, and their slots.
const FOUNDERS = {
  "RTX 5090": [304, 2],
  "RTX 5080": [304, 2],
  "RTX 5070": [242, 2],
  "RTX 4090": [304, 3],
  "RTX 4080": [304, 3],
  "RTX 4080 SUPER": [304, 3],
  "RTX 4070": [244, 2],
  "RTX 4070 SUPER": [244, 2],
  "RTX 4060 TI": [244, 2],
  "RTX 3090": [313, 3],
  "RTX 3080 TI": [285, 2],
  "RTX 3080": [285, 2],
  "RTX 3070": [242, 2],
  "RTX 3060 TI": [242, 2],
  "RTX 2080 TI": [267, 2],
  "RTX 2080 SUPER": [267, 2],
  "RTX 2080": [267, 2],
  "RTX 2070 SUPER": [229, 2],
  "RTX 2070": [229, 2],
  "RTX 2060 SUPER": [229, 2],
  "RTX 2060": [229, 2],
  "GTX 1080 TI": [267, 2],
  "GTX 1080": [267, 2],
};
document.body.append(
  el(
    "datalist",
    { id: "case-models" },
    ...Object.values(CASE_MODELS)
      .flatMap(Object.keys)
      .sort((a, b) => a.localeCompare(b))
      .map((value) => el("option", { value })),
  ),
);
