// Aplica el tema antes del primer dibujo para que no parpadee.
try {
  const a = JSON.parse(localStorage.getItem('pluma') ?? '{}');
  document.documentElement.dataset.tema = a.tema ?? 'electrico';
  document.documentElement.lang = a.idioma ?? (/^es/i.test(navigator.language) ? 'es' : 'en');
} catch {
  document.documentElement.dataset.tema = 'electrico';
}
