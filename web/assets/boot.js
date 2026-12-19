// Runs before the first paint: the saved theme, and old links to the workspace.
(function () {
  document.documentElement.classList.add("js"); // before paint, so the menu never jumps on a phone
  try { var t = localStorage.getItem("northstar-theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; } catch (e) { /* storage blocked: follow the system */ }
  // The workspace used to live at "/", so "/#/broker/job/…" may be bookmarked or shared.
  if (location.pathname !== "/app" && location.hash.indexOf("#/") === 0) location.replace("/app" + location.hash);
})();
