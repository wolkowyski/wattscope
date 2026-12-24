# What is new

The latest one goes first. Every version can be downloaded from [Releases](https://github.com/wolkowyski/wattscope/releases). [En español](CHANGELOG.md).

## 1.0.1

The figures of a PC at rest, more complete and more honest.

- **The efficiency of the supply, with all of its margin.** The range that it showed was narrower than what can be told for sure. What it loses and the total were right already.
- **USB devices count.** The keyboard, the mouse, the camera and the rest of what the PC feeds are added to the motherboard. None of them measures what it uses, but each one declares the most that it can use: the range comes from there.
- **The RAM is remembered.** If HWiNFO is closed or its 12 hours run out, wattscope uses what it already measured in your memory, and not a range for anybody's. If you change the modules, it begins again.

## 1.0.0

A program with a window of its own, and everything that leaves your PC, encrypted or signed. It also brings what is in 0.16.0, which was not published on its own.

- **A window of its own.** wattscope opens like any program, with no browser and no addresses in sight. It remembers where you left it, its bar takes the colour of the page and, if you close it, it goes on measuring next to the clock. Whoever prefers the browser has the same page at `http://127.0.0.1:8787`.
- **What your phone sees travels encrypted,** in the wifi of your house too. The key comes from the code on the screen and never goes over the network. That is why **it has to be scanned again**, only once, on each phone and on the other PCs. Home Assistant and other programs go on reading `now.json`, and nothing but that.
- **Updates are signed.** From this version on, wattscope only installs what is signed with a key that GitHub does not have: even if somebody got in there, they could not send you something else.
- **The 3D, with more detail.** The video card, the processor, the RAM, the SSD, the supply and the motherboard have many more pieces, with brushed metal, plastic, silicon and circuits that can be told apart, and shade in the corners. When you open a part, its pieces come out one by one.
- **How it works, step by step.** Below each part, four steps that move: what the processor does with each instruction, how the video card makes a picture, how an SSD keeps things, how 12 V come out of a 220 V outlet.
- **How to use less,** in the History. It puts together what your PC used for nothing in 30 days, with what would save you the most first: putting it to sleep when it is left alone, closing what works in the background, a limit for the video card or moving hours to a cheaper rate. If there is nothing to save, it says so.
- **The door of the phones stands more.** A device that sent its request one letter at a time could keep a place for hours; now it has 5 seconds.
- **The programs that draw with WebView2** show with their own name in “Who makes it work right now”, instead of “Microsoft Edge WebView2”.
- Inside, the code is in folders by topic, and what was not used is gone.

## 0.16.0

Everything can be understood at a glance, and each part of the PC can be opened.

- **Each part, on its own.** Choose one and the camera goes to it while the rest goes away. You turn it, open it and see what it has inside, with the names. Beside it there is something to try: lowering the voltage of the processor, the limit of the video card, the speed of a fan. And the physics behind it, with the figures of that moment. The inside is a typical one, not a photo of yours. Each one has its own address, and the back button of the browser returns.
- **What if I put this in?,** in Your PC. Choose another card, another processor, disks or a monitor, and it says whether your supply can stand it, with how much to spare, and what it would add in a month with your hours of use. The watts are the ones that NVIDIA, AMD and Intel declare.
- **The welcome follows your hand.** The PC puts itself together when you come in, and then the camera goes with the scroll. Below the watts there is the last hour. The supply, the price of electricity and the case are answered right there, and the steps of HWiNFO fold themselves if you already have it working.
- **The charts say what they show.** The bars of the History begin with a sentence with your own figures and mark the highest one. In “Power over time”, the gaps say why they are empty: off, asleep or not measured.
- **When you use it, with what it used.** Each hour that it was on has more ink the more it used, and pressing a day opens it up close. The usual week says how many days of history it was made with.
- **The notebook of your PC,** in Before and after. Each change tells which kind it was, how long ago and what it achieved. And it tells you when the last cleaning was.
- **The plate with its drawing,** in Your PC. If you filled in the model of the case, it has its measures.
- **The figures agree.** The fans are as many everywhere, with one for each header and the pump apart. The total of a period is the sum of its parts. Estimates no longer have decimals, and the power cuts tell the day.
- **Orange is only the video card.** The warnings have a colour of their own.

## 0.15.0

Any day up close, how much you could save, and updating with a button.

- **The day up close,** in the History. Choose any day and see how it went: watts and temperatures every 5 minutes, with its highest moment marked. The whiles when the PC was off, or when nobody was measuring, say so. Drag over the chart to know what that while used.
- **If it slept by itself:** how much you would save in a month if Windows put the PC to sleep after 10, 15, 30 or 60 minutes. It comes from the times when yours was really left on by itself. It tells what Windows does today and opens its settings, but it changes nothing.
- **Your PC in the bill:** fill in the days and the kWh of your last bill to see which share is the PC. With the total, it also works out what each kWh cost you with everything included.
- **Updating with a button.** When there is a new version, wattscope downloads it, checks that it is the one that was published, puts it in the place of the old one and opens again. It does so only when you press the button, and if something fails you keep the one you had.
- **What is new, in English too:** in this file and on the page of each version.
- The hours that are whole no longer say “0 min”.

## 0.14.1

Fixes for what came up while going over the whole program.

- **If something fails inside, it opens again by itself.** Before, it closed without a word and left no trace. Now it tells you, it loses 5 minutes of the history at most, and the reason is written down for the technical report.
- **The video card comes back by itself** if it stopped answering, as can happen when the NVIDIA driver is updated with wattscope open. Before, you had to close it and open it.
- **A code that nobody used no longer stays as a key.** If you turned the phone on and closed wattscope before scanning, that code still worked the next time, and the list said “Came in with the former key” even if nobody had. If you see it and you never used a version before 0.14, remove it.
- **The last time of each device is the real one.** Another PC, Home Assistant or a tablet that leaves the page open showed the date when they came in, and they were the first ones to leave the list when it filled up.
- **The settings can take more.** One that wattscope does not understand, like one of a newer version, no longer deletes the rest. And a power cut while it saves leaves the former file whole: this goes for the settings, the sessions, the flags, the tests and the phones.
- **What comes cut short is refused** instead of being half saved.
- **The drawing no longer gets stuck** if wattscope takes the PC for a laptop, a mini PC or an all-in-one while you were in “Build” or had “Air” on.
- **The new laptop processors** that nothing measures are estimated with their own watts and not with the ones of a desktop: Ryzen AI, Ryzen 200 and Core Ultra 300.
- **On the phone,** the name, the watts, the language and the theme take a single line, and the boxes and the buttons of the sessions are taller for the finger.
- **What is estimated has its ≈ under the chart too,** the only place where it was missing. And a laptop on its battery no longer shows it in the average, because there it is measured.
- **If the clock of Windows goes back,** it can no longer give a warning of temperature, or of a PC left on, that does not belong.

## 0.14.0

Each phone with its own key, and the drawing with the measurements of your case.

- **One key for each device.** The code that you scan lets a single phone in: after that another one shows up, and Windows tells you who came in. Your PC → Phone and screens has the list of the ones that can. Give each one a name, or remove it without touching the others.
- **No need to scan again.** The phones that already came in still do, and each one gets its own key the next time it opens the page. So do the other PCs.
- **The case with its real measurements.** In Build, 74 known models bring the depth, height and width that their maker gives, and the drawing adapts: how high the motherboard goes and how many fans fit on each side.
- **The length of the video card** can be filled in, in millimetres. The ones that NVIDIA sells bring it already.
- In fish tank cases, the fans of the side sink in and the video card goes in front of them, as in the real ones.
- For Home Assistant and other programs, the code is exchanged for a key of their own: the README tells how. The ones that already worked do not change.
- A new flag on the history is compared as soon as it is written down. Before, the former one sometimes stayed in sight.
- The README is complete in English, with its own pictures.
- Inside, the page tests itself in a real browser before each version.

## 0.13.0

To know whether a change helped, and how much to trust each figure.

- **Before and after,** in the History. Write down when you changed something in the PC, like the thermal paste or the video card, and wattscope puts the days before it beside the ones after: consumption, cost, hours on and temperatures. The flag stays on the chart, and pressing it shows the comparison.
- **Temperatures are compared with the same work:** only the hours when the part used almost the same watts count. That way, playing more is not mistaken for running hotter.
- **Any two periods,** in the same place: the last 7 days with the ones before, this month with the last one or with the one of last year, or the dates that you choose.
- **How good each figure is,** in Your PC → Measuring: what measures it or how it is estimated, how long ago it was read, its margin, why, and what would make it better. The top says which share of the total is measured and where the biggest doubt is.
- **A search in Your PC.** It finds any setting or question of the help by its name or by what it says. The `/` key opens it too.
- **What wattscope itself uses:** how much processor, how much memory and how much it writes to the disk, as counted by Windows.
- The flags go in the backup and in the file for Excel. The phone sees them but does not change them.
- On the phone, the comparisons fit whole without sliding the table sideways.

## 0.12.0

The PC of the drawing, almost like in a photo.

- **The Real view has studio lighting.** The LEDs glow, tint what is near and cast shadows; metal, plastic and glass reflect differently, and the corners are darker. The floor has a square every 10 cm, to get an idea of the size.
- **Parts with more detail:** the video card with its fans, its fins and its back plate; the motherboard with heatsinks, coils and the chipset; the memory, the fans, the cooler, the pump and the mesh panels of the case.
- **The screen of the cooler shows the temperature of your processor** at that moment. If nothing measures it, it stays empty.
- The views of consumption, temperature and usage are still like a blueprint, with the new parts.
- **Detail of the drawing,** in Your PC → How it looks: automatic, full or light. Automatic goes down by itself if the video card cannot keep up.
- The photos and the card of the PC come out with the same light.

## 0.11.1

The most useful first, and everything a little easier to read.

- **Who makes it work right now** goes under the diagram, with the four programs that add the most.
- **When you use it** puts together the hours when it was on and the map of a usual week.
- The lists lie on paper, so the lines of the relief no longer cross the letters.
- The figures of the cores, the engines and the fans of the diagram are bigger.
- With the window on half of the screen, the watts of each part were cut off. Now the diagram stands up and fits whole.

## 0.11.0

The total on laptops, mini PCs and PCs without a meter too, a notice when the PC is done with what it is doing, and what changed from one period to another.

**When the PC turns off**
- The phone and the open screens tell what happened and when: whether it turned off, went to sleep, signed out or wattscope was closed. Before, the last reading stayed on the screen as if it were still live.
- With a power cut, or without wifi, no notice arrives, so the page works it out by itself in about 15 seconds.
- The figures of that moment become a dash, the bars empty and the PC of the drawing turns off. What was used during the day, the month and the history stay in sight.
- It connects again by itself when the PC comes back. If it is asleep, it waits until you press “Try again”, because calling it could wake it up.

**Laptops**
- Plugged in, they have a total too. wattscope learns from the battery how much the screen, the board and the rest use while it is unplugged: ten minutes are enough. Until then it shows a range that is good for any of them.
- You see how fast the battery charges and how much is lost in the charger.
- If the video card has nothing to do, wattscope stops asking it so that Windows can turn it off. When it is off, it says so.
- **Intel processors with fast and efficient cores:** each one with its name and its threads, on the drawing too.
- **Integrated graphics:** how much they work, how much RAM they take and, on Intel, their watts.

**PCs without a meter, mini PCs and all-in-ones**
- If nothing measures the processor, as in an old PC or with Windows 10, it is estimated by how much it works. With its TDP, which is filled in on Your PC, the margin gets smaller.
- Mini PCs and all-in-ones have their own drawing and their own ranges. The kind of PC is detected by itself and can be corrected in Your PC.

**PC in 3D**
- **It turns on like a PC:** first the board, then the processor, the memory, the video card and the fans one by one. It happens when the page opens and when the PC comes back.
- **Desk:** your monitors beside the PC, with their name and the watts of that moment on the screen, and the keyboard and the mouse.
- **Model of the case:** type yours and the drawing takes its shape. It knows about 85, and the name stays on the sheet of the PC.

**New things it does**
- **“Tell me when it is done”:** for a render or a build. When the consumption goes down and stays there, it tells you on Windows and on the phone how long it took and what it used. If you want, it then puts the PC to sleep.
- **When it was on:** each day as a strip, with the sleeps and the power cuts. It comes from the log of Windows, so it also shows the weeks before wattscope was installed.
- **What changed:** each period against the one before: whether it was on for longer or worked harder, which part explains it and which was the highest day.
- **Summary of the week:** a notice on Mondays. It comes turned off, and it is turned on in Warnings.
- **Price by the hour:** bands with another price, also only from Monday to Friday. If your bill charges by steps, the page tells you which one the PC pays.
- **Putting the PC to sleep from the phone.** It comes turned off, and it is allowed apart from the sessions.
- **All of your PCs together:** on each one, turn the phone on and copy the link. You see the watts, the temperatures and what each one used, and the sum.

**Clearer and more comfortable**
- The details of each part go in columns, and the buttons of the drawing keep apart what is done from how it is seen.
- Long texts no longer cross the whole screen, and the small links are easier to press, above all with a finger.

**HWiNFO**
- If it is open and does not share its data, the page tells what to check. There is no need to restart wattscope.
- The technical report tells in which state it was found and which watts it gives.

**On more PCs**
- The memory of many Intel PCs showed as “0 W, measured”. Now it is estimated.
- The integrated graphics of a Ryzen are no longer taken for a video card when the BIOS gives them 2 GB or more. On those PCs the total was missing.
- Video cards with 1 GB show up. Before, it took 1.5 GB.
- On Intel laptops with the RAID driver, NVMe drives no longer show as SATA SSDs.
- The eMMC memory of small laptops and the SD cards are called by their name. Before, they said USB.
- With three or more video cards, or more than 1,000 W, the wires and the figures of the diagram no longer step on each other.
- The technical report tells more about the PC, to be able to adjust what is missing.

## 0.10.0

The PC in 3D closer to yours, and the colour views with the same finish as the real one.

**PC in 3D**
- **Consumption, temperature and usage:** each part glows with the colour of its figure, with contour lines that get closer as it goes up, and it tints the ones beside it. Each view has its colours, and the scale marks where each part is.
- **Video card:** choose whether it has one, two or three fans and which lights it has. Automatic uses what is most common for its factory limit.
- In fish tank cases, the supply goes behind the motherboard, with its cables. Before, it showed up behind the radiator.
- The USB sticks are plugged in, each one in its port.
- The lights are reflected on the table.

**Top bar**
- The language and the theme are now two small buttons. Light, dark or like Windows can also be chosen in How it looks.
- The change of theme is animated from the button. Before, the animation could not be seen.

**Welcome**
- Each stop has its own card, with an icon, a colour and the figure of your PC in big letters, and all of them hang from a cable.
- The logo of HWiNFO shows up as soon as it is on the PC: it is read from your own copy.

**What it measures**
- Who made the video card, and whether its limit changed from the factory one.

## 0.9.0

The first time it is opened, wattscope now introduces itself. And each figure gets closer to what happens in your PC.

**Welcome**
- The first time, a page opens that shows how much your PC uses at that moment and takes it apart while it tells where each figure comes from: what Windows measures, what the driver measures, what HWiNFO adds and what is estimated.
- It brings a tutorial in four steps to set up HWiNFO, which finds out by itself whether it already works, the first settings and the code for the phone.
- It does not show up again unless you ask for it. It stays in Help and when you press the name of wattscope.

**Your PC**
- Sorted in eight groups that are seen one at a time, and the menu says how each one is. Each setting has its line and saves itself.
- Measuring shows which source answers on your PC and which does not.

**What it measures**
- **Cores:** each one fills up by how much it works, from 0 to 100 %. Before, it was compared with the one that used the most at that moment, and all of them looked full even if the PC was almost free.
- **Programs:** the first thing you see is what each one used, with its highest and how long it worked, whether in front or behind. Now shows who makes the PC work at that moment. What the whole PC used while you had it in front is still there, in its own view.
- **RAM:** how much there is in each module, with the NUMA nodes if your BIOS keeps them apart.
- **Video card:** how much is left until its limit, and whether the temperature or the consumption holds it back.
- **Monitor:** Windows says which one it is, you fill in its watts and they are added to what comes from the outlet.
- **Fans:** the lights are worked out from their colour, and with what the label of yours says the margin gets even smaller.
- **AMD cards:** the watts that their driver gives. Not tried on a real card yet.
- **Laptops:** unplugged, the total is what the battery gives. Not tried on a real one either.

**How it looks**
- The relief of the background has more lines, like a map, and moves smoothly. How it looks lets you choose how much: still, saving, smooth or highest.
- The air of the PC in 3D swirls as it leaves each fan, with soft trails and dust.
- The fans of the diagram have the shape of a fan.

**Fixes**
- Two pages open at once no longer undo the settings of each other.
- The lines of the PC in 3D cross less.

**Demo**
- wattscope can be [seen in the browser](https://wolkowyski.github.io/wattscope/) with recorded readings, without installing anything.

## 0.8.0

More ways to see the consumption: on the clock of Windows, in a window of its own, on a stream, on the phone and on a card to send.

**Guided test**
- It makes the PC work by stages (at rest, processor, video card and both of them) and measures each one: the real highest, whether the supply has room to spare and whether the cooling is enough.
- It stops with a button, and by itself at the temperature that you choose, even if you close the page.
- The latest twenty are kept, to compare before and after a change.

**Always in sight**
- The watts on the icon next to the clock, with what the day has used and the sessions in its menu.
- A small window that stays over the others, and full screen for another monitor.
- A transparent view for OBS, and the current reading as JSON for other programs.
- It can open in its own window, without tabs or an address bar.

**The PC in 3D**
- Where the air goes, by the direction and the RPM of each fan.
- The camera comes closer to the part that you choose, and a photo mode saves it or copies it.
- To build: small case, video card of 2 to 4 slots and standing, light strips and a colour for each header.
- When the consumption of a part goes up, a pulse runs along its cable and the part lights up.

**The card of your PC**
- An image with its parts, what it measures at rest, on average and at full load, and what it uses in a month.

**To your taste**
- Four inks: the usual one, blueprint, sepia and high contrast. Bigger letters, a softer or stronger relief, and colours that can be told apart with any kind of colour blindness.
- The sections of Now and History can be sorted and hidden.

**Phone**
- A view of its own: first the watts, the cost and the temperatures; the drawings open when they are pressed. It uses about 1 MB an hour, a fifth of what it did.
- If you allow it, it starts, ends and names sessions.
- Before turning it on it says what is encrypted and what is not, and it shows which devices are looking.

**To begin**
- A guide in four steps takes you to the first settings.
- A notice of new versions, off until you turn it on. It is the only thing that goes out to the internet.

**Fixes**
- A backup of somebody who never used the programs or the sessions can now be restored. The ones that you made with 0.7 work too.
- The chosen option no longer covers the name of the one beside it.

## 0.7.0

The version of the history: what the PC used, when, with which program and how much it cost.

**Three pages**
- **Now**, with the live consumption; **History**, with what already happened; and **Your PC**, with the settings. Going from one to another does not cut the connection or load anything again.

**History**
- Day, week, month and year, with what each part took, its cost and the temperatures. Everything on the page is from the chosen period.
- A comparison with the period before, how the month will end, at what hours you use it the most and how long it was on with nobody using it.
- What it is equal to in lamps, fridges, air conditioning and CO₂, with its sources in sight.
- It can be printed, saved as a PDF or downloaded for Excel.
- The total of the outlet is kept as an estimated range, apart from what is measured.
- The price of electricity has a date: when it changes, what was used before keeps the one it had.

**Programs** (off until you turn it on)
- Hours, average, highest, energy and cost of the whole PC while you used each game or program.
- Apart, and always with ≈, how much each one made the CPU and the GPU use.
- The chart marks below which program was in use.
- Only the name of the program is kept, on your PC. The phone does not see them.

**Sessions**
- All of them are kept, and they go on even after a power cut.
- They can start by themselves when a game opens and end when it closes.
- They are compared in pairs, part by part.

**Warnings** (the ones that you choose)
- High temperature, a PC on without use, a rest that is higher than usual and the budget of the month. Windows shows them even with the page closed, and so does the phone with the page open.

**Chart**
- It adds the temperatures of the CPU and the GPU, and dragging over it tells what that while used.

**Your data**
- A backup in a single file, to restore it on the same PC or on another one, and a button to delete what was measured.

**Fixes**
- The energy of the GPU also counts what happens between two readings.
- The days end at midnight in the countries that are half an hour apart, like India.
- The lines of the drawing in 3D no longer cross.
