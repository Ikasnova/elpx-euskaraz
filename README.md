# elpx-euskaraz · Traductor de proyectos eXeLearning 4.0+ (`.elpx`) al euskara batua

🚀 **Aplicación web desplegada (ejecutable directamente en el navegador)**: **https://ikasnova.github.io/elpx-euskaraz/**

Aplicación web (ejecutable tanto en **GitHub Pages 100% en navegador** sin instalar nada como en **servidor local Node.js**) para traducir proyectos de **eXeLearning 4.0 o superior (`.elpx`, formato ODE 2.0)** del castellano (u otro idioma de origen) al **euskara batua**, siguiendo estrictamente la **skill `euskaraz` v2.0** (`SKILL.md`).

> **Privacidad en la versión web**: en GitHub Pages todo el procesamiento del `.elpx`, la validación SHA-256 y la caché se ejecutan localmente en tu navegador (tus archivos nunca se suben a ningún servidor). Para motores con restricciones CORS en navegador (como Itzuli o Elia), puedes usar la versión local (`npm start`) o indicar un endpoint proxy.

## Regla fundamental: solo se modifica el texto

- **Jerarquía y orden idénticos**: mismas páginas, bloques e iDevices, sin añadir, eliminar, fusionar ni reordenar nodos.
- **Recursos intactos byte a byte**: imágenes, audio, vídeo, PDF, `screenshot.png`, `content.dtd`, temas, CSS y JS se copian sin alteración (verificado mediante SHA-256) manteniendo orden y método de compresión originales en el ZIP.
- **HTML y JSON sin daños**: las etiquetas inline (`<b>`, `<a>`, `<em>`, `<span>`, `<br>`, `<code>`) y fórmulas LaTeX se protegen con marcadores (`[[T0]]...[[/T0]]`, `[[V1]]`) y se reconstruyen de forma lossless; también se traducen `alt`, `title`, `aria-label` y `placeholder` y las cadenas visibles dentro de `jsonProperties`.
- **Metadato de idioma**: actualiza `pp_lang` a `eu` únicamente si el campo ya existe en `content.xml`.
- **Salida limpia**: ninguna nota ni duda terminológica entra dentro del `.elpx`; todo se entrega aparte en `informe-traduccion.md` e `informe-integridad.md`.

## Justificación tecnológica (Node.js)

Se ha implementado en **Node.js (v20+, ESM) + Express + JSZip + `@xmldom/xmldom` + Cheerio** con interfaz web HTML5/CSS/JS accesible (WCAG 2.1 AA):
1. **Alineación nativa con eXeLearning 4.0**: eXeLearning 4.0 está desarrollado en TypeScript/Node.js y combina XML (`content.xml`), HTML (`htmlView`) y JSON embebido (`jsonProperties`).
2. **Disponibilidad directa en el entorno**: funciona de inmediato con Node.js sin requerir compiladores nativos C++ en Windows (como ocurre frecuentemente con `lxml`).
3. **Baterías incluidas**: `fetch` nativo, `node:crypto` para SHA-256 y `node:test` para tests automatizados sin dependencias pesadas.

## Estructura del proyecto

```text
elpx-euskaraz/
├── package.json
├── README.md
├── SKILL.md                               # Skill euskaraz v2.0
├── references/
│   ├── glosario.md                        # Glosario educativo y tecnológico editable
│   └── estudio-comparativo-robotika.md    # Estudio comparativo de robótica educativa editable
├── samples/
│   └── robotika-demo.elpx                 # Paquete .elpx 4.0 de muestra (4 páginas, 6 iDevices)
├── scripts/
│   ├── create-sample-elpx.js              # Generador del .elpx de muestra
│   └── inspect-elpx.js                    # Inspector CLI de estructura .elpx
├── src/
│   ├── server.js                          # Servidor Express + SSE + endpoints de exportación
│   ├── elpx/
│   │   ├── zip-handler.js                 # Desempaquetado/reempaquetado lossless con orden y compresión
│   │   ├── xml-parser.js                  # Parser ODE 2.0, validación v4.0+ y mutación quirúrgica
│   │   ├── html-segments.js               # Segmentación HTML con protección de etiquetas inline y fórmulas
│   │   ├── json-segments.js               # Extractor/reconstructor seguro para jsonProperties
│   │   └── validator.js                   # Comparador estructural antes/después y verificador SHA-256
│   ├── translation/
│   │   ├── glossary-loader.js             # Carga de glosarios editables + glosario personalizado
│   │   ├── cache.js                       # Caché persistente local + memoria de traducción del proyecto
│   │   ├── providers.js                   # Itzuli, Elia, OpenAI/compatible, Gemini, Anthropic y Demo local
│   │   ├── qa-engine.js                   # Control de calidad en 6 puntos, SOV/calcos y siglas/marcas
│   │   └── pipeline.js                    # Flujo completo de 5 pasos de la skill euskaraz v2.0
│   └── reports/
│       ├── translation-report.js          # Generador de informe-traduccion.md
│       └── integrity-report.js            # Generador de informe-integridad.md
├── public/
│   ├── index.html                         # Interfaz web en español (WCAG 2.1 AA)
│   ├── styles.css
│   └── app.js
└── tests/
    └── elpx-euskaraz.test.js              # Suite completa de tests obligatorios
```

## Instalación y uso

```bash
# 1. Instalar dependencias
npm install

# 2. (Opcional) Regenerar e inspeccionar el .elpx de muestra
npm run create-sample
npm run inspect-sample

# 3. Ejecutar los tests automatizados
npm test

# 4. Iniciar la aplicación web local (http://127.0.0.1:3000)
npm start
```

Abre `http://127.0.0.1:3000` en tu navegador:
1. Sube un archivo `.elpx` de eXeLearning 4.0+ (o pulsa **"Cargar .elpx de muestra"**).
2. Elige el motor principal (**Itzuli**, **Elia**, **OpenAI / Compatible**, **Google Gemini**, **Anthropic Claude** o **Modo demostración local** sin clave API) y opcionalmente un motor de contraste.
3. Carga un glosario adicional si lo necesitas o edita directamente `references/glosario.md` y `references/estudio-comparativo-robotika.md`.
4. Ejecuta la traducción viendo el progreso por página en tiempo real.
5. Revisa y edita cualquier segmento en la vista previa lado a lado (**Original / Euskara batua**) con indicadores de los 6 puntos de control de calidad.
6. Valida y descarga `<proyecto>-eu.elpx`, `informe-traduccion.md` e `informe-integridad.md`.

## Seguridad de claves API y caché local

- Las claves API se envían únicamente en memoria para ejecutar la petición de traducción, se limpian inmediatamente al finalizar y **nunca se escriben en logs, caché, informes ni `.elpx`**.
- En el navegador solo se almacenan en `localStorage` si marcas explícitamente la casilla correspondiente, y pueden borrarse en un clic.
- La caché local (`data/cache.json`) guarda únicamente los textos traducidos indexados por hash de configuración y glosario, permitiendo reanudar trabajos sin repetir llamadas a la API.
