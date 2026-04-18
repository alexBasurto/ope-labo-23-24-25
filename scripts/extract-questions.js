const fs = require("fs");
const path = require("path");
const { PdfReader } = require("pdfreader");

const ROOT = path.resolve(__dirname, "..");
const PDF_DIR = path.join(ROOT, "pdfs");
const OUTPUT_FILE = path.join(ROOT, "src", "data", "questions.json");

const PDF_SOURCES = [
  {
    file: "temario-comun-c1-utesse.pdf",
    slug: "temario-comun-c1-utesse",
    label: "Temario común UTESSE",
    parser: "common",
  },
  {
    file: "temario-laboratorio-ugt.pdf",
    slug: "temario-laboratorio-ugt",
    label: "Temario laboratorio UGT",
    parser: "laboratory",
  },
];

const COMMON_OVERRIDES = {
  14: {
    correctOption: "d",
  },
  130: {
    correctOption: "b",
  },
  142: {
    correctOption: "a",
    answerMode: "alternative",
    feedbackNote:
      "El PDF marca esta opcion como propuesta de respuesta alternativa y explica que ninguna opcion coincide literalmente con los valores fundamentales explicitados en el Pacto Vasco de Salud.",
  },
  182: {
    correctOption: "c",
  },
  189: {
    correctOption: "b",
    answerMode: "alternative",
    feedbackNote:
      "El PDF no fija una respuesta ordinaria y senala esta opcion como propuesta de respuesta alternativa.",
  },
  192: {
    answerMode: "explanation_only",
    feedbackNote:
      "El texto que acompana a la pregunta indica que el articulo 8.5 fija un plazo maximo de tres dias habiles para comunicarlo al presidente de la Comision de Garantia y Evaluacion, pero el documento no marca una opcion cerrada como correcta.",
  },
};

function readPdfPages(filePath) {
  return new Promise((resolve, reject) => {
    const pages = [];
    let currentPage = [];

    new PdfReader().parseFileItems(filePath, (error, item) => {
      if (error) {
        reject(error);
        return;
      }

      if (!item) {
        if (currentPage.length) {
          pages.push(currentPage);
        }
        resolve(pages);
        return;
      }

      if (item.page) {
        if (currentPage.length) {
          pages.push(currentPage);
        }
        currentPage = [];
        return;
      }

      if (item.text) {
        currentPage.push({ text: item.text, x: item.x, y: item.y });
      }
    });
  });
}

function pageToLines(items) {
  const groups = new Map();

  for (const item of items) {
    const key = item.y.toFixed(1);
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(item);
  }

  return [...groups.entries()]
    .sort((left, right) => Number(left[0]) - Number(right[0]))
    .map(([y, group]) => ({
      y: Number(y),
      text: group
        .sort((left, right) => left.x - right.x)
        .map((entry) => entry.text)
        .join(" "),
    }));
}

function normalizeText(value) {
  return value
    .replace(/[‐‑–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/ﬁ/g, "fi")
    .replace(/ﬂ/g, "fl")
    .replace(/ﬀ/g, "ff")
    .replace(/ﬃ/g, "ffi")
    .replace(/ﬄ/g, "ffl")
    .replace(/ž/g, "º")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .trim();
}

function stripEvaluationMarkers(value) {
  return value
    .replace(/\(\s*Correcta[^)]*\)/gi, "")
    .replace(/\(\s*Incorrecta[^)]*\)/gi, "")
    .replace(/\b(?:Correcta|Incorrecta|ESFERA|UGT|OPOSICIONES)\b/gi, "")
    .trim();
}

function parseQuestionNumber(rawValue) {
  return Number(String(rawValue).replace(/\s+/g, ""));
}

function cleanCommonLines(lines) {
  return lines
    .filter((line) => line.y > 5.5 && line.y < 45)
    .map((line) => line.text.trim())
    .filter(Boolean)
    .filter((line) => !/^\d{1,3}$/.test(line))
    .filter((line) => !line.includes("CIF G95956058"))
    .filter((line) => !line.includes("RESPUESTAS BATERÍA COMÚN"))
    .filter((line) => !line.includes("Categoría C1"));
}

