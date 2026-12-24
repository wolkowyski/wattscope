# Arquitectura

Cada decisión lleva su porqué. La evidencia que las respalda está en [RESEARCH.md](RESEARCH.md).

## 1. Objetivo

Que cualquier persona con una PC con Windows pueda responder, sin instalar nada raro ni dar permisos de administrador:

- ¿Cuántos watts usa mi PC ahora, y qué componente usa más?
- ¿Cuánta energía llevó hoy, este mes o en una sesión (un juego, un render)?
- ¿Cuánto me cuesta, y con qué programa se fue?
- ¿Qué parte de eso está medida y qué parte no se puede saber?

## 2. Principios

| Principio | Consecuencia concreta |
|---|---|
| Nada inventado | Lo que no tiene sensor se muestra como un rango con ≈, calculado con datos publicados o declarados por la propia parte. El historial lo guarda separado de lo medido. |
| Liviano | Un ejecutable de 3,4 MB, una sola dependencia de Rust, una lectura por segundo o menos, menos de 1 % de un núcleo y unos 35 MB de RAM. La ventana suma lo que cualquier pestaña del navegador, y solo mientras está abierta. |
| Sin administrador | Solo interfaces que Windows y los drivers ya exponen. Los programas de terceros son opcionales. La única excepción es dejar pasar al celular por el firewall, que se pide aparte y solo si el usuario lo quiere. |
| Local | Sin nube, cuentas ni telemetría. El servidor escucha únicamente en `127.0.0.1`, salvo que el usuario deje entrar a su celular. Nada sale a internet, salvo el aviso de versión nueva si el usuario lo activa, y la descarga si toca «Actualizar». |
| Degradar sin romper | Si falta una fuente se usa la siguiente; si no hay más, se estima; si tampoco hay con qué, «Sin sensor». |

**Fuera de alcance por ahora:** Linux y macOS, y control de hardware. La prueba guiada hace trabajar a la PC, pero no cambia ningún límite ni voltaje. Lo único que wattscope le puede pedir a Windows es que suspenda la PC, y solo si el usuario lo eligió.

## 3. Vista general

```
┌──────────────── wattscope.exe (proceso del usuario) ────────────────┐
│                                                                      │
│  fuentes ──► recolector (1 a 10 s) ──► historial en disco            │
│  Energy Meter, NVML,     │                                           │
│  HWiNFO, enchufe         ├──► servidor local ──► página (ventana)    │
│                          └──► ícono en la bandeja                    │
└──────────────────────────────────────────────────────────────────────┘
```

El código está en carpetas por tema. Cada archivo empieza con un comentario que dice de qué se ocupa; esto es el mapa.

**`src/`, el programa:**

| Carpeta | Qué hay |
|---|---|
| (raíz) | `main`: arranque, puerto, una sola instancia, `diagnose`. `config` y `lang`: la configuración y el idioma. `disk`: reescribir un archivo entero sin que un corte de luz lo deje a medias. `win` y `json`: ayudas comunes |
| `collector/` | El centro. `mod` lee todo cada 1 a 10 segundos y arma el balance; `readings` dice qué es una lectura; `hub` la reparte entre la página, el ícono y los celulares, y recibe lo que piden |
| `hardware/` | De dónde sale cada dato. `sources` (Energy Meter, NVML, discos, HWiNFO), `radeon` (ADL), `plug` (enchufes), `inventory` (qué partes hay), `detail` (uso y temperaturas, solo con la página abierta), `running` (qué programas trabajan), `uptime` (el registro de Windows), `own` (lo que usa wattscope). Y las estimaciones: `estimate`, `psu`, `usb` (lo que declara cada aparato), `learned` (lo que la batería enseñó de una notebook, y HWiNFO de la memoria), `nap` (cuándo dejar en paz a su placa de video) y `load` (el trabajo de la prueba guiada) |
| `record/` | Lo que se guarda. `history`, `marks`, `session`, `programs`, `trial` y `backup`, en disco; `trend` y `peaks`, en memoria |
| `desktop/` | Windows alrededor. `window` y `webview` (la ventana), `tray` y `badge` (el ícono), `alerts` y `finish` (cuándo avisar, sin tocar Windows), `github` y `update` (lo único que sale a internet), `firewall`, `fault` (anotar una falla y volver a abrir), `diagnose`, `browser` y `hwinfo_icon` |
| `page/` | Las dos puertas. `http` (la página, lo que pide y el flujo en vivo), `phones` (qué equipos pueden entrar), `sealed` (el cifrado) y `peers` (las otras PC de la casa) |

**`web/`, la página,** que va dentro del ejecutable:

| Carpeta | Qué hay |
|---|---|
| (raíz) | `index.html`; `boot.js`, el tema y el idioma antes de que se dibuje nada; `pair.html` y `pair.js`, lo que ve un celular hasta que muestra su código |
| `shared/` | Lo que usan todos: `base`, `pages` (qué se ve según lo que sigue al `#`), `live` (la conexión), `away` (cuando se corta), `motion` (el reloj de las animaciones y el relieve), `window` (la ventana propia), `pocket` (lo que cambia en un celular), `sealed` y `door` (el cifrado, y la puerta por la que pide un celular) |
| `now/` | La página Ahora: el diagrama, el medidor, los datos de cada parte, el gráfico, las sesiones, el tablero chico, «avisame cuando termine» y las otras PC |
| `drawing/` | La PC en 3D: `solid` y `details` (las piezas), `models` (qué hay y dónde va), `light`, `render` y `scene`; `cases` (los gabinetes conocidos); y cada parte sola: `lessons` (algo para probar y su física) y `steps` (cómo funciona, paso a paso). `plate` es la ficha |
| `history/` | La página Historial. `ledger` y `saving` son las cuentas y no tocan la página, así que tienen sus propias pruebas; los demás, una sección cada uno |
| `setup/` | La página Tu PC. `gear` son los watts que declaran otras partes, también con sus pruebas |
| `welcome/` | La bienvenida y la guía de los primeros ajustes |
| `style/` | El aspecto, con un archivo por zona |

Lo demás: `demo/` es la página sin wattscope detrás; `scripts/`, lo que usan las pruebas, y las capturas y los esquemas del README; `packaging/`, la firma de cada versión y los manifiestos de winget; `assets/webview2/`, el cargador de Microsoft con su licencia.

## 4. Decisiones

### 4.1 De dónde sale cada dato

Cada componente usa la primera fuente disponible:

| Componente | 1.ª | 2.ª | Si no hay sensor |
|---|---|---|---|
| CPU | Energy Meter de Windows | HWiNFO | Cuánto trabaja × el TDP que carga el usuario, o el habitual para un nombre como el suyo |
| Gráficos integrados | Canal PP1 de Energy Meter, en Intel | — | Solo su uso: sus watts ya están en los de la CPU |
| GPU NVIDIA | NVML, del driver (potencia y contador de energía) | — | «Sin sensor» |
| GPU AMD | ADL, del driver: la placa entera | ADL, solo el chip: +10 a +30 % | Como otra GPU |
| Otra GPU | — | — | % de su límite según Windows × límite que carga el usuario, ±10 % |
| RAM | HWiNFO (DDR5) | Canal DRAM de Energy Meter | Lo que ya se midió en esos módulos; si nunca se midió, por tipo y tamaño de cada uno |
| Discos | — | — | Entre lo que declara para dormir y para trabajar, según su actividad |
| Ventiladores | — | — | Cubo de la velocidad que informa HWiNFO × cuántos hay en cada conector, más las luces según su color y la bomba; con su etiqueta, menos margen; sin datos, 1 a 6 ventiladores |
| Placa madre | — | — | Mediciones publicadas del tipo de PC, con su pantalla si es parte de ella, + 5 a 15 % del consumo de la CPU + lo que declaran los aparatos USB |
| Monitor | — | — | Los watts de su ficha, de la mitad al máximo; dormido, menos de 0,5 W |
| Notebook desenchufada | Lo que entrega la batería, según Windows | — | Como enchufada |
| Total en el enchufe | Shelly o Tasmota | — | Suma de todo + pérdidas de la fuente + monitor |

