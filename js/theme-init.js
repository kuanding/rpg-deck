// Runs before first paint: apply saved theme/language to avoid flashes.
(function () {
  try {
    var theme = localStorage.getItem('rpg-deck:theme');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.dataset.theme = theme;
    }
    var lang = localStorage.getItem('rpg-deck:lang');
    if (lang && lang !== 'system') document.documentElement.lang = lang;
  } catch (e) { /* storage unavailable: follow system */ }
})();
