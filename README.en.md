<div align="center">

<img src="docs/img/icons/wattscope.svg" width="88" height="88" alt="">

# wattscope

**How much electricity your PC uses right now:** what each part draws, how much energy it adds up to and what it costs.

<a href="https://github.com/wolkowyski/wattscope/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/en/download-dark.svg"><img src="docs/img/en/download-light.svg" alt="Download for Windows 11" height="44"></picture></a>
<a href="https://wolkowyski.github.io/wattscope/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/en/demo-dark.svg"><img src="docs/img/en/demo-light.svg" alt="Try the demo" height="44"></picture></a>

<a href="https://github.com/wolkowyski/wattscope/releases/latest"><img src="https://img.shields.io/github/v/release/wolkowyski/wattscope?style=flat-square&labelColor=18283a&color=2f7fd8&label=version" alt="Latest version"></a>
<a href="https://github.com/wolkowyski/wattscope/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/wolkowyski/wattscope/ci.yml?branch=main&style=flat-square&labelColor=18283a&label=tests" alt="Tests"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-66727d?style=flat-square&labelColor=18283a" alt="MIT license"></a>

[Español](README.md) | English

</div>

![The PC in 3D comes apart and goes back together, with the watts of each part](docs/img/en/parts.webp)

**What is measured and what is estimated never mix.** A part with a sensor shows its reading. A part without one shows a range with ≈ that comes from published data. Nothing is made up.

| Live | With a memory | Nothing to install |
|---|---|---|
| The watts of each part, every 1 to 10 seconds, in a diagram and in a PC in 3D that you can turn and take apart. | What each day, month and year used, which part explains it, what it cost and how to use less. | A file of 3.4 MB. No administrator rights, no drivers, no accounts, and nothing about your PC is sent anywhere. |

![The live diagram: from the outlet to the power supply, and from there to each part, with a solid line for what is measured and a dashed one for what is estimated](docs/img/en/flow.webp)