La CPU y la GPU usan demasiado como para adivinarlas: un error ahí taparía a todo lo demás. La GPU se estima solo con el porcentaje que informa y su límite. La CPU, solo si su nombre dice de qué clase es (`U`, `HX`, `K`…) o si se carga su TDP, y con un margen ancho: a igual uso, dos procesadores del mismo TDP pueden gastar el doble uno que el otro. Si falta una de las dos, tampoco hay total.

Un canal de Energy Meter que nunca contó nada es una parte sin medidor, y no una que gasta cero: muchos Intel tienen el de la memoria y no lo usan.

La otra GPU se estima solo si hay exactamente una placa así, porque el usuario carga un único límite.

HWiNFO se busca en cada lectura, así que se lo puede abrir o cerrar en cualquier momento sin reiniciar wattscope. Si está abierto pero no comparte los datos, la página lo dice con lo que hay que revisar, y avisa si se corta mientras se está usando.

El uso, las frecuencias y las temperaturas se leen únicamente mientras hay una página abierta. Las dan los contadores de Windows y los drivers, para cualquier marca. La temperatura del procesador es la excepción: el sensor genérico que ofrece Windows no es el del procesador (en la PC de desarrollo marca 17 °C fijos), así que se muestra solo con HWiNFO.

### 4.2 Estimaciones y total

- **Siempre un rango.** Un único número daría una precisión que no existe. El ancho sale de los datos: se achica al elegir la fuente o al abrir HWiNFO.
- **Sirve para cualquier marca.** No se pregunta el modelo de los ventiladores ni de la placa madre: el rango cubre los modelos comunes. Sí se puede cargar cuántos hay, porque la placa solo ve conectores: en la PC de desarrollo, HWiNFO muestra 4 y los ventiladores son 14.
- **Con enchufe inteligente** el total es una medición. La diferencia con los sensores muestra cuánto usan en conjunto las partes sin sensor.
- **Pérdida de la fuente:** hay tres niveles de precisión: el modelo exacto (lista de 80 PLUS o ficha del fabricante), la certificación (lo que hace el 80 % de las fuentes de esa categoría) o ninguna. Se interpolan las pérdidas en watts y no la eficiencia, porque crecen casi en línea recta.
- **Su eficiencia** va de la peor a la mejor que puede tener con cualquier carga dentro del rango del total, y no solo en las puntas: casi todas rinden mejor en el medio.
- **Los aparatos USB** se le preguntan a cada hub, que contesta sin permisos lo más que declara cada uno. Se pregunta solo cuando Windows avisa que algo se conectó o se sacó, para no despertar a nadie. Quedan afuera los discos y los hubs, que se cuentan aparte, el Bluetooth, que es parte de la placa, y lo que declara enchufe propio. En una notebook van con lo que enseña la batería.
- **La memoria, sin HWiNFO.** Mientras HWiNFO la mide, se anota minuto a minuto en `memory.txt`, igual que lo de una notebook. Cuando se cierra se usa eso, siempre como estimación. El archivo dice de qué módulos es: con otros no sirve.
- **Qué tipo de PC es** lo dice el chasis que declara el firmware: de escritorio, mini, todo en uno o notebook. Si lo deja en blanco, como en las más baratas, decide lo que tiene: una pantalla propia y una batería. Cada tipo tiene sus rangos, su dibujo y su forma de alimentarse, y se puede corregir a mano.
- **Notebooks:** desenchufadas, la batería informa los watts que entrega, y eso es todo lo que usan. Se cuenta como medido, y del enchufe no sale nada. Mientras tanto se anota, minuto a minuto, lo que no explican las partes con medidor: la pantalla, la placa, el wifi y los ventiladores. Con diez minutos alcanza para estimar el total cuando está enchufada. El rango deja afuera el décimo más bajo y el más alto, y los minutos viejos pesan cada vez menos. Hasta entonces se usa un rango que sirve para cualquiera.
- **La carga de la batería** se muestra aparte y no suma al historial: esa energía se cuenta cuando se usa, y contarla dos veces la duplicaría.
- **La placa de video de una notebook** se apaga sola cuando nadie la usa, y preguntarle los watts cada segundo no la dejaría. A los 20 segundos sin trabajo se la deja en paz, y se le vuelve a preguntar cada dos minutos y medio. Si está apagada se sabe por Windows (`DEVPKEY_Device_PowerData`), que no la despierta.
- **Los ventiladores chicos** de las notebooks y las mini PC no se estiman por su velocidad: giran a 5000 RPM con aspas de pocos centímetros, y la cuenta de los de gabinete daría decenas de watts. Van con la placa.
- **El monitor cuelga del enchufe y no de la fuente:** por eso no entra en su pérdida ni en su carga. Con enchufe inteligente no se suma, porque ya se mide lo que esté conectado ahí.
- **Las luces** gastan según su color: cada LED tiene tres, y una que recorre todos los colores tiene en promedio la mitad prendida.
- **Cuánto hay en cada módulo de RAM** se sabe en dos casos. Si la BIOS separa la memoria en nodos NUMA, Windows informa cada uno, y se lo reconoce por su tamaño. Y si los módulos son iguales y están en varios canales, el procesador reparte los datos en pedacitos entre todos, así que están igual de llenos. En los demás se muestra solo el total.
- **Cada núcleo** se llena según su uso, el promedio de sus hilos, así todos juntos dan el uso del procesador. Hasta la 0.8 se comparaba con el que más gastaba, y los seis parecían llenos.
- **Núcleos rápidos y eficientes:** Windows dice de qué clase es cada uno y cuáles son sus hilos (`GetLogicalProcessorInformationEx`). Con más de una clase se los llama P, E y LP-E, como hace Intel.
- **Sin doble conteo:** la GPU integrada ya está dentro del paquete de la CPU. En los AMD de varios chips, los contadores repetidos se cuentan una vez.

### 4.3 Energía e historial

Energy Meter entrega la energía consumida entre dos lecturas dividida por el tiempo, así que no se pierden picos. Los intervalos de más de 10 s (suspensión) no suman nada.

**La GPU** informa el promedio del último segundo desde la serie 30, así que con una lectura por segundo no se pierde nada. Con lecturas más espaciadas, o en una placa anterior, que da un valor instantáneo, el historial usa el contador de energía del driver. No se usa siempre porque no es más exacto: sobre el mismo tiempo da alrededor de 2 % menos que las lecturas, y no hay forma de saber cuál de los dos acierta.

El historial guarda por separado dos cosas: lo medido (el enchufe si responde, y si no la suma de sensores) y el rango estimado de lo que salió del enchufe. Los períodos anteriores a la versión 0.7 no tienen ese rango, así que de ellos se muestra solo el mínimo. Está en `history.csv`, una línea cada 5 minutos y otra al salir o apagar la PC. Un cierre forzado pierde como mucho esos 5 minutos. Cada línea lleva también los watts promedio de cada grupo, las temperaturas del procesador y de la placa de video (la media y la más alta), y cuánto tiempo estuvo la PC sin que nadie la usara. De ese archivo salen también el día de cerca y los ratos en que quedó prendida sola (`/detail` y `/unused`), que se leen al pedirlos.

