/**
 * Языки Canvas-пинов, кроме английского: словари подписей, ярлыков и призывов,
 * слово «идеи» под числом, правила регистра и согласования с числом (2026-12-22).
 *
 * Английский сюда не входит нарочно: для него всё остаётся как было (canvasLang вернёт null).
 * Язык берётся из рецепта сайта (text.language): код («de») или название («German», «немецкий»).
 */

export type CanvasLang = "de" | "fr" | "es" | "it" | "pt" | "pl" | "uk";

export interface CanvasLangPack {
  /** Название языка для промта. */
  name: string;
  /** Слово под числом на значке: одно слово или формы [1, 2–4, 5+] для языков с согласованием. */
  ideas: string | [string, string, string];
  /** Ярлыки-наклейки шаблонов: английская надпись из стиля → перевод (ключ в верхнем регистре). */
  stickers: Record<string, string>;
  /** Подписи по нише: наборы по 4 ярлыка, каждый до 16 знаков. */
  tags: { outfit: string[][]; hair: string[][]; nails: string[][]; auto: string[][]; men: string[][]; tattoo: string[][]; interior: string[][] };
  /** Строка на мазке, {Y} — год. */
  labels: string[];
  /** Тонкая строка-слоган. */
  lines: { women: string[]; men: string[]; tattoo: string[]; interior: string[] };
  /** Примеры призывов для промта: привязанные к теме и общие. */
  cta: { topic: string[]; general: string[] };
  /** Слова-обобщения для промта («идеи», «образы»…) и нейтральные уточнения. */
  nouns: string[];
  adjectives: string[];
  /** Затёртые прилагательные: не больше одного на страницу. */
  worn: string[];
  /** Пример конкретики для поля focus. */
  focus: string[];
  /** Правило регистра заголовка для промта. */
  caseRule: string;
  /** Запрещённые слова в призыве (покупка, клик, урок). */
  badCta: RegExp;
  /** Заголовок-обращение или призыв — такие варианты идут в хвост списка. */
  weakTitle: RegExp;
  /** Служебные слова, на которые заголовок не должен заканчиваться. */
  dangling: string[];
  /** Слова, которые не годятся в слово-шапку журнальной обложки (верхний регистр). */
  generic: RegExp;
  /** Запасное слово-шапка. */
  masthead: string;
  /** После числа 5+ существительное меняет падеж: нужна вторая форма заголовка (title_num). */
  numberCase?: boolean;
}

