# Arquitectura

Cada decisión lleva su porqué. La evidencia que las respalda está en [RESEARCH.md](RESEARCH.md).

## 1. Objetivo

Que cualquier persona con una PC con Windows pueda responder, sin instalar nada raro ni dar permisos de administrador:

- ¿Cuántos watts usa mi PC ahora, y qué componente usa más?
- ¿Cuánta energía llevó hoy, este mes o en una sesión (un juego, un render)?
- ¿Cuánto me cuesta?
- ¿Qué parte de eso está medida y qué parte no se puede saber?

## 2. Principios

| Principio | Consecuencia concreta |
|---|---|
| Nada inventado | Lo que no tiene sensor se muestra como un rango con ≈, calculado con datos publicados o declarados por la propia parte. Nunca entra en el historial. |
| Liviano | Un ejecutable, una sola dependencia de Rust, una lectura por segundo o menos, menos de 1 % de un núcleo y unos 35 MB de RAM. |
| Sin administrador | Solo interfaces que Windows y los drivers ya exponen. Los programas de terceros son opcionales. |
| Local | Sin nube, cuentas ni telemetría. El servidor escucha únicamente en `127.0.0.1`. |
| Degradar sin romper | Si falta una fuente se usa la siguiente; si no hay más, se estima; si tampoco hay con qué, «Sin sensor». |

**Fuera de alcance por ahora:** Linux y macOS, varias PCs, acceso desde el celular, alertas y control de hardware.

## 3. Vista general

```
┌──────────────── wattscope.exe (proceso del usuario) ────────────────┐
│                                                                      │
│  fuentes ──► recolector (1 a 10 s) ──► historial en disco            │
│  Energy Meter, NVML,     │                                           │
│  HWiNFO, enchufe         ├──► servidor local ──► página (navegador)  │
│                          └──► ícono en la bandeja                    │
└──────────────────────────────────────────────────────────────────────┘
```

| Módulo | Responsabilidad |
|---|---|
| `main` | Arranque, puerto, una sola instancia, reemplazo de una versión anterior, subcomando `diagnose` |
| `collector` | Lee todo cada 1 a 10 segundos, arma el balance y guarda las últimas muestras |
| `sources` | Energy Meter, NVML, actividad de discos y memoria compartida de HWiNFO |
| `plug` | Enchufes Shelly y Tasmota por HTTP |
| `inventory` | Qué componentes tiene la PC |
| `estimate` | Rangos para lo que no tiene sensor |
| `psu` | Lista de fuentes de alimentación y lo que pierden |
| `detail` | Uso, frecuencias y temperaturas; solo se lee con la página abierta |
| `config`, `history` | Los dos archivos que se guardan |
| `trend`, `peaks` | Las últimas 24 horas para el gráfico y los máximos de cada parte, en memoria |
| `lang` | Idioma del ícono, los avisos y los errores |
| `http` | Página, flujo en vivo, historial, lista de fuentes, configuración e informe |
| `tray` | Ícono, menú e inicio con Windows |
| `win` | Ayudas comunes para llamar a Windows |
| `web/index.html` | Toda la interfaz, incluida en el ejecutable |

## 4. Decisiones

### 4.1 De dónde sale cada dato

Cada componente usa la primera fuente disponible:

| Componente | 1.ª | 2.ª | Si no hay sensor |
|---|---|---|---|
| CPU | Energy Meter de Windows | HWiNFO | «Sin sensor» |
| GPU NVIDIA | NVML, del driver | — | «Sin sensor» |
| Otra GPU | — | — | % de su límite según Windows × límite que carga el usuario, ±10 % |
| RAM | HWiNFO (DDR5) | Canal DRAM de Energy Meter | Por tipo y tamaño de cada módulo |
| Discos | — | — | Entre lo que declara para dormir y para trabajar, según su actividad |
| Ventiladores | — | — | Cubo de la velocidad que informa HWiNFO × cuántos hay en cada conector, más las luces y la bomba; sin datos, 1 a 6 ventiladores |
| Placa madre | — | — | Mediciones publicadas + 5 a 15 % del consumo de la CPU |
| Total en el enchufe | Shelly o Tasmota | — | Suma de todo + pérdidas de la fuente |

La CPU y la GPU no se estiman sin datos de la propia PC: usan demasiado, y un error ahí taparía a todo lo demás. Si falta una de las dos, tampoco hay total.

La otra GPU se estima solo si hay exactamente una placa así, porque el usuario carga un único límite.

HWiNFO se busca en cada lectura, así que se lo puede abrir o cerrar en cualquier momento. Si está abierto pero no comparte los datos, la página lo dice, y avisa si se corta mientras se está usando.

El uso, las frecuencias y las temperaturas se leen únicamente mientras hay una página abierta. Las dan los contadores de Windows y los drivers, para cualquier marca. La temperatura del procesador es la excepción: el sensor genérico que ofrece Windows no es el del procesador (en la PC de desarrollo marca 17 °C fijos), así que se muestra solo con HWiNFO.

### 4.2 Estimaciones y total

