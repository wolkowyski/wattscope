# wattscope

Monitor de consumo eléctrico de una PC con Windows, en tiempo real, por componente y en total: cuántos watts consume ahora, cuánta energía consumió y cuánto cuesta, siempre indicando qué parte está **medida** y qué parte está **estimada**.

> Estado: **investigación y prototipo**. Todavía no hay aplicación usable; hay un spike que valida la lectura de sensores.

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
| [spikes/sensor-probe](spikes/sensor-probe) | Prototipo descartable: lee CPU (Windows Energy Meter), GPU (NVML) y RAM (HWiNFO opcional) |

## Probar el spike

Requiere Windows 11 y Rust estable.

```powershell
cargo run -p sensor-probe --release -- 30
```

Imprime una lectura por segundo durante 30 segundos. Las fuentes que no estén disponibles se marcan como `n/d`.

Para ver los datos en vivo en el navegador (prototipo visual descartable, solo en `127.0.0.1`):

```powershell
cargo run -p sensor-probe --release -- serve
```

Y abrí <http://127.0.0.1:8787>.

## Licencia

[MIT](LICENSE).
