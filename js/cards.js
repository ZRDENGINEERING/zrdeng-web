// Hide the H&H details (all four sub-topics) behind one "Read more" toggle.
// Without JavaScript the full text simply shows.
document.querySelectorAll('.services-body').forEach(function (text, i) {
  text.id = text.id || 'card-text-' + i;
  text.classList.add('collapsed');

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'read-more';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', text.id);
  btn.innerHTML = '<span>Read more</span> <span class="arrow" aria-hidden="true">&#9662;</span>';
  text.after(btn);

  btn.addEventListener('click', function () {
    var open = text.classList.toggle('collapsed') === false;
    btn.setAttribute('aria-expanded', String(open));
    btn.firstChild.textContent = open ? 'Read less' : 'Read more';
  });
});
