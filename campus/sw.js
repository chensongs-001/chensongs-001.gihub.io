'use strict';
const name='campus-shell-v1';
const paths=['./','index.html','style.css','app.js','app.webmanifest','icon.png'];
const files=paths.map(path=>new URL(path,self.registration.scope).href);
self.addEventListener('install',ev=>ev.waitUntil(caches.open(name).then(c=>c.addAll(files)).then(()=>self.skipWaiting())));
self.addEventListener('activate',ev=>ev.waitUntil(self.clients.claim()));
self.addEventListener('fetch',ev=>{
 const r=ev.request;
 if(r.method!=='GET'||!files.includes(r.url))return;
 ev.respondWith((async()=>{
   const c=await caches.open(name);
   try{const res=await fetch(r);if(res.ok)await c.put(r,res.clone());return res}
   catch{return (await c.match(r))||Response.error()}
 })());
});
