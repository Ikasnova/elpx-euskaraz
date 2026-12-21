# Estudio comparativo de robótica educativa en portales educativos vascos

> Archivo editable utilizado por la skill `euskaraz` v2.0 para unificar criterios terminológicos en **robótica educativa** cuando existen variantes entre portales oficiales del País Vasco.

## 1. Regla de decisión ante discrepancias entre fuentes vascas
Cuando dos webs oficiales vascas difieren en un término de robótica educativa, se aplica este orden de prelación obligatorio:
1. **Euskalterm** (Banco Terminológico Público Vasco — término normalizado con grado de fiabilidad 4 o 3).
2. **Adimengunea (Eskola Adimentsua)** y **Digigunea / IkasLab** (uso institucional en programas del Departamento de Educación del Gobierno Vasco).
3. **Elhuyar ZT Hiztegia** y **Euskaltzaindia (Hiztegi Batua / EEH)**.
4. En igualdad de rango, elegir la forma más transparente y extendida en los centros educativos de la CAPV, **manteniendo siempre un único equivalente en todo el proyecto** y registrando la discrepancia en `informe-traduccion.md`.

## 2. Tabla comparativa y término adoptado

| Castellano | Término adoptado (euskara batua) | Variantes detectadas en portales | Fuente preferente | Notas de uso |
|---|---|---|---|---|
| robótica educativa | hezkuntza-robotika | *robotika hezitzailea* (en algunos blogs docentes) | Adimengunea / Euskalterm | Forma institucional estándar en Eskola Adimentsua |
| kit de robótica | robotika-kita | *robot-kita*, *robotika kit-a* | Adimengunea / Euskaltzaindia | Plural: *robotika-kitak*; usar guion en composición |
| robot educativo | hezkuntza-robota | *robot hezitzailea* | Adimengunea / IkasLab | Coherente con *hezkuntza-robotika* |
| sensor | sentsorea | *detektagailua* (uso parcial) | Euskalterm / Elhuyar ZT | Término técnico general |
| sensor de ultrasonidos | ultrasoinu-sentsorea | *ultrasoinuen sentsorea* | Euskalterm / Elhuyar ZT | Composición sin calco *de* |
| actuador | eragingailua | *aktuadorea* (préstamo coloquial) | Euskalterm / Elhuyar ZT | Evitar préstamo innecesario *aktuadore* |
| microcontrolador | mikrokontrolagailua | *mikrokontroladorea* | Euskalterm / Elhuyar ZT | Forma normalizada en ZT Hiztegia |
| servomotor | serbomotorra | *servomotorra* | Euskalterm / Euskaltzaindia | Adaptación gráfica `b` según Hiztegi Batua |
| tapete de cuadrícula | lauki-sareko alfonbra | *sareta-tapetea*, *lauki-tapetea* | IkasLab / uso escolar | Transparente en Infantil y Primaria (Bee-Bot) |
| botones físicos direccionales | norabide-botoi fisikoak | *botoi fisiko direkzionalak* | Adimengunea / Euskaltzaindia | Evitar calco *direkzional* |
| prototipo | prototipoa | — | Euskaltzaindia / Euskalterm | Término normalizado |
| aula de tecnología | teknologia-gela | *teknologiako gela* | Hezkuntza Saila | Composición con guion |
| guía práctica de laboratorio | laborategiko gida praktikoa | — | Euskalterm | Genitivo locativo `-ko` |
| señales luminosas | argi-seinaleak | *seinale argitsuak* | Euskalterm | Composición natural en euskera |
| detectar obstáculos | oztopoak detektatu | *oztopoak hauteman* | Euskalterm / Adimengunea | *detektatu* en sensores técnicos |
| ángulo de giro | biraketa-angelua | *biratzeko angelua* | Euskalterm / Elhuyar ZT | Término técnico normalizado |
| ondas acústicas | uhin akustikoak | *soinu-uhinak* | Euskalterm / Elhuyar ZT | Precisión técnica en ultrasonidos |
| pista de conexión | konexio-pista | *konexioaren pista* | Adimengunea / técnico | Composición estándar |

## 3. Reglas morfosintácticas críticas en textos de robótica
1. **Compuestos castellanos (`X de Y`)**: evitar el calco literal; emplear composición con guion o genitivo (`robotika-kita`, `ultrasoinu-sentsorea`, `biraketa-angelua`, `ikaskuntza-ingurunea`).
2. **Verbos transitivos con ergativo (`-k`)**: en sujetos agentes (p. ej. *El sensor mide la distancia* → *Sentsoreak distantzia neurtzen du*; nunca *Sentsorea distantzia neurtzen du*).
3. **Orden neutro SOV y negación**: el verbo cierra la frase afirmativa y en negación se sigue `S + ez + auxiliar + O + participio` (*Scratch ez da robot industrialetarako bakarrik erabiltzen*).
4. **Conservación estricta de marcas y código**: `Scratch`, `Arduino`, `LEGO`, `micro:bit`, `Bee-Bot`, `digitalWrite(...)`, fórmulas LaTeX y URLs nunca se alteran.