**La PC sin usar** es la que lleva más de 10 minutos sin que se toque el teclado ni el mouse, y sin que ningún programa le pida a Windows que no se duerma (un video, una llamada, un juego o una descarga lo hacen). Las dos cosas las informa Windows sin permisos. Un juego que se maneja solo con joystick y no le pide a Windows que siga despierto contaría mal.

**Las cuentas las hace la página.** Pide las horas una sola vez y con cada lectura recibe la que está en curso, así que pasar de un mes a otro no le pregunta nada al recolector. Todo sale de `web/history/ledger.js`:

- **Cómo se reparte una hora:** CPU, GPU y RAM son lo medido. El resto con la fuente va en el medio de su rango, y la barra marca los dos extremos. Lo que guardaron las primeras versiones no distinguía las partes, y se muestra así: sin separar.
- **Comparar** con el período anterior usa solo horas completas, hasta el mismo momento, y no compara nada si el historial no cubre ese período entero.
- **Cómo va a cerrar el mes** supone que los días que faltan van a ser como los que pasaron, al precio de hoy. Aparece recién con dos días de historial.

**Precios por horario y por escalones.** Cada precio lleva sus franjas, y al cambiarlas lo anterior conserva las que tenía, igual que con el precio. Una franja puede cruzar la medianoche y valer solo de lunes a viernes; los feriados no se tienen en cuenta. Los escalones no se guardan: la PC se suma al consumo de la casa, así que todo lo que gasta se cobra al precio del último que se alcanza, y la página ayuda a encontrarlo.

**Cuándo estuvo prendida** no se guarda: sale del registro de Windows, que anota cada arranque, apagado y suspensión, y llega hasta semanas antes de instalar wattscope. Leerlo lleva menos de una décima de segundo y se hace solo al mirar el historial. Tres cosas para saber:
- Los eventos se siguen en el orden en que se escribieron, y no por su hora: al despertar, Windows anota primero con el reloj de cuando se durmió y después lo corrige.
- Un arranque sin un apagado antes es un corte de luz o un cuelgue. El evento 6008 dice hasta cuándo se la vio prendida.
- Con el inicio rápido de Windows, apagar es hibernar. Para la PC es lo mismo, así que se muestra apagada.

**Que terminó** se sabe por el consumo, sin preguntarle nada a ningún programa: baja a menos de un tercio del camino entre su reposo habitual, o lo que usaba cuando se lo pidieron si después trabajó más, y lo más alto que llegó, y se queda ahí un minuto. Si hay otra cosa trabajando, como un video, alcanza con la mitad del camino durante tres minutos. Si nunca se la vio en reposo, cuenta la mitad de lo más alto. Un esfuerzo de menos de 20 segundos, como abrir un programa, no se toma por el trabajo. Una descarga casi no cambia el consumo, así que no se nota. Si se pidió que después se suspenda, espera un minuto más y solo lo hace si nadie tocó el teclado ni el mouse.

**Respaldo.** Es un archivo de texto con el historial, las marcas, las sesiones, los programas y la configuración, sin la clave del celular ni las de las otras PC: quien tenga el archivo no debe poder entrar con ellas. Al restaurar se revisa entero antes de tocar nada, y lo que había queda al lado con la terminación `.bak`. Borrar lo medido borra también esa copia.

**Las horas siguen al reloj local.** En países como la India la hora local está corrida 30 minutos respecto de la universal; si se agruparan por esta, el día cortaría a las 0:30.

**El precio tiene fecha.** Al cambiar lo que cuesta un kWh, lo gastado hasta ayer conserva el precio que tenía. Se guarda el precio actual y, de cada anterior, hasta qué día valió. La página multiplica: el recolector no sabe de plata.

**El gráfico de 24 horas** sale de la memoria, con un punto cada 10 segundos (unos 400 KB). Después de reiniciar, lo anterior vuelve desde el archivo con un punto cada 5 minutos. El servidor agrupa los puntos para que nunca viajen más de unos 360, y como un promedio esconde los picos, cada uno lleva además su mínimo y su máximo.

**Las sesiones** las guarda el recolector y no el navegador: así siguen con la página cerrada, y la PC y el celular ven las mismas. La que está en curso es una marca (hora y energía acumulada) con sus máximos, en `session.txt`; se escribe al empezar, junto con cada línea del historial y al cerrar, para que tampoco se pierda si se apaga la PC. Al empezar se guarda también lo pendiente del historial: si no, un corte de luz en los primeros minutos le dejaría a la sesión una marca más alta que el total que quedó en disco. Las terminadas quedan en `sessions.txt`, una por línea.

**Las marcas y el antes y después.** Una marca es una hora y un texto. La página compara los días de un lado con los del otro, y no la energía total sino por día y por hora prendida, porque los dos lados casi nunca duran lo mismo. La hora de la marca no cuenta, porque tiene algo de los dos. Para las temperaturas eso no alcanza: después de cambiar la pasta térmica se suele probar con un juego, y el promedio sube aunque el cooler ande mejor. Por eso se agrupan las horas según los watts promedio de esa parte (de a 10 W la CPU y de a 25 W la GPU) y se comparan solo los grupos que existen en los dos lados, cada uno con el peso del lado que menos duró. Hace falta una hora en común, y menos de 2 °C se cuenta como igual: es lo que cambia una habitación de un día al otro. «Las horas más tranquilas» son el 10 % de abajo, y no la mínima, para que una sola hora rara no decida. La lista repite lo más importante de cada cambio, con siete días de cada lado.

**Que los números no se contradigan.** Si una parte del período no tiene estimado el enchufe, el total es la suma de lo que se sabe y dice «o más»: el mínimo garantizado daba menos que sus propias partes. Los ventiladores se cuentan en un solo lugar (`fanGroups`), con uno por cada conector que gira y del que nadie dijo nada. Un solo dato estimado va sin decimales, menos en «La potencia en el tiempo». La semana típica se dibuja desde el primer día, y dice con cuántos se hizo.

**Por qué texto y no SQLite:** solo se guardan promedios cada 5 minutos, son unos 8 MB por año con la PC siempre prendida, no suma dependencias y casi no escribe en disco.

**Los programas** son dos respuestas distintas que nunca se suman:

- **Lo que gastó la PC mientras lo usabas.** Es medido, y Windows dice cuál es la ventana: toda la energía de la PC mientras ese programa era la ventana en uso y había alguien usándola. No dice que todo sea culpa de él.
- **Lo de cada uno, estimado.** Ningún sensor mide los watts de un programa. Lo que se reparte es lo que la CPU y la GPU gastaron **por encima de la hora más tranquila del último mes**: si se repartiera todo, a un programa que trabaja un 1 % en una PC quieta le tocaría el consumo entero. La CPU se reparte por los ciclos que usó cada proceso y la GPU por cuánto ocupó cada uno los motores que dibujan y calculan. Lo que queda (el reposo, y los programas que casi no trabajaron) se muestra aparte, así que la suma da siempre lo medido. No incluye la fuente, los ventiladores ni el resto. De cada uno se guarda además el máximo propio y cuántos segundos trabajó. Es lo que la página muestra primero: con lo otro, estar en un editor de texto mientras se dibuja un juego le ponía al editor los watts del juego.

Los procesos se miran cada 5 segundos. Sus contadores solo crecen, así que nada se pierde en el medio, salvo un programa que abre y cierra entre dos miradas: eso queda sin repartir. Windows entrega la lista completa en una sola llamada (0,7 ms con 145 procesos) y los motores de la GPU en otra (0,4 ms). Todo lo que está en la carpeta de Windows, o a lo que Windows no deja preguntarle, va junto con el nombre «Windows».

