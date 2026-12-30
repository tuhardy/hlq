const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8');
const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
matches.forEach(s => new Function(s[1]));
console.log('JavaScript syntax OK (' + matches.length + ' script blocks)');
