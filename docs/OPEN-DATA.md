# Datos abiertos

*[English](OPEN-DATA.en.md)*

`http://127.0.0.1:8787/now.json` entrega la última lectura a cualquier programa de la PC:

```json
{"time":1797976548,"watts":183.6,"outlet":[214.6,282.8],
 "cpu":{"watts":58.8,"measured":true,"celsius":57},
 "gpu":{"watts":121.2,"measured":true,"celsius":51},
 "ram":{"watts":3.6,"measured":true,"celsius":49},
 "today":{"wh":[1703.9,2063.1],"cost":[506.05,612.75]},
 "month":{"wh":[1936.6,2295.9],"cost":[575.18,681.88]},"currency":"ARS"}
```

| Dato | Qué es |
|---|---|
| `time` | Momento de la lectura, en segundos de Unix |
| `watts` | Lo medido: el enchufe inteligente si hay uno, y si no la suma de los sensores |
| `outlet` | Mínimo y máximo de lo que sale del enchufe |
| `cpu`, `gpu`, `ram` | Watts, si son medidos o estimados (`measured`) y grados. `null` es que no se sabe |
| `today`, `month` | Mínimo y máximo en el enchufe, en watt-hora, y su costo. Sin precio cargado, `cost` es `null` |

## Desde PowerShell

```powershell
(Invoke-RestMethod http://127.0.0.1:8787/now.json).watts
```

## Rainmeter

Con WebParser:

```ini
[Watts]
Measure=WebParser
URL=http://127.0.0.1:8787/now.json
RegExp=(?siU)"watts":([\d.]+),
StringIndex=1
UpdateRate=2
```

## Home Assistant y otros equipos de la casa

Desde otro equipo de la casa, como **Home Assistant**, se entra por la puerta del celular. Se activa en **Tu PC**, y el código que muestra (sin los guiones) se cambia una sola vez por una clave propia:

```powershell
curl.exe -si -d "EL_CODIGO" http://192.168.0.10:8797/pair
```

La clave es lo que sigue a `wattscope=` en la respuesta. No vence, y solo sirve para leer `now.json`. Estos programas no saben cifrar como el celular, así que esa lectura y su clave viajan a la vista de tu red. En la lista de **Tu PC** aparece como «Otro equipo»: ahí le ponés un nombre o la sacás.

```yaml
rest:
  - resource: http://192.168.0.10:8797/now.json
    headers:
      Cookie: wattscope=LA_CLAVE
    scan_interval: 10
    sensor:
      - name: "PC"
        value_template: "{{ value_json.watts }}"
        unit_of_measurement: "W"
        device_class: power
        state_class: measurement
```

Los de PowerShell están probados; los de Rainmeter y Home Assistant siguen su documentación y todavía no se probaron en esos programas.
