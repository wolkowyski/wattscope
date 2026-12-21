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

### Curva de eficiencia de la fuente (a confirmar)

Valores Cybenetics a 230 V que figuran en la página de be quiet! del Straight Power 12 1000 W (artículo BN516), según el resultado de una búsqueda. No pudimos abrir la página para verificarlos ni confirmar que BN516 sea la variante ATX 3.1. Hay que contrastarlos con el informe de Cybenetics del modelo exacto.

| Carga | 2 % (20 W) | 10 % (100 W) | 20 % (200 W) | 50 % (500 W) | 100 % (1000 W) |
|---|---|---|---|---|---|
| Eficiencia | 64,0 % | 88,1 % | 92,2 % | 93,9 % | 91,8 % |

Implicancia: con esta PC en reposo (~70–90 W DC, 7–9 % de carga) la fuente trabaja en la zona donde la eficiencia cae (~85–88 % interpolado). Una fuente de 1000 W pierde proporcionalmente más en reposo que con carga, y es justo el tipo de dato que la app tiene que mostrar.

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
| **sensor-probe** (spike Rust, release) | < 0,1 % de un núcleo | 19 MB (17 MB son `nvml.dll`) |

Ejecutable del spike: 179 KB, una dependencia (`windows-sys`).

Con todas las fuentes, el historial y la página abierta: 476 KB, 19 MB de RAM privada y 0,19 s de CPU en los primeros 53 s, incluido el arranque.

## Proyectos de referencia

- **[Joular Core](https://github.com/joular/joularcore)** (Ada, LGPL-3.0): librería con interfaz C. En Windows lee RAPL por EMI primero, sin admin, y, según su documentación, **solo en Windows 11**. Si no hay EMI, prueba PawnIO y luego el driver de Hubblo. Lee la GPU con NVML y ADLX. Puntos de su documentación que aplican a nosotros:
  - NVML puede devolver un promedio de alrededor de un segundo, no un valor instantáneo.
  - En APU, la potencia de la GPU incluye parte de la CPU: hay riesgo de doble conteo.
  - Los contadores RAPL desbordan y hay que corregirlo.
- **[Joular Energy Meter](https://github.com/joular/joular-energy-meter)** (C, GPL-3.0): GUI de consumo por aplicación con estimación de CO₂. Sirve para comparar enfoque y resultados.
- **[joular/powermodels](https://github.com/joular/powermodels)** (ODbL-1.0): base de modelos de potencia por dispositivo. Es candidata para el catálogo de estimaciones.
- **[LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor)** (MPL-2.0): `Amd17Cpu.cs` calcula la potencia del paquete como diferencia del MSR `0xC001029B` sobre el tiempo; la unidad sale de `0xC0010299`.

Del código GPL no se copia nada: se estudian el enfoque y los resultados, y se usan como referencia de comparación.

## Validaciones pendientes

| # | Qué hay que demostrar | Cómo |
|---|---|---|
| 1 | NVML coincide con HWiNFO bajo carga alta sostenida (300 W o más) | Juego o benchmark durante 2–5 min con lectura simultánea |
| 2 | Lectura de EMI directa (IOCTL) vs contador PDH | Comparar precisión, costo y los picos de 15–25 ms; Microsoft no recomienda los contadores de rendimiento para lecturas de alta frecuencia |
| 3 | Comportamiento al volver de suspensión y al cerrar HWiNFO a mitad de la lectura | El código ya lo contempla (intervalos largos sin energía, datos viejos descartados); falta probarlo |
| 4 | ~~Enumerar instancias de Energy Meter~~ | Hecho: se leen todas con `PdhGetFormattedCounterArrayW` y el nombre en inglés. Falta probar en Windows en otro idioma |
| 5 | Disponibilidad en otras PCs: Intel, Ryzen más viejos, notebooks, Windows 10, máquinas virtuales | Correr `sensor-probe diagnose` en equipos prestados y juntar los informes |
| 6 | Varias GPU (iGPU + dGPU) sin doble conteo | Equipo con iGPU activa |
| 7 | Huella sostenida del recolector durante 30–60 min | Contadores de proceso |
| 8 | ~~Detección de hardware sin admin~~ | Hecho en esta PC: RAM, placa madre, discos y GPU |
| 9 | ADLX en GPU AMD e interfaz equivalente en Intel | Requiere hardware AMD/Intel |
| 10 | Enchufe inteligente | Probar con un Shelly o un Tasmota real; el formato sale de su documentación |
| 11 | Consumos típicos de ventiladores, discos, RAM y placa madre | Contrastar con un medidor de pared; hoy son aproximaciones propias |

## Correcciones a análisis externos

Revisión del 2026-12-21 sobre propuestas generadas con otros asistentes:

- **"La curva 80 Plus incluye la caída por debajo del 20 %":** la certificación no define esos puntos, salvo Titanium al 10 %. Por debajo, el valor es extrapolado.
- **"Intel IGCL permite leer potencia sin admin":** no está verificado. Queda como "por investigar".
- **"85–90 % del consumo de esta PC queda medido":** es plausible, pero hay que calcularlo con datos reales una vez que estén las estimaciones.
- **"UI con React":** no está decidido. Ver ARCHITECTURE §4.7.
