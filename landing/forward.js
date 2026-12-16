// Old app links (/#/applicants, ...) and Rent Roll hand-offs (#rr=...) open the app at /app with their hash.
// The landing page's own section links (#journey, #signing, ...) stay here.
(function () {
  var h = location.hash || '';
  if (/^#\//.test(h) || /[#&]rr=/.test(h)) location.replace('/app' + (location.search || '') + h);
})();
