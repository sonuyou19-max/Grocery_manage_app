// The count on the big basket. Everything else on the page works without this file.
const form = document.querySelector('.fill');
const out = form.querySelector('output');
const counts = JSON.parse(out.dataset.counts);
form.addEventListener('change', () => {
  const n = form.querySelectorAll('input:checked').length;
  out.textContent = n ? counts[n - 1] : out.dataset.none;
});