Everything you see here comes from [the demo](https://wolkowyski.github.io/wattscope/): readings recorded on the PC where wattscope is made, and a sample history.

## Install it

It needs 64-bit Windows 11. It does not ask for administrator rights or install drivers.

1. Download `wattscope.exe` from the [latest release](https://github.com/wolkowyski/wattscope/releases/latest) and keep it wherever you like. It is a single file, without an installer.
2. Open it. Windows does not know who makes it, so it may show a SmartScreen warning the first time.
3. Its window opens, and an icon with the current watts stays next to the clock. If you close the window, it goes on measuring. From the icon you can open it again, begin a session, choose whether it starts with Windows, and close it for good.
4. The first time, a welcome tells where each figure comes from, teaches how to set up HWiNFO and asks you, right there, what Windows does not know: the supply, the case and the price of electricity. All of it can be skipped.

To update, press **Update** when wattscope says that there is a new version, or look for it in **Your PC** → *Warnings*. It is only installed if it has the signature of wattscope. Opening the new file works too: it closes the old one and carries on with your settings and your history.

<details>
<summary><b>What the welcome looks like</b></summary>

![The welcome: what the PC uses at that moment, beside the drawing that comes apart later](docs/img/en/welcome.webp)

</details>

## Measured or estimated

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/en/sources-dark.svg"><img src="docs/img/en/sources-light.svg" alt="Where each reading comes from: the processor, the video card and DDR5 memory are measured; the disks, the fans, the motherboard and the power supply are estimated, and all of it gives a range at the outlet"></picture>

Each part uses the best source that your PC has. A solid line is a measurement and a dashed one, an estimate, here and in the whole program.

| Part | Power | Also |
|---|---|---|
| <img src="docs/img/icons/cpu.svg" width="20" height="20" align="top" alt="">&nbsp; **Processor** | Measured, and per core on the ones that report it; estimated by how much it works if the PC has no meter | Usage of each core, usage and clock of each thread; on Intel, which ones are fast and which efficient; temperatures with HWiNFO |
| <img src="docs/img/icons/gpu.svg" width="20" height="20" align="top" alt="">&nbsp; **NVIDIA video card** | Measured | Usage of each engine (3D, copy, video), dedicated and shared memory, temperature, fans, how far it is from its limit and what holds it back |
| <img src="docs/img/icons/gpu.svg" width="20" height="20" align="top" alt="">&nbsp; **AMD video card** | Measured by its driver, if it reports it | The same, except the limit |
| <img src="docs/img/icons/gpu.svg" width="20" height="20" align="top" alt="">&nbsp; **Integrated graphics** | Measured on Intel; on AMD, within the processor | How much they work and how much RAM they take |
| <img src="docs/img/icons/gpu.svg" width="20" height="20" align="top" alt="">&nbsp; **Video card of another brand** | Estimated, if you fill in the limit from its specifications | The same, except the limit |
| <img src="docs/img/icons/ram.svg" width="20" height="20" align="top" alt="">&nbsp; **RAM** | Measured with HWiNFO if it is DDR5. If it closes, what it had already measured; without it, estimated | How much there is in each module, if it can be known; watts and temperature of each one with HWiNFO |
| <img src="docs/img/icons/disks.svg" width="20" height="20" align="top" alt="">&nbsp; **Disks** | Estimated from what each NVMe declares and its activity | Activity, reads, writes and temperature |
| <img src="docs/img/icons/fans.svg" width="20" height="20" align="top" alt="">&nbsp; **Fans and pump** | Estimated by their speed, their lights and how many hang from each header | RPM with HWiNFO |
| <img src="docs/img/icons/board.svg" width="20" height="20" align="top" alt="">&nbsp; **Motherboard** | Estimated with published measurements, plus what the USB devices declare | Temperatures with HWiNFO |
| <img src="docs/img/icons/psu.svg" width="20" height="20" align="top" alt="">&nbsp; **Power supply** | Estimated: what it loses as heat | Efficiency, and its curve by load |
| <img src="docs/img/icons/monitor.svg" width="20" height="20" align="top" alt="">&nbsp; **Monitor** | Estimated with the watts of its specifications, if you fill them in | Windows tells which one it is and whether it is off |
| <img src="docs/img/icons/monitor.svg" width="20" height="20" align="top" alt="">&nbsp; **Laptop** | Unplugged, measured: what the battery delivers. Plugged in, estimated with what it learned from it | How much charge is left, how fast it charges and what the charger loses |
| <img src="docs/img/icons/outlet.svg" width="20" height="20" align="top" alt="">&nbsp; **Total at the outlet** | Measured with a smart plug; otherwise estimated | Cost, history, sessions and the highest reading of each part |

**Your PC** → *Measuring* tells what measures each figure or how it is estimated, its margin and what would make it better. What wattscope itself uses is there too: some 24 MB of memory, and some 350 more while its window is open.

<details>
<summary><b>To make it measure better</b></summary>

- **HWiNFO:** the welcome and **Your PC** → *Help* show how to set it up in four steps. With *Shared Memory Support* on it adds DDR5 memory, temperatures and RPM. The free version turns it off every 12 hours; the page tells you when it happens.
- **Power supply:** look yours up in **Your PC** among more than 11,000 models measured by the 80 PLUS laboratory. It makes the margin of the total smaller.
- **Fans:** the motherboard sees headers, not fans. If you have several in a chain, press **Build** on the drawing of the PC and put the ones of each header in their place. The estimate counts them all, and if you copy there what their label says (the amperes of the motor and of the lights), the margin gets smaller.
- **Monitor:** **Your PC** shows the one that is connected. With the watts of its specifications it is added to what comes from the outlet.
- **Smart plug:** measures the real total over the local network, without cloud or password. It was tested with a simulator, not yet with a real device.

</details>

## A look around

| Each part from the inside | What each day used |
|---|---|
| <img src="docs/img/en/part.webp" width="400" alt="The video card opens: the chip, its memory and the coils, with the power limit to try beside it"> | <img src="docs/img/en/history.webp" width="400" alt="The history of a month, with sample data: what each part used every day and what it cost"> |
| It leaves the rest, turns and opens, and beside it there is something to try with its figures of that moment. | With what is measured and what is estimated kept apart, what it cost and how the month will end. |

The page has three parts: **Now**, with the live consumption; **History**, with what each day, week, month and year used; and **Your PC**, with the settings in groups and a search. Open each subject to see it.

<details>
<summary><b>The PC in 3D: build it like yours, the air and how each part works</b></summary>

The PC is shown in 3D: you can turn it, take it apart and colour it by power, temperature or usage. The **Real** view has studio lights, and the screen of the cooler shows the temperature of the processor. The relief behind it shows the same: the higher the hill, the more that part uses. When the power of a part jumps, a pulse runs along its cable and the part lights up.

The parts are yours. What Windows does not report is chosen with **Build**: the case (mid tower, full tower, fish tank or small), the size of the motherboard, the cooler, the thickness and position of the video card, the lights, and where each fan goes and which way it blows. If you type the model of the case, the drawing takes its shape and, for 74 of the best known ones, the measurements that its maker gives. You can fill in the length of the video card too.

![Building the PC: the case, the cooler and the fans of each header, with the free places in sight](docs/img/en/build.webp)

**Air** draws where it goes, **Desk** puts your monitors beside it and **Photo** saves the PC as an image. Laptops, mini PCs and all-in-ones have a drawing of their own.

![The air of the PC: it comes in at the sides and the bottom, warms up and goes out at the top and the rear](docs/img/air.webp)

**Each part can be seen on its own.** Choose one and the rest goes away: it stays alone to be turned and opened, with the names of what it has inside. Beside it there is something to try, like lowering the voltage of the processor or the limit of the video card, and the physics that explains it with the figures of that moment. The inside is the one of a typical one, not a photo of yours.

Below it, **How it works, step by step** tells it in four steps that move: what the processor does with each instruction, how the video card makes a picture out of triangles, or how the supply turns the 220 V of the outlet into 12.

![How a supply works, in four steps: rectify, store, transform and smooth](docs/img/en/how.webp)

**The card** puts together, in a picture to send, the parts of your PC, what it measures at rest, on average and at its highest, and what it uses in a month.

![The card of the PC: its parts, what it measures at rest, on average and at its highest, and what it uses in a month](docs/img/en/card.webp)

</details>

<details>
<summary><b>The history, and a day up close</b></summary>

The live chart goes from the last 5 minutes to the last 24 hours, with the temperatures below, and dragging over it tells what that while used. The sensors are read every 1 to 10 seconds, as you choose. The page and the icon are in Spanish and in English, and the cost is worked out in the currency you choose.

The history keeps what is measured apart from what is estimated at the outlet, and shows the cost of both. It also tells which part of the PC used it, at what hours you use it most, how long it was on with nobody using it, how the month will end and what all of that is equal to. If the price of electricity changes, what came before keeps the one it had. Any period can be printed or downloaded for Excel.

**The day up close** shows how any day of the history went, every 5 minutes: the watts of each part, the temperatures and the whiles when the PC was off or nobody was measuring.

![A day up close, with sample data: the watts of each part, the temperatures below and the hours when it was off](docs/img/en/day.webp)

If your bill charges by the hour or in steps, so does the price here. On a laptop that is plugged in, the total is estimated with what the battery taught while you used it unplugged: ten minutes are enough.

</details>

<details>
<summary><b>How to use less, and your PC in the bill</b></summary>

**How to use less** puts together what your PC used for nothing in the last 30 days, with what would save you the most first: putting it to sleep when it is left alone, closing what works in the background, a limit for the video card, moving hours to a cheaper rate. Each piece of advice comes from your history and tells how it was worked out; if there is nothing to save, it says so too. wattscope changes nothing by itself.

![How to use less, with sample data: what to do, and how much each thing would save in a month](docs/img/en/less.webp)

**If it slept by itself** tells how much you would save in a month if Windows put the PC to sleep when you leave it on without using it, from the times when it really happened. And **Your PC in the bill** shows which share of the last one is the PC: just copy its days and its kWh.

![How much would be saved if the PC went to sleep by itself, with sample data](docs/img/en/asleep.webp)

</details>

<details>
<summary><b>What changed, and whether it was worth it</b></summary>

**What changed** compares each period with the one before: whether it was on for longer or it worked harder, and which part explains it. **When you use it** shows each day as a strip, with more ink in the hours that used the most, and the times it slept and the power cuts. Beside it, the hours of your usual week that use the most. The strips come from the log of Windows, so they include weeks before wattscope was installed.

![What changed against the month before and when the PC was on, with sample data](docs/img/en/when.webp)

**Before and after** is the notebook of your PC, and tells whether each change was worth it. Write down “Changed the thermal paste”, and wattscope puts the days before it beside the ones after: consumption, cost, hours on and temperatures. These are compared **with the same work** too, only with the hours when the part used almost the same watts, so that playing more does not look like running hotter. The same figures put any two periods side by side.

![Before and after changing the thermal paste, with sample data: the processor ran cooler with the same work](docs/img/en/before.webp)

</details>

<details>
<summary><b>Try another card or processor before you buy it</b></summary>

**What if I put this in?** tries another video card, another processor, more disks or one more monitor before you buy them: it says whether your supply can stand it, with how much to spare, and what it would add to the bill with your hours of use.

![An RTX 5090 in the place of the card of now: the supply has room to spare, and what it would add in a month](docs/img/en/whatif.webp)

</details>

<details>
<summary><b>Which program used it, and the sessions</b></summary>

If you turn it on, wattscope estimates how much each program made the CPU and the GPU use, in front or behind: how long it worked, average, highest, energy and cost. No sensor measures the watts of a program, so they always come with ≈. Apart from that it shows what the whole PC used while each one was the window in use, which is measured. **Now** tells who makes it work at that moment. It is off by default: it only keeps the name of the program, never the title of its window, and it does not leave your PC.

![What each program used, with sample data](docs/img/en/programs.webp)

With it, a **session** can begin by itself when a game opens and end when it closes. You can also start them by hand, and two sessions are compared part by part: for example, the same game before and after changing its graphics settings.

</details>

<details>
<summary><b>Guided test, and tell me when it is done</b></summary>

In **Your PC**, the test makes the PC work in stages and measures each one: at rest, the processor at full work, the video card at full work and both together. It tells its real highest, whether the supply has room to spare and whether the cooling copes. A button stops it, and it stops by itself at the temperature you choose, even if you close the page.

![The result of the guided test on the PC where wattscope is made](docs/img/en/trial.webp)

**Tell me when it is done** is for a render, a build or anything long that keeps the PC working. Turn it on in **Now** and close the page if you like: when the consumption drops and stays down, Windows tells you, and so does your phone if it has the page open, with how long it took and what it used. If you want, it then puts the PC to sleep. It knows it by the consumption, not by the program: if something else heavy goes on, it can take longer to notice.

</details>

<details>
<summary><b>Always in sight: next to the clock, on another screen or in OBS</b></summary>

- **Next to the clock:** the icon shows the watts, and what today adds up to when you point at it.
- **Small window:** it stays over the others. It works in the window of wattscope, and in Chrome, Edge or Brave.
- **Full screen:** for a second monitor or an old phone.
- **OBS:** add a “Browser” source with `http://127.0.0.1:8787/#obs`, 900 × 90. The background is transparent, and **Your PC** has what it shows.
- **In the browser:** the same page is at `http://127.0.0.1:8787`, to keep it in a tab. If Windows does not have WebView2, which comes with Windows 11, wattscope opens there.

</details>

<details>
<summary><b>As you like it, and the warnings</b></summary>

Four inks (the usual one, blueprint, sepia and high contrast), light and dark; bigger letters; colours for colour blindness; more or less relief, still or moving, and which sections show and in which order. Each browser keeps its own.

![The same page as a blueprint, coloured by power](docs/img/en/blueprint.webp)

**Warnings.** In **Your PC** you choose the ones you want: high temperature, PC left on with nobody using it, more power at rest than what is usual in your PC, a budget for the month, a summary of each week and new versions of wattscope. Windows shows them even with the page closed, and so does your phone if it has it open.

![Your PC: the search, the menu with how each group is and, in Measuring, how good each figure is](docs/img/en/settings.webp)

</details>

## On your phone

In **Your PC**, *On your phone* turns on the access from a phone, which is off by default. Scan a code and you get a view made for the hand: first the watts, the cost and the temperatures, and the drawings when you open them. It uses around 2 MB per hour. From there you can only look, unless you let it handle the sessions or put the PC to sleep. They are two separate permissions, both off by default. If the PC turns off, goes to sleep or loses its power, the phone says so and when it was, instead of staying with the last figure.

![The page on a phone: the big figures first, and the PC in 3D when you open it](docs/img/en/phone.webp)

- **At home:** the phone has to be on the same wifi. The firewall of Windows blocks new programs, sometimes without a word: if that happens, the page says so and has a button to give it permission. It is the only thing that asks for administrator rights, once, and the permission is only for wattscope and for your network.
- **Away from home:** with [Tailscale](https://tailscale.com/download) on the PC and the phone, signed in to the same account. It is a service of another company, free for personal use, that joins them in a private network. No ports to open, and the PC is not published on the internet.

**All of it travels encrypted.** The key comes from the code on the screen and never goes over the network.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/en/sealed-dark.svg"><img src="docs/img/en/sealed-light.svg" alt="How a phone gets in: it scans an invitation that works once, uses it to ask for a key of its own, and from there everything travels encrypted with it"></picture>

Somebody in your wifi can see that the phone and the PC talk, but not what they say. What it does not prevent is that somebody who already controls your network, like the owner of the router, changes the page on its way to the phone: for that, on a network that is not yours, use Tailscale.

<details>
<summary><b>Each device with its key, and several PCs together</b></summary>

**Each device has a key of its own.** The code that you scan lets a single one in: then there is another code, and Windows tells you who came in. The page shows the ones that may come in and which ones are looking. The ones that came in with a version before 1.0 have to scan again. You can give each one a name, or remove it without touching the others.

**If you have several PCs**, you can see them all together: turn on the phone access in each one, copy its link, which works once, and paste it in **Your PC** → *Phone and screens*. You get the watts, the temperatures and what each one used today, and the sum.

</details>

## Privacy and security

- No accounts and no telemetry. The only thing that goes out to the internet is the notice of new versions, and only if you turn it on: once a day it asks GitHub which one is the latest, without sending anything about your PC. The new version is only downloaded if you press **Update**, and only installed if it is signed with the key of who maintains the project, which GitHub does not have.
- The page can only be opened from the same PC, unless you turn on the access from a phone. Then each device has its key, everything goes encrypted with it, and you can take it back at any time. Another program on your own PC could read those keys, which are in `phones.txt`: they do not go in the backups.
- The names of the programs are only kept if you turn it on, and phones do not see them, except for the one of a session that began by itself.
- The settings, the history, the sessions, the programs and the tests are text files in `%LOCALAPPDATA%\wattscope`. In **Your PC**, *Your data* backs them up, restores them or deletes them. The variable `WATTSCOPE_DATA` lets it use another folder.
- If wattscope fails, it writes down why there, in `errors.txt`: the date, the version and where in the code. It does not leave your PC, unless you copy the technical report.
- The window keeps in the same folder, in `window`, what any browser does: the look that you chose and copies of the page.
- To remove everything: untick *Start with Windows*, close it, and delete that folder and the program. If you gave it permission in the firewall, the rule is called `wattscope`.

**How each version gets to you.** GitHub Actions builds the program from the code of each tag, and the notes of each version have its SHA-256. [wolkowyski](https://github.com/wolkowyski), who maintains the project, reviews the changes, approves each version and signs it with a key that is only on their PC.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/en/release-dark.svg"><img src="docs/img/en/release-light.svg" alt="How a version gets to your PC: from the code to GitHub, which builds it; it is signed on another PC, and yours checks that signature before it updates"></picture>

That signature is what wattscope looks at before it updates itself. Windows does not know it: to stop the SmartScreen warning it takes a certificate from a company that Windows already trusts, and for now there is none.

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

## For other programs

wattscope gives the latest reading in JSON to Rainmeter, to Home Assistant, to a script or to anything you like:

```powershell
(Invoke-RestMethod http://127.0.0.1:8787/now.json).watts
```

[docs/OPEN-DATA.en.md](docs/OPEN-DATA.en.md) has the fields and how to read them from each program, also from another device of the house.

## Reporting a problem

In **Your PC** → *Help*, the button *Copy technical report* puts together what your PC exposes, without serial numbers or personal data. Paste it in an [issue](https://github.com/wolkowyski/wattscope/issues). It is also useful if everything works on a PC other than the ones in [the tests](docs/RESEARCH.md).

## More

- [CHANGELOG.en.md](CHANGELOG.en.md): what is new in each version.
- [docs/DEVELOPMENT.en.md](docs/DEVELOPMENT.en.md): how to build it, test it and publish a version.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it is made and why, in Spanish.
- [docs/RESEARCH.md](docs/RESEARCH.md): sources that were evaluated, measurements and what is still to be validated, in Spanish.

[MIT](LICENSE) license.
