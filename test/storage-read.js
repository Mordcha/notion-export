import { loadPrefs, loadToggles } from "../lib/prefs.js";

const result = document.getElementById("result");

Promise.all([loadPrefs(), loadToggles()])
  .then(([prefs, toggles]) => {
    result.textContent = JSON.stringify({ prefs, toggles });
    document.documentElement.dataset.ready = "1";
  })
  .catch((error) => {
    result.textContent = error && error.message ? error.message : "read failed";
    document.documentElement.dataset.ready = "1";
  });