const PACKS: Record<CanvasLang, CanvasLangPack> = {
  de: {
    name: "Deutsch",
    ideas: "IDEEN",
    stickers: { "NEW": "NEU", "TOP PICKS": "TOP AUSWAHL", "MUST SEE": "MUST-SEE", "HOT LIST": "TREND-LISTE", "TREND": "TREND", "IDEAS": "IDEEN" },
    tags: {
      outfit: [["Mühelos schick", "Leicht zu tragen", "Tag bis Abend", "Jetzt im Trend"], ["Schlicht & chic", "Mix & Match", "Für jeden Tag", "Outfit-Inspo"]],
      hair: [["Weich & leicht", "Frischer Look", "Leicht zu stylen", "Jetzt im Trend"], ["Mehr Volumen", "Moderne Styles", "Pflegeleicht", "Haar-Inspo"]],
      nails: [["Zart & glänzend", "Klare Linien", "Leicht gemacht", "Jetzt im Trend"], ["Schlicht & chic", "Wie vom Studio", "Frische Ideen", "Nagel-Inspo"]],
      auto: [["Frische Ideen", "Jetzt im Trend", "Leicht gemacht", "Für später"], ["Modern", "Zeitlos", "Mutig", "Klassisch"]],
      men: [["Klar & schlicht", "Leicht zu tragen", "Smart Casual", "Jetzt im Trend"], ["Modern", "Zeitlos", "Markant", "Klassisch"]],
      tattoo: [["Feine Linien", "Starke Motive", "Zeitlos", "Jetzt im Trend"], ["Klein & schlicht", "Mit Bedeutung", "Klare Linien", "Tattoo-Inspo"]],
      interior: [["Warm & gemütlich", "Leicht umsetzbar", "Kleines Budget", "Jetzt im Trend"], ["Modern", "Gemütlich", "Rustikal", "Klassisch"]],
    },
    labels: ["Die {Y} Auswahl", "Neu für {Y}", "{Y} Favoriten"],
    lines: {
      women: ["Schlicht. Schick. Zeitlos.", "Frische Ideen zum Merken", "Dein neuer Favorit"],
      men: ["Klar. Markant. Zeitlos.", "Frische Ideen zum Merken"],
      tattoo: ["Starke Motive. Klare Linien.", "Tattoo-Ideen zum Merken"],
      interior: ["Schlicht. Warm. Einladend.", "Wohnideen zum Merken"],
    },
    cta: { topic: ["Nägel ansehen", "Frisuren entdecken", "Mehr Outfit-Ideen", "Räume ansehen"], general: ["Alle Ideen ansehen", "Mehr Inspiration", "Zur Galerie", "Für später merken"] },
    nouns: ["Ideen", "Inspiration", "Looks"],
    adjectives: ["Einfache", "Schlichte", "Alltagstaugliche", "Gemütliche", "Mutige", "Dezente", "Süße", "Frische"],
    worn: ["Schicke", "Stylische", "Elegante", "Atemberaubende", "Trendige", "Moderne", "Schöne", "Traumhafte"],
    focus: ["Kirschrot", "French Tips", "Landhausstil", "Feine Linien"],
    caseRule: "Регістр — як вимагає німецький правопис: з великої літери перше слово й усі іменники, прикметники й службові слова — з малої. НЕ пиши кожне слово з великої.",
    badCta: /(?<!\p{L})(?:klick\p{L}*|tipp\p{L}*|shop\p{L}*|kauf\p{L}*|bestell\p{L}*|tutorial|anleitung|abonnier\p{L}*|download\p{L}*|herunterladen)(?!\p{L})/iu,
    weakTitle: /^(?:entdecke|finde|probiere|hol dir|mach|so (?:gelingt|geht))(?!\p{L})|:|(?<!\p{L})(?:du|dein\p{L}*|dich|dir|ihr\p{L}*|sie)(?!\p{L})/u,
    dangling: ["und", "oder", "mit", "für", "von", "vom", "zu", "zum", "zur", "der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "im", "in", "am", "an", "auf", "aus", "bei"],
    generic: /^(?:BESTE\p{L}*|SCHICKE\p{L}*|TRENDIGE\p{L}*|SCHÖNE\p{L}*|EINFACHE\p{L}*|IDEEN|INSPIRATION|LOOKS|DIESE\p{L}*|EINE\p{L}*)$/u,
    masthead: "STYLE",
  },
  fr: {
    name: "français",
    ideas: "IDÉES",
    stickers: { "NEW": "NOUVEAU", "TOP PICKS": "TOP SÉLECTION", "MUST SEE": "À VOIR", "HOT LIST": "TOP TENDANCES", "TREND": "TENDANCE", "IDEAS": "IDÉES" },
    tags: {
      outfit: [["Chic sans effort", "Facile à porter", "Du jour au soir", "Tendance"], ["Simple & chic", "Mix & match", "Au quotidien", "Inspiration"]],
      hair: [["Doux & facile", "Look tout frais", "Facile à coiffer", "Tendance"], ["Volume & texture", "Styles modernes", "Peu d'entretien", "Inspi coiffure"]],
      nails: [["Doux & brillant", "Lignes épurées", "Facile à refaire", "Tendance"], ["Simple & chic", "Effet salon", "Idées fraîches", "Inspi ongles"]],
      auto: [["Idées fraîches", "Tendance", "Facile à tester", "À garder"], ["Moderne", "Intemporel", "Audacieux", "Classique"]],
      men: [["Net & simple", "Facile à porter", "Smart casual", "Tendance"], ["Moderne", "Intemporel", "Affirmé", "Classique"]],
      tattoo: [["Traits fins", "Encre affirmée", "Intemporel", "Tendance"], ["Petit & simple", "Plein de sens", "Lignes nettes", "Inspi tatouage"]],
      interior: [["Doux & cosy", "Facile à copier", "Petit budget", "Tendance"], ["Moderne", "Cosy", "Rustique", "Classique"]],
    },
    labels: ["La sélection {Y}", "Nouveautés {Y}", "Favoris {Y}"],
    lines: {
      women: ["Simple. Chic. Intemporel.", "Des idées à garder", "Votre prochain coup de cœur"],
      men: ["Net. Affirmé. Intemporel.", "Des idées à garder"],
      tattoo: ["Encre affirmée. Lignes nettes.", "Des idées à garder"],
      interior: ["Simple. Chaleureux. Accueillant.", "Des idées déco à garder"],
    },
    cta: { topic: ["Voir les ongles", "Voir les coiffures", "Plus d'idées de looks", "Voir les pièces"], general: ["Voir toutes les idées", "Plus d'inspiration", "Voir la sélection", "À garder pour plus tard"] },
    nouns: ["idées", "inspirations", "looks"],
    adjectives: ["faciles", "simples", "du quotidien", "cosy", "audacieux", "minimalistes", "mignons", "frais"],
    worn: ["chic", "stylés", "élégants", "sublimes", "tendance", "modernes", "magnifiques", "superbes"],
    focus: ["rouge cerise", "french manucure", "campagne chic", "traits fins"],
    caseRule: "Регістр — як у французькому реченні: з великої літери лише перше слово й власні назви, решта — з малої. НЕ пиши кожне слово з великої.",
    badCta: /(?<!\p{L})(?:cliqu\p{L}*|tap\p{L}*|shop\p{L}*|achet\p{L}*|achat\p{L}*|command\p{L}*|tuto\p{L}*|abonn\p{L}*|télécharg\p{L}*)(?!\p{L})/iu,
    weakTitle: /^(?:découvrez|découvre|essayez|essaie|trouvez|adoptez|osez|craquez)(?!\p{L})|:|(?<!\p{L})(?:vous|votre|vos|tu|ton|ta|tes)(?!\p{L})/iu,
    dangling: ["et", "ou", "de", "du", "des", "d", "pour", "avec", "à", "au", "aux", "en", "le", "la", "les", "un", "une", "sur", "dans", "par"],
    generic: /^(?:MEILLEUR\p{L}*|JOLI\p{L}*|BELLE\p{L}*|BEAUX|IDÉES|INSPIRATION\p{L}*|LOOKS|TENDANCE\p{L}*|AVEC|POUR|DANS)$/u,
    masthead: "STYLE",
  },
  es: {
    name: "español",
    ideas: "IDEAS",
    stickers: { "NEW": "NUEVO", "TOP PICKS": "TOP SELECCIÓN", "MUST SEE": "IMPERDIBLE", "HOT LIST": "LO MÁS TOP", "TREND": "TENDENCIA", "IDEAS": "IDEAS" },
    tags: {
      outfit: [["Estilo fácil", "Fácil de llevar", "De día a noche", "Tendencia"], ["Simple y chic", "Mix & match", "Para cada día", "Inspiración"]],
      hair: [["Suave y fácil", "Look fresco", "Fácil de peinar", "Tendencia"], ["Más volumen", "Estilos modernos", "Fácil de cuidar", "Ideas de pelo"]],
      nails: [["Brillo suave", "Líneas limpias", "Fácil de recrear", "Tendencia"], ["Simple y chic", "Efecto salón", "Ideas frescas", "Ideas de uñas"]],
      auto: [["Ideas frescas", "Tendencia", "Fácil de probar", "Para guardar"], ["Moderno", "Atemporal", "Atrevido", "Clásico"]],
      men: [["Limpio y simple", "Fácil de llevar", "Smart casual", "Tendencia"], ["Moderno", "Atemporal", "Con carácter", "Clásico"]],
      tattoo: [["Línea fina", "Tinta atrevida", "Atemporal", "Tendencia"], ["Pequeño y simple", "Con significado", "Líneas limpias", "Ideas de tatuaje"]],
      interior: [["Acogedor", "Fácil de copiar", "Bajo presupuesto", "Tendencia"], ["Moderno", "Acogedor", "Rústico", "Clásico"]],
    },
    labels: ["La selección {Y}", "Novedades {Y}", "Favoritos {Y}"],
    lines: {
      women: ["Simple. Chic. Atemporal.", "Ideas frescas para guardar", "Tu próximo favorito"],
      men: ["Limpio. Marcado. Atemporal.", "Ideas frescas para guardar"],
      tattoo: ["Tinta atrevida. Líneas limpias.", "Ideas de tatuajes para guardar"],
      interior: ["Simple. Cálido. Acogedor.", "Ideas de hogar para guardar"],
    },
    cta: { topic: ["Ver las uñas", "Ver los peinados", "Más ideas de looks", "Ver los espacios"], general: ["Ver todas las ideas", "Más inspiración", "Ver la selección", "Guárdalo para luego"] },
    nouns: ["ideas", "inspiración", "looks"],
    adjectives: ["fáciles", "sencillos", "para el día a día", "acogedores", "atrevidos", "minimalistas", "bonitos", "frescos"],
    worn: ["chic", "estilosos", "elegantes", "impresionantes", "de moda", "modernos", "hermosos", "preciosos"],
    focus: ["rojo cereza", "manicura francesa", "estilo rústico", "línea fina"],
    caseRule: "Регістр — як в іспанському реченні: з великої літери лише перше слово й власні назви, решта — з малої. НЕ пиши кожне слово з великої.",
    badCta: /(?<!\p{L})(?:clic\p{L}*|haz clic|toca\p{L}*|tienda|compr\p{L}*|pedir|pide|tutorial\p{L}*|suscr\p{L}*|descarg\p{L}*)(?!\p{L})/iu,
    weakTitle: /^(?:descubre|descubra|prueba|pruebe|encuentra|consigue|atrévete|luce)(?!\p{L})|:|(?<!\p{L})(?:tú|tu|tus|ti|usted|su|sus)(?!\p{L})/iu,
    dangling: ["y", "o", "de", "del", "para", "con", "a", "al", "en", "el", "la", "los", "las", "un", "una", "por", "sin"],
    generic: /^(?:MEJORES|BONIT\p{L}*|LIND\p{L}*|IDEAS|INSPIRACIÓN|LOOKS|TENDENCIA\p{L}*|PARA|CON|ESTE|ESTA|ESTOS|ESTAS)$/u,
    masthead: "ESTILO",
  },
  it: {
    name: "italiano",
    ideas: "IDEE",
    stickers: { "NEW": "NOVITÀ", "TOP PICKS": "TOP SCELTE", "MUST SEE": "DA VEDERE", "HOT LIST": "TOP TREND", "TREND": "TENDENZA", "IDEAS": "IDEE" },
    tags: {
      outfit: [["Stile facile", "Comodo e chic", "Giorno e sera", "Di tendenza"], ["Semplice e chic", "Mix & match", "Per ogni giorno", "Ispirazione"]],
      hair: [["Morbido e facile", "Look fresco", "Facile da fare", "Di tendenza"], ["Più volume", "Stili moderni", "Pratico", "Idee capelli"]],
      nails: [["Effetto lucido", "Linee pulite", "Facili da rifare", "Di tendenza"], ["Semplici e chic", "Effetto salone", "Idee fresche", "Idee unghie"]],
      auto: [["Idee fresche", "Di tendenza", "Da provare", "Da salvare"], ["Moderno", "Senza tempo", "Audace", "Classico"]],
      men: [["Linee pulite", "Smart casual", "Da provare", "Di tendenza"], ["Moderno", "Senza tempo", "Deciso", "Classico"]],
      tattoo: [["Linea sottile", "Tratto deciso", "Senza tempo", "Di tendenza"], ["Minimal", "Con significato", "Linee pulite", "Idee tattoo"]],
      interior: [["Accogliente", "Facile da rifare", "Piccolo budget", "Di tendenza"], ["Moderno", "Accogliente", "Rustico", "Classico"]],
    },
    labels: ["La selezione {Y}", "Novità {Y}", "Preferiti {Y}"],
    lines: {
      women: ["Semplice. Chic. Senza tempo.", "Idee fresche da salvare", "Il tuo prossimo preferito"],
      men: ["Pulito. Deciso. Senza tempo.", "Idee fresche da salvare"],
      tattoo: ["Tratto deciso. Linee pulite.", "Idee tattoo da salvare"],
      interior: ["Semplice. Caldo. Accogliente.", "Idee casa da salvare"],
    },
    cta: { topic: ["Guarda le unghie", "Guarda i tagli", "Altre idee di look", "Guarda le stanze"], general: ["Vedi tutte le idee", "Più ispirazione", "Guarda la selezione", "Salva per dopo"] },
    nouns: ["idee", "ispirazioni", "look"],
    adjectives: ["facili", "semplici", "per tutti i giorni", "accoglienti", "audaci", "minimal", "carini", "freschi"],
    worn: ["chic", "alla moda", "eleganti", "stupendi", "di tendenza", "moderni", "bellissimi", "meravigliosi"],
    focus: ["rosso ciliegia", "french manicure", "stile rustico", "linea sottile"],
    caseRule: "Регістр — як в італійському реченні: з великої літери лише перше слово й власні назви, решта — з малої. НЕ пиши кожне слово з великої.",
    badCta: /(?<!\p{L})(?:clicc\p{L}*|tocca\p{L}*|shop\p{L}*|negozio|compr\p{L}*|acquist\p{L}*|ordin\p{L}*|tutorial|iscriv\p{L}*|scaric\p{L}*)(?!\p{L})/iu,
    weakTitle: /^(?:scopri|prova|trova|ottieni|osa|sfoggia)(?!\p{L})|:|(?<!\p{L})(?:tu|tuo|tua|tuoi|tue|te|voi|vostr\p{L}*)(?!\p{L})/iu,
    dangling: ["e", "o", "di", "del", "della", "dei", "delle", "per", "con", "a", "al", "alla", "in", "il", "lo", "la", "i", "gli", "le", "un", "una", "da", "su"],
    generic: /^(?:MIGLIORI|BELL\p{L}*|IDEE|ISPIRAZION\p{L}*|LOOK|TENDENZ\p{L}*|PER|CON|QUEST\p{L}*)$/u,
    masthead: "STILE",
  },
  pt: {
    name: "português",
    ideas: "IDEIAS",
    stickers: { "NEW": "NOVO", "TOP PICKS": "TOP ESCOLHAS", "MUST SEE": "IMPERDÍVEL", "HOT LIST": "TOP TENDÊNCIAS", "TREND": "TENDÊNCIA", "IDEAS": "IDEIAS" },
    tags: {
      outfit: [["Estilo fácil", "Fácil de usar", "Do dia à noite", "Tendência"], ["Simples e chique", "Mix & match", "Para o dia a dia", "Inspiração"]],
      hair: [["Suave e fácil", "Look fresco", "Fácil de pentear", "Tendência"], ["Mais volume", "Estilos modernos", "Fácil de manter", "Ideias de cabelo"]],
      nails: [["Brilho suave", "Linhas limpas", "Fácil de recriar", "Tendência"], ["Simples e chique", "Efeito salão", "Ideias frescas", "Ideias de unhas"]],
      auto: [["Ideias frescas", "Tendência", "Fácil de testar", "Para guardar"], ["Moderno", "Elegante", "Ousado", "Clássico"]],
      men: [["Limpo e simples", "Fácil de usar", "Smart casual", "Tendência"], ["Moderno", "Elegante", "Marcante", "Clássico"]],
      tattoo: [["Traço fino", "Traço marcante", "Para sempre", "Tendência"], ["Minimalista", "Com significado", "Linhas limpas", "Ideias de tattoo"]],
      interior: [["Aconchegante", "Fácil de copiar", "Baixo orçamento", "Tendência"], ["Moderno", "Acolhedor", "Rústico", "Clássico"]],
    },
    labels: ["A seleção {Y}", "Novidades {Y}", "Favoritos {Y}"],
    lines: {
      women: ["Simples. Chique. Elegante.", "Ideias frescas para guardar", "O seu próximo favorito"],
      men: ["Limpo. Marcante. Clássico.", "Ideias frescas para guardar"],
      tattoo: ["Traço marcante. Linhas limpas.", "Ideias de tattoo para guardar"],
      interior: ["Simples. Quente. Acolhedor.", "Ideias de casa para guardar"],
    },
    cta: { topic: ["Ver as unhas", "Ver os penteados", "Mais ideias de looks", "Ver os espaços"], general: ["Ver todas as ideias", "Mais inspiração", "Ver a seleção", "Guardar para depois"] },
    nouns: ["ideias", "inspirações", "looks"],
    adjectives: ["fáceis", "simples", "para o dia a dia", "aconchegantes", "ousados", "minimalistas", "fofos", "frescos"],
    worn: ["chiques", "estilosos", "elegantes", "deslumbrantes", "da moda", "modernos", "lindos", "maravilhosos"],
    focus: ["vermelho cereja", "francesinha", "estilo rústico", "traço fino"],
    caseRule: "Регістр — як у португальському реченні: з великої літери лише перше слово й власні назви, решта — з малої. НЕ пиши кожне слово з великої.",
    badCta: /(?<!\p{L})(?:cliqu\p{L}*|clic\p{L}*|toqu\p{L}*|loja|compr\p{L}*|encomend\p{L}*|tutorial|subscrev\p{L}*|assin\p{L}*|descarreg\p{L}*|baix\p{L}*|download)(?!\p{L})/iu,
    weakTitle: /^(?:descobre|descubra|experimenta|experimente|encontra|encontre|arrasa|arrase)(?!\p{L})|:|(?<!\p{L})(?:tu|teu|tua|teus|tuas|você|seu|sua|seus|suas)(?!\p{L})/iu,
    dangling: ["e", "ou", "de", "do", "da", "dos", "das", "para", "com", "a", "ao", "à", "em", "no", "na", "nos", "nas", "o", "os", "as", "um", "uma", "por", "sem"],
    generic: /^(?:MELHORES|LIND\p{L}*|BONIT\p{L}*|IDEIAS|INSPIRAÇ\p{L}*|LOOKS|TENDÊNCIA\p{L}*|PARA|COM|ESTE|ESTA|ESTES|ESTAS)$/u,
    masthead: "ESTILO",
  },
  pl: {
    name: "polski",
    ideas: ["POMYSŁ", "POMYSŁY", "POMYSŁÓW"],
    stickers: { "NEW": "NOWOŚĆ", "TOP PICKS": "TOP WYBÓR", "MUST SEE": "WARTO ZOBACZYĆ", "HOT LIST": "GORĄCA LISTA", "TREND": "TREND", "IDEAS": "POMYSŁY" },
    tags: {
      outfit: [["Styl bez wysiłku", "Wygodnie", "Od rana do nocy", "Teraz na topie"], ["Prosto i modnie", "Mix & match", "Na co dzień", "Inspiracje"]],
      hair: [["Miękko i lekko", "Świeży look", "Łatwe ułożenie", "Teraz na topie"], ["Więcej objętości", "Modne fryzury", "Mało zachodu", "Inspiracje"]],
      nails: [["Delikatny połysk", "Czyste linie", "Zrobisz sama", "Teraz na topie"], ["Prosto i modnie", "Jak z salonu", "Świeże pomysły", "Inspiracje"]],
      auto: [["Świeże pomysły", "Teraz na topie", "Warto wypróbować", "Na później"], ["Nowocześnie", "Ponadczasowo", "Odważnie", "Klasycznie"]],
      men: [["Prosto i czysto", "Wygodnie", "Smart casual", "Teraz na topie"], ["Nowocześnie", "Ponadczasowo", "Wyraziście", "Klasycznie"]],
      tattoo: [["Cienka kreska", "Mocny wzór", "Ponadczasowe", "Teraz na topie"], ["Małe i proste", "Ze znaczeniem", "Czyste linie", "Inspiracje"]],
      interior: [["Przytulnie", "Łatwo odtworzyć", "Mały budżet", "Teraz na topie"], ["Nowocześnie", "Przytulnie", "Rustykalnie", "Klasycznie"]],
    },
    labels: ["Wybór {Y}", "Nowości {Y}", "Hity {Y}"],
    lines: {
      women: ["Prosto. Szykownie. Ponadczasowo.", "Świeże pomysły do zapisania", "Twój nowy faworyt"],
      men: ["Prosto. Wyraziście. Ponadczasowo.", "Świeże pomysły do zapisania"],
      tattoo: ["Mocny wzór. Czyste linie.", "Pomysły na tatuaż do zapisania"],
      interior: ["Prosto. Ciepło. Przytulnie.", "Pomysły do domu do zapisania"],
    },
    cta: { topic: ["Zobacz paznokcie", "Zobacz fryzury", "Więcej stylizacji", "Zobacz wnętrza"], general: ["Zobacz wszystkie pomysły", "Więcej inspiracji", "Zobacz galerię", "Zapisz na później"] },
    nouns: ["pomysły", "inspiracje", "stylizacje"],
    adjectives: ["łatwe", "proste", "na co dzień", "przytulne", "odważne", "minimalistyczne", "urocze", "świeże"],
    worn: ["szykowne", "stylowe", "eleganckie", "olśniewające", "modne", "nowoczesne", "piękne", "zachwycające"],
    focus: ["wiśniowa czerwień", "french", "styl rustykalny", "cienka kreska"],
    caseRule: "Регістр — як у польському реченні: з великої літери лише перше слово й власні назви, решта — з малої. НЕ пиши кожне слово з великої.",
    badCta: /(?<!\p{L})(?:klik\p{L}*|stukn\p{L}*|sklep\p{L}*|kup\p{L}*|zamów\p{L}*|zamaw\p{L}*|tutorial\p{L}*|poradnik\p{L}*|subskryb\p{L}*|pobierz|pobier\p{L}*)(?!\p{L})/iu,
    weakTitle: /^(?:odkryj|wypróbuj|znajdź|poznaj|zobacz|postaw)(?!\p{L})|:|(?<!\p{L})(?:ty|twój|twoja|twoje|twoich|ciebie|tobie)(?!\p{L})/iu,
    dangling: ["i", "oraz", "lub", "z", "ze", "na", "do", "dla", "w", "we", "o", "od", "po", "przy", "pod", "nad", "za", "bez"],
    generic: /^(?:NAJLEPSZE|MODNE|PIĘKNE|ŁATWE|POMYSŁY|INSPIRACJE|STYLIZACJE|KTÓRE|TAKIE)$/u,
    masthead: "STYL",
    numberCase: true,
  },
  uk: {
    name: "українська",
    ideas: ["ІДЕЯ", "ІДЕЇ", "ІДЕЙ"],
    stickers: { "NEW": "НОВЕ", "TOP PICKS": "ТОП ДОБІРКА", "MUST SEE": "ВАРТО ГЛЯНУТИ", "HOT LIST": "ТОП ТРЕНДІВ", "TREND": "ТРЕНД", "IDEAS": "ІДЕЇ" },
    tags: {
      outfit: [["Стиль без зусиль", "Зручно й стильно", "З ранку до ночі", "Зараз у тренді"], ["Просто й стильно", "Мікс образів", "На щодень", "Натхнення"]],
      hair: [["М'яко й легко", "Свіжий образ", "Легко вкладати", "Зараз у тренді"], ["Більше об'єму", "Модні зачіски", "Простий догляд", "Натхнення"]],
      nails: [["Ніжний блиск", "Чисті лінії", "Легко повторити", "Зараз у тренді"], ["Просто й стильно", "Як із салону", "Свіжі ідеї", "Натхнення"]],
      auto: [["Свіжі ідеї", "Зараз у тренді", "Варто спробувати", "На потім"], ["Сучасно", "Поза часом", "Сміливо", "Класика"]],
      men: [["Просто й чітко", "Зручно", "Смарт-кежуал", "Зараз у тренді"], ["Сучасно", "Поза часом", "Виразно", "Класика"]],
      tattoo: [["Тонка лінія", "Сміливий ескіз", "Поза часом", "Зараз у тренді"], ["Малі й прості", "Зі змістом", "Чисті лінії", "Натхнення"]],
      interior: [["Тепло й затишно", "Легко повторити", "Малий бюджет", "Зараз у тренді"], ["Сучасно", "Затишно", "Рустик", "Класика"]],
    },
    labels: ["Добірка {Y}", "Новинки {Y}", "Хіти {Y}"],
    lines: {
      women: ["Просто. Стильно. Поза часом.", "Свіжі ідеї на потім", "Ваш новий фаворит"],
      men: ["Просто. Виразно. Поза часом.", "Свіжі ідеї на потім"],
      tattoo: ["Сміливий ескіз. Чисті лінії.", "Ідеї тату на потім"],
      interior: ["Просто. Тепло. Затишно.", "Ідеї для дому на потім"],
    },
    cta: { topic: ["Дивитись манікюр", "Дивитись зачіски", "Більше образів", "Дивитись кімнати"], general: ["Дивитись усі ідеї", "Більше натхнення", "Дивитись добірку", "Зберегти на потім"] },
    nouns: ["ідеї", "натхнення", "образи"],
    adjectives: ["легкі", "прості", "на щодень", "затишні", "сміливі", "мінімалістичні", "милі", "свіжі"],
    worn: ["шикарні", "стильні", "елегантні", "приголомшливі", "модні", "сучасні", "красиві", "розкішні"],
    focus: ["вишневий червоний", "френч", "рустик", "тонка лінія"],
    caseRule: "Регістр — як в українському реченні: з великої літери лише перше слово й власні назви, решта — з малої. НЕ пиши кожне слово з великої.",
    badCta: /(?<!\p{L})(?:клік\p{L}*|клац\p{L}*|натисн\p{L}*|тисн\p{L}*|магазин\p{L}*|куп\p{L}*|замов\p{L}*|урок\p{L}*|туторіал\p{L}*|підпис\p{L}*|завантаж\p{L}*)(?!\p{L})/iu,
    weakTitle: /^(?:відкрий|відкрийте|спробуй|спробуйте|знайди|знайдіть|обирай|обирайте)(?!\p{L})|:|(?<!\p{L})(?:ти|твій|твоя|твоє|твої|тобі|ви|ваш|ваша|ваше|ваші|вам)(?!\p{L})/iu,
    dangling: ["і", "й", "та", "або", "чи", "з", "із", "зі", "на", "до", "для", "в", "у", "о", "від", "по", "при", "під", "над", "за", "без"],
    generic: /^(?:НАЙКРАЩІ|МОДНІ|СТИЛЬНІ|ЛЕГКІ|ГАРНІ|ІДЕЇ|ІДЕЙ|НАТХНЕННЯ|ОБРАЗИ|ЯКІ|ТАКІ)$/u,
    masthead: "СТИЛЬ",
    numberCase: true,
  },
};

const LANG_RE: Array<[CanvasLang, RegExp]> = [
  ["de", /^(?:de|deu|ger)(?:[-_]|$)|german|deutsch|немец|німец/],
  ["fr", /^(?:fr|fra|fre)(?:[-_]|$)|french|franç|франц/],
  ["es", /^(?:es|spa)(?:[-_]|$)|spanish|español|espanol|испан|іспан/],
  ["it", /^(?:it|ita)(?:[-_]|$)|italian|итал|італ/],
  ["pt", /^(?:pt|por)(?:[-_]|$)|portug|португ/],
  ["pl", /^(?:pl|pol)(?:[-_]|$)|polish|polski|польск|польсь/],
  ["uk", /^(?:uk|ua|ukr)(?:[-_]|$)|ukrain|україн|украин/],
];

/** Язык пина со словарём; null — английский и языки без словаря (для них всё как раньше). */
export function canvasLang(language?: string | null): CanvasLang | null {
  const l = String(language ?? "").trim().toLowerCase();
  if (!l) return null;
  for (const [code, re] of LANG_RE) if (re.test(l)) return code;
  return null;
}

export function langPack(language?: string | null): CanvasLangPack | null {
  const c = canvasLang(language);
  return c ? PACKS[c] : null;
}

/** Форма после числа: one — «21 ідея», few — «22 ідеї», many — «25 ідей». Для остальных языков — many. */
export function pluralForm(language: string | null | undefined, n: number): "one" | "few" | "many" {
  const c = canvasLang(language), d = Math.abs(n) % 10, h = Math.abs(n) % 100;
  if (c !== "pl" && c !== "uk") return "many";
  const few = d >= 2 && d <= 4 && !(h >= 12 && h <= 14);
  if (c === "pl") return n === 1 ? "one" : few ? "few" : "many";
  return d === 1 && h !== 11 ? "one" : few ? "few" : "many";
}

/** Слово «идеи» под числом на значке. */
export function ideasWord(language: string | null | undefined, n: number): string {
  const p = langPack(language);
  if (!p) return "IDEAS";
  if (typeof p.ideas === "string") return p.ideas;
  const f = pluralForm(language, n);
  return p.ideas[f === "one" ? 0 : f === "few" ? 1 : 2];
}

/** Перевод ярлыка-наклейки из стиля; регистр — как у исходной надписи. */
export function stickerWord(language: string | null | undefined, text: string): string {
  const p = langPack(language);
  if (!p) return text;
  const t = p.stickers[text.trim().toLocaleUpperCase("en")];
  if (!t) return text;
  return text === text.toLocaleUpperCase("en") ? t : t.charAt(0) + t.slice(1).toLocaleLowerCase();
}

/**
 * Число идей для пина. В украинском после 21, 31… нужно единственное число («21 ідея»),
 * которое с заголовком-подборкой не сочетается — такое число уменьшаем на один.
 */
export function langIdeaCount(language: string | null | undefined, n: number): number {
  return n > 1 && pluralForm(language, n) === "one" ? n - 1 : n;
}

/** Нужна ли форма заголовка «после числа» (title_num) при таком числе идей. */
export function needsNumberCase(language: string | null | undefined, n: number): boolean {
  return !!langPack(language)?.numberCase && pluralForm(language, n) === "many";
}

/** Заглавные буквы с надстрочными знаками: в наборе капсом им нужен запас над строкой. */
const TALL_CAPS_RE = /[ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝŚĆŹŻŃŠŽČŘĚŮЇЙЁ]/;
export function hasTallCaps(text: string): boolean {
  return TALL_CAPS_RE.test(text.toLocaleUpperCase());
}

/** Лимит призыва: в языках со словарём призывы длиннее английских. */
export function ctaMaxFor(language: string | null | undefined, base: number): number {
  return canvasLang(language) ? Math.max(base, 24) : base;
}

/**
 * Шрифты, в файлах которых нет букв языка (сверено по файлам pins/fonts с расширенной латиницей, 2026-12-22;
 * курсивы не учитывались). Такой шрифт на этом языке заменяется запасным.
 */
const FONT_GAPS: Record<string, CanvasLang[]> = {
  "Alice": ["pl"], "Bellota": ["uk"], "Bellota Text": ["uk"], "Days One": ["pl"], "El Messiri": ["pl"], "Fjalla One": ["uk"],
  "IBM Plex Sans Condensed": ["uk"], "Jost": ["uk"], "Kaisei Decol": ["pl", "uk"], "Kaisei Tokumin": ["pl", "uk"], "Merriweather Sans": ["uk"],
  "Neucha": ["it", "pt", "pl"], "Philosopher": ["pl"], "Pixelify Sans": ["uk"], "Prata": ["pl"], "Rampart One": ["pl", "uk"],
  "Reggae One": ["pl", "uk"], "Rubik Mono One": ["de"], "Stalinist One": ["pl"], "Train One": ["pl", "uk"], "Yuji Syuku": ["pl", "uk"],
  "Zen Antique": ["pl", "uk"], "Zen Maru Gothic": ["pl", "uk"],
};

export function fontLacksLang(family: string, language: string | null | undefined): boolean {
  const c = canvasLang(language);
  return !!c && !!FONT_GAPS[family]?.includes(c);
}
