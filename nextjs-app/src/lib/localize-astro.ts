/** Lightweight client-side localizer for celestial object names, planet copy, and dates (EN / PT / ES). */

const PLANET_NAMES: Record<string, { pt: string; es: string }> = {
  mercury: { pt: "Mercúrio", es: "Mercurio" },
  venus: { pt: "Vênus", es: "Venus" },
  earth: { pt: "Terra", es: "Tierra" },
  mars: { pt: "Marte", es: "Marte" },
  jupiter: { pt: "Júpiter", es: "Júpiter" },
  saturn: { pt: "Saturno", es: "Saturno" },
  uranus: { pt: "Urano", es: "Urano" },
  neptune: { pt: "Netuno", es: "Neptuno" },
  sun: { pt: "Sol", es: "Sol" },
  moon: { pt: "A Lua", es: "La Luna" },
};

const MIN_SCOPE_MAP: Record<string, { pt: string; es: string }> = {
  "70mm Scope / Seestar": { pt: "Telescópio 70mm / Seestar", es: "Telescopio 70mm / Seestar" },
  "60mm Scope / Binoculars": { pt: "Telescópio 60mm / Binóculos", es: "Telescopio 60mm / Binoculares" },
  "90mm+ Scope": { pt: "Telescópio 90mm+", es: "Telescopio 90mm+" },
  "Binoculars / Any Scope": { pt: "Binóculos / Qualquer Telescópio", es: "Binoculares / Cualquier Telescopio" },
  "Small Telescope": { pt: "Telescópio Pequeno", es: "Telescopio Pequeño" },
  '100mm (4") Scope': { pt: 'Telescópio 100mm (4")', es: 'Telescopio 100mm (4")' },
  '150mm (6") Scope': { pt: 'Telescópio 150mm (6")', es: 'Telescopio 150mm (6")' },
};

const TARGET_PHRASE_MAP: Array<[RegExp, { pt: string; es: string }]> = [
  [/^The Moon$/i, { pt: "A Lua", es: "La Luna" }],
  [/\bOrion Nebula\b/gi, { pt: "Nebulosa de Órion", es: "Nebulosa de Orión" }],
  [/\bRosette Nebula\b/gi, { pt: "Nebulosa da Roseta", es: "Nebulosa de la Roseta" }],
  [/\bAndromeda Galaxy\b/gi, { pt: "Galáxia de Andrômeda", es: "Galaxia de Andrómeda" }],
  [/\bTriangulum Galaxy\b/gi, { pt: "Galáxia do Triângulo", es: "Galaxia del Triángulo" }],
  [/\bWhirlpool Galaxy\b/gi, { pt: "Galáxia do Redemoinho", es: "Galaxia del Remolino" }],
  [/\bHorsehead\b/gi, { pt: "Cabeça de Cavalo", es: "Cabeza de Caballo" }],
  [/\bFlame Nebula\b/gi, { pt: "Nebulosa da Chama", es: "Nebulosa de la Flama" }],
  [/\bLagoon Nebula\b/gi, { pt: "Nebulosa da Lagoa", es: "Nebulosa de la Laguna" }],
  [/\bRing Nebula\b/gi, { pt: "Nebulosa do Anel", es: "Nebulosa del Anillo" }],
  [/\bDumbbell Nebula\b/gi, { pt: "Nebulosa do Haltere", es: "Nebulosa de la Mancuerna" }],
  [/\bCrab Nebula\b/gi, { pt: "Nebulosa do Caranguejo", es: "Nebulosa del Cangrejo" }],
  [/\bVeil Nebula\b/gi, { pt: "Nebulosa do Véu", es: "Nebulosa del Velo" }],
  [/\bNorth America Nebula\b/gi, { pt: "Nebulosa América do Norte", es: "Nebulosa Norteamérica" }],
  [/\bPleiades\b/gi, { pt: "Plêiades", es: "Pléyades" }],
];

export function localizePlanetName(name: string, locale: string): string {
  if (!name || locale === "en") return name;
  const entry = PLANET_NAMES[name.trim().toLowerCase()];
  if (!entry) return name;
  return locale === "pt" ? entry.pt : locale === "es" ? entry.es : name;
}

export function localizeMinScope(minScope: string, locale: string): string {
  if (!minScope || locale === "en") return minScope;
  const entry = MIN_SCOPE_MAP[minScope];
  if (!entry) return minScope;
  return locale === "pt" ? entry.pt : locale === "es" ? entry.es : minScope;
}

