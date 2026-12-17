// Use the exact same pure function for the website, CSV, and server.
module.exports = require('../../playbook/catalog.cjs')(
  'packages/game-data/src/index.ts',
).surveyBasisPoints;
