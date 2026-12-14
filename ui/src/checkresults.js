// LOQ Monitor | Plain verdicts from the output of a Windows check
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Turns the English text of a Windows check into one level and one sentence, or into nothing when the
   answer is not clear. No check is changed and nothing is repaired: this only reads the text already shown
   on the Diagnosis tab. Tested in ui/test/checkresults.test.js. */

/** Judges one check output case-insensitively. Returns null unless the text clearly says one thing. */
const CheckResults = (() => {
  const verdict = (level, text) => ({ level, text });
  const has = (s, part) => s.includes(part);

  function judge(id, output) {
    if (typeof output !== "string") return null;
    const s = output.toLowerCase();
    switch (id) {
      case "drives": {
        const found = [...s.matchAll(/healthstatus\s*:\s*([a-z]+)/g)].map((m) => m[1]);
        if (!found.length) return null;
        if (found.includes("unhealthy")) return verdict("hot", "Windows reports a drive as unhealthy.");
        if (found.includes("warning")) return verdict("warn", "Windows reports a warning for a drive.");
        if (found.every((x) => x === "healthy")) return verdict("ok", "Windows reports every drive as healthy.");
        return null;
      }
      case "chkdsk":
        if (has(s, "found no problems")) return verdict("ok", "No file system errors found.");
        if (["found problems", "errors found", "corrupt", "must be fixed"].some((x) => has(s, x)))
          return verdict("hot", "The file system check found errors.");
        return null;
      case "sfc":
        if (has(s, "did not find any integrity violations")) return verdict("ok", "No damaged Windows files.");
        if (has(s, "found integrity violations") || has(s, "found corrupt files"))
          return verdict("warn", "Some Windows files are damaged.");
        return null;
      case "dism":
        if (has(s, "no component store corruption detected")) return verdict("ok", "The Windows image is intact.");
        if (has(s, "cannot be repaired")) return verdict("hot", "The Windows image cannot be repaired.");
        if (has(s, "is repairable")) return verdict("warn", "The Windows image is damaged but can be repaired.");
        return null;
      case "updatespace": {
        const answer = /cleanup recommended\s*:\s*(yes|no)/.exec(s)?.[1];
        if (!answer) return null;
        return answer === "yes"
          ? verdict("warn", "Windows suggests cleaning up old update files.")
          : verdict("ok", "No update cleanup needed.");
      }
      case "antivirus": {
        const av = /antivirus:\s*(on|off)/.exec(s)?.[1];
        const rt = /real-time protection:\s*(on|off)/.exec(s)?.[1];
        if (av === "off" || rt === "off") return verdict("warn", "Microsoft Defender protection is off.");
        if (av === "on" && rt === "on") return verdict("ok", "Microsoft Defender is on.");
        return null;
      }
      case "drivers":
        if (has(s, "no connected device reports a problem")) return verdict("ok", "No device reports a problem.");
        if (/status\s*:\s*(error|degraded)/.test(s)) return verdict("warn", "A connected device reports a problem.");
        return null;
      case "internet":
        if (has(s, "failed")) return verdict("warn", "The internet check failed.");
        if (/\(dns\):\s*ok/.test(s) && /reaching the internet:\s*ok/.test(s)) return verdict("ok", "The internet is reachable.");
        return null;
      default:
        return null;
    }
  }

  return { judge };
})();

if (typeof module !== "undefined") module.exports = CheckResults;
