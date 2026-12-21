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
| Nada inventado | Un componente sin sensor no muestra watts. No hay valores típicos ni presets. |
| Liviano | Un ejecutable, una sola dependencia de Rust, una lectura por segundo, menos de 1 % de CPU y unos 20 MB de RAM. |
| Sin administrador | Solo interfaces que Windows y los drivers ya exponen. Los programas de terceros son opcionales. |
| Local | Sin nube, cuentas ni telemetría. El servidor escucha únicamente en `127.0.0.1`. |
| Degradar sin romper | Si falta una fuente se usa la siguiente; si no hay más, «Sin sensor». |

**Fuera de alcance por ahora:** Linux y macOS, varias PCs, acceso desde el celular, alertas y control de hardware.

## 3. Vista general

```
┌──────────────── wattscope.exe (proceso del usuario) ────────────────┐
│                                                                      │
│  fuentes ──► recolector (1 Hz) ──► historial en disco                │
│  Energy Meter, NVML,     │                                           │
│  HWiNFO, enchufe         ├──► servidor local ──► página (navegador)  │
│                          └──► ícono en la bandeja                    │
└──────────────────────────────────────────────────────────────────────┘
```

| Módulo | Responsabilidad |
|---|---|
| `main` | Arranque, puerto, una sola instancia, subcomando `diagnose` |
| `collector` | Lee todo una vez por segundo, arma el balance y guarda las últimas muestras |
| `sources` | Energy Meter, NVML, actividad de discos y memoria compartida de HWiNFO |
| `plug` | Enchufes Shelly y Tasmota por HTTP |
| `inventory` | Qué componentes tiene la PC |
| `model` | Pérdidas de la fuente de alimentación |
| `config`, `history` | Los dos archivos que se guardan |
| `http` | Página, flujo en vivo, historial, configuración e informe |
| `tray` | Ícono, menú e inicio con Windows |
| `win` | Ayudas comunes para llamar a Windows |
| `web/index.html` | Toda la interfaz, incluida en el ejecutable |

## 4. Decisiones

### 4.1 De dónde sale cada dato

Cada componente usa la primera fuente disponible:

| Componente | 1.ª | 2.ª | Validado en |
|---|---|---|---|
| CPU | Energy Meter de Windows | HWiNFO | Ryzen 5 7600 |
| GPU NVIDIA | NVML, del driver | — | RTX 3090 |
| Otra GPU | % de su límite según Windows × límite que carga el usuario (**estimado**) | — | Solo contrastado contra NVIDIA |
| RAM | Canal DRAM de Energy Meter | HWiNFO (DDR5) | HWiNFO |
| Discos | Sin watts: actividad y máximo declarado por el NVMe | — | 3 NVMe |
| Ventiladores | Sin watts: RPM de HWiNFO | — | 4 ventiladores |
| Total en el enchufe | Shelly o Tasmota | — | Simulador |

La estimación de otra GPU es la única que existe. Se ofrece solo si hay exactamente una placa así, porque el usuario carga un único límite, y se dibuja con línea discontinua y ≈.

### 4.2 Balance

- **Suma de sensores:** CPU, GPU y RAM que tengan un dato.
- **Sin enchufe inteligente** no se muestra un total: solo que es más que esa suma, lo cual es cierto porque faltan partes y la fuente pierde calor.
- **Con enchufe**, la diferencia entre lo que ve el enchufe y los sensores se muestra como «Todo lo demás». Así discos, ventiladores y placa madre quedan medidos en conjunto, por diferencia.
- **Pérdida de la fuente:** se calcula únicamente si el usuario eligió su fuente y la carga cae dentro del rango publicado. Fuera de ese rango no se extrapola. Se interpolan las pérdidas en watts y no la eficiencia, porque crecen casi en línea recta.
- **Sin doble conteo:** la GPU integrada ya está dentro del paquete de la CPU. En los AMD de varios chips, los contadores repetidos se cuentan una vez.

### 4.3 Energía e historial

Energy Meter entrega la energía consumida entre dos lecturas dividida por el tiempo, así que no se pierden picos. Los intervalos de más de 10 s (suspensión) no suman nada.

El historial acumula lo medido: el enchufe si responde, y si no la suma de sensores **sin** la GPU estimada. Se guarda en `history.csv`, una línea cada 5 minutos y otra al salir o apagar la PC. Un cierre forzado pierde como mucho esos 5 minutos.

**Por qué texto y no SQLite:** solo se guarda energía por hora, son unos 3 MB por año, no suma dependencias y casi no escribe en disco.

### 4.4 Proceso, bandeja y página

- **Proceso del usuario, no servicio.** Las fuentes no necesitan administrador, así que un servicio solo agregaría instalación privilegiada.
- **Página en el navegador, no ventana propia.** Tauri o Electron agregan peso y un paso de compilación para mostrar lo mismo.
- **HTML, CSS y JavaScript sin framework.** Es una sola pantalla. Se incluye en el ejecutable y no carga nada de internet.
- **Server-Sent Events y no WebSocket.** Los datos van en un solo sentido y el navegador reconecta solo.
- **Una instancia.** Al abrirlo de nuevo se reconoce al que ya está corriendo y se abre su página. Usa el primer puerto libre entre 8787 y 8796.
- **Inicio con Windows:** apagado por defecto; escribe un valor en `HKCU\...\Run` solo cuando el usuario lo elige.

### 4.5 La página no debe ensuciar la medición

Las animaciones comparten un reloj de 25 cuadros por segundo y se detienen si la página no tiene el foco o está oculta. Una animación CSS infinita se redibuja a la frecuencia del monitor, y a 240 Hz eso aparecía en el consumo de la GPU que se está mostrando. Con «reducir movimiento» activado en Windows se quitan la entrada y los puntos en circulación.

### 4.6 Seguridad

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
| D9 | **Quitar los valores típicos** de ventiladores, luces, discos, RAM y placa madre | Eran aproximaciones sin forma de comprobarlas; un número inventado al lado de uno medido le quita valor a los dos | Mostrarlos marcados como estimados |
| D10 | 80 Plus Titanium afuera de la lista | Las fuentes consultadas no coinciden en sus valores a 230 V | Elegir una al azar |

## 6. Próximos pasos posibles

1. GPU AMD medida con ADLX, e investigar el equivalente de Intel.
2. Acceso desde el celular en la red local, apagado por defecto y con clave.
3. Consumo aproximado por programa.
