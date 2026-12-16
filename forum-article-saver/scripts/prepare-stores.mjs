import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { wrapRustore } from '../src/stores/rustore-wrapper.mjs';
import { wrapPlay } from '../src/stores/play-wrapper.mjs';

for (const name of ['appgallery', 'google-play', 'rustore']) {
  const pkg = name + '-downloader';
  const read = path => readFileSync('node_modules/' + pkg + '/' + path, 'utf8');
  function write(path, source) {
    const file = 'vendor/' + pkg + '/' + path;
    mkdirSync(file.slice(0, file.lastIndexOf('/')), {recursive:true});
    writeFileSync(file, source);
  }
  if (name === 'appgallery') {
    for (const path of ['js/common.js', 'js/family.js', 'worker/appgallery.js']) write(path, read(path));
  } else if (name === 'google-play') {
    write('client.js', wrapPlay(read('js/play-client.js'), read('js/runtime-fixes.js')));
  } else {
    write('js/apks.js', read('js/apks.js'));
    write('client.js', wrapRustore('export * from "./js/apks.js";', read('api-patch.js')));
  }
  mkdirSync('public/licenses', {recursive:true});
  writeFileSync('public/licenses/' + pkg + '.txt', read('LICENSE') + '\nUpstream NOTICE\n' + read('NOTICE'));
}
