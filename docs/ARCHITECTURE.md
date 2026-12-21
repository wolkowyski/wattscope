# Arquitectura

Documento vivo. Cada decisión lleva su porqué; las que todavía no se tomaron figuran como **pendientes**. La evidencia que respalda estas decisiones está en [RESEARCH.md](RESEARCH.md).

## 1. Objetivo

Que cualquier persona con una PC con Windows pueda responder, sin instalar nada raro ni dar permisos de administrador:

- ¿Cuántos watts consume mi PC ahora, y qué componente consume más?
- ¿Cuánta energía consumió hoy, este mes o en una sesión (un juego, una IA local, un render)?
- ¿Cuánto me cuesta en pesos dejarla prendida 24 horas?
- ¿Qué parte del total está medida y qué parte es estimada?

## 2. Principios

| Principio | Consecuencia concreta |
|---|---|
| Liviano | Objetivo de consumo propio: < 0,1 % de CPU y < 30 MB de RAM para el recolector. Lectura a 1 Hz. Cada dependencia nueva se justifica. |
| Sin administrador | Las fuentes por defecto son interfaces de usuario: contadores de Windows y librerías de los drivers. Las que piden admin o drivers de terceros son opcionales. |
| Local-first | Sin nube ni cuentas. El acceso remoto es opcional, solo en la red local y apagado por defecto. |
| Honesto | Cada valor lleva fuente y nivel de confianza. El total se presenta como rango y separa medido, estimado y desconocido. |
| Degradar sin romper | Ausencia de una fuente = se usa la siguiente o se estima; jamás un crash. |

## 3. Alcance

**v1 (MVP)**

- Windows 11 x64, una PC, todo local.
- CPU Intel/AMD medida con Windows Energy Meter; estimada si no está disponible.
- GPU NVIDIA medida con NVML; otras GPU estimadas con el porcentaje que informa Windows.
- Total desde el enchufe medido si hay un enchufe inteligente en la red local (Shelly o Tasmota).
- RAM: lectura opcional de HWiNFO; por defecto, estimación.
- Resto de componentes y fuente de alimentación: estimación con presets.
- Dashboard en vivo, historial, energía acumulada y costo.

**Fuera de la v1:** Linux/macOS, varias PCs, nube, alertas, control de hardware (límites de potencia, undervolt), GPU AMD/Intel medidas (son el siguiente paso).

## 4. Vista general

```
┌────────────────────────── recolector (proceso de usuario, Rust) ─────────────────────────┐
│                                                                                           │
│  Descubrimiento ──► Proveedores ──► Motor de energía ──► Almacenamiento ──► API local    │
│  (qué hay y qué     (EMI, NVML,     (normaliza, deduplica,  (SQLite)          (HTTP + WS) │
│   puede reportar)    HWiNFO, ...)    integra, estima, AC)                                 │
└───────────────────────────────────────────────────────────────────────────────┬───────────┘
                                                                                │
                                          UI de escritorio  ◄───────────────────┤
                                          UI web en la red local (opcional) ◄───┘
```

### 4.1 Modelo de proceso

**Decisión:** el recolector es un proceso normal de la sesión del usuario, con ícono en la bandeja e inicio automático opcional.

**Por qué:** las fuentes principales no requieren admin, así que un servicio de Windows solo agregaría instalación privilegiada y complejidad. (Se había considerado un servicio cuando la CPU dependía de PawnIO; esa necesidad desapareció.)

### 4.2 Descubrimiento de hardware y capacidades

Al iniciar se detectan los dispositivos (CPU, GPU, módulos de RAM, discos, placa madre) y, por separado, **qué puede reportar cada uno** (potencia, energía acumulada, uso, RPM…). Detectar un componente no implica poder medirlo.

Mecanismos sin admin, validados en el equipo de prueba: SMBIOS mediante `GetSystemFirmwareTable` (RAM y placa madre), `D3DKMTEnumAdapters2` (GPU dedicadas; las integradas se descartan por su poca memoria propia) e `IOCTL_STORAGE_QUERY_PROPERTY` (tipo de disco y, en NVMe, la potencia máxima que declara el propio disco). Lo que Windows no puede ver (fuente, ventiladores, bomba, RGB) se le pregunta al usuario.

### 4.3 Proveedores y cadena de respaldo

Todos los proveedores implementan una misma interfaz (un trait de Rust). Cada componente usa el primer proveedor disponible de su cadena:

