/**
 * Translation providers for elpx-euskaraz (Itzuli, Elia, OpenAI/Compatible, Gemini, Anthropic, Demo).
 * Security guarantee: API keys are NEVER logged, persisted to disk, or included in error messages.
 */

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

const REGISTER_GUIDANCE = {
  educativo: 'Registro educativo claro y accesible (Departamento de Educación, Digigunea/IkasLab, Adimengunea).',
  tecnico: 'Registro técnico y de robótica preciso y normalizado (Euskalterm, Elhuyar ZT Hiztegia).',
  administrativo: 'Registro administrativo/legal formal y sobrio (IVAP, EIZIE).',
  divulgativo: 'Registro divulgativo natural, fluido y cercano en euskara batua.'
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeErrorMessage(err) {
  const raw = String(err?.message || err || 'Error desconocido en el proveedor de traducción');
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(api[_-]?key|x-api-key|key|token)\s*[:=]\s*["']?[A-Za-z0-9._-]+["']?/gi, '$1=[REDACTED]');
}

export async function fetchWithRetry(url, options, { maxRetries = 3, baseDelayMs = 700, timeoutMs = 45000 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);

      if (response.ok) {
        return response;
      }

      const bodyText = await response.text().catch(() => '');
      const err = new Error(`HTTP ${response.status} (${response.statusText}): ${bodyText.slice(0, 200)}`);
      err.status = response.status;

      if (!RETRYABLE_STATUS.has(response.status) || attempt === maxRetries) {
        throw err;
      }

      const retryAfterSec = Number(response.headers.get('retry-after'));
      const backoff = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? retryAfterSec * 1000
        : baseDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await sleep(backoff);
      lastError = err;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt === maxRetries || (err.status && !RETRYABLE_STATUS.has(err.status))) {
        const msg = sanitizeErrorMessage(err);
        if (typeof window !== 'undefined' && /failed to fetch|networkerror|cors/i.test(msg)) {
          throw new Error(
            'La API externa bloqueó la petición directa desde el navegador (CORS) o no es accesible. Usa OpenAI/Gemini/Anthropic/Demo en la versión web, o ejecuta la app en local con "npm start" para Itzuli/Elia.'
          );
        }
        throw new Error(msg);
      }
      const backoff = baseDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await sleep(backoff);
    }
  }
  throw new Error(sanitizeErrorMessage(lastError));
}

export function buildEuskarazSystemPrompt({ register = 'educativo', matchedTerms = [], protectedBrands = [], context = {} }) {
  const regText = REGISTER_GUIDANCE[register] || REGISTER_GUIDANCE.educativo;
  const glossaryLines = matchedTerms.length
    ? matchedTerms
        .map((t) => `- "${t.source}" => "${t.target}" (${t.sourceRef}${t.notes ? `; ${t.notes}` : ''})`)
        .join('\n')
    : '- (Sin coincidencias directas en glosario; prioriza Euskalterm > glosario sectorial vasco > Euskaltzaindia/Elhuyar).';

  const brandsList = protectedBrands.slice(0, 20).join(', ');

  return [
    'Eres un traductor senior especializado en localización educativa al euskara batua (skill euskaraz v2.0).',
    'PRINCIPIOS OBLIGATORIOS:',
    '1. Fidelidad literal al contenido original; adapta la sintaxis solo cuando la literalidad produzca un euskera incorrecto.',
    '2. Euskara batua de uso común conforme a Euskaltzaindia (Hiztegi Batua, EGLU) y EEH.',
    '3. Orden neutro SOV (verbo/auxiliar al final en afirmativas neutras; negación: S + ez + auxiliar + O + participio).',
    '4. Cuida estrictamente el ergativo (-k) en verbos transitivos, los auxiliares (naiz/dut), el dativo y evita calcos del castellano (usa composición/genitivo: ikaskuntza-ingurunea, robotika-kita, ultrasoinu-sentsorea).',
    '5. Siglas oficiales en euskera: IA -> AA, UE -> EB, ESO -> DBH, FP -> LH. Conserva siglas internacionales sin forma euskérica oficial (LED, USB, PDF, HTML, STEM).',
    `6. NO traduzcas marcas, productos, lenguajes ni nombres propios técnicos: ${brandsList}.`,
    '7. CONSERVACIÓN DE MARCADORES: Mantén EXACTAMENTE todos los marcadores de formato como [[T0]]...[[/T0]], [[V1]], [[CODE_2]], [[MATH_3]], [[URL_4]] sin alterarlos, eliminarlos ni cambiar sus índices.',
    `8. ${regText}`,
    '9. SALIDA LIMPIA: Devuelve ÚNICAMENTE la traducción al euskera. Nunca añadas notas, explicaciones, comentarios ni comillas extra.',
    context.pageName ? `Contexto de página: "${context.pageName}" | iDevice: "${context.ideviceType || 'general'}"` : '',
    'GLOSARIO OBLIGATORIO PARA ESTE SEGMENTO:',
    glossaryLines
  ]
    .filter(Boolean)
    .join('\n');
}