**Privacidad de los programas.** Está apagado hasta que el usuario lo activa. Se guarda el nombre del archivo y el que el programa dice de sí mismo, nunca el título de la ventana. La puerta de los celulares no los entrega: las lecturas solo dicen que cambió, sin decir a cuál. Están en `programs.csv`, aparte del historial, y se borran solos o con todo lo demás.

**Las sesiones automáticas** miran si un programa elegido está abierto, no si está adelante: así una partida no se corta al cambiar de ventana. Si el usuario la termina a mano no vuelve a empezar hasta que el programa se cierre y se abra. Si la PC se apaga en el medio, termina en el último momento guardado.

**Los avisos** los decide el recolector y no la página, para que lleguen con ella cerrada. Cada uno tiene un freno: la temperatura tiene que durar 20 segundos y no se repite antes de media hora; los de la PC sin usar salen una vez por ausencia, y el presupuesto cuando se cruza el 80 % y el total. El reposo habitual es la mediana de las horas sin uso del último mes, y hacen falta cinco para que valga. Cada aviso viaja en los dos idiomas, porque el celular puede tener otro que la PC, y sin nombres de programas.

**La prueba guiada** la maneja el recolector y no la página, así que cerrarla no cambia nada. Tiene dos mitades separadas a propósito:

- **`trial`** decide, sin tocar Windows: en qué etapa va, qué promedia (los primeros 10 segundos de cada una no cuentan, porque la potencia todavía está subiendo) y cuándo cortar. Corta en la primera lectura que llega al límite, y también si deja de ver la temperatura durante 10 segundos. Si nunca la vio, la etapa del procesador dura 30 segundos y ahí solo lo cuida su propia protección. Como no toca nada, cada corte tiene su prueba.
- **`load`** da el trabajo. El procesador, con hilos de la prioridad más baja: la PC sigue respondiendo. La placa de video, con un cálculo de Direct3D 11 en tandas de unos 10 ms, para que la pantalla no se trabe. Si el recolector deja de dar órdenes por 4 segundos, todo se detiene solo.

El límite del procesador viene en 95 °C porque el de la PC de desarrollo llega a 88 °C por diseño: con 90 quedaba demasiado cerca de cortar en un equipo sano. Durante la prueba la página detiene sus animaciones, para no sumarse a lo que se mide.

### 4.4 Proceso, bandeja y página

- **Proceso del usuario, no servicio.** Las fuentes no necesitan administrador, así que un servicio solo agregaría instalación privilegiada.
- **Una ventana propia, con la misma página.** Usa WebView2, el motor de Edge que ya viene con Windows 11: ni un navegador adentro del ejecutable ni un paso de compilación. Se le habla por COM directo (`webview`), que son unas 400 líneas, y el cargador de Microsoft va unido al ejecutable, así que sigue siendo un solo archivo. Hasta la 0.16 se abría en el navegador que hubiera.
- **La ventana existe solo mientras está abierta.** Al cerrarla se van sus procesos (unos 350 a 450 MB, como una pestaña) y wattscope sigue midiendo con los suyos. Vive en el hilo del ícono, guarda dónde estaba en `window.txt` y su barra toma el color de la página. Los enlaces a otros sitios se abren en el navegador, y ninguna otra página puede cargarse ahí adentro. Si falta WebView2 o falla, se abre el navegador.
- **Los watts como ícono.** Se dibujan en cada lectura con la letra del sistema, en el tamaño que pide la pantalla y en blanco o negro según la barra de tareas.
- **Un solo tablero** para la mini ventana, la pantalla completa, OBS y el celular: cambia de tamaño y de orden con el lugar donde se lo pone. La mini ventana usa Document Picture-in-Picture, que por ahora solo tienen los navegadores basados en Chromium.
- **`/now.json`** es la puerta para otros programas. Tiene nombres claros y no cambia con la página, que usa otro formato más compacto.
- **HTML, CSS y JavaScript sin framework.** Se incluye en el ejecutable y no carga nada de internet. Cada tema tiene su archivo, pero los scripts viajan unidos en uno: comparten lo que definen sin un paso de compilación, y nada puede pasar en la página cuando llegó solo una parte.
- **Una bienvenida, una sola vez.** La configuración dice si ya se vio, y no el navegador, para que otro navegador no la repita. No aparece si la dirección pide otra cosa. Usa un segundo dibujo 3D, que existe solo mientras se la mira.
- **Los ajustes se guardan solos y de a uno.** Viaja únicamente lo que cambió, y el recolector lo aplica sobre lo que tiene: con la configuración entera, dos páginas abiertas se pisaban.
- **Tres páginas en una dirección.** Ahora, Historial y Tu PC son partes del mismo documento, y lo que sigue al `#` dice cuál se ve (`/#historial`) o a qué sección ir (`/#phone`). Comparten la conexión y los datos: cambiar de página no pide nada, y las que no se ven no se dibujan. El botón de volver del navegador funciona, y en el celular es igual.
- **Server-Sent Events y no WebSocket.** Los datos van en un solo sentido y el navegador reconecta solo.
- **Una instancia.** Al abrirlo de nuevo se reconoce al que ya está corriendo y se abre su página. Usa el primer puerto libre entre 8787 y 8796. Si el que corre es de una versión anterior, le pide que guarde y se cierre, y toma su lugar: si no, abrir una descarga nueva mostraría la página vieja.
- **Inicio con Windows:** apagado por defecto; escribe un valor en `HKCU\...\Run` solo cuando el usuario lo elige.

### 4.5 La página no debe ensuciar la medición

Las animaciones comparten un reloj de 12 cuadros por segundo, y la PC en 3D tiene el suyo, de 30, porque a 12 los ventiladores se verían a los saltos. Se detienen si la página no tiene el foco o está oculta, y cada una se detiene también cuando su parte de la página no está a la vista. Una animación CSS infinita se redibuja a la frecuencia del monitor, y a 240 Hz eso aparecía en el consumo de la GPU que se está mostrando. Con «reducir movimiento» activado en Windows se quitan la entrada y los puntos en circulación.

El relieve del fondo lo dibuja un shader, porque en la GPU cuesta mucho menos que en el procesador. Tiene su propio ritmo, y cada uno lo elige: quieto, 3, 30 o 60 cuadros por segundo. Viene en 30, y en 3 en un celular. A 3, como hasta la 0.8, se veía a los saltos. Se detiene como todo lo demás, y si la placa no da abasto baja sola la resolución y después el ritmo; con la batería de una notebook no pasa de 10. Si el navegador no tiene WebGL, o lo haría con el procesador, no se dibuja y todo lo demás funciona igual.

**En la bienvenida, la cámara es el scroll.** Entre dos paradas está en el punto del camino que marca la página, y se dibuja con cada cuadro de la pantalla solo mientras se mueve; quieta, vuelve al ritmo bajo. Antes saltaba de parada en parada a 44 cuadros y seguía un segundo después de soltar, así que se sentía trabada.

La PC en 3D solo se mueve si está a la vista y la ventana tiene el foco; si no, se redibuja cuando hay un dato nuevo. En la RTX 3090 cada cuadro de la vista Real lleva entre 0,9 y 2,1 ms a pantalla completa, según la PC dibujada y la frecuencia de la placa en ese momento. En un equipo que no llega a ese ritmo primero se apaga solo el resplandor de las luces y después baja la resolución, hasta el 40 %. En **Tu PC → Apariencia** se puede fijar completo o liviano.

**Tamaño.** Todas las medidas están en `rem`, y el `rem` crece con el ancho de la ventana (de 16 a 25 px). Los dibujos usan la misma unidad, así que la página llena la ventana igual en una notebook que en un monitor grande.

