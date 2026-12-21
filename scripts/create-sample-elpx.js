import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

// Minimal valid 1x1 PNG binary (67 bytes)
const SAMPLE_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de' +
  '0000000c49444154789c63f8cfc000000301010018dd8db00000000049454e44ae426082',
  'hex'
);

// Minimal valid PDF binary
const SAMPLE_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
  '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
  '3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\n' +
  'xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000054 00000 n \n0000000103 00000 n \n' +
  'trailer<</Size 4/Root 1 0 R>>\nstartxref\n161\n%%EOF\n',
  'utf8'
);

const CONTENT_DTD = `<!ELEMENT ode (userPreferences?, odeResources?, odeProperties?, odeNavStructures?)>
<!ATTLIST ode xmlns CDATA #IMPLIED version CDATA #REQUIRED>
<!ELEMENT userPreferences (userPreference*)>
<!ELEMENT userPreference (key, value)>
<!ELEMENT odeResources (odeResource*)>
<!ELEMENT odeResource (key, value)>
<!ELEMENT odeProperties (odeProperty*)>
<!ELEMENT odeProperty (key, value)>
<!ELEMENT odeNavStructures (odeNavStructure*)>
<!ELEMENT odeNavStructure (odePageId, odeParentPageId, pageName, odeNavStructureOrder, odeNavStructureProperties?, odePagStructures?)>
<!ELEMENT odeNavStructureProperties (odeNavStructureProperty*)>
<!ELEMENT odeNavStructureProperty (key, value)>
<!ELEMENT odePagStructures (odePagStructure*)>
<!ELEMENT odePagStructure (odePageId, odeBlockId, blockName, iconName?, odePagStructureOrder, odePagStructureProperties?, odeComponents?)>
<!ELEMENT odePagStructureProperties (odePagStructureProperty*)>
<!ELEMENT odePagStructureProperty (key, value)>
<!ELEMENT odeComponents (odeComponent*)>
<!ELEMENT odeComponent (odePageId, odeBlockId, odeIdeviceId, odeIdeviceTypeName, htmlView, jsonProperties, odeComponentsOrder?, odeComponentProperties?)>
<!ELEMENT odeComponentProperties (odeComponentProperty*)>
<!ELEMENT odeComponentProperty (key, value)>
<!ELEMENT key (#PCDATA)>
<!ELEMENT value (#PCDATA)>
<!ELEMENT odePageId (#PCDATA)>
<!ELEMENT odeParentPageId (#PCDATA)>
<!ELEMENT pageName (#PCDATA)>
<!ELEMENT odeNavStructureOrder (#PCDATA)>
<!ELEMENT odeBlockId (#PCDATA)>
<!ELEMENT blockName (#PCDATA)>
<!ELEMENT iconName (#PCDATA)>
<!ELEMENT odePagStructureOrder (#PCDATA)>
<!ELEMENT odeIdeviceId (#PCDATA)>
<!ELEMENT odeIdeviceTypeName (#PCDATA)>
<!ELEMENT htmlView (#PCDATA)>
<!ELEMENT jsonProperties (#PCDATA)>
<!ELEMENT odeComponentsOrder (#PCDATA)>
`;

