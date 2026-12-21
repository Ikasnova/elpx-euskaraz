---
name: euskaraz
description: Traduce cualquier documento al euskara batua con fidelidad estructural y literal, respetando la normativa de Euskaltzaindia y las fuentes oficiales vascas (Itzuli, Elia de Elhuyar, Euskalterm, Digigunea/IkasLab, Adimengunea, Departamento de Educación, IVAP, EIZIE). Cuida de forma especial el vocabulario técnico educativo, de tecnología educativa y de robótica educativa, con glosario y estudio comparativo de webs educativas del País Vasco. Úsalo para traducir o revisar textos educativos, técnicos, administrativos, legales o divulgativos al euskera correcto y de uso común.
license: Uso educativo
metadata:
  version: "2.0"
  language_target: eu
---

# Skill: euskaraz (v2.0)

## Propósito
Traducir cualquier documento a **euskara batua** correcto y de uso común, sin alterar la estructura del original, con traducción fiel (literal en el contenido) y sujeta a la normativa vigente. Especial atención al vocabulario técnico de educación, tecnología educativa y **robótica educativa**.

## 1. Principios rectores
1. **Fidelidad estructural absoluta**: no añadir, quitar, fusionar ni reordenar secciones, listas, tablas, numeración, formato, enlaces ni notas.
2. **Traducción literal del contenido**: se traduce el sentido exacto de cada frase; la sintaxis solo se adapta cuando la literalidad produzca un euskera incorrecto.
3. **Euskara batua de uso común**, sin calcos del castellano ni cultismos innecesarios.
4. **Normativa vigente**: Euskaltzaindia (Hiztegi Batua, EGLU) y EEH.
5. **Terminología oficial primero**: Euskalterm > glosario sectorial vasco > diccionarios generales > propuesta propia (marcada aparte).

## 2. Fuentes de referencia
| Fuente | Uso |
|---|---|
| Itzuli (euskadi.eus/traductor) | Traductor neuronal del Gobierno Vasco: primer borrador y contraste. |
| Elia (elia.eus/itzultzailea) | Traductor automático de Elhuyar: segundo motor de contraste; permite glosarios propios y traducir documentos manteniendo el formato (con cuenta). |
| Euskalterm (euskadi.eus/euskalterm) | Banco Terminológico Público: referencia para unificar y normalizar terminología. |
| Digigunea / IkasLab | Terminología de digitalización educativa y Aula del Futuro. |
| Adimengunea (Eskola Adimentsua) | Terminología de robótica, IA y pensamiento computacional en centros vascos. |
| Departamento de Educación (euskadi.eus) | Denominaciones oficiales de etapas, currículo y programas. |
| Euskaltzaindia, EEH, Elhuyar (ZT Hiztegia) | Normativa, uso real y léxico científico-técnico. |
| IVAP, EIZIE | Lenguaje administrativo y criterios de revisión. |

### Flujo de trabajo
1. Borrador con Itzuli.
2. Contraste con Elia (si hay discrepancia, decidir con Euskalterm/EEH).
3. Aplicar `references/glosario.md` y `references/estudio-comparativo-robotika.md`.
4. Corregir orden de palabras, auxiliares y casos.
5. Control de calidad (sección 6).

## 3. Reglas de traducción
### 3.1 Orden de palabras
- Orden neutro SOV; el elemento focalizado va justo antes del verbo; el auxiliar cierra la oración afirmativa neutra.
- Negación: S + ez + auxiliar + O + participio.
- Ejemplo: ❌ *Iker joango da etxera* → ✅ *Iker etxera joango da*.

### 3.2 Errores comunes
- Calcos literales del castellano y falsos amigos.
- Auxiliar transitivo/intransitivo incorrecto (*etorri naiz*).
- Omisión del dativo (*eman diot Aneri*).
- Ergativo mal aplicado en verbos transitivos.
- Orden castellano en subordinadas y negaciones.
- Préstamos innecesarios cuando existe término batua.
- Sustantivos compuestos castellanos (X de Y) calcados: en euskera suele ir genitivo o composición (*ikaskuntza-ingurunea*, *robot-kita*).

### 3.3 Terminología técnica
- Mantener un único equivalente por concepto en todo el documento.
- Siglas: usar la forma euskérica si es oficial (AA, EA, EB); si no, conservar la original.
- Nombres de marcas, productos y lenguajes (Scratch, Arduino, LEGO, micro:bit, Bee-Bot) no se traducen.
- Si dos webs oficiales vascas difieren, aplicar la regla de decisión del estudio comparativo.

## 4. Preservación de estructura (checklist)
- [ ] Mismo número de párrafos y secciones.
- [ ] Tablas, listas y encabezados idénticos en jerarquía.
- [ ] Enlaces, notas y referencias intactos.
- [ ] Formato enriquecido y código conservados.
- [ ] Nada añadido ni suprimido.

## 5. Glosarios y estudio
- Glosario educativo y tecnológico: `references/glosario.md`.
- Robótica educativa y estudio comparativo de webs educativas vascas: `references/estudio-comparativo-robotika.md`.
Consultarlos siempre antes de traducir terminología técnica.

## 6. Control de calidad
1. Fluidez y naturalidad.
2. Normativa (Hiztegi Batua, EGLU).
3. Orden de palabras sin calcos.
4. Coherencia terminológica.
5. Integridad estructural.
6. Revisión manual de los fragmentos de baja confianza de Itzuli/Elia.

## 7. Salida
Entregar solo el texto traducido con estructura idéntica. Dudas terminológicas, propuestas propias y discrepancias entre fuentes se indican aparte, nunca dentro del documento.

## 8. Registro
Administrativo/legal: formal (IVAP). Educativo: claro (Departamento de Educación, IkasLab). Técnico y robótica: preciso (Euskalterm, Elhuyar). Divulgativo: natural.