**Un pulso cuando sube el consumo.** Es la única animación que aparece sola, y dice algo: recorre el cable desde el enchufe hasta la parte que subió al menos 10 W y 25 % sobre lo que venía usando, como mucho una vez cada 6 segundos por parte. Una placa de video que sube y baja todo el tiempo no lo dispara.

**Apariencia.** Los colores son variables, y cada tinta es un grupo de ellas en claro y en oscuro. El texto llega a 4,5:1 de contraste en todas, y a 7:1 en alto contraste. La letra más grande agranda los tamaños chicos y casi no toca los grandes, así el diagrama sigue entrando. Se guarda en cada navegador y no en la PC, porque un celular y un monitor no piden lo mismo.

### 4.6 La PC en 3D

Es WebGL 2 sin bibliotecas, en `web/drawing/`. Tiene dos partes separadas a propósito:

- **`layout`** (`models.js`) decide qué piezas hay y dónde va cada una, en milímetros y sin dibujar nada. Como es pura geometría, `web/drawing/models.test.js` arma cientos de PCs (los cuatro tipos de gabinete en el tamaño más chico, el habitual y el más grande, y cada modelo conocido con sus medidas; tres tamaños de placa; aire o líquida con el radiador en cada pared; una placa de video de 2, 3 o 4 ranuras acostada o parada, o dos; con y sin ventiladores) y comprueba que ninguna pieza atraviese a otra. En el primer boceto la placa de video chocaba con los ventiladores, y a ojo no se encuentran todos los casos.
- **`start`** (`render.js`) la dibuja, de dos maneras. La vista **Real** imita una foto de estudio; las de consumo, temperatura y uso siguen siendo un plano pintado con el dato. Las piezas son cajas biseladas, planchas, discos y mangueras hechos por código; no se descarga ningún modelo.

La luz de la vista Real sale de cuatro cosas, todas propias:

- **Un estudio a oscuras** que existe solo como fórmula: una luz grande arriba, una a cada lado y una tenue al frente. Cada superficie lo refleja según lo pulida que es.
- **La PC en celdas de 11 mm,** con cuánto ocupa cada una y cuánto le llega de cada luz. Es lo que oscurece los rincones y hace que los LED den sombra. Se calcula en unos 15 ms cuando cambia la PC, y no en cada cuadro: dibujar solo lo consulta.
- **Hasta ocho luces de color,** que juntan a los ventiladores vecinos. Alumbran como un aro y no como un punto.
- **El resplandor:** la imagen se guarda con más brillo del que entra en una pantalla, lo que se pasa de blanco se difumina en cinco pasos y recién ahí se convierte en colores. Si la placa no puede guardar ese brillo, cada aro lleva un halo pintado.

- **La sombra de los rincones:** además de las celdas, que son gruesas, la imagen mira la profundidad alrededor de cada punto y oscurece las juntas finas. Es lo que hace que un disipador se lea como láminas y no como un bloque.

Otras decisiones:

- **El detalle es geometría y materiales, no fotos.** Cada pieza dice de qué está hecha (metal cepillado, placa de circuito, plástico, silicio, serigrafía), con un código en un canal que los vértices ya tenían, y el shader dibuja el grano. Lo más fino, como los componentes sueltos de una placa, se construye recién cuando esa parte se abre: la PC entera no paga por lo que no se ve. Una parte sola se dibuja a 1,35 veces la resolución de la pantalla.
- **Cómo funciona, paso a paso,** es un esquema en SVG con cuatro momentos, y no otra vista del 3D: un transistor o una celda de memoria no se ven ni desarmando la pieza. Se detiene si no está a la vista, y con movimiento reducido queda quieto en cada paso.
- **Qué es real:** cuántas partes hay y de qué tipo, las ranuras de la RAM, cada núcleo, el modelo de la placa de video, la velocidad de cada ventilador (25 veces más lenta, para que se vea) y lo que indica el color. El tamaño de la placa madre se deduce de su nombre. El gabinete, el cooler, las luces y el lugar de cada ventilador los elige el usuario en **Armar**; el resto es de ejemplo, y la página lo aclara. La pantalla del cooler muestra la temperatura del procesador, y queda vacía si nadie la mide.
- **Una cadena de ventiladores puede pasar por varias paredes,** así que cada conector tiene uno o más grupos (lugar, cantidad, luces con su color, y si mete o saca aire). La estimación usa los mismos datos que el dibujo.
- **Color:** con «Real» se ven los colores y las luces. Para el consumo, la temperatura o el uso hay una sola escala, de frío a caliente, y las luces se apagan porque la ensuciarían. Lo que no tiene ese dato queda gris.
- **Relieve:** las curvas de nivel de atrás no son un adorno: cada parte es una montaña con la altura del mismo dato que da el color.
- **Qué se tocó:** se busca la primera caja que atraviesa el rayo que sale de la cámara. Las líneas que van de cada nombre a su parte usan lo mismo para apuntar a un lugar que se vea; si está toda tapada, terminan en un círculo vacío.
- **Líneas que no se cruzan:** cuando el dibujo se queda quieto se eligen todas juntas. Cada una tiene un costo (cuánto pasa por encima de otras partes, si cruza a otra línea, cuánto mide), y en la vista inicial también se intercambian de lugar los nombres mientras el total baje. Tarda unos 30 ms y no se repite mientras se gira.
- **El aire es un dibujo, no una simulación,** y la página lo dice. Cada ventilador empuja o chupa en su dirección, más fuerte cuanto más cerca, y las líneas rodean las piezas grandes. Van más rápido con más RPM y se calientan al pasar junto al procesador y la placa de video, según lo que gastan en ese momento. Lo que los ventiladores no equilibran sale o entra por las rejillas.
- **Una parte sola** tiene su dirección, `#parte-gpu0`, así que se comparte, se recarga y se vuelve con el botón de atrás. La cámara usa la caja de esa parte para saber a qué distancia parar, y el resto se deshace grano a grano: así no hay que ordenar lo transparente de atrás para adelante. Cada pieza sabe qué hace cuando su parte se abre: se corre, desaparece o recién ahí se ve. Lo de adentro se construye la primera vez que alguien la abre.
- **Lo de adentro es típico,** y la página lo dice: muestra cómo funciona una fuente o un disco, no el del usuario. Los núcleos sí son los suyos, y cada uno se enciende con lo que trabaja.
- **La foto y la tarjeta** se arman en un lienzo, con el mismo dibujo a más resolución. La tarjeta usa un segundo dibujo que existe solo mientras se copia, porque está en otra página. Sus watts son medidos; si falta alguno, se dice cómo conseguirlo.
- **Sin WebGL 2,** o si lo haría con el procesador, no hay dibujo: los nombres y sus datos ocupan su lugar.

**Encendido.** Al abrir la página y cuando la PC vuelve, las partes se prenden en el orden de una PC real: la placa, el procesador, la memoria, la placa de video y los ventiladores uno por uno, que al principio soplan más fuerte. Cada pieza sabe cuán prendida está, así que su luz, su halo y lo que ilumina alrededor suben juntos.

**El modelo del gabinete** elige la forma del dibujo entre las cuatro que hay y, si se sabe, lo que mide por fuera, según su fabricante. De eso salen el alto de la placa madre, dónde va cada pared y cuántos ventiladores entran en ella. No dice cuántos tiene la persona: esos los pone ella. Por dentro sigue siendo un esquema, y nunca se dibuja más chico que sus partes: si el gabinete real lo es, la página lo aclara. Los de formato Mini-ITX quedan afuera, porque cada uno se arma a su manera. En las peceras el costado se hunde lo que ocupan sus ventiladores y su radiador, así la placa de video pasa por delante, como en las de verdad.

