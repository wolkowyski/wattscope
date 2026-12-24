# Open data

*[Español](OPEN-DATA.md)*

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

## From PowerShell

```powershell
(Invoke-RestMethod http://127.0.0.1:8787/now.json).watts
```

## Rainmeter

With WebParser:

```ini
[Watts]
Measure=WebParser
URL=http://127.0.0.1:8787/now.json
RegExp=(?siU)"watts":([\d.]+),
StringIndex=1
UpdateRate=2
```

## Home Assistant and other devices of the house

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
