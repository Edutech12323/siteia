/* Destaque do topo: 3 sites de exemplo trocando sozinhos */
(function () {
  var stage = document.getElementById('hdStage');
  if (!stage) return;
  var calmo = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var site = document.getElementById('hdSite');
  var DEMOS = [
    { nome: 'Feliz Pet', link: 'feliz-pet', cor: '#f43f5e', h: 'Seu pet bem cuidado', p: 'Ração, higiene, brinquedos e banho e tosa em um só lugar.', c: ['Banho e tosa', 'Rações', 'Brinquedos'] },
    { nome: 'Sorriso Claro', link: 'sorriso-claro', cor: '#06b6d4', h: 'Cuidar do seu sorriso sem pressa', p: 'Consultas com explicação clara de cada etapa.', c: ['Avaliação', 'Limpeza', 'Clareamento'] },
    { nome: 'Moura & Lima', link: 'moura-lima', cor: '#c9a227', h: 'Orientação jurídica clara', p: 'Analisamos o seu caso e explicamos os caminhos.', c: ['Trabalhista', 'Família', 'Consumidor'] }
  ];
  function esc(t) { return String(t).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); }
  function pinta(d) {
    site.style.setProperty('--acc', d.cor);
    document.getElementById('hdName').textContent = d.nome;
    document.getElementById('hdH').textContent = d.h;
    document.getElementById('hdP').textContent = d.p;
    document.getElementById('hdUrl').textContent = 'sitegen.up.railway.app/' + d.link;
    document.getElementById('hdCards').innerHTML = d.c.map(function (t) { return '<div class="hd-card">' + esc(t) + '</div>'; }).join('');
    site.classList.remove('hd-in'); void site.offsetWidth; site.classList.add('hd-in');
  }
  var i = 0;
  function proximo() { pinta(DEMOS[i % DEMOS.length]); i++; }
  proximo();
  if (!calmo) setInterval(proximo, 5000);
  if (!calmo && window.matchMedia('(pointer:fine)').matches) {
    stage.addEventListener('pointermove', function (e) {
      var r = stage.getBoundingClientRect();
      stage.style.setProperty('--mx', ((e.clientX - r.left) / r.width - .5).toFixed(3));
      stage.style.setProperty('--my', ((e.clientY - r.top) / r.height - .5).toFixed(3));
    });
    stage.addEventListener('pointerleave', function () { stage.style.setProperty('--mx', 0); stage.style.setProperty('--my', 0); });
  }
})();