**El largo de la placa de video** no lo ve ningún programa. Se sabe solo en las que vende NVIDIA, que tienen un único modelo de cada una; en las demás es de ejemplo, según sus ventiladores, y se puede escribir.

**El escritorio** pone al lado los monitores que ve Windows, con su nombre y los watts de ese momento en la pantalla. Se suma aparte porque la cámara tiene que alejarse, y la PC se ve más chica.

### 4.7 Dos idiomas

Cada texto está escrito en los dos idiomas en el mismo lugar: `L(español, inglés)` en la página, el atributo `data-en` en lo fijo y `say!` en Rust. No hay archivos de traducción que se desincronicen. La primera vez decide el navegador, que suele saber mejor que Windows en qué idioma lee cada uno, y queda guardado con el resto de la configuración.

### 4.8 Acceso desde el celular

- **Es la misma página, no una app aparte.** No hay que publicar nada en una tienda, funciona en Android y en iPhone, y se actualiza con el programa. Se puede agregar a la pantalla de inicio.
- **Otro orden y menos datos.** En una pantalla angosta empieza por las cifras grandes, y el diagrama y la PC en 3D esperan cerrados. Una lectura cada 3 segundos alcanza para mirar, y el uso y las temperaturas de cada parte viajan solo si hay un dibujo abierto: queda en 2 MB por hora, y en 4 con todo abierto. Al guardar el teléfono se corta la conexión.
- **Saber que la PC se fue.** Una PC que se apaga no siempre corta la conexión, y del otro lado parece que sigue abierta. Por eso hay dos avisos. Al apagarse, suspenderse o cerrarse, wattscope manda un último evento `bye` con el motivo y espera 250 ms a que salga. Y si se corta la luz, la página cuenta el silencio: tres lecturas que no llegan, más 6 segundos por una red lenta. Después vuelve a llamar sola, cada vez más espaciado, salvo que la PC esté suspendida.
- **Manejar las sesiones es un permiso aparte,** apagado. Alcanza para empezar, terminar y nombrar; borrar se puede solo desde la PC. **Suspender la PC es otro**, también apagado: quien tiene el celular en la mano puede frenar lo que esté trabajando.
- **Quién está mirando.** La PC muestra cada equipo con su IP, desde cuándo y si llega por Tailscale. El tipo es el que dice su navegador: un iPad se presenta como una Mac, y la página lo aclara.
- **Otra puerta.** El celular entra por otro puerto (el de siempre más 10) que existe solo mientras el usuario lo quiere. Lo que llega por ahí puede leer y, si el usuario lo permite, manejar las sesiones: no cambia la configuración, no pide el informe técnico y no recibe la clave, la IP del enchufe ni los programas.
- **Una clave por equipo.** Lo que lleva el código QR es una invitación que sirve una sola vez, después del `#`, la parte de la dirección que el navegador no manda. Se cambia por una clave propia, que queda en ese equipo. En ese momento aparece otra invitación, y wattscope avisa quién entró: si alguien usó el código antes que uno, se ve. Las dos salen del generador de Windows, la invitación con 80 bits y la clave con 160. Las claves están en `phones.txt`, fuera de los respaldos. Sacar a un equipo corta lo que estuviera mirando y no toca a los demás.
- **Todo va cifrado, aunque la dirección diga `http`.** Un certificado para una IP privada haría que todos los navegadores muestren una advertencia, así que el cifrado lo hace la página: ChaCha20-Poly1305 con claves derivadas por HMAC-SHA256. Del lado de la PC lo hace Windows; del lado del teléfono son unas 200 líneas propias, porque los navegadores solo prestan su criptografía a las páginas con HTTPS. Se prueban contra los ejemplos de las normas y entre sí.
- **Qué protege y qué no.** Quien escucha en la red ve que los equipos se hablan y cuánto, nada más. No puede leer, cambiar ni repetir un pedido. Lo que no se puede evitar sin HTTPS es que alguien que ya controla la red cambie la página misma antes de que llegue al teléfono: el README lo dice, y para eso está Tailscale.
- **Fuera de casa, con Tailscale.** Une los equipos en una red privada cifrada con WireGuard. wattscope no habla con ese servicio: solo se fija si la PC tiene una dirección de esa red y arma el código con ella. Un servidor propio en el medio habría significado pagarlo, mantenerlo y hacer pasar por ahí los datos de la gente.
- **El firewall de Windows** bloquea lo que llega a un programa sin permiso. Si sus avisos están apagados, lo hace sin decir nada y el teléfono queda cargando para siempre. wattscope lee las reglas (para eso no hace falta ningún permiso) y, si falta la suya, lo explica y ofrece un botón. Recién ahí Windows pide confirmación y el programa se abre un instante como administrador, solo para agregarla: este ejecutable, este puerto, redes privadas, y desde la misma red o la de Tailscale. En una red pública no se ofrece, porque ahí conviene que esté cerrado.
- **En la pantalla de inicio** el iPhone trata a la página como una app aparte, que no comparte lo que guarda el navegador. Por eso su dirección de inicio lleva la clave de ese equipo: cuando se abre, entra sola. Esa dirección la arma la propia página en el teléfono, así que no viaja.
- **Código QR propio**, de unas 50 líneas, para no sumar una dependencia. Se comparó cuadro por cuadro con otro generador en las cinco versiones que usa.

**Cómo viaja cada cosa:**

| Paso | Lo que pasa por la red |
|---|---|
| `GET /hello` | Un número al azar que cambia con cada arranque de wattscope. Entra en todas las claves, así que lo copiado antes no sirve después |
| `POST /pair` | Nada, cerrado con la invitación: alcanza para demostrar que se la tiene. La respuesta es el número y la clave de ese equipo, cerrados también |
| `POST /x` | El número del equipo y, cerrado, un contador, el método, la dirección y lo que manda. Lo que cambia algo se acepta solo si el contador creció: repetir lo copiado no hace nada |
| `GET /x?…` | El flujo en vivo. Cada mensaje lleva su lugar, así que no se puede sacar uno ni repetirlo |

Cada respuesta se cierra junto con la pregunta, para que no pueda ser la de otra. Una PC le pregunta a otra de la misma forma. Los programas que no pueden cifrar, como Home Assistant, cambian el código por una clave corta que solo abre `now.json`.

### 4.9 Seguridad

- Sin el acceso desde el celular, solo escucha en `127.0.0.1`. Rechaza pedidos con un `Host` u `Origin` ajeno, porque cualquier página abierta en el navegador puede llamar a esa dirección.
- Content-Security-Policy sin recursos externos ni scripts escritos dentro del HTML; los nombres de dispositivos se insertan como texto, nunca como HTML.
- La IP del enchufe tiene que ser de la red local, y la de otra PC, de la red local o de la de Tailscale.
- **Lo que contesta otra PC** se trata como texto ajeno: viaja escapado, se acepta solo si es un JSON con watts y nunca se inserta como HTML.
- **Lo único que sale a internet** es la pregunta por la última versión, si el usuario la activa o toca «Buscar ahora», y la descarga si toca «Actualizar». Para la primera se le pide a GitHub la dirección de su página de la última versión y se lee el número de la respuesta, sin seguirla. No se manda nada de la PC.
- **Las actualizaciones van firmadas** con ECDSA P-256. La clave está en el almacén de Windows de la PC de quien publica, y GitHub no la tiene: el workflow deja un borrador, y `packaging/sign.ps1` lo firma y lo publica. La firma incluye el número de versión, para que nadie pueda hacer pasar una vieja por nueva. Si la clave se perdiera, habría que hacer otra y descargar una versión a mano, una vez.
- **Un pedido lento se corta.** La puerta de los celulares atiende a 24 a la vez, y cada pedido tiene que llegar entero en 5 segundos.
- `nvml.dll` se carga solo desde `System32`, y las demás DLL también, para que un archivo plantado junto al ejecutable no se cargue.

