# wattscope

*[English](README.en.md)*

Muestra cuánta electricidad usa tu PC con Windows ahora mismo: qué consume cada componente, cuánta energía lleva y cuánto cuesta. **Lo medido y lo estimado nunca se mezclan:** si una parte tiene sensor, se muestra su dato; si no, un rango con ≈ que sale de datos publicados.

**[Ver la demo en el navegador](https://wolkowyski.github.io/wattscope/)**, con lecturas grabadas y sin instalar nada.

![Diagrama en vivo: del enchufe a la fuente y de ahí a cada componente, con los watts medidos](docs/img/es/flow.webp)

![La PC en 3D sobre un mapa de relieve, con el consumo de cada parte señalado](docs/img/es/parts.webp)

![El historial de un mes, con datos de ejemplo: lo que se llevó cada parte por día y lo que costó](docs/img/es/history.webp)

![La tarjeta de la PC: sus partes, lo que mide en reposo, de promedio y a fondo, y lo que gasta en un mes](docs/img/es/card.webp)

## Cómo usarlo

Hace falta Windows 11 de 64 bits. No pide permisos de administrador ni instala drivers.

1. Descargá `wattscope.exe` de la [última versión](https://github.com/wolkowyski/wattscope/releases/latest) y guardalo donde quieras. Es un solo archivo, sin instalador.
2. Abrilo. Como Windows no conoce a quien lo hace, puede mostrar un aviso de SmartScreen la primera vez.
3. Se abre su ventana y queda un ícono al lado del reloj con los watts de ahora. Si cerrás la ventana, sigue midiendo. Desde el ícono se vuelve a abrir, se empieza una sesión, se elige si arranca con Windows y se cierra del todo.
4. La primera vez, una bienvenida cuenta de dónde sale cada dato, enseña a poner HWiNFO y te pregunta ahí mismo lo que Windows no sabe: la fuente, el gabinete y el precio de la luz. Todo se puede saltar.

![La bienvenida: lo que usa la PC en ese momento, junto al dibujo que después se desarma](docs/img/es/welcome.webp)

Para actualizar, tocá **Actualizar** cuando wattscope avise que hay una versión nueva, o buscala en **Tu PC** → *Avisos*. Se instala solo si tiene la firma de wattscope. También alcanza con abrir el ejecutable nuevo: cierra el anterior y sigue con tu configuración y tu historial.

## Qué muestra

| Componente | Consumo | Además |
|---|---|---|
| Procesador | Medido, y por núcleo en los que lo informan; estimado por cuánto trabaja si la PC no tiene medidor | Uso de cada núcleo, uso y frecuencia de cada hilo; en Intel, cuáles son rápidos y cuáles eficientes; temperaturas con HWiNFO |
| Placa de video NVIDIA | Medido | Uso de cada motor (3D, copia, video), memoria dedicada y compartida, temperatura, ventiladores, cuánto le queda hasta su límite y qué la frena |
| Placa de video AMD | Medido por su driver, si lo informa | Lo mismo, salvo el límite |
| Gráficos integrados | Medido en Intel; en AMD, dentro del procesador | Cuánto trabajan y cuánta RAM ocupan |
| Placa de video de otra marca | Estimado, si cargás el límite de su ficha | Lo mismo, salvo el límite |
| Memoria RAM | Medido con HWiNFO si es DDR5; si no, estimado | Cuánto hay en cada módulo, si se puede saber; watts y temperatura de cada uno con HWiNFO |
| Discos | Estimado con lo que declara cada NVMe y su actividad | Actividad, lectura, escritura y temperatura |
| Ventiladores y bomba | Estimado por su velocidad, sus luces y cuántos hay en cada conector | RPM con HWiNFO |
| Placa madre | Estimado con mediciones publicadas | Temperaturas con HWiNFO |
| Fuente | Estimado: lo que pierde en calor | Eficiencia y curva según la carga |
| Monitor | Estimado con los watts de su ficha, si los cargás | Windows dice cuál es y si está apagado |
| Notebook | Desenchufada, medido: lo que entrega la batería. Enchufada, estimado con lo que aprendió de ella | Cuánta carga queda, a cuánto carga y cuánto se pierde en el cargador |
| Total en el enchufe | Medido con un enchufe inteligente; si no, estimado | Costo, historial, sesiones y máximos de cada parte |

La PC se ve en 3D: se gira, se separan sus piezas y se pinta por consumo, temperatura o uso. La vista **Real** tiene luz de estudio, y la pantalla del cooler muestra la temperatura del procesador. El relieve de atrás muestra lo mismo: cuanto más alta la montaña, más consume esa parte. Las partes son las tuyas. Lo que Windows no informa se elige con **Armar**: el gabinete (mid tower, full tower, pecera o chico), el tamaño de la placa madre, el cooler, el grosor y la posición de la placa de video, las luces, y dónde va y para dónde sopla cada ventilador. Si escribís el modelo del gabinete, el dibujo toma su forma y, en 74 de los más conocidos, las medidas que da el fabricante. El largo de la placa de video también se puede cargar. **Aire** dibuja por dónde pasa, **Escritorio** pone tus monitores al lado y **Foto** guarda la PC como imagen. Las notebooks, las mini PC y las todo en uno tienen su propio dibujo.

![El aire de la PC: entra por los costados y por abajo, se calienta y sale por arriba y por atrás](docs/img/air.webp)

![Armar la PC: el gabinete, el cooler y los ventiladores de cada conector, con los lugares libres a la vista](docs/img/es/build.webp)

**Cada parte se puede ver sola.** Al tocarla, el resto desaparece y queda ella para girarla y abrirla, con los nombres de lo que tiene adentro. Al lado hay algo para probar, como bajarle la tensión al procesador o el límite a la placa de video, y la física que lo explica con los números de ese momento. El interior es el de una típica, no una foto de la tuya.

![La placa de video sola y abierta: el chip, su memoria y las bobinas, con el límite de consumo para probar al lado](docs/img/es/part.webp)

Debajo, **Cómo funciona, paso a paso** lo cuenta en cuatro pasos que se mueven: qué hace el procesador con cada instrucción, cómo la placa de video arma una imagen con triángulos o cómo la fuente convierte los 220 V del enchufe en 12.

![Cómo funciona una fuente, en cuatro pasos: enderezar, guardar, transformar y alisar](docs/img/es/how.webp)

Cuando el consumo de una parte sube de golpe, un pulso recorre su cable y la parte se ilumina.

La página tiene tres partes: **Ahora**, con el consumo en vivo; **Historial**, con lo que gastó cada día, semana, mes y año; y **Tu PC**, con la configuración ordenada en grupos.

En **Medición** cada dato cuenta quién lo mide o cómo se estima, con qué margen y qué lo mejoraría. Ahí también está lo que usa el propio wattscope. Un buscador encuentra cualquier ajuste.

![Tu PC: el buscador, el menú con cómo está cada grupo y, en Medición, qué tan bueno es cada dato](docs/img/es/settings.webp)

**¿Y si le pongo esto?** prueba otra placa de video, otro procesador, más discos u otro monitor antes de comprarlos: dice si tu fuente lo aguanta, con cuánto margen, y cuánto sumaría en la boleta con tus horas de uso.

![Una RTX 5090 en lugar de la placa de ahora: a la fuente le sobra, y cuánto sumaría por mes](docs/img/es/whatif.webp)

El gráfico en vivo va de los últimos 5 minutos a las últimas 24 horas, con las temperaturas abajo; arrastrando sobre él se ve cuánto gastó ese rato. Los sensores se leen cada 1 a 10 segundos, a elección. La página y el ícono están en español y en inglés, y el costo se calcula en la moneda que elijas.

El historial guarda por separado lo medido y lo que se estima en el enchufe, y muestra el costo de los dos. También dice en qué parte de la PC se fue, a qué horas la usás más, cuánto tiempo estuvo prendida sin que nadie la usara, cómo va a cerrar el mes y a qué equivale todo eso. Si cambia el precio de la luz, lo anterior conserva el que tenía. Cada período se puede imprimir o bajar para Excel.

**El día de cerca** muestra cómo fue cualquier día del historial, cada 5 minutos: los watts de cada parte, las temperaturas y los ratos en que la PC estuvo apagada o nadie medía.

![Un día de cerca, con datos de ejemplo: los watts de cada parte, las temperaturas debajo y las horas en que estuvo apagada](docs/img/es/day.webp)

**Cómo gastar menos** junta lo que tu PC gastó de más en los últimos 30 días y lo ordena por cuánto te ahorraría: suspenderla cuando queda sola, cerrar lo que trabaja de fondo, un límite para la placa de video, mover horas a una franja más barata. Cada consejo sale de tu historial y dice cómo se calculó; si no hay nada para ahorrar, también lo dice. wattscope no cambia nada por su cuenta.

![Cómo gastar menos, con datos de ejemplo: qué hacer, y cuánto se ahorraría por mes con cada cosa](docs/img/es/less.webp)

**Si se durmiera sola** dice cuánto ahorrarías por mes si Windows suspendiera la PC cuando la dejás prendida sin usar, según las veces que pasó de verdad. Y **Tu PC en la boleta** muestra qué parte de la última es de la PC, con solo copiar sus días y sus kWh.

![Cuánto se ahorraría si la PC se durmiera sola, con datos de ejemplo](docs/img/es/asleep.webp)

**Qué cambió** compara cada período con el anterior: si estuvo más tiempo prendida o si trabajó más, y qué parte lo explica. **Cuándo la usás** muestra cada día en una tira, con más tinta en las horas de más consumo, y las suspensiones y los cortes de luz. Al lado, las horas de más consumo de tu semana típica. Las tiras salen del registro de Windows, así que incluyen semanas anteriores a instalar wattscope.

![Qué cambió contra el mes anterior y cuándo estuvo prendida la PC, con datos de ejemplo](docs/img/es/when.webp)

**Antes y después** es la libreta de tu PC, y dice si cada cambio sirvió. Anotás «Cambié la pasta térmica», y wattscope pone los días de antes al lado de los de después: consumo, costo, horas prendida y temperaturas. Estas también se comparan **a igual trabajo**, solo con las horas en que la parte usó casi los mismos watts, para que jugar más no parezca calentar más. Los mismos números sirven para poner dos períodos cualquiera uno al lado del otro.

![Antes y después de cambiar la pasta térmica, con datos de ejemplo: el procesador quedó más frío a igual trabajo](docs/img/es/before.webp)

Si tu boleta cobra distinto según la hora o por escalones, el precio también. En una notebook enchufada, el total se estima con lo que la batería enseñó mientras la usabas desenchufada: con diez minutos alcanza.

### Con qué programa se fue

Si lo activás, wattscope estima cuánto hizo gastar cada programa a la CPU y a la GPU, esté adelante o detrás: cuánto trabajó, promedio, máximo, energía y costo. Ningún sensor mide los watts de un programa, así que siempre van con ≈. Aparte muestra lo que gastó toda la PC mientras cada uno era la ventana en uso, que sí es medido. En **Ahora** se ve quién la hace trabajar en ese momento. Viene apagado: guarda solo el nombre del programa, nunca el título de la ventana, y no sale de tu PC.

![Lo que gastó cada programa, con datos de ejemplo](docs/img/es/programs.webp)

Con eso una **sesión** puede empezar sola al abrir un juego y terminar al cerrarlo. También se empiezan a mano, y dos sesiones se comparan parte por parte: por ejemplo, el mismo juego antes y después de cambiar la calidad gráfica.

### Prueba guiada

En **Tu PC**, la prueba hace trabajar a la PC por etapas y mide cada una: en reposo, el procesador a fondo, la placa de video a fondo y las dos juntas. Dice cuál es su máximo real, si a la fuente le sobra y si la refrigeración alcanza. Se para con un botón y se corta sola al llegar a la temperatura que elijas, aunque cierres la página.

![Resultado de la prueba guiada en la PC de desarrollo](docs/img/es/trial.webp)

### Avisame cuando termine

Para un render, una compilación o cualquier cosa larga que haga trabajar a la PC. En **Ahora** lo activás y podés cerrar la página: cuando el consumo baja y se queda abajo, avisa Windows, y el celular si la tiene abierta, con lo que tardó y lo que usó. Si querés, después suspende la PC. Lo sabe por el consumo, no por el programa: si queda otra cosa pesada andando, puede tardar más en darse cuenta.

### Siempre a la vista

- **Al lado del reloj:** el ícono muestra los watts, y al pasar el mouse, lo que va del día.
- **Mini ventana:** queda arriba de las demás. Anda en la ventana de wattscope, y en Chrome, Edge o Brave.
- **Pantalla completa:** para un segundo monitor o un celular viejo.
- **OBS:** agregá una fuente «Navegador» con `http://127.0.0.1:8787/#obs`, de 900 × 90. El fondo es transparente, y en **Tu PC** se elige qué muestra.
- **En el navegador:** la misma página está en `http://127.0.0.1:8787`, para dejarla en una pestaña. Si a Windows le falta WebView2, que ya viene con Windows 11, wattscope se abre ahí.

### A tu gusto

Cuatro tintas (la de siempre, cianotipo, sepia y alto contraste), en claro y en oscuro; letra más grande; colores para daltonismo; más o menos relieve, quieto o en movimiento, y qué secciones se ven y en qué orden. Cada navegador guarda las suyas.

![La misma página en cianotipo, con la vista de consumo](docs/img/es/blueprint.webp)

### Avisos

En **Tu PC** elegís cuáles querés: temperatura alta, PC prendida sin que nadie la use, reposo más alto de lo habitual en tu equipo, presupuesto del mes, resumen de cada semana y versión nueva de wattscope. Los muestra Windows aunque la página esté cerrada, y también el celular si la tiene abierta.

## Desde el celular

En **Tu PC**, *En tu celular* activa el acceso desde el teléfono, que viene apagado. Se escanea un código y aparece una vista pensada para la mano: primero los watts, el costo y las temperaturas, y los dibujos cuando los tocás. Usa alrededor de 2 MB por hora. Desde ahí se mira y nada más, salvo que le permitas manejar las sesiones o suspender la PC. Son dos permisos separados, y los dos vienen apagados. Si la PC se apaga, se suspende o se corta la luz, el celular lo dice y muestra a qué hora fue, en vez de quedarse con el último número.

![La página en un celular: las cifras grandes primero, y la PC en 3D al abrirla](docs/img/es/phone.webp)

- **En casa:** el teléfono tiene que estar en el mismo wifi. El firewall de Windows bloquea a los programas nuevos, a veces sin avisar: si pasa, la página lo dice y tiene un botón para darle permiso. Es lo único que pide permisos de administrador, una sola vez, y el permiso vale solo para wattscope y para tu red.
- **Fuera de casa:** con [Tailscale](https://tailscale.com/download) en la PC y en el teléfono, con la misma cuenta. Es un servicio de otra empresa, gratis para uso personal, que los une en una red privada. No hay que abrir puertos ni publicar la PC en internet.

**Todo viaja cifrado.** La clave sale del código de la pantalla y nunca pasa por la red, así que quien esté en tu wifi puede ver que el teléfono y la PC se hablan, pero no qué se dicen. Lo que no evita es que alguien que ya controle tu red, como el dueño del router, le cambie la página al teléfono antes de que llegue: para eso, en una red que no es tuya, usá Tailscale.

**Cada equipo tiene su propia clave.** El código que se escanea deja entrar a uno solo: después aparece otro, y Windows avisa quién entró. La página muestra los que pueden entrar y cuáles están mirando. Los que entraron con una versión anterior a la 1.0 tienen que escanear otra vez. A cada uno le podés poner un nombre, o sacarlo sin tocar a los demás.

**Si tenés varias PC**, se ven todas juntas: en cada una se activa el celular y se copia el enlace, que sirve una sola vez, y en **Tu PC** → *Celular y pantallas* se pega. Aparecen los watts, las temperaturas y lo que gastó hoy cada una, y la suma.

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

## Mejoras opcionales

- **HWiNFO:** la bienvenida y **Tu PC** → *Ayuda* muestran cómo ponerlo en cuatro pasos. Con *Shared Memory Support* activado suma la RAM DDR5, las temperaturas y las RPM. La versión gratuita lo apaga cada 12 horas; la página avisa cuando pasa.
- **Fuente de alimentación:** buscá la tuya en **Tu PC** entre más de 11.000 modelos medidos por el laboratorio de 80 PLUS. Con eso se achica el margen del total.
- **Ventiladores:** la placa madre ve conectores, no ventiladores. Si tenés varios en cadena, tocá **Armar** en el dibujo de la PC y poné los que cuelgan de cada conector en su lugar. La estimación los cuenta a todos, y si copiás ahí lo que dice su etiqueta (los amperes del motor y de las luces), el margen se achica.
- **Monitor:** en **Tu PC** aparece el que tenés conectado. Con los watts de su ficha se suma a lo que sale del enchufe.
- **Enchufe inteligente:** mide el total real por la red local, sin nube ni contraseña. Se probó con un simulador, todavía no con un equipo real.

## Privacidad

- No hay cuentas ni telemetría. Lo único que sale a internet es el aviso de versión nueva, y solo si lo activás: una vez por día le pregunta a GitHub cuál es la última, sin mandar nada de tu PC. La versión nueva se descarga solo si tocás **Actualizar**, y se instala solo si está firmada con la clave de quien mantiene el proyecto, que no está en GitHub.
- La página solo se puede abrir desde la misma PC, salvo que actives el acceso desde el celular; en ese caso cada equipo tiene su clave, todo va cifrado con ella, y se le puede sacar en cualquier momento. Otro programa de tu misma PC podría leer esas claves, que están en `phones.txt`: no van en los respaldos.
- Los nombres de los programas se guardan solo si lo activás, y el celular no los ve, salvo el de las sesiones que empiezan solas.
- La configuración, el historial, las sesiones, los programas y las pruebas son archivos de texto en `%LOCALAPPDATA%\wattscope`. En **Tu PC**, *Tus datos* se pueden respaldar, restaurar o borrar. La variable `WATTSCOPE_DATA` permite usar otra carpeta.
- Si wattscope falla, anota ahí el motivo, en `errors.txt`: la fecha, la versión y en qué parte del código. No sale de tu PC, salvo que copies el informe técnico.
- La ventana guarda en la misma carpeta, en `window`, lo que cualquier navegador: la apariencia que elegiste y copias de la página.
- Para borrar todo: destildá *Iniciar con Windows*, cerralo y eliminá esa carpeta y el ejecutable. Si le diste permiso en el firewall, la regla se llama `wattscope`.

## En qué equipos anda

| | Probado | Debería andar, sin probar |
|---|---|---|
| Procesador | AMD Ryzen de escritorio; Intel Core i9-13980HX, con el informe de quien lo usa | Otros Intel y AMD que informen su energía a Windows 11; el resto, estimados |
| Placa de video | NVIDIA (RTX 3090 y RTX 4080 de notebook) | Otras NVIDIA; AMD, por su driver; Intel, con el límite cargado a mano |
| Equipo | De escritorio | El total de una notebook, mini PC, todo en uno |
| Memoria | DDR5 con HWiNFO | DDR4 y anteriores, estimadas |
| Enchufe inteligente | Simulador | Shelly y Tasmota reales |
| Celular | iPhone 14 con Safari, por wifi | Android; fuera de casa, con Tailscale |

Si lo probás en otro equipo, contalo en un [issue](https://github.com/wolkowyski/wattscope/issues): así esta tabla crece con datos reales.

## Reportar un problema

En **Tu PC** → *Ayuda*, el botón *Copiar informe técnico* junta lo que expone tu equipo, sin números de serie ni datos personales. Pegalo en un [issue](https://github.com/wolkowyski/wattscope/issues). También sirve si todo anda bien en un equipo distinto de los que figuran en [las pruebas](docs/RESEARCH.md).

## Desarrollo

Con [Rust](https://rustup.rs) instalado:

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

Las de la página usan Node, sin paquetes. Comprueban las cuentas del historial, que en el dibujo de la PC ninguna pieza atraviese a otra (en todos los gabinetes, placas y refrigeraciones) y que todo esté en los dos idiomas. La última abre la demo en el Chrome o el Edge que tengas, sin ventana, y revisa que cada página ande sin errores, entre desde un celular hasta un monitor grande y se lea con todas las tintas.

`node scripts/pictures.js` saca de nuevo las capturas de este archivo, en los dos idiomas.

La lista de fuentes sale de la [exportación oficial de 80 PLUS](https://www.clearesult.com/80plus/certified-psus/all-certified-psus). Para actualizarla, descargala y corré `py scripts/psu_list.py <archivo>`.

`node demo/build.mjs target/demo` arma la misma página con unos minutos grabados en la PC de desarrollo y un historial de ejemplo, sin nada detrás: cualquier servidor de archivos la muestra. El workflow *Demo* la publica en GitHub Pages.

`packaging/winget.ps1 -Version 1.0.0` escribe y valida los manifiestos de winget de una versión ya publicada.

Al subir una etiqueta `v*`, GitHub compila el ejecutable, comprueba que arranque y prepara un borrador con lo que dicen de esa versión `CHANGELOG.md` y `CHANGELOG.en.md`. Falta firmarlo, y eso lo publica:

```powershell
.\packaging\sign.ps1 -Version 1.0.0
```

### Quién decide y qué se firma

El ejecutable lo compila GitHub Actions a partir del código de cada etiqueta, y la descripción de cada versión trae su SHA-256. Quien mantiene el proyecto, [wolkowyski](https://github.com/wolkowyski), revisa los cambios, aprueba cada versión y la firma con una clave que solo está en su PC. Esa firma es la que mira wattscope antes de actualizarse. Windows no la conoce: para que no muestre el aviso de SmartScreen hace falta un certificado de una empresa que Windows ya reconozca, y por ahora no lo tiene.

- [CHANGELOG.md](CHANGELOG.md): las novedades de cada versión, también [en inglés](CHANGELOG.en.md).
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): cómo está hecho y por qué.
- [docs/RESEARCH.md](docs/RESEARCH.md): fuentes evaluadas, mediciones y validaciones pendientes.

Licencia [MIT](LICENSE).
