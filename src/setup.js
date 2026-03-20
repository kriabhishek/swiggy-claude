#!/usr/bin/env node
// Auto-setup script for swiggy-claude

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.SWIGGY_DATA_DIR || path.join(process.env.HOME, '.swiggy-claude');

function run(cmd, opts = {}) {
  console.log(`  $ ${cmd}`);
  try {
    execSync(cmd, { stdio: 'inherit', cwd: ROOT_DIR, ...opts });
    return true;
  } catch (e) {
    if (!opts.allowFail) {
      console.error(`  FAILED: ${e.message}`);
    }
    return false;
  }
}

function checkNodeVersion() {
  console.log('\n[1/5] Checking Node.js version...');
  const version = process.version;
  const major = parseInt(version.slice(1).split('.')[0]);
  if (major < 18) {
    console.error(`  ERROR: Node.js >= 18 required. Found: ${version}`);
    console.error('  Install a newer version: https://nodejs.org/');
    process.exit(1);
  }
  console.log(`  OK: Node.js ${version}`);
}

function installDependencies() {
  console.log('\n[2/5] Installing dependencies...');
  const packageJsonPath = path.join(ROOT_DIR, 'package.json');
  if (!fs.existsSync(packageJsonPath)) {
    console.error('  ERROR: package.json not found. Run this from the swiggy-claude directory.');
    process.exit(1);
  }

  const nodeModules = path.join(ROOT_DIR, 'node_modules', 'playwright');
  if (fs.existsSync(nodeModules)) {
    console.log('  playwright already installed, skipping npm install');
  } else {
    if (!run('npm install')) {
      console.error('  ERROR: npm install failed');
      process.exit(1);
    }
  }
  console.log('  OK: Dependencies installed');
}

function installBrowser() {
  console.log('\n[3/5] Installing Chromium browser...');
  if (!run('npx playwright install chromium')) {
    console.error('  ERROR: Chromium install failed');
    console.error('  Try manually: npx playwright install chromium');
    process.exit(1);
  }
  console.log('  OK: Chromium installed');
}

function createDataDir() {
  console.log('\n[4/5] Creating data directory...');
  fs.mkdirSync(path.join(DATA_DIR, 'output'), { recursive: true });
  console.log(`  OK: ${DATA_DIR}`);
}

function testLogin() {
  console.log('\n[5/5] Testing login flow...');
  console.log('  This will open a browser window. Log in to Swiggy with your phone number + OTP.');
  console.log('  Press Ctrl+C to skip this step if you want to log in later.\n');

  try {
    run(`node ${path.join(__dirname, 'session.js')}`, { stdio: 'inherit' });
    console.log('  OK: Login successful, cookies saved');
  } catch (e) {
    console.log('  SKIPPED: Login can be done later with `npm run login`');
  }
}

function printSuccess() {
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║   swiggy-claude is ready!                                 ║
║                                                           ║
║   Quick start:                                            ║
║     npm run login          Log in to Swiggy               ║
║     npm run search -- --query "milk"                      ║
║     npm run cart           View your cart                  ║
║     npm run addresses      List saved addresses            ║
║     npm run help           Show all modes                  ║
║                                                           ║
║   With Claude Code:                                       ║
║     Copy skill/SKILL.md to your Claude skills directory   ║
║     Then use: /swiggy "atta, milk, eggs"                  ║
║                                                           ║
║   Data directory: ${DATA_DIR.padEnd(36)}║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
`);
}

// ─── Main ───────────────────────────────────────────────────────────
console.log('swiggy-claude setup');
console.log('='.repeat(50));

checkNodeVersion();
installDependencies();
installBrowser();
createDataDir();
testLogin();
printSuccess();
