# wattscope

Muestra cuánta electricidad usa tu PC con Windows ahora mismo: qué consume cada componente, cuánta energía lleva y cuánto cuesta. **Solo cuenta lo que mide un sensor real.** Lo que no se puede medir aparece como «Sin sensor», nunca con un número inventado.

![Diagrama en vivo: del enchufe a la fuente y de ahí a cada componente, con los watts medidos](docs/img/flow.png)

![Medidor de energía, costo, sesiones, barras por hora y gráfico de los últimos 5 minutos](docs/img/history.png)

## Cómo usarlo

Hace falta Windows 11 de 64 bits. No pide permisos de administrador ni instala drivers.

1. Instalá [Rust](https://rustup.rs) y compilalo:

   ```powershell
   cargo build --release
   ```

2. Abrí `target\release\wattscope.exe`. Es un solo archivo: lo podés copiar a donde quieras, también a otra PC.
3. Se abre la página en el navegador y queda un ícono al lado del reloj. Desde ahí se vuelve a abrir, se elige si arranca con Windows y se cierra.

El ejecutable no está firmado. Si lo pasás a otra PC, Windows puede mostrar un aviso de SmartScreen la primera vez.

## Qué se puede medir

| Componente | De dónde sale el dato | Sin esa fuente |
|---|---|---|
| Procesador, total y por núcleo | Windows (Energy Meter) o HWiNFO | Sin sensor |
| Placa de video NVIDIA | Driver de NVIDIA | Sin sensor |
| Placa de video de otra marca | Windows da un porcentaje de su límite; si cargás ese límite, se **estima** y se marca con ≈ | Sin sensor |
| Memoria RAM | HWiNFO abierto (DDR5), o Windows en algunos equipos | Sin sensor |
| Discos | No tienen sensor: se ve su actividad y el máximo que declara cada NVMe | |
| Ventiladores | No tienen sensor: con HWiNFO se ve a cuánto giran | |
| Placa madre y luces | No tienen sensor | |
| Total en el enchufe | Enchufe inteligente Shelly o con Tasmota | Solo se sabe que es más que la suma de los sensores |

La energía y el costo suman solo lo medido. Una estimación nunca entra en el historial.

## Mejoras opcionales

- **HWiNFO:** abrilo y activá *Shared Memory Support* en su configuración para sumar la RAM DDR5 y las RPM. La versión gratuita lo apaga cada 12 horas.
- **Fuente de alimentación:** si elegís la tuya en **Tu PC**, se calcula cuánto pierde en calor, con la curva del fabricante o el mínimo de su certificación 80 Plus.
- **Enchufe inteligente:** mide el total real por la red local, sin nube ni contraseña. Se probó con un simulador, todavía no con un equipo real.

## Privacidad

- No hay cuentas ni telemetría. La página solo se puede abrir desde la misma PC.
- La configuración y el historial son dos archivos de texto en `%LOCALAPPDATA%\wattscope`. La variable `WATTSCOPE_DATA` permite usar otra carpeta.
- Para borrar todo: destildá *Iniciar con Windows*, cerralo y eliminá esa carpeta y el ejecutable.

## Reportar un problema

En **Tu PC**, el botón *Copiar informe técnico* junta lo que expone tu equipo, sin números de serie ni datos personales. Pegalo en un [issue](https://github.com/wolkowyski/wattscope/issues). También sirve si todo anda bien en un equipo distinto de los que figuran en [las pruebas](docs/RESEARCH.md).

## Desarrollo

```powershell
cargo test
```

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): cómo está hecho y por qué.
- [docs/RESEARCH.md](docs/RESEARCH.md): fuentes evaluadas, mediciones y validaciones pendientes.

Licencia [MIT](LICENSE).