export function buildSampleContentXml() {
  const textIntroHtml = `<div class="exe-text">
  <h2>Introducción a la robótica educativa</h2>
  <p>En este <b>entorno de aprendizaje</b> trabajaremos el <em>pensamiento computacional</em> y la inteligencia artificial (IA) en el Aula del Futuro.</p>
  <p>Utilizaremos kits de robótica con <strong>Arduino</strong>, <strong>micro:bit</strong>, <strong>Scratch</strong>, <strong>LEGO</strong> y <strong>Bee-Bot</strong>.<br/>Consulta la <a href="https://adimengunea.hezkuntza.net" target="_blank" rel="noopener">guía oficial de Adimengunea</a> para más información.</p>
  <figure class="exe-figure exe-image">
    <img src="{{context_path}}/content/resources/robot.png" alt="Robot educativo programable sobre un tapete de cuadrícula" title="Prototipo de robot educativo" width="320" height="240"/>
    <figcaption>Figura 1: Prototipo montado en el aula de tecnología.</figcaption>
  </figure>
  <ul>
    <li>Diseñar algoritmos sencillos paso a paso.</li>
    <li>Probar sensores de ultrasonidos y actuadores en el aula.</li>
    <li>Evaluar el proyecto mediante una rúbrica de aprendizaje.</li>
  </ul>
  <p>Ejemplo de código en Python: <code>digitalWrite(LED_BUILTIN, HIGH)</code> y fórmula de velocidad: $$v = \\frac{d}{t}$$.</p>
  <table class="exe-table">
    <caption>Comparativa de placas educativas</caption>
    <thead>
      <tr><th>Placa</th><th>Nivel educativo</th><th>Entorno de programación</th></tr>
    </thead>
    <tbody>
      <tr><td>Bee-Bot</td><td>Educación Infantil</td><td>Botones físicos direccionales</td></tr>
      <tr><td>micro:bit</td><td>Educación Primaria</td><td>Programación por bloques</td></tr>
      <tr><td>Arduino</td><td>Educación Secundaria Obligatoria</td><td>Código estructurado</td></tr>
    </tbody>
  </table>
</div>`;

  const textIntroJson = JSON.stringify({
    ideviceId: '20260601120001COMP01',
    type: 'text',
    textInfoDurationInput: '45 minutos',
    textInfoParticipantsInput: 'Trabajo en equipo',
    textTextarea: textIntroHtml,
    textFeedbackInput: 'Recuerda guardar tu proyecto antes de probar el robot.'
  });

  const tfHtml = `<div class="exe-truefalse">
  <p class="exe-instructions">Indica si las siguientes afirmaciones sobre robótica educativa son verdaderas o falsas.</p>
  <ol class="tf-list">
    <li>
      <p>Un sensor recoge datos del entorno físico y los envía al microcontrolador.</p>
      <div class="feedback">Correcto: el sensor mide magnitudes físicas como distancia, luz o temperatura.</div>
    </li>
    <li>
      <p>Scratch solo funciona con robots industriales y no sirve para el aula.</p>
      <div class="feedback">Incorrecto: Scratch es un entorno educativo de programación por bloques muy usado en Primaria y Secundaria.</div>
    </li>
  </ol>
</div>`;

  const tfJson = JSON.stringify({
    type: 'trueorfalse',
    instructions: 'Indica si las siguientes afirmaciones sobre robótica educativa son verdaderas o falsas.',
    questions: [
      {
        id: 'q1',
        question: '<p>Un sensor recoge datos del entorno físico y los envía al microcontrolador.</p>',
        answer: true,
        feedback: '<p>Correcto: el sensor mide magnitudes físicas como distancia, luz o temperatura.</p>'
      },
      {
        id: 'q2',
        question: '<p>Scratch solo funciona con robots industriales y no sirve para el aula.</p>',
        answer: false,
        feedback: '<p>Incorrecto: Scratch es un entorno educativo de programación por bloques muy usado en Primaria y Secundaria.</p>'
      }
    ],
    msgs: {
      msgTrue: 'Verdadero',
      msgFalse: 'Falso',
      msgCheck: 'Comprobar respuesta',
      msgScore: 'Puntuación obtenida'
    }
  });

  const sensorsHtml = `<div class="exe-text">
  <h3>Sensores, actuadores y control</h3>
  <p>Los sensores permiten detectar obstáculos y líneas, mientras que los actuadores generan movimiento o señales luminosas.</p>
  <p>Descarga la <a href="{{context_path}}/content/resources/guia.pdf" title="Descargar guía práctica en PDF">guía práctica de laboratorio (PDF)</a>.</p>
  <div class="interactive-search">
    <label for="sensor-filter">Buscar componente</label>
    <input id="sensor-filter" type="text" placeholder="Escribe el nombre de un sensor o actuador" aria-label="Filtrar lista de sensores y actuadores"/>
    <button type="button" aria-label="Mostrar pista de conexión">Ver pista</button>
  </div>
</div>`;

  const sensorsJson = JSON.stringify({
    ideviceId: '20260601120101COMP03',
    type: 'text',
    textTextarea: sensorsHtml
  });

  const flipcardsHtml = `<div class="exe-flipcards">
  <p>Haz clic en cada tarjeta para descubrir la definición técnica.</p>
  <div class="flipcard-item">
    <div class="front">Sensor de ultrasonidos</div>
    <div class="back">Mide la distancia hasta un objeto mediante ondas acústicas.</div>
  </div>
  <div class="flipcard-item">
    <div class="front">Servomotor</div>
    <div class="back">Actuador que permite controlar con precisión el ángulo de giro.</div>
  </div>
</div>`;

  const flipcardsJson = JSON.stringify({
    type: 'flipcards',
    instructions: 'Haz clic en cada tarjeta para descubrir la definición técnica.',
    cards: [
      {
        id: 'c1',
        front: 'Sensor de ultrasonidos',
        back: 'Mide la distancia hasta un objeto mediante ondas acústicas.',
        image: '{{context_path}}/content/resources/robot.png',
        alt: 'Esquema del sensor de ultrasonidos'
      },
      {
        id: 'c2',
        front: 'Servomotor',
        back: 'Actuador que permite controlar con precisión el ángulo de giro.',
        image: '',
        alt: ''
      }
    ]
  });

  const quizHtml = `<div class="exe-quiz">
  <p class="quiz-question">¿Qué estructura de programación repite un bloque de instrucciones mientras se cumple una condición?</p>
  <ul class="quiz-options">
    <li>Bucle condicional</li>
    <li>Variable global</li>
    <li>Puerto serie</li>
  </ul>
  <p class="quiz-feedback">Un bucle condicional repite las instrucciones mientras la condición sea verdadera.</p>
</div>`;

  const quizJson = JSON.stringify({
    type: 'multichoice',
    title: 'Comprueba lo aprendido',
    instructions: 'Selecciona la respuesta correcta.',
    questions: [
      {
        id: 'mc1',
        question: '¿Qué estructura de programación repite un bloque de instrucciones mientras se cumple una condición?',
        options: [
          { text: 'Bucle condicional', isCorrect: true, feedback: '¡Exacto! El bucle repite el bloque mientras se cumple la condición.' },
          { text: 'Variable global', isCorrect: false, feedback: 'Una variable almacena datos, no repite instrucciones.' },
          { text: 'Puerto serie', isCorrect: false, feedback: 'El puerto serie se usa para la comunicación entre dispositivos.' }
        ]
      }
    ]
  });

  const rubricHtml = `<div class="exe-rubric">
  <h3>Rúbrica de evaluación del proyecto</h3>
  <table class="rubric-table">
    <thead>
      <tr><th>Criterio</th><th>Excelente</th><th>Adecuado</th><th>En proceso</th></tr>
    </thead>
    <tbody>
      <tr>
        <td>Diseño del algoritmo</td>
        <td>El algoritmo resuelve el reto con claridad y eficiencia.</td>
        <td>El algoritmo funciona con pequeños ajustes.</td>
        <td>El algoritmo presenta errores de lógica.</td>
      </tr>
      <tr>
        <td>Trabajo cooperativo</td>
        <td>Todos los miembros participan de forma equilibrada.</td>
        <td>La participación es mayoritariamente equilibrada.</td>
        <td>Es necesario mejorar el reparto de tareas.</td>
      </tr>
    </tbody>
  </table>
</div>`;

  const rubricJson = JSON.stringify({
    type: 'rubric',
    title: 'Rúbrica de evaluación del proyecto',
    description: 'Criterios de evaluación para el reto de robótica educativa.',
    criteria: [
      {
        id: 'crit1',
        title: 'Diseño del algoritmo',
        levels: [
          { title: 'Excelente', description: 'El algoritmo resuelve el reto con claridad y eficiencia.', points: 3 },
          { title: 'Adecuado', description: 'El algoritmo funciona con pequeños ajustes.', points: 2 },
          { title: 'En proceso', description: 'El algoritmo presenta errores de lógica.', points: 1 }
        ]
      },
      {
        id: 'crit2',
        title: 'Trabajo cooperativo',
        levels: [
          { title: 'Excelente', description: 'Todos los miembros participan de forma equilibrada.', points: 3 },
          { title: 'Adecuado', description: 'La participación es mayoritariamente equilibrada.', points: 2 },
          { title: 'En proceso', description: 'Es necesario mejorar el reparto de tareas.', points: 1 }
        ]
      }
    ]
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
  <userPreferences>
    <userPreference>
      <key>showIdevicesGrouped</key>
      <value>true</value>
    </userPreference>
  </userPreferences>
  <odeResources>
    <odeResource>
      <key>20260601120000RES001</key>
      <value>content/resources/robot.png</value>
    </odeResource>
    <odeResource>
      <key>20260601120000RES002</key>
      <value>content/resources/guia.pdf</value>
    </odeResource>
  </odeResources>
  <odeProperties>
    <odeProperty>
      <key>pp_title</key>
      <value>Robótica educativa y pensamiento computacional</value>
    </odeProperty>
    <odeProperty>
      <key>pp_subtitle</key>
      <value>Situación de aprendizaje para el Aula del Futuro</value>
    </odeProperty>
    <odeProperty>
      <key>pp_description</key>
      <value>Recurso educativo abierto para trabajar la robótica educativa, los sensores y la programación por bloques en el aula.</value>
    </odeProperty>
    <odeProperty>
      <key>pp_author</key>
      <value>Ane Etxebarria</value>
    </odeProperty>
    <odeProperty>
      <key>pp_lang</key>
      <value>es</value>
    </odeProperty>
    <odeProperty>
      <key>pp_license</key>
      <value>creative commons: attribution - share alike 4.0</value>
    </odeProperty>
    <odeProperty>
      <key>pp_theme</key>
      <value>base</value>
    </odeProperty>
    <odeProperty>
      <key>pp_exelearning_version</key>
      <value>4.0.0</value>
    </odeProperty>
    <odeProperty>
      <key>pp_footer</key>
      <value>Material educativo de uso libre en el aula</value>
    </odeProperty>
  </odeProperties>
  <odeNavStructures>
    <odeNavStructure>
      <odePageId>20260601120000PAGE01</odePageId>
      <odeParentPageId></odeParentPageId>
      <pageName>Robótica educativa en el aula</pageName>
      <odeNavStructureOrder>0</odeNavStructureOrder>
      <odeNavStructureProperties>
        <odeNavStructureProperty>
          <key>titlePage</key>
          <value>Robótica educativa en el aula</value>
        </odeNavStructureProperty>
        <odeNavStructureProperty>
          <key>visibility</key>
          <value>true</value>
        </odeNavStructureProperty>
      </odeNavStructureProperties>
      <odePagStructures>
        <odePagStructure>
          <odePageId>20260601120000PAGE01</odePageId>
          <odeBlockId>20260601120001BLK001</odeBlockId>
          <blockName>Punto de partida</blockName>
          <iconName>book</iconName>
          <odePagStructureOrder>0</odePagStructureOrder>
          <odePagStructureProperties>
            <odePagStructureProperty>
              <key>visibility</key>
              <value>true</value>
            </odePagStructureProperty>
          </odePagStructureProperties>
          <odeComponents>
            <odeComponent>
              <odePageId>20260601120000PAGE01</odePageId>
              <odeBlockId>20260601120001BLK001</odeBlockId>
              <odeIdeviceId>20260601120001COMP01</odeIdeviceId>
              <odeIdeviceTypeName>text</odeIdeviceTypeName>
              <htmlView><![CDATA[${textIntroHtml}]]></htmlView>
              <jsonProperties><![CDATA[${textIntroJson}]]></jsonProperties>
              <odeComponentsOrder>0</odeComponentsOrder>
            </odeComponent>
          </odeComponents>
        </odePagStructure>
        <odePagStructure>
          <odePageId>20260601120000PAGE01</odePageId>
          <odeBlockId>20260601120002BLK002</odeBlockId>
          <blockName>Verdadero o falso</blockName>
          <iconName>question</iconName>
          <odePagStructureOrder>1</odePagStructureOrder>
          <odeComponents>
            <odeComponent>
              <odePageId>20260601120000PAGE01</odePageId>
              <odeBlockId>20260601120002BLK002</odeBlockId>
              <odeIdeviceId>20260601120002COMP02</odeIdeviceId>
              <odeIdeviceTypeName>trueorfalse</odeIdeviceTypeName>
              <htmlView><![CDATA[${tfHtml}]]></htmlView>
              <jsonProperties><![CDATA[${tfJson}]]></jsonProperties>
              <odeComponentsOrder>0</odeComponentsOrder>
            </odeComponent>
          </odeComponents>
        </odePagStructure>
      </odePagStructures>
    </odeNavStructure>

    <odeNavStructure>
      <odePageId>20260601120100PAGE02</odePageId>
      <odeParentPageId>20260601120000PAGE01</odeParentPageId>
      <pageName>Sensores y actuadores</pageName>
      <odeNavStructureOrder>1</odeNavStructureOrder>
      <odeNavStructureProperties>
        <odeNavStructureProperty>
          <key>titlePage</key>
          <value>Sensores y actuadores</value>
        </odeNavStructureProperty>
      </odeNavStructureProperties>
      <odePagStructures>
        <odePagStructure>
          <odePageId>20260601120100PAGE02</odePageId>
          <odeBlockId>20260601120101BLK003</odeBlockId>
          <blockName>Componentes principales</blockName>
          <iconName>microchip</iconName>
          <odePagStructureOrder>0</odePagStructureOrder>
          <odeComponents>
            <odeComponent>
              <odePageId>20260601120100PAGE02</odePageId>
              <odeBlockId>20260601120101BLK003</odeBlockId>
              <odeIdeviceId>20260601120101COMP03</odeIdeviceId>
              <odeIdeviceTypeName>text</odeIdeviceTypeName>
              <htmlView><![CDATA[${sensorsHtml}]]></htmlView>
              <jsonProperties><![CDATA[${sensorsJson}]]></jsonProperties>
              <odeComponentsOrder>0</odeComponentsOrder>
            </odeComponent>
          </odeComponents>
        </odePagStructure>
        <odePagStructure>
          <odePageId>20260601120100PAGE02</odePageId>
          <odeBlockId>20260601120102BLK004</odeBlockId>
          <blockName>Tarjetas de memoria</blockName>
          <iconName>cards</iconName>
          <odePagStructureOrder>1</odePagStructureOrder>
          <odeComponents>
            <odeComponent>
              <odePageId>20260601120100PAGE02</odePageId>
              <odeBlockId>20260601120102BLK004</odeBlockId>
              <odeIdeviceId>20260601120102COMP04</odeIdeviceId>
              <odeIdeviceTypeName>flipcards</odeIdeviceTypeName>
              <htmlView><![CDATA[${flipcardsHtml}]]></htmlView>
              <jsonProperties><![CDATA[${flipcardsJson}]]></jsonProperties>
              <odeComponentsOrder>0</odeComponentsOrder>
            </odeComponent>
          </odeComponents>
        </odePagStructure>
      </odePagStructures>
    </odeNavStructure>

    <odeNavStructure>
      <odePageId>20260601120200PAGE03</odePageId>
      <odeParentPageId>20260601120100PAGE02</odeParentPageId>
      <pageName>Programación por bloques</pageName>
      <odeNavStructureOrder>2</odeNavStructureOrder>
      <odeNavStructureProperties>
        <odeNavStructureProperty>
          <key>titlePage</key>
          <value>Programación por bloques</value>
        </odeNavStructureProperty>
      </odeNavStructureProperties>
      <odePagStructures>
        <odePagStructure>
          <odePageId>20260601120200PAGE03</odePageId>
          <odeBlockId>20260601120201BLK005</odeBlockId>
          <blockName>Cuestionario de repaso</blockName>
          <iconName>check</iconName>
          <odePagStructureOrder>0</odePagStructureOrder>
          <odeComponents>
            <odeComponent>
              <odePageId>20260601120200PAGE03</odePageId>
              <odeBlockId>20260601120201BLK005</odeBlockId>
              <odeIdeviceId>20260601120201COMP05</odeIdeviceId>
              <odeIdeviceTypeName>multichoice</odeIdeviceTypeName>
              <htmlView><![CDATA[${quizHtml}]]></htmlView>
              <jsonProperties><![CDATA[${quizJson}]]></jsonProperties>
              <odeComponentsOrder>0</odeComponentsOrder>
            </odeComponent>
          </odeComponents>
        </odePagStructure>
      </odePagStructures>
    </odeNavStructure>

    <odeNavStructure>
      <odePageId>20260601120300PAGE04</odePageId>
      <odeParentPageId>20260601120000PAGE01</odeParentPageId>
      <pageName>Evaluación del proyecto</pageName>
      <odeNavStructureOrder>3</odeNavStructureOrder>
      <odeNavStructureProperties>
        <odeNavStructureProperty>
          <key>titlePage</key>
          <value>Evaluación del proyecto</value>
        </odeNavStructureProperty>
      </odeNavStructureProperties>
      <odePagStructures>
        <odePagStructure>
          <odePageId>20260601120300PAGE04</odePageId>
          <odeBlockId>20260601120301BLK006</odeBlockId>
          <blockName>Rúbrica final</blockName>
          <iconName>list</iconName>
          <odePagStructureOrder>0</odePagStructureOrder>
          <odeComponents>
            <odeComponent>
              <odePageId>20260601120300PAGE04</odePageId>
              <odeBlockId>20260601120301BLK006</odeBlockId>
              <odeIdeviceId>20260601120301COMP06</odeIdeviceId>
              <odeIdeviceTypeName>rubric</odeIdeviceTypeName>
              <htmlView><![CDATA[${rubricHtml}]]></htmlView>
              <jsonProperties><![CDATA[${rubricJson}]]></jsonProperties>
              <odeComponentsOrder>0</odeComponentsOrder>
            </odeComponent>
          </odeComponents>
        </odePagStructure>
      </odePagStructures>
    </odeNavStructure>
  </odeNavStructures>
</ode>
`;
}

export async function createSampleElpxBuffer() {
  const zip = new JSZip();

  zip.file('content.xml', buildSampleContentXml(), { compression: 'DEFLATE' });
  zip.file('content.dtd', CONTENT_DTD, { compression: 'DEFLATE' });
  zip.file('screenshot.png', SAMPLE_PNG, { compression: 'STORE' });
  zip.file('content/resources/robot.png', SAMPLE_PNG, { compression: 'STORE' });
  zip.file('content/resources/guia.pdf', SAMPLE_PDF, { compression: 'DEFLATE' });
  zip.file(
    'theme/config.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<theme>\n  <name>base</name>\n  <version>4.0</version>\n</theme>\n`,
    { compression: 'DEFLATE' }
  );
  zip.file(
    'theme/style.css',
    `:root { --exe-primary: #0f4c81; --exe-bg: #ffffff; }\nbody { font-family: system-ui, sans-serif; color: #1b2430; }\n.exe-table { border-collapse: collapse; width: 100%; }\n`,
    { compression: 'DEFLATE' }
  );
  zip.file(
    'libs/exe_effects.js',
    `/* eXeLearning 4.0 runtime helper */\nwindow.exeEffects = { version: '4.0.0', init: function () { return true; } };\n`,
    { compression: 'DEFLATE' }
  );

  return zip.generateAsync({ type: 'nodebuffer' });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outputPath = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(ROOT_DIR, 'samples', 'robotika-demo.elpx');
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const buf = await createSampleElpxBuffer();
  await fs.writeFile(outputPath, buf);
  console.log(`Archivo .elpx de muestra generado en: ${outputPath} (${buf.length} bytes)`);
}
