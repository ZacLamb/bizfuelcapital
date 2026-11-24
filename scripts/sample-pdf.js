// node scripts/sample-pdf.js -> writes sample-application.pdf using fake data
const fs = require('fs');
const { buildApplicationPdf } = require('../lib/pdf');
const fmt = require('../lib/format');
buildApplicationPdf(fmt.normalize(require('../lib/sample')), { when: 'sample', ref: 'SAMPLE' })
  .then((b) => { fs.writeFileSync(process.argv[2] || 'sample-application.pdf', b); console.log('wrote', b.length, 'bytes'); });
