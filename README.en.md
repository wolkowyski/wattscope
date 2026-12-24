# wattscope

*[Español](README.md)*

Shows how much electricity your Windows PC uses right now: what each part draws, how much energy it adds up to and what it costs. **What is measured and what is estimated never mix:** a part with a sensor shows its reading; a part without one shows a range with ≈ that comes from published data.

**[See the demo in your browser](https://wolkowyski.github.io/wattscope/)**, with recorded readings and nothing to install.

![Live diagram: from the outlet to the power supply, and from there to each part, with the measured watts](docs/img/en/flow.webp)

![The PC in 3D over a relief map, with what each part uses](docs/img/en/parts.webp)

![The history of a month, with sample data: what each part used every day and what it cost](docs/img/en/history.webp)

![The card of the PC: its parts, what it measures at rest, on average and at its highest, and what it uses in a month](docs/img/en/card.webp)

## How to use it

It needs 64-bit Windows 11. It does not ask for administrator rights or install drivers.

1. Download `wattscope.exe` from the [latest release](https://github.com/wolkowyski/wattscope/releases/latest) and keep it wherever you like. It is a single file, without an installer.
2. Open it. Windows does not know who makes it, so it may show a SmartScreen warning the first time.
3. Its window opens, and an icon with the current watts stays next to the clock. If you close the window, it goes on measuring. From the icon you can open it again, begin a session, choose whether it starts with Windows, and close it for good.
4. The first time, a welcome tells where each figure comes from, teaches how to set up HWiNFO and asks you, right there, what Windows does not know: the supply, the case and the price of electricity. All of it can be skipped.

![The welcome: what the PC uses at that moment, beside the drawing that comes apart later](docs/img/en/welcome.webp)

To update, press **Update** when wattscope says that there is a new version, or look for it in **Your PC** → *Warnings*. It is only installed if it has the signature of wattscope. Opening the new file works too: it closes the old one and carries on with your settings and your history.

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

The PC is shown in 3D: you can turn it, take it apart and colour it by power, temperature or usage. The **Real** view has studio lights, and the screen of the cooler shows the temperature of the processor. The relief behind it shows the same: the higher the hill, the more that part uses. The parts are yours. What Windows does not report is chosen with **Build**: the case (mid tower, full tower, fish tank or small), the size of the motherboard, the cooler, the thickness and position of the video card, the lights, and where each fan goes and which way it blows. If you type the model of the case, the drawing takes its shape and, for 74 of the best known ones, the measurements that its maker gives. You can fill in the length of the video card too. **Air** draws where it goes, **Desk** puts your monitors beside it and **Photo** saves the PC as an image. Laptops, mini PCs and all-in-ones have a drawing of their own.

![The air of the PC: it comes in at the sides and the bottom, warms up and goes out at the top and the rear](docs/img/air.webp)

![Building the PC: the case, the cooler and the fans of each header, with the free places in sight](docs/img/en/build.webp)

**Each part can be seen on its own.** Choose one and the rest goes away: it stays alone to be turned and opened, with the names of what it has inside. Beside it there is something to try, like lowering the voltage of the processor or the limit of the video card, and the physics that explains it with the figures of that moment. The inside is the one of a typical one, not a photo of yours.

![The video card on its own and opened: the chip, its memory and the coils, with the power limit to try beside it](docs/img/en/part.webp)

Below it, **How it works, step by step** tells it in four steps that move: what the processor does with each instruction, how the video card makes a picture out of triangles, or how the supply turns the 220 V of the outlet into 12.

![How a supply works, in four steps: rectify, store, transform and smooth](docs/img/en/how.webp)

When the power of a part jumps, a pulse runs along its cable and the part lights up.

The page has three parts: **Now**, with the live consumption; **History**, with what each day, week, month and year used; and **Your PC**, with the settings in groups.

In **Measuring**, each figure tells what measures it or how it is estimated, its margin and what would make it better. What wattscope itself uses is there too. A search finds any setting.

![Your PC: the search, the menu with how each group is and, in Measuring, how good each figure is](docs/img/en/settings.webp)

**What if I put this in?** tries another video card, another processor, more disks or one more monitor before you buy them: it says whether your supply can stand it, with how much to spare, and what it would add to the bill with your hours of use.

![An RTX 5090 in the place of the card of now: the supply has room to spare, and what it would add in a month](docs/img/en/whatif.webp)

The live chart goes from the last 5 minutes to the last 24 hours, with the temperatures below, and dragging over it tells what that while used. The sensors are read every 1 to 10 seconds, as you choose. The page and the icon are in Spanish and in English, and the cost is worked out in the currency you choose.

The history keeps what is measured apart from what is estimated at the outlet, and shows the cost of both. It also tells which part of the PC used it, at what hours you use it most, how long it was on with nobody using it, how the month will end and what all of that is equal to. If the price of electricity changes, what came before keeps the one it had. Any period can be printed or downloaded for Excel.

**The day up close** shows how any day of the history went, every 5 minutes: the watts of each part, the temperatures and the whiles when the PC was off or nobody was measuring.

![A day up close, with sample data: the watts of each part, the temperatures below and the hours when it was off](docs/img/en/day.webp)

**How to use less** puts together what your PC used for nothing in the last 30 days, with what would save you the most first: putting it to sleep when it is left alone, closing what works in the background, a limit for the video card, moving hours to a cheaper rate. Each piece of advice comes from your history and tells how it was worked out; if there is nothing to save, it says so too. wattscope changes nothing by itself.

![How to use less, with sample data: what to do, and how much each thing would save in a month](docs/img/en/less.webp)

**If it slept by itself** tells how much you would save in a month if Windows put the PC to sleep when you leave it on without using it, from the times when it really happened. And **Your PC in the bill** shows which share of the last one is the PC: just copy its days and its kWh.

![How much would be saved if the PC went to sleep by itself, with sample data](docs/img/en/asleep.webp)

**What changed** compares each period with the one before: whether it was on for longer or it worked harder, and which part explains it. **When you use it** shows each day as a strip, with more ink in the hours that used the most, and the times it slept and the power cuts. Beside it, the hours of your usual week that use the most. The strips come from the log of Windows, so they include weeks before wattscope was installed.

![What changed against the month before and when the PC was on, with sample data](docs/img/en/when.webp)

**Before and after** is the notebook of your PC, and tells whether each change was worth it. Write down “Changed the thermal paste”, and wattscope puts the days before it beside the ones after: consumption, cost, hours on and temperatures. These are compared **with the same work** too, only with the hours when the part used almost the same watts, so that playing more does not look like running hotter. The same figures put any two periods side by side.

![Before and after changing the thermal paste, with sample data: the processor ran cooler with the same work](docs/img/en/before.webp)

If your bill charges by the hour or in steps, so does the price here. On a laptop that is plugged in, the total is estimated with what the battery taught while you used it unplugged: ten minutes are enough.

### Which program used it

If you turn it on, wattscope estimates how much each program made the CPU and the GPU use, in front or behind: how long it worked, average, highest, energy and cost. No sensor measures the watts of a program, so they always come with ≈. Apart from that it shows what the whole PC used while each one was the window in use, which is measured. **Now** tells who makes it work at that moment. It is off by default: it only keeps the name of the program, never the title of its window, and it does not leave your PC.

![What each program used, with sample data](docs/img/en/programs.webp)

With it, a **session** can begin by itself when a game opens and end when it closes. You can also start them by hand, and two sessions are compared part by part: for example, the same game before and after changing its graphics settings.

### Guided test

In **Your PC**, the test makes the PC work in stages and measures each one: at rest, the processor at full work, the video card at full work and both together. It tells its real highest, whether the supply has room to spare and whether the cooling copes. A button stops it, and it stops by itself at the temperature you choose, even if you close the page.

![The result of the guided test on the PC where wattscope is made](docs/img/en/trial.webp)

### Tell me when it is done

For a render, a build or anything long that keeps the PC working. Turn it on in **Now** and close the page if you like: when the consumption drops and stays down, Windows tells you, and so does your phone if it has the page open, with how long it took and what it used. If you want, it then puts the PC to sleep. It knows it by the consumption, not by the program: if something else heavy goes on, it can take longer to notice.

### Always in sight

- **Next to the clock:** the icon shows the watts, and what today adds up to when you point at it.
- **Small window:** it stays over the others. It works in the window of wattscope, and in Chrome, Edge or Brave.
- **Full screen:** for a second monitor or an old phone.
- **OBS:** add a “Browser” source with `http://127.0.0.1:8787/#obs`, 900 × 90. The background is transparent, and **Your PC** has what it shows.
- **In the browser:** the same page is at `http://127.0.0.1:8787`, to keep it in a tab. If Windows does not have WebView2, which comes with Windows 11, wattscope opens there.

### As you like it

Four inks (the usual one, blueprint, sepia and high contrast), light and dark; bigger letters; colours for colour blindness; more or less relief, still or moving, and which sections show and in which order. Each browser keeps its own.

![The same page as a blueprint, coloured by power](docs/img/en/blueprint.webp)

### Warnings

In **Your PC** you choose the ones you want: high temperature, PC left on with nobody using it, more power at rest than what is usual in your PC, a budget for the month, a summary of each week and new versions of wattscope. Windows shows them even with the page closed, and so does your phone if it has it open.

## On your phone

In **Your PC**, *On your phone* turns on the access from a phone, which is off by default. Scan a code and you get a view made for the hand: first the watts, the cost and the temperatures, and the drawings when you open them. It uses around 2 MB per hour. From there you can only look, unless you let it handle the sessions or put the PC to sleep. They are two separate permissions, both off by default. If the PC turns off, goes to sleep or loses its power, the phone says so and when it was, instead of staying with the last figure.

![The page on a phone: the big figures first, and the PC in 3D when you open it](docs/img/en/phone.webp)

- **At home:** the phone has to be on the same wifi. The firewall of Windows blocks new programs, sometimes without a word: if that happens, the page says so and has a button to give it permission. It is the only thing that asks for administrator rights, once, and the permission is only for wattscope and for your network.
- **Away from home:** with [Tailscale](https://tailscale.com/download) on the PC and the phone, signed in to the same account. It is a service of another company, free for personal use, that joins them in a private network. No ports to open, and the PC is not published on the internet.

**All of it travels encrypted.** The key comes from the code on the screen and never goes over the network, so somebody in your wifi can see that the phone and the PC talk, but not what they say. What it does not prevent is that somebody who already controls your network, like the owner of the router, changes the page on its way to the phone: for that, on a network that is not yours, use Tailscale.

**Each device has a key of its own.** The code that you scan lets a single one in: then there is another code, and Windows tells you who came in. The page shows the ones that may come in and which ones are looking. The ones that came in with a version before 1.0 have to scan again. You can give each one a name, or remove it without touching the others.

**If you have several PCs**, you can see them all together: turn on the phone access in each one, copy its link, which works once, and paste it in **Your PC** → *Phone and screens*. You get the watts, the temperatures and what each one used today, and the sum.

## Open data

`http://127.0.0.1:8787/now.json` gives the latest reading to any program on the PC:

```json
{"time":1797976548,"watts":183.6,"outlet":[214.6,282.8],
 "cpu":{"watts":58.8,"measured":true,"celsius":57},
 "gpu":{"watts":121.2,"measured":true,"celsius":51},
 "ram":{"watts":3.6,"measured":true,"celsius":49},
 "today":{"wh":[1703.9,2063.1],"cost":[506.05,612.75]},
 "month":{"wh":[1936.6,2295.9],"cost":[575.18,681.88]},"currency":"ARS"}
```

| Field | What it is |
|---|---|
| `time` | When it was read, in Unix seconds |
| `watts` | What is measured: the smart plug if there is one, and otherwise the sum of the sensors |
| `outlet` | The least and the most that comes from the outlet |
| `cpu`, `gpu`, `ram` | Watts, whether they are measured or estimated (`measured`) and degrees. `null` means that it is not known |
| `today`, `month` | The least and the most at the outlet, in watt-hours, and their cost. Without a price, `cost` is `null` |

From PowerShell:

```powershell
(Invoke-RestMethod http://127.0.0.1:8787/now.json).watts
```

In **Rainmeter**, with WebParser:

```ini
[Watts]
Measure=WebParser
URL=http://127.0.0.1:8787/now.json
RegExp=(?siU)"watts":([\d.]+),
StringIndex=1
UpdateRate=2
```

From another device of the house, like **Home Assistant**, it comes in through the door of the phones. Turn it on in **Your PC**, and change the code that it shows (without the dashes), only once, for a key of its own:

```powershell
curl.exe -si -d "THE_CODE" http://192.168.0.10:8797/pair
```

The key is what follows `wattscope=` in the answer. It does not expire, and it only opens `now.json`. These programs cannot encrypt as the phone does, so that reading and its key travel in sight of your network. The list in **Your PC** shows it as “Another device”: give it a name there, or remove it.

```yaml
rest:
  - resource: http://192.168.0.10:8797/now.json
    headers:
      Cookie: wattscope=THE_KEY
    scan_interval: 10
    sensor:
      - name: "PC"
        value_template: "{{ value_json.watts }}"
        unit_of_measurement: "W"
        device_class: power
        state_class: measurement
```

The ones of PowerShell have been tried; the ones of Rainmeter and Home Assistant follow their documentation and have not been tried in those programs yet.

## Optional improvements

- **HWiNFO:** the welcome and **Your PC** → *Help* show how to set it up in four steps. With *Shared Memory Support* on it adds DDR5 memory, temperatures and RPM. The free version turns it off every 12 hours; the page tells you when it happens.
- **Power supply:** look yours up in **Your PC** among more than 11,000 models measured by the 80 PLUS laboratory. It makes the margin of the total smaller.
- **Fans:** the motherboard sees headers, not fans. If you have several in a chain, press **Build** on the drawing of the PC and put the ones of each header in their place. The estimate counts them all, and if you copy there what their label says (the amperes of the motor and of the lights), the margin gets smaller.
- **Monitor:** **Your PC** shows the one that is connected. With the watts of its specifications it is added to what comes from the outlet.
- **Smart plug:** measures the real total over the local network, without cloud or password. It was tested with a simulator, not yet with a real device.

## Privacy

- No accounts and no telemetry. The only thing that goes out to the internet is the notice of new versions, and only if you turn it on: once a day it asks GitHub which one is the latest, without sending anything about your PC. The new version is only downloaded if you press **Update**, and only installed if it is signed with the key of who maintains the project, which GitHub does not have.
- The page can only be opened from the same PC, unless you turn on the access from a phone. Then each device has its key, everything goes encrypted with it, and you can take it back at any time. Another program on your own PC could read those keys, which are in `phones.txt`: they do not go in the backups.
- The names of the programs are only kept if you turn it on, and phones do not see them, except for the one of a session that began by itself.
- The settings, the history, the sessions, the programs and the tests are text files in `%LOCALAPPDATA%\wattscope`. In **Your PC**, *Your data* backs them up, restores them or deletes them. The variable `WATTSCOPE_DATA` lets it use another folder.
- If wattscope fails, it writes down why there, in `errors.txt`: the date, the version and where in the code. It does not leave your PC, unless you copy the technical report.
- The window keeps in the same folder, in `window`, what any browser does: the look that you chose and copies of the page.
- To remove everything: untick *Start with Windows*, close it, and delete that folder and the program. If you gave it permission in the firewall, the rule is called `wattscope`.

## Where it works

| | Tested | Should work, not tested |
|---|---|---|
| Processor | Desktop AMD Ryzen; Intel Core i9-13980HX, by the report of somebody who has it | Other Intel and AMD that report their energy to Windows 11; the rest, estimated |
| Video card | NVIDIA (RTX 3090 and laptop RTX 4080) | Other NVIDIA; AMD, by its driver; Intel, with the limit filled in by hand |
| PC | Desktop | The total of a laptop, a mini PC or an all-in-one |
| Memory | DDR5 with HWiNFO | DDR4 and older, estimated |
| Smart plug | Simulator | Real Shelly and Tasmota |
| Phone | iPhone 14 with Safari, over wifi | Android; away from home, with Tailscale |

If you try it on another PC, tell it in an [issue](https://github.com/wolkowyski/wattscope/issues): that is how this table grows with real data.

## Reporting a problem

In **Your PC** → *Help*, the button *Copy technical report* puts together what your PC exposes, without serial numbers or personal data. Paste it in an [issue](https://github.com/wolkowyski/wattscope/issues). It is also useful if everything works on a PC other than the ones in [the tests](docs/RESEARCH.md).

## Development

With [Rust](https://rustup.rs) installed:

```powershell
cargo run --release
```

```powershell
cargo test
```

```powershell
node --test "web/*/*.test.js" web/page.test.js
```

```powershell
node --test web/browser.test.js
```

The ones of the page use Node, without packages. They check the sums of the history, that no part of the drawing goes through another one (in every case, board and cooling) and that everything is in both languages. The last one opens the demo in the Chrome or the Edge that you have, without a window, and checks that every page works without mistakes, fits from a phone to a big monitor and can be read with every ink.

`node scripts/pictures.js` takes the pictures of this file again, in both languages.

The list of supplies comes from the [official export of 80 PLUS](https://www.clearesult.com/80plus/certified-psus/all-certified-psus). To update it, download it and run `py scripts/psu_list.py <file>`.

`node demo/build.mjs target/demo` puts together the same page with some minutes recorded on the PC where it is made and a sample history, with nothing behind it: any file server shows it. The *Demo* workflow publishes it on GitHub Pages.

`packaging/winget.ps1 -Version 1.0.0` writes and validates the winget manifests of a version that is already published.

When a `v*` tag is pushed, GitHub builds the program, checks that it starts and prepares a draft with what `CHANGELOG.md` and `CHANGELOG.en.md` say about that version. It still has to be signed, and that publishes it:

```powershell
.\packaging\sign.ps1 -Version 1.0.0
```

### Who decides and what gets signed

GitHub Actions builds the program from the code of each tag, and the notes of each version have its SHA-256. [wolkowyski](https://github.com/wolkowyski), who maintains the project, reviews the changes, approves each version and signs it with a key that is only on their PC. That signature is what wattscope looks at before it updates itself. Windows does not know it: to stop the SmartScreen warning it takes a certificate from a company that Windows already trusts, and for now there is none.

- [CHANGELOG.en.md](CHANGELOG.en.md): what is new in each version.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it is made and why.
- [docs/RESEARCH.md](docs/RESEARCH.md): sources that were evaluated, measurements and what is still to be validated.

These three are in Spanish.

[MIT](LICENSE) license.
