#!/usr/bin/env node
// SemVer versioning helper for Smashturbanda (zero dependencies, never executes git).
// Commands:
//   node scripts/bump-version.mjs sync
//   node scripts/bump-version.mjs dev "Resumen breve del cambio"
//   node scripts/bump-version.mjs rc ["Resumen breve"]
//   node scripts/bump-version.mjs target <X.Y.Z>
//   node scripts/bump-version.mjs release [X.Y.Z]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const VERSION_FILE = path.join(ROOT, 'version.json');
const INDEX_FILE = path.join(ROOT, 'index.html');
const DRAFT_FILE = path.join(ROOT, 'notas-del-parche', 'en-desarrollo.md');
const FINALS_DIR = path.join(ROOT, 'notas-del-parche', 'finales');

const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const LOCAL_ASSETS = [
    'styles.css',
    'audio.js',
    'input.js',
    'physics.js',
    'damageConfig.js',
    'renderer25d.js',
    'game.js',
    'multiplayer.js'
];

function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function readVersion() {
    return JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'));
}

function writeVersion(data) {
    fs.writeFileSync(VERSION_FILE, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function bumpPatch(semver) {
    const [maj, min, pat] = semver.split('.').map(Number);
    return `${maj}.${min}.${pat + 1}`;
}

function syncIndexHtml(version) {
    let html = fs.readFileSync(INDEX_FILE, 'utf8');

    // Sync footer version label
    const footerRe = /(style="position:\s*absolute;\s*bottom:\s*15px;\s*right:\s*20px;[^"]*">\s*)v[^\s<]+(\s*<\/div>)/;
    if (!footerRe.test(html)) {
        throw new Error('No se encontro el bloque de version en el footer de index.html');
    }
    html = html.replace(footerRe, `$1v${version}$2`);

    // Sync cache-busting query strings for all local CSS/JS files (leaves CDN & vendor intact)
    for (const asset of LOCAL_ASSETS) {
        const escaped = asset.replace('.', '\\.');
        const attrRe = new RegExp(`((?:src|href)="${escaped})(?:\\?v=[^"]*)?(")`, 'g');
        html = html.replace(attrRe, `$1?v=${version}$2`);
    }

    fs.writeFileSync(INDEX_FILE, html, 'utf8');
}

function updateDraftHeader(data) {
    if (!fs.existsSync(DRAFT_FILE)) return;
    let md = fs.readFileSync(DRAFT_FILE, 'utf8');
    md = md.replace(/^# Notas en Desarrollo - Objetivo .+$/m, `# Notas en Desarrollo - Objetivo ${data.target}`);
    md = md.replace(/^\*\*Estado:\*\* .+$/m, `**Estado:** ${data.channel === 'rc' ? 'Candidata a lanzamiento' : 'En desarrollo'} (\`${data.version}\`)`);
    md = md.replace(/^\*\*Última actualización:\*\* .+$/m, `**Última actualización:** ${data.date}`);
    md = md.replace(/^\*\*Lanzamiento público previo:\*\* .+$/m, `**Lanzamiento público previo:** \`${data.lastRelease}\``);
    fs.writeFileSync(DRAFT_FILE, md, 'utf8');
}

function appendBuildRow(version, date, summary) {
    if (!fs.existsSync(DRAFT_FILE) || !summary) return;
    let md = fs.readFileSync(DRAFT_FILE, 'utf8');
    const cleanSummary = summary.replace(/\|/g, '/').trim();
    const row = `| \`${version}\` | ${date} | ${cleanSummary} |`;
    if (md.includes('## 4. Registro de builds')) {
        md = md.trimEnd() + '\n' + row + '\n';
    } else {
        md = md.trimEnd() + `\n\n## 4. Registro de builds\n\n| Build | Fecha | Resumen |\n| --- | --- | --- |\n${row}\n`;
    }
    fs.writeFileSync(DRAFT_FILE, md, 'utf8');
}

function createFreshDraft(nextTarget, date, lastRelease) {
    return `# Notas en Desarrollo - Objetivo ${nextTarget}

**Estado:** En desarrollo (\`${nextTarget}-dev.0\`)
**Inicio del ciclo:** ${date}
**Última actualización:** ${date}
**Lanzamiento público previo:** \`${lastRelease}\`

> Este archivo acumula de forma consolidada todos los cambios hasta el lanzamiento final. Al publicar, se congela como \`notas-del-parche/finales/<version>.md\` y la sección interna se excluye del afiche promocional Typst.

---

## 1. Nuevas características y balance

* Pendiente.

## 2. Correcciones de bugs antiguos

* Ninguno detectado.

## 3. Cambios internos y ajustes de desarrollo

* Ninguno por el momento.

## 4. Registro de builds

| Build | Fecha | Resumen |
| --- | --- | --- |
`;
}

function printSuggestedGit(commands) {
    console.log('\nComandos sugeridos para Git (ejecutar manualmente):');
    for (const cmd of commands) {
        console.log(`  ${cmd}`);
    }
}

const [, , cmd, ...rawArgs] = process.argv;
const dryRun = rawArgs.includes('--dry-run');
const rest = rawArgs.filter(a => a !== '--dry-run');
const argText = rest.join(' ').trim();

if (!cmd) {
    console.log('Uso: node scripts/bump-version.mjs <sync|dev|rc|target|release> [argumento]');
    process.exit(1);
}

const data = readVersion();
const date = todayISO();

if (cmd === 'sync') {
    if (!dryRun) {
        syncIndexHtml(data.version);
        updateDraftHeader(data);
    }
    console.log(`Sincronizado index.html y en-desarrollo.md con v${data.version}`);
} else if (cmd === 'dev') {
    const nextBuild = data.channel === 'dev' ? (data.build + 1) : 1;
    data.channel = 'dev';
    data.build = nextBuild;
    data.version = `${data.target}-dev.${nextBuild}`;
    data.date = date;
    if (!dryRun) {
        writeVersion(data);
        syncIndexHtml(data.version);
        updateDraftHeader(data);
        appendBuildRow(data.version, date, argText);
    }
    console.log(`Actualizado a v${data.version} (${date})`);
    printSuggestedGit([
        'git add .',
        `git commit -m "build(${data.version})"`
    ]);
} else if (cmd === 'rc') {
    const nextBuild = data.channel === 'rc' ? (data.build + 1) : 1;
    data.channel = 'rc';
    data.build = nextBuild;
    data.version = `${data.target}-rc.${nextBuild}`;
    data.date = date;
    if (!dryRun) {
        writeVersion(data);
        syncIndexHtml(data.version);
        updateDraftHeader(data);
        appendBuildRow(data.version, date, argText || 'Candidata a lanzamiento');
    }
    console.log(`Actualizado a v${data.version} (${date})`);
    printSuggestedGit([
        'git add .',
        `git commit -m "build(${data.version})"`
    ]);
} else if (cmd === 'target') {
    if (!SEMVER_RE.test(argText)) {
        console.error('Error: indica una version SemVer valida (ej. 1.1.0 o 2.0.0).');
        process.exit(1);
    }
    data.target = argText;
    data.version = data.channel === 'stable'
        ? argText
        : `${argText}-${data.channel}.${data.build}`;
    data.date = date;
    if (!dryRun) {
        writeVersion(data);
        syncIndexHtml(data.version);
        updateDraftHeader(data);
    }
    console.log(`Objetivo cambiado a ${data.target}; version actual v${data.version}`);
} else if (cmd === 'release') {
    const finalVer = argText && SEMVER_RE.test(argText) ? argText : data.target;
    const finalPath = path.join(FINALS_DIR, `${finalVer}.md`);
    if (fs.existsSync(finalPath)) {
        console.error(`Error: ya existe ${finalPath}.`);
        process.exit(1);
    }
    if (!fs.existsSync(DRAFT_FILE)) {
        console.error('Error: no se encontro notas-del-parche/en-desarrollo.md.');
        process.exit(1);
    }

    if (!dryRun) {
        let draft = fs.readFileSync(DRAFT_FILE, 'utf8');
        draft = draft.replace(/^# Notas en Desarrollo - Objetivo .+$/m, `# Parche ${finalVer} - Lanzamiento Oficial`);
        draft = draft.replace(/^\*\*Estado:\*\* .+$/m, `**Estado:** Publicado (\`${finalVer}\`)`);
        draft = draft.replace(/^\*\*Última actualización:\*\* .+$/m, `**Fecha de lanzamiento:** ${date}`);
        fs.mkdirSync(FINALS_DIR, { recursive: true });
        fs.writeFileSync(finalPath, draft, 'utf8');

        const nextTarget = bumpPatch(finalVer);
        const nextData = {
            version: finalVer,
            target: nextTarget,
            channel: 'stable',
            build: 0,
            date,
            lastRelease: finalVer
        };
        writeVersion(nextData);
        syncIndexHtml(finalVer);
        fs.writeFileSync(DRAFT_FILE, createFreshDraft(nextTarget, date, finalVer), 'utf8');
    }

    console.log(`Lanzamiento congelado en notas-del-parche/finales/${finalVer}.md`);
    console.log(`Genera ahora el afiche Typst en notas-del-parche/promocion/${finalVer}.typ usando secciones 1 y 2.`);
    printSuggestedGit([
        'git add .',
        `git commit -m "release: version ${finalVer}"`,
        `git tag -a v${finalVer} -m "Parche publico ${finalVer}"`,
        'git push origin <rama-actual> && git push origin --tags'
    ]);
} else {
    console.error(`Comando desconocido: ${cmd}`);
    process.exit(1);
}
