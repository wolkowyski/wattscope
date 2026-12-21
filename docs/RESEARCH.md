# Investigación

Evidencia que respalda [ARCHITECTURE.md](ARCHITECTURE.md). Las mediciones son de un solo equipo y de pruebas cortas: sirven para decidir la dirección, no como validación completa.

## Equipo de prueba

| Componente | Modelo |
|---|---|
| CPU | AMD Ryzen 5 7600 (iGPU desactivada o no expuesta a Windows) |
| GPU | NVIDIA RTX 3090 (EVGA FTW3 Ultra), driver 591.86 |
| Placa madre | Gigabyte B650 Gaming X AX (Super I/O ITE IT8689E) |
| RAM | 2 × DDR5 Kingston (KF556C40-16 + KF564C32-32) |
| Discos | 3 × NVMe Kingston |
| Fuente | be quiet! Straight Power 12 1000 W, 80 Plus Platinum, ATX 3.1 |
| SO | Windows 11 Pro 10.0.26200 |

### Eficiencia de las fuentes de alimentación

Straight Power 12, valores a 230 V de la [ficha oficial de be quiet!](https://www.bequiet.com/en/powersupply/4109) (artículo BN516, ATX 3.1). BN516 es la variante para Estados Unidos; la de 1000 W para el resto del mundo es BN527 y se asume que usa la misma plataforma.

| Modelo | 2 % | 10 % | 20 % | 50 % | 100 % |
|---|---|---|---|---|---|
| 750 W | 65,0 | 88,3 | 92,6 | 93,8 | 92,9 |
| 850 W | 61,0 | 89,2 | 93,1 | 94,0 | 92,3 |
| 1000 W | 64,0 | 88,1 | 92,2 | 93,9 | 91,8 |
| 1200 W | 65,0 | 89,0 | 93,1 | 93,7 | 92,4 |
| 1500 W | 65,0 | 90,5 | 93,1 | 93,9 | 91,9 |

Mínimos de 80 Plus a 230 V (UE), según [Wikipedia](https://en.wikipedia.org/wiki/80_Plus) y [Tom's Hardware](https://www.tomshardware.com/news/what-80-plus-levels-mean,36721.html):

| Certificación | 20 % | 50 % | 100 % |
|---|---|---|---|
| 80 Plus | 82 | 85 | 82 |
| Bronze | 85 | 88 | 85 |
| Silver | 87 | 90 | 87 |
| Gold | 90 | 92 | 89 |
| Platinum | 92 | 94 | 90 |

Titanium quedó afuera: Wikipedia da 90/93/95/91 y Tom's Hardware 90/94/96/94. La certificación no define valores por debajo del 20 %, así que ahí no se calcula nada.

## Fuentes evaluadas

| Fuente | Qué da | Admin | Resultado | Licencia |
|---|---|---|---|---|
| HWiNFO, memoria compartida | Todo, incluida potencia de cada DIMM DDR5 | No (HWiNFO corre como admin) | Funciona; la versión gratuita la apaga cada 12 h | Propietaria; el EULA prohíbe la ingeniería inversa |
| HWiNFO, Gadget (registro) | Solo los sensores marcados a mano, como texto | No | Descartado: configuración manual, entradas que desaparecen si un sensor falla | Propietaria |
| LibreHardwareMonitor 0.9.6 | CPU, GPU; DIMM sin potencia | Sí (PawnIO) | Coincide con HWiNFO; útil como referencia | MPL-2.0 |
| PawnIO | Acceso a MSR/SMBus | Sí | No hace falta: Windows ya expone RAPL | Driver firmado; módulos LGPL-2.1 |
| **Windows Energy Meter** (PDH, `\Energy Meter(*)\Power`) | Paquete y núcleos de la CPU, en mW | **No** | ✅ Elegido para CPU | Parte de Windows |
| **NVML** (`nvml.dll` del driver) | Potencia de placa de la GPU, en mW | **No** | ✅ Elegido para GPU NVIDIA | Parte del driver NVIDIA |

## Mediciones

### HWiNFO vs LHM vs NVML (lectura simultánea a 1 Hz, promedios en W)

| Fase | CPU HWiNFO | CPU LHM | CPU PPT | RAM (2 DIMM) | GPU HWiNFO | GPU LHM | GPU NVML |
|---|---|---|---|---|---|---|---|
| Reposo (20 s) | 39,8 | 39,9 | 38,8 | 2,19 | 71,4 | 69,9 | 73,0 |
| Carga CPU 12 hilos (30 s) | 92,4 | 92,4 | 90,2 | 2,12 | 47,1 | 44,6 | 45,5 |
| Enfriamiento (10 s) | 34,9 | 34,3 | 34,0 | 1,80 | 35,0 | 34,0 | 33,6 |

### Windows Energy Meter vs HWiNFO (proceso sin admin)

| Fase | Energy Meter | HWiNFO `CPU Package Power` |
|---|---|---|
| Reposo | 33,2 W | 33,8 W |
| Carga CPU | 90,0 W | 91,1 W |

### wattscope vs HWiNFO vs LHM (promedios en W)

| Fase | Componente | wattscope | HWiNFO | LHM |
|---|---|---|---|---|
| Reposo (20 s) | CPU | 37,1 | 37,8 | 37,7 |
| | GPU | 62,2 | 62,4 | 62,2 |
| | RAM | 2,10 | 2,13 | — |
| Carga de CPU (25 s) | CPU | 101,7 | 103,1 | 103,0 |
| | GPU | 55,7 | 54,1 | 53,9 |
| | RAM | 2,14 | 2,16 | — |

La diferencia queda dentro del 3 % y viene de que cada programa lee en otro instante. Los tres leen los mismos sensores: esto confirma que la lectura es correcta, no la calibración del sensor. Las RPM de los cuatro ventiladores también coinciden.

Con carga de GPU de hasta 128 W, las lecturas de wattscope y `nvidia-smi` son iguales segundo a segundo (33 lecturas). Usan la misma interfaz del driver.

### GPU: porcentaje de Windows (D3DKMT) vs NVML, con carga (RTX 3090, límite de 420 W)

| Lectura | NVML | Windows | Windows × 420 W | Diferencia |
|---|---|---|---|---|
| 1 | 312,6 W | 78,3 % | 328,9 W | +5 % |
| 2 | 314,8 W | 72,7 % | 305,3 W | −3 % |
| 3 | 312,3 W | 70,8 % | 297,4 W | −5 % |

Las lecturas no son simultáneas. Sirve como respaldo para placas sin librería propia, siempre marcado como estimado.

### Contadores de Energy Meter

- `Energy` está en picowatt-hora y `Time` en milisegundos: 10 063 479 167 pWh en 1008 ms equivalen a 35,9 W, lo mismo que informa `Power`.
- `Power` ya es la energía consumida entre dos lecturas dividida por el tiempo, así que no se pierden picos.
- En el Ryzen 5 7600 aparecen el paquete y los 6 núcleos; no hay canal de RAM.

### Costo de lectura y huella

| Fuente | Lectura | Notas |
|---|---|---|
| NVML | 4 µs (Rust) | |
| HWiNFO memoria compartida | 7 µs (Rust) | |
| Energy Meter (PDH) | ~170 µs (Rust) | Picos aislados de 15–25 ms |
| LHM servidor web | 4,6 ms (Python) | JSON de 63 KB por consulta |

| Proceso | CPU | RAM privada |
|---|---|---|
| HWiNFO | 0,67 % | 67 MB |
| LibreHardwareMonitor | 0,32 % | 53 MB |
| **wattscope** | < 1 % de un núcleo | 20 MB (17 MB son `nvml.dll`) |

### Efecto de la página en la medición

Promedios de 8 s en W, con la página visible en un monitor de 240 Hz. Las lecturas tienen picos ajenos (otros programas usando la GPU), así que se descartó una tanda por versión y el resto solo sirve como indicio:

| Versión | GPU animada | GPU quieta | CPU animada | CPU quieta |
|---|---|---|---|---|
| Animaciones CSS infinitas | 44,4 | 39,1 | 40,9 | 38,4 |
| Reloj propio de 25 cuadros/s | 40,6 | 38,8 | 36,5 | 35,7 |

## Proyectos de referencia

- **[Joular Core](https://github.com/joular/joularcore)** (Ada, LGPL-3.0): librería con interfaz C. En Windows lee RAPL por EMI primero, sin admin, y, según su documentación, **solo en Windows 11**. Si no hay EMI, prueba PawnIO y luego el driver de Hubblo. Lee la GPU con NVML y ADLX. Puntos de su documentación que aplican a nosotros:
  - NVML puede devolver un promedio de alrededor de un segundo, no un valor instantáneo.
  - En APU, la potencia de la GPU incluye parte de la CPU: hay riesgo de doble conteo.
  - Los contadores RAPL desbordan y hay que corregirlo.
- **[Joular Energy Meter](https://github.com/joular/joular-energy-meter)** (C, GPL-3.0): GUI de consumo por aplicación con estimación de CO₂. Sirve para comparar enfoque y resultados.
- **[joular/powermodels](https://github.com/joular/powermodels)** (ODbL-1.0): base de modelos de potencia por dispositivo.
- **[LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor)** (MPL-2.0): `Amd17Cpu.cs` calcula la potencia del paquete como diferencia del MSR `0xC001029B` sobre el tiempo; la unidad sale de `0xC0010299`.

Del código GPL no se copia nada: se estudian el enfoque y los resultados, y se usan como referencia de comparación.

## Validaciones pendientes

| # | Qué falta comprobar | Cómo |
|---|---|---|
| 1 | GPU a 300 W o más contra HWiNFO | Juego o benchmark con lectura simultánea |
| 2 | Volver de suspensión | El código descarta los intervalos largos; falta probarlo en vivo |
| 3 | Otras PCs: Intel, Ryzen anteriores, notebooks, Windows 10 y Windows en otro idioma | Informe técnico de cada equipo |
| 4 | Notebooks: si leer NVML mantiene despierta la GPU dedicada | Comparar la batería con y sin wattscope |
| 5 | GPU AMD e Intel | Requiere ese hardware |
| 6 | Enchufe inteligente real | Hasta ahora solo se probó con un simulador que responde como indica la documentación de Shelly |
| 7 | Huella durante horas | Contadores del proceso |

## Correcciones a análisis externos

Revisión del 2026-12-21 sobre propuestas generadas con otros asistentes:

- **"La curva 80 Plus incluye la caída por debajo del 20 %":** la certificación no define esos puntos, salvo Titanium al 10 %. Por debajo, el valor es extrapolado.
- **"Intel IGCL permite leer potencia sin admin":** no está verificado. Queda como "por investigar".
