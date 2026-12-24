/**
 * What other parts would ask of the supply. The watts are the ones that their makers declare, read on
 * their pages on 2026-12-24: docs/RESEARCH.md says where. It knows nothing about the page, so a test
 * can check it.
 */
const Gear = (() => {
  /** Watts of the whole card and of the least supply that its maker asks for, or 0 if it does not say. */
  const CARDS = {
    "GeForce RTX 50": {
      "RTX 5090": [575, 1000],
      "RTX 5080": [360, 850],
      "RTX 5070 Ti": [300, 750],
      "RTX 5070": [250, 650],
      "RTX 5060 Ti": [180, 600],
      "RTX 5060": [145, 550],
      "RTX 5050": [130, 550],
    },
    "GeForce RTX 40": {
      "RTX 4090": [450, 850],
      "RTX 4080 SUPER": [320, 750],
      "RTX 4080": [320, 750],
      "RTX 4070 Ti SUPER": [285, 700],
      "RTX 4070 Ti": [285, 700],
      "RTX 4070 SUPER": [220, 650],
      "RTX 4070": [200, 650],
      "RTX 4060 Ti": [165, 550],
      "RTX 4060": [115, 550],
    },
    "GeForce RTX 30": {
      "RTX 3090 Ti": [450, 850],
      "RTX 3090": [350, 750],
      "RTX 3080 Ti": [350, 750],
      "RTX 3080": [350, 750],
      "RTX 3070 Ti": [290, 750],
      "RTX 3070": [220, 650],
      "RTX 3060 Ti": [200, 600],
      "RTX 3060": [170, 550],
      "RTX 3050": [130, 550],
    },
    "GeForce RTX 20": {
      "RTX 2080 Ti": [260, 650],
      "RTX 2080 SUPER": [250, 650],
      "RTX 2080": [225, 650],
      "RTX 2070 SUPER": [215, 650],
      "RTX 2070": [185, 550],
      "RTX 2060 SUPER": [175, 550],
      "RTX 2060": [185, 550],
    },
    "GeForce GTX 16": {
      "GTX 1660 Ti": [120, 450],
      "GTX 1660 SUPER": [125, 450],
      "GTX 1660": [120, 450],
      "GTX 1650 SUPER": [100, 350],
      "GTX 1650": [75, 300],
      "GTX 1630": [75, 300],
    },
    "Radeon RX 9000": {
      "RX 9070 XT": [304, 750],
      "RX 9070": [220, 650],
      "RX 9070 GRE": [220, 650],
      "RX 9060 XT": [160, 450],
      "RX 9060": [132, 450],
      "RX 9050": [92, 450],
    },
    "Radeon RX 7000": {
      "RX 7900 XTX": [355, 800],
      "RX 7900 XT": [315, 750],
      "RX 7900 GRE": [260, 0],
      "RX 7800 XT": [263, 700],
      "RX 7700 XT": [245, 700],
      "RX 7700": [263, 700],
      "RX 7600 XT": [190, 600],
      "RX 7600": [165, 550],
      "RX 7400": [55, 450],
    },
    "Radeon RX 6000": {
      "RX 6950 XT": [335, 850],
      "RX 6900 XT": [300, 850],
      "RX 6800 XT": [300, 750],
      "RX 6800": [250, 650],
      "RX 6750 XT": [250, 650],
      "RX 6700 XT": [230, 650],
      "RX 6650 XT": [180, 500],
      "RX 6600 XT": [160, 500],
      "RX 6600": [132, 450],
      "RX 6500 XT": [113, 400],
      "RX 6400": [53, 350],
    },
  };
  /** The most that Intel lets each processor use, and the TDP of the ones of AMD, which let them use 1.35 times as much. */
  const INTEL = {
    "Core Ultra 200S": { "Core Ultra 9 285K": 250, "Core Ultra 7 265K": 250, "Core Ultra 5 245K": 159 },
    "Core 14": {
      "Core i9-14900K": 253,
      "Core i7-14700K": 253,
      "Core i5-14600K": 181,
      "Core i5-14400": 148,
      "Core i3-14100": 110,
    },
    "Core 13": {
      "Core i9-13900K": 253,
      "Core i7-13700K": 253,
      "Core i5-13600K": 181,
      "Core i5-13400": 148,
      "Core i3-13100": 110,
    },
    "Core 12": {
      "Core i9-12900K": 241,
      "Core i7-12700K": 190,
      "Core i5-12600K": 150,
      "Core i5-12400": 117,
      "Core i3-12100": 89,
    },
  };
  const AMD = {
    "Ryzen 9000": {
      "Ryzen 9 9950X3D": 170,
      "Ryzen 9 9950X": 170,
      "Ryzen 9 9900X3D": 120,
      "Ryzen 9 9900X": 120,
      "Ryzen 7 9850X3D": 120,
      "Ryzen 7 9800X3D": 120,
      "Ryzen 7 9700X": 65,
      "Ryzen 5 9600X": 65,
      "Ryzen 5 9600": 65,
      "Ryzen 5 9500F": 65,
    },
    "Ryzen 8000": {
      "Ryzen 7 8700G": 65,
      "Ryzen 7 8700F": 65,
      "Ryzen 5 8600G": 65,
      "Ryzen 5 8500G": 65,
      "Ryzen 5 8400F": 65,
    },
    "Ryzen 7000": {
      "Ryzen 9 7950X3D": 120,
      "Ryzen 9 7950X": 170,
      "Ryzen 9 7900X3D": 120,
      "Ryzen 9 7900X": 170,
      "Ryzen 9 7900": 65,
      "Ryzen 7 7800X3D": 120,
      "Ryzen 7 7700X": 105,
      "Ryzen 7 7700": 65,
      "Ryzen 5 7600X3D": 65,
      "Ryzen 5 7600X": 105,
      "Ryzen 5 7600": 65,
      "Ryzen 5 7500F": 65,
    },
    "Ryzen 5000": {
      "Ryzen 9 5950X": 105,
      "Ryzen 9 5900XT": 105,
      "Ryzen 9 5900X": 105,
      "Ryzen 7 5800X3D": 105,
      "Ryzen 7 5800XT": 105,
      "Ryzen 7 5800X": 105,
      "Ryzen 7 5700X3D": 105,
      "Ryzen 7 5700X": 65,
      "Ryzen 7 5700G": 65,
      "Ryzen 5 5600X": 65,
      "Ryzen 5 5600G": 65,
      "Ryzen 5 5600": 65,
      "Ryzen 5 5500": 65,
    },
  };
  const most = (all, by) =>
    Object.fromEntries(
      Object.entries(all).map(([series, own]) => [
        series,
        Object.fromEntries(Object.entries(own).map(([name, watts]) => [name, Math.round(watts * by)])),
      ]),
    );
  const CHIPS = { ...most(AMD, 1.35), ...most(INTEL, 1) };
  CHIPS["Ryzen 5000"]["Ryzen 5 5600X"] = 76; // the exception that is known: 1.17 times
  /** The one of a list whose name is inside another one, the longest if there are several: "NVIDIA GeForce RTX 4070 Ti" is not an RTX 4070. */
  function named(list, text) {
    const plain = (name) => name.toLowerCase().replace(/\((r|tm)\)|[^a-z0-9]/g, ""),
      whole = plain(text ?? "");
    return (
      Object.values(list)
        .flatMap(Object.entries)
        .filter(([name]) => whole.includes(plain(name)))
        .sort(([a], [b]) => b.length - a.length)[0] ?? null
    );
  }
  /** Watts that each drive can ask for at most, and on average with the PC on. */
  const DRIVES = { nvme: [8, 2], sata: [4, 1], hdd: [9, 5] };
  const sumOf = (load) => Object.values(load).reduce((a, b) => a + b, 0);
  /** How a supply of so many watts stands a load: `none`, `tight`, `close` or `fine`, and how much of it is asked for. `asks`: the least supply that the maker of the card wants. */
  function verdict(watts, supply, asks = 0) {
    const share = watts / supply;
    return {
      share,
      level: share > 1 ? "none" : share > 0.9 ? "tight" : share > 0.8 || asks > supply ? "close" : "fine",
      room: supply - watts,
    };
  }
  /**
   * What a change adds in a month, in watt-hours at the outlet. `month`: what the part used in the last one, `before`
   * and `after` the most that the old and the new one can use: as hard at work and for as long. `hours`: with the PC
   * on. `keeps`: how much of what comes from the outlet gets to the parts.
   */
  const added = ({ month = 0, before = 0, after = 0, average = 0, hours = 0, keeps = 1 }) =>
    ((before ? month * (after / before - 1) : 0) + average * hours) / keeps;
  return { CARDS, CHIPS, DRIVES, named, sumOf, verdict, added };
})();