## 5. Registro de decisiones

| # | Decisión | Por qué | Alternativas descartadas |
|---|---|---|---|
| D1 | Rust | Binario nativo chico, sin runtime | Python, .NET |
| D2 | CPU con Energy Meter | Nativo, sin administrador, coincide con HWiNFO | PawnIO (driver y administrador) |
| D3 | NVML cargada en ejecución | Sin administrador; el programa abre igual sin NVIDIA | Enlazarla al compilar |
| D4 | HWiNFO solo como fuente opcional | La versión gratuita corta a las 12 h | Depender de él; leer su gadget del registro |
| D5 | Sin ingeniería inversa de HWiNFO | Su licencia la prohíbe | — |
| D6 | `windows-sys` como única dependencia | Sin capas, compila rápido | `windows`, `nvml-wrapper`, frameworks web |
| D7 | Licencia MIT | Simple y permisiva | Apache-2.0, GPL |
| D8 | Detectar todo lo posible y preguntar solo por la fuente, el enchufe y el límite de una GPU que no sea NVIDIA | Es lo único que Windows no ve y que cambia un cálculo | Formulario con todos los componentes |
| D9 | **Estimar con un rango** lo que no tiene sensor | La versión 0.1 no mostraba nada y dejaba al usuario sin idea del total. Un valor típico suelto, como en el prototipo, parecía una medición | No mostrar nada; un número único |
| D10 | Lista de 80 PLUS incluida en el ejecutable | Son mediciones de laboratorio con exportación oficial. Pesa 400 KB, funciona sin internet y no hace falta ninguna IA ni servicio | Buscar en internet cada vez; Cybenetics, que no permite extraer sus datos sin permiso escrito |
| D11 | Usar la distribución real de cada certificación, no su mínimo | El mínimo solo existe desde el 20 % de carga, y una PC en reposo trabaja por debajo | Mínimos de la norma |
| D12 | PC en 3D con SVG y vista sin perspectiva. **La reemplazó D15** | Líneas nítidas, clic y mouse sin código extra, y nada para dibujar mientras está quieta | Three.js (biblioteca y WebGL); transformaciones 3D de CSS (bordes borrosos) |
| D13 | Celular: la misma página por una segunda puerta de solo lectura | Una sola interfaz para mantener, sin tiendas ni cuentas | App nativa; abrir el puerto de siempre a la red |
| D14 | Fuera de casa, Tailscale | Gratis para uso personal, cifrado y sin abrir puertos | Servidor propio (costo y privacidad); túnel público (deja la PC a la vista de internet); abrir el puerto en el router |
| D15 | PC en 3D con WebGL 2 escrito a mano | El SVG no podía mostrar volumen, luces ni sombras, y para que cada uno arme su PC se tiene que parecer a la suya. Son unas 1.400 líneas propias, sin bibliotecas | Seguir con SVG; Three.js (una dependencia grande para usar una parte mínima); modelos 3D descargados (peso, licencias, y no se pueden armar) |
| D16 | Pedir el permiso del firewall con un botón | Sin la regla, el celular queda cargando y nadie sabe por qué. Se pide solo al tocar el botón y con la regla más chica posible | Instalador con permisos; explicar los pasos en texto; abrir el puerto para cualquier programa |
| D17 | Tres páginas con `#`, dentro de un mismo documento | Una sola página ya era muy larga y el historial la iba a duplicar. Así no se vuelve a cargar nada y la conexión en vivo no se corta | Seguir con una sola; páginas separadas en el servidor (recargan el 3D y cortan la conexión) |
| D18 | Programas: la ventana en uso como dato medido y el reparto como estimado, en dos vistas separadas | Son dos preguntas distintas, y un solo número habría parecido una medición por proceso que no existe | Solo el reparto; repartir también el reposo |
| D19 | Repartir la CPU por ciclos, con `NtQuerySystemInformation` | Una llamada trae todos los procesos sin permisos. Los ciclos están en un campo que Windows no documenta, así que una prueba comprueba en cada compilación que sigan ahí | Preguntarle a cada proceso (cientos de llamadas, y los del sistema no contestan); los contadores de rendimiento (más pesados) |
| D20 | Avisos con el ícono de la bandeja | Ya está, y Windows los muestra como cualquier notificación | Notificaciones modernas (piden registrar la aplicación); avisos al celular con la página cerrada (hace falta un servicio en internet) |
| D21 | La prueba da trabajo con Direct3D 11 y cálculo propio | Ya está en cualquier Windows y con cualquier marca, sin sumar un programa de pruebas | Incluir un benchmark de terceros (licencia y peso); CUDA (solo NVIDIA) |
| D22 | Ventana propia con el navegador que ya está. **La reemplazó D47** | Cero peso y ninguna dependencia | WebView2 (hay que manejar una ventana y una API más); Tauri |
| D23 | Apariencia por navegador y no en la configuración | Cada pantalla pide lo suyo, y así un celular no cambia la PC | Guardarla en `config.txt` |
| D24 | Aviso de versión nueva apagado, leyendo adónde manda `releases/latest` | No hace falta la API ni una clave, y son unos pocos bytes por día | Actualizarse sin preguntar (D44); avisar por defecto (rompería que nada salga a internet) |
| D25 | Placas AMD con ADL y no con ADLX | Las dos son de AMD y vienen con el driver. ADL son funciones sueltas de C, y ADLX, objetos de C++: sin una placa para probar, un error en su tabla de funciones cerraría el programa | ADLX; solo el porcentaje que informa Windows |
| D26 | El monitor con los watts de su ficha | Windows dice el modelo y si está dormido, pero ninguno informa su consumo | Una lista de modelos (no hay una fuente abierta); no contarlo |
| D27 | Demo con respuestas inventadas del lado de la página | Es la misma página que el programa, así que no hay otra que mantener | Un servidor en internet; una grabación en video |
| D28 | El logo de HWiNFO se lee del ejecutable que haya en la PC, cargado solo como datos | Es de su autor y su licencia no autoriza a repartirlo | Incluirlo en el programa; pedirlo a su sitio, que avisaría que alguien abrió la página |
| D29 | Desde otro equipo, la página no llama sola a una PC suspendida | Windows puede despertarse con un pedido de conexión, según cómo esté configurada la placa de red | Reintentar igual, y arriesgarse a prender la PC de madrugada |
| D30 | Aprender el resto de la notebook de su propia batería | Es una medición de ese equipo, sin preguntar nada. Un rango para todas va de 3 a 20 W | Una lista de modelos (no hay una con esos datos); pedir los watts de la pantalla, que casi nadie sabe |
| D31 | Estimar la CPU sin medidor por su uso y su TDP | Sin eso, una PC vieja o con Windows 10 no tenía total. El margen queda a la vista | Pedir HWiNFO y no mostrar nada; un único número por TDP |
| D32 | La línea del día sale del registro de Windows | Ya está escrito, no agrega actividad de disco y cubre el tiempo en que wattscope estaba cerrado | Un archivo propio, que empezaría vacío y no vería los cortes |
| D33 | La vista Real con luz de estudio, y las demás como un plano | La luz y los materiales acercan el dibujo a una PC de verdad sin sumar un solo archivo, y una escala de colores se lee mejor sin reflejos | Modelos 3D de cada producto (licencias, y 19 MB por una sola placa de video frente a los 3 MB del programa); reflejos en todas las vistas |
| D34 | Comparar temperaturas solo entre horas con los mismos watts | Es lo que aísla el cambio del uso, con datos que ya estaban guardados | El promedio a secas (sube si se jugó más); pedir una prueba guiada antes y otra después (exacta, pero hay que acordarse de hacer la primera) |
| D35 | A las otras PC les pregunta el recolector y no la página | La página solo habla con su propio servidor (CSP). La clave de cada una queda en esta PC y el celular no la ve | Que la página se conecte a todas, abriendo la CSP y CORS |
| D36 | Suspender desde el celular, apagado de fábrica y con permiso propio | Es la única acción que cambia algo en la PC. No alcanza con el de las sesiones, y desde otro sitio web se rechaza | Incluirlo en el permiso de las sesiones |
| D37 | Una clave por equipo, a cambio de una invitación que se usa una vez | Se puede sacar a uno solo, y una foto del código ya usado no le sirve a nadie | Una clave para todos (para sacar a uno hay que volver a escanear en todos); usuario y contraseña (más pasos, y otra cosa que recordar) |
| D38 | Probar la página en el Chrome o el Edge que haya, por el protocolo de sus herramientas | Es un navegador de verdad, ya está en Windows y en GitHub Actions, y son unas 100 líneas sin paquetes | Playwright o Puppeteer (cientos de megas y dependencias que actualizar); simular el DOM en Node (no ve ni el tamaño ni los colores) |
| D39 | Las medidas de cada gabinete, de la página de su fabricante y con su enlace | Cualquiera las puede revisar, y son datos y no diseños | Las bases de datos de otros armadores de PC (sus licencias no dejan usarlas acá) |
| D40 | Lo que se reescribe entero va primero a otro archivo, que después toma su nombre (`disk`) | Un corte de luz deja el de antes o el nuevo, nunca medio. El historial y los programas no lo necesitan: solo agregan líneas, y una cortada se saltea | Escribir encima (se pierde todo si se corta justo ahí); una base de datos (una dependencia para archivos de pocas líneas) |
| D41 | Ante una falla, cerrar y abrir de nuevo (`fault`) | Lo que quedó a medio cambiar no es de fiar, y arrancar de cero sí. Si falla antes del minuto no insiste: lo dice en una ventana | Seguir con lo que quede (cifras que nadie puede asegurar); un segundo programa que vigile (más memoria todo el tiempo para algo que casi nunca pasa) |
| D42 | Cada día de cerca se lee de `history.csv` cuando se abre, con las mismas filas que las horas | En memoria quedan solo las horas. Un año entero son 8 MB, que se leen en un momento y una vez por día abierto. Como las filas son las mismas, la suma del día y la de sus barras no se pueden contradecir | Tener todas las líneas en memoria (hasta 100.000 por año, para algo que se mira de vez en cuando); otro archivo con más detalle (más disco para lo mismo) |
| D43 | El ahorro si se durmiera sola sale de cada rato que quedó prendida sin nadie, y descuenta lo que gasta suspendida | Con el total de horas no alcanza: un rato de 12 minutos no se ahorra si espera 15. wattscope lee cuánto espera Windows y abre su configuración, pero no la cambia: es del usuario | Suspenderla wattscope (dos programas decidiendo lo mismo); multiplicar las horas solas por los watts (contaría ratos que no llegan) |
| D44 | Actualizar solo cuando el usuario toca el botón, y comprobando que sea la que se publicó (desde la 1.0, por su firma: D49) | Llega por HTTPS desde el mismo repositorio que el resto. Windows deja cambiarle el nombre a un programa abierto, así que el nuevo ocupa el lugar, cierra al anterior como cuando se abre a mano y, si no arranca en 20 segundos, vuelve el de antes | Un instalador o un segundo programa (más piezas para lo mismo); la API de GitHub para el SHA-256 (60 consultas por hora por conexión, y muchas casas comparten una); instalarla sin preguntar (el programa no está firmado: que lo decida la persona) |
| D45 | «¿Y si le pongo esto?» compara lo más alto que se midió con lo que declaran los fabricantes de la parte nueva | Es el peor caso, con todo a fondo a la vez, y no hace falta adivinar nada. Por mes supone que la parte nueva trabaja tan exigida y tanto tiempo como la de ahora | Una tabla de rendimiento por juego (no hay fuente oficial, y envejece en meses); sumar un margen fijo para los picos de milésimas de segundo (nadie lo publica para cada placa: se dice que no se ven) |
| D46 | Lo que se prueba en cada parte usa leyes simples: C·V²·f, el cubo de la velocidad, V·I | Con una sola fórmula y los watts de ese momento se entiende por qué pasa. Cada una dice qué deja afuera | Simular la parte entera (más código y más supuestos para el mismo mensaje); cambiar el límite de la placa desde wattscope (pide administrador, y wattscope solo mira) |
| D47 | Ventana propia con WebView2, hablándole por COM sin otra dependencia | La gente espera un programa, y una dirección con números parece otra cosa. Ya viene con Windows 11 y es la misma página | Tauri o `wry` (cientos de dependencias para una ventana); Electron (más de 100 MB); seguir con el navegador |
| D48 | Cifrar en la página lo que va al celular | Es la única forma de cifrar por wifi sin advertencias ni cuentas. Usa algoritmos de norma, con sus ejemplos como pruebas | HTTPS con un certificado propio (el navegador asusta en cada visita); un dominio y un certificado de verdad (un servicio que mantener, y la red de cada uno a la vista); pedir Tailscale también en casa |
| D49 | Firmar cada versión con una clave que no está en GitHub | El SHA-256 estaba al lado del programa: quien pudiera cambiar uno, cambiaba los dos | Guardar la clave en los secretos de GitHub (quien entra ahí, firma); un certificado para Windows (pago) |
| D50 | «Cómo gastar menos» suma solo consejos que salen del historial propio | Un consejo general no dice cuánto. Cada uno trae su cuenta, y si no llega a valer la pena no aparece | Una lista de consejos fija; que wattscope los aplique solo (cambiaría la PC de alguien sin que lo pida) |

