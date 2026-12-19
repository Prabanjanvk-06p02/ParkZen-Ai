const key='parkflow-shell-v1'
self.addEventListener('install',e=>e.waitUntil(caches.open(key).then(c=>c.addAll(['/','/icon.svg']))))
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url)
 if(e.request.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api'))return
 e.respondWith(fetch(e.request).then(r=>{if(r.ok)caches.open(key).then(c=>c.put(e.request,r.clone()));return r}).catch(()=>caches.match(e.request)))
})
