/* Loaded in <head>, before the first paint: otherwise dark theme users see a white flash. */
(function () {
  var theme = 'light';
  try { theme = localStorage.getItem('p2-theme') === 'dark' ? 'dark' : 'light'; } catch (e) { /* storage blocked */ }
  document.documentElement.setAttribute('data-bs-theme', theme);
})();
