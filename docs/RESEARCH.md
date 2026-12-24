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

## Base de las estimaciones

### Fuentes de alimentación

La lista sale de la [exportación oficial de 80 PLUS](https://www.clearesult.com/80plus/certified-psus/all-certified-psus), descargada el 2026-12-21: 14.767 fuentes, de las que se usan 11.149 (de escritorio, a 115 V o 230 V UE, entre 150 y 3500 W). Cada una trae la eficiencia que midió el laboratorio al 10, 20, 50 y 100 % de carga, y las más nuevas también al 2 y al 5 %. La página no publica condiciones de uso de esos datos.

Percentiles 10 y 90 de cada certificación, en porcentaje. Son los que usa el programa cuando solo se conoce la certificación:

| Certificación | 2 % | 5 % | 10 % | 20 % | 50 % | 100 % |
|---|---|---|---|---|---|---|
| 80 Plus | 53–67 | 69–78 | 76–84 | 81–86 | 84–87 | 80–84 |
| Bronze | 55–70 | 70–80 | 77–85 | 83–88 | 86–89 | 83–86 |
| Silver | 57–73 | 72–82 | 80–86 | 86–90 | 88–91 | 85–89 |
| Gold | 60–78 | 76–85 | 83–88 | 88–91 | 90–92 | 88–90 |
| Platinum | 66–78 | 79–88 | 86–91 | 91–93 | 92–93 | 89–92 |
| Titanium | 72–76 | 84–88 | 91–93 | 94–95 | 94–95 | 91–93 |

- **Sin carga** pierden entre el 0,33 y el 1,45 % de su potencia nominal (percentiles 10 y 90 de 1615 fuentes).
- **115 V contra 230 V:** en los modelos medidos a las dos tensiones, a 230 V rinden hasta 1,5 puntos más. Ese margen se suma hacia arriba a las mediciones hechas a 115 V.
- **Straight Power 12:** no figura con ese nombre en la lista. Sus cinco modelos salen de la [ficha de be quiet!](https://www.bequiet.com/en/powersupply/4109) a 230 V (artículo BN516, la variante para Estados Unidos).
- **Cybenetics** mide con más detalle, pero su sitio pide permiso escrito para extraer datos en cantidad, así que no se usa.

### Partes sin sensor

| Parte | Rango | De dónde sale |
|---|---|---|
| NVMe en reposo | De su estado de sueño más profundo al 30 % de su máximo | Lo declara el disco (Identify Controller). El 30 % es un criterio propio para un disco despierto sin trabajo |
| NVMe trabajando | 40 a 100 % de su máximo | El máximo lo declara el disco |
| SSD SATA | 0,05–1 W en reposo, 1–4 W trabajando | [AnandTech](https://www.anandtech.com/show/12408/the-samsung-860-evo-m2-2tb-ssd-review/8) midió unos 2 W como máximo en un 860 EVO; margen propio hacia arriba |
| HDD | 0,7–6 W en reposo, hasta 9 W trabajando | [Elektroda](https://www.elektroda.com/news/news3004159.html) midió 0,9 W detenido, 3,4 W girando y 4,6 W buscando en un WD Red de 1 TB; margen propio para modelos más rápidos |
| Ventilador | 0,07 a 0,35 W × (RPM ÷ 1000)³, más hasta 0,5 W | Cubre [Arctic P12 Max](https://www.ocinside.de/review/arctic_p12_max/2/) (3,48 W a 3300 RPM), [P12 Slim](https://ocinside.de/review/arctic_p12_slim_pwm_pst/2) (1,44 W a 2100) y [Noctua NF-P12 redux-1300](https://noctua.at/en/nf-p12-redux-1300-pwm/specification) (0,6 W máximo) |
| Bomba de refrigeración líquida | 1–4,5 W | Máximos declarados: 3,48 W la [DeepCool LQ360](https://www.deepcool.com/products/Cooling/cpuliquidcoolers/LQ360-ULTRA-WH-360mm-Dashboard-Display-Liquid-Cooler/2026/21199.shtml), 3,6 a 3,96 W la [MSI A12 360](https://www.msi.com/Liquid-Cooling/MAG-CORELIQUID-A12-360/Specification) y 4,08 W la [MSI P240](https://us.msi.com/Liquid-Cooling/MAG-CORELIQUID-P240/Specification). El mínimo es un criterio propio para una bomba a baja velocidad |
| Luces de un ventilador | 0,2–2,5 W | Máximos declarados, con todo en blanco: 1,55 W el [Thermaltake CT120](https://www.ocinside.de/review/thermaltake_ct120_argb/2/), 1,8 W el [SilverStone AB120RW](https://www.mightyape.com.au/product/120mm-silverstone-air-blazer-120rw-argb-fan-white/35597890) y 2,5 W el [NZXT F120U](https://nzxt.com/en-intl/products/f120u?market=intl). El mínimo es un criterio propio para un color tenue |
| Placa madre | 8–20 W + 5–15 % de la CPU | [HWCooling](https://www.hwcooling.net/en/msi-b650-gaming-plus-wifi-axe-for-expensive-and-weak-boards-review/4/) da 15–25 W por el conector de 24 pines con la GPU en reposo, que incluyen RAM, SSD y ventiladores; acá esas partes se restan. La pérdida del regulador de la CPU, de 7,4 W a 95 W y 11,4 W a 133 W, es de [Igor's Lab](https://www.igorslab.de/en/amds-b550-at-maximum-gigabyte-b550-vision-d-in-review-something-special-but-also-good-different/3/) |
| Módulo de RAM | 0,7 W a 3 W por cada 8 GB, con tope de 5 W | En la PC de prueba, dos DDR5 usan 0,8 y 1,1 W en reposo. [Crucial](https://eu.crucial.com/eur/en/how-much-power-does-memory-use) recomienda calcular 3 W cada 8 GB y 5 W por módulo |
| Aparatos USB | Del 10 al 100 % de lo que declaran, a 5 V | Un teclado [midió 62 mA y declara 64](https://deskthority.net/keyboards-f2/power-consumption-of-keyboards-t9126.html), y una cámara C920, [unos 240 mA al enfocar](https://www.john.geek.nz/?p=2282), de 500. La décima parte como mínimo es un criterio propio. En la PC de desarrollo son 6 aparatos que declaran 6,5 W |
| GPU que no es NVIDIA | ±10 % | Contra una NVIDIA, el porcentaje de Windows quedó dentro del 5 % |

| Resto de una notebook, sin aprender | 2–12 W la placa, el wifi y los ventiladores, más 1–8 W la pantalla | Notebookcheck da [unos 6 W o menos](https://www.notebookcheck.net/Dell-XPS-15-7590-OLED-Power-Consumption-Measurements-White-Can-Be-Almost-Two-Times-More-Demanding-Than-Other-Colors.430835.0.html) entre el brillo mínimo y el máximo de una pantalla IPS, y hasta 19 W en una OLED toda en blanco; el resto es un criterio propio. Dura hasta que la batería enseña el real |
| Resto de una mini PC | 1–8 W + 5–15 % de la CPU | En una [Beelink SER8](https://www.servethehome.com/beelink-ser8-review-amd-ryzen-7-8845hs-powered-mini-pc/3/), 3,5 a 4,7 W del procesador fueron 7 a 10 W en el enchufe |
| Resto de una todo en uno | 4–16 W + 5–15 % de la CPU, más 5–25 W la pantalla | La pantalla de una [Dell XPS One 27](https://www.tomshardware.com/reviews/xps-one-27-touchscreen-all-in-one,3460-16.html) midió 16 W entre apagada y al máximo; una de 24" declara 14,6 W entera en reposo a [ENERGY STAR](https://www.energystar.gov/productfinder/product/certified-computers/details/4515173) |
| Cargador o fuente externa | Pierde del 6 al 18 % de lo que entrega, más hasta 1 W | La ley de Estados Unidos les pide [85 % desde 2008](https://www.law.cornell.edu/cfr/text/10/430.32), y el nivel VI, [88 % entre 49 y 250 W](https://www.digikey.com/en/articles/adapting-external-power-supplies-to-new-level-vi-specifications). El 94 % de las mejores es un criterio propio |
| CPU sin medidor | TDP × (0,06 + 0,64 × uso) a TDP × (0,5 + 1,1 × √uso) | El medio sigue la [curva de Teads](https://if.greensoftware.foundation/pipelines/cpu-to-carbon): 32 % del TDP con un décimo del trabajo, 75 % con la mitad y 102 % a fondo. El margen es propio, y cubre lo medido en el Ryzen 5 7600 (65 W): 36 W casi en reposo y 101,7 W a fondo |
| TDP por el nombre | Por sus últimas letras: `U` 15–28 W, `H` 35–54, `HX` 45–55, `K` 84–150, sin letra 51–120… Los Ryzen AI y los Ryzen de tres cifras 15–54, los Ryzen AI Max 45–120 y los Core Ultra 300 sin letra 25 | Los que declaran Intel y AMD para esas series: por ejemplo el [Ryzen AI 9 HX 370](https://www.amd.com/en/products/processors/laptop/ryzen/ai-300-series/amd-ryzen-ai-9-hx-370.html), el [Ryzen AI Max+ 395](https://www.amd.com/en/products/processors/laptop/ryzen/ai-300-series/amd-ryzen-ai-max-plus-395.html), los [Ryzen 200](https://www.amd.com/content/dam/amd/en/documents/partner-hub/ryzen/ryzen-200-series-quick-reference-guide-non-competitive.pdf) y el [Core Ultra 7 355](https://www.intel.com/content/www/us/en/products/sku/245722/intel-core-ultra-7-processor-355-12m-cache-up-to-4-70-ghz/specifications.html). Un Xeon, un EPYC o un Threadripper no se estima: van de 35 a 400 W con el mismo formato de nombre |
| Ventilador con su etiqueta | La mitad a la totalidad de amperes × 12 V × (RPM ÷ RPM máximas)³, más hasta 0,5 W | Seasonic declara para un mismo modelo [0,10 A de uso y 0,18 A como máximo](https://ko.seasonic.com/pub/media/pdf/consumer/datasheet/MagFlow-ARGB.pdf): por eso el mínimo es la mitad |
| Color de las luces | Blanco, todo; un color, la suma de sus tres canales; todos los colores, la mitad | Cada LED son tres, y su brillo es proporcional al tiempo que está prendido |
| Monitor | De la mitad de su consumo normal a su máximo; sin máximo, 1,4 veces lo normal | BenQ declara 25 W y 35 W para el [GW2790T](https://www.benq.com/en-us/monitor/home/gw2790t/spec.html), 25 y 33 para el [GW2790P](https://www.benq.com/en-us/monitor/home/gw2790p/spec.html) y 20 y 25 para el [GW2791](https://www.benq.eu/en-eu/monitor/home/gw2791/spec.html), y menos de 0,5 W dormidos los tres. La mitad como mínimo es un criterio propio: ninguno lo declara |
| PC suspendida | 0,4–5,7 W; una notebook, hasta 3,7 W | El [Reglamento (UE) 617/2013](https://eur-lex.europa.eu/eli/reg/2013/617/2020-03-01/eng) permite 5 W a una de escritorio y 3 W a una notebook, más 0,7 W si la red puede despertarla, y da 0,4 W como lo mejor que había. Microsoft midió [4 W](https://blogs.windows.com/windowsexperience/2011/09/28/measuring-and-reducing-your-pcs-electricity-cost/) en una de escritorio. Una PC armada no tiene que cumplir ese tope, así que puede pasarlo |
| Radeon que informa solo su chip | +10 a +30 % | En una RX 6800, el programa mostró [203 W](https://www.servethehome.com/amd-radeon-rx-6800-16gb-gpu-review/6/) y la placa entera midió [237 W](https://kitguru.net/components/graphic-cards/dominic-moass/amd-rx-6800-review/30): 17 % más. Son dos equipos distintos |

Los números de AnandTech, Elektroda, Noctua, Igor's Lab, Crucial, Seasonic, ServeTheHome, KitGuru, Microsoft, el reglamento europeo, las bombas y las luces se tomaron de los resúmenes de un buscador: sus páginas no se abrieron para confirmarlos.

### Tiras de luces del gabinete

Consultado el 2026-12-22. Las fichas de SilverStone y Cooler Master no dejaron leerse, así que el rango sale de tiras de 5 V sueltas, que usan los mismos LED:

| Tira | LED por metro | Consumo |
|---|---|---|
| [Pololu 2548](https://www.pololu.com/product/2548/specs), medida toda en blanco | 30 | 4,1 A en 5 m a 5 V: 4,1 W por metro |
| [Waveshare RGB-27-5V-160D](https://docs.waveshare.com/RGB-27-5V-160D-5M), máximo declarado | 160 | 12 W por metro |

El dibujo pone dos, 0,8 m en total: de 0,3 W con un color tenue a 9,6 W. Se suman a la placa madre, de donde cuelgan.

### Modelos de gabinete

Consultado el 2026-12-23. De cada uno se usa su tipo y lo que mide por fuera. Los buscadores confirmaron como de doble cámara los [Corsair 2500X y 6500X](https://www.corsair.com/explorer/diy-builder/cases/3500x-vs-25006500-series-corsair-fishbowl-cases-explained/), el [Phanteks NV7](https://www.kitguru.net/components/cases/james-dawson/phanteks-nv7-case-review-just-add-fans), los NZXT H6 y H9, los Lian Li O11, el Montech King 95 Pro y el ASUS GT502; como full tower, los [Corsair 7000](https://www.corsair.com/explorer/diy-builder/cases/corsair-4000-5000-and-7000-series-pc-cases/), el Define 7 XL y el Thermaltake View 71; y como Mini-ITX, los NR200P, Q58, Terra, A4-H2O y CH160. El resto sigue la clasificación conocida de su fabricante, sin volver a comprobarla.

Las medidas de 74 modelos salen de la página de su fabricante, leída a través de un buscador y redondeada al milímetro. Cuando daba dos, se usó la que cuenta las patas y lo que sobresale, salvo el ancho del Silent Base 802, que con sus patas sería el de ellas y no el del gabinete. Donde un modelo tuvo dos versiones, va la última, y la otra con su año. De los chicos no se usan, porque cada uno se arma por dentro a su manera. Falta el Corsair 7000X, que nadie confirmó.

<details>
<summary>Las medidas de cada modelo, con su enlace</summary>

| Modelo | Profundo × alto × ancho, en mm |
|---|---|
| [Antec C8](https://www.antec.com/product/case/c8) | 464 × 476 × 303 |
| [ASUS ROG Hyperion GR701](https://rog.asus.com/us/cases/rog-hyperion-gr701-model/spec/) | 639 × 659 × 268 |
| [ASUS TUF Gaming GT301](https://www.asus.com/us/motherboards-components/cases/tuf-gaming/tuf-gaming-gt301/techspec/) | 426 × 482 × 214 |
| [ASUS TUF Gaming GT502](https://www.asus.com/us/motherboards-components/cases/tuf-gaming/tuf-gaming-gt502/techspec/) | 450 × 446 × 285 |
| [be quiet! Dark Base Pro 900](https://www.bequiet.com/en/case/701) | 577 × 585 × 243 |
| [be quiet! Light Base 600](https://www.bequiet.com/en/case/5296) | 450 × 455 × 305 |
| [be quiet! Light Base 900](https://www.bequiet.com/en/case/5291) | 532 × 484 × 327 |
| [be quiet! Pure Base 500DX](https://bert.bequiet.com/en/case/1989) | 450 × 463 × 232 |
| [be quiet! Shadow Base 800](https://www.bequiet.com/en/case/4478) | 550 × 522 × 247 |
| [be quiet! Silent Base 802](https://www.bequiet.com/en/case/2047) | 539 × 553 × 245 |
| [Cooler Master Cosmos C700M](https://www.coolermaster.com/en-global/products/cosmos-c700m.html) | 650 × 651 × 306 |
| [Cooler Master HAF 700](https://www.coolermaster.com/en-global/products/haf-700.html) | 666 × 626 × 291 |
| [Cooler Master MasterBox MB511](https://us.coolermaster.com/product/Detail/case/MasterBox-Series/masterbox-mb511.html) | 496 × 468 × 217 |
| [Cooler Master MasterBox TD500 Mesh](https://www.coolermaster.com/en-global/products/masterbox-td500-mesh.html) | 493 × 469 × 217 |
| [Corsair 2500D Airflow](https://www.corsair.com/us/en/explorer/diy-builder/cases/corsair-2500-series/) | 479 × 376 × 304 |
| [Corsair 2500X](https://www.corsair.com/us/en/explorer/diy-builder/cases/corsair-2500-series/) | 479 × 376 × 304 |
| [Corsair 3000D Airflow](https://www.corsair.com/us/en/p/pc-cases/cc-9011251-ww/3000d-tempered-glass-mid-tower-black-cc-9011251-ww) | 462 × 466 × 230 |
| [Corsair 3500X](https://www.corsair.com/us/en/p/pc-cases/cc-9011276-ww/3500x-mid-tower-pc-case-cc-9011276-ww) | 460 × 506 × 240 |
| [Corsair 4000D Airflow](https://help.corsair.com/hc/en-us/articles/360050885232-Case-What-is-the-fan-capacity-of-the-4000-series-mid-tower-case-4000D-4000D-Airflow-4000X) | 453 × 466 × 230 |
| [Corsair 5000D Airflow](https://forum.corsair.com/blog/cases/4000-5000-series-case-comparison/) | 520 × 520 × 245 |
| [Corsair 5000X](https://www.corsair.com/us/en/p/pc-cases/cc-9011212-ww/icue-5000x-rgb-tempered-glass-mid-tower-atx-pc-smart-case-black-cc-9011212-ww) | 520 × 520 × 245 |
| [Corsair 6500D Airflow](https://www.corsair.com/us/en/explorer/diy-builder/cases/corsair-6500-series/) | 481 × 496 × 328 |
| [Corsair 6500X](https://www.corsair.com/us/en/explorer/diy-builder/cases/corsair-6500-series/) | 481 × 496 × 328 |
| [Corsair 7000D Airflow](https://www.corsair.com/us/en/p/pc-cases/cc-9011218-ww/7000d-airflow-full-tower-atx-pc-case-black-cc-9011218-ww) | 550 × 600 × 248 |
| [Corsair 9000D Airflow](https://www.corsair.com/us/en/p/pc-cases/cc-9011273-ww/9000d-rgb-airflow-super-full-tower-pc-case-cc-9011273-ww) | 698 × 698 × 307 |
| [Corsair Obsidian 1000D](https://www.corsair.com/us/en/p/pc-cases/cc-9011148-ww/obsidian-series-1000d-super-tower-case-cc-9011148-ww) | 698 × 696 × 307 |
| [DeepCool CC560](https://www.deepcool.com/products/Cases/fulltowercases/CC560-Mid-Tower-ATX-PC-Case/2021/15216.shtml) | 416 × 477 × 210 |
| [DeepCool CC560 V2](https://www.deepcool.com/products/Cases/CC560-V2-Mid-Tower-Airflow-Case/2023/17782.shtml) | 432 × 483 × 215 |
| [DeepCool CH510](https://www.deepcool.com/products/Cases/CH510-Mid-Tower-ATX-Case/2022/15764.shtml) | 435 × 471 × 230 |
| [DeepCool CH560](https://www.deepcool.com/products/Cases/CH560-New-Generation-of-Airflow-Case/2023/17101.shtml) | 458 × 471 × 230 |
| [DeepCool CH780](https://www.deepcool.com/products/Cases/CH780-Panoramic-Tempered-Glass-ATX-Case/2023/17534.shtml) | 528 × 551 × 250 |
| [Fractal Design Define 7](https://www.fractal-design.com/products/cases/define-series/define-7/black/) | 547 × 475 × 240 |
| [Fractal Design Define 7 XL](https://www.fractal-design.com/products/cases/define/define-7-xl/) | 604 × 566 × 240 |
| [Fractal Design Meshify 2](https://www.fractal-design.com/products/cases/meshify-series/meshify-2/meshify-2-black-light-tg/) | 542 × 474 × 240 |
| [Fractal Design Meshify 2 XL](https://www.fractal-design.com/products/cases/meshify-series/meshify-2-xl/meshify-2-xl-black-light-tg/) | 600 × 566 × 240 |
| [Fractal Design Meshify C](https://www.fractal-design.com/products/cases/meshify-series/meshify-c/meshify-c/) | 413 × 453 × 217 |
| [Fractal Design North](https://www.fractal-design.com/products/cases/north/north/) | 447 × 469 × 215 |
| [Fractal Design Pop Air](https://fractal-design.com/products/cases/pop/pop-air/black-solid) | 474 × 454 × 215 |
| [Fractal Design Torrent](https://www.fractal-design.com/products/cases/torrent/torrent/) | 544 × 530 × 242 |
| [HYTE Y40](https://hyte.com/store/y40/cs-hyte-y40-b) | 439 × 472 × 240 |
| [HYTE Y60](https://hyte.com/store/y60) | 456 × 462 × 285 |
| [HYTE Y70](https://hyte.com/y70touch) | 470 × 470 × 320 |
| [Lian Li Lancool 215](https://lian-li.com/product/lancool-215/) | 462 × 482 × 215 |
| [Lian Li Lancool 216](https://lian-li.com/product/lancool-216/) | 481 × 492 × 235 |
| [Lian Li Lancool 217](https://lian-li.com/product/lancool-217/) | 482 × 503 × 238 |
| [Lian Li Lancool II Mesh](https://lian-li.com/product/lancool-ii-mesh/) | 478 × 494 × 229 |
| [Lian Li Lancool III](https://lian-li.com/product/lancool-iii/) | 526 × 523 × 238 |
| [Lian Li O11 Air Mini](https://lian-li.com/product/o11-air-mini/) | 400 × 384 × 288 |
| [Lian Li O11 Dynamic](https://lian-li.com/product/pc-o11-dynamic/) | 445 × 446 × 272 |
| [Lian Li O11 Dynamic EVO](https://lian-li.com/product/o11-dynamic-evo/) | 465 × 459 × 285 |
| [Lian Li O11 Dynamic EVO XL](https://lian-li.com/product/o11-dynamic-evo-xl/) | 522 × 532 × 304 |
| [Lian Li O11 Dynamic Mini](https://lian-li.com/product/o11-dynamic-mini/) | 420 × 380 × 270 |
| [Lian Li O11 Vision](https://lian-li.com/product/o11-vision/) | 480 × 465 × 304 |
| [Lian Li O11 Vision Compact](https://lian-li.com/product/o11-vision-compact/) | 448 × 446 × 288 |
| [Montech Air 903](https://www.montechpc.com/air-903-base) | 478 × 493 × 230 |
| [Montech King 65 Pro](https://www.montechpc.com/king-65-pro) | 475 × 442 × 300 |
| [Montech King 95](https://www.montechpc.com/king-95) | 475 × 442 × 300 |
| [Montech King 95 Pro](https://www.montechpc.com/king-95-pro) | 475 × 442 × 300 |
| [Montech Sky Two](https://www.montechpc.com/sky-two) | 430 × 490 × 215 |
| [MSI MAG Forge 100M](https://www.msi.com/PC-case/MAG-FORGE-100M/Specification) | 421 × 499 × 210 |
| [MSI MPG Gungnir 110R](https://www.msi.com/PC-Case/MPG-GUNGNIR-110R/Specification) | 430 × 450 × 215 |
| [NZXT H5 Flow](https://support.nzxt.com/hc/en-us/articles/40225168535451-H5-Flow-2024-Specs) | 430 × 465 × 225 |
| [NZXT H5 Flow (2022)](https://support.nzxt.com/hc/en-us/articles/37734705208347-H5-2022-Series-Specs) | 446 × 464 × 227 |
| [NZXT H510](https://support.nzxt.com/hc/en-us/articles/37464879064347-H510-Series-Specs) | 428 × 460 × 210 |
| [NZXT H6 Flow](https://support.nzxt.com/hc/en-us/articles/40183529624347-H6-Flow-2023-Specs) | 415 × 435 × 287 |
| [NZXT H7 Flow](https://support.nzxt.com/hc/en-us/articles/40379376386203-H7-Flow-2024-Specs) | 468 × 544 × 244 |
| [NZXT H7 Flow (2022)](https://nzxt.com/en-IT/product/h7-flow?variant=1) | 480 × 505 × 230 |
| [NZXT H9 Elite](https://nzxt.com/en-intl/products/h9-elite) | 466 × 495 × 290 |
| [NZXT H9 Flow](https://support.nzxt.com/hc/en-us/articles/37159688790171-H9-Flow-2025-Specs) | 481 × 506 × 315 |
| [Phanteks Eclipse G360A](https://legacy.phanteks.com/Eclipse-G360A.html) | 455 × 465 × 200 |
| [Phanteks Eclipse P400A](https://legacy.phanteks.com/Eclipse-P400A.html) | 470 × 465 × 210 |
| [Phanteks NV7](https://phanteks.com/product/nv7-black/) | 532 × 586 × 253 |
| [Phanteks XT Pro](https://phanteks.com/product/xt-pro-black/) | 450 × 500 × 230 |
| [Thermaltake View 71](https://www.thermaltake.com/view-71-tempered-glass-edition.html) | 592 × 577 × 274 |

</details>

### Largo de las placas de video

Ningún programa ve cuánto mide una placa. Solo se sabe cuando la vende la propia NVIDIA, porque hay un único modelo de cada una: sale de sus páginas de las series [50](https://www.nvidia.com/en-us/geforce/graphics-cards/50-series/rtx-5090/), [40](https://www.nvidia.com/en-us/geforce/graphics-cards/40-series/rtx-4080-family/) y [30](https://nvidia.com/en-eu/geforce/graphics-cards/30-series/compare), y de su [comparador](https://www.nvidia.com/en-us/geforce/graphics-cards/compare/) para las anteriores. En las demás el dibujo usa un largo de ejemplo según sus ventiladores (172, 236 o 300 mm), y se puede escribir el verdadero.

## Consumo de otras partes

Los usa «¿Y si le pongo esto?», y están en `web/setup/gear.js`. Se leyeron en las páginas de los fabricantes el 24-12-2026; lo que no se encontró no está.

| Qué | Dato | De dónde sale |
|---|---|---|
| GeForce RTX 50, 40, 30, 20 y GTX 16 | Watts de la placa entera y fuente que pide | [Comparador de NVIDIA](https://www.nvidia.com/en-us/geforce/graphics-cards/compare/). Si un modelo tiene dos valores según la memoria, el más alto |
| Radeon RX 9000, 7000 y 6000 | «Typical Board Power» y fuente mínima | [Especificaciones de AMD](https://www.amd.com/en/products/specifications/graphics.html). De la RX 7900 GRE no dice la fuente |
| Ryzen 9000, 8000G, 7000 y 5000 | TDP × 1,35 | El TDP, de las [especificaciones de AMD](https://www.amd.com/en/products/specifications/processors.html). El 1,35 es la cuenta que AMD usa en todos los zócalos de la era Zen, según [le aclaró a Tom's Hardware](https://www.tomshardware.com/news/amd-corrects-socket-am5-for-ryzen-7000-power-specs-230w-peak-power-170w-tdp): 170 W son 230. La misma nota avisa que algunos Ryzen 5000 de 65 W usan menos, y da los 76 W del 5600X, que va con ese valor; en los otros, la cuenta puede quedar unos watts por arriba |
| Core de 12.ª, 13.ª y 14.ª generación y Core Ultra 200S | «Maximum Turbo Power» | La ficha de cada uno, por ejemplo la del [i9-14900K](https://www.intel.com/content/www/us/en/products/sku/236773/intel-core-i9-processor-14900k-36m-cache-up-to-6-00-ghz/specifications.html) |
| Discos de más | 8, 4 y 9 W como máximo para NVMe, SATA y rígido | Los mismos topes de «Partes sin sensor» |

## Lo que se prueba en cada parte

| Parte | Con qué se calcula | De dónde sale |
|---|---|---|
| Procesador y placa de video | P ≈ C · V² · f. Para el límite de la placa, velocidad ≈ raíz cúbica de los watts, porque la tensión sube casi con la velocidad | Es la aproximación de siempre para el consumo dinámico de un chip. No cuenta lo que pierde estando quieto, y la página lo dice |
| RAM | Se reescribe entera cada 32 ms la DDR5 y cada 64 la DDR4, a menos de 85 °C | [Resumen de la norma](https://en.wikipedia.org/wiki/DDR5_SDRAM). El [documento de Micron](https://www.micron.cn/content/dam/micron/global/public/products/white-paper/ddr5-new-features-white-paper.pdf) da un comando de refresco cada 3,9 µs |
| Discos | 5000, 550 y 180 MB/s con 6, 3 y 6,5 W | Valores típicos elegidos para el ejemplo, no del disco del usuario |
| Ventiladores | Aire con la velocidad, consumo con su cubo, ruido con 50 · log₁₀ | [Leyes de los ventiladores](https://www.engineeringtoolbox.com/fan-affinity-laws-d_196.html), y la del ruido, de [Comair Rotron](https://comairrotron.com/article/acoustic-noise-causes-rating-systems-and-design-guidelines.html). El calor que se lleva el aire: 1,2 kg/m³ y 1005 J/(kg·K) |
| Placa madre | I = P / V con 1,2 V, y la pérdida como I² · R | La tensión es una típica: wattscope no la lee |

**Cómo funciona, paso a paso.** Los esquemas muestran el orden de las cosas, no las medidas de una parte en particular. Los números que dan:

| Dato | De dónde sale |
|---|---|
| Mover un dato gasta mucho más que hacer la cuenta | [Horowitz, ISSCC 2014](https://gwern.net/doc/cs/hardware/2014-horowitz-2.pdf): traer algo de la DRAM lleva de 1 a 2 nJ, unas cien veces más que una operación o que leer la caché (unos 10 pJ) |
| ≈ 400 V adentro de una fuente con PFC activo | Alrededor de 390 V, en las [fuentes conmutadas](https://en.wikipedia.org/wiki/Switched-mode_power_supply) con corrección |
| Las etapas de una fuente | [Power Supplies 101](https://www.tomshardware.com/reviews/power-supplies-101,4193-10.html), de Tom's Hardware |
| ≈ 20 V para escribir una celda NAND | [Patente US 8.947.939](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8947939) |
| Dos pulsos por vuelta de un ventilador | [Especificación PWM de Noctua](https://noctua.at/pub/media/wysiwyg/Noctua_PWM_specifications_white_paper.pdf) |

## Equivalencias del historial

| Dato | Valor | De dónde sale |
|---|---|---|
| Lámpara LED de 9 W | 9 Wh por hora | [Tabla de consumos del ENRE](https://www.argentina.gob.ar/enre/uso-eficiente-y-seguro/consumo-basico-electrodomesticos) |
| Heladera con freezer | 90 Wh por hora | La misma tabla: 200 W de potencia, ya contando que arranca y para |
| Aire acondicionado inverter de 3500 frigorías | 1048 Wh por hora | La misma tabla |
| Emisiones de la electricidad | 346 g de CO₂ equivalente por kWh en Argentina en 2025; 458 g en el mundo | [Ember, a través de Our World in Data](https://ourworldindata.org/grapher/carbon-intensity-electricity). Cuenta todo el ciclo de vida, no solo la combustión |

El país sale de la región que tiene Windows, y para los que no están en la lista se usa el promedio del mundo. La Secretaría de Energía publica un [factor propio para la red argentina](https://datos.gob.ar/dataset/energia-calculo-factor-emision-co2-red-argentina-energia-electrica), pero llega hasta 2023 y no sirve para comparar con otros países.

## Fuentes evaluadas

| Fuente | Qué da | Admin | Resultado | Licencia |
|---|---|---|---|---|
| HWiNFO, memoria compartida | Todo, incluida potencia de cada DIMM DDR5 | No (HWiNFO corre como admin) | Funciona; la versión gratuita la apaga cada 12 h | Propietaria; el EULA prohíbe la ingeniería inversa |
| HWiNFO, Gadget (registro) | Solo los sensores marcados a mano, como texto | No | Descartado: configuración manual, entradas que desaparecen si un sensor falla | Propietaria |
| LibreHardwareMonitor 0.9.6 | CPU, GPU; DIMM sin potencia | Sí (PawnIO) | Coincide con HWiNFO; útil como referencia | MPL-2.0 |
| PawnIO | Acceso a MSR/SMBus | Sí | No hace falta: Windows ya expone RAPL | Driver firmado; módulos LGPL-2.1 |
| **Windows Energy Meter** (PDH, `\Energy Meter(*)\Power`) | Paquete y núcleos de la CPU, en mW | **No** | ✅ Elegido para CPU | Parte de Windows |
| **NVML** (`nvml.dll` del driver) | Potencia de placa de la GPU, en mW; su límite y qué la frena | **No** | ✅ Elegido para GPU NVIDIA | Parte del driver NVIDIA |
| **ADL** (`atiadlxx.dll` del driver) | Watts de la placa entera (sensor 73) o de su chip (sensor 23) | **No** | Elegido para GPU AMD, sin probar en una | Parte del driver AMD; los números salen de sus [encabezados](https://github.com/GPUOpen-LibrariesAndSDKs/display-library) |
| **Batería** (`CallNtPowerInformation`) | mW que entrega y cuánta carga queda | **No** | Elegido para notebooks, sin probar en una | Parte de Windows |
| **Nodos NUMA** (PDH, `\NUMA Node Memory(*)`) | Memoria total y libre de cada nodo | **No** | ✅ Elegido para la RAM de cada módulo | Parte de Windows |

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

**Con la GPU a fondo (22-12-2026).** Durante una prueba guiada, con 28 lecturas de wattscope y de HWiNFO tomadas a la vez:

| Componente | wattscope | HWiNFO | Diferencia |
|---|---|---|---|
| GPU | 424,0 W | 426,2 W | −0,5 % |
| CPU | 98,4 W | 100,6 W | −2,2 % |

### Contra el porcentaje de carga de un UPS (24-12-2026)

La PC de desarrollo y su monitor cuelgan de un TRV NEO 850 (850 VA, 510 W), que informa su carga en porcentaje. Se cruzaron 54 tramos de 5 minutos con lo que midió wattscope en los mismos momentos:

- **No es el porcentaje de los watts.** Con 10 % serían 51 W, y el procesador, la placa de video y la RAM solos ya le piden unos 75 W al enchufe.
- **Los datos de la PC solos no alcanzan.** La carga crece más rápido que la corriente, pero varias curvas los siguen con el mismo error, 8 a 9 %, y para ese 10 % dan de 75 a 300 W.
- **Una carga conocida elige la curva.** Con la PC en la pared, un ventilador que declara 55 W a máxima velocidad y el monitor (18 W según su ficha) marcaron 3 %. La única que pasa por ahí y por los tramos de la PC es `carga = (corriente ÷ 2,87 A)^1,67`, y para el 10 % da 149 W. Con lo que pueden variar esos 73 W y el redondeo del UPS, de 129 a 176 W.
- **El total de wattscope queda confirmado en reposo.** De esos 149 W, sin el monitor, a la PC le tocan unos 131. wattscope estimaba de 99 a 168, con el medio en 133.

Es la primera comprobación del total que no sale de sus propias cuentas. Los 55 W son los de la etiqueta y no una medición, así que falta repetirla con un medidor de enchufe, o contando los destellos del medidor de luz con todo lo demás apagado.

### Prueba guiada en la PC de desarrollo (etapas de 30 s)

| Etapa | Medido | CPU | GPU |
|---|---|---|---|
| Reposo | 60 W | — | — |
| Procesador a fondo | 124 W | 88 °C | — |
| Placa de video a fondo | 459 W | — | 61 °C |
| Las dos a fondo | 526 W | 88 °C | 68 °C |

En el enchufe se estimaron 578 a 661 W con las dos a fondo. Los hilos que hacen trabajar al procesador van con prioridad de reposo: con la siguiente (`LOWEST`) el consumo era el mismo, 96 W, pero Chrome se congelaba, porque baja su propia prioridad cuando no está adelante. Con la de reposo la página siguió a más de 160 cuadros por segundo.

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

### Informes de otros equipos

**AORUS 17X (i9-13980HX, RTX 4080 Laptop, Windows 11 build 26300), 23-12-2026, versión 0.10.0.** Enchufada y trabajando:

- Energy Meter responde en Intel: 61 W del paquete, sin canales por núcleo. Da también los núcleos juntos (PP0) y los gráficos integrados (PP1), y el canal de la memoria, que está siempre en cero. La página lo mostraba como «0 W, medido»: era un error.
- NVML responde: 81 W, y 87 W por su contador de energía.
- El porcentaje de Windows no trae dato para esa placa, y la batería no informa nada mientras está llena.
- HWiNFO figuraba sin datos aunque estaba abierto. El informe no decía por qué: ahora distingue si está cerrado, si no hay memoria compartida o si la apagó. wattscope lo busca en cada lectura, así que no hacía falta reiniciarlo.

### Contador de energía de NVML

`nvmlDeviceGetTotalEnergyConsumption` cuenta milijoules desde que arrancó el driver. En la RTX 3090 se comparó con el promedio de las lecturas de potencia, en tramos de 20 s:

| Carga | Contador | Lecturas | Diferencia |
|---|---|---|---|
| Variable, 110 a 209 W | 142,3 W | 149,0 W | −4,5 % |
| Variable, 110 a 195 W | 128,9 W | 127,6 W | +1,0 % |
| Estable, 184 a 237 W (7 tramos) | 199,7 a 210,9 W | 203,3 a 214,3 W | −1,5 a −2,3 % |

- `nvmlDeviceGetPowerUsage` dio lo mismo que el campo 185, que NVIDIA define como el promedio de un segundo desde la arquitectura Ampere ([nvml.h](https://github.com/NVIDIA/go-nvml/blob/main/gen/nvml/nvml.h)). El campo instantáneo (186) promedió igual, dentro del 1 %.
- Con carga estable el contador queda siempre cerca de 2 % por debajo. Sin un medidor externo no se sabe cuál de los dos acierta. Por eso se usa solo cuando una lectura suelta deja tiempo sin cubrir.

### Saber si alguien usa la PC (22-12-2026)

`GetLastInputInfo` dice hace cuánto se tocó el teclado o el mouse, y `CallNtPowerInformation` con `SystemExecutionState`, si algún programa pidió que la PC o la pantalla sigan prendidas. Las dos responden sin permisos de administrador. En 4 minutos de uso normal con una lectura por segundo, el tiempo sin tocar nada subió hasta 7,7 s y volvió a cero, y el pedido de seguir despierta apareció y desapareció solo. Falta comprobar cuáles juegos lo piden: si uno no lo hace y se juega solo con un control, ese rato contaría como sin usar.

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
| **wattscope** con la página abierta | 0,4 % de un núcleo | 34 MB (17 MB son `nvml.dll`) |
| **wattscope 1.0** con su ventana abierta | 0,4 % de un núcleo | 24 MB |
| Su ventana (WebView2, 6 procesos), a la vista y con el 3D moviéndose | 23 % de un núcleo | 352 MB, que se liberan al cerrarla |

### Efecto de la página en la medición

Con la página visible en un monitor de 240 Hz, promedio de la GPU en W durante 8 s, alternando los tres modos:

| Animación | Tanda 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| 25 cuadros/s | 80 | 57 | 52 | 34 |
| 8 cuadros/s | 35 | 65 | 68 | 33 |
| Quieta | 37 | 68 | 33 | 33 |

La prueba no es concluyente, porque otros programas también usaban la GPU, pero sugiere que animar más rápido la despierta más seguido. Por eso el reloj quedó en 12 cuadros por segundo y se detiene cuando la página no tiene el foco.

**Relieve del fondo (0.5).** Mediana de la GPU durante 20 s, con los demás programas quietos: 31,0 W con el relieve y 31,0 W sin él; 31,1 W con la PC en 3D a la vista. Cada cuadro a ventana completa le lleva 0,9 ms a una RTX 3090. En una de cada cuatro cargas de la página la placa subió a unos 120 W durante 2 o 3 segundos; no se comprobó la causa. Falta medirlo en una GPU integrada.

**Relieve con más curvas y a 30 cuadros (0.9).** Cada cuadro de la ventana entera (1905 × 957 px) le lleva 0,22 ms a la RTX 3090, contra 0,37 ms antes de simplificar la parte más lenta del dibujo. A 30 por segundo son 6,6 ms de cada segundo. El efecto en watts no se pudo medir: mientras tanto había un juego abierto, y la placa pasaba de 34 a 230 W por él.

**PC en 3D con WebGL (0.6).** Mediana de la GPU en W durante 8 s, alternando el dibujo quieto con distintas velocidades y con otros programas abiertos:

| Modo | En cada tanda |
|---|---|
| Sin dibujar | 36,0; 35,1; 34,8; 80,0; 34,9 |
| 30 cuadros/s | 34,4; 42,4 |
| 15 cuadros/s | 35,5; 67,8 |
| 10 cuadros/s | 35,4 |
| 30 cuadros/s a media resolución | 37,1 |

Los saltos aparecen también sin dibujar, así que vienen de los demás programas. Con la GPU en reposo, dibujar a 30 cuadros por segundo no agregó nada que se pueda distinguir. Cada cuadro llevó entre 0,9 y 1,7 ms (`EXT_disjoint_timer_query_webgl2`, 1759 × 729 px). Falta medirlo en una GPU integrada y en un teléfono.

## Lo que recibe un celular (24-12-2026)

Medido en la puerta de los celulares, sin la primera carga de la página:

| | Al conectarse | Por hora |
|---|---|---|
| Versión 0.7 | — | unos 5 MB |
| Versión 0.8, con los dibujos cerrados | 56 KB | 1,0 MB |
| Versión 1.0, cifrada, con los dibujos cerrados | 10 KB | 1,8 MB |
| Versión 1.0, cifrada, con un dibujo abierto | 14 KB | 3,7 MB |

Lo cifrado viaja como texto, que ocupa un tercio más.

## Colores para daltonismo

Los tres colores se buscaron entre unas 400.000 combinaciones, maximizando la menor diferencia (ΔE en OKLab) entre cualquier par, con visión normal y simulando protanopía, deuteranopía y tritanopía (matrices de Machado, 2009). Los de siempre ya se distinguen con las dos primeras (11,5 o más), pero no con tritanopía (3,4).

| | CPU | GPU | RAM | Peor par |
|---|---|---|---|---|
| Sobre claro | `#1c62d8` | `#d65f0e` | `#71073a` | 25,7 |
| Sobre oscuro | `#6f9bff` | `#e0661c` | `#ffd0e4` | 20,3 |

## Cifrado, firma y ventana

- **ChaCha20-Poly1305 en Windows:** [desde Windows 10](https://learn.microsoft.com/en-us/windows/win32/seccng/cng-algorithm-identifiers), según Microsoft. El acceso directo que usa wattscope (`BCRYPT_CHACHA20_POLY1305_ALG_HANDLE`) está en sus cabeceras, pero no en [esa lista](https://learn.microsoft.com/en-us/windows/win32/seccng/cng-algorithm-pseudo-handles); se probó en Windows 11 25H2. Las pruebas usan los ejemplos de la [RFC 8439](https://www.rfc-editor.org/rfc/rfc8439).
- **ECDSA P-256:** la prueba usa el ejemplo A.2.5 de la [RFC 6979](https://www.rfc-editor.org/rfc/rfc6979).
- **WebView2:** [viene con Windows 11](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution). La ventana se abre en unos 0,1 s, y al cerrarla no queda ningún proceso suyo.
- **La puerta del celular,** con mensajes bien cerrados y contenido sin sentido: 33.000 en 15 segundos, sin fallas. Con 30 conexiones que mandan una letra cada 0,3 s, vuelve a atender en 5 segundos.

## El firewall de Windows y el celular

El 2026-12-22 un iPhone 14 leyó el código, pero la página quedó cargando para siempre. Lo que se encontró en la PC:

- La red es privada, el puerto responde desde la propia PC y el teléfono está en la misma red.
- Los tres perfiles del firewall bloquean lo que entra y tienen **apagados los avisos** (`NotifyOnListen: False`). Entre las 516 reglas no hay ninguna de wattscope. Con los avisos apagados, [Windows bloquea igual, pero no pregunta](https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-server-2008-R2-and-2008/cc771920(v=ws.10)): el teléfono espera una respuesta que no llega.
- `INetFwMgr::IsPortAllowed` no sirve para detectarlo: contestó que sí hasta para un programa inventado. Por eso se leen las reglas del registro, que cualquier usuario puede ver.
- Las aplicaciones de la tienda tienen reglas que no nombran ningún programa (se reconocen por `PFN` y `LUOwn`). Sin descartarlas, todo parecía permitido.
- Tailscale agrega su propia regla para lo que llega por su red, según [su código](https://github.com/tailscale/tailscale).
- En el iPhone, una página agregada a la pantalla de inicio [no comparte las cookies de Safari](https://developer.apple.com/videos/play/wwdc2023/10120/).

Con el permiso dado, el mismo iPhone cargó la página entera por wifi, con la PC en 3D y sin trabas.

## Qué hizo cada programa

Medido el 2026-12-22 en la PC de desarrollo (Windows 11, Ryzen 5 7600, RTX 3090), sin permisos de administrador.

- **Costo:** la lista de 145 procesos llega en 0,7 a 1,3 ms y los 227 motores de GPU en 0,3 a 0,4 ms. Cada 5 segundos no se nota.
- **A quién se le puede preguntar:** 49 de los 145 procesos no dejan ver su archivo. Son todos de Windows (servicios, `dwm`, `csrss`). Un programa abierto como administrador, como HWiNFO, sí deja.
- **Los ciclos sirven y el tiempo no:** el tiempo de CPU de Windows avanza de a 15,6 ms, así que un proceso que trabaja poco figura en cero o de más. Los ciclos cuentan todo.
- **Las cuentas cierran:** en 30 segundos con un juego abierto, los sensores dieron 53,4 W de CPU y 193,4 W de GPU, y la suma de lo repartido y lo que quedó sin repartir, 55,1 y 196,8 W. La diferencia es de los segundos que entran en cada ventana. Con dos procesos de cálculo sumados aparecieron con su parte (6,8 W) y la suma volvió a cerrar.
- **Lo que no se puede comprobar:** que la parte de cada programa sea la real. No hay ningún medidor por programa contra el cual compararla; por eso va siempre con ≈.

### La memoria de cada módulo

En la PC de desarrollo hay un módulo de 16 GB y otro de 32 GB, y la BIOS los separa en dos nodos NUMA. Windows informa 32.405 y 16.351 MB, así que cada nodo es un módulo entero, aunque el primero no es el del canal A. Con 11,5 GB en uso había 11,1 GB en el de 32 y 0,4 GB en el de 16: llena uno y después el otro.

### HWiNFO

Los pasos de la bienvenida salen de su manual, que se instala con la versión 8.50: las dos formas de bajarlo, el permiso de administrador, «Sensors-only», la pestaña «General / User Interface», «Shared Memory Support», «Auto Start» y el límite de 12 horas. El ejecutable está firmado por «REALiX, s.r.o.».

## Acceso desde fuera de casa

Consultado el 2026-12-22, en resúmenes de búsqueda de la documentación oficial. Falta probarlo con una cuenta real.

- El plan [Personal de Tailscale](https://tailscale.com/pricing) es gratis para uso no comercial, para hasta 6 usuarios.
- Da direcciones del rango [100.64.0.0/10](https://tailscale.com/docs/concepts/tailscale-ip-addresses), y cada equipo llega a 100.100.100.100. Con esos dos datos wattscope reconoce si está conectado, sin hablar con el servicio.
- El tráfico entre equipos va cifrado con WireGuard.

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
| 1 | Volver de suspensión | El código descarta los intervalos largos; falta probarlo en vivo |
| 2 | Otras PCs: Ryzen anteriores, más Intel, Windows 10 y Windows en otro idioma | Informe técnico de cada equipo |
| 3 | Notebooks: que la GPU dedicada se apague con wattscope abierto | En el informe, el estado de la placa antes y después de preguntarle; y la batería con y sin wattscope |
| 14 | Los rangos de notebooks, mini PC y todo en uno, y el de una CPU sin medidor | Un medidor de enchufe en esos equipos |
| 4 | GPU AMD (ADL) e Intel | Requiere ese hardware: hasta ahora solo se probó qué pasa cuando no está |
| 12 | La batería de una notebook | Requiere ese hardware: el dibujo se probó con una lectura inventada |
| 13 | El consumo de un monitor contra un medidor | Medidor de enchufe, con brillo mínimo y máximo |
| 5 | Enchufe inteligente real | Hasta ahora solo se probó con un simulador que responde como indica la documentación de Shelly |
| 6 | Huella durante horas | Contadores del proceso |
| 7 | El total estimado contra un medidor real | Medidor de enchufe, en reposo y con carga |
| 8 | Acceso desde fuera de casa con Tailscale, desde un Android, y la página agregada a la pantalla de inicio | Por wifi ya se probó con un iPhone 14 |
| 9 | La PC en 3D en una GPU integrada | Cuadros por segundo y consumo; en un teléfono, el gasto de batería |
| 10 | «Sin usar» con un juego que se maneja solo con joystick | Ver si le pide a Windows que siga despierto |
| 15 | Lo que usa una PC suspendida | Medidor de enchufe |
| 11 | El aviso de reposo más alto de lo habitual en el uso diario | Hacen falta varios días de historial |

## Correcciones a análisis externos

Revisión del 2026-12-21 sobre propuestas generadas con otros asistentes:

- **"La curva 80 Plus incluye la caída por debajo del 20 %":** la certificación no define esos puntos, salvo Titanium al 10 %. Por debajo, el valor es extrapolado.
- **"Intel IGCL permite leer potencia sin admin":** no está verificado. Queda como "por investigar".