async function translateWithItzuli(text, config) {
  const apiKey = config.apiKey;
  if (!apiKey) throw new Error('Falta la clave API de Itzuli (Gobierno Vasco).');
  const endpoint = config.endpoint || 'https://api.itzuli.vicomtech.org/translation/get';
  const res = await fetchWithRetry(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      sourcelanguage: config.sourceLang || 'es',
      targetlanguage: 'eu',
      text,
      getsentences: false
    })
  });
  const data = await res.json();
  const translated =
    data?.translated_text ||
    data?.translation ||
    data?.result?.translated_text ||
    (Array.isArray(data?.sentences) ? data.sentences.map((s) => s.translated_text || s.translation).join(' ') : null);

  if (!translated) {
    throw new Error('Respuesta inesperada del servicio Itzuli.');
  }
  return { text: String(translated), confidence: Number(data?.confidence ?? 0.86) };
}

async function translateWithElia(text, config) {
  const apiKey = config.apiKey;
  const apiId = config.apiId || config.userId;
  if (!apiKey || !apiId) {
    throw new Error('Elia (Elhuyar) requiere tanto API ID como API Key.');
  }
  const endpoint = config.endpoint || 'https://mt-api.elhuyar.eus/translate_string';
  const src = config.sourceLang || 'es';
  const res = await fetchWithRetry(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_id: apiId,
      api_key: apiKey,
      translation_engine: 'nmt',
      language_pair: `${src}-eu`,
      content_type: 'txt',
      text
    })
  });
  const data = await res.json();
  const translated = data?.translated_text || data?.translation || data?.text;
  if (!translated) {
    throw new Error('Respuesta inesperada del servicio Elia (Elhuyar).');
  }
  return { text: String(translated), confidence: Number(data?.confidence ?? 0.87) };
}

async function translateWithOpenAI(text, config, promptCtx) {
  const apiKey = config.apiKey;
  if (!apiKey) throw new Error('Falta la clave API de OpenAI / proveedor compatible.');
  const baseUrl = (config.endpoint || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = config.model || 'gpt-4o-mini';
  const systemPrompt = promptCtx.customSystemPrompt || buildEuskarazSystemPrompt(promptCtx);

  const res = await fetchWithRetry(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.15,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: promptCtx.userPrompt || text }
      ]
    })
  });
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('Respuesta vacía del proveedor OpenAI.');
  return { text: content.trim(), confidence: 0.91 };
}

async function translateWithGemini(text, config, promptCtx) {
  const apiKey = config.apiKey;
  if (!apiKey) throw new Error('Falta la clave API de Google Gemini.');
  const model = config.model || 'gemini-2.5-flash';
  const baseUrl = (config.endpoint || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const systemPrompt = promptCtx.customSystemPrompt || buildEuskarazSystemPrompt(promptCtx);

  const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: promptCtx.userPrompt || text }] }],
      generationConfig: { temperature: 0.15 }
    })
  });
  const data = await res.json();
  const content = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('');
  if (!content) throw new Error('Respuesta vacía de Google Gemini.');
  return { text: content.trim(), confidence: 0.91 };
}

