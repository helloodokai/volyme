/* The model on this Mac: up, which sits inside the app, gets and runs it (local.vow). up.js draws the button; this
   joins it to the app. */

$("up").bridge = {
  plan: () => vow.up_plan(), status: () => vow.up_status(), stop: () => vow.up_stop(),
  install: () => vow.up_install(), start: () => vow.up_start(), check: () => vow.up_check(),
  replace: model => vow.up_replace(model), later: model => vow.up_later(model), skip: model => vow.up_skip(model),
};
// it has just come on: choose it, if it is the one on screen in Settings
$("up").addEventListener("up-ready", () => { if (showing === "up" && !$("settings").hidden) loadModels(); });

// What the button needs is only inside the Volyme for Macs with Apple silicon.
const localHere = vow.up_here().catch(() => false);
localHere.then(here => {
  document.querySelector('#ai-provider [data-provider="up"]').hidden = !here;
  $("ai-local-words").hidden = !here; $("ai-other-words").hidden = here;
});

// The model on this Mac as a list of one, the shape the other providers' lists have.
async function localModels() {
  const s = JSON.parse(await vow.up_status() || "{}");
  return { models: s.state === "ready" ? [s.name] : [], suggested: s.name || "", error: "" };
}

// Why no model can be asked, in words; "" for any other trouble.
function noModel(error) {
  if (error === "off") return "The model on this Mac is off. Turn it on in Settings.";
  return error === "connect" || error === "model" ? "Choose a model in Settings first." : "";
}
