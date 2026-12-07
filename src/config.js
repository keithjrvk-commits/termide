const path = require('path');
const fs = require('fs');
const os = require('os');

const pkg = require('../package.json');

function defaultRoot() {
  return process.env.TERMIDE_ROOT ? path.resolve(process.env.TERMIDE_ROOT) : process.cwd();
}

const config = {
  version: pkg.version,
  port: Number(process.env.TERMIDE_PORT || 4269),
  host: process.env.TERMIDE_HOST || '127.0.0.1',
  root: defaultRoot(),
  token: process.env.TERMIDE_TOKEN || '',
  license: process.env.TERMIDE_LICENSE || '',
  allowedHosts: (process.env.TERMIDE_ALLOWED_HOSTS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  userConfigPath: path.join(os.homedir(), '.termide', 'config.json'),
};

config.reloadRoot = (next) => {
  config.root = path.resolve(next);
};

config.readUserConfig = () => {
  try {
    return JSON.parse(fs.readFileSync(config.userConfigPath, 'utf8'));
  } catch {
    return {};
  }
};

config.writeUserConfig = (data) => {
  fs.mkdirSync(path.dirname(config.userConfigPath), { recursive: true });
  fs.writeFileSync(config.userConfigPath, JSON.stringify(data, null, 2) + '\n');
};

module.exports = config;
