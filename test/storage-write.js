import { savePrefs, saveToggles } from "../lib/prefs.js";

const result = document.getElementById("result");

savePrefs({ pageSize: "a4", marginInches: 0.45, pageNumbers: true })
  .then(() => saveToggles({ pdf: false, word: true }))
  .then(() => {
    result.textContent = "wrote";
    document.documentElement.dataset.ready = "1";
  })
  .catch((error) => {
    result.textContent = error && error.message ? error.message : "write failed";
    document.documentElement.dataset.ready = "1";
    document.documentElement.dataset.ok = "0";
  });
