import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const metadata = JSON.parse(readFileSync('package.json', 'utf8'));
let changed = false;
for (const name of ['appgallery-downloader', 'google-play-downloader', 'rustore-downloader']) {
  const repository = 'Basil-AS/' + name;
  const sha = execFileSync('git', ['ls-remote', '--exit-code', 'https://github.com/' + repository + '.git', 'HEAD'],
    { encoding: 'utf8', timeout: 60000 }).split(/\s/)[0];
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Invalid revision for ' + repository);
  const url = 'https://codeload.github.com/' + repository + '/tar.gz/' + sha;
  console.log(repository, sha);
  if (metadata.devDependencies[name] !== url) changed = true;
  metadata.devDependencies[name] = url;
}
if (changed) {
  writeFileSync('package.json', JSON.stringify(metadata, null, 2) + '\n');
  execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--package-lock-only',
    '--ignore-scripts', '--no-fund', '--no-audit'], {
    stdio: 'inherit',
    env: { ...process.env, npm_config_allow_remote: 'root' },
  });
}
