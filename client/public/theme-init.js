(function () {
  try {
    var raw = localStorage.getItem('albazar_theme_cache');
    if (!raw) return;
    var vars = JSON.parse(raw);
    if (!vars || typeof vars !== 'object') return;
    var root = document.documentElement;
    for (var key in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, key) && key.indexOf('--') === 0) {
        root.style.setProperty(key, String(vars[key]));
      }
    }
  } catch (e) {}
})();
