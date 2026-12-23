# wattscope

*[Español](README.md)*

Shows how much electricity your Windows PC uses right now: what each part draws, how much energy it adds up to and what it costs. **What is measured and what is estimated never mix:** a part with a sensor shows its reading; a part without one shows a range with ≈ that comes from published data.

**[See the demo in your browser](https://wolkowyski.github.io/wattscope/)**, with recorded readings and nothing to install.

![Live diagram: from the outlet to the power supply, and from there to each part, with the watts of each one](docs/img/flow.png)

![The PC in 3D over a relief map, with what each part uses](docs/img/parts.png)

![The history of a month, with sample data: what each part used every day and what it cost](docs/img/history.png)

## How to use it

It needs 64-bit Windows 11. It does not ask for administrator rights or install drivers.

1. Download `wattscope.exe` from the [latest release](https://github.com/wolkowyski/wattscope/releases/latest) and keep it wherever you like. It is a single file, without an installer.
2. Open it. It is not signed, so Windows may show a SmartScreen warning the first time.
3. The page opens and an icon with the current watts stays next to the clock. From there you can open it again, begin a session, choose whether it starts with Windows, and close it.
4. The first time, a welcome tells where each figure comes from, teaches how to set up HWiNFO and takes you to what Windows does not know: the supply, the case, the price of electricity and the phone. All of it can be skipped.

![The welcome: what the PC uses at that moment, beside the drawing that comes apart later](docs/img/welcome.png)

To update, just open the new file: it closes the old one and carries on with your settings and your history.

## What it shows

| Part | Power | Also |
|---|---|---|
| Processor | Measured, and per core on the ones that report it; estimated by how much it works if the PC has no meter | Usage of each core, usage and clock of each thread; on Intel, which ones are fast and which efficient; temperatures with HWiNFO |
| NVIDIA video card | Measured | Usage of each engine (3D, copy, video), dedicated and shared memory, temperature, fans, how far it is from its limit and what holds it back |
| AMD video card | Measured by its driver, if it reports it | The same, except the limit |
| Integrated graphics | Measured on Intel; on AMD, within the processor | How much they work and how much RAM they take |
| Video card of another brand | Estimated, if you fill in the limit from its specifications | The same, except the limit |
| RAM | Measured with HWiNFO if it is DDR5; otherwise estimated | How much there is in each module, if it can be known; watts and temperature of each one with HWiNFO |
| Disks | Estimated from what each NVMe declares and its activity | Activity, reads, writes and temperature |
| Fans and pump | Estimated by their speed, their lights and how many hang from each header | RPM with HWiNFO |
| Motherboard | Estimated with published measurements | Temperatures with HWiNFO |
| Power supply | Estimated: what it loses as heat | Efficiency, and its curve by load |
| Monitor | Estimated with the watts of its specifications, if you fill them in | Windows tells which one it is and whether it is off |
| Laptop | Unplugged, measured: what the battery delivers. Plugged in, estimated with what it learned from it | How much charge is left, how fast it charges and what the charger loses |
| Total at the outlet | Measured with a smart plug; otherwise estimated | Cost, history, sessions and the highest reading of each part |

The PC is shown in 3D: you can turn it, take it apart and colour it by power, temperature or usage. The **Real** view has studio lights, and the screen of the cooler shows the temperature of the processor. The relief behind it shows the same: the higher the hill, the more that part uses. The parts are yours. What Windows does not report is chosen with **Build**: the case (mid tower, full tower, fish tank or small), the size of the motherboard, the cooler, the thickness and position of the video card, the lights, and where each fan goes and which way it blows. If you type the model of the case, the drawing takes its shape. **Air** draws where it goes, **Desk** puts your monitors beside it and **Photo** saves the PC as an image. Laptops, mini PCs and all-in-ones have a drawing of their own.

![The air of the PC: it comes in at the side and the bottom, warms up and goes out at the top and the rear](docs/img/air.webp)

The page has three parts: **Now**, with the live consumption; **History**, with what each day, week, month and year used; and **Your PC**, with the settings in groups. The live chart goes from the last 5 minutes to the last 24 hours, with the temperatures below, and dragging over it tells what that while used.

The history keeps what is measured apart from what is estimated at the outlet, and shows the cost of both. It also tells which part of the PC used it, at what hours you use it most, how long it was on with nobody using it, how the month will end and what all of that is equal to. Any period can be printed or downloaded for Excel. If the price of electricity changes, what came before keeps the one it had, and there can be hours with another price.

**What changed** compares each period with the one before: whether it was on for longer or it worked harder, and which part explains it. **When you use it** shows each day as a strip, with the times it slept and the power cuts, and beside it the hours of a usual week that use the most. The strips come from the log of Windows, so they include weeks before wattscope was installed. On a laptop that is plugged in, the total is estimated with what the battery taught while you used it unplugged: ten minutes are enough.

**Before and after** tells whether a change was worth it. Write down “Changed the thermal paste”, and wattscope puts the days before it beside the ones after: consumption, cost, hours on and temperatures. These are compared **with the same work** too, only with the hours when the part used almost the same watts, so that playing more does not look like running hotter. The same figures put any two periods side by side.

In **Your PC**, **Measuring** tells for each figure what measures it or how it is estimated, its margin and what would make it better, and also what wattscope itself uses. A search finds any setting.

### Which program used it

If you turn it on, wattscope estimates how much each program made the CPU and the GPU use, in front or behind: how long it worked, average, highest, energy and cost. No sensor measures the watts of a program, so they always come with ≈. Apart from that it shows what the whole PC used while each one was the window in use, which is measured. **Now** tells who makes it work at that moment. It is off by default: it only keeps the name of the program, never the title of its window, and it does not leave your PC.

![What each program used, with sample data](docs/img/programs.png)

With it, a **session** can begin by itself when a game opens and end when it closes. You can also start them by hand, and two sessions are compared part by part: for example, the same game before and after changing its graphics settings.

### Guided test

In **Your PC**, the test makes the PC work in stages and measures each one: at rest, the processor at full work, the video card at full work and both together. It tells its real highest, whether the supply has room to spare and whether the cooling copes. A button stops it, and it stops by itself at the temperature you choose, even if you close the page.

### Tell me when it is done

For a render, a build or anything long that keeps the PC working. Turn it on in **Now** and close the page if you like: when the consumption drops and stays down, Windows tells you, and so does your phone if it has the page open, with how long it took and what it used. If you want, it then puts the PC to sleep. It knows it by the consumption, not by the program: if something else heavy goes on, it can take longer to notice.

### Always in sight

- **Next to the clock:** the icon shows the watts, and what today adds up to when you point at it.
- **Small window:** it stays over the others. It needs Chrome, Edge or Brave.
- **Full screen:** for a second monitor or an old phone.
- **OBS:** add a “Browser” source with `http://127.0.0.1:8787/#obs`, 900 × 90, with a transparent background.
- **A window of its own:** with a browser based on Chromium it opens without tabs, like any program.
- **A card of your PC:** an image with its parts, what it measures at rest, on average and at its highest, and what it uses in a month.

### As you like it

Four inks (the usual one, blueprint, sepia and high contrast), light and dark; bigger letters; colours for colour blindness; more or less relief, still or moving, and which sections show and in which order.

### Warnings

In **Your PC** you choose the ones you want: high temperature, PC left on with nobody using it, more power at rest than what is usual in your PC, a budget for the month, a summary of each week and new versions of wattscope. Windows shows them even with the page closed, and so does your phone if it has it open.

## On your phone

In **Your PC**, *On your phone* turns on the access from a phone, which is off by default. Scan a code and you get a view made for the hand: first the watts, the cost and the temperatures, and the drawings when you open them. It uses around 1 MB per hour. From there you can only look, unless you let it handle the sessions or put the PC to sleep. They are two separate permissions, both off by default. If the PC turns off, goes to sleep or loses its power, the phone says so and when it was, instead of staying with the last figure.

- **At home:** the phone has to be on the same wifi. The data is not encrypted: somebody who is already in your network could see it. The firewall of Windows blocks new programs, sometimes without a word: if that happens, the page says so and has a button to give it permission. It is the only thing that asks for administrator rights, once, and the permission is only for wattscope and for your network.
- **Away from home:** with [Tailscale](https://tailscale.com/download) on the PC and the phone, signed in to the same account. It is a service of another company, free for personal use, that joins them in a private, encrypted network. No ports to open, and the PC is not published on the internet.

**If you have several PCs**, you can see them all together: turn on the phone access in each one, copy its link, and paste it in **Your PC** → *Phone and screens*.

## Open data

`http://127.0.0.1:8787/now.json` gives the latest reading to any program on the PC: `watts` measured, `outlet` from least to most, `cpu`, `gpu` and `ram` with their watts and degrees, and `today` and `month` in watt-hours with their cost. From another device of the house, like Home Assistant, it is at port 8797 with the header `Cookie: wattscope=KEY`, where the key is the one that *On your phone* shows, without the dashes. The [Spanish version](README.md#datos-abiertos) has examples.

## Optional improvements

- **HWiNFO:** the welcome and **Your PC** → *Help* show how to set it up in four steps. With *Shared Memory Support* on it adds DDR5 memory, temperatures and RPM. The free version turns it off every 12 hours; the page tells you when it happens.
- **Power supply:** look yours up in **Your PC** among more than 11,000 models measured by the 80 PLUS laboratory. It makes the margin of the total smaller.
- **Fans:** the motherboard sees headers, not fans. If you have several in a chain, press **Build** on the drawing of the PC and put the ones of each header in their place. The estimate counts them all, and if you copy there what their label says (the amperes of the motor and of the lights), the margin gets smaller.
- **Monitor:** **Your PC** shows the one that is connected. With the watts of its specifications it is added to what comes from the outlet.
- **Smart plug:** measures the real total over the local network, without cloud or password. It was tested with a simulator, not yet with a real device.

## Privacy

- No accounts and no telemetry. The only thing that goes out to the internet is the notice of new versions, and only if you turn it on: once a day it asks GitHub which one is the latest, without sending anything about your PC. It neither downloads nor installs anything.
- The page can only be opened from the same PC, unless you turn on the access from a phone; that one needs a key, which can be changed or turned off at any time.
- The names of the programs are only kept if you turn it on, and phones do not see them, except for the one of a session that began by itself.
- The settings, the history, the sessions, the programs and the tests are text files in `%LOCALAPPDATA%\wattscope`. In **Your PC**, *Your data* backs them up, restores them or deletes them.
- To remove everything: untick *Start with Windows*, close it, and delete that folder and the program. If you gave it permission in the firewall, the rule is called `wattscope`.

## Development

With [Rust](https://rustup.rs) installed: `cargo run --release`, and `cargo test` and `node --test web/ledger.test.js web/pc.test.js web/page.test.js` for the tests. The [architecture](docs/ARCHITECTURE.md) and the [measurements and sources](docs/RESEARCH.md) are documented in Spanish.

[MIT](LICENSE) license.
