# Novedades

Lo más nuevo, arriba. Cada versión se baja de [Releases](https://github.com/wolkowyski/wattscope/releases).

## 0.8.0

Más formas de ver el consumo: en el reloj de Windows, en una ventana aparte, en una transmisión, en el celular y en una tarjeta para mandar.

**Prueba guiada**
- Hace trabajar a la PC por etapas (reposo, procesador, placa de video y las dos juntas) y mide cada una: el máximo real, si a la fuente le sobra y si la refrigeración alcanza.
- Se para con un botón, y se corta sola al llegar a la temperatura que elijas, aunque cierres la página.
- Se guardan las últimas veinte, para comparar antes y después de un cambio.

**Siempre a la vista**
- Los watts en el ícono al lado del reloj, con lo que va del día y las sesiones en su menú.
- Mini ventana que queda arriba de las demás, y pantalla completa para otro monitor.
- Vista transparente para OBS, y la lectura de ahora en JSON para otros programas.
- Se puede abrir en su propia ventana, sin pestañas ni barra de direcciones.

**La PC en 3D**
- Por dónde pasa el aire, según el sentido y las RPM de cada ventilador.
- La cámara se acerca a la parte que elegís, y un modo foto la guarda o la copia.
- Para armar: gabinete chico, placa de video de 2 a 4 ranuras y parada, tiras de luces y un color por conector.
- Cuando sube el consumo de una parte, un pulso recorre su cable y la parte se ilumina.

**Tarjeta de tu PC**
- Una imagen con sus partes, lo que mide en reposo, de promedio y a fondo, y lo que gasta en un mes.

**A tu gusto**
- Cuatro tintas: la de siempre, cianotipo, sepia y alto contraste. Letra más grande, relieve más suave o más fuerte, y colores que se distinguen con cualquier tipo de daltonismo.
- Las secciones de Ahora y de Historial se ordenan y se esconden.

**Celular**
- Vista propia: primero los watts, el costo y las temperaturas; los dibujos se abren al tocarlos. Usa alrededor de 1 MB por hora, la quinta parte que antes.
- Si lo permitís, empieza, termina y nombra sesiones.
- Antes de activarlo dice qué va cifrado y qué no, y muestra qué equipos están mirando.

**Para empezar**
- Una guía de cuatro pasos lleva a los primeros ajustes.
- Aviso de versión nueva, apagado hasta que lo actives. Es lo único que sale a internet.

**Correcciones**
- Un respaldo de quien nunca usó los programas o las sesiones ahora se puede restaurar. Los que ya hiciste con la 0.7 también sirven.
- La opción elegida ya no tapa el nombre de la de al lado.

## 0.7.0

La versión del historial: qué gastó la PC, cuándo, con qué programa y cuánto costó.

**Tres páginas**
- **Ahora**, con el consumo en vivo; **Historial**, con lo que ya pasó; y **Tu PC**, con la configuración. Cambiar de una a otra no corta la conexión ni vuelve a cargar nada.

**Historial**
- Día, semana, mes y año, con lo que se llevó cada parte, su costo y las temperaturas. Todo lo que se ve en la página es del período elegido.
- Comparación con el período anterior, cómo va a cerrar el mes, a qué horas la usás más y cuánto tiempo estuvo prendida sin que nadie la usara.
- A qué equivale en lámparas, heladeras, aire acondicionado y CO₂, con sus fuentes a la vista.
- Se imprime, se guarda en PDF o se baja para Excel.
- El total del enchufe se guarda como un rango estimado, aparte de lo medido.
- El precio de la luz tiene fecha: al cambiarlo, lo gastado antes conserva el que tenía.

**Programas** (apagado hasta que lo actives)
- Horas, promedio, máximo, energía y costo de toda la PC mientras usabas cada juego o programa.
- Aparte, y siempre con ≈, cuánto hizo gastar cada uno a la CPU y a la GPU.
- El gráfico marca abajo qué programa estaba en uso.
- Se guarda solo el nombre del programa, en tu PC. El celular no los ve.

**Sesiones**
- Se guardan todas, y siguen aunque se corte la luz.
- Pueden empezar solas al abrir un juego y terminar al cerrarlo.
- Se comparan de a dos, parte por parte.

**Avisos** (los que elijas)
- Temperatura alta, PC prendida sin usar, reposo más alto de lo habitual y presupuesto del mes. Los muestra Windows aunque la página esté cerrada, y también el celular con la página abierta.

**Gráfico**
- Suma las temperaturas de la CPU y de la GPU, y al arrastrar sobre él dice cuánto gastó ese rato.

**Tus datos**
- Respaldo en un solo archivo, para restaurarlo en la misma PC o en otra, y un botón para borrar lo medido.

**Correcciones**
- La energía de la GPU cuenta también lo que pasa entre dos lecturas.
- Los días cortan a la medianoche en los países con media hora de diferencia, como la India.
- Las líneas del dibujo en 3D ya no se cruzan.
