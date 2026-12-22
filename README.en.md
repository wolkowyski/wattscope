# wattscope

*[Español](README.md)*

Shows how much electricity your Windows PC uses right now: what each part draws, how much energy it adds up to and what it costs. **What is measured and what is estimated never mix:** a part with a sensor shows its reading; a part without one shows a range with ≈ that comes from published data.

![Live diagram: from the outlet to the power supply, and from there to each part, with the watts of each one](docs/img/flow.png)

![The PC as a technical drawing, with its parts taken apart and coloured by temperature](docs/img/parts.png)

## How to use it

It needs 64-bit Windows 11. It does not ask for administrator rights or install drivers.

1. Download `wattscope.exe` from the [latest release](https://github.com/wolkowyski/wattscope/releases/latest) and keep it wherever you like. It is a single file, without an installer.
2. Open it. It is not signed, so Windows may show a SmartScreen warning the first time.
3. The page opens in your browser and an icon stays next to the clock. From there you can open it again, choose whether it starts with Windows, and close it.

To update, just open the new file: it closes the old one and carries on with your settings and your history.

## What it shows

| Part | Power | Also |
|---|---|---|
| Processor | Measured, total and per core | Usage and clock of each thread; temperatures with HWiNFO |
| NVIDIA video card | Measured | Usage of each engine (3D, copy, video), dedicated and shared memory, temperature, fans |
| Video card of another brand | Estimated, if you fill in the limit from its specifications | The same |
| RAM | Measured with HWiNFO if it is DDR5; otherwise estimated | Usage; watts and temperature of each module with HWiNFO |
| Disks | Estimated from what each NVMe declares and its activity | Activity, reads, writes and temperature |
| Fans and pump | Estimated by their speed and how many hang from each header | RPM with HWiNFO |
| Motherboard | Estimated with published measurements | Temperatures with HWiNFO |
| Power supply | Estimated: what it loses as heat | Efficiency, and its curve by load |
| Total at the outlet | Measured with a smart plug; otherwise estimated | Cost, history, sessions and the highest reading of each part |

The PC is drawn as a blueprint that you can turn, take apart and colour by power, temperature or usage. The parts are yours; the case, the cooler and the fans follow what you fill in in **Your PC**, because Windows does not report them.

The history and the accumulated energy only add up what is measured. On a laptop the total is not estimated, because the screen uses a lot and there is no data to work it out.

## Optional improvements

- **HWiNFO:** open it and turn on *Shared Memory Support* in its settings to add DDR5 memory, temperatures and RPM. The free version turns it off every 12 hours; the page tells you when it happens.
- **Power supply:** look yours up in **Your PC** among more than 11,000 models measured by the 80 PLUS laboratory. It makes the margin of the total smaller.
- **Fans:** the motherboard sees headers, not fans. If you have several in a chain, fill in how many hang from each header, where they are and whether they have lights. Liquid cooling is chosen there too.
- **Smart plug:** measures the real total over the local network, without cloud or password. It was tested with a simulator, not yet with a real device.

## Privacy

- No accounts and no telemetry. The page can only be opened from the same PC.
- The settings and the history are two text files in `%LOCALAPPDATA%\wattscope`.
- To remove everything: untick *Start with Windows*, close it, and delete that folder and the program.

## Development

With [Rust](https://rustup.rs) installed: `cargo run --release`, and `cargo test` for the tests. The [architecture](docs/ARCHITECTURE.md) and the [measurements and sources](docs/RESEARCH.md) are documented in Spanish.

[MIT](LICENSE) license.
