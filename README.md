# wattscope

Monitor de consumo eléctrico de una PC con Windows, en tiempo real, por componente y en total: cuántos watts consume ahora, cuánta energía consumió y cuánto cuesta, siempre indicando qué parte está **medida** y qué parte está **estimada**.

> Estado: **prototipo funcional**. Mide y estima el consumo en vivo, guarda el historial y se ve en el navegador; todavía no hay instalador ni ícono en la bandeja.

## Principios

- **Liviano:** consumo propio despreciable, pocas dependencias, sin procesos extra corriendo.
- **Sin administrador por defecto:** solo interfaces que Windows y los drivers del fabricante ya exponen.
- **Local-first:** nada sale de la PC salvo que el usuario active el acceso remoto en su red.
- **Honesto:** cada valor dice de dónde sale y qué tan confiable es; lo que no se conoce se muestra como desconocido.
- **Degradar sin romper:** si una fuente no existe en una PC, se usa la siguiente o se estima; nunca se cae.

## Estructura

| Ruta | Contenido |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Decisiones de arquitectura, alcance y roadmap |
| [docs/RESEARCH.md](docs/RESEARCH.md) | Evidencia: fuentes evaluadas, mediciones, licencias y validaciones pendientes |
| [spikes/sensor-probe](spikes/sensor-probe) | Prototipo: recolector en Rust y página web en vivo |

## Qué mide y qué estima

| Componente | De dónde sale | Tipo |
|---|---|---|
| CPU, total y por núcleo | Windows Energy Meter | Medido |
| GPU NVIDIA | Driver (NVML) | Medido |
| GPU de otras marcas | Porcentaje de su límite que informa Windows × límite que carga el usuario | Estimado |
| RAM | HWiNFO si está abierto (DDR5); si no, valor típico por módulo | Medido o estimado |
| Discos | Tipo de disco, potencia que declara cada NVMe y actividad en vivo | Estimado |
| Ventiladores, bomba, RGB y placa madre | Lo que carga el usuario; las RPM de HWiNFO lo afinan | Estimado |
| Total desde el enchufe | Enchufe inteligente si hay; si no, eficiencia de la fuente | Medido o estimado |

## Probarlo

Requiere Windows 11 y Rust estable. No pide permisos de administrador.

```powershell
cargo run -p sensor-probe --release -- serve
```

Abrí <http://127.0.0.1:8787> y completá la sección **Tu PC** con tu fuente y tus ventiladores. La página solo es accesible desde esta PC.

- **Datos:** la configuración y el historial quedan en `%LOCALAPPDATA%\wattscope`, en dos archivos de texto. La variable `WATTSCOPE_DATA` permite usar otra carpeta.
- **Enchufe inteligente (opcional):** funciona con Shelly y con cualquiera que use Tasmota, por la red local y sin contraseña. Todavía no se probó con un equipo real.

## Informe de diagnóstico

Muestra qué expone cada PC. Sirve para saber cómo se comporta wattscope en otros procesadores y placas; no incluye números de serie ni datos personales.

```powershell
cargo run -p sensor-probe --release -- diagnose
```

## Licencia

[MIT](LICENSE).