async function translateWithAnthropic(text, config, promptCtx) {
  const apiKey = config.apiKey;
  if (!apiKey) throw new Error('Falta la clave API de Anthropic Claude.');
  const model = config.model || 'claude-sonnet-4-20250514';
  const endpoint = config.endpoint || 'https://api.anthropic.com/v1/messages';
  const systemPrompt = promptCtx.customSystemPrompt || buildEuskarazSystemPrompt(promptCtx);

  const res = await fetchWithRetry(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      temperature: 0.15,
      system: systemPrompt,
      messages: [{ role: 'user', content: promptCtx.userPrompt || text }]
    })
  });
  const data = await res.json();
  const content = data?.content?.map((c) => c.text || '').join('');
  if (!content) throw new Error('Respuesta vacía de Anthropic Claude.');
  return { text: content.trim(), confidence: 0.91 };
}

/**
 * Curated offline demo Basque dictionary & phrasebook (follows euskaraz v2.0 strictly)
 * so the full app, UI, and tests run end-to-end with high-quality Basque even without API keys.
 */
const DEMO_PHRASEBOOK = new Map([
  ['Robótica educativa y pensamiento computacional', 'Hezkuntza-robotika eta pentsamendu konputazionala'],
  ['Situación de aprendizaje para el Aula del Futuro', 'Etorkizuneko Gelarako ikaskuntza-egoera'],
  [
    'Recurso educativo abierto para trabajar la robótica educativa, los sensores y la programación por bloques en el aula.',
    'Ikasgelan hezkuntza-robotika, sentsoreak eta blokeka programatzea lantzeko hezkuntza-baliabide irekia.'
  ],
  ['Material educativo de uso libre en el aula', 'Ikasgelan erabilera askeko hezkuntza-materiala'],
  ['Robótica educativa en el aula', 'Hezkuntza-robotika ikasgelan'],
  ['Punto de partida', 'Abiapuntua'],
  ['Introducción a la robótica educativa', 'Hezkuntza-robotikarako sarrera'],
  [
    'En este [[T0]]entorno de aprendizaje[[/T0]] trabajaremos el [[T1]]pensamiento computacional[[/T1]] y la inteligencia artificial (IA) en el Aula del Futuro.',
    '[[T0]]Ikaskuntza-ingurune[[/T0]] honetan [[T1]]pentsamendu konputazionala[[/T1]] eta adimen artifiziala (AA) landuko ditugu Etorkizuneko Gelan.'
  ],
  [
    'Utilizaremos kits de robótica con [[T0]]Arduino[[/T0]], [[T1]]micro:bit[[/T1]], [[T2]]Scratch[[/T2]], [[T3]]LEGO[[/T3]] y [[T4]]Bee-Bot[[/T4]].[[V5]]Consulta la [[T6]]guía oficial de Adimengunea[[/T6]] para más información.',
    '[[T0]]Arduino[[/T0]], [[T1]]micro:bit[[/T1]], [[T2]]Scratch[[/T2]], [[T3]]LEGO[[/T3]] eta [[T4]]Bee-Bot[[/T4]] erabiltzen dituzten robotika-kitak erabiliko ditugu.[[V5]]Informazio gehiagorako, kontsultatu [[T6]]Adimengunearen gida ofiziala[[/T6]].'
  ],
  ['Robot educativo programable sobre un tapete de cuadrícula', 'Lauki-sareko alfonbra baten gaineko hezkuntza-robot programagarria'],
  ['Prototipo de robot educativo', 'Hezkuntza-robotaren prototipoa'],
  ['Figura 1: Prototipo montado en el aula de tecnología.', '1. irudia: Teknologia-gelan muntatutako prototipoa.'],
  ['Diseñar algoritmos sencillos paso a paso.', 'Algoritmo errazak urratsez urrats diseinatzea.'],
  ['Probar sensores de ultrasonidos y actuadores en el aula.', 'Ikasgelan ultrasoinu-sentsoreak eta eragingailuak probatzea.'],
  ['Evaluar el proyecto mediante una rúbrica de aprendizaje.', 'Proiektua ikaskuntza-errubrika baten bidez ebaluatzea.'],
  [
    'Ejemplo de código en Python: [[V0]] y fórmula de velocidad: [[V1]].',
    'Python kodearen adibidea: [[V0]] eta abiaduraren formula: [[V1]].'
  ],
  ['Comparativa de placas educativas', 'Hezkuntza-plaken alderaketa'],
  ['Placa', 'Plaka'],
  ['Nivel educativo', 'Hezkuntza-maila'],
  ['Entorno de programación', 'Programazio-ingurunea'],
  ['Educación Infantil', 'Haur Hezkuntza'],
  ['Botones físicos direccionales', 'Norabide-botoi fisikoak'],
  ['Educación Primaria', 'Lehen Hezkuntza'],
  ['Programación por bloques', 'Blokeka programatzea'],
  ['Educación Secundaria Obligatoria', 'Derrigorrezko Bigarren Hezkuntza'],
  ['Código estructurado', 'Kode egituratua'],
  ['45 minutos', '45 minutu'],
  ['Trabajo en equipo', 'Talde-lana'],
  ['Recuerda guardar tu proyecto antes de probar el robot.', 'Gogoratu robota probatu aurretik zure proiektua gordetzea.'],
  ['Verdadero o falso', 'Egia ala gezurra'],
  [
    'Indica si las siguientes afirmaciones sobre robótica educativa son verdaderas o falsas.',
    'Adierazi hezkuntza-robotikari buruzko honako baieztapen hauek egia ala gezurra diren.'
  ],
  [
    'Un sensor recoge datos del entorno físico y los envía al microcontrolador.',
    'Sentsore batek ingurune fisikotik datuak jasotzen ditu eta mikrokontrolagailura bidaltzen ditu.'
  ],
  [
    'Correcto: el sensor mide magnitudes físicas como distancia, luz o temperatura.',
    'Zuzena: sentsoreak magnitude fisikoak neurtzen ditu, hala nola distantzia, argia edo tenperatura.'
  ],
  [
    'Scratch solo funciona con robots industriales y no sirve para el aula.',
    'Scratch robot industrialekin bakarrik dabil eta ez du ikasgelarako balio.'
  ],
  [
    'Incorrecto: Scratch es un entorno educativo de programación por bloques muy usado en Primaria y Secundaria.',
    'Okerra: Scratch Lehen eta Bigarren Hezkuntzan oso erabilia den blokeka programatzeko hezkuntza-ingurunea da.'
  ],
  ['Verdadero', 'Egia'],
  ['Falso', 'Gezurra'],
  ['Comprobar respuesta', 'Erantzuna egiaztatu'],
  ['Puntuación obtenida', 'Lortutako puntuazioa'],
  ['Sensores y actuadores', 'Sentsoreak eta eragingailuak'],
  ['Componentes principales', 'Osagai nagusiak'],
  ['Sensores, actuadores y control', 'Sentsoreak, eragingailuak eta kontrola'],
  [
    'Los sensores permiten detectar obstáculos y líneas, mientras que los actuadores generan movimiento o señales luminosas.',
    'Sentsoreek oztopoak eta lerroak detektatzeko aukera ematen dute; eragingailuek, berriz, mugimendua edo argi-seinaleak sortzen dituzte.'
  ],
  [
    'Descarga la [[T0]]guía práctica de laboratorio (PDF)[[/T0]].',
    'Deskargatu [[T0]]laborategiko gida praktikoa (PDF)[[/T0]].'
  ],
  ['Descargar guía práctica en PDF', 'Deskargatu gida praktikoa PDF formatuan'],
  ['Buscar componente', 'Osagaia bilatu'],
  ['Escribe el nombre de un sensor o actuador', 'Idatzi sentsore edo eragingailu baten izena'],
  ['Filtrar lista de sensores y actuadores', 'Sentsoreen eta eragingailuen zerrenda iragazi'],
  ['Mostrar pista de conexión', 'Erakutsi konexio-pista'],
  ['Ver pista', 'Pista ikusi'],
  ['Tarjetas de memoria', 'Memoria-txartelak'],
  ['Haz clic en cada tarjeta para descubrir la definición técnica.', 'Egin klik txartel bakoitzean definizio teknikoa ezagutzeko.'],
  ['Sensor de ultrasonidos', 'Ultrasoinu-sentsorea'],
  ['Mide la distancia hasta un objeto mediante ondas acústicas.', 'Uhin akustikoen bidez objektu baterainoko distantzia neurtzen du.'],
  ['Esquema del sensor de ultrasonidos', 'Ultrasoinu-sentsorearen eskema'],
  ['Servomotor', 'Serbomotorra'],
  ['Actuador que permite controlar con precisión el ángulo de giro.', 'Biraketa-angelua zehaztasunez kontrolatzeko aukera ematen duen eragingailua.'],
  ['Cuestionario de repaso', 'Berrikusketa-galdetegia'],
  ['Comprueba lo aprendido', 'Egiaztatu ikasitakoa'],
  ['Selecciona la respuesta correcta.', 'Hautatu erantzun zuzena.'],
  [
    '¿Qué estructura de programación repite un bloque de instrucciones mientras se cumple una condición?',
    'Zein programazio-egiturak errepikatzen du jarraibide-bloke bat baldintza bat betetzen den bitartean?'
  ],
  ['Bucle condicional', 'Baldintzazko begizta'],
  ['Variable global', 'Aldagai globala'],
  ['Puerto serie', 'Serieko ataka'],
  [
    'Un bucle condicional repite las instrucciones mientras la condición sea verdadera.',
    'Baldintzazko begizta batek jarraibideak errepikatzen ditu baldintza egiazkoa den bitartean.'
  ],
  [
    '¡Exacto! El bucle repite el bloque mientras se cumple la condición.',
    'Zuzen! Begiztak blokea errepikatzen du baldintza betetzen den bitartean.'
  ],
  ['Una variable almacena datos, no repite instrucciones.', 'Aldagai batek datuak gordetzen ditu, ez ditu jarraibideak errepikatzen.'],
  ['El puerto serie se usa para la comunicación entre dispositivos.', 'Serieko ataka gailuen arteko komunikaziorako erabiltzen da.'],
  ['Evaluación del proyecto', 'Proiektuaren ebaluazioa'],
  ['Rúbrica final', 'Azken errubrika'],
  ['Rúbrica de evaluación del proyecto', 'Proiektuaren ebaluazio-errubrika'],
  ['Criterios de evaluación para el reto de robótica educativa.', 'Hezkuntza-robotikako erronkarako ebaluazio-irizpideak.'],
  ['Criterio', 'Irizpidea'],
  ['Excelente', 'Bikaina'],
  ['Adecuado', 'Egokia'],
  ['En proceso', 'Prozesuan'],
  ['Diseño del algoritmo', 'Algoritmoaren diseinua'],
  ['El algoritmo resuelve el reto con claridad y eficiencia.', 'Algoritmoak erronka argitasunez eta eraginkortasunez ebazten du.'],
  ['El algoritmo funciona con pequeños ajustes.', 'Algoritmoak doikuntza txikiekin funtzionatzen du.'],
  ['El algoritmo presenta errores de lógica.', 'Algoritmoak logika-akatsak ditu.'],
  ['Trabajo cooperativo', 'Lan kooperatiboa'],
  ['Todos los miembros participan de forma equilibrada.', 'Kide guztiek modu orekatuan parte hartzen dute.'],
  ['La participación es mayoritariamente equilibrada.', 'Parte-hartzea gehienbat orekatua da.'],
  ['Es necesario mejorar el reparto de tareas.', 'Zereginen banaketa hobetu behar da.']
]);

