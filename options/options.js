import { loadPrefs, savePrefs } from "../lib/prefs.js";

const marginInput = document.getElementById("margin");
const marginValue = document.getElementById("margin-value");
const numbersInput = document.getElementById("page-numbers");
const askInput = document.getElementById("ask-where");
const savedEl = document.getElementById("saved");
let applying = false;

function selectedSize() {
  const selected = document.querySelector('input[name="pageSize"]:checked');
  return selected ? selected.value : "letter";
}

function selectedWide() {
  const selected = document.querySelector('input[name="wideTables"]:checked');
  return selected ? selected.value : "shrink";
}

function apply(prefs) {
  applying = true;
  const size = document.querySelector(`input[name="pageSize"][value="${prefs.pageSize}"]`);
  if (size) size.checked = true;
  marginInput.value = prefs.marginInches.toFixed(2);
  marginValue.textContent = `${prefs.marginInches.toFixed(2)} in`;
  const wide = document.querySelector(`input[name="wideTables"][value="${prefs.wideTables}"]`);
  if (wide) wide.checked = true;
  numbersInput.checked = prefs.pageNumbers === true;
  askInput.checked = prefs.askWhereToSave !== false;
  applying = false;
}

async function persist() {
  if (applying) return;
  marginValue.textContent = `${Number(marginInput.value).toFixed(2)} in`;
  const prefs = await savePrefs({
    ...(await loadPrefs()),
    pageSize: selectedSize(),
    marginInches: Number(marginInput.value),
    pageNumbers: numbersInput.checked,
    askWhereToSave: askInput.checked,
    wideTables: selectedWide(),
  });
  apply(prefs);
  savedEl.hidden = false;
}

for (const input of document.querySelectorAll('input[name="pageSize"], input[name="wideTables"]')) {
  input.addEventListener("change", () => persist().catch(showError));
}
marginInput.addEventListener("input", () => {
  marginValue.textContent = `${Number(marginInput.value).toFixed(2)} in`;
  savedEl.hidden = true;
});
marginInput.addEventListener("change", () => persist().catch(showError));
numbersInput.addEventListener("change", () => persist().catch(showError));
askInput.addEventListener("change", () => persist().catch(showError));

function showError(error) {
  savedEl.hidden = false;
  savedEl.textContent = error && error.message ? error.message : "Could not save preferences.";
}

loadPrefs().then((prefs) => {
  apply(prefs);
  document.documentElement.dataset.ready = "1";
  document.documentElement.dataset.pageSize = prefs.pageSize;
  document.documentElement.dataset.margin = prefs.marginInches.toFixed(2);
  document.documentElement.dataset.pageNumbers = prefs.pageNumbers ? "1" : "0";
  document.documentElement.dataset.askWhereToSave = prefs.askWhereToSave ? "1" : "0";
  document.documentElement.dataset.wideTables = prefs.wideTables;
}).catch((error) => {
  showError(error);
  document.documentElement.dataset.ready = "1";
});