| Componente | 1. Nativo, sin admin | 2. Opcional | 3. Respaldo | Estado |
|---|---|---|---|---|
| CPU | Windows Energy Meter (EMI / RAPL) | HWiNFO / LHM | TDP × curva de uso | ✅ validado en Ryzen 7600 |
| GPU NVIDIA | NVML (carga dinámica de `nvml.dll`) | HWiNFO / LHM | % del límite según Windows × límite | ✅ reposo y carga |
| GPU AMD | ADLX (incluido en el driver AMD) | HWiNFO / LHM | % del límite según Windows (D3DKMT) × límite | ⏳ respaldo validado solo contra NVIDIA; ADLX sin probar |
| GPU Intel | Por investigar | HWiNFO / LHM | % del límite según Windows (D3DKMT) × límite | ⏳ respaldo validado solo contra NVIDIA |
| RAM | Canal DRAM de Energy Meter (algunos Intel) | HWiNFO (PMIC DDR5) | Tipo × cantidad de módulos | ✅ HWiNFO y respaldo · ⏳ canal DRAM sin probar |
| Discos | — | — | Tipo y potencia declarada × actividad (contadores de Windows) | ✅ detección · estimación sin contrastar |
| Ventiladores, bomba, RGB, placa madre | — | RPM de HWiNFO | Lo que carga el usuario | ✅ respaldo · ⏳ RPM sin probar |
| Total desde la pared | Enchufe inteligente (Shelly, Tasmota) | — | DC + pérdidas de la fuente | ✅ respaldo · ⏳ enchufe sin probar con uno real |

**Por qué este orden:** primero lo que no exige instalar ni elevar nada; los programas de terceros quedan como mejora opcional, nunca como requisito.

### 4.4 Motor de energía

Reglas que el motor tiene que cumplir:

1. **Modelo común.** Todo proveedor entrega lecturas normalizadas: dispositivo, magnitud (W o J), valor, fuente, nivel de confianza y marca de tiempo. Los tipos definitivos se cierran al implementar el núcleo.
2. **Energía antes que potencia.** Si la fuente da energía acumulada (RAPL), se usa la diferencia entre lecturas, que es exacta para el intervalo. El contador `Power` de Energy Meter ya entrega esa diferencia dividida por el tiempo. Los intervalos de más de 10 s (suspensión) no suman energía.
3. **Desbordes de contador.** Los contadores acumulativos dan la vuelta; el motor detecta y corrige el desborde.
4. **Sin doble conteo.** La GPU integrada está dentro del paquete de la CPU; los ventiladores de la GPU están dentro de la potencia de placa. En algunos AMD de varios chips cada chip repite el contador del socket: los paquetes con la misma energía acumulada se cuentan una sola vez.
5. **Niveles de confianza:**

   | Nivel | Significado |
   |---|---|
   | Medido | Lo reporta un sensor |
   | Estimado por modelo | Especificación + actividad en vivo |
   | Declarado | Valor fijo de preset o del usuario |
   | Desconocido | Se muestra explícitamente, no se oculta |

6. **Consumo desde la pared (AC).** Total DC ÷ eficiencia de la fuente a esa carga. Sin medidor externo se rotula siempre como **AC estimado**.
7. **Consumo por proceso.** Reparto aproximado según uso de CPU y GPU por proceso. Siempre rotulado como aproximado: el uso no escala lineal con los watts.

### 4.5 Estimaciones

**Decisión:** no construir una base de datos de miles de modelos. Se usan pocos datos y bien respaldados:

- **Modo básico (por defecto):** el usuario elige su fuente (potencia nominal + certificación 80 Plus) y un preset de extras (oficina / gamer / entusiasta con AIO y RGB).
- **Modo avanzado (opcional):** cantidad y tamaño de ventiladores, bomba, LEDs, modelo de fuente con curva real.
- **Catálogo** en archivos de datos versionados (no código), con la fuente de cada número. Se evaluará reutilizar [joular/powermodels](https://github.com/joular/powermodels) (licencia ODbL: exige atribución y compartir igual).
- **Curvas 80 Plus:** la certificación define la eficiencia al 20, 50 y 100 % de carga (Titanium además al 10 %). Por debajo de esos puntos el valor es extrapolado y se marca como tal. Se interpolan las **pérdidas en watts**, no la eficiencia: crecen casi en línea recta, y así el cálculo en reposo no queda exagerado (a 60 W en una fuente de 1000 W da ~83 % en lugar de ~76 %).
- **Calibración opcional en dos puntos:** con un medidor de pared, el usuario carga una lectura en reposo y otra con carga, y el motor ajusta las pérdidas y extras de esa PC.

Las fórmulas físicas (por ejemplo, la relación cúbica entre RPM y potencia de un ventilador) son aproximaciones y alimentan estimaciones, nunca mediciones.

### 4.6 Almacenamiento

**Decisión:** archivos de texto en `%LOCALAPPDATA%\wattscope`: `config.txt` (`clave=valor`) y `energy.csv`, que agrega una línea cada 5 minutos con la energía consumida.

**Por qué:** hoy solo se guarda energía por hora, unos 3 MB por año. Alcanza con sumar las líneas al arrancar, no agrega dependencias y casi no escribe en disco. **SQLite** (la decisión anterior) vuelve a tener sentido si se guarda el detalle por segundo o por componente.

### 4.7 Interfaz

**Pendiente.** Lo decidido hasta ahora:

- El recolector expone una API local (HTTP + Server-Sent Events) y es independiente de la UI. Rechaza pedidos cuyo `Host` u `Origin` no sea el propio, porque otras páginas abiertas en el navegador también pueden llamar a `127.0.0.1`.
- El prototipo usa HTML, CSS y JavaScript sin framework ni paso de compilación.
- La misma interfaz web sirve para el escritorio y para el celular en la red local, así que no hace falta una app móvil nativa.
- Para el escritorio, la candidata es Tauri: usa el WebView2 que ya trae Windows 11.
- **Framework de frontend sin decidir.** Opciones: React (más ecosistema, más peso) o alternativas que compilan a JS mínimo (Svelte, Solid, o TypeScript sin framework con uPlot para gráficos). Se decide al llegar a la fase de UI, con el principio de liviandad como criterio.
- El acceso remoto queda desactivado por defecto; si se activa, solo en la red local y con token.

## 5. Registro de decisiones

| # | Fecha | Decisión | Por qué | Alternativas descartadas |
|---|---|---|---|---|
| D1 | 2026-12-21 | Rust para el recolector | Binario nativo chico, consumo mínimo, sin runtime | Python (más simple, más pesado), .NET |
| D2 | 2026-12-21 | CPU con Windows Energy Meter | Nativo, sin admin, coincide con HWiNFO a ±1 W | PawnIO (driver + admin), HWiNFO (12 h en la versión gratuita) |
| D3 | 2026-12-21 | GPU NVIDIA con NVML cargada en tiempo de ejecución | Sin admin, 4 µs por lectura, el ejecutable abre igual sin NVIDIA | Enlazar `nvml.dll` al compilar |
| D4 | 2026-12-21 | HWiNFO solo como fuente opcional | La RAM es ~1–2 % del total; no justifica depender de HWiNFO ni del límite de 12 h | Gadget por registro (marcado manual, poco robusto) |
| D5 | 2026-12-21 | No hacer ingeniería inversa de HWiNFO | Su EULA la prohíbe | — |
| D6 | 2026-12-21 | Proceso de usuario, no servicio | Sin admin no hace falta servicio | Servicio de Windows |
| D7 | 2026-12-21 | `windows-sys` como único binding de Windows | Bindings sin capas, compila rápido | `windows` (más pesado), `nvml-wrapper` (dependencia extra para 3 funciones) |
| D8 | 2026-12-21 | Joular Core como referencia, no como dependencia | Agrega una librería en Ada con obligaciones LGPL; nuestro stack queda más chico implementando adaptadores propios | Integrarlo por FFI |
| D9 | 2026-12-21 | Nombre: **wattscope** | Elegido por el autor. Libre en crates.io; hay repos chicos homónimos en GitHub, ninguno de monitoreo de PC con Windows | — |
| D10 | 2026-12-21 | Licencia MIT | Permisiva y simple; compatible con usar como referencia proyectos MPL/LGPL/GPL sin copiar su código. Si en algún momento se porta un archivo de LHM, ese archivo mantiene MPL-2.0 | Apache-2.0 / MIT+Apache (agrega concesión explícita de patentes), GPL (obliga a derivados a ser GPL) |
| D11 | 2026-12-21 | Historial en archivo de texto en lugar de SQLite | Solo se guarda energía por hora; sin dependencias y con poca escritura en disco | SQLite (se retoma si hace falta más detalle) |
| D12 | 2026-12-21 | Preguntarle al usuario solo lo que Windows no puede detectar | Discos, RAM, GPU y placa madre se leen sin admin | Formulario con todos los componentes |
| D13 | 2026-12-21 | Enchufe inteligente por su API local | Convierte el total en una medición, sin nube ni costo de servicio | Calibración manual en dos puntos (queda como alternativa) |

## 6. Roadmap

1. **Investigación y spike** *(en curso)*: fuentes, mediciones, licencias, validaciones pendientes.
2. **Núcleo:** modelo común, proveedores CPU/GPU/HWiNFO, descubrimiento, motor de energía con tests (TDD en la lógica de dominio).
3. **Persistencia y API local:** SQLite, retención, HTTP + WebSocket.
4. **Interfaz:** dashboard en vivo, asistente de primer arranque, historial y costo.
5. **Extras:** consumo por proceso, ADLX, calibración, acceso desde el celular, perfiles comunitarios.

## 7. Pendientes de decisión

- Idioma de la documentación pública (hoy en español).
- Framework de frontend (ver 4.7).