function preserveLeadingTrailingWhitespace(original, translated) {
  const lead = original.match(/^\s*/)?.[0] || '';
  const trail = original.match(/\s*$/)?.[0] || '';
  return `${lead}${translated.trim()}${trail}`;
}

function translateWithDemo(text, promptCtx, variant = 'primary') {
  const trimmed = text.trim();
  if (!trimmed) return { text, confidence: 1.0 };

  // Check if text is purely a protected brand or code/placeholder
  const brands = promptCtx.protectedBrands || [];
  if (brands.some((b) => b.toLowerCase() === trimmed.toLowerCase())) {
    return { text, confidence: 1.0 };
  }

  // Direct phrasebook hit
  if (DEMO_PHRASEBOOK.has(trimmed)) {
    let out = DEMO_PHRASEBOOK.get(trimmed);
    // Optional slight lexical variation when running demo as contrast engine to showcase discrepancy handling
    if (variant === 'contrast' && out.includes('hezkuntza-robotika')) {
      out = out.replace('hezkuntza-robotika', 'robotika hezitzailea');
    }
    return { text: preserveLeadingTrailingWhitespace(text, out), confidence: 0.94 };
  }

  // Check exact glossary hit (case-insensitive)
  const glossaryEntries = promptCtx.glossary?.entries || [];
  const exactGloss = glossaryEntries.find((e) => e.source.toLowerCase() === trimmed.toLowerCase());
  if (exactGloss) {
    let out = exactGloss.target;
    if (/^[A-ZÁÉÍÓÚÑ]/.test(trimmed)) {
      out = out.charAt(0).toUpperCase() + out.slice(1);
    }
    return { text: preserveLeadingTrailingWhitespace(text, out), confidence: 0.92 };
  }

  // Fallback: term-level glossary substitution + flag as low confidence for manual review
  let working = trimmed;
  let substitutions = 0;
  for (const term of promptCtx.matchedTerms || []) {
    const escaped = term.source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu');
    const replaced = working.replace(rx, (m) => {
      substitutions++;
      return /^[A-ZÁÉÍÓÚÑ]/.test(m)
        ? term.target.charAt(0).toUpperCase() + term.target.slice(1)
        : term.target;
    });
    working = replaced;
  }

  // Official acronym substitution
  working = working.replace(/\bIA\b/g, 'AA').replace(/\bUE\b/g, 'EB');

  return {
    text: preserveLeadingTrailingWhitespace(text, working),
    confidence: substitutions > 0 ? 0.62 : 0.45,
    isFallback: true
  };
}

