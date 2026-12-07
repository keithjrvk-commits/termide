#!/usr/bin/env node
const { start } = require('../server');
const pkg = require('../package.json');

const HELP = `TermIDE ${pkg.version} - a mobile-first web IDE for Android / Termux

Usage: termide [options]

Options:
  -p, --port <port>    Port to listen on (default: 4269)
  -H, --host <host>    Host to bind (default: 127.0.0.1, use 0.0.0.0 for LAN)
  -r, --root <dir>     Workspace directory (default: current directory)
  -t, --token <token>  Require a token (also TERMIDE_TOKEN)
  -l, --license <key>  License key for activation
  -o, --open           Open the IDE in the default browser / Android view
  -h, --help           Show this help
  -v, --version        Show version

Environment:
  TERMIDE_PORT, TERMIDE_HOST, TERMIDE_ROOT, TERMIDE_TOKEN
`;

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const value = argv[++i];
      if (value === undefined) {
        console.error(`missing value for ${arg}`);
        process.exit(1);
      }
      return value;
    };
    switch (arg) {
      case '-p':
      case '--port':
        opts.port = Number(next());
        break;
      case '-H':
      case '--host':
        opts.host = next();
        break;
      case '-r':
      case '--root':
        opts.root = next();
        break;
      case '-t':
      case '--token':
        opts.token = next();
        break;
      case '-l':
      case '--license':
        opts.license = next();
        break;
      case '-o':
      case '--open':
        opts.open = true;
        break;
      case '-h':
      case '--help':
        console.log(HELP);
        process.exit(0);
      case '-v':
      case '--version':
        console.log(pkg.version);
        process.exit(0);
      default:
        console.error(`unknown option: ${arg}\n`);
        console.log(HELP);
        process.exit(1);
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const server = start(opts);

if (opts.open) {
  server.on('listening', () => {
    const url = `http://127.0.0.1:${server.address().port}`;
    const { spawn } = require('child_process');
    const candidates = ['termux-open-url', 'xdg-open', 'open'];
    for (const cmd of candidates) {
      const child = spawn('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' });
      child.on('exit', (code) => {
        if (code === 0) spawn(cmd, [url], { stdio: 'ignore', detached: true }).unref();
      });
    }
  });
}