function cleanLaboratoryLines(lines) {
  return lines
    .filter((line) => line.y > 1.5 && line.y < 45)
    .map((line) => line.text.trim())
    .filter(Boolean)
    .filter((line) => !line.startsWith("UGT - ESFERA OPOSICIONES"))
    .filter((line) => !line.startsWith("PREGUNT AS"))
    .filter((line) => line !== "OPOSICIONES")
    .filter((line) => line !== "ESFERA")
    .filter((line) => line !== "UGT")
    .filter((line) => line !== "-")
    .filter((line) => !line.startsWith("Telefono:"))
    .filter((line) => !line.startsWith("Teléfono:"))
    .filter((line) => !line.startsWith("www .esf er aoposiciones .com"))
    .filter((line) => !line.startsWith("www.esferaoposiciones.com"))
    .filter((line) => !line.startsWith("En cumplimiento del Reglamento"))
    .filter((line) => !line.startsWith("dos por ESFERA OPOSICIONES"))
    .filter((line) => !line.startsWith("Puede ejercer sus derechos"))
    .filter((line) => !/^P[aá]gina\s+\d+/i.test(line));
}

function pushIntoCurrent(current, line, field) {
  if (!current) {
    return;
  }

  current[field] = current[field] ? `${current[field]} ${line}` : line;
}

function applyAnswerKey(question, answerKey) {
  if (!question || question.correctOption || !answerKey) {
    return question;
  }

  const keyedAnswer = answerKey[question.number];
  if (keyedAnswer && /^[a-d]$/i.test(keyedAnswer)) {
    question.correctOption = keyedAnswer.toLowerCase();
  }

  return question;
}

function extractCommonAnswerKey(pages) {
  const answerKey = {};

  for (const page of pages) {
    const lines = pageToLines(page).map((line) => normalizeText(line.text));

    for (const line of lines) {
      const match = line.match(/^(\d{1,3})\.\s*([A-D-])$/i);
      if (match) {
        answerKey[Number(match[1])] = match[2].toLowerCase();
      }
    }
  }

  return answerKey;
}

function finalizeQuestion(question, source) {
  if (!question) {
    return null;
  }

  const overrides =
    source.slug === "temario-comun-c1-utesse"
      ? COMMON_OVERRIDES[question.number] || {}
      : {};
  const finalCorrectOption = overrides.correctOption ?? question.correctOption ?? null;
  const finalAnswerMode = overrides.answerMode ?? question.answerMode ?? "standard";
  const feedbackNote = normalizeText(overrides.feedbackNote ?? question.feedbackNote ?? "");

  const options = ["a", "b", "c", "d"]
    .map((letter) => ({
      id: letter,
      text: normalizeText(question.options[letter] || ""),
    }))
    .filter((option) => option.text);

  if (options.length < 3) {
    return null;
  }

  if (!finalCorrectOption && finalAnswerMode !== "explanation_only") {
    return null;
  }

  return {
    id: `${source.slug}-${question.number}`,
    questionNumber: question.number,
    sourcePdf: source.file,
    sourceLabel: source.label,
    prompt: normalizeText(question.prompt),
    options,
    correctOption: finalCorrectOption,
    answerMode: finalAnswerMode,
    feedbackNote,
  };
}

