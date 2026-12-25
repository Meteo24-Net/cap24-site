// CAP24 level and colour rules — the one copy for the whole site (spec GMF-WEB-LAYER-001, section 5).
// Used by index.html (globe, TV view), a.html (phone view) and social.html (social post).
// Change the rules here, not in the pages.
//
// Plain script, no build step: it sets window.CAP24_LEVELS and each page reads what it needs from it.
// Load it before the page's own script:  <script src="/assets/levels.js"></script>
(() => {
  'use strict';

  // CAP 1.2 <severity> values, highest first when sorted by this number
  const SEV_ORDER = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1, Unknown: 0 };

  // Default colours when the source declares no level (demo rule 7a, spec 5.2):
  // no green; colour never carries meaning alone, the severity word is always shown beside it
  const SEV_COLOR = { Extreme: '#ff1744', Severe: '#ff1744', Moderate: '#ffc400', Minor: '#ffc400', Unknown: '#607080' };
  const SEV_INK = { Extreme: '#ffffff', Severe: '#ffffff', Moderate: '#171200', Minor: '#171200', Unknown: '#ffffff' };

  // Colours for a level the authority itself declares (awareness_level), shown as sent
  const LEVEL_COLORS = { green: '#4caf50', yellow: '#ffc400', orange: '#ff6d00', red: '#ff1744' };
  const LEVEL_INK = { green: '#071509', yellow: '#171200', orange: '#170900', red: '#ffffff', unknown: '#ffffff' };

  const sevOf = s => (s in SEV_ORDER ? s : 'Unknown');
  const sevLabel = s => (s === 'Unknown' ? 'Severity unknown' : s);

  // A CAP field that arrives as a JSON list (e.g. responseType); anything else gives an empty list
  const parseList = v => { try { const x = JSON.parse(v); return Array.isArray(x) ? x : []; } catch (e) { return []; } };

  // parameter: today a JSON object; also accept an array of CAP <parameter> entries ({valueName, value}), first value wins
  const parseParams = v => {
    let x; try { x = JSON.parse(v); } catch (e) { return {}; }
    if (Array.isArray(x)) {
      const o = {};
      for (const e of x) { const k = e && (e.valueName ?? e.name); if (k != null && !(k in o)) o[k] = e.value; }
      return o;
    }
    return (x && typeof x === 'object') ? x : {};
  };

  // The second part of a "<number>; <word>; <text>" parameter such as awareness_level or awareness_type, lower case
  const codeWord = v => (typeof v === 'string' ? (v.split(';')[1] || '').trim().toLowerCase() : '');

  // The level rule, in one place. Given one CAP info block:
  //   an authority-declared awareness_level with a known colour word is shown as sent (authority colours first);
  //   otherwise the CAP severity with the default colours above. No combined scale, nothing inferred.
  // Returns { sev, params, levelKey, declared, color, ink, hazard }.
  const levelOf = b => {
    const sev = sevOf(b && b.severity);
    const params = parseParams(b && b.parameter);
    const word = codeWord(params.awareness_level);
    const declared = !!LEVEL_COLORS[word];
    return {
      sev, params,
      levelKey: declared ? word : null,
      declared,
      color: declared ? LEVEL_COLORS[word] : SEV_COLOR[sev],
      ink: declared ? LEVEL_INK[word] : SEV_INK[sev],
      hazard: codeWord(params.awareness_type)
    };
  };

  window.CAP24_LEVELS = Object.freeze({
    SEV_ORDER: Object.freeze(SEV_ORDER), SEV_COLOR: Object.freeze(SEV_COLOR), SEV_INK: Object.freeze(SEV_INK),
    LEVEL_COLORS: Object.freeze(LEVEL_COLORS), LEVEL_INK: Object.freeze(LEVEL_INK),
    sevOf, sevLabel, parseList, parseParams, codeWord, levelOf
  });
})();
