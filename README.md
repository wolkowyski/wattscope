# wattscope

*[English](README.en.md)*

Muestra cuánta electricidad usa tu PC con Windows ahora mismo: qué consume cada componente, cuánta energía lleva y cuánto cuesta. **Lo medido y lo estimado nunca se mezclan:** si una parte tiene sensor, se muestra su dato; si no, un rango con ≈ que sale de datos publicados.

![Diagrama en vivo: del enchufe a la fuente y de ahí a cada componente, con los watts medidos](docs/img/flow.png)

![La PC en 3D sobre un mapa de relieve, con el consumo de cada parte señalado](docs/img/parts.png)

![El historial de un mes, con datos de ejemplo: lo que se llevó cada parte por día y lo que costó](docs/img/history.png)

![La tarjeta de la PC: sus partes, lo que mide en reposo, de promedio y a fondo, y lo que gasta en un mes](docs/img/card.png)

## Cómo usarlo

Hace falta Windows 11 de 64 bits. No pide permisos de administrador ni instala drivers.

1. Descargá `wattscope.exe` de la [última versión](https://github.com/wolkowyski/wattscope/releases/latest) y guardalo donde quieras. Es un solo archivo, sin instalador.
2. Abrilo. Como no está firmado, Windows puede mostrar un aviso de SmartScreen la primera vez.
3. Se abre la página y queda un ícono al lado del reloj con los watts de ahora. Desde ahí se vuelve a abrir, se empieza una sesión, se elige si arranca con Windows y se cierra.
4. Una guía de cuatro pasos te lleva a lo que Windows no sabe: la fuente, el gabinete, el precio de la luz y el celular. Todo se puede saltar.

Para actualizar alcanza con abrir el ejecutable nuevo: cierra el anterior y sigue con tu configuración y tu historial.

## Qué muestra

| Componente | Consumo | Además |
|---|---|---|
| Procesador | Medido, total y por núcleo | Uso y frecuencia de cada hilo; temperaturas con HWiNFO |
| Placa de video NVIDIA | Medido | Uso de cada motor (3D, copia, video), memoria dedicada y compartida, temperatura, ventiladores |
| Placa de video de otra marca | Estimado, si cargás el límite de su ficha | Lo mismo |
| Memoria RAM | Medido con HWiNFO si es DDR5; si no, estimado | Uso; watts y temperatura de cada módulo con HWiNFO |
| Discos | Estimado con lo que declara cada NVMe y su actividad | Actividad, lectura, escritura y temperatura |
| Ventiladores y bomba | Estimado por su velocidad y cuántos hay en cada conector | RPM con HWiNFO |
| Placa madre | Estimado con mediciones publicadas | Temperaturas con HWiNFO |
| Fuente | Estimado: lo que pierde en calor | Eficiencia y curva según la carga |
| Total en el enchufe | Medido con un enchufe inteligente; si no, estimado | Costo, historial, sesiones y máximos de cada parte |

La PC se ve en 3D: se gira, se separan sus piezas y se pinta por consumo, temperatura o uso. El relieve de atrás muestra lo mismo: cuanto más alta la montaña, más consume esa parte. Las partes son las tuyas. Lo que Windows no informa se elige con **Armar**: el gabinete (mid tower, full tower, pecera o chico), el tamaño de la placa madre, el cooler, el grosor y la posición de la placa de video, las luces, y dónde va y para dónde sopla cada ventilador. **Aire** dibuja por dónde pasa, y **Foto** guarda la PC como imagen.

![Armar la PC: el gabinete, el cooler y los ventiladores de cada conector, con los lugares libres a la vista](docs/img/build.png)

Cuando el consumo de una parte sube de golpe, un pulso recorre su cable y la parte se ilumina.

La página tiene tres partes: **Ahora**, con el consumo en vivo; **Historial**, con lo que gastó cada día, semana, mes y año; y **Tu PC**, con la configuración.

El gráfico en vivo va de los últimos 5 minutos a las últimas 24 horas, con las temperaturas abajo; arrastrando sobre él se ve cuánto gastó ese rato. Los sensores se leen cada 1 a 10 segundos, a elección. La página y el ícono están en español y en inglés, y el costo se calcula en la moneda que elijas.

El historial guarda por separado lo medido y lo que se estima en el enchufe, y muestra el costo de los dos. También dice en qué parte de la PC se fue, a qué horas la usás más, cuánto tiempo estuvo prendida sin que nadie la usara, cómo va a cerrar el mes y a qué equivale todo eso. Si cambia el precio de la luz, lo anterior conserva el que tenía. Cada período se puede imprimir o bajar para Excel. En una notebook no se estima el total, porque la pantalla usa mucho y no hay datos para calcularla.

### Con qué programa se fue

Si lo activás, wattscope anota qué programa es la ventana en uso y cuánto gasta la PC mientras tanto: horas, promedio, máximo, energía y costo. Aparte, siempre con ≈, estima cuánto hizo gastar cada uno a la CPU y a la GPU. Viene apagado: guarda solo el nombre del programa, nunca el título de la ventana, y no sale de tu PC.

![Lo que gastó la PC con cada programa, con datos de ejemplo](docs/img/programs.png)

Con eso una **sesión** puede empezar sola al abrir un juego y terminar al cerrarlo. También se empiezan a mano, y dos sesiones se comparan parte por parte: por ejemplo, el mismo juego antes y después de cambiar la calidad gráfica.

### Prueba guiada

En **Tu PC**, la prueba hace trabajar a la PC por etapas y mide cada una: en reposo, el procesador a fondo, la placa de video a fondo y las dos juntas. Dice cuál es su máximo real, si a la fuente le sobra y si la refrigeración alcanza. Se para con un botón y se corta sola al llegar a la temperatura que elijas, aunque cierres la página.

![Resultado de la prueba guiada en la PC de desarrollo](docs/img/trial.png)

### Siempre a la vista

- **Al lado del reloj:** el ícono muestra los watts, y al pasar el mouse, lo que va del día.
- **Mini ventana:** queda arriba de las demás. Hace falta Chrome, Edge o Brave.
- **Pantalla completa:** para un segundo monitor o un celular viejo.
- **OBS:** agregá una fuente «Navegador» con `http://127.0.0.1:8787/#obs`, de 900 × 90. El fondo es transparente, y en **Tu PC** se elige qué muestra.
- **Su propia ventana:** con un navegador basado en Chromium se abre sin pestañas, como cualquier programa.

### A tu gusto

Cuatro tintas (la de siempre, cianotipo, sepia y alto contraste), en claro y en oscuro; letra más grande; colores para daltonismo; más o menos relieve, y qué secciones se ven y en qué orden. Cada navegador guarda las suyas.

![La misma página en cianotipo](docs/img/blueprint.png)

### Avisos

En **Tu PC** elegís cuáles querés: temperatura alta, PC prendida sin que nadie la use, reposo más alto de lo habitual en tu equipo, presupuesto del mes y versión nueva de wattscope. Los muestra Windows aunque la página esté cerrada, y también el celular si la tiene abierta.

## Desde el celular

En **Tu PC**, *En tu celular* activa el acceso desde el teléfono, que viene apagado. Se escanea un código y aparece una vista pensada para la mano: primero los watts, el costo y las temperaturas, y los dibujos cuando los tocás. Usa alrededor de 1 MB por hora. Desde ahí se mira y nada más, salvo que permitas que empiece, termine y nombre sesiones.

![La página en un celular: las cifras grandes primero, y la PC en 3D al abrirla](docs/img/phone.png)

- **En casa:** el teléfono tiene que estar en el mismo wifi. Los datos van sin cifrar: quien ya esté dentro de tu red podría verlos. El firewall de Windows bloquea a los programas nuevos, a veces sin avisar: si pasa, la página lo dice y tiene un botón para darle permiso. Es lo único que pide permisos de administrador, una sola vez, y el permiso vale solo para wattscope y para tu red.
- **Fuera de casa:** con [Tailscale](https://tailscale.com/download) en la PC y en el teléfono, con la misma cuenta. Es un servicio de otra empresa, gratis para uso personal, que los une en una red privada y cifrada. No hay que abrir puertos ni publicar la PC en internet, y en tu casa también sirve si querés que vaya cifrado.

La página muestra qué equipos están mirando, desde cuándo y si van cifrados.

## Datos abiertos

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

Desde PowerShell:

```powershell
(Invoke-RestMethod http://127.0.0.1:8787/now.json).watts
```

En **Rainmeter**, con WebParser:

```ini
[Watts]
Measure=WebParser
URL=http://127.0.0.1:8787/now.json
RegExp=(?siU)"watts":([\d.]+),
StringIndex=1
UpdateRate=2
```

Desde otro equipo de la casa, como **Home Assistant**, se entra por la puerta del celular: hay que activarla en **Tu PC**, usar la dirección y la clave que muestra (sin los guiones), y tratar a esa clave como una contraseña.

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

El de PowerShell está probado; los de Rainmeter y Home Assistant siguen su documentación y todavía no se probaron en esos programas.

## Mejoras opcionales

- **HWiNFO:** abrilo y activá *Shared Memory Support* en su configuración para sumar la RAM DDR5, las temperaturas y las RPM. La versión gratuita lo apaga cada 12 horas; la página avisa cuando pasa.
- **Fuente de alimentación:** buscá la tuya en **Tu PC** entre más de 11.000 modelos medidos por el laboratorio de 80 PLUS. Con eso se achica el margen del total.
- **Ventiladores:** la placa madre ve conectores, no ventiladores. Si tenés varios en cadena, tocá **Armar** en el dibujo de la PC y poné los que cuelgan de cada conector en su lugar. La estimación los cuenta a todos.
- **Enchufe inteligente:** mide el total real por la red local, sin nube ni contraseña. Se probó con un simulador, todavía no con un equipo real.

## Privacidad

- No hay cuentas ni telemetría. Lo único que sale a internet es el aviso de versión nueva, y solo si lo activás: una vez por día le pregunta a GitHub cuál es la última, sin mandar nada de tu PC. No descarga ni instala nada.
- La página solo se puede abrir desde la misma PC, salvo que actives el acceso desde el celular; en ese caso hace falta una clave, que se puede cambiar o apagar en cualquier momento.
- Los nombres de los programas se guardan solo si lo activás, y el celular no los ve, salvo el de las sesiones que empiezan solas.
- La configuración, el historial, las sesiones, los programas y las pruebas son archivos de texto en `%LOCALAPPDATA%\wattscope`. En **Tu PC**, *Tus datos* se pueden respaldar, restaurar o borrar. La variable `WATTSCOPE_DATA` permite usar otra carpeta.
- Para borrar todo: destildá *Iniciar con Windows*, cerralo y eliminá esa carpeta y el ejecutable. Si le diste permiso en el firewall, la regla se llama `wattscope`.

## En qué equipos anda

| | Probado | Debería andar, sin probar |
|---|---|---|
| Procesador | AMD Ryzen de escritorio | Intel y AMD de escritorio y notebook que informen su energía a Windows 11 |
| Placa de video | NVIDIA (RTX 3090) | Otras NVIDIA; AMD e Intel, con el límite cargado a mano |
| Memoria | DDR5 con HWiNFO | DDR4 y anteriores, estimadas |
| Enchufe inteligente | Simulador | Shelly y Tasmota reales |
| Celular | iPhone 14 con Safari, por wifi | Android; fuera de casa, con Tailscale |

Si lo probás en otro equipo, contalo en un [issue](https://github.com/wolkowyski/wattscope/issues): así esta tabla crece con datos reales.

## Reportar un problema

En **Tu PC**, el botón *Copiar informe técnico* junta lo que expone tu equipo, sin números de serie ni datos personales. Pegalo en un [issue](https://github.com/wolkowyski/wattscope/issues). También sirve si todo anda bien en un equipo distinto de los que figuran en [las pruebas](docs/RESEARCH.md).

## Desarrollo

Con [Rust](https://rustup.rs) instalado:

```powershell
cargo run --release
```

```powershell
cargo test
```

```powershell
node --test web/ledger.test.js web/pc.test.js web/page.test.js
```

La última comprueba que en el dibujo de la PC ninguna pieza atraviese a otra, en todos los gabinetes, placas y refrigeraciones, y que la página tenga lo mismo en los dos idiomas. Usa Node, sin paquetes.

La lista de fuentes sale de la [exportación oficial de 80 PLUS](https://www.clearesult.com/80plus/certified-psus/all-certified-psus). Para actualizarla, descargala y corré `py scripts/psu_list.py <archivo>`.

Al subir una etiqueta `v*`, GitHub compila el ejecutable, comprueba que arranque y publica la versión con lo que dice de ella `CHANGELOG.md`.

- [CHANGELOG.md](CHANGELOG.md): las novedades de cada versión.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): cómo está hecho y por qué.
- [docs/RESEARCH.md](docs/RESEARCH.md): fuentes evaluadas, mediciones y validaciones pendientes.

Licencia [MIT](LICENSE).