function encodePlaceholdersForMt(text) {
  return String(text || '')
    .replace(/\[\[T(\d+)\]\]/g, '<b$1>')
    .replace(/\[\[\/T(\d+)\]\]/g, '</b$1>')
    .replace(/\[\[V(\d+)\]\]/g, '<v$1/>');
}

function decodePlaceholdersFromMt(text) {
  return String(text || '')
    .replace(/<\s*b(\d+)\s*>/gi, '[[T$1]]')
    .replace(/<\s*\/\s*b(\d+)\s*>/gi, '[[/T$1]]')
    .replace(/<\s*v(\d+)\s*\/?\s*>/gi, '[[V$1]]')
    .replace(/<\s*\/\s*v(\d+)\s*>/gi, '');
}

function splitForChunkLimit(text, maxChars = 420) {
  if (text.length <= maxChars) return [text];
  const sentences = text.match(/[^.!?\n]+(?:[.!?]+["»”)]*|\n+|$)/g) || [text];
  const chunks = [];
  let current = '';
  for (const s of sentences) {
    if ((current + s).length <= maxChars) {
      current += s;
    } else {
      if (current) chunks.push(current);
      if (s.length <= maxChars) {
        current = s;
      } else {
        // Split very long sentence on spaces without breaking <b#> tags
        const words = s.split(/(\s+)/);
        let piece = '';
        for (const w of words) {
          if ((piece + w).length > maxChars && piece) {
            chunks.push(piece);
            piece = w;
          } else {
            piece += w;
          }
        }
        current = piece;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Free no-API-key neural Spanish/other -> Basque translation via MyMemory API (CORS enabled).
 * Combines exact glossary hits, XML inline-tag protection (<b#>, <v#/>), sentence chunking,
 * and euskaraz v2.0 post-editing.
 */
async function translateWithFreeMyMemory(text, config, promptCtx) {
  const trimmed = text.trim();
  if (!trimmed) return { text, confidence: 1.0 };

  // 1. Keep protected brands untouched
  const brands = promptCtx.protectedBrands || [];
  if (brands.some((b) => b.toLowerCase() === trimmed.toLowerCase())) {
    return { text, confidence: 1.0 };
  }

  // 2. Exact glossary hit (100% official Basque terminology without even spending quota)
  const glossaryEntries = promptCtx.glossary?.entries || [];
  const exactGloss = glossaryEntries.find((e) => e.source.toLowerCase() === trimmed.toLowerCase());
  if (exactGloss) {
    let out = exactGloss.target;
    if (/^[A-ZÁÉÍÓÚÑ]/.test(trimmed)) {
      out = out.charAt(0).toUpperCase() + out.slice(1);
    }
    return { text: preserveLeadingTrailingWhitespace(text, out), confidence: 0.94 };
  }

  const src = (config.sourceLang || 'es').slice(0, 2).toLowerCase();
  const encoded = encodePlaceholdersForMt(trimmed);
  const chunks = splitForChunkLimit(encoded, 420);
  const translatedChunks = [];
  let minMatch = 0.85;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const params = new URLSearchParams({
      q: chunk,
      langpair: `${src}|eu`
    });
    if (config.contactEmail) {
      params.set('de', config.contactEmail);
    }
    const url = `https://api.mymemory.translated.net/get?${params.toString()}`;
    const res = await fetchWithRetry(url, { method: 'GET' }, { maxRetries: 2, baseDelayMs: 600, timeoutMs: 25000 });
    const data = await res.json();

    if (data?.quotaFinished) {
      throw new Error(
        'Se alcanzó el límite diario gratuito del motor sin API (MyMemory). Añade un correo de contacto en Vista avanzada para ampliar a 50.000 caracteres/día o introduce una clave API.'
      );
    }

    const translated = data?.responseData?.translatedText;
    if (!translated || data?.responseStatus >= 400) {
      throw new Error(data?.responseDetails || 'El motor gratuito sin API no devolvió una traducción válida.');
    }

    translatedChunks.push(decodePlaceholdersFromMt(translated));
    const m = Number(data?.responseData?.match);
    if (Number.isFinite(m) && m > 0) {
      minMatch = Math.min(minMatch, Math.max(0.72, Math.min(0.92, m)));
    }

    if (i < chunks.length - 1) {
      await sleep(120);
    }
  }

  const joined = translatedChunks.join('');
  return {
    text: preserveLeadingTrailingWhitespace(text, joined),
    confidence: Number(minMatch.toFixed(2))
  };
}

export async function runProviderTranslation(providerName, text, config = {}, promptCtx = {}) {
  switch (providerName) {
    case 'free':
      return translateWithFreeMyMemory(text, config, promptCtx);
    case 'itzuli':
      return translateWithItzuli(text, config);
    case 'elia':
      return translateWithElia(text, config);
    case 'openai':
      return translateWithOpenAI(text, config, promptCtx);
    case 'gemini':
      return translateWithGemini(text, config, promptCtx);
    case 'anthropic':
      return translateWithAnthropic(text, config, promptCtx);
    case 'demo':
      return translateWithDemo(text, promptCtx, config.variant || 'primary');
    default:
      throw new Error(`Motor de traducción no soportado: "${providerName}".`);
  }
}

export function isLlmProvider(providerName) {
  return providerName === 'openai' || providerName === 'gemini' || providerName === 'anthropic';
}
