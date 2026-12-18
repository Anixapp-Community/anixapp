const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { directApiBase } = require('../electron/lib/constants');
const hosts = ['https://api-s.anixsekai.com', 'https://api.anixart.app', 'https://api.anixart.tv'];
async function check(dev, tv, mobile) {
  const { outputFiles } = buildSync({
    stdin: {contents: "export * from './src/native/api-failover'; export * from './src/utils/posterUrl'; export * from './src/services/anix-api-web'; export * from './src/services/release-media'; export * from './src/services/anixapp-proxy';",resolveDir:process.cwd()},
    bundle:true, platform:'node', format:'cjs', write:false, define:{'import.meta.env':JSON.stringify({DEV:dev,PROD:!dev,VITE_ANIXBACK_ORIGIN:'https://api.anixapp.com',VITE_TV_MODE:tv?'1':'0',VITE_MOBILE_MODE:mobile?'1':'0'})}
  });
  const calls = [];
  global.window = global;
  delete global.anixApi;
  global.Capacitor = {isNativePlatform:()=>mobile};
  const old = 'https://api.anixapp.com/anixart-api';
  const store = new Map([['anixapp.native.config', JSON.stringify({baseUrl:old})]]);
  store.set('anixapp.proxy.settings.v1', JSON.stringify({enabled:true, proxySources:true, proxyImages:true}));
  global.localStorage = {getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  global.fetch = async (input)=>{calls.push(String(input.url||input));return new Response('{"code":0,"release":{"id":20592}}')};
  const mod={exports:{}};
  new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,require);
  const api=mod.exports;
  assert.equal(await api.initWebAnixApi(),true);
  assert.equal(await anixApi.client.getBaseUrl(),hosts[0]);
  for(const url of [...hosts,old,'https://api.anixapp.com/api/anixapp-proxy/anixart']) {
    await anixApi.client.setBaseUrl(url);
    assert.equal(await anixApi.client.getBaseUrl(),directApiBase(url));
    assert.deepEqual(new Set(api.candidateBases(url)),new Set(hosts));
    await anixApi.release.info(20592,true);
    assert.equal(new URL(calls.at(-1)).origin,directApiBase(url));
  }
  assert(calls.every(url=>hosts.includes(new URL(url).origin)));
  const img = 'https://s.anixmirai.com/screenshots/test.jpg';
  assert.equal(api.buildScreenshotUrl('test'),img);
  assert.equal(api.resolveCdnAssetUrl('/__cdn/?u='+encodeURIComponent('https://api.anixapp.com/api/anixapp-proxy/image?u='+encodeURIComponent(img))),img);
  const path = '/api/anixapp/files/20592/screenshots/1.webp?v=1';
  const frame = 'https://api.anixapp.com' + path;
  assert.equal(api.buildScreenshotUrl(frame), frame);
  assert.equal(api.toPosterDisplayUrl(frame), frame);
  assert.equal(api.isAnixAppProxySourcesEnabled(), true);
  const video = 'https://video.example/stream.m3u8';
  const proxy = new URL(api.buildAnixAppProxyMediaUrl(video));
  assert.equal(proxy.pathname, '/api/anixapp-proxy/media');
  assert.equal(proxy.searchParams.get('u'), video);

  const requests = [];
  global.fetch = async (input) => {
    requests.push(new URL(input).pathname);
    return Response.json({
      release_id: 20592,
      state: 'ready',
      screenshots: [path],
      episodes: { 1: '/api/anixapp/files/20592/episodes/1.webp' }
    });
  };
  let media;
  const unsubscribe = api.releaseMedia.subscribe(value => { media = value[20592]; });
  const stop = api.watchReleaseMedia(20592);
  await new Promise(resolve => setImmediate(resolve));
  stop();
  unsubscribe();
  assert(requests.includes('/api/anixapp/media/20592'));
  assert(requests.includes('/api/anixapp/media/20592/sync'));
  assert.equal(media.screenshots[0], frame);
  assert.equal(media.episodes[1].url, 'https://api.anixapp.com/api/anixapp/files/20592/episodes/1.webp');
  const tried=[];
  const client=api.attachApiFailover({baseUrl:hosts[0],async call(r){tried.push(r.customBaseUrl||this.baseUrl);if(tried.length<3)throw {status:503};return 'ok'}},()=>{});
  assert.equal(await client.call({}),'ok');
  assert.deepEqual(tried,hosts);
  console.log('PASS', {dev,tv,mobile});
}
(async()=>{for(const options of [[false,false,false],[true,false,false],[false,true,false],[false,false,true]])await check(...options)})();