- **Siempre un rango.** Un único número daría una precisión que no existe. El ancho sale de los datos: se achica al elegir la fuente o al abrir HWiNFO.
- **Sirve para cualquier marca.** No se pregunta el modelo de los ventiladores ni de la placa madre: el rango cubre los modelos comunes. Sí se puede cargar cuántos hay, porque la placa solo ve conectores: en la PC de desarrollo, HWiNFO muestra 4 y los ventiladores son 14.
- **Con enchufe inteligente** el total es una medición. La diferencia con los sensores muestra cuánto usan en conjunto las partes sin sensor.
- **Pérdida de la fuente:** hay tres niveles de precisión: el modelo exacto (lista de 80 PLUS o ficha del fabricante), la certificación (lo que hace el 80 % de las fuentes de esa categoría) o ninguna. Se interpolan las pérdidas en watts y no la eficiencia, porque crecen casi en línea recta.
- **Notebooks:** no hay total. La pantalla usa una parte grande y no hay datos para estimarla.
- **Sin doble conteo:** la GPU integrada ya está dentro del paquete de la CPU. En los AMD de varios chips, los contadores repetidos se cuentan una vez.

### 4.3 Energía e historial

Energy Meter entrega la energía consumida entre dos lecturas dividida por el tiempo, así que no se pierden picos. Los intervalos de más de 10 s (suspensión) no suman nada.

El historial acumula lo medido: el enchufe si responde, y si no la suma de sensores, **sin** nada estimado. Se guarda en `history.csv`, una línea cada 5 minutos y otra al salir o apagar la PC. Un cierre forzado pierde como mucho esos 5 minutos. Cada línea lleva también los watts promedio de cada grupo, solo para dibujar.

**El gráfico de 24 horas** sale de la memoria, con un punto cada 10 segundos (unos 400 KB). Después de reiniciar, lo anterior vuelve desde el archivo con un punto cada 5 minutos. El servidor agrupa los puntos para que nunca viajen más de unos 360, y como un promedio esconde los picos, cada uno lleva además su mínimo y su máximo.

**Por qué texto y no SQLite:** solo se guarda energía por hora, son unos 5 MB por año, no suma dependencias y casi no escribe en disco.

### 4.4 Proceso, bandeja y página

- **Proceso del usuario, no servicio.** Las fuentes no necesitan administrador, así que un servicio solo agregaría instalación privilegiada.
- **Página en el navegador, no ventana propia.** Tauri o Electron agregan peso y un paso de compilación para mostrar lo mismo.
- **HTML, CSS y JavaScript sin framework.** Es una sola pantalla. Se incluye en el ejecutable y no carga nada de internet.
- **Server-Sent Events y no WebSocket.** Los datos van en un solo sentido y el navegador reconecta solo.
- **Una instancia.** Al abrirlo de nuevo se reconoce al que ya está corriendo y se abre su página. Usa el primer puerto libre entre 8787 y 8796. Si el que corre es de una versión anterior, le pide que guarde y se cierre, y toma su lugar: si no, abrir una descarga nueva mostraría la página vieja.
- **Inicio con Windows:** apagado por defecto; escribe un valor en `HKCU\...\Run` solo cuando el usuario lo elige.

### 4.5 La página no debe ensuciar la medición

Las animaciones comparten un reloj de 12 cuadros por segundo. Se detienen si la página no tiene el foco o está oculta, y cada una se detiene también cuando su parte de la página no está a la vista. Una animación CSS infinita se redibuja a la frecuencia del monitor, y a 240 Hz eso aparecía en el consumo de la GPU que se está mostrando. Con «reducir movimiento» activado en Windows se quitan la entrada y los puntos en circulación.

### 4.6 La PC como plano técnico

Es un SVG, sin bibliotecas ni WebGL. La vista no tiene perspectiva, como en un plano, y por eso cada cara de una caja es un dibujo plano que pasa por una sola matriz: las líneas quedan nítidas, y pasar el mouse o hacer clic funcionan solos. Se vuelve a calcular únicamente al girarla o separar las piezas; en reposo solo giran los ventiladores.

- **Qué va adelante:** entre dos cajas que no se tocan siempre hay un espacio en algún eje, y ese eje dice cuál puede tapar a la otra. Con eso se ordenan de atrás hacia adelante.
- **Qué es real:** cuántas partes hay y de qué tipo, las ranuras de la RAM, cada núcleo y lo que indica el color. El gabinete, el cooler y los ventiladores se dibujan como los carga el usuario; el lugar de lo demás es de ejemplo, y la página lo aclara. Si nadie dijo qué ventiladores hay, se dibujan tres de ejemplo, punteados y quietos.
- **Color:** una sola escala, de frío a caliente, para los watts, la temperatura o el uso. Lo que no tiene ese dato queda sin relleno.

### 4.7 Dos idiomas

Cada texto está escrito en los dos idiomas en el mismo lugar: `L(español, inglés)` en la página, el atributo `data-en` en lo fijo y `say!` en Rust. No hay archivos de traducción que se desincronicen. La primera vez decide el navegador, que suele saber mejor que Windows en qué idioma lee cada uno, y queda guardado con el resto de la configuración.

### 4.8 Seguridad

- Solo escucha en `127.0.0.1`. Rechaza pedidos con un `Host` u `Origin` ajeno, porque cualquier página abierta en el navegador puede llamar a esa dirección.
- Content-Security-Policy sin recursos externos; los nombres de dispositivos se insertan como texto, nunca como HTML.
- La IP del enchufe tiene que ser de la red local.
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
| D12 | PC en 3D con SVG y vista sin perspectiva | Líneas nítidas, clic y mouse sin código extra, y nada para dibujar mientras está quieta | Three.js (biblioteca y WebGL); transformaciones 3D de CSS (bordes borrosos) |

## 6. Próximos pasos posibles

1. GPU AMD medida con ADLX, e investigar el equivalente de Intel.
2. En notebooks, el total con la descarga de la batería que informa Windows.
3. Acceso desde el celular en la red local, apagado por defecto y con clave.
