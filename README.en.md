# wattscope

*[Español](README.md)*

Shows how much electricity your Windows PC uses right now: what each part draws, how much energy it adds up to and what it costs. **What is measured and what is estimated never mix:** a part with a sensor shows its reading; a part without one shows a range with ≈ that comes from published data.

![Live diagram: from the outlet to the power supply, and from there to each part, with the watts of each one](docs/img/flow.png)

![The PC in 3D over a relief map, with what each part uses](docs/img/parts.png)

![The history of a month, with sample data: what each part used every day and what it cost](docs/img/history.png)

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

The PC is shown in 3D: you can turn it, take it apart and colour it by power, temperature or usage. The relief behind it shows the same: the higher the hill, the more that part uses. The parts are yours. What Windows does not report is chosen with **Build**: the case (mid tower, full tower or fish tank), the size of the motherboard, the cooler, the lights and where each fan goes.

The page has three parts: **Now**, with the live consumption; **History**, with what each day, week, month and year used; and **Your PC**, with the settings. The live chart goes from the last 5 minutes to the last 24 hours, with the temperatures below, and dragging over it tells what that while used.

The history keeps what is measured apart from what is estimated at the outlet, and shows the cost of both. It also tells which part of the PC used it, at what hours you use it most, how long it was on with nobody using it, how the month will end and what all of that is equal to. Any period can be printed or downloaded for Excel. If the price of electricity changes, what came before keeps the one it had. On a laptop the total is not estimated, because the screen uses a lot and there is no data to work it out.

### Which program used it

If you turn it on, wattscope writes down which program is the window in use and what the PC uses meanwhile: hours, average, highest, energy and cost. Apart from that, always with ≈, it estimates how much each one made the CPU and the GPU use. It is off by default: it only keeps the name of the program, never the title of its window, and it does not leave your PC.

![What the PC used with each program, with sample data](docs/img/programs.png)

With it, a **session** can begin by itself when a game opens and end when it closes. You can also start them by hand, and two sessions are compared part by part: for example, the same game before and after changing its graphics settings.

### Warnings

In **Your PC** you choose the ones you want: high temperature, PC left on with nobody using it, more power at rest than what is usual in your PC, and a budget for the month. Windows shows them even with the page closed, and so does your phone if it has it open.

## On your phone

In **Your PC**, *On your phone* turns on the access from a phone, which is off by default. Scan a code and you see the same page: power, temperatures, cost and the session being measured. From there you can only look: nothing can be changed.

- **At home:** the phone has to be on the same wifi. The firewall of Windows blocks new programs, sometimes without a word: if that happens, the page says so and has a button to give it permission. It is the only thing that asks for administrator rights, once, and the permission is only for wattscope and for your network.
- **Away from home:** with [Tailscale](https://tailscale.com/download) on the PC and the phone, signed in to the same account. It is a service of another company, free for personal use, that joins them in a private, encrypted network. No ports to open, and the PC is not published on the internet.

## Optional improvements

- **HWiNFO:** open it and turn on *Shared Memory Support* in its settings to add DDR5 memory, temperatures and RPM. The free version turns it off every 12 hours; the page tells you when it happens.
- **Power supply:** look yours up in **Your PC** among more than 11,000 models measured by the 80 PLUS laboratory. It makes the margin of the total smaller.
- **Fans:** the motherboard sees headers, not fans. If you have several in a chain, press **Build** on the drawing of the PC and put the ones of each header in their place. The estimate counts them all.
- **Smart plug:** measures the real total over the local network, without cloud or password. It was tested with a simulator, not yet with a real device.

## Privacy

- No accounts and no telemetry. The page can only be opened from the same PC, unless you turn on the access from a phone; that one needs a key, which can be changed or turned off at any time.
- The names of the programs are only kept if you turn it on, and phones do not see them, except for the one of a session that began by itself.
- The settings, the history, the sessions and the programs are text files in `%LOCALAPPDATA%\wattscope`. In **Your PC**, *Your data* backs them up, restores them or deletes them.
- To remove everything: untick *Start with Windows*, close it, and delete that folder and the program. If you gave it permission in the firewall, the rule is called `wattscope`.

## Development

With [Rust](https://rustup.rs) installed: `cargo run --release`, and `cargo test` and `node --test web/ledger.test.js web/pc.test.js web/page.test.js` for the tests. The [architecture](docs/ARCHITECTURE.md) and the [measurements and sources](docs/RESEARCH.md) are documented in Spanish.

[MIT](LICENSE) license.
