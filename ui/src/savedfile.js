// LOQ Monitor | Saved file
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Saves a file to Downloads and shows it in its folder, for the CSV export and the diagnosis report. In Tauri
   `commands` (commands.js) runs save_file and reveal_file; in a plain browser `save` downloads the file with an <a>
   link instead. `create` takes the browser dependencies so the module runs in Node tests. Tests: ui/test/savedfile.test.js. */

const SavedFile = (() => {
  const Rec = typeof Recording !== "undefined" ? Recording : require("./recording.js");

  /** A file name like loq-monitor-20261214-124741.csv. */
  const name = (prefix, ext, now = Date.now()) =>
    prefix + "-" + Rec.stamp(now).replace(/[-:]/g, "").replace(" ", "-") + "." + ext;

  /** `save` resolves to `{ path }` in Tauri or `{ downloaded: name }` in a browser; `reveal` opens the folder. */
  function create({ commands, document, URL, Blob, setTimeout }) {
    return {
      async save(name, content, mime) {
        if (commands?.available) return { path: await commands.saveFile(name, content) };
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([content], { type: mime }));
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        return { downloaded: name };
      },
      reveal(path) {
        return commands.revealFile(path);
      },
    };
  }

  return { name, create };
})();

if (typeof module !== "undefined") module.exports = SavedFile;
