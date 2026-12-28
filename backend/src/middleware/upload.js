'use strict';
const multer = require('multer');
function createUpload(config) {
  return multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 2 } })
    .fields([{ name: 'file', maxCount: 1 }, { name: 'decision', maxCount: 1 }]);
}
module.exports = { createUpload };
