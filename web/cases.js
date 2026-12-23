/* ---------- models of cases ---------- */
// Choosing one only decides how the PC is drawn: its shape, and not its measurements nor its fans.
const CASE_MODELS = {
  dual: ["Antec C8", "ASUS TUF Gaming GT502", "be quiet! Light Base 600", "be quiet! Light Base 900", "Corsair 2500D Airflow", "Corsair 2500X", "Corsair 6500D Airflow", "Corsair 6500X", "DeepCool CH780", "HYTE Y60", "HYTE Y70", "Lian Li O11 Air Mini", "Lian Li O11 Dynamic", "Lian Li O11 Dynamic EVO", "Lian Li O11 Dynamic EVO XL", "Lian Li O11 Dynamic Mini", "Lian Li O11 Vision", "Lian Li O11 Vision Compact", "Montech King 65 Pro", "Montech King 95", "Montech King 95 Pro", "NZXT H6 Flow", "NZXT H9 Elite", "NZXT H9 Flow", "Phanteks NV7"],
  full: ["ASUS ROG Hyperion GR701", "be quiet! Dark Base Pro 900", "Cooler Master Cosmos C700M", "Cooler Master HAF 700", "Corsair 7000D Airflow", "Corsair 7000X", "Corsair 9000D Airflow", "Corsair Obsidian 1000D", "Fractal Design Define 7 XL", "Fractal Design Meshify 2 XL", "Thermaltake View 71"],
  mini: ["Cooler Master NR200", "Cooler Master NR200P", "DeepCool CH160", "Fractal Design Era 2", "Fractal Design Ridge", "Fractal Design Terra", "Lian Li A4-H2O", "Lian Li Q58", "NZXT H1", "NZXT H210", "Phanteks Evolv Shift 2", "SSUPD Meshlicious", "SSUPD Meshroom S"],
  "": ["ASUS TUF Gaming GT301", "be quiet! Pure Base 500DX", "be quiet! Shadow Base 800", "be quiet! Silent Base 802", "Cooler Master MasterBox MB511", "Cooler Master MasterBox TD500 Mesh", "Corsair 3000D Airflow", "Corsair 3500X", "Corsair 4000D Airflow", "Corsair 5000D Airflow", "Corsair 5000X", "DeepCool CC560", "DeepCool CH510", "DeepCool CH560", "Fractal Design Define 7", "Fractal Design Meshify 2", "Fractal Design Meshify C", "Fractal Design North", "Fractal Design Pop Air", "Fractal Design Torrent", "HYTE Y40", "Lian Li Lancool 215", "Lian Li Lancool 216", "Lian Li Lancool 217", "Lian Li Lancool II Mesh", "Lian Li Lancool III", "Montech Air 903", "Montech Sky Two", "MSI MAG Forge 100M", "MSI MPG Gungnir 110R", "NZXT H5 Flow", "NZXT H510", "NZXT H7 Flow", "Phanteks Eclipse G360A", "Phanteks Eclipse P400A", "Phanteks XT Pro"],
};
/** The kind of a model, however it is written, or null if it is not one of these. */
function kindOfCase(name) {
  const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, ""), wanted = plain(name);
  return Object.entries(CASE_MODELS).find(([, all]) => all.some((one) => plain(one) === wanted))?.[0] ?? null;
}
document.body.append(el("datalist", { id: "case-models" }, ...Object.values(CASE_MODELS).flat().sort((a, b) => a.localeCompare(b)).map((value) => el("option", { value }))));
