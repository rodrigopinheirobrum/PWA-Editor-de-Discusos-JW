/* Service worker do Editor de Esboços e Notas JW.
   Objetivo: abrir na hora e funcionar sem internet.
   - A PÁGINA abre direto da cópia guardada (nunca espera a rede) e é atualizada em segundo plano para a próxima abertura.
   - As BIBLIOTECAS (cdnjs, versões fixas) ficam num cache próprio: baixadas uma vez e nunca mais revalidadas.
   Para publicar uma versão nova: troque VERSAO abaixo (isso faz os aparelhos baixarem de novo). */
const VERSAO = 'v4-20-34';
const CACHE_APP = 'editor-esbocos-app-' + VERSAO;
const CACHE_LIBS = 'editor-esbocos-libs-1';   // só muda se alguma biblioteca mudar de versão no index.html
const CACHE_IMG_REMOTA = 'editor-esbocos-img-remota-1';   // imagens "ligadas pelo endereço" (fora do jw.org/.mht): guardadas na 1ª vez que carregam
// v4-20 (Correção 30) — manual.html e suas fotos (manual-imgs/*.webp) entram no mesmo cache do app: o manual
// abre offline como o resto, e some/entra sozinho quando VERSAO muda, sem precisar de outra lista.
const APP = [
  './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png',
  './manual.html',
  './manual-imgs/01-visao-geral.webp',
  './manual-imgs/02-caixa-de-nota.webp',
  './manual-imgs/03-paragrafo-acoes.webp',
  './manual-imgs/04-segurar-referencia.webp',
  './manual-imgs/05-trazer-texto.webp',
  './manual-imgs/06-selecionar-excluir.webp',
  './manual-imgs/07-modo-leitura.webp',
  './manual-imgs/08-destacar-formatar.webp',
  './manual-imgs/09-menu-abrir.webp',
  './manual-imgs/10-menu-exportar.webp',
  './manual-imgs/11-opcoes-pdf.webp',
  './manual-imgs/12-menu-salvar.webp',
  './manual-imgs/13-menu-exibir.webp',
  './manual-imgs/14-menu-mais.webp',
  './manual-imgs/15-tema-escuro.webp',
  './manual-imgs/16-largura-tela-grande.webp',
  './manual-imgs/17-mapa-mental.webp',
];
const LIBS = [
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/sql-wasm.js',
  'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/sql-wasm.wasm',
  'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.4.2/mammoth.browser.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.5.141/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.5.141/pdf.worker.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/bootstrap-icons/1.11.1/font/bootstrap-icons.min.css'
];

// Guarda as bibliotecas (e as fontes de ícones citadas no CSS) sem nunca travar a instalação: o que falhar aqui é guardado no primeiro uso.
async function guardarBibliotecas(){
  const cache = await caches.open(CACHE_LIBS);
  await Promise.all(LIBS.map(async url => {
    try{
      if (await cache.match(url)) return;
      const r = await fetch(url, { mode: 'cors' });
      if (!r.ok) return;
      await cache.put(url, r.clone());
      if (url.endsWith('.css')){
        const css = await r.text();
        const base = new URL(url);
        const fontes = new Set();
        css.replace(/url\(\s*["']?([^"')]+\.woff2?[^"')]*)["']?\s*\)/g, (_, u) => { fontes.add(new URL(u, base).href); return _; });
        await Promise.all([...fontes].filter(u => /\.woff2(\?|$)/.test(u) || fontes.size === 1).map(async u => {
          try{ if (!(await cache.match(u))){ const f = await fetch(u, { mode: 'cors' }); if (f.ok) await cache.put(u, f); } }catch(e){}
        }));
      }
    }catch(e){ /* sem rede agora: o primeiro uso guarda */ }
  }));
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const app = await caches.open(CACHE_APP);
    await app.addAll(APP.map(u => new Request(u, { cache: 'reload' })));
    await guardarBibliotecas();
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes.filter(k => k.startsWith('editor-esbocos-') && k !== CACHE_APP && k !== CACHE_LIBS && k !== CACHE_IMG_REMOTA).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Página: abre da cópia guardada na hora; busca a versão nova em segundo plano (vale na próxima abertura).
  // v4-20 (Correção 40): o manual abre numa aba própria (window.open('manual.html', ...)) — isso também é
  // uma navegação, e antes esta parte sempre devolvia o index.html (o editor) nela, não o manual. Agora cada
  // página do app é servida pela SUA PRÓPRIA cópia guardada, pelo nome do arquivo pedido de verdade.
  if (req.mode === 'navigate'){
    e.respondWith((async () => {
      const pagina = /\/manual\.html$/.test(url.pathname) ? './manual.html' : './index.html';
      const cache = await caches.open(CACHE_APP);
      const guardada = await cache.match(pagina);
      const buscar = () => fetch(pagina, { cache: 'no-cache' })
        .then(r => { if (r && r.ok) cache.put(pagina, r.clone()); return r; })
        .catch(() => null);
      if (guardada){
        // espera 2,5 s para não disputar a rede/CPU com a abertura da página
        e.waitUntil(new Promise(ok => setTimeout(ok, 2500)).then(buscar));
        return guardada;
      }
      const r = await buscar();
      return r || new Response('Sem conexão e sem cópia guardada. Abra uma vez com internet.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    })());
    return;
  }

  // Bibliotecas (cdnjs): cache próprio, sem revalidar (as versões são fixas na URL).
  if (url.hostname === 'cdnjs.cloudflare.com'){
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_LIBS);
      const guardado = await cache.match(req);
      if (guardado) return guardado;
      const r = await fetch(req);
      if (r && (r.ok || r.type === 'opaque')) cache.put(req, r.clone());
      return r;
    })());
    return;
  }

  // Demais arquivos do próprio aplicativo (manifesto, ícones): do cache; a versão nova entra quando VERSAO muda.
  if (url.origin === location.origin){
    e.respondWith((async () => {
      const guardado = await (await caches.open(CACHE_APP)).match(req, { ignoreSearch: true });
      return guardado || fetch(req);
    })());
    return;
  }

  // Imagem "ligada pelo endereço" (vinda de .mht, fora do jw.org/cdnjs): guarda uma cópia na primeira vez que
  // carrega com sucesso, pra continuar aparecendo mesmo que o link quebre depois (ex.: endereço com validade
  // curta) — o mesmo problema que fazia a imagem sumir ao reabrir o app depois de um tempo.
  if (req.destination === 'image'){
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_IMG_REMOTA);
      const guardada = await cache.match(req);
      if (guardada) return guardada;
      try{
        const r = await fetch(req);
        if (r && (r.ok || r.type === 'opaque')) cache.put(req, r.clone());
        return r;
      }catch(erro){
        return guardada || Response.error();   // sem rede e sem cópia: a página trata como erro de imagem, como já fazia
      }
    })());
    return;
  }
  // Google (Drive/login) e demais endereços: sempre pela rede, sem interferência.
});
