# Novedades

Lo más nuevo, arriba. Cada versión se baja de [Releases](https://github.com/wolkowyski/wattscope/releases). [In English](CHANGELOG.en.md).

## 1.0.1

Los números de una PC en reposo, más completos y más honestos.

- **La eficiencia de la fuente, con todo su margen.** El rango que mostraba era más angosto de lo que se puede asegurar. Lo que pierde y el total ya estaban bien calculados.
- **Los aparatos USB cuentan.** El teclado, el mouse, la cámara y lo demás que alimenta la PC se suman a la placa madre. Ninguno mide lo que usa, pero cada uno declara lo más que puede usar: de ahí sale el rango.
- **La RAM se recuerda.** Si HWiNFO se cierra o se le cumplen las 12 horas, wattscope usa lo que ya midió en tu memoria, y no un rango para cualquiera. Si cambiás los módulos, empieza de nuevo.

## 1.0.0

Un programa con su propia ventana, y todo lo que sale de tu PC, cifrado o firmado. Trae también lo de la 0.16.0, que no se publicó por separado.

- **Su propia ventana.** wattscope abre como cualquier programa, sin navegador ni direcciones a la vista. Recuerda dónde la dejaste, su barra toma el color de la página y, si la cerrás, sigue midiendo al lado del reloj. El que prefiera el navegador tiene la misma página en `http://127.0.0.1:8787`.
- **Lo que ve tu celular viaja cifrado,** también en el wifi de tu casa. La clave sale del código de la pantalla y nunca pasa por la red. Por eso **hay que escanearlo otra vez**, una sola, en cada teléfono y en las otras PC. Home Assistant y otros programas siguen leyendo `now.json`, y nada más que eso.
- **Las actualizaciones van firmadas.** Desde esta versión, wattscope instala solo lo que está firmado con una clave que no está en GitHub: aunque alguien entrara ahí, no podría mandarte otra cosa.
- **El 3D, con más detalle.** La placa de video, el procesador, la RAM, el SSD, la fuente y la placa madre tienen muchas más piezas, con metal cepillado, plástico, silicio y circuitos que se distinguen, y sombra en los rincones. Al abrir una parte, sus piezas salen una por una.
- **Cómo funciona, paso a paso.** Debajo de cada parte, cuatro pasos que se mueven: qué hace el procesador con cada instrucción, cómo arma una imagen la placa de video, cómo guarda un SSD, cómo salen 12 V de un enchufe de 220.
- **Cómo gastar menos,** en el Historial. Junta lo que tu PC gastó de más en 30 días y lo ordena por cuánto te ahorraría: suspenderla cuando queda sola, cerrar lo que trabaja de fondo, un límite para la placa de video o mover horas a una franja más barata. Si no hay nada para ahorrar, lo dice.
- **La puerta del celular aguanta más.** Un equipo que mandaba su pedido letra por letra podía ocupar un lugar durante horas; ahora tiene 5 segundos.
- **Los programas que dibujan con WebView2** figuran con su nombre en «Quién la hace trabajar ahora», en lugar de «Microsoft Edge WebView2».
- Por dentro, el código está ordenado en carpetas por tema, y lo que no se usaba se fue.

## 0.16.0

Todo se entiende de un vistazo, y cada parte de la PC se puede abrir.

- **Cada parte, sola.** Al tocar una, la cámara va hasta ella y el resto desaparece. La girás, la abrís y ves qué tiene adentro, con los nombres. Al lado hay algo para probar: bajarle la tensión al procesador, el límite a la placa de video, la velocidad a un ventilador. Y la física que hay detrás, con los números de ese momento. Por dentro es una típica, no una foto de la tuya. Cada una tiene su dirección, y se vuelve con el botón de atrás del navegador.
- **¿Y si le pongo esto?,** en Tu PC. Elegís otra placa, otro procesador, discos o un monitor, y dice si tu fuente lo aguanta, con cuánto margen, y cuánto sumaría por mes con tus horas de uso. Los watts son los que declaran NVIDIA, AMD e Intel.
- **La bienvenida sigue a la mano.** La PC se arma sola al entrar y después la cámara va pegada al scroll. Debajo de los watts está la última hora. La fuente, el precio de la luz y el gabinete se contestan ahí mismo, y los pasos de HWiNFO se guardan solos si ya lo tenés andando.
- **Los gráficos dicen qué muestran.** Las barras del Historial empiezan con una frase con tus números y marcan lo más alto. En «La potencia en el tiempo», los huecos dicen por qué están vacíos: apagada, suspendida o sin medir.
- **Cuándo la usás, con el consumo.** Cada hora prendida tiene más tinta cuanto más usó, y al tocar un día se abre de cerca. La semana típica dice con cuántos días de historial se hizo.
- **La libreta de tu PC,** en Antes y después. Cada cambio dice de qué tipo fue, hace cuánto y qué logró. Y te cuenta cuándo fue la última limpieza.
- **La ficha con su dibujo,** en Tu PC. Si pusiste el modelo del gabinete, va con sus medidas.
- **Los números cierran entre sí.** Los ventiladores son los mismos en todos lados, con uno por conector y la bomba aparte. El total de un período es la suma de sus partes. Lo estimado ya no lleva decimales, y los cortes dicen el día.
- **El naranja es solo de la placa de video.** Los avisos tienen su propio color.

## 0.15.0

Cualquier día de cerca, cuánto podrías ahorrar, y actualizar con un botón.

- **El día de cerca,** en el Historial. Elegís cualquier día y ves cómo fue: watts y temperaturas cada 5 minutos, con el momento más alto marcado. Los ratos en que la PC estuvo apagada, o en que nadie medía, lo dicen. Arrastrando sobre el gráfico sabés cuánto gastó ese rato.
- **Si se durmiera sola:** cuánto ahorrarías por mes si Windows suspendiera la PC a los 10, 15, 30 o 60 minutos. Sale de las veces que la tuya quedó prendida sola de verdad. Te dice qué hace Windows hoy y te abre su configuración, pero no cambia nada.
- **Tu PC en la boleta:** cargás los días y los kWh de la última y ves qué parte es de la PC. Con el total, además, calcula cuánto te salió cada kWh con todo incluido.
- **Actualizar con un botón.** Cuando hay una versión nueva, wattscope la descarga, comprueba que sea la que se publicó, la pone en lugar de la anterior y se abre de nuevo. Lo hace solo si tocás el botón, y si algo falla te quedás con la que tenías.
- **Las novedades, también en inglés:** en su propio archivo y en la página de cada versión.
- Las horas justas ya no dicen «0 min».

## 0.14.1

Arreglos de lo que apareció al revisar el programa entero.

- **Si algo falla adentro, se abre de nuevo solo.** Antes se cerraba sin avisar y no quedaba rastro. Ahora te lo dice, a lo sumo pierde los últimos 5 minutos del historial, y el motivo queda anotado para el informe técnico.
- **La placa de video vuelve sola** si dejó de responder, como puede pasar al actualizar el driver de NVIDIA con wattscope abierto. Antes había que cerrarlo y abrirlo.
- **Un código que nadie usó ya no queda como clave.** Si activabas el celular y cerrabas wattscope antes de escanear, al abrirlo de nuevo ese código seguía sirviendo, y en la lista figuraba «Entraron con la clave anterior» aunque no hubiera entrado nadie. Si lo ves y nunca usaste una versión anterior a la 0.14, sacalo.
- **La última vez de cada equipo es la de verdad.** Otra PC, Home Assistant o una tablet que deja la página abierta figuraban con la fecha en que entraron, y eran los primeros en salir de la lista si se llenaba.
- **La configuración aguanta más.** Un dato que wattscope no entiende, por ejemplo el de una versión más nueva, ya no borra el resto. Y un corte de luz mientras guarda deja el archivo anterior entero: vale para la configuración, las sesiones, las marcas, las pruebas y los celulares.
- **Lo que llega cortado se rechaza** en lugar de guardarse por la mitad.
- **El dibujo ya no se traba** si wattscope toma la PC como notebook, mini o todo en uno mientras estabas en «Armar» o con «Aire» prendido.
- **Los procesadores nuevos para notebook** que nada mide se estiman con sus watts y no con los de uno de escritorio: Ryzen AI, Ryzen 200 y Core Ultra 300.
- **En el celular,** el nombre, los watts, el idioma y el tema van en un solo renglón, y las casillas y los botones de las sesiones son más altos para el dedo.
- **Lo estimado lleva su ≈ también debajo del gráfico,** que era el único lugar donde faltaba. Y una notebook a batería ya no lo muestra en el promedio, porque ahí está medido.
- **Si el reloj de Windows se atrasa,** ya no puede saltar un aviso de temperatura o de PC sola que no corresponde.

## 0.14.0

Cada celular con su clave, y el dibujo con las medidas de tu gabinete.

- **Una clave por equipo.** El código que escaneás deja entrar a un solo celular: después aparece otro, y Windows te avisa quién entró. En Tu PC → Celular y pantallas está la lista de los que pueden entrar. A cada uno le ponés un nombre, o lo sacás sin tocar a los demás.
- **No hace falta volver a escanear.** Los celulares que ya entraban siguen entrando, y cada uno recibe su clave la próxima vez que abre la página. Las otras PC también siguen.
- **El gabinete con sus medidas reales.** En Armar, 74 modelos conocidos traen la profundidad, el alto y el ancho que da su fabricante, y el dibujo se acomoda: a qué altura va la placa madre y cuántos ventiladores entran en cada lado.
- **El largo de la placa de video** se puede cargar en milímetros. Las que vende NVIDIA ya lo traen.
- En las peceras, los ventiladores del costado se hunden y la placa de video pasa por delante, como en las de verdad.
- Para Home Assistant y otros programas, el código se cambia por una clave propia: el README dice cómo. Los que ya estaban andando no cambian.
- Una marca nueva del historial se compara apenas se anota. Antes, a veces quedaba a la vista la anterior.
- El README está completo en inglés, con sus propias capturas.
- Por dentro, la página se prueba sola en un navegador de verdad antes de cada versión.

## 0.13.0

Para saber si un cambio sirvió, y cuánto creerle a cada número.

- **Antes y después,** en el Historial. Anotás cuándo cambiaste algo en la PC, como la pasta térmica o la placa de video, y wattscope pone los días de antes al lado de los de después: consumo, costo, horas prendida y temperaturas. La marca queda en el gráfico, y tocándola se ve la comparación.
- **Las temperaturas se comparan a igual trabajo:** solo cuentan las horas en que la parte usó casi los mismos watts. Así, jugar más no se confunde con calentar más.
- **Dos períodos cualquiera,** en el mismo lugar: los últimos 7 días con los anteriores, este mes con el pasado o con el del año pasado, o las fechas que elijas.
- **Qué tan bueno es cada dato,** en Tu PC → Medición: quién lo mide o cómo se estima, hace cuánto se leyó, con qué margen, por qué y qué lo mejoraría. Arriba dice qué parte del total está medida y dónde está la mayor duda.
- **Un buscador en Tu PC.** Encuentra cualquier ajuste o pregunta de la ayuda por su nombre o por lo que dice. Se abre también con la tecla `/`.
- **Lo que usa wattscope:** cuánto procesador, cuánta memoria y cuánto escribe en el disco, contado por Windows.
- Las marcas van en el respaldo y en el archivo para Excel. El celular las ve, pero no las cambia.
- En el celular, las comparaciones entran enteras sin correr la tabla de costado.

## 0.12.0

La PC del dibujo, casi como en una foto.

- **La vista Real tiene luz de estudio.** Los LED resplandecen, tiñen lo que tienen cerca y hacen sombra; el metal, el plástico y el vidrio reflejan distinto, y los rincones quedan más oscuros. El piso tiene un cuadrado cada 10 cm, para darse una idea del tamaño.
- **Piezas con más detalle:** la placa de video con sus ventiladores, sus aletas y su tapa trasera; la placa madre con disipadores, bobinas y el chipset; las memorias, los ventiladores, el cooler, la bomba y los paneles perforados del gabinete.
- **La pantalla del cooler muestra la temperatura de tu procesador** en ese momento. Si nadie la mide, queda vacía.
- Las vistas de consumo, temperatura y uso siguen como un plano, con las piezas nuevas.
- **Detalle del dibujo,** en Tu PC → Apariencia: automático, completo o liviano. Automático baja solo si la placa de video no llega.
- Las fotos y la tarjeta de la PC salen con la misma luz.

## 0.11.1

Lo más útil primero, y todo un poco más fácil de leer.

- **Quién la hace trabajar ahora** pasa a estar debajo del diagrama, con los cuatro programas que más suman.
- **Cuándo la usás** junta en un solo lugar las horas en que estuvo prendida y el mapa de una semana típica.
- Las listas van sobre papel, así las líneas del relieve ya no cruzan las letras.
- Los números de los núcleos, los motores y los ventiladores del diagrama son más grandes.
- Con la ventana en media pantalla se cortaban los watts de cada parte. Ahora el diagrama se para y entra entero.

## 0.11.0

El total también en notebooks, mini PC y PC sin medidor, un aviso cuando la PC termina lo que está haciendo, y qué cambió de un período a otro.

**Al apagarse la PC**
- El celular y las pantallas abiertas avisan qué pasó y a qué hora: si se apagó, se suspendió, se cerró la sesión o se cerró wattscope. Antes quedaba la última lectura en pantalla, como si siguiera en vivo.
- Si se corta la luz o el wifi no llega ningún aviso, así que la página se da cuenta sola en unos 15 segundos.
- Los valores de ese momento pasan a un guión, las barras se vacían y la PC del dibujo se apaga. Lo gastado en el día, el mes y el historial siguen a la vista.
- Se reconecta sola cuando la PC vuelve. Si está suspendida, espera a que toques «Reintentar», porque llamarla podría despertarla.

**Notebooks**
- Enchufada también tiene total. wattscope aprende de la batería cuánto usan la pantalla, la placa y el resto mientras la usás desenchufada: con diez minutos alcanza. Hasta entonces muestra un rango que sirve para cualquiera.
- Se ve a cuánto carga la batería y cuánto se pierde en el cargador.
- Si la placa de video no tiene trabajo, wattscope deja de preguntarle para que Windows la pueda apagar. Cuando está apagada, lo dice.
- **Procesadores Intel con núcleos rápidos y eficientes:** cada uno con su nombre y sus hilos, también en el dibujo.
- **Gráficos integrados:** cuánto trabajan, cuánta RAM ocupan y, en Intel, sus watts.

**PC sin medidor, mini PC y todo en uno**
- Si nada mide el procesador, como en una PC vieja o con Windows 10, se estima por cuánto trabaja. Con su TDP, que se carga en Tu PC, el margen se achica.
- Las mini PC y las todo en uno tienen su dibujo y sus rangos. El tipo de PC se detecta solo y se puede corregir en Tu PC.

**PC en 3D**
- **Se prende como una PC:** primero la placa, después el procesador, la memoria, la placa de video y los ventiladores uno por uno. Pasa al abrir la página y cuando la PC vuelve.
- **Escritorio:** tus monitores al lado de la PC, con su nombre y los watts de ese momento en la pantalla, y el teclado y el mouse.
- **Modelo del gabinete:** escribís el tuyo y el dibujo toma su forma. Reconoce unos 85, y el nombre queda en la ficha de la PC.

**Funciones nuevas**
- **«Avisame cuando termine»:** para un render o una compilación. Cuando el consumo baja y se queda abajo, avisa en Windows y en el celular con lo que tardó y lo que usó. Si querés, después suspende la PC.
- **Cuándo estuvo prendida:** cada día en una tira, con las suspensiones y los cortes de luz. Sale del registro de Windows, así que también muestra las semanas anteriores a instalar wattscope.
- **Qué cambió:** cada período contra el anterior: si estuvo más tiempo prendida o si trabajó más, qué parte lo explica y cuál fue el día más alto.
- **Resumen de la semana:** un aviso los lunes. Viene apagado, y se activa en Avisos.
- **Precio por horario:** franjas con otro precio, también solo de lunes a viernes. Si tu boleta cobra por escalones, la página te dice cuál le toca a la PC.
- **Suspender la PC desde el celular.** Viene apagado, y se permite aparte de las sesiones.
- **Todas tus PC juntas:** en cada una se activa el celular y se copia el enlace. Se ven los watts, las temperaturas y lo que gastó cada una, y la suma.

**Más claro y más cómodo**
- Los detalles de cada parte van en columnas, y los botones del dibujo separan lo que se hace de cómo se mira.
- Los textos largos ya no cruzan toda la pantalla, y los enlaces chicos son más fáciles de tocar, sobre todo con el dedo.

**HWiNFO**
- Si está abierto y no comparte sus datos, la página dice qué revisar. No hace falta reiniciar wattscope.
- El informe técnico cuenta en qué estado lo encontró y qué watts informa.

**En más equipos**
- La memoria de muchos Intel figuraba como «0 W, medido». Ahora se estima.
- Los gráficos integrados de un Ryzen ya no se toman por una placa de video cuando el BIOS les reserva 2 GB o más. En esas PC faltaba el total.
- Las placas de video de 1 GB aparecen. Antes hacían falta 1,5 GB.
- En las notebooks Intel con el controlador RAID, los NVMe ya no figuran como SSD SATA.
- La memoria eMMC de las notebooks chicas y las tarjetas SD se llaman por su nombre. Antes decían USB.
- Con tres placas de video o más de 1.000 W, los cables y las cifras del diagrama ya no se pisan.
- El informe técnico cuenta más del equipo, para poder ajustar lo que falte.

## 0.10.0

La PC en 3D más fiel a la tuya, y las vistas de color con la misma terminación que la real.

**PC en 3D**
- **Consumo, temperatura y uso:** cada parte brilla con el color de su dato, con curvas de nivel que se juntan cuando sube, y tiñe a las de al lado. Cada vista tiene sus colores, y la escala marca dónde está cada parte.
- **Placa de video:** se elige si tiene uno, dos o tres ventiladores y qué luces lleva. En automático se usa lo más común para su límite de fábrica.
- En los gabinetes tipo pecera, la fuente va atrás de la placa madre, con sus cables. Antes aparecía detrás del radiador.
- Los pendrives van enchufados, cada uno en su puerto.
- Las luces se reflejan en la mesa.

**Barra de arriba**
- El idioma y el tema ahora son dos botones chicos. Claro, oscuro o como Windows también se elige en Apariencia.
- El cambio de tema se anima desde el botón. Antes la animación no llegaba a verse.

**Bienvenida**
- Cada parada tiene su ficha, con ícono, color y el dato de tu PC en grande, y todas cuelgan de un cable.
- El logo de HWiNFO aparece en cuanto está en la PC: se lee de tu propia copia.

**Lo que mide**
- Quién fabricó la placa de video, y si su límite cambió respecto del de fábrica.

## 0.9.0

La primera vez que se abre, wattscope ahora se presenta. Y cada número se acerca más a lo que pasa en tu PC.

**Bienvenida**
- La primera vez se abre una página que muestra cuánto usa tu PC en ese momento y la desarma mientras cuenta de dónde sale cada dato: qué mide Windows, qué mide el driver, qué suma HWiNFO y qué se estima.
- Trae un tutorial de cuatro pasos para poner HWiNFO, que se da cuenta solo de si ya funciona, los primeros ajustes y el código para el celular.
- No vuelve a aparecer, salvo que lo pidas. Queda en Ayuda y al tocar el nombre de wattscope.

**Tu PC**
- Ordenada en ocho grupos que se ven de a uno, y el menú dice cómo está cada uno. Cada ajuste tiene su renglón y se guarda solo.
- Medición muestra qué fuente responde en tu equipo y cuál no.

**Lo que mide**
- **Núcleos:** cada uno se llena según lo que trabaja, de 0 a 100 %. Antes se comparaba con el que más gastaba en ese momento, y parecían todos llenos aunque la PC estuviera casi libre.
- **Programas:** lo primero que se ve es lo que gastó cada uno, con su máximo y cuánto trabajó, esté adelante o detrás. En Ahora se ve quién hace trabajar a la PC en ese momento. Lo que gastó toda la PC mientras lo usabas sigue, en su propia vista.
- **Memoria RAM:** cuánto hay en cada módulo, con los nodos NUMA si tu BIOS los separa.
- **Placa de video:** cuánto le queda hasta su límite, y si la frena la temperatura o el consumo.
- **Monitor:** Windows dice cuál es, vos cargás sus watts y se suma a lo que sale del enchufe.
- **Ventiladores:** las luces se calculan según su color, y con lo que dice la etiqueta de los tuyos el margen se achica más.
- **Placas AMD:** los watts que informa su driver. Todavía sin probar en una placa real.
- **Notebooks:** desenchufada, el total es lo que entrega la batería. También sin probar en un equipo real.

**Cómo se ve**
- El relieve del fondo tiene más curvas, como un mapa, y se mueve fluido. En Apariencia se elige cuánto: quieto, ahorro, fluido o máximo.
- El aire de la PC en 3D gira al salir de cada ventilador, con estelas suaves y polvo.
- Los ventiladores del diagrama tienen forma de ventilador.

**Correcciones**
- Dos páginas abiertas a la vez ya no se pisan los ajustes.
- Las líneas de la PC en 3D se cruzan menos.

**Demo**
- wattscope se puede [ver en el navegador](https://wolkowyski.github.io/wattscope/) con lecturas grabadas, sin instalar nada.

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
