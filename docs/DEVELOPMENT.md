# Desarrollo

*[English](DEVELOPMENT.en.md)*

## Compilar y probar

Con [Rust](https://rustup.rs) instalado:

```powershell
cargo run --release
```

```powershell
cargo test
```

```powershell
node --test "web/*/*.test.js" web/page.test.js
```

```powershell
node --test web/browser.test.js
```

Las de la página usan Node, sin paquetes. Comprueban las cuentas del historial, que en el dibujo de la PC ninguna pieza atraviese a otra (en todos los gabinetes, placas y refrigeraciones) y que todo esté en los dos idiomas. La última abre la demo en el Chrome o el Edge que tengas, sin ventana, y revisa que cada página ande sin errores, entre desde un celular hasta un monitor grande y se lea con todas las tintas.

## Las imágenes del README

`node scripts/pictures.js` saca de nuevo las capturas, en los dos idiomas, y con un nombre detrás, solo esa. Las que se mueven (`flow`, `parts` y `part`) se arman con Python y [Pillow](https://pillow.readthedocs.io).

`node scripts/drawings.js` dibuja los esquemas, los botones y los íconos, para fondo claro y oscuro.

## La lista de fuentes

Sale de la [exportación oficial de 80 PLUS](https://www.clearesult.com/80plus/certified-psus/all-certified-psus). Para actualizarla, descargala y corré `py scripts/psu_list.py <archivo>`.

## La demo

`node demo/build.mjs target/demo` arma la misma página con unos minutos grabados en la PC de desarrollo y un historial de ejemplo, sin nada detrás: cualquier servidor de archivos la muestra. El workflow *Demo* la publica en GitHub Pages.

## Publicar una versión

Al subir una etiqueta `v*`, GitHub compila el ejecutable, comprueba que arranque y prepara un borrador con lo que dicen de esa versión `CHANGELOG.md` y `CHANGELOG.en.md`. Falta firmarlo, y eso lo publica:

```powershell
.\packaging\sign.ps1 -Version 1.0.0
```

`packaging/winget.ps1 -Version 1.0.0` escribe y valida los manifiestos de winget de una versión ya publicada.
