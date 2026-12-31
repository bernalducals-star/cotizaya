/* Copyright dinámico de CotizaYa; usa el año civil de Argentina. */
(function () {
  'use strict';
  var year = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric'
  }).format(new Date());
  document.querySelectorAll('footer [data-copyright-year]').forEach(function (el) {
    el.textContent = year;
  });
})();
