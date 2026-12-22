# wattscope

*[English](README.en.md)*

Muestra cuánta electricidad usa tu PC con Windows ahora mismo: qué consume cada componente, cuánta energía lleva y cuánto cuesta. **Lo medido y lo estimado nunca se mezclan:** si una parte tiene sensor, se muestra su dato; si no, un rango con ≈ que sale de datos publicados.

![Diagrama en vivo: del enchufe a la fuente y de ahí a cada componente, con los watts medidos](docs/img/flow.png)

![La PC dibujada como un plano técnico, con las piezas separadas y pintadas según su temperatura](docs/img/parts.png)

## Cómo usarlo

Hace falta Windows 11 de 64 bits. No pide permisos de administrador ni instala drivers.

1. Descargá `wattscope.exe` de la [última versión](https://github.com/wolkowyski/wattscope/releases/latest) y guardalo donde quieras. Es un solo archivo, sin instalador.
2. Abrilo. Como no está firmado, Windows puede mostrar un aviso de SmartScreen la primera vez.
3. Se abre la página en el navegador y queda un ícono al lado del reloj. Desde ahí se vuelve a abrir, se elige si arranca con Windows y se cierra.

Para actualizar alcanza con abrir el ejecutable nuevo: cierra el anterior y sigue con tu configuración y tu historial.

## Qué muestra

| Componente | Consumo | Además |
|---|---|---|
| Procesador | Medido, total y por núcleo | Uso y frecuencia de cada hilo; temperaturas con HWiNFO |
| Placa de video NVIDIA | Medido | Uso de cada motor (3D, copia, video), memoria dedicada y compartida, temperatura, ventiladores |
| Placa de video de otra marca | Estimado, si cargás el límite de su ficha | Lo mismo |
| Memoria RAM | Medido con HWiNFO si es DDR5; si no, estimado | Uso; watts y temperatura de cada módulo con HWiNFO |
| Discos | Estimado con lo que declara cada NVMe y su actividad | Actividad, lectura, escritura y temperatura |
| Ventiladores y bomba | Estimado por su velocidad y cuántos hay en cada conector | RPM con HWiNFO |
| Placa madre | Estimado con mediciones publicadas | Temperaturas con HWiNFO |
| Fuente | Estimado: lo que pierde en calor | Eficiencia y curva según la carga |
| Total en el enchufe | Medido con un enchufe inteligente; si no, estimado | Costo, historial, sesiones y máximos de cada parte |

La PC se ve como un plano técnico: se gira, se separan sus piezas y se pinta por consumo, temperatura o uso. Las partes son las tuyas. El gabinete, el cooler y los ventiladores se dibujan como los cargues en **Tu PC**, porque Windows no los informa.

El gráfico va de los últimos 5 minutos a las últimas 24 horas, y los sensores se leen cada 1 a 10 segundos, a elección. La página y el ícono están en español y en inglés.

El historial y la energía acumulada suman solo lo medido. En una notebook no se estima el total, porque la pantalla usa mucho y no hay datos para calcularla.

## Mejoras opcionales

- **HWiNFO:** abrilo y activá *Shared Memory Support* en su configuración para sumar la RAM DDR5, las temperaturas y las RPM. La versión gratuita lo apaga cada 12 horas; la página avisa cuando pasa.
- **Fuente de alimentación:** buscá la tuya en **Tu PC** entre más de 11.000 modelos medidos por el laboratorio de 80 PLUS. Con eso se achica el margen del total.
- **Ventiladores:** la placa madre ve conectores, no ventiladores. Si tenés varios en cadena, poné en **Tu PC** cuántos cuelgan de cada uno, dónde están y si tienen luces. Ahí también se elige la refrigeración líquida.
- **Enchufe inteligente:** mide el total real por la red local, sin nube ni contraseña. Se probó con un simulador, todavía no con un equipo real.

## Privacidad

- No hay cuentas ni telemetría. La página solo se puede abrir desde la misma PC.
- La configuración y el historial son dos archivos de texto en `%LOCALAPPDATA%\wattscope`. La variable `WATTSCOPE_DATA` permite usar otra carpeta.
- Para borrar todo: destildá *Iniciar con Windows*, cerralo y eliminá esa carpeta y el ejecutable.

## Reportar un problema

En **Tu PC**, el botón *Copiar informe técnico* junta lo que expone tu equipo, sin números de serie ni datos personales. Pegalo en un [issue](https://github.com/wolkowyski/wattscope/issues). También sirve si todo anda bien en un equipo distinto de los que figuran en [las pruebas](docs/RESEARCH.md).

## Desarrollo

Con [Rust](https://rustup.rs) instalado:

```powershell
cargo run --release
```

```powershell
cargo test
```

La lista de fuentes sale de la [exportación oficial de 80 PLUS](https://www.clearesult.com/80plus/certified-psus/all-certified-psus). Para actualizarla, descargala y corré `py scripts/psu_list.py <archivo>`.

Al subir una etiqueta `v*`, GitHub compila el ejecutable, comprueba que arranque y publica la versión.

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): cómo está hecho y por qué.
- [docs/RESEARCH.md](docs/RESEARCH.md): fuentes evaluadas, mediciones y validaciones pendientes.

Licencia [MIT](LICENSE).
