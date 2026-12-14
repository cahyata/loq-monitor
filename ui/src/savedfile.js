// LOQ Monitor | Saved file
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Saves a file to Downloads and shows it in its folder, for the CSV export and the diagnosis report. In Tauri
   `invoke` runs the save_file and reveal_file commands; in a plain browser `save` downloads the file with an <a>
   link instead. `create` takes the browser dependencies so the module runs in Node tests. Tests: ui/test/savedfile.test.js. */

const SavedFile = (() => {
  const Rec = typeof Recording !== "undefined" ? Recording : require("./recording.js");

  /** A file name like loq-monitor-20261214-124741.csv. */
  const name = (prefix, ext, now = Date.now()) =>
    prefix + "-" + Rec.stamp(now).replace(/[-:]/g, "").replace(" ", "-") + "." + ext;

  /** `save` resolves to `{ path }` in Tauri or `{ downloaded: name }` in a browser; `reveal` opens the folder. */
  function create({ invoke, document, URL, Blob, setTimeout }) {
    return {
      async save(name, content, mime) {
        if (invoke) return { path: await invoke("save_file", { name, content }) };
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([content], { type: mime }));
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        return { downloaded: name };
      },
      reveal(path) {
        return invoke("reveal_file", { path });
      },
    };
  }

  return { name, create };
})();

if (typeof module !== "undefined") module.exports = SavedFile;
