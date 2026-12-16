// Applied before the stylesheet paints, so the chosen theme shows without a flash.
// The choice is per device and does not follow the phone's setting.
(function () {
  var KEY = 'keuangan-theme';
  var COLORS = { light: '#257de0', dark: '#1b1c1f' };
  function apply(t) {
    t = t === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', COLORS[t]);
    return t;
  }
  var saved;
  try { saved = localStorage.getItem(KEY); } catch (e) { saved = null; }
  apply(saved);
  window.keuanganTheme = {
    get: function () { return document.documentElement.getAttribute('data-theme'); },
    set: function (t) {
      t = apply(t);
      try { localStorage.setItem(KEY, t); } catch (e) {}
      return t;
    },
  };
})();