## 6. Cómo se prueba

- **`cargo test`:** las cuentas, los archivos y lo que entiende cada módulo, sin tocar Windows.
- **`web/*/*.test.js` y `web/page.test.js`:** las cuentas del historial y del ahorro, lo que otras partes le pedirían a la fuente, la geometría del dibujo, el cifrado contra los ejemplos de la norma y que todo esté en los dos idiomas.
- **`web/browser.test.js`:** abre la demo en un navegador y mira lo que vería una persona. Cada página en los dos idiomas sin errores ni datos rotos (`undefined`, `NaN`), de 340 a 2400 píxeles sin nada que sobresalga, el contraste AA de todos los textos con las cuatro tintas de día y de noche, lo que un celular no debe ver y que nada sea muy chico para el dedo, cuatro PCs distintas a la de la demo (sin sensores, una notebook a batería, una mini y una con dos placas de video), el dibujo en 3D con cada pintura y con una notebook, y los caminos que más se usan: anotar una marca, buscar un ajuste, armar la PC, abrir cada parte y mover lo que tiene para probar, y contestar la bienvenida.

GitHub Actions corre todo en cada cambio, y además compila.

## 7. Próximos pasos posibles

1. Probar en una placa AMD, y comparar los rangos de notebooks, mini PC y todo en uno con equipos reales.
2. Publicarlo en winget, y un certificado que Windows reconozca.
3. Avisos en el celular con la página cerrada.
4. Linux.