export function localizePlanetHowToFind(text: string | undefined, locale: string): string {
  if (!text || locale === "en") return text || "";
  // Match backend pattern: "Look towards the W (278°). Uranus is currently traveling through Tau and shines at Mag 5.7."
  const m = text.match(
    /^Look towards the\s+([NSEW]+)\s*\((\d+°)\)\.\s*([A-Za-z]+)\s+is currently traveling through\s+([A-Za-z0-9\s]+?)\s+and shines at Mag\s+([-\d.]+)\.?$/i
  );
  if (!m) return text;
  const [, dir, az, planet, constel, rawMag] = m;
  const mag = rawMag.replace(/\.+$/, "");
  const pLocal = localizePlanetName(planet, locale);
  if (locale === "pt") {
    return `Olhe para ${dir} (${az}). ${pLocal} está cruzando ${constel} e brilha com magnitude ${mag}.`;
  }
  if (locale === "es") {
    return `Mira hacia ${dir} (${az}). ${pLocal} está cruzando ${constel} y brilla con magnitud ${mag}.`;
  }
  return text;
}

export function localizeTargetName(name: string, locale: string): string {
  if (!name || locale === "en") return name;
  const planetEntry = PLANET_NAMES[name.trim().toLowerCase()];
  if (planetEntry) return locale === "pt" ? planetEntry.pt : locale === "es" ? planetEntry.es : name;
  let out = name;
  for (const [regex, trans] of TARGET_PHRASE_MAP) {
    out = out.replace(regex, locale === "pt" ? trans.pt : locale === "es" ? trans.es : name);
  }
  return out;
}

const WEEKDAY_MAP: Record<string, { pt: string; es: string }> = {
  monday: { pt: "Segunda", es: "Lunes" },
  tuesday: { pt: "Terça", es: "Martes" },
  wednesday: { pt: "Quarta", es: "Miércoles" },
  thursday: { pt: "Quinta", es: "Jueves" },
  friday: { pt: "Sexta", es: "Viernes" },
  saturday: { pt: "Sábado", es: "Sábado" },
  sunday: { pt: "Domingo", es: "Domingo" },
};

const MONTH_SHORT_MAP: Record<string, { pt: string; es: string }> = {
  january: { pt: "Jan", es: "Ene" },
  february: { pt: "Fev", es: "Feb" },
  march: { pt: "Mar", es: "Mar" },
  april: { pt: "Abr", es: "Abr" },
  may: { pt: "Mai", es: "May" },
  june: { pt: "Jun", es: "Jun" },
  july: { pt: "Jul", es: "Jul" },
  august: { pt: "Ago", es: "Ago" },
  september: { pt: "Set", es: "Sep" },
  october: { pt: "Out", es: "Oct" },
  november: { pt: "Nov", es: "Nov" },
  december: { pt: "Dez", es: "Dic" },
};

const MONTH_FULL_MAP: Record<string, { pt: string; es: string }> = {
  january: { pt: "Janeiro", es: "Enero" },
  february: { pt: "Fevereiro", es: "Febrero" },
  march: { pt: "Março", es: "Marzo" },
  april: { pt: "Abril", es: "Abril" },
  may: { pt: "Maio", es: "Mayo" },
  june: { pt: "Junho", es: "Junio" },
  july: { pt: "Julho", es: "Julio" },
  august: { pt: "Agosto", es: "Agosto" },
  september: { pt: "Setembro", es: "Septiembre" },
  october: { pt: "Outubro", es: "Octubre" },
  november: { pt: "Novembro", es: "Noviembre" },
  december: { pt: "Dezembro", es: "Diciembre" },
};

export function localizeWeekdayAndDate(dateStr: string, locale: string): { weekday: string; shortDate: string } {
  // Backend formats like "Friday, January 02" or "Fri Jan 02"
  const parts = dateStr.split(",").map((s) => s.trim());
  const rawDay = parts[0] || dateStr;
  const rawRest = parts[1] || "";

  let weekday = rawDay;
  if (locale !== "en") {
    const w = WEEKDAY_MAP[rawDay.toLowerCase()];
    if (w) weekday = locale === "pt" ? w.pt : locale === "es" ? w.es : rawDay;
  }

  let shortDate = rawRest;
  const restParts = rawRest.split(/\s+/);
  if (restParts.length >= 2) {
    const mKey = restParts[0].toLowerCase();
    const dayNum = restParts[1];
    if (locale === "en") {
      shortDate = `${restParts[0].slice(0, 3)} ${dayNum}`;
    } else {
      const mShort = MONTH_SHORT_MAP[mKey];
      const mLabel = mShort ? (locale === "pt" ? mShort.pt : mShort.es) : restParts[0].slice(0, 3);
      shortDate = `${dayNum} ${mLabel}`;
    }
  }
  return { weekday, shortDate };
}

export function localizeMonthDateString(dateStr: string, locale: string): string {
  if (!dateStr || locale === "en") return dateStr;
  // Match "January 01, 2027"
  const m = dateStr.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s*(\d{4})?$/);
  if (!m) return dateStr;
  const [, month, day, year] = m;
  const mEntry = MONTH_FULL_MAP[month.toLowerCase()];
  const mLabel = mEntry ? (locale === "pt" ? mEntry.pt : mEntry.es) : month;
  if (locale === "pt") return year ? `${day} de ${mLabel} de ${year}` : `${day} de ${mLabel}`;
  if (locale === "es") return year ? `${day} de ${mLabel} de ${year}` : `${day} de ${mLabel}`;
  return dateStr;
}
