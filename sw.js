const prefix='somtrip-shell-'+encodeURIComponent(new URL('./',self.location).pathname)+'-';
const cacheName=prefix+'photo-dl-121';
const entries=["access.js", "app.js", "assets/icon-192.png", "assets/icon-512.png", "assets/pension.jpg", "config.js", "imports.js", "index.html", "learn.js", "manifest.webmanifest", "match-engine.js", "matching.css", "matching.js", "organizer.js", "people.css", "people.js", "styles.css", "suggest.js", "sync.js", "ui.js", "vault.js", "vendor/jszip.min.js", "vendor/xlsx.full.min.js", "version.js"];
const absolute=entries.map(p=>new URL(p,self.registration.scope).href);
const assets=new Set(absolute);
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll(absolute.map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('message',event=>{if(event.data==='activate')self.skipWaiting();});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const requestURL=new URL(event.request.url),scope=new URL(self.registration.scope);
  if(requestURL.origin!==scope.origin)return;
  const navigation=event.request.mode==='navigate' && (requestURL.pathname===scope.pathname || requestURL.pathname===scope.pathname+'index.html');
  const asset=navigation?new URL('index.html',scope).href:event.request.url;
  if(!assets.has(asset))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    try{
      const response=await fetch(new Request(asset,{cache:'no-cache'}));
      if(!response.ok)throw Error('offline');
      await cache.put(asset,response.clone());return response;
    }catch{const copy=await cache.match(asset);return copy||Response.error();}
  })());
});