function parseCommonQuestions(pages, source) {
  const questions = [];
  const answerKey = extractCommonAnswerKey(pages);
  let current = null;
  let mode = "idle";
  let capturingResponse = false;

  for (const page of pages) {
    const lines = cleanCommonLines(pageToLines(page));

    for (const rawLine of lines) {
      const line = normalizeText(rawLine);
      const startMatch = line.match(/^((?:\d\s*){1,3})\.\s*-\s*(.*)$/);

      if (startMatch) {
        applyAnswerKey(current, answerKey);
        const finalized = finalizeQuestion(current, source);
        if (finalized) {
          questions.push(finalized);
        }

        current = {
          number: parseQuestionNumber(startMatch[1]),
          prompt: startMatch[2],
          options: {},
          correctOption: "",
          answerMode: "standard",
          feedbackNote: "",
        };
        mode = "prompt";
        capturingResponse = false;
        continue;
      }

      if (!current) {
        continue;
      }

      const optionMatch = line.match(/^([a-d])\)\s*(.*)$/i);
      if (optionMatch && !capturingResponse) {
        const optionId = optionMatch[1].toLowerCase();
        current.options[optionId] = optionMatch[2];
        mode = `option-${optionId}`;
        continue;
      }

      const responseMatch = line.match(/^(?:R\s*)?espuesta\s+(?:correcta|incorrecta):\s*([a-d])\)\s*(.*)$/i);
      if (responseMatch) {
        current.correctOption = responseMatch[1].toLowerCase();
        capturingResponse = true;
        mode = "response";
        continue;
      }

      const alternativeMatch = line.match(/^\*?\s*Propuesta de respuesta alternativa:\s*([a-d])\)?/i);
      if (alternativeMatch) {
        current.correctOption = alternativeMatch[1].toLowerCase();
        current.answerMode = "alternative";
        capturingResponse = true;
        mode = "response";
        continue;
      }

      if (/^(Ley|Artículo:|Art[íi]culo:)/i.test(line) && capturingResponse) {
        applyAnswerKey(current, answerKey);
        const finalized = finalizeQuestion(current, source);
        if (finalized) {
          questions.push(finalized);
        }
        current = null;
        mode = "idle";
        capturingResponse = false;
        continue;
      }

      if (capturingResponse) {
        continue;
      }

      if (mode === "prompt") {
        pushIntoCurrent(current, line, "prompt");
        continue;
      }

      if (mode.startsWith("option-")) {
        const optionId = mode.slice("option-".length);
        if (/Correcta/i.test(line)) {
          current.correctOption = optionId;
        }
        current.options[optionId] = `${current.options[optionId]} ${stripEvaluationMarkers(line)}`.trim();
      }
    }
  }

  applyAnswerKey(current, answerKey);
  const finalized = finalizeQuestion(current, source);
  if (finalized) {
    questions.push(finalized);
  }

  return questions;
}

function parseLaboratoryQuestions(pages, source) {
  const questions = [];
  let current = null;
  let mode = "idle";

  for (const page of pages) {
    const lines = cleanLaboratoryLines(pageToLines(page));

    for (const rawLine of lines) {
      let line = normalizeText(rawLine);
      if (!line) {
        continue;
      }

      const startMatch = line.match(/^(\d{1,3})\.\s*(.*)$/);
      if (startMatch && !line.startsWith("(a)") && !line.startsWith("(b)") && !line.startsWith("(c)") && !line.startsWith("(d)")) {
        const finalized = finalizeQuestion(current, source);
        if (finalized) {
          questions.push(finalized);
        }

        current = {
          number: parseQuestionNumber(startMatch[1]),
          prompt: startMatch[2],
          options: {},
          correctOption: "",
          answerMode: "standard",
          feedbackNote: "",
        };
        mode = "prompt";
        continue;
      }

      if (!current) {
        continue;
      }

      const optionMatch = line.match(/^\(([a-d])\)\s*(.*)$/i);
      if (optionMatch) {
        const optionId = optionMatch[1].toLowerCase();
        let optionText = optionMatch[2];
        if (/Correcta/i.test(optionText)) {
          current.correctOption = optionId;
        }
        optionText = stripEvaluationMarkers(optionText);
        current.options[optionId] = optionText;
        mode = `option-${optionId}`;
        continue;
      }

      if (mode === "prompt") {
        pushIntoCurrent(current, line, "prompt");
        continue;
      }

      if (mode.startsWith("option-")) {
        const optionId = mode.slice("option-".length);
        if (/Correcta/i.test(line)) {
          current.correctOption = optionId;
        }
        current.options[optionId] = `${current.options[optionId]} ${stripEvaluationMarkers(line)}`.trim();
      }
    }
  }

  const finalized = finalizeQuestion(current, source);
  if (finalized) {
    questions.push(finalized);
  }

  return questions;
}

async function main() {
  const allQuestions = [];

  for (const source of PDF_SOURCES) {
    const filePath = path.join(PDF_DIR, source.file);
    const pages = await readPdfPages(filePath);
    const parsed =
      source.parser === "common"
        ? parseCommonQuestions(pages, source)
        : parseLaboratoryQuestions(pages, source);

    allQuestions.push(...parsed);
  }

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(allQuestions, null, 2) + "\n");

  console.log(`Preguntas extraidas: ${allQuestions.length}`);
  console.log(
    JSON.stringify(
      allQuestions.reduce((accumulator, question) => {
        accumulator[question.sourceLabel] = (accumulator[question.sourceLabel] || 0) + 1;
        return accumulator;
      }, {}),
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
